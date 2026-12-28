const { createHash } = require('node:crypto');
const { parseExpressionAt } = require('internal/deps/acorn/acorn/dist/acorn');

const MAX_ERROR_SNIPPET = 120;
const BINDINGS_META = Symbol('clientAstBindingsMeta');
const UNRESOLVED_VALUE = Symbol('clientAstUnresolvedValue');
const UNRESOLVED_BINDING = Object.freeze({ kind: 'unresolved' });

function isAstNode(value) {
  return value !== null
    && typeof value === 'object'
    && typeof value.type === 'string'
    && typeof value.start === 'number'
    && typeof value.end === 'number';
}

function findMarker(source, marker) {
  if (typeof marker === 'string') {
    const index = source.indexOf(marker);
    if (index < 0) throw new Error(`Missing ${marker}`);
    return { index, length: marker.length };
  }

  if (marker instanceof RegExp) {
    const flags = marker.flags.replace(/[gy]/g, '');
    const match = new RegExp(marker.source, flags).exec(source);
    if (!match) throw new Error(`Missing ${marker}`);
    return { index: match.index, length: match[0].length };
  }

  throw new TypeError('marker must be a string or RegExp');
}

function isTrivia(text) {
  return /^(?:\s|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/)*$/.test(text);
}

function extractNode(source, marker) {
  const { index, length } = findMarker(source, marker);
  return readExpressionAt(source, index + length);
}

function readExpressionAt(source, expressionStart) {
  const parsed = parseExpressionAt(source, expressionStart, { ecmaVersion: 'latest' });
  if (
    parsed.type === 'SequenceExpression'
    && isTrivia(source.slice(expressionStart, parsed.start))
  ) {
    return parsed.expressions[0];
  }
  return parsed;
}

function extractClientExport(source, name) {
  const field = name.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const match = new RegExp('(?<![\\w$.])([$A-Z_a-z][$\\w]*)\\.' + field + '\\s*=(?!=|>)').exec(source);
  if (!match) throw new Error('Missing client export ' + name);
  return {
    index: match.index,
    owner: match[1],
    node: readExpressionAt(source, match.index + match[0].length),
  };
}

// Some bundles export through a proxy but append evolution links and read
// form data on its backing object. Resolve the getter without calling it.
function clientDataOwner(source, exportOwner) {
  const name = exportOwner.replace(/\$/g, '\\$&');
  const marker = new RegExp('(?<![\\w$.])' + name + '\\s*=\\s*(?=new\\s+Proxy\\s*\\()');
  if (!marker.test(source)) return exportOwner;
  const proxy = extractNode(source, marker);
  const handler = proxy.arguments[1];
  const getter = handler?.properties?.find((p) => p.key?.name === 'get')?.value;
  const key = getter?.params?.[1]?.name;
  for (const stmt of getter?.body?.body ?? []) {
    const result = stmt.consequent?.argument;
    if (key && result?.computed && result.property.name === key && result.object.type === 'Identifier') {
      return result.object.name;
    }
  }
  throw new Error('Missing client data object for proxy ' + exportOwner);
}

function forEachAstChild(node, callback) {
  for (const [key, value] of Object.entries(node)) {
    if (key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue;
    const candidates = Array.isArray(value) ? value : [value];

    for (const candidate of candidates) {
      if (isAstNode(candidate)) callback(candidate);
    }
  }
}

function findChildAt(node, offset) {
  let child = null;

  forEachAstChild(node, (candidate) => {
    if (candidate.start > offset || offset >= candidate.end) return;
    if (!child || candidate.end - candidate.start < child.end - child.start) {
      child = candidate;
    }
  });

  return child;
}

function isFunctionNode(node) {
  return node.type === 'FunctionDeclaration'
    || node.type === 'FunctionExpression'
    || node.type === 'ArrowFunctionExpression';
}

function createScopeFrame(parent, kind) {
  return {
    parent,
    kind,
    values: new Map(),
  };
}

function astBinding(node, scope) {
  return { kind: 'node', node, scope };
}

function valueBinding(value) {
  return { kind: 'value', value };
}

function unresolvedBinding() {
  return UNRESOLVED_BINDING;
}

function rawBindingValue(binding) {
  if (binding.kind === 'node') return binding.node;
  if (binding.kind === 'value') return binding.value;
  return UNRESOLVED_VALUE;
}

function collectPatternNames(pattern) {
  if (!isAstNode(pattern)) return [];

  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name];
    case 'AssignmentPattern':
      return collectPatternNames(pattern.left);
    case 'RestElement':
      return collectPatternNames(pattern.argument);
    case 'ArrayPattern':
      return pattern.elements.flatMap((element) => (
        element ? collectPatternNames(element) : []
      ));
    case 'ObjectPattern':
      return pattern.properties.flatMap((property) => {
        if (!isAstNode(property)) return [];
        if (property.type === 'RestElement') return collectPatternNames(property.argument);
        return collectPatternNames(property.value);
      });
    default:
      return [];
  }
}

function addDeclaratorBinding(declarator, offset, frame, bindingScope) {
  if (!isAstNode(declarator) || !declarator.id) return;

  if (declarator.id.type === 'Identifier') {
    const name = declarator.id.name;
    if (declarator.init) {
      frame.values.set(
        name,
        declarator.init.end <= offset
          ? astBinding(declarator.init, bindingScope)
          : unresolvedBinding(),
      );
    } else if (declarator.end <= offset) {
      frame.values.set(declarator.id.name, valueBinding(undefined));
    } else {
      frame.values.set(name, unresolvedBinding());
    }
    return;
  }

  for (const name of collectPatternNames(declarator.id)) {
    frame.values.set(name, unresolvedBinding());
  }
}

function addLexicalDeclarationBindings(declaration, offset, frame) {
  if (
    !isAstNode(declaration)
    || declaration.type !== 'VariableDeclaration'
    || declaration.kind === 'var'
  ) {
    return;
  }

  for (const declarator of declaration.declarations) {
    addDeclaratorBinding(declarator, offset, frame, frame);
  }
}

function addBodyLexicalBindings(body, offset, frame) {
  if (!Array.isArray(body)) return;

  for (const statement of body) {
    if (isAstNode(statement) && statement.type === 'VariableDeclaration') {
      addLexicalDeclarationBindings(statement, offset, frame);
    }
  }
}

function collectVarDeclarators(node, declarators, loopHead = false) {
  if (!isAstNode(node)) return;
  if (
    isFunctionNode(node)
    || node.type === 'ClassDeclaration'
    || node.type === 'ClassExpression'
  ) {
    return;
  }

  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const declarator of node.declarations) {
      if (isAstNode(declarator)) declarators.push({ declarator, loopHead });
    }
    return;
  }

  forEachAstChild(node, (child) => {
    const childLoopHead = (
      (node.type === 'ForInStatement' || node.type === 'ForOfStatement')
      && child === node.left
      && child.type === 'VariableDeclaration'
      && child.kind === 'var'
    );
    collectVarDeclarators(child, declarators, childLoopHead);
  });
}

function addVarBindings(root, offset, frame) {
  const declarators = [];
  collectVarDeclarators(root, declarators);
  declarators.sort((left, right) => left.declarator.start - right.declarator.start);

  for (const { declarator, loopHead } of declarators) {
    if (!declarator.id) continue;

    if (loopHead) {
      const names = declarator.id.type === 'Identifier'
        ? [declarator.id.name]
        : collectPatternNames(declarator.id);
      for (const name of names) frame.values.set(name, unresolvedBinding());
      continue;
    }

    if (declarator.id.type === 'Identifier') {
      const name = declarator.id.name;
      if (!frame.values.has(name)) frame.values.set(name, valueBinding(undefined));
      if (declarator.init && declarator.init.end <= offset) {
        frame.values.set(
          name,
          astBinding(declarator.init, buildLexicalScope(root, declarator.start, frame)),
        );
      }
      continue;
    }

    const names = collectPatternNames(declarator.id);
    if (declarator.init && declarator.init.end <= offset) {
      for (const name of names) frame.values.set(name, unresolvedBinding());
    } else {
      for (const name of names) {
        if (!frame.values.has(name)) frame.values.set(name, valueBinding(undefined));
      }
    }
  }
}

function addFunctionBindings(node, offset, frame) {
  if (node.id?.type === 'Identifier') {
    frame.values.set(node.id.name, unresolvedBinding());
  }

  for (const parameter of node.params) {
    for (const name of collectPatternNames(parameter)) {
      frame.values.set(name, unresolvedBinding());
    }
  }

  addVarBindings(node.body, offset, frame);
}

function collectDeclarationNames(declaration) {
  const names = [];
  if (!isAstNode(declaration)) return names;

  for (const declarator of declaration.declarations) {
    if (!isAstNode(declarator) || !declarator.id) continue;
    if (declarator.id.type === 'Identifier') {
      names.push(declarator.id.name);
    } else {
      names.push(...collectPatternNames(declarator.id));
    }
  }

  return names;
}

function bindForBodyBindings(declaration, loopScope) {
  for (const declarator of declaration.declarations) {
    if (!isAstNode(declarator) || !declarator.id) continue;

    if (
      declaration.kind === 'const'
      && declarator.id.type === 'Identifier'
      && declarator.init
    ) {
      loopScope.values.set(
        declarator.id.name,
        astBinding(declarator.init, loopScope),
      );
      continue;
    }

    const names = declarator.id.type === 'Identifier'
      ? [declarator.id.name]
      : collectPatternNames(declarator.id);
    for (const name of names) loopScope.values.set(name, unresolvedBinding());
  }
}

function singleForOfBinding(right, parentScope) {
  if (!isAstNode(right)) return null;

  if (right.type === 'ArrayExpression') {
    if (right.elements.length !== 1) return null;
    const element = right.elements[0];
    if (!isAstNode(element) || element.type === 'SpreadElement') return null;
    return astBinding(element, parentScope);
  }

  if (right.type === 'Literal' && typeof right.value === 'string' && right.value.length === 1) {
    return valueBinding(right.value);
  }

  return null;
}

function bindLoopIterationBindings(declaration, loopNode, parentScope, loopScope) {
  for (const declarator of declaration.declarations) {
    if (!isAstNode(declarator) || !declarator.id) continue;

    if (
      declaration.kind === 'const'
      && declarator.id.type === 'Identifier'
      && !declarator.init
    ) {
      const binding = loopNode.type === 'ForOfStatement'
        ? singleForOfBinding(loopNode.right, parentScope)
        : null;
      loopScope.values.set(
        declarator.id.name,
        binding || unresolvedBinding(),
      );
      continue;
    }

    const names = declarator.id.type === 'Identifier'
      ? [declarator.id.name]
      : collectPatternNames(declarator.id);
    for (const name of names) loopScope.values.set(name, unresolvedBinding());
  }
}

function descendScope(node, offset, parentScope, enterFunctions) {
  if (!isAstNode(node) || offset < node.start || offset > node.end) return parentScope;

  if (isFunctionNode(node)) {
    if (!enterFunctions) return parentScope;
    const frame = createScopeFrame(parentScope, 'function');
    addFunctionBindings(node, offset, frame);
    const child = findChildAt(node, offset);
    return child ? descendScope(child, offset, frame, enterFunctions) : frame;
  }

  let scope = parentScope;

  if (node.type === 'BlockStatement') {
    const frame = createScopeFrame(parentScope, 'block');
    addBodyLexicalBindings(node.body, offset, frame);
    scope = frame;
  } else if (node.type === 'ForStatement') {
    const child = findChildAt(node, offset);
    const inInit = Boolean(child && node.init && child === node.init);
    let loopScope = parentScope;

    if (node.init?.type === 'VariableDeclaration') {
      if (node.init.kind !== 'var') {
        loopScope = createScopeFrame(parentScope, 'loop');
        if (inInit) {
          addLexicalDeclarationBindings(node.init, offset, loopScope);
        } else {
          bindForBodyBindings(node.init, loopScope);
        }
      } else if (!inInit) {
        const names = collectDeclarationNames(node.init);
        if (names.length > 0) {
          loopScope = createScopeFrame(parentScope, 'loop');
          for (const name of names) loopScope.values.set(name, unresolvedBinding());
        }
      }
    }

    if (!child) return loopScope;
    return descendScope(child, offset, loopScope, enterFunctions);
  } else if (node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
    const child = findChildAt(node, offset);
    const inBody = Boolean(child && child === node.body);
    let loopScope = parentScope;

    if (inBody && node.left?.type === 'VariableDeclaration') {
      const names = collectDeclarationNames(node.left);
      if (names.length > 0) {
        loopScope = createScopeFrame(parentScope, 'loop');
        bindLoopIterationBindings(node.left, node, parentScope, loopScope);
      }
    }

    if (!child) return loopScope;
    return descendScope(child, offset, inBody ? loopScope : parentScope, enterFunctions);
  } else if (node.type === 'CatchClause') {
    const frame = createScopeFrame(parentScope, 'catch');
    if (node.param) {
      for (const name of collectPatternNames(node.param)) {
        frame.values.set(name, unresolvedBinding());
      }
    }
    const child = findChildAt(node, offset);
    if (!child) return frame;
    return descendScope(
      child,
      offset,
      child === node.body ? frame : parentScope,
      enterFunctions,
    );
  }

  const child = findChildAt(node, offset);
  return child ? descendScope(child, offset, scope, enterFunctions) : scope;
}

function walkToOffset(node, offset, parentScope) {
  if (!isAstNode(node) || offset < node.start || offset > node.end) return parentScope;

  if (node.type === 'Program') {
    const frame = createScopeFrame(parentScope, 'program');
    addVarBindings(node, offset, frame);
    addBodyLexicalBindings(node.body, offset, frame);
    const child = findChildAt(node, offset);
    return child ? descendScope(child, offset, frame, true) : frame;
  }

  if (isFunctionNode(node)) {
    const frame = createScopeFrame(parentScope, 'function');
    addFunctionBindings(node, offset, frame);
    const child = findChildAt(node, offset);
    return child ? descendScope(child, offset, frame, true) : frame;
  }

  return descendScope(node, offset, parentScope, true);
}

function buildLexicalScope(node, offset, baseScope) {
  if (!isAstNode(node) || offset < node.start || offset > node.end) return baseScope;
  return descendScope(node, offset, baseScope, false);
}

function createInitialScope(initial) {
  const frame = createScopeFrame(null, 'initial');
  if (initial instanceof Map) {
    for (const [name, value] of initial) {
      frame.values.set(name, isAstNode(value) ? astBinding(value, frame) : valueBinding(value));
    }
  } else if (initial && typeof initial === 'object') {
    for (const [name, value] of Object.entries(initial)) {
      frame.values.set(name, isAstNode(value) ? astBinding(value, frame) : valueBinding(value));
    }
  }
  return frame;
}

function bindingsAt(ast, offset, initial) {
  const initialScope = createInitialScope(initial);
  let currentScope = initialScope;
  if (isAstNode(ast) && typeof offset === 'number') {
    currentScope = walkToOffset(ast, offset, initialScope);
  }

  const chain = [];
  for (let frame = currentScope; frame; frame = frame.parent) chain.push(frame);

  const visible = new Map();
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    for (const [name, binding] of chain[index].values) {
      visible.set(name, rawBindingValue(binding));
    }
  }

  Object.defineProperty(visible, BINDINGS_META, {
    value: {
      currentScope,
      snapshot: new Map(visible),
    },
    enumerable: false,
    configurable: false,
    writable: false,
  });

  return visible;
}

function toBindingMap(bindings) {
  if (!bindings) return new Map();
  if (bindings instanceof Map) return new Map(bindings);
  if (typeof bindings === 'object') return new Map(Object.entries(bindings));
  throw new TypeError('bindings must be a Map or object');
}

function createReadScope(bindings) {
  if (bindings instanceof Map && bindings[BINDINGS_META]) {
    const meta = bindings[BINDINGS_META];
    const overrides = new Map();

    for (const [name, value] of bindings) {
      if (!meta.snapshot.has(name) || meta.snapshot.get(name) !== value) {
        overrides.set(
          name,
          isAstNode(value) ? astBinding(value, meta.currentScope) : valueBinding(value),
        );
      }
    }

    return {
      scope: meta.currentScope,
      overrides: overrides.size > 0 ? overrides : null,
    };
  }

  const scope = createScopeFrame(null, 'root');
  for (const [name, value] of toBindingMap(bindings)) {
    scope.values.set(name, isAstNode(value) ? astBinding(value, scope) : valueBinding(value));
  }
  return { scope, overrides: null };
}

function toIgnoreSet(ignoreKeys) {
  if (!ignoreKeys) return new Set();
  if (typeof ignoreKeys === 'string') return new Set([ignoreKeys]);
  return new Set(ignoreKeys);
}

function defineDataProperty(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function readLiteral(node, source, options = {}) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');

  const { bindings, ignoreKeys } = options || {};
  const ignoredKeys = toIgnoreSet(ignoreKeys);
  const readScope = createReadScope(bindings);
  const rootScope = readScope.scope;
  const overrideBindings = readScope.overrides;
  const activeBindings = new Set();

  function unsupportedAt(current) {
    const text = isAstNode(current)
      ? source.slice(current.start, current.end).slice(0, MAX_ERROR_SNIPPET)
      : '';
    return new Error(text ? `Unsupported data expression ${text}` : 'Unsupported data expression');
  }

  function ownArrayEntry(array, index, origin) {
    const descriptor = Object.getOwnPropertyDescriptor(array, index);
    if (!descriptor) return { found: false };
    if (!('value' in descriptor)) throw unsupportedAt(origin);
    return { found: true, value: descriptor.value };
  }

  function arrayLength(array, origin) {
    const descriptor = Object.getOwnPropertyDescriptor(array, 'length');
    if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number') {
      throw unsupportedAt(origin);
    }
    return descriptor.value;
  }

  function appendSpread(target, spread, origin) {
    if (typeof spread === 'string') {
      for (const character of spread) target.push(character);
      return;
    }

    if (!Array.isArray(spread)) throw unsupportedAt(origin);
    const length = arrayLength(spread, origin);
    for (let index = 0; index < length; index += 1) {
      const entry = ownArrayEntry(spread, index, origin);
      target.push(entry.found ? entry.value : undefined);
    }
  }

  function mergeSpreadIntoObject(target, spread, origin) {
    if (spread == null) return;
    if (typeof spread === 'function' || typeof spread === 'symbol') {
      throw unsupportedAt(origin);
    }

    const object = Object(spread);
    for (const key of Object.keys(object)) {
      const descriptor = Object.getOwnPropertyDescriptor(object, key);
      if (!descriptor || !descriptor.enumerable) continue;
      if (!('value' in descriptor)) throw unsupportedAt(origin);
      defineDataProperty(target, key, descriptor.value);
    }
  }

  function resolveBinding(binding, origin) {
    if (binding.kind === 'unresolved') throw unsupportedAt(origin);

    if (binding.kind === 'node') {
      if (activeBindings.has(binding)) throw unsupportedAt(origin);
      activeBindings.add(binding);
      try {
        return read(binding.node, binding.scope);
      } finally {
        activeBindings.delete(binding);
      }
    }

    if (typeof binding.value === 'function' || typeof binding.value === 'symbol') {
      throw unsupportedAt(origin);
    }
    return binding.value;
  }

  function readIdentifier(current, scope) {
    if (overrideBindings?.has(current.name)) {
      return resolveBinding(overrideBindings.get(current.name), current);
    }

    for (let activeScope = scope; activeScope; activeScope = activeScope.parent) {
      if (activeScope.values.has(current.name)) {
        return resolveBinding(activeScope.values.get(current.name), current);
      }
    }

    throw unsupportedAt(current);
  }

  function readMember(current, scope) {
    const object = read(current.object, scope);
    if (current.optional && object == null) return undefined;
    if (object == null) throw unsupportedAt(current);

    let key;
    if (current.computed) {
      const rawKey = read(current.property, scope);
      if (typeof rawKey !== 'string' && typeof rawKey !== 'number') {
        throw unsupportedAt(current);
      }
      key = String(rawKey);
    } else if (current.property?.type === 'Identifier') {
      key = current.property.name;
    } else {
      throw unsupportedAt(current);
    }

    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      throw unsupportedAt(current);
    }
    if (typeof object === 'function' || typeof object === 'symbol') {
      throw unsupportedAt(current);
    }

    const descriptor = Object.getOwnPropertyDescriptor(Object(object), key);
    if (!descriptor) return undefined;
    if (!('value' in descriptor)) throw unsupportedAt(current);
    return descriptor.value;
  }

  function applyArrow(callback, value, index, rows, scope) {
    const localScope = createScopeFrame(scope, 'arrow');
    const argumentValues = [value, index, rows];

    for (let parameterIndex = 0; parameterIndex < callback.params.length; parameterIndex += 1) {
      const parameter = callback.params[parameterIndex];
      if (parameter?.type !== 'Identifier') throw unsupportedAt(callback);
      localScope.values.set(
        parameter.name,
        valueBinding(argumentValues[parameterIndex]),
      );
    }

    return read(callback.body, localScope);
  }

  function readCall(current, scope) {
    const callee = current.callee;
    const method = callee?.type === 'MemberExpression' && callee.property?.type === 'Identifier'
      ? callee.property.name
      : null;

    if (
      current.optional
      || callee?.type !== 'MemberExpression'
      || callee.computed
      || callee.optional
      || (method !== 'map' && method !== 'flatMap')
      || current.arguments.length !== 1
    ) {
      throw unsupportedAt(current);
    }

    const callback = current.arguments[0];
    if (
      callback?.type !== 'ArrowFunctionExpression'
      || !callback.expression
      || callback.async
      || callback.generator
    ) {
      throw unsupportedAt(current);
    }

    const rows = read(callee.object, scope);
    if (!Array.isArray(rows)) throw unsupportedAt(current);
    const length = arrayLength(rows, current);

    if (method === 'map') {
      const output = new Array(length);
      for (let index = 0; index < length; index += 1) {
        const entry = ownArrayEntry(rows, index, current);
        if (!entry.found) continue;
        output[index] = applyArrow(callback, entry.value, index, rows, scope);
      }
      return output;
    }

    const output = [];
    for (let index = 0; index < length; index += 1) {
      const entry = ownArrayEntry(rows, index, current);
      if (!entry.found) continue;
      const mapped = applyArrow(callback, entry.value, index, rows, scope);

      if (!Array.isArray(mapped)) {
        output.push(mapped);
        continue;
      }

      const mappedLength = arrayLength(mapped, current);
      for (let innerIndex = 0; innerIndex < mappedLength; innerIndex += 1) {
        const innerEntry = ownArrayEntry(mapped, innerIndex, current);
        if (innerEntry.found) output.push(innerEntry.value);
      }
    }
    return output;
  }

  function readTemplateValue(value, origin) {
    if (value === null) return 'null';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
      return String(value);
    }
    if (typeof value === 'undefined') return 'undefined';
    throw unsupportedAt(origin);
  }

  function readBacktick(current, scope) {
    let output = '';

    for (let index = 0; index < current.quasis.length; index += 1) {
      const quasi = current.quasis[index];
      output += quasi.value.cooked ?? quasi.value.raw;
      if (index < current.expressions.length) {
        output += readTemplateValue(read(current.expressions[index], scope), current);
      }
    }

    return output;
  }

  function readArray(current, scope) {
    const output = [];

    for (const element of current.elements) {
      if (element === null) {
        output.push(undefined);
      } else if (element.type === 'SpreadElement') {
        appendSpread(output, read(element.argument, scope), element);
      } else {
        output.push(read(element, scope));
      }
    }

    return output;
  }

  function readObject(current, scope) {
    const output = {};

    for (const property of current.properties) {
      if (property.type === 'SpreadElement') {
        mergeSpreadIntoObject(output, read(property.argument, scope), property);
        continue;
      }

      if (
        property.type !== 'Property'
        || property.computed
        || property.kind !== 'init'
        || property.method
      ) {
        throw unsupportedAt(property);
      }

      let key = null;
      if (property.key?.type === 'Identifier') {
        key = property.key.name;
      } else if (property.key?.type === 'Literal') {
        key = String(property.key.value);
      }
      if (key === null) throw unsupportedAt(property);

      if (ignoredKeys.has(key)) continue;
      defineDataProperty(output, key, read(property.value, scope));
    }

    return output;
  }

  function readUnary(current, scope) {
    if (!current.prefix || (current.operator !== '!' && current.operator !== '-')) {
      throw unsupportedAt(current);
    }

    const value = read(current.argument, scope);
    if (current.operator === '!') return !value;
    if (typeof value !== 'number') throw unsupportedAt(current);
    return -value;
  }

  function readBinary(current, scope) {
    if (current.operator !== '+' && current.operator !== '/') {
      throw unsupportedAt(current);
    }

    const left = read(current.left, scope);
    const right = read(current.right, scope);

    if (current.operator === '/') {
      if (typeof left !== 'number' || typeof right !== 'number') {
        throw unsupportedAt(current);
      }
      return left / right;
    }

    const leftIsPrimitive = left === null
      || ['string', 'number', 'boolean', 'bigint', 'undefined'].includes(typeof left);
    const rightIsPrimitive = right === null
      || ['string', 'number', 'boolean', 'bigint', 'undefined'].includes(typeof right);
    if (!leftIsPrimitive || !rightIsPrimitive) throw unsupportedAt(current);
    return left + right;
  }

  function readLogical(current, scope) {
    if (current.operator !== '||') throw unsupportedAt(current);
    return read(current.left, scope) || read(current.right, scope);
  }

  function read(current, scope) {
    if (!isAstNode(current)) throw unsupportedAt(current);

    switch (current.type) {
      case 'Literal':
        return current.value;
      case 'Identifier':
        return readIdentifier(current, scope);
      case 'ArrayExpression':
        return readArray(current, scope);
      case 'ObjectExpression':
        return readObject(current, scope);
      case 'UnaryExpression':
        return readUnary(current, scope);
      case 'BinaryExpression':
        return readBinary(current, scope);
      case 'ConditionalExpression':
        return read(current.test, scope)
          ? read(current.consequent, scope)
          : read(current.alternate, scope);
      case 'LogicalExpression':
        return readLogical(current, scope);
      case 'TemplateLiteral':
        return readBacktick(current, scope);
      case 'MemberExpression':
        return readMember(current, scope);
      case 'CallExpression':
        return readCall(current, scope);
      default:
        throw unsupportedAt(current);
    }
  }

  return read(node, rootScope);
}

function extractLiteral(source, marker, options) {
  const node = extractNode(source, marker);
  return readLiteral(node, source, options);
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

module.exports = {
  extractNode,
  extractClientExport,
  clientDataOwner,
  readLiteral,
  extractLiteral,
  bindingsAt,
  sha256,
};

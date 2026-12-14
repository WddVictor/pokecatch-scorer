const { createHash } = require('node:crypto');
const { parseExpressionAt } = require('internal/deps/acorn/acorn/dist/acorn');

const MAX_ERROR_SNIPPET = 120;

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
  const expressionStart = index + length;
  const parsed = parseExpressionAt(source, expressionStart, { ecmaVersion: 'latest' });
  if (
    parsed.type === 'SequenceExpression'
    && isTrivia(source.slice(expressionStart, parsed.start))
  ) {
    return parsed.expressions[0];
  }
  return parsed;
}

function findChildAt(node, offset) {
  let child = null;

  for (const [key, value] of Object.entries(node)) {
    if (key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue;
    const candidates = Array.isArray(value) ? value : [value];

    for (const candidate of candidates) {
      if (!isAstNode(candidate)) continue;
      if (candidate.start > offset || offset >= candidate.end) continue;
      if (!child || candidate.end - candidate.start < child.end - child.start) {
        child = candidate;
      }
    }
  }

  return child;
}

function addDeclarationBindings(declaration, offset, bindings) {
  for (const declarator of declaration.declarations) {
    if (!isAstNode(declarator) || declarator.start >= offset) break;
    if (declarator.id?.type !== 'Identifier') continue;

    if (declarator.init) {
      if (declarator.init.end <= offset) {
        bindings.set(declarator.id.name, declarator.init);
      }
      continue;
    }

    if (declarator.end <= offset) {
      bindings.set(declarator.id.name, undefined);
    }
  }
}

function collectBindings(node, offset, bindings) {
  if (!isAstNode(node) || offset < node.start || offset > node.end) return;

  if (Array.isArray(node.body)) {
    for (const statement of node.body) {
      if (!isAstNode(statement) || statement.start >= offset) break;
      if (statement.type === 'VariableDeclaration') {
        addDeclarationBindings(statement, offset, bindings);
      }
    }
  }

  const child = findChildAt(node, offset);
  if (child) collectBindings(child, offset, bindings);
}

function bindingsAt(ast, offset, initial) {
  const bindings = new Map();

  if (initial instanceof Map) {
    for (const [name, value] of initial) bindings.set(name, value);
  } else if (initial && typeof initial === 'object') {
    for (const [name, value] of Object.entries(initial)) bindings.set(name, value);
  }

  if (!isAstNode(ast) || typeof offset !== 'number') return bindings;
  collectBindings(ast, offset, bindings);
  return bindings;
}

function toBindingMap(bindings) {
  if (!bindings) return new Map();
  if (bindings instanceof Map) return new Map(bindings);
  if (typeof bindings === 'object') return new Map(Object.entries(bindings));
  throw new TypeError('bindings must be a Map or object');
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
  const rootScope = {
    parent: null,
    values: toBindingMap(bindings),
  };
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

  function readIdentifier(current, scope) {
    for (let activeScope = scope; activeScope; activeScope = activeScope.parent) {
      if (!activeScope.values.has(current.name)) continue;

      const binding = activeScope.values.get(current.name);
      if (isAstNode(binding)) {
        if (activeBindings.has(binding)) throw unsupportedAt(current);
        activeBindings.add(binding);
        try {
          return read(binding, rootScope);
        } finally {
          activeBindings.delete(binding);
        }
      }

      if (typeof binding === 'function' || typeof binding === 'symbol') {
        throw unsupportedAt(current);
      }
      return binding;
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
    const localScope = {
      parent: scope,
      values: new Map(),
    };
    const argumentValues = [value, index, rows];

    for (let parameterIndex = 0; parameterIndex < callback.params.length; parameterIndex += 1) {
      const parameter = callback.params[parameterIndex];
      if (parameter?.type !== 'Identifier') throw unsupportedAt(callback);
      localScope.values.set(parameter.name, argumentValues[parameterIndex]);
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
  readLiteral,
  extractLiteral,
  bindingsAt,
  sha256,
};

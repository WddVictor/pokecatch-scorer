const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('internal/deps/acorn/acorn/dist/acorn');
const {
  bindingsAt,
  extractClientExport,
  extractLiteral,
  extractNode,
  readLiteral,
  sha256,
} = require('../lib/client-ast.cjs');

test('extractClientExport reads an assignment under a renamed export identifier', () => {
  const source = 'if (cache.CONFIG == other) throw new Error(); $data2.CONFIG = {value:2};';
  const { owner, node } = extractClientExport(source, 'CONFIG');
  assert.equal(owner, '$data2');
  assert.deepEqual(readLiteral(node, source), { value: 2 });
});

test('extractLiteral reads declarative object literals', () => {
  const source = 'a.X={a:1,b:!0,c:-2,d:`hi`};';

  assert.deepEqual(extractLiteral(source, 'a.X='), {
    a: 1,
    b: true,
    c: -2,
    d: 'hi',
  });
});

test('extractLiteral expands array and object spreads', () => {
  const source = 'a.X={list:[1,...[2,3]],merged:{a:1,...{b:2}},nested:[{...{c:3}}]};';
  const bindings = { extra: [4, 5] };

  assert.deepEqual(extractLiteral('a.Y=[1,...extra];', 'a.Y=', { bindings }), [1, 4, 5]);
  assert.deepEqual(extractLiteral(source, 'a.X='), {
    list: [1, 2, 3],
    merged: { a: 1, b: 2 },
    nested: [{ c: 3 }],
  });
});

test('binary + and / evaluate as declarative arithmetic', () => {
  const source = 'a.X={ratio:1/24,sum:1+2,text:"a"+"b"};';

  assert.deepEqual(extractLiteral(source, 'a.X='), {
    ratio: 1 / 24,
    sum: 3,
    text: 'ab',
  });
});

test('conditional, ||, templates, and bound identifiers evaluate', () => {
  const source = [
    'a.X={',
    'yes:flag?1:2,',
    'no:other?1:2,',
    'fallback:empty||"fallback",',
    'keep:name||"fallback",',
    'label:`v${1+2}-${name}`',
    '};',
  ].join('');
  const bindings = {
    flag: true,
    other: false,
    empty: 0,
    name: 'ok',
  };

  assert.deepEqual(extractLiteral(source, 'a.X=', { bindings }), {
    yes: 1,
    no: 2,
    fallback: 'fallback',
    keep: 'ok',
    label: 'v3-ok',
  });
});

test('expression-bodied map and flatMap evaluate with arrow bindings', () => {
  assert.deepEqual(
    extractLiteral('a.X=[1,3].map(v=>({v}));', 'a.X='),
    [{ v: 1 }, { v: 3 }],
  );

  const source = [
    'a.X={',
    'mapped:[1,3].map((v,i)=>({v,i})),',
    'flat:[1,2].flatMap(v=>[v,v+1])',
    '};',
  ].join('');

  assert.deepEqual(extractLiteral(source, 'a.X='), {
    mapped: [{ v: 1, i: 0 }, { v: 3, i: 1 }],
    flat: [1, 2, 2, 3],
  });
});

test('bindingsAt collects prior declarations from enclosing scopes', () => {
  const source = [
    'const base = 10;',
    '{',
    '  const value = base + 2;',
    '  a.X=value;',
    '}',
  ].join('\n');
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start, new Map([['seed', 7]]));

  assert.equal(bindings.get('seed'), 7);
  assert.deepEqual(readLiteral(node, source, { bindings }), 12);
});

test('bindingsAt applies inner-scope shadowing', () => {
  const source = 'const x = 1; { const x = 5; a.X=x; }';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);

  assert.deepEqual(readLiteral(node, source, { bindings }), 5);
});

test('bound initializers evaluate in their defining lexical scope', () => {
  const source = '{ const A=1; const B=A; { const A=2; a.X=B; } }';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);

  assert.equal(readLiteral(node, source, { bindings }), 1);
});

test('function-local var shadows outer bindings before its initializer', () => {
  const source = 'const x=1; function f(){ a.X=x; var x=2; }';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);

  assert.equal(readLiteral(node, source, { bindings }), undefined);
});

test('for-of bindings resolve statically single literal iterations', () => {
  const bareSource = 'for (const x of [7]) { a.X=x; }';
  const bareAst = parse(bareSource, { ecmaVersion: 'latest' });
  const bareNode = extractNode(bareSource, 'a.X=');
  const bareBindings = bindingsAt(bareAst, bareNode.start);
  assert.equal(readLiteral(bareNode, bareSource, { bindings: bareBindings }), 7);

  const ofSource = 'const x=1; for (const x of [7]) { a.X=x; }';
  const ofAst = parse(ofSource, { ecmaVersion: 'latest' });
  const ofNode = extractNode(ofSource, 'a.X=');
  const ofBindings = bindingsAt(ofAst, ofNode.start);
  assert.equal(readLiteral(ofNode, ofSource, { bindings: ofBindings }), 7);
});

test('ambiguous or mutable loop bindings fail loudly', () => {
  const multiSource = 'const x=1; for (const x of [7,8]) { a.X=x; }';
  const multiAst = parse(multiSource, { ecmaVersion: 'latest' });
  const multiNode = extractNode(multiSource, 'a.X=');
  const multiBindings = bindingsAt(multiAst, multiNode.start);
  assert.throws(
    () => readLiteral(multiNode, multiSource, { bindings: multiBindings }),
    /Unsupported data expression/,
  );

  const mutableOfSource = 'const x=1; for (let x of [7]) { a.X=x; }';
  const mutableOfAst = parse(mutableOfSource, { ecmaVersion: 'latest' });
  const mutableOfNode = extractNode(mutableOfSource, 'a.X=');
  const mutableOfBindings = bindingsAt(mutableOfAst, mutableOfNode.start);
  assert.throws(
    () => readLiteral(mutableOfNode, mutableOfSource, { bindings: mutableOfBindings }),
    /Unsupported data expression/,
  );

  const mutableForSource = 'const x=1; for (let x=7; false;) { a.X=x; }';
  const mutableForAst = parse(mutableForSource, { ecmaVersion: 'latest' });
  const mutableForNode = extractNode(mutableForSource, 'a.X=');
  const mutableForBindings = bindingsAt(mutableForAst, mutableForNode.start);
  assert.throws(
    () => readLiteral(mutableForNode, mutableForSource, { bindings: mutableForBindings }),
    /Unsupported data expression/,
  );
});

test('for-loop initializers see earlier loop-local bindings', () => {
  const source = 'const a=9; for (let a=1, b=(a.X=a); ; ) {}';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);
  assert.equal(readLiteral(node, source, { bindings }), 1);

  const bareSource = 'for (let a=1, b=(a.X=a); ; ) {}';
  const bareAst = parse(bareSource, { ecmaVersion: 'latest' });
  const bareNode = extractNode(bareSource, 'a.X=');
  const bareBindings = bindingsAt(bareAst, bareNode.start);
  assert.equal(readLiteral(bareNode, bareSource, { bindings: bareBindings }), 1);

  const tdzSource = 'const a=9; for (let a=(a.X=a); ; ) {}';
  const tdzAst = parse(tdzSource, { ecmaVersion: 'latest' });
  const tdzNode = extractNode(tdzSource, 'a.X=');
  const tdzBindings = bindingsAt(tdzAst, tdzNode.start);
  assert.throws(
    () => readLiteral(tdzNode, tdzSource, { bindings: tdzBindings }),
    /Unsupported data expression/,
  );
});

test('catch and parameter bindings fail loudly when runtime values are unresolved', () => {
  const catchSource = 'const error=1; try {} catch (error) { a.X=error; }';
  const catchAst = parse(catchSource, { ecmaVersion: 'latest' });
  const catchNode = extractNode(catchSource, 'a.X=');
  const catchBindings = bindingsAt(catchAst, catchNode.start);
  assert.throws(
    () => readLiteral(catchNode, catchSource, { bindings: catchBindings }),
    /Unsupported data expression/,
  );

  const parameterSource = 'const x=1; function f(x){ a.X=x; }';
  const parameterAst = parse(parameterSource, { ecmaVersion: 'latest' });
  const parameterNode = extractNode(parameterSource, 'a.X=');
  const parameterBindings = bindingsAt(parameterAst, parameterNode.start);
  assert.throws(
    () => readLiteral(parameterNode, parameterSource, { bindings: parameterBindings }),
    /Unsupported data expression/,
  );
});

test('lexical bindings distinguish initialized undefined from TDZ and destructuring', () => {
  const undefinedSource = 'let x; a.X=x;';
  const undefinedAst = parse(undefinedSource, { ecmaVersion: 'latest' });
  const undefinedNode = extractNode(undefinedSource, 'a.X=');
  const undefinedBindings = bindingsAt(undefinedAst, undefinedNode.start);
  assert.equal(
    readLiteral(undefinedNode, undefinedSource, { bindings: undefinedBindings }),
    undefined,
  );

  const tdzSource = 'const x=1; { a.X=x; const x=2; }';
  const tdzAst = parse(tdzSource, { ecmaVersion: 'latest' });
  const tdzNode = extractNode(tdzSource, 'a.X=');
  const tdzBindings = bindingsAt(tdzAst, tdzNode.start);
  assert.throws(
    () => readLiteral(tdzNode, tdzSource, { bindings: tdzBindings }),
    /Unsupported data expression/,
  );

  const destructuredSource = 'const { x } = { x: 1 }; a.X=x;';
  const destructuredAst = parse(destructuredSource, { ecmaVersion: 'latest' });
  const destructuredNode = extractNode(destructuredSource, 'a.X=');
  const destructuredBindings = bindingsAt(destructuredAst, destructuredNode.start);
  assert.throws(
    () => readLiteral(destructuredNode, destructuredSource, { bindings: destructuredBindings }),
    /Unsupported data expression/,
  );
});

test('bindingsAt hoists var declarations from preceding sibling blocks', () => {
  const programSource = '{ var x=7; } a.X=x;';
  const programAst = parse(programSource, { ecmaVersion: 'latest' });
  const programNode = extractNode(programSource, 'a.X=');
  const programBindings = bindingsAt(programAst, programNode.start, { x: 1 });
  assert.equal(readLiteral(programNode, programSource, { bindings: programBindings }), 7);

  const functionSource = 'const x=1; function f(){ { var x=7; } a.X=x; }';
  const functionAst = parse(functionSource, { ecmaVersion: 'latest' });
  const functionNode = extractNode(functionSource, 'a.X=');
  const functionBindings = bindingsAt(functionAst, functionNode.start);
  assert.equal(readLiteral(functionNode, functionSource, { bindings: functionBindings }), 7);
});

test('hoisted loop var bindings fail loudly instead of fabricating undefined', () => {
  const ofSource = 'for (var x of [7]) {} a.X=x;';
  const ofAst = parse(ofSource, { ecmaVersion: 'latest' });
  const ofNode = extractNode(ofSource, 'a.X=');
  const ofBindings = bindingsAt(ofAst, ofNode.start);
  assert.throws(
    () => readLiteral(ofNode, ofSource, { bindings: ofBindings }),
    /Unsupported data expression/,
  );

  const inSource = 'for (var x in { a: 1 }) {} a.X=x;';
  const inAst = parse(inSource, { ecmaVersion: 'latest' });
  const inNode = extractNode(inSource, 'a.X=');
  const inBindings = bindingsAt(inAst, inNode.start);
  assert.throws(
    () => readLiteral(inNode, inSource, { bindings: inBindings }),
    /Unsupported data expression/,
  );

  const destructuredSource = 'for (var { x } of [[7]]) {} a.X=x;';
  const destructuredAst = parse(destructuredSource, { ecmaVersion: 'latest' });
  const destructuredNode = extractNode(destructuredSource, 'a.X=');
  const destructuredBindings = bindingsAt(destructuredAst, destructuredNode.start);
  assert.throws(
    () => readLiteral(destructuredNode, destructuredSource, { bindings: destructuredBindings }),
    /Unsupported data expression/,
  );
});

test('var initializers evaluate in the lexical scope of their declaration', () => {
  const source = 'function f(){ { const value=2; var x=value; } a.X=x; }';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);

  assert.equal(readLiteral(node, source, { bindings }), 2);
});

test('bindingsAt preserves Map overrides after scope collection', () => {
  const source = 'const known=1; a.X=external.value;';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);

  bindings.set('external', { value: 9 });
  assert.equal(readLiteral(node, source, { bindings }), 9);
});

test('readLiteral resolves AST bindings inside mapped expressions', () => {
  const source = 'const base = 10, xs = [1, 3]; a.X=xs.map(v => v + base);';
  const ast = parse(source, { ecmaVersion: 'latest' });
  const node = extractNode(source, 'a.X=');
  const bindings = bindingsAt(ast, node.start);

  assert.deepEqual(readLiteral(node, source, { bindings }), [11, 13]);
});

test('member access reads own properties from bound data', () => {
  const source = 'a.X={first:data.items[0].name,missing:fallback.empty||"none"};';
  const bindings = {
    data: { items: [{ name: 'pikachu' }] },
    fallback: {},
  };

  assert.deepEqual(extractLiteral(source, 'a.X=', { bindings }), {
    first: 'pikachu',
    missing: 'none',
  });
  assert.throws(
    () => extractLiteral('a.X=value.constructor;', 'a.X=', { bindings: { value: {} } }),
    /Unsupported data expression/,
  );
});

test('readLiteral skips ignored object keys without evaluating them', () => {
  const source = 'a.X={keep:1,pool:runGame()};';
  const node = extractNode(source, 'a.X=');

  assert.deepEqual(readLiteral(node, source, { ignoreKeys: ['pool'] }), { keep: 1 });
});

test('a self-invoking function throws Unsupported data expression', () => {
  assert.throws(
    () => extractLiteral('a.X=(function(){return 1})();', 'a.X='),
    /Unsupported data expression/,
  );
});

test('arbitrary calls and operators are rejected', () => {
  assert.throws(
    () => extractLiteral('a.X=runGame();', 'a.X='),
    /Unsupported data expression/,
  );
  assert.throws(
    () => extractLiteral('a.X=[1].filter(v=>v);', 'a.X='),
    /Unsupported data expression/,
  );
  assert.throws(
    () => extractLiteral('a.X=[1].map(v=>{return v;});', 'a.X='),
    /Unsupported data expression/,
  );
  assert.throws(
    () => extractLiteral('a.X=2*3;', 'a.X='),
    /Unsupported data expression/,
  );
});

test('extractNode unwraps comma sequences and accepts regexp markers', () => {
  const source = 'a=1,a.X=  {ok:2},b=3;';
  const node = extractNode(source, 'a.X=');

  assert.equal(node.type, 'ObjectExpression');
  assert.deepEqual(readLiteral(node, source), { ok: 2 });

  const labeled = 'prefix:CHAPTERS:[1,2]';
  const chapterNode = extractNode(labeled, /CHAPTERS:(?=\[)/);
  assert.deepEqual(readLiteral(chapterNode, labeled), [1, 2]);
  assert.throws(() => extractNode(source, 'a.MISSING='), /Missing a\.MISSING=/);
});

test('sha256 hashes text with SHA-256', () => {
  assert.equal(
    sha256('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

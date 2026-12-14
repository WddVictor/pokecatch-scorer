const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('internal/deps/acorn/acorn/dist/acorn');
const {
  bindingsAt,
  extractLiteral,
  extractNode,
  readLiteral,
  sha256,
} = require('../lib/client-ast.cjs');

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

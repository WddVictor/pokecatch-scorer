const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('package.json declares the scaffold scripts', () => {
  const pkg = JSON.parse(read('package.json'));

  assert.equal(
    pkg.scripts.test,
    'TZ=Asia/Shanghai node --expose-internals --test tests/*.test.js',
  );
  assert.equal(
    pkg.scripts.fetch,
    'node --expose-internals scripts/fetch-game.cjs',
  );
  assert.equal(
    pkg.scripts.update,
    'node --expose-internals scripts/update.cjs',
  );
  assert.equal(
    pkg.scripts.check,
    'node --expose-internals scripts/check.cjs',
  );
});

test('.gitignore excludes raw game inputs', () => {
  const lines = read('.gitignore').split(/\r?\n/);

  assert.ok(lines.includes('dev/local/'));
});

test('README links to the live site', () => {
  assert.match(
    read('README.md'),
    /https:\/\/wddvictor\.github\.io\/pokecatch-scorer\//,
  );
});

test('scoring guide explains the 0–200 scale', () => {
  const scoring = read('docs/scoring.md');

  assert.ok(scoring.includes('0–200'));
});

test('site icon is a vector SVG', () => {
  const icon = read('docs/icon.svg');

  assert.match(icon, /^<svg\b/);
  assert.match(icon, /\bviewBox="0 0 256 256"/);
});

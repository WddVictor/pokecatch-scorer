const test = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('../package.json');
const pinned = require('../lib/published-tastes.json');
const { recommendTaste } = require('../lib/score-tastes.cjs');

const pair = { up: 'atk', down: 'spe' };
const previous = { version: '1.1.0', forVersion: '1.2.0', pairs: { 383: { up: 'atk', down: 'spa' } } };
const manifest = (version, pokemon, count = pokemon.length) => 'window.SCORES = ' + JSON.stringify({ meta: { version }, pokemon, tower: { o: Array(count).fill(100) } }) + ';\n';

test('the committed taste history belongs to this release and contains valid pairs', () => {
  assert.equal(pinned.forVersion, pkg.version);
  const { validateHistory } = require('../scripts/published-tastes.cjs');
  validateHistory(pinned);
  assert.throws(() => validateHistory({ ...previous, pairs: {} }), /empty/i);
  assert.throws(() => validateHistory({ ...previous, pairs: { 1: { up: 'hp', down: 'spe' } } }), /flavor/);
});

test('only the last published pairs are used, keyed by form ID, including unranked forms', async () => {
  const { releaseHistory } = require('../scripts/published-tastes.cjs');
  const text = manifest('1.2.0', [
    { id: 64904, dex: 649, ranked: false, taste: { up: 'spa', down: 'spe', overall: 9 } },
    { id: 383, taste: { ...pair, deltas: {} } },
  ]);
  const next = await releaseHistory(previous, '1.2.1', async () => text);
  assert.deepEqual(next, { version: '1.2.0', forVersion: '1.2.1', pairs: {
    383: pair, 64904: { up: 'spa', down: 'spe' },
  } });
  const choices = [
    { up: 'spd', down: 'spe', deltas: { bosses: 3.1, tower: 2 } },
    { ...pair, deltas: { bosses: 3, tower: 2 } },
  ];
  assert.equal(recommendTaste(choices, null, next.pairs[383]).up, 'atk');
  assert.equal(recommendTaste(choices, null, next.pairs[649]).up, 'spd');
  assert.equal(await releaseHistory(next, '1.2.1', () => assert.fail('same-version rebuild fetched history')), next);
});

test('a later release rejects broken, older or self-referential published data', async () => {
  const { releaseHistory } = require('../scripts/published-tastes.cjs');
  const row = { id: 383, taste: pair };
  for (const text of [
    'window.SCORES = doSomething();',
    manifest('1.2.1', [row]), manifest('1.3.0', [row]), manifest('1.0.0', [row]),
    manifest('1.2.0', []), manifest('1.2.0', [row, row]),
    manifest('1.2.0', [{ id: 1 }]), manifest('1.2.0', [{ ...row, id: null }]),
    manifest('1.2.0', [{ ...row, taste: { up: 'atk', down: 'atk' } }]),
  ]) {
    await assert.rejects(releaseHistory(previous, '1.2.1', async () => text));
  }
  const next = await releaseHistory(previous, '1.10.0', async () => manifest('1.9.0', [row]));
  assert.equal(next.version, '1.9.0');
});

test('checks, validation and custom output never fetch or rotate the release history', async () => {
  const { historyForUpdate } = require('../scripts/update.cjs');
  const unexpected = () => assert.fail('unexpected fetch');
  for (const options of [{ out: 'preview.js' }, { validateOnly: true }]) {
    assert.equal(await historyForUpdate(options, previous, '1.2.1', unexpected), previous);
  }
  await assert.rejects(historyForUpdate({ check: true }, previous, '1.2.1', unexpected), /history.*1\.2\.1/);
  assert.equal(await historyForUpdate({ check: true }, previous, '1.2.0', unexpected), previous);
  const load = () => manifest('1.2.0', [{ id: 383, taste: pair }]);
  const next = await historyForUpdate({}, previous, '1.2.1', load);
  assert.deepEqual(next.pairs[383], pair);
  assert.equal(await historyForUpdate({}, next, '1.2.1', unexpected), next);
});

test('rejects dropped forms even when the remaining rows are valid', async () => {
  const { releaseHistory } = require('../scripts/published-tastes.cjs');
  const partial = manifest('1.2.0', [{ id: 383, taste: pair }], 2);
  await assert.rejects(releaseHistory(previous, '1.2.1', () => partial), /roster/);
});

test('an unpublished build can be skipped only with the unchanged last live history', async () => {
  const { releaseHistory, serializeHistory, validateHistory } = require('../scripts/published-tastes.cjs');
  const live = manifest(previous.version, [{ id: 383, taste: previous.pairs[383] }]);
  const saved = await releaseHistory(previous, '1.2.1', () => live);
  assert.deepEqual(saved, { ...previous, forVersion: '1.2.1' });
  assert.deepEqual(JSON.parse(serializeHistory(saved)), saved);
  assert.throws(() => validateHistory(saved, '1.2.2'), /history.*1\.2\.2/);
  const altered = manifest(previous.version, [{ id: 383, taste: pair }]);
  await assert.rejects(releaseHistory(previous, '1.2.1', () => altered), /changed/);
});

test('offline history only accepts a full deployment commit, never a worktree file or branch', async () => {
  const { historyForUpdate } = require('../scripts/update.cjs');
  for (const publishedRevision of ['docs/scores.js', 'HEAD', 'abc12345', '--help', '']) {
    await assert.rejects(historyForUpdate({ publishedRevision }, previous, '1.2.1',
      () => assert.fail('offline')), /commit SHA/);
  }
});

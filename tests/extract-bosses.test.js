const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractPokemon } = require('../lib/extract-pokemon.cjs');
const { extractBosses } = require('../lib/extract-bosses.cjs');
const fixture = require('./fixtures/mini-client.cjs');

const extracted = extractPokemon(fixture);
const buildBosses = (clientSource) => extractBosses({
  clientSource,
  pokemon: extracted.pokemon,
  moves: extracted.moves,
  constants: extracted.constants,
});

test('extracts elite bosses, skips noElite and drive zones, and resolves moves and HP', () => {
  const bosses = buildBosses(fixture.clientSource);
  assert.deepEqual(bosses, [{
    id: 3,
    pokemonId: 3,
    region: 'kanto',
    hpMult: 10,
    counterMoveId: 'ember',
    burstMoveId: 'aeroblast',
  }]);
});

test('defaults missing counter and burst move IDs to null', () => {
  const withoutCounter = buildBosses(fixture.clientSource.replace('counter:"ember",', ''));
  assert.equal(withoutCounter[0].counterMoveId, null);
  assert.equal(withoutCounter[0].burstMoveId, 'aeroblast');

  const withoutBurst = buildBosses(fixture.clientSource.replace(',burst:"aeroblast"', ''));
  assert.equal(withoutBurst[0].counterMoveId, 'ember');
  assert.equal(withoutBurst[0].burstMoveId, null);
});

test('fails loudly when an explicit boss move does not exist', () => {
  const source = fixture.clientSource.replace('counter:"ember"', 'counter:"missing-move"');
  assert.throws(() => buildBosses(source), /Unknown boss counter move missing-move/);
});

test('fails loudly when the LegendZones anchor is missing', () => {
  const source = fixture.clientSource.replace('a.LegendZones={', 'a.BrokenZones={');
  assert.throws(() => buildBosses(source), /Missing a\.LegendZones=/);
});

const localDir = path.join(__dirname, '..', 'dev', 'local');
const bundlePath = path.join(localDir, 'bundle-app.js');
const zhPath = path.join(localDir, 'lang-zh-Hans.js');
const enPath = path.join(localDir, 'lang-en.js');

test(
  'real client smoke check yields more than 40 bosses with valid references',
  { skip: !fs.existsSync(bundlePath) },
  () => {
    const real = extractPokemon({
      clientSource: fs.readFileSync(bundlePath, 'utf8'),
      zhSource: fs.readFileSync(zhPath, 'utf8'),
      enSource: fs.readFileSync(enPath, 'utf8'),
    });
    const bosses = extractBosses({
      clientSource: fs.readFileSync(bundlePath, 'utf8'),
      pokemon: real.pokemon,
      moves: real.moves,
      constants: real.constants,
    });
    const pokemonIds = new Set(real.pokemon.map((entry) => entry.id));
    const moveIds = new Set(real.moves.map((entry) => entry.id));
    assert.ok(bosses.length > 40, `expected >40 bosses, got ${bosses.length}`);
    assert.ok(bosses.every((boss) => pokemonIds.has(boss.pokemonId)));
    assert.ok(bosses.every((boss) => boss.counterMoveId == null || moveIds.has(boss.counterMoveId)));
    assert.ok(bosses.every((boss) => boss.burstMoveId == null || moveIds.has(boss.burstMoveId)));
  },
);

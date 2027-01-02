const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractPokemon } = require('../lib/extract-pokemon.cjs');
const { extractBosses } = require('../lib/extract-bosses.cjs');
const { createRules } = require('../lib/rules.cjs');
const { scoreBosses } = require('../lib/score-bosses.cjs');
const { createGameData } = require('../lib/game-data.cjs');
const fixture = require('./fixtures/mini-client.cjs');

const extracted = extractPokemon(fixture);
const buildBosses = (clientSource) => extractBosses({
  clientSource,
  pokemon: extracted.pokemon,
  moves: extracted.moves,
  constants: extracted.constants,
});

test('extracts elite bosses from ZONES and MEGA_ZONES, skips noElite/drive/wb zones, and resolves moves and HP', () => {
  const bosses = buildBosses(fixture.clientSource);
  assert.deepEqual(bosses, [
    {
      id: 3,
      pokemonId: 3,
      region: 'kanto',
      rank: 5,
      hpMult: 5.625,
      powerMult: 0.75,
      counterMoveId: 'ember',
      burstMoveId: 'aeroblast',
    },
    {
      id: 701,
      pokemonId: 701,
      region: 'kalos',
      rank: 5,
      hpMult: 7.5,
      powerMult: 1.25,
      counterMoveId: null,
      burstMoveId: 'ember',
    },
  ]);
});

test('includes Mega Raid MEGA_ZONES because they use elite-5 knobs', () => {
  const bosses = buildBosses(fixture.clientSource);
  const mega = bosses.find((boss) => boss.id === 701);
  assert.ok(mega);
  assert.equal(mega.pokemonId, 701);
  assert.equal(mega.region, 'kalos');
  assert.equal(mega.hpMult, 7.5);
  assert.equal(mega.burstMoveId, 'ember');
});

test('Elite knobs prefer a species adjustment and use the zone adjustment for an unlisted species', () => {
  const source = fixture.clientSource.replace('id:3,hp:8', 'id:3,boss:2,hp:8');
  assert.equal(buildBosses(source)[0].powerMult, 0.75);

  const speciesSource = source.replace('D={3:', 'D={2:[[1,1],[1,1],[1,1],[1,1],[1,.5]],3:');
  assert.equal(buildBosses(speciesSource)[0].hpMult, 7.5);
  assert.equal(buildBosses(speciesSource)[0].powerMult, 0.625);
});

test('Elite zone overrides use the species tier entry before the general tier entry', () => {
  const source = fixture.clientSource.replace('id:3,hp:8', 'id:3,elite:{5:{hp:9,power:.9},3:{5:{power:.4}}},hp:8');
  const [speciesBoss] = buildBosses(source);
  assert.equal(speciesBoss.powerMult, 0.4);
  assert.equal(speciesBoss.hpMult, 5.625);

  const [zoneBoss] = buildBosses(source.replace('id:3,elite:', 'id:3,boss:2,elite:'));
  assert.equal(zoneBoss.hpMult, 9);
  assert.equal(zoneBoss.powerMult, 0.9);
});

test('excludes wb world-boss zones from elite bosses', () => {
  const bosses = buildBosses(fixture.clientSource);
  assert.ok(!bosses.some((boss) => boss.id === 105 || boss.pokemonId === 1));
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
  assert.throws(() => buildBosses(source), /Missing client export LegendZones/);
});

test('fails loudly when the client Elite adjustment table is missing', () => {
  const source = fixture.clientSource.replace(',ELITE_ADJ:D', '');
  assert.throws(() => buildBosses(source), /Missing LegendZones.ELITE_ADJ/);
});

test('resolves LegendZones data declared in the enclosing function scope', () => {
  const legacyTail = 'return{ZONES:W,ROAM_ZONES:le,MEGA_ZONES:MZ}'
    + '}(),a.LegendZones={ZONES:W,ROAM_ZONES:le,MEGA_ZONES:MZ,ELITE_ADJ:D};';
  const source = fixture.clientSource.replace(
    legacyTail,
    'a.LegendZones={ZONES:W,ROAM_ZONES:le,MEGA_ZONES:MZ,ELITE_ADJ:D}'
    + '}();',
  );
  assert.notEqual(source, fixture.clientSource);
  assert.deepEqual(buildBosses(source), buildBosses(fixture.clientSource));
});

const localDir = path.join(__dirname, '..', 'dev', 'local');
const bundlePath = path.join(localDir, 'bundle-app.js');
const zhPath = path.join(localDir, 'lang-zh-Hans.js');
const zhHantPath = path.join(localDir, 'lang-zh-Hant.js');
const enPath = path.join(localDir, 'lang-en.js');

test(
  'real client smoke check yields more than 40 bosses with valid references',
  { skip: !fs.existsSync(bundlePath) },
  () => {
    const clientSource = fs.readFileSync(bundlePath, 'utf8');
    const real = extractPokemon({
      clientSource,
      zhSource: fs.readFileSync(zhPath, 'utf8'),
      enSource: fs.readFileSync(enPath, 'utf8'),
    });
    const bosses = extractBosses({
      clientSource,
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

test(
  'verified client snapshots score Elite V Mewtwo with ranked HP and a burst fallback',
  { skip: ![bundlePath, zhPath, zhHantPath, enPath].every(fs.existsSync) },
  (context) => {
    const real = createGameData({
      clientSource: fs.readFileSync(bundlePath, 'utf8'),
      localeSources: {
        'zh-Hans': fs.readFileSync(zhPath, 'utf8'),
        'zh-Hant': fs.readFileSync(zhHantPath, 'utf8'),
        en: fs.readFileSync(enPath, 'utf8'),
      },
    });
    const rebalancedVersions = ['0.6.40', '0.6.401', '0.6.421'];
    const verifiedVersions = ['0.6.25', '0.6.251', '0.6.252', '0.6.292', '0.6.35', '0.6.351', '0.6.353', ...rebalancedVersions];
    if (!verifiedVersions.includes(real.meta.clientVersion)) {
      return context.skip('Mewtwo reference is for clients ' + verifiedVersions.join(', '));
    }
    const { bosses } = real;
    const mewtwo = bosses.find((boss) => boss.id === 150);
    const rebalanced = rebalancedVersions.includes(real.meta.clientVersion);
    assert.deepEqual([mewtwo.rank, mewtwo.hpMult, mewtwo.powerMult], rebalanced
      ? [5, 2.7 * 0.718, real.meta.clientVersion === '0.6.421' ? 1.63 : 2.141]
      : [5, 6, 0.60]);
    const gameData = { ...real, bosses: [mewtwo] };
    const umbreon = real.pokemon.find((mon) => mon.id === 197);
    const { bosses: [scored] } = scoreBosses(gameData, createRules(gameData), { candidates: [umbreon] });
    assert.equal(scored.hp, 1617);
    assert.equal(scored.bhp, rebalanced ? 14106.2229 : 43659);
    assert.equal(real.moves[scored.burst].id, 'psystrike');
    assert.equal(real.moves[scored.x[0][9]].id, 'aura-sphere');
    assert.ok(scored.x[0][10] > 0);
  },
);

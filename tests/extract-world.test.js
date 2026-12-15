const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractPokemon } = require('../lib/extract-pokemon.cjs');
const { CLIENT_PACK_LOCALES } = require('../docs/i18n.js');
const { createGameData } = require('../lib/game-data.cjs');
const { buildTowerPool, towerStatMult } = require('../lib/score-tower.cjs');
const { validateGameData } = require('../lib/validate.cjs');
const {
  extractBiomes,
  extractLeague,
  extractRegions,
  extractTower,
} = require('../lib/extract-world.cjs');
const world = require('../lib/extract-world.cjs');
const fixture = require('./fixtures/mini-client.cjs');

const mini = extractPokemon(fixture);

function approx(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`,
  );
}

test('does not export the removed Chasm extractor', () => {
  assert.equal(Object.hasOwn(world, 'extractChasm'), false);
});

test('extracts six translated biomes with top-10 Sinnoh BST guards', () => {
  const biomes = extractBiomes({
    constants: mini.constants,
    pokemon: mini.pokemon,
    localeUi: mini.localeUi,
  });

  assert.deepEqual(
    biomes.map((biome) => biome.id),
    ['flooded', 'volcanic', 'crystal', 'dark', 'ancient', 'galleries'],
  );
  const flooded = biomes.find((biome) => biome.id === 'flooded');
  assert.deepEqual(flooded.names, {
    'zh-Hans': '水淹',
    'zh-Hant': '[繁] Flooded',
    en: 'Flooded',
  });
  assert.deepEqual(flooded.types, ['water', 'grass', 'electric']);
  assert.deepEqual(flooded.guardIds, [401, 402, 403, 404, 405, 406, 407, 408, 409, 410]);
  assert.equal(flooded.guardIds.includes(411), false);

  const volcanic = biomes.find((biome) => biome.id === 'volcanic');
  assert.deepEqual(volcanic.guardIds, [412, 413, 419]);

  const pokemonById = new Map(mini.pokemon.map((entry) => [entry.id, entry]));
  for (const biome of biomes) {
    assert.ok(Object.values(biome.names).every((name) => typeof name === 'string' && name));
    assert.ok(biome.guardIds.length > 0);
    for (const id of biome.guardIds) {
      const mon = pokemonById.get(id);
      assert.ok(mon);
      assert.equal(mon.region, 'sinnoh');
      assert.ok(mon.types.some((type) => biome.types.includes(type)));
    }
  }
});

test('builds tower configuration from TOWER constants', () => {
  const tower = extractTower(mini.constants);
  assert.deepEqual(tower, {
    maxDex: 721,
    bossEvery: 10,
    bossTop: 8,
    size: 3,
    rankMax: 5,
    rankStat: 1.15,
    overPt: 0.1,
    rankCurve: [[35, 0], [65, 3], [85, 6], [160, 15]],
    levelStart: 50,
    levelStep: 1.5,
    levelMax: 100,
  });
  assert.throws(
    () => extractTower({ ...mini.constants, tower: undefined }),
    /TOWER/,
  );
});

test('extracts TOWER.RANKS.OVER_PT and uses a non-default overshoot curve', () => {
  const clientSource = fixture.clientSource.replace('OVER_PT:.1', 'OVER_PT:.25');
  const custom = createGameData({
    ...fixture,
    clientSource,
    now: '2026-12-15T00:00:00.000Z',
  });
  const defaults = createGameData({
    ...fixture,
    now: '2026-12-15T00:00:00.000Z',
  });

  assert.equal(defaults.tower.overPt, 0.1);
  assert.equal(custom.tower.overPt, 0.25);
  approx(towerStatMult(170, defaults.tower), (1.15 ** 5) * 1.1);
  approx(towerStatMult(170, custom.tower), (1.15 ** 5) * 1.25);
});

test('extracts league trainers with translated names and elite-5 power', () => {
  const league = extractLeague({
    clientSource: fixture.clientSource,
    pokemon: mini.pokemon,
    localeUi: mini.localeUi,
    constants: mini.constants,
  });

  assert.equal(league.length, 2);
  const olga = league.find((entry) => entry.leaderKey === 'Olga');
  assert.equal(olga.names.en, 'Lorelei');
  assert.equal(olga.names['zh-Hans'], '科拿');
  assert.equal(olga.names['zh-Hant'], '[繁] Lorelei');
  assert.equal(olga.region, 'kanto');
  assert.equal(olga.type, 'ice');
  assert.equal(olga.champion, false);
  assert.deepEqual(olga.team, [1, 2]);
  approx(olga.power, 0.45);

  const blue = league.find((entry) => entry.leaderKey === 'Blue');
  assert.equal(blue.names['zh-Hans'], '青绿');
  assert.equal(blue.names.en, 'Blue');
  assert.equal(blue.champion, true);
  assert.deepEqual(blue.team, [3]);
  approx(blue.power, 2.15);
});

test('skips unreadable league chapters and records each gym in double chapters', () => {
  const clientSource = fixture.clientSource.replace(
    'CHAPTERS:[',
    'CHAPTERS:[' +
      '{name:"Broken",reg:"kanto",league:true,steps:[{kind:"gym",leader:"Broken",type:"fire",power:1,team:missingRef()}]},' +
      '{name:"Double",reg:"johto",league:true,steps:[' +
        '{kind:"gym",leader:"Olga",type:"ice",power:1,team:[[1,50]]},' +
        '{kind:"gym",leader:"Blue",type:"normal",champion:true,power:1,team:[[2,50]]}' +
      ']},',
  );

  const league = extractLeague({
    clientSource,
    pokemon: mini.pokemon,
    localeUi: mini.localeUi,
    constants: mini.constants,
  });

  assert.equal(league.some((entry) => entry.leaderKey === 'Broken'), false);
  assert.equal(league.length, 4);
  assert.deepEqual(
    league.filter((entry) => entry.region === 'johto').map((entry) => entry.leaderKey),
    ['Olga', 'Blue'],
  );
});

test('extracts translated playable regions and skips entries without keys or dex ranges', () => {
  const regions = extractRegions({
    clientSource: fixture.clientSource,
    localeUi: mini.localeUi,
  });
  assert.equal(regions.length, 6);
  assert.deepEqual(regions.find((region) => region.key === 'unova'), {
    key: 'unova',
    names: {
      'zh-Hans': '合众',
      'zh-Hant': '[繁] Unova',
      en: 'Unova',
    },
    dex: [494, 649],
  });
  assert.equal(regions.some((region) => !region.key), false);
});

test('keeps Ditto and non-fully-evolved Porygon out of opponent pools', () => {
  const data = createGameData({
    ...fixture,
    now: '2026-12-15T00:00:00.000Z',
  });
  const ids = new Set(data.pokemon.map((entry) => entry.id));
  const towerPool = buildTowerPool(data);

  assert.equal(ids.has(132), false, 'Ditto must not be in the roster');
  assert.equal(ids.has(137), true, 'Porygon remains a ranked candidate');
  assert.equal(data.pokemon.find((entry) => entry.id === 137).tower, false);
  assert.equal(data.pokemon.find((entry) => entry.id === 137).underground, false);
  assert.equal(towerPool.opponents.some((entry) => entry.mon.id === 132), false);
  assert.equal(towerPool.opponents.some((entry) => entry.mon.id === 137), false);
  assert.equal(towerPool.opponents.some((entry) => entry.mon.id === 233), true);
  assert.equal(towerPool.opponents.some((entry) => entry.mon.id === 474), true);
  for (const biome of data.biomes) {
    assert.equal(biome.guardIds.includes(132), false);
  }
});

const localDir = path.join(__dirname, '..', 'dev', 'local');
const bundlePath = path.join(localDir, 'bundle-app.js');

test(
  'real client smoke check yields complete world data',
  {
    skip: !fs.existsSync(bundlePath)
      || !CLIENT_PACK_LOCALES.every((code) => fs.existsSync(path.join(localDir, `lang-${code}.js`))),
  },
  () => {
    const clientSource = fs.readFileSync(bundlePath, 'utf8');
    const localeSources = Object.fromEntries(
      CLIENT_PACK_LOCALES.map((code) => [
        code,
        fs.readFileSync(path.join(localDir, `lang-${code}.js`), 'utf8'),
      ]),
    );
    const real = extractPokemon({
      clientSource,
      localeSources,
    });
    const biomes = extractBiomes({
      constants: real.constants,
      pokemon: real.pokemon,
      localeUi: real.localeUi,
    });
    const tower = extractTower(real.constants);
    const league = extractLeague({
      clientSource,
      pokemon: real.pokemon,
      localeUi: real.localeUi,
      constants: real.constants,
    });
    const regions = extractRegions({
      clientSource,
      localeUi: real.localeUi,
    });

    assert.ok(real.pokemon.length > 600);
    assert.equal(biomes.length, 6);
    assert.ok(biomes.every((biome) => biome.guardIds.length > 0));
    assert.equal(tower.bossEvery, 10);
    assert.deepEqual(tower.rankCurve[0], [35, 0]);
    assert.ok(league.length > 20);
    assert.equal(regions.length, 6);
  },
);

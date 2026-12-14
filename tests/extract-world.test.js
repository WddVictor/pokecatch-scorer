const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractPokemon } = require('../lib/extract-pokemon.cjs');
const { createGameData } = require('../lib/game-data.cjs');
const { buildTowerPool, towerStatMult } = require('../lib/score-tower.cjs');
const { validateGameData } = require('../lib/validate.cjs');
const {
  extractBiomes,
  extractChasm,
  extractLeague,
  extractRegions,
  extractTower,
} = require('../lib/extract-world.cjs');
const fixture = require('./fixtures/mini-client.cjs');

const mini = extractPokemon(fixture);

function approx(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`,
  );
}

test('extracts six translated biomes with top-10 Sinnoh BST guards', () => {
  const biomes = extractBiomes({
    constants: mini.constants,
    pokemon: mini.pokemon,
    zhUi: mini.zhUi,
    enUi: mini.enUi,
  });

  assert.deepEqual(
    biomes.map((biome) => biome.id),
    ['flooded', 'volcanic', 'crystal', 'dark', 'ancient', 'galleries'],
  );
  const flooded = biomes.find((biome) => biome.id === 'flooded');
  assert.deepEqual(flooded.names, { zh: '水淹', en: 'Flooded' });
  assert.deepEqual(flooded.types, ['water', 'grass', 'electric']);
  assert.deepEqual(flooded.guardIds, [401, 402, 403, 404, 405, 406, 407, 408, 409, 410]);
  assert.equal(flooded.guardIds.includes(411), false);

  const volcanic = biomes.find((biome) => biome.id === 'volcanic');
  assert.deepEqual(volcanic.guardIds, [412, 413, 419]);

  const pokemonById = new Map(mini.pokemon.map((entry) => [entry.id, entry]));
  for (const biome of biomes) {
    assert.ok(biome.names.zh && biome.names.en);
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
    zhUi: mini.zhUi,
    enUi: mini.enUi,
    constants: mini.constants,
  });

  assert.equal(league.length, 2);
  const olga = league.find((entry) => entry.leaderKey === 'Olga');
  assert.deepEqual(olga.names, { zh: '科拿', en: 'Lorelei' });
  assert.equal(olga.region, 'kanto');
  assert.equal(olga.type, 'ice');
  assert.equal(olga.champion, false);
  assert.deepEqual(olga.team, [1, 2]);
  approx(olga.power, 0.45);

  const blue = league.find((entry) => entry.leaderKey === 'Blue');
  assert.deepEqual(blue.names, { zh: '青绿', en: 'Blue' });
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
    zhUi: mini.zhUi,
    enUi: mini.enUi,
    constants: mini.constants,
  });

  assert.equal(league.some((entry) => entry.leaderKey === 'Broken'), false);
  assert.equal(league.length, 4);
  assert.deepEqual(
    league.filter((entry) => entry.region === 'johto').map((entry) => entry.leaderKey),
    ['Olga', 'Blue'],
  );
});

test('extracts heal-delimited chasm segments with wild/trainer stage odds and class types', () => {
  const chasm = extractChasm({
    clientSource: fixture.clientSource,
    pokemon: mini.pokemon,
    constants: mini.constants,
    zhUi: mini.zhUi,
    enUi: mini.enUi,
  });

  assert.equal(chasm.region, 'unova');
  assert.equal(chasm.key, 'grotte-cyclopeenne');
  assert.deepEqual(chasm.names, { zh: '巨人洞窟', en: 'Giant Chasm' });
  assert.deepEqual(chasm.leaderNames, { zh: '阿戴克', en: 'Alder' });
  assert.deepEqual(chasm.firstNames, { zh: '11号道路', en: 'Route 11' });
  assert.equal(chasm.power, 0.99);
  assert.equal(chasm.segments.length, 3);
  assert.equal(chasm.segmentCounts.length, chasm.segments.length);
  [2.5, 1, 2].forEach((count, index) => {
    approx(chasm.segmentCounts[index], count);
  });

  for (const segment of chasm.segments) {
    assert.ok(segment.length > 0);
    approx(segment.reduce((sum, entry) => sum + entry.weight, 0), 1);
    for (const entry of segment) {
      assert.ok(Number.isFinite(entry.pokemonId));
      assert.ok(entry.weight > 0 && Number.isFinite(entry.weight));
    }
  }

  const first = new Map(chasm.segments[0].map((entry) => [entry.pokemonId, entry.weight]));
  approx(first.get(501), 0.3);
  approx(first.get(502), 0.2);
  approx(first.get(503), 0.3);
  approx(first.get(504), 0.2);

  assert.deepEqual(chasm.segments[1].map((entry) => entry.pokemonId), [507]);
  approx(chasm.segments[1][0].weight, 1);
  assert.deepEqual(chasm.segments[2].map((entry) => entry.pokemonId), [509]);
  approx(chasm.segments[2][0].weight, 1);

  assert.deepEqual(chasm.bossTeam, [
    { pokemonId: 3, level: 98 },
    { pokemonId: 2, level: 98 },
    { pokemonId: 1, level: 100 },
  ]);
});

test('validates chasm segmentCounts length against segments', () => {
  const data = createGameData({ ...fixture, now: '2026-12-14T00:00:00.000Z' });
  assert.deepEqual(validateGameData(data), { warnings: [] });

  const mismatch = structuredClone(data);
  mismatch.chasm.segmentCounts.pop();
  assert.throws(
    () => validateGameData(mismatch),
    /segmentCounts/i,
  );

  const missing = structuredClone(data);
  delete missing.chasm.segmentCounts;
  assert.throws(
    () => validateGameData(missing),
    /segmentCounts/i,
  );

  const emptySegmentsMismatch = structuredClone(data);
  emptySegmentsMismatch.chasm.segments = [];
  assert.throws(
    () => validateGameData(emptySegmentsMismatch),
    /segmentCounts/i,
  );
  assert.throws(
    () => validateGameData(emptySegmentsMismatch, { strict: true }),
    /segmentCounts/i,
  );
});

test('fails loudly when the final Unova chasm chapter is missing or changed', () => {
  const missingUnova = fixture.clientSource.replace(
    'reg:"unova",ace:100,lv:[90,99],region:"Route 11 → Grotte Cyclopéenne"',
    'reg:"kalos",ace:100,lv:[90,99],region:"Route 11 → Grotte Cyclopéenne"',
  );
  assert.throws(
    () => extractChasm({
      clientSource: missingUnova,
      pokemon: mini.pokemon,
      constants: mini.constants,
      zhUi: mini.zhUi,
      enUi: mini.enUi,
    }),
    /Unova/i,
  );

  const changedUnova = fixture.clientSource.replace(
    'region:"Route 11 → Grotte Cyclopéenne"',
    'region:"Route 12 → Unknown"',
  );
  assert.throws(
    () => extractChasm({
      clientSource: changedUnova,
      pokemon: mini.pokemon,
      constants: mini.constants,
      zhUi: mini.zhUi,
      enUi: mini.enUi,
    }),
    /Route 11 → Grotte Cyclopéenne/,
  );
});

test('extracts translated playable regions and skips entries without keys or dex ranges', () => {
  const regions = extractRegions({
    clientSource: fixture.clientSource,
    zhUi: mini.zhUi,
    enUi: mini.enUi,
  });
  assert.equal(regions.length, 6);
  assert.deepEqual(regions.find((region) => region.key === 'unova'), {
    key: 'unova',
    names: { zh: '合众', en: 'Unova' },
    dex: [494, 649],
  });
  assert.equal(regions.some((region) => !region.key), false);
});

test('uses the configured trainer item evolution threshold in chasm pools', () => {
  const clientSource = fixture.clientSource.replace(
    '502:[{to:503,level:36}]',
    '502:[{to:503,level:36}],507:[{to:508,item:"link-cable"}]',
  );
  const defaults = extractChasm({
    clientSource,
    pokemon: mini.pokemon,
    constants: mini.constants,
    zhUi: mini.zhUi,
    enUi: mini.enUi,
  });
  const highThreshold = extractChasm({
    clientSource,
    pokemon: mini.pokemon,
    constants: { ...mini.constants, trainerItemEvoLevel: 200 },
    zhUi: mini.zhUi,
    enUi: mini.enUi,
  });

  assert.deepEqual(defaults.segments[1].map((entry) => entry.pokemonId), [507, 508]);
  assert.deepEqual(highThreshold.segments[1].map((entry) => entry.pokemonId), [507]);
  assert.ok(
    defaults.segments[1].find((entry) => entry.pokemonId === 508).weight > 0,
  );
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
  for (const segment of data.chasm.segments) {
    assert.equal(segment.some((entry) => entry.pokemonId === 132), false);
  }
});

const localDir = path.join(__dirname, '..', 'dev', 'local');
const bundlePath = path.join(localDir, 'bundle-app.js');
const zhPath = path.join(localDir, 'lang-zh-Hans.js');
const enPath = path.join(localDir, 'lang-en.js');

test(
  'real client smoke check yields complete world data',
  { skip: !fs.existsSync(bundlePath) },
  () => {
    const clientSource = fs.readFileSync(bundlePath, 'utf8');
    const real = extractPokemon({
      clientSource,
      zhSource: fs.readFileSync(zhPath, 'utf8'),
      enSource: fs.readFileSync(enPath, 'utf8'),
    });
    const biomes = extractBiomes({
      constants: real.constants,
      pokemon: real.pokemon,
      zhUi: real.zhUi,
      enUi: real.enUi,
    });
    const tower = extractTower(real.constants);
    const league = extractLeague({
      clientSource,
      pokemon: real.pokemon,
      zhUi: real.zhUi,
      enUi: real.enUi,
      constants: real.constants,
    });
    const chasm = extractChasm({
      clientSource,
      pokemon: real.pokemon,
      constants: real.constants,
      zhUi: real.zhUi,
      enUi: real.enUi,
    });
    const regions = extractRegions({
      clientSource,
      zhUi: real.zhUi,
      enUi: real.enUi,
    });
    const pokemonIds = new Set(real.pokemon.map((entry) => entry.id));

    assert.ok(real.pokemon.length > 600);
    assert.equal(biomes.length, 6);
    assert.ok(biomes.every((biome) => biome.guardIds.length > 0));
    assert.equal(tower.bossEvery, 10);
    assert.deepEqual(tower.rankCurve[0], [35, 0]);
    assert.ok(league.length > 20);
    assert.equal(regions.length, 6);
    assert.ok(chasm.segments.length >= 4);
    assert.equal(chasm.segmentCounts.length, chasm.segments.length);
    assert.ok(chasm.segmentCounts.every((count) => Number.isFinite(count) && count > 0));
    assert.ok(chasm.segmentCounts.reduce((sum, count) => sum + count, 0) > chasm.segments.length);
    assert.ok(chasm.bossTeam.some((entry) => entry.level === 100));
    assert.ok(chasm.bossTeam.every((entry) => pokemonIds.has(entry.pokemonId)));
  },
);

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { sha256 } = require('../lib/client-ast.cjs');
const { createGameData } = require('../lib/game-data.cjs');
const { validateGameData } = require('../lib/validate.cjs');
const fixture = require('./fixtures/mini-client.cjs');

const NOW = '2026-12-14T12:34:56.000Z';
const gameData = createGameData({ ...fixture, now: NOW });

test('createGameData exposes every contract key and normalizes moves', () => {
  const contractKeys = [
    'meta',
    'constants',
    'pokemon',
    'moves',
    'bosses',
    'biomes',
    'tower',
    'league',
    'chasm',
    'regions',
  ];
  for (const key of contractKeys) {
    assert.ok(Object.hasOwn(gameData, key), `missing GameData.${key}`);
  }

  const constantKeys = [
    'maxLevel',
    'shinyStatBonus',
    'hpLevelScale',
    'hpLevelMax',
    'hpBoost',
    'enemyHpPerAlly',
    'accCurve',
    'multiHit',
    'multiHitOdds',
    'moveBlacklist',
    'movePowerOverrides',
    'signaturePower',
    'rankMax',
    'rankStat',
    'teamApart',
    'singleForms',
    'typeChart',
    'statusFx',
    'bossStatus',
    'elite',
    'legendZone',
    'underground',
    'tower',
    'trainerItemEvoLevel',
    'stageOdds',
    'gymHpMult',
    'gymDamage',
    'gymTeamExp',
    'enemyDamage',
  ];
  for (const key of constantKeys) {
    assert.ok(Object.hasOwn(gameData.constants, key), `missing constants.${key}`);
  }

  assert.deepEqual(gameData.meta, {
    clientVersion: '1.2.3',
    clientSha: sha256(fixture.clientSource),
    zhSha: sha256(fixture.zhSource),
    enSha: sha256(fixture.enSource),
    generatedAt: NOW,
  });

  const moveById = new Map(gameData.moves.map((move) => [move.id, move]));
  assert.equal(moveById.get('tackle').category, 'physical');
  assert.equal(moveById.get('ember').category, 'special');
  assert.equal(moveById.get('growl').category, 'status');
  assert.ok(gameData.pokemon.every((entry) => entry.moves.every((id) => typeof id === 'string')));
  assert.ok(gameData.bosses.every((boss) => (
    boss.counterMoveId === null || typeof boss.counterMoveId === 'string'
  )));
  assert.ok(gameData.bosses.every((boss) => (
    boss.burstMoveId === null || typeof boss.burstMoveId === 'string'
  )));

  const pokemonKeys = [
    'id',
    'dex',
    'key',
    'baseId',
    'names',
    'types',
    'stats',
    'rarity',
    'shinyEligible',
    'underground',
    'tower',
    'region',
    'moves',
  ];
  for (const key of pokemonKeys) {
    assert.ok(Object.hasOwn(gameData.pokemon[0], key), `missing pokemon.${key}`);
  }
  for (const key of ['id', 'names', 'type', 'category', 'power', 'accuracy', 'status', 'statusChance']) {
    assert.ok(Object.hasOwn(gameData.moves[0], key), `missing move.${key}`);
  }
  for (const key of ['id', 'pokemonId', 'region', 'hpMult', 'counterMoveId', 'burstMoveId']) {
    assert.ok(Object.hasOwn(gameData.bosses[0], key), `missing boss.${key}`);
  }
  for (const key of ['id', 'names', 'types', 'guardIds']) {
    assert.ok(Object.hasOwn(gameData.biomes[0], key), `missing biome.${key}`);
  }
  for (const key of [
    'maxDex',
    'bossEvery',
    'bossTop',
    'size',
    'rankMax',
    'rankStat',
    'overPt',
    'rankCurve',
    'levelStart',
    'levelStep',
    'levelMax',
  ]) {
    assert.ok(Object.hasOwn(gameData.tower, key), `missing tower.${key}`);
  }
  for (const key of ['region', 'leaderKey', 'names', 'type', 'champion', 'team', 'power']) {
    assert.ok(Object.hasOwn(gameData.league[0], key), `missing league.${key}`);
  }
  for (const key of [
    'region',
    'key',
    'names',
    'leaderNames',
    'firstNames',
    'power',
    'segments',
    'bossTeam',
  ]) {
    assert.ok(Object.hasOwn(gameData.chasm, key), `missing chasm.${key}`);
  }
  for (const key of ['key', 'names', 'dex']) {
    assert.ok(Object.hasOwn(gameData.regions[0], key), `missing region.${key}`);
  }

  assert.deepEqual(
    gameData.biomes.find((biome) => biome.id === 'flooded').names,
    { zh: '水淹', en: 'Flooded' },
  );
  assert.equal(gameData.tower.bossEvery, 10);
  assert.equal(gameData.tower.overPt, 0.1);
  assert.equal(gameData.constants.trainerItemEvoLevel, 40);
  assert.equal(gameData.league.find((entry) => entry.leaderKey === 'Olga').names.zh, '科拿');
  assert.ok(gameData.chasm.segments.length >= 2);
  assert.ok(gameData.chasm.bossTeam.some((entry) => entry.level === 100));
  assert.equal(gameData.regions.length, 6);
});

test('validateGameData accepts complete fixture data without warnings', () => {
  assert.deepEqual(validateGameData(gameData), { warnings: [] });
  assert.deepEqual(validateGameData(gameData, { strict: true }), { warnings: [] });
});

test('validateGameData rejects missing or coerced client scoring constants and numeric values', () => {
  const missingTrainerEvo = structuredClone(gameData);
  delete missingTrainerEvo.constants.trainerItemEvoLevel;
  assert.throws(
    () => validateGameData(missingTrainerEvo),
    /Missing constants\.trainerItemEvoLevel/,
  );

  const missingOverPt = structuredClone(gameData);
  delete missingOverPt.tower.overPt;
  assert.throws(
    () => validateGameData(missingOverPt),
    /Missing tower\.overPt/,
  );

  const mutators = [
    [(data, value) => { data.constants.trainerItemEvoLevel = value; }, 'constants.trainerItemEvoLevel'],
    [(data, value) => { data.tower.overPt = value; }, 'tower.overPt'],
    [(data, value) => { data.constants.typeChart.fire.grass = value; }, 'type chart multiplier'],
    [(data, value) => { data.moves[0].power = value; }, 'move power'],
    [(data, value) => { data.pokemon[0].stats.hp = value; }, 'pokemon stat'],
    [(data, value) => { data.bosses[0].hpMult = value; }, 'boss hpMult'],
    [(data, value) => { data.chasm.segments[0][0].weight = value; }, 'chasm weight'],
    [(data, value) => { data.chasm.segmentCounts[0] = value; }, 'chasm segmentCount'],
    [(data, value) => { data.chasm.bossTeam[0].level = value; }, 'chasm boss level'],
    [(data, value) => { data.regions[0].dex[0] = value; }, 'region dex'],
  ];
  const invalidValues = [null, undefined, '', '12', 'not-a-number', false, true];

  for (const [mutate, label] of mutators) {
    for (const invalid of invalidValues) {
      const broken = structuredClone(gameData);
      mutate(broken, invalid);
      assert.throws(
        () => validateGameData(broken),
        /Invalid|invalid/,
        `${label} accepted ${JSON.stringify(invalid)}`,
      );
    }
  }
});

test('validateGameData rejects duplicate IDs', () => {
  const duplicatePokemon = structuredClone(gameData);
  duplicatePokemon.pokemon.push(structuredClone(duplicatePokemon.pokemon[0]));
  assert.throws(
    () => validateGameData(duplicatePokemon),
    /Duplicate pokemon id 1/i,
  );

  const duplicateMoves = structuredClone(gameData);
  duplicateMoves.moves.push(structuredClone(duplicateMoves.moves[0]));
  assert.throws(
    () => validateGameData(duplicateMoves),
    /Duplicate move id/i,
  );
});

test('validateGameData rejects dangling references', () => {
  const brokenPokemonMove = structuredClone(gameData);
  brokenPokemonMove.pokemon[0].moves.push('missing-move');
  assert.throws(
    () => validateGameData(brokenPokemonMove),
    /unknown move|dangling/i,
  );

  const brokenBossMove = structuredClone(gameData);
  brokenBossMove.bosses[0].burstMoveId = 'missing-move';
  assert.throws(
    () => validateGameData(brokenBossMove),
    /unknown move|dangling/i,
  );

  const brokenBiomeGuard = structuredClone(gameData);
  brokenBiomeGuard.biomes[0].guardIds.push(999999);
  assert.throws(
    () => validateGameData(brokenBiomeGuard),
    /unknown pokemon|dangling/i,
  );

  const brokenLeagueTeam = structuredClone(gameData);
  brokenLeagueTeam.league[0].team.push(999999);
  assert.throws(
    () => validateGameData(brokenLeagueTeam),
    /unknown pokemon|dangling/i,
  );

  const brokenChasmSegment = structuredClone(gameData);
  brokenChasmSegment.chasm.segments[0][0].pokemonId = 999999;
  assert.throws(
    () => validateGameData(brokenChasmSegment),
    /unknown pokemon|dangling/i,
  );
});

test('validateGameData rejects missing bilingual names', () => {
  const missingPokemonName = structuredClone(gameData);
  missingPokemonName.pokemon[0].names.en = '';
  assert.throws(
    () => validateGameData(missingPokemonName),
    /bilingual|name/i,
  );

  const missingBiomeName = structuredClone(gameData);
  missingBiomeName.biomes[0].names.zh = '';
  assert.throws(
    () => validateGameData(missingBiomeName),
    /bilingual|name/i,
  );

  const missingChasmLeaderName = structuredClone(gameData);
  missingChasmLeaderName.chasm.leaderNames.en = '';
  assert.throws(
    () => validateGameData(missingChasmLeaderName),
    /bilingual|name/i,
  );
});

test('validateGameData rejects an empty roster in strict mode', () => {
  const empty = structuredClone(gameData);
  empty.pokemon = [];
  empty.bosses = [];
  empty.biomes = [];
  empty.league = [];
  empty.chasm.segments = [];
  empty.chasm.segmentCounts = [];
  empty.chasm.bossTeam = [];

  assert.throws(
    () => validateGameData(empty, { strict: true }),
    /roster|pokemon/i,
  );
  const result = validateGameData(empty);
  assert.ok(Array.isArray(result.warnings));
  assert.ok(result.warnings.some((warning) => /roster|pokemon/i.test(warning)));
});

test('createGameData fails loudly when a required client anchor is missing', () => {
  assert.throws(
    () => createGameData({
      ...fixture,
      clientSource: fixture.clientSource.replace('a.STORY=', 'a.STORX='),
      now: NOW,
    }),
    /STORY/,
  );
});

const localDir = path.join(__dirname, '..', 'dev', 'local');
const bundlePath = path.join(localDir, 'bundle-app.js');
const zhPath = path.join(localDir, 'lang-zh-Hans.js');
const enPath = path.join(localDir, 'lang-en.js');

test(
  'real client builds and strictly validates complete GameData',
  { skip: !fs.existsSync(bundlePath) },
  () => {
    const real = createGameData({
      clientSource: fs.readFileSync(bundlePath, 'utf8'),
      zhSource: fs.readFileSync(zhPath, 'utf8'),
      enSource: fs.readFileSync(enPath, 'utf8'),
      now: NOW,
    });
    const validation = validateGameData(real, { strict: true });
    assert.deepEqual(validation.warnings, []);
    assert.ok(real.pokemon.length > 600);
    assert.ok(real.bosses.length > 40);
    assert.equal(real.biomes.length, 6);
    assert.equal(real.tower.bossEvery, 10);
    assert.equal(real.tower.rankCurve[0][0], 35);
    assert.ok(real.league.length > 20);
    assert.ok(real.chasm.segments.length >= 4);
    assert.ok(real.chasm.bossTeam.some((entry) => entry.level === 100));
    assert.equal(real.regions.length, 6);
  },
);

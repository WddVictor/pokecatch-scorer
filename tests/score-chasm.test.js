const test = require('node:test');
const assert = require('node:assert/strict');

const { createRules } = require('../lib/rules.cjs');
const { normalize, rosterMedian } = require('../lib/normalize.cjs');
const { scalePokemon } = require('../lib/score-underground.cjs');
const { scoreChasm } = require('../lib/score-chasm.cjs');

const TYPES = [
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy',
];
const TYPE_CHART = Object.fromEntries(TYPES.map((type) => [type, {}]));
const CONSTANTS = {
  maxLevel: 100,
  shinyStatBonus: 0.1,
  hpLevelScale: 1.5,
  hpLevelMax: 2.5,
  hpBoost: 1.1,
  rankMax: 5,
  rankStat: 1.15,
  typeChart: TYPE_CHART,
  statusMoveChance: 0.3,
  fullParaChance: 0.25,
  thawChance: 0.2,
  confusionSelfHit: 0.33,
  maxRounds: 200,
  statusFx: { DOT_TURNS: 5, PARA_TURNS: 3 },
  elite: { RESIST: { 5: 0.6 } },
  enemyDamage: { wild: 0.85, trainer: 0.9 },
  gymHpMult: 1.3,
  gymDamage: 1.3,
  gymTeamExp: 0.7,
};
const MOVES = [
  {
    id: 'tackle',
    names: { zh: '撞击', en: 'Tackle' },
    type: 'normal',
    category: 'physical',
    power: 40,
    accuracy: 1,
    status: null,
    statusChance: 0,
  },
  {
    id: 'mega-hit',
    names: { zh: '终极冲击', en: 'Mega Hit' },
    type: 'normal',
    category: 'physical',
    power: 800,
    accuracy: 1,
    status: null,
    statusChance: 0,
  },
  {
    id: 'growl',
    names: { zh: '叫声', en: 'Growl' },
    type: 'normal',
    category: 'status',
    power: 0,
    accuracy: 1,
    status: null,
    statusChance: 0,
  },
];

function makeMon(id, { stats = {}, moves = ['tackle'] } = {}) {
  return {
    id,
    dex: id,
    key: `mon-${id}`,
    baseId: id,
    names: { zh: `Mock ${id}`, en: `Mock ${id}` },
    types: ['normal'],
    stats: {
      hp: 100,
      atk: 100,
      def: 100,
      spa: 100,
      spd: 100,
      spe: 100,
      ...stats,
    },
    rarity: 'common',
    shinyEligible: false,
    underground: false,
    tower: false,
    region: 'unova',
    moves,
  };
}

const POKEMON = [
  makeMon(1, {
    stats: { hp: 1, atk: 1, def: 1, spa: 1, spd: 1, spe: 1 },
    moves: ['tackle'],
  }),
  makeMon(2, {
    stats: { hp: 100, atk: 300, def: 200, spa: 100, spd: 200, spe: 300 },
    moves: ['mega-hit'],
  }),
  makeMon(3, {
    stats: { hp: 120, atk: 120, def: 120, spa: 100, spd: 120, spe: 80 },
    moves: ['tackle'],
  }),
  makeMon(4, {
    stats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 },
    moves: ['growl'],
  }),
  makeMon(5, {
    stats: { hp: 10, atk: 200, def: 10, spa: 10, spd: 10, spe: 200 },
    moves: ['tackle'],
  }),
  makeMon(6, {
    stats: { hp: 200, atk: 80, def: 180, spa: 80, spd: 180, spe: 30 },
    moves: ['tackle'],
  }),
  makeMon(201, {
    stats: { hp: 60, atk: 80, def: 60, spa: 60, spd: 60, spe: 50 },
  }),
  makeMon(202, {
    stats: { hp: 90, atk: 60, def: 80, spa: 60, spd: 80, spe: 30 },
  }),
  makeMon(203, {
    stats: { hp: 50, atk: 100, def: 50, spa: 60, spd: 50, spe: 70 },
  }),
  makeMon(204, {
    stats: { hp: 120, atk: 50, def: 90, spa: 60, spd: 90, spe: 20 },
  }),
  makeMon(301, {
    stats: { hp: 150, atk: 500, def: 150, spa: 100, spd: 150, spe: 100 },
  }),
  makeMon(302, {
    stats: { hp: 150, atk: 500, def: 150, spa: 100, spd: 150, spe: 100 },
  }),
];

const CHASM = {
  region: 'unova',
  key: 'giant-chasm',
  names: { zh: '巨人洞窟', en: 'Giant Chasm' },
  leaderNames: { zh: '阿戴克', en: 'Alder' },
  firstNames: { zh: '11号道路', en: 'Route 11' },
  power: 0.99,
  segments: [
    [{ pokemonId: 201, weight: 1 }],
    [{ pokemonId: 202, weight: 1 }],
    [{ pokemonId: 203, weight: 1 }],
    [{ pokemonId: 204, weight: 1 }],
  ],
  segmentCounts: [2, 1, 1, 2],
  bossTeam: [
    { pokemonId: 301, level: 50 },
    { pokemonId: 302, level: 100 },
  ],
};

function buildGameData(chasmOverrides = {}) {
  return {
    constants: CONSTANTS,
    moves: MOVES,
    pokemon: POKEMON,
    chasm: { ...CHASM, ...chasmOverrides },
  };
}

function scaleHpOnly(mon, scale) {
  const scaled = scalePokemon(mon, scale);
  return { ...mon, stats: { ...mon.stats, hp: scaled.stats.hp } };
}

function approx(actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    typeof actual === 'number'
      && Number.isFinite(actual)
      && Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${expected}, got ${actual}`,
  );
}

function scaledBossTeam(gameData) {
  const monById = new Map(gameData.pokemon.map((mon) => [mon.id, mon]));
  const hpScale = gameData.constants.gymHpMult * gameData.chasm.power;
  return gameData.chasm.bossTeam.map(({ pokemonId, level }) => (
    scaleHpOnly(scalePokemon(monById.get(pokemonId), level / 100), hpScale)
  ));
}

function chasmRow(candidate, opponent, rules, foeDamage) {
  return rules.chapterTime(candidate, [opponent], { foeDamage, resist: 1 })[0];
}

test('scores chasm wild and scaled boss opponents with death penalties and 0-200 grades', () => {
  const gameData = buildGameData();
  const rules = createRules(gameData);
  const result = scoreChasm(gameData, rules);
  const monById = new Map(POKEMON.map((mon) => [mon.id, mon]));
  const wildMons = [201, 202, 203, 204].map((id) => monById.get(id));
  const bosses = scaledBossTeam(gameData);
  const foeDamage = CONSTANTS.enemyDamage.trainer;

  assert.deepEqual(
    Object.keys(result).sort(),
    [
      'bossTeam',
      'first',
      'firstNames',
      'grades',
      'key',
      'leader',
      'leaderNames',
      'med',
      'name',
      'names',
      'opponents',
      'power',
      'rank',
      'region',
      'segmentCounts',
      'segments',
      'team',
      'wipe',
      'x',
    ],
  );
  assert.equal(result.region, CHASM.region);
  assert.equal(result.key, CHASM.key);
  assert.deepEqual(result.names, CHASM.names);
  assert.deepEqual(result.leaderNames, CHASM.leaderNames);
  assert.deepEqual(result.firstNames, CHASM.firstNames);
  assert.deepEqual(result.segments, CHASM.segments);
  assert.deepEqual(result.segmentCounts, CHASM.segmentCounts);
  assert.deepEqual(result.bossTeam, CHASM.bossTeam);
  assert.deepEqual(result.name, CHASM.names);
  assert.deepEqual(result.leader, CHASM.leaderNames);
  assert.deepEqual(result.first, CHASM.firstNames);
  assert.equal(result.power, CHASM.power);
  assert.equal(result.rank, 5);
  assert.equal(result.wipe, 15);
  assert.equal(result.opponents, 6);
  assert.deepEqual(
    result.team,
    CHASM.bossTeam.map(({ pokemonId }) => POKEMON.findIndex((mon) => mon.id === pokemonId)),
  );
  assert.equal(result.x.length, POKEMON.length);
  assert.equal(result.grades.o.length, POKEMON.length);
  assert.ok(result.grades.o.every((value) => (
    Number.isFinite(value) && value >= 0 && value <= 200
  )));
  assert.ok(Number.isFinite(result.med.o));

  const fragileIndex = POKEMON.findIndex((mon) => mon.id === 1);
  const strongIndex = POKEMON.findIndex((mon) => mon.id === 2);
  const midIndex = POKEMON.findIndex((mon) => mon.id === 3);

  const fragile = POKEMON[fragileIndex];
  for (const opponent of [...wildMons, ...bosses]) {
    const [, cost] = chasmRow(fragile, opponent, rules, foeDamage);
    assert.ok(cost >= 1, 'fragile fixture must die in every fight');
  }
  const expectedFragileDeaths = CHASM.segmentCounts.reduce((sum, count) => sum + count, 0)
    + CHASM.bossTeam.length;
  approx(result.x[fragileIndex][3], expectedFragileDeaths, 1e-12, 'fragile deaths');

  const strong = POKEMON[strongIndex];
  const wildWeightedActions = CHASM.segments.reduce((sum, segment, segmentIndex) => {
    const entry = segment[0];
    const mon = monById.get(entry.pokemonId);
    const [actions, cost] = chasmRow(strong, mon, rules, foeDamage);
    assert.equal(actions, 1);
    assert.equal(cost, 0);
    return sum + CHASM.segmentCounts[segmentIndex] * entry.weight * actions;
  }, 0);
  const bossActions = bosses.reduce((sum, boss) => {
    const [actions, cost] = chasmRow(strong, boss, rules, foeDamage);
    assert.equal(actions, 1);
    assert.equal(cost, 0);
    return sum + actions;
  }, 0);
  assert.equal(result.x[strongIndex][0], wildWeightedActions + bossActions);
  assert.equal(result.x[strongIndex][1], bossActions);
  assert.equal(result.x[strongIndex][3], 0);

  const mid = POKEMON[midIndex];
  const midWild = CHASM.segments.map((segment, segmentIndex) => {
    const entry = segment[0];
    const mon = monById.get(entry.pokemonId);
    const [actions, cost] = chasmRow(mid, mon, rules, foeDamage);
    return {
      globalIndex: POKEMON.findIndex((candidate) => candidate.id === entry.pokemonId),
      actions,
      cost,
      weight: CHASM.segmentCounts[segmentIndex] * entry.weight,
    };
  });
  const midBossRows = bosses.map((boss) => chasmRow(mid, boss, rules, foeDamage));
  const midBossActions = midBossRows.reduce((sum, row) => sum + row[0], 0);
  const midTotal = midWild.reduce((sum, entry) => sum + entry.weight * entry.actions, 0)
    + midBossActions
    + 15 * result.x[midIndex][3];
  approx(result.x[midIndex][1], midBossActions, 1e-9, 'mid boss actions');
  const nonDeathPart = midTotal - 15 * result.x[midIndex][3];
  approx(
    result.x[midIndex][0] - nonDeathPart,
    15 * result.x[midIndex][3],
    1e-9,
    '15-action death penalty',
  );

  const expectedSlowest = midWild
    .map((entry) => ({
      ...entry,
      score: entry.weight * (entry.actions - 1),
    }))
    .sort((left, right) => (
      right.score - left.score || left.globalIndex - right.globalIndex
    ))
    .slice(0, 3)
    .map((entry) => [entry.globalIndex, entry.actions, entry.weight]);
  assert.equal(result.x[midIndex][2].length, 3);
  for (let index = 0; index < expectedSlowest.length; index += 1) {
    assert.equal(result.x[midIndex][2][index][0], expectedSlowest[index][0]);
    approx(result.x[midIndex][2][index][1], expectedSlowest[index][1], 1e-9);
    approx(result.x[midIndex][2][index][2], expectedSlowest[index][2], 1e-12);
  }

  const speeds = result.x.map((row) => (row[0] > 0 ? 1 / row[0] : Infinity));
  assert.deepEqual(result.grades.o, normalize(speeds));
  assert.equal(result.med.o, rosterMedian(speeds));

  const unscaledBossRows = CHASM.bossTeam.map(({ pokemonId }) => (
    chasmRow(mid, monById.get(pokemonId), rules, foeDamage)
  ));
  const unscaledBossActions = unscaledBossRows.reduce((sum, row) => sum + row[0], 0);
  assert.notEqual(midBossActions, unscaledBossActions);
});

test('builds 200 deterministic chasm runs with fractional counts and weighted segments', () => {
  const gameData = buildGameData({
    segments: [
      [{ pokemonId: 201, weight: 0.25 }, { pokemonId: 202, weight: 0.75 }],
      [{ pokemonId: 203, weight: 0.4 }, { pokemonId: 204, weight: 0.6 }],
      [{ pokemonId: 201, weight: 1 }],
    ],
    segmentCounts: [2.5, 1.5, 0.25],
    bossTeam: [{ pokemonId: 301, level: 50 }],
  });
  const rules = createRules(gameData);
  const first = scoreChasm(gameData, rules);
  const second = scoreChasm(gameData, rules);
  const customA = scoreChasm(gameData, rules, { runs: 50, seed: 7 });
  const customB = scoreChasm(gameData, rules, { runs: 50, seed: 7 });
  const otherSeed = scoreChasm(gameData, rules, { runs: 200, seed: 42 });

  assert.deepEqual(first, second);
  assert.deepEqual(customA, customB);
  assert.notDeepEqual(otherSeed.x, first.x);
  assert.equal(first.opponents, 4.3);
  assert.ok(first.grades.o.every((value) => (
    Number.isFinite(value) && value >= 0 && value <= 200
  )));

  const fragileIndex = POKEMON.findIndex((mon) => mon.id === 1);
  const strongIndex = POKEMON.findIndex((mon) => mon.id === 2);
  assert.ok(first.x[fragileIndex][3] >= 4 && first.x[fragileIndex][3] <= 7);
  assert.equal(first.x[strongIndex][3], 0);
  assert.ok(Number.isFinite(first.x[strongIndex][0]) && first.x[strongIndex][0] > 0);
});

test('fails loudly when chasm segmentCounts is missing or has the wrong length', () => {
  const missing = buildGameData();
  delete missing.chasm.segmentCounts;
  assert.throws(() => scoreChasm(missing, createRules(missing)), /segmentCounts/i);

  const mismatch = buildGameData({ segmentCounts: [2, 1] });
  assert.throws(() => scoreChasm(mismatch, createRules(mismatch)), /segmentCounts/i);
});

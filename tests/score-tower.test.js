const test = require('node:test');
const assert = require('node:assert/strict');

const { createRules } = require('../lib/rules.cjs');
const { geomean, normalizeScores, scoreFromGrades } = require('../lib/normalize.cjs');
const { MEAN_ROLL, scalePokemon } = require('../lib/score-underground.cjs');
const { scoreTower, buildTowerPool, towerStatMult } = require('../lib/score-tower.cjs');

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
const TOWER = {
  maxDex: 721,
  bossEvery: 10,
  bossTop: 8,
  size: 3,
  rankMax: 5,
  rankStat: 1.15,
  rankCurve: [[35, 0], [65, 3], [85, 6], [160, 15]],
  levelStart: 50,
  levelStep: 1.5,
  levelMax: 100,
};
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
  tower: { OVER_PT: 0.1 },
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
];

function statsForTotal(total) {
  const remaining = total - 100;
  const base = Math.floor(remaining / 5);
  const extra = remaining - base * 5;
  return {
    hp: base + (extra > 0 ? 1 : 0),
    atk: base + (extra > 1 ? 1 : 0),
    def: base + (extra > 2 ? 1 : 0),
    spa: base + (extra > 3 ? 1 : 0),
    spd: base,
    spe: 100,
  };
}

function makeMon(id, {
  types = ['normal'],
  stats = {},
  tower = true,
  shinyEligible = false,
  moves = ['tackle'],
} = {}) {
  return {
    id,
    dex: id,
    key: `mon-${id}`,
    baseId: id,
    names: { zh: `Mock ${id}`, en: `Mock ${id}` },
    types,
    stats,
    rarity: 'common',
    shinyEligible,
    underground: tower,
    tower,
    region: 'kanto',
    moves,
  };
}

function buildGameData() {
  const pokemon = [];
  let id = 1;
  for (const total of [700, 680, 660, 640, 620, 600, 580, 560]) {
    pokemon.push(makeMon(id++, { types: ['normal'], stats: statsForTotal(total) }));
  }
  for (const total of [440, 420]) {
    pokemon.push(makeMon(id++, { types: ['normal'], stats: statsForTotal(total) }));
  }
  for (const type of TYPES.filter((entry) => entry !== 'normal')) {
    pokemon.push(makeMon(id++, { types: [type], stats: statsForTotal(450) }));
  }
  pokemon.push(makeMon(id++, {
    types: ['normal'],
    stats: statsForTotal(999),
    tower: false,
  }));
  pokemon[0] = { ...pokemon[0], shinyEligible: true, shiny: true };
  return { constants: CONSTANTS, moves: MOVES, pokemon, tower: TOWER };
}

function poolWeightFor(pool, id) {
  const index = pool.opponents.findIndex((opponent) => opponent.mon.id === id);
  assert.notEqual(index, -1, `missing Tower opponent ${id}`);
  return pool.weights[index];
}

function approx(actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    typeof actual === 'number'
      && Number.isFinite(actual)
      && Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${expected}, got ${actual}`,
  );
}

function expectPoolTuple(actual, expected, tolerance = 1e-9) {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index += 1) {
    assert.equal(actual[index][0], expected[index][0]);
    approx(actual[index][1], expected[index][1], tolerance);
    assert.equal(actual[index][2], false);
  }
}

test('builds the 153-pair Tower pool with base and top-8 boss weights summing to 1', () => {
  const gameData = buildGameData();
  const pool = buildTowerPool(gameData);

  assert.equal(pool.opponents.length, 27);
  assert.equal(pool.opponents.some((opponent) => opponent.mon.id === 28), false);
  approx(pool.weights.reduce((sum, weight) => sum + weight, 0), 1, 1e-12);

  const highWeight = 17 * (0.9 / 11 + 0.1 / 8) / 153;
  const lowWeight = 17 * (0.9 / 11) / 153;
  const otherWeight = (0.9 / 11 + 16 * 0.5) / 153;
  for (let id = 1; id <= 8; id += 1) {
    approx(poolWeightFor(pool, id), highWeight, 1e-12, `high normal ${id}`);
  }
  for (const id of [9, 10]) {
    approx(poolWeightFor(pool, id), lowWeight, 1e-12, `low normal ${id}`);
  }
  for (let id = 11; id <= 27; id += 1) {
    approx(poolWeightFor(pool, id), otherWeight, 1e-12, `single-type ${id}`);
  }
  assert.ok(poolWeightFor(pool, 1) > poolWeightFor(pool, 9));
  approx(
    poolWeightFor(pool, 1) - poolWeightFor(pool, 9),
    17 * (0.1 / 8) / 153,
    1e-12,
  );
});

test('keeps the first eight equal-total candidates as stable top-8 bosses', () => {
  const pokemon = [];
  let id = 1;
  for (let index = 0; index < 9; index += 1) {
    pokemon.push(makeMon(id++, { types: ['normal'], stats: statsForTotal(500) }));
  }
  for (const type of TYPES.filter((entry) => entry !== 'normal')) {
    pokemon.push(makeMon(id++, { types: [type], stats: statsForTotal(450) }));
  }
  const pool = buildTowerPool({ constants: CONSTANTS, moves: MOVES, pokemon, tower: TOWER });
  const bossWeight = 17 * (0.9 / 10 + 0.1 / 8) / 153;
  const nonBossWeight = 17 * (0.9 / 10) / 153;

  for (let monId = 1; monId <= 8; monId += 1) {
    approx(poolWeightFor(pool, monId), bossWeight, 1e-12, `boss ${monId}`);
  }
  approx(poolWeightFor(pool, 9), nonBossWeight, 1e-12, 'ninth normal');
  assert.ok(poolWeightFor(pool, 8) > poolWeightFor(pool, 9));
});

test('interpolates Tower rank points, splits ranks, and extrapolates the last segment', () => {
  approx(towerStatMult(35, TOWER), 1);
  approx(towerStatMult(65, TOWER), 1.15);
  approx(towerStatMult(160, TOWER), 1.15 ** 5);
  approx(towerStatMult(100, TOWER), ((1.15 ** 3) + 2 * (1.15 ** 2)) / 3);
  approx(towerStatMult(140, TOWER), 1.15 ** 4);
  approx(towerStatMult(170, TOWER), (1.15 ** 5) * 1.1);
  approx(towerStatMult(200, TOWER), (1.15 ** 5) * 1.4);
});

test('uses a non-default tower overPt for overshoot scaling and scores', () => {
  const defaults = buildGameData();
  const custom = {
    ...defaults,
    tower: { ...TOWER, overPt: 0.25 },
    constants: { ...CONSTANTS, tower: { OVER_PT: 0.1 } },
  };

  approx(towerStatMult(170, custom.tower), (1.15 ** 5) * 1.25);

  const baseResult = scoreTower(defaults, createRules(defaults), { floor: 170 });
  const customResult = scoreTower(custom, createRules(custom), { floor: 170 });
  assert.notDeepEqual(customResult.x, baseResult.x);
});

test('Tower combines free and costly fights before inversion and uses the same scale for tastes', () => {
  const mon = (id, spe) => makeMon(id, { stats: { ...statsForTotal(500), spe } });
  const data = {
    constants: CONSTANTS, tower: TOWER, pokemon: [mon(1, 50), mon(2, 100)],
    moves: [...MOVES, { ...MOVES[0], id: 'knockout', power: 5000 }],
  };
  const rules = createRules(data);
  const candidates = [101, 100, 75, 49].map((spe, i) => ({
    ...mon(10 + i, spe), moves: ['knockout'],
  }));
  const result = scoreTower(data, rules, { floor: 35, candidates });
  const hit = rules.statusTaken(data.pokemon[1], candidates[0]).hit;
  const ratio = hit / rules.battleHp(candidates[0], { candidate: true });
  const mixed = Math.sqrt(1 + ratio) - 1;
  assert.equal(result.grades.efficiency?.[0], 200);
  approx(result.costs[1], Math.sqrt(1 + ratio / 2) - 1);
  approx(result.costs[2], mixed);
  approx(result.costs[3], ratio);
  approx(result.med.efficiency, 1 / mixed);
  assert.equal(result.grades.efficiency[2], 100);
  assert.equal(scoreFromGrades(result.grades, 2), 100);
  assert.equal(result.x[2][5][0][0], 1);
  approx(result.x[2][5][0][1], ratio);
  const trial = scoreTower(data, rules, {
    floor: 35, candidates: [candidates[3]], gradesOnly: true, referenceMedians: result.med,
  });
  assert.equal(trial.grades.efficiency[0], result.grades.efficiency[3]);
  assert.ok(trial.grades.efficiency[0] < 100);
});

test('scores weighted Tower pools, keeps diagnostic grades, and exposes top-three tuples', () => {
  const gameData = buildGameData();
  const rules = createRules(gameData);
  const result = scoreTower(gameData, rules);

  assert.equal(result.floor, 200);
  assert.equal(result.costs.length, gameData.pokemon.length);
  assert.equal(result.opponents, 27);
  assert.equal(result.grades.o.length, gameData.pokemon.length);
  assert.equal(result.grades.d.length, gameData.pokemon.length);
  assert.equal(result.grades.s.length, gameData.pokemon.length);
  assert.equal(result.x.length, gameData.pokemon.length);
  assert.ok(Number.isFinite(result.med.o));
  assert.ok(Number.isFinite(result.med.d));
  assert.ok(Number.isFinite(result.med.s));

  for (const key of ['o', 'd', 's', 'efficiency']) {
    assert.ok(result.grades[key].every((value) => (
      Number.isFinite(value) && value >= 0 && value <= 200
    )));
  }
  for (const row of result.x) {
    assert.equal(row.length, 6);
    assert.ok(Number.isFinite(row[0]) && row[0] >= 1 && row[0] <= 200);
    assert.ok(Number.isFinite(row[1]) && row[1] > 0);
    assert.ok(Number.isFinite(row[4]) && row[4] >= 0 && row[4] <= 1);
    for (const list of [row[2], row[3], row[5]]) {
      assert.ok(Array.isArray(list) && list.length <= 3);
      for (const entry of list) {
        assert.equal(entry.length, 3);
        assert.ok(Number.isInteger(entry[0]));
        assert.ok(Number.isFinite(entry[1]));
        assert.equal(entry[2], false);
      }
      for (let index = 1; index < list.length; index += 1) {
        assert.ok(list[index - 1][1] >= list[index][1]);
      }
    }
  }

  const candidateHp = gameData.pokemon.map((mon) => rules.statsOf(mon, { candidate: true }).hp);
  const raw = result.x.map((row, index) => ({
    offense: row[0] > 0 ? 1 / row[0] : 0,
    defense: row[1] > 0 ? candidateHp[index] / row[1] : 0,
    speed: row[4],
  }));
  const normalized = normalizeScores(raw);
  for (const key of ['o', 'd', 's']) {
    assert.deepEqual(result.grades[key], normalized[key]);
    assert.equal(result.med[key], normalized.med[key]);
  }
});

test('reproduces weighted geometric means and top-three tuples for one candidate', () => {
  const gameData = buildGameData();
  const rules = createRules(gameData);
  const result = scoreTower(gameData, rules);
  const pool = buildTowerPool(gameData);
  const candidateIndex = 1;
  const candidate = gameData.pokemon[candidateIndex];
  const floor = 200;
  const mult = towerStatMult(floor, TOWER);
  const scaledOpponents = pool.opponents.map((opponent) => (
    scalePokemon(opponent.mon, mult)
  ));
  const rounds = [];
  const incoming = [];
  const speeds = [];
  const candidateSpeed = rules.statsOf(candidate, { candidate: true }).spe;

  for (const opponent of scaledOpponents) {
    const best = rules.bestAttack(candidate, opponent, {
      attackerCandidate: true,
      defenderCandidate: false,
    });
    const rates = rules.statusRates(candidate, opponent, best, 1);
    const opponentHp = rules.battleHp(opponent, { candidate: false });
    const hitShare = opponentHp > 0 ? (MEAN_ROLL * best.dealt) / opponentHp : 0;
    const rawRounds = rules.roundsToKo(hitShare, rates);
    const cappedRounds = Math.min(rawRounds, 200);
    const taken = rules.statusTaken(opponent, candidate);
    const lost = Math.min(0.95, Math.max(0, taken.lost));
    incoming.push((taken.hit + taken.status) / (1 - lost));
    rounds.push(cappedRounds);
    const opponentSpeed = rules.statsOf(opponent, { candidate: false }).spe;
    speeds.push(candidateSpeed > opponentSpeed ? 1 : candidateSpeed === opponentSpeed ? 0.5 : 0);
  }

  const roundsMean = geomean(rounds, pool.weights);
  const incomingMean = geomean(incoming, pool.weights);
  const speedMean = speeds.reduce((sum, value, index) => sum + value * pool.weights[index], 0);
  const top = (values) => {
    const entries = pool.opponents.map((opponent, index) => ({
      globalIndex: opponent.globalIndex,
      value: values[index],
      order: index,
    }));
    entries.sort((left, right) => (
      right.value - left.value || left.order - right.order
    ));
    return entries.slice(0, 3).map((entry) => [entry.globalIndex, entry.value, false]);
  };

  const row = result.x[candidateIndex];
  approx(row[0], roundsMean, 1e-9, 'rounds');
  approx(row[1], incomingMean, 1e-9, 'incoming');
  approx(row[4], speedMean, 1e-12, 'speed');
  expectPoolTuple(row[2], top(rounds));
  expectPoolTuple(row[3], top(incoming));
});

test('uses equal-speed ties as 0.5, shiny candidate speed bonus, and monotonic floor scaling', () => {
  const gameData = buildGameData();
  const rules = createRules(gameData);
  const low = scoreTower(gameData, rules, { floor: 35 });
  const defaults = scoreTower(gameData, rules);
  const explicit = scoreTower(gameData, rules, { floor: 200 });
  const high = scoreTower(gameData, rules, { floor: 220 });

  assert.deepEqual(defaults, explicit);
  assert.equal(high.floor, 220);
  assert.notDeepEqual(defaults.costs, scoreTower(gameData, rules, { floor: 140 }).costs);
  approx(low.x[0][4], 1, 1e-9, 'shiny speed');
  for (let index = 1; index < low.x.length; index += 1) {
    approx(low.x[index][4], 0.5, 1e-9, `speed tie ${index}`);
  }

  for (let index = 0; index < defaults.x.length; index += 1) {
    assert.ok(high.x[index][0] >= defaults.x[index][0] - 1e-12);
    assert.ok(high.x[index][1] >= defaults.x[index][1] - 1e-12);
    assert.ok(high.x[index][4] <= defaults.x[index][4] + 1e-12);
    assert.ok(defaults.x[index][0] >= low.x[index][0] - 1e-12);
    assert.ok(defaults.x[index][1] >= low.x[index][1] - 1e-12);
    assert.ok(defaults.x[index][4] <= low.x[index][4] + 1e-12);
  }
});

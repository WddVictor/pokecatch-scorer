const test = require('node:test');
const assert = require('node:assert/strict');

const { createRules } = require('../lib/rules.cjs');
const { meanGrades, normalizeScores } = require('../lib/normalize.cjs');
const { scoreBosses } = require('../lib/score-bosses.cjs');

const MEAN_ROLL = 0.925 * (1 + (1 / 24) * 0.5);
const STATUS_RESIST = {
  STEP: 0.6,
  FLOOR: 0.25,
  EDGE_LANDS: 6,
  ON: ['sleep', 'freeze', 'paralysis'],
};
const AVERAGE_RESIST = (1 + 0.6 + 0.36 + 0.25 + 0.25 + 0.25) / 6;

const TYPE_CHART = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: {
    fire: 0.5,
    water: 0.5,
    grass: 2,
    ice: 2,
    rock: 0.5,
    dragon: 0.5,
    steel: 2,
  },
  water: {
    fire: 2,
    water: 0.5,
    grass: 0.5,
    ground: 2,
    rock: 2,
    dragon: 0.5,
  },
  electric: {
    water: 2,
    electric: 0.5,
    grass: 0.5,
    ground: 0,
    flying: 2,
    dragon: 0.5,
  },
  grass: {
    fire: 0.5,
    water: 2,
    grass: 0.5,
    poison: 0.5,
    ground: 2,
    flying: 0.5,
    bug: 0.5,
    rock: 2,
    dragon: 0.5,
    steel: 0.5,
  },
  ice: {
    fire: 0.5,
    water: 0.5,
    grass: 2,
    ice: 0.5,
    ground: 2,
    flying: 2,
    dragon: 2,
    steel: 0.5,
  },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  ground: {
    fire: 2,
    electric: 2,
    grass: 0.5,
    poison: 2,
    flying: 0,
    bug: 0.5,
    rock: 2,
    steel: 2,
  },
};

const CONSTANTS = {
  maxLevel: 100,
  shinyStatBonus: 0.1,
  hpLevelScale: 1.5,
  hpLevelMax: 2.5,
  hpBoost: 1.1,
  enemyHpPerAlly: 0.7,
  rankStat: 1.15,
  typeChart: TYPE_CHART,
  statusFx: { STAT: {}, DOT_TURNS: 5, PARA_TURNS: 3 },
  bossStatus: {
    HURT: 60,
    DOT_TURNS: 4,
    LOCK_MAX: 2,
    LOCK_CD: 2,
    PARA_BLOCK: 0.2,
    FADE: { sleep: [2, 1], freeze: [2, 1], paralysis: [3, 2, 1] },
  },
  elite: { HP: { 5: 1 }, HURT: { 5: 60 }, RESIST: { 5: 0.6 } },
  legendZone: { HP: 3, POWER: 0.5, COUNTER: 0.3, RAGE: 8, BURST: 1 },
  statusMoveChance: 0.3,
  statusResist: STATUS_RESIST,
  fullParaChance: 0.25,
  thawChance: 0.2,
  confusionSelfHit: 0.33,
  maxRounds: 200,
};

function makeMove(id, overrides = {}) {
  return {
    id,
    names: { zh: id, en: id },
    type: 'normal',
    category: 'physical',
    power: 40,
    accuracy: 1,
    status: null,
    statusChance: 0,
    ...overrides,
  };
}

const MOVES = [
  makeMove('tackle'),
  makeMove('ember', { type: 'fire', category: 'special', power: 40 }),
  makeMove('flamethrower', { type: 'fire', category: 'special', power: 60 }),
  makeMove('fire-blast', { type: 'fire', category: 'special', power: 80 }),
  makeMove('blast-burn', { type: 'fire', category: 'special', power: 120 }),
  makeMove('water-gun', { type: 'water', category: 'special', power: 40 }),
  makeMove('thunderbolt', { type: 'electric', category: 'special', power: 90 }),
  makeMove('discharge', { type: 'electric', category: 'special', power: 80 }),
  makeMove('ice-beam', { type: 'ice', category: 'special', power: 90 }),
  makeMove('shadow-ball', { type: 'ghost', category: 'special', power: 80 }),
  makeMove('will-o-wisp', {
    type: 'fire',
    category: 'status',
    power: 0,
    status: 'burn',
    statusChance: 1,
  }),
  makeMove('toxic', {
    type: 'poison',
    category: 'status',
    power: 0,
    status: 'poison',
    statusChance: 1,
  }),
  makeMove('thunder-wave', {
    type: 'electric',
    category: 'status',
    power: 0,
    status: 'paralysis',
    statusChance: 1,
  }),
  makeMove('spore', {
    type: 'grass',
    category: 'status',
    power: 0,
    status: 'sleep',
    statusChance: 1,
  }),
  makeMove('confuse-ray', {
    type: 'normal',
    category: 'status',
    power: 0,
    status: 'confusion',
    statusChance: 1,
  }),
  makeMove('tri-attack', {
    category: 'special',
    power: 80,
    status: 'tri',
    statusChance: 0.3,
  }),
];

const MOVE_INDEX = new Map(MOVES.map((move, index) => [move.id, index]));

function makeMon(id, { types = ['normal'], stats = {}, shinyEligible = false, moves = [] } = {}) {
  return {
    id,
    names: { zh: `Mon ${id}`, en: `Mon ${id}` },
    types,
    stats: {
      hp: 100,
      atk: 100,
      def: 100,
      spa: 100,
      spd: 100,
      spe: 100,
      ...stats,
    },
    shinyEligible,
    moves,
  };
}

const POKEMON = [
  makeMon(1, { types: ['fire'], moves: ['flamethrower'] }),
  makeMon(2, { types: ['water'], moves: ['water-gun'] }),
  makeMon(3, { types: ['ghost'], moves: ['shadow-ball', 'tackle'] }),
  makeMon(4, { types: ['normal'], moves: ['tackle'] }),
  makeMon(5, { types: ['normal'], moves: ['tackle', 'will-o-wisp'] }),
  makeMon(6, { types: ['normal'], moves: ['tackle', 'thunder-wave'] }),
  makeMon(7, { types: ['normal'], moves: ['tackle', 'spore'] }),
  makeMon(8, { types: ['normal'], moves: ['tackle', 'confuse-ray'] }),
  makeMon(9, { types: ['ground'], moves: ['tackle'] }),
  makeMon(10, { types: ['fire'], shinyEligible: true, moves: ['flamethrower'] }),
  makeMon(11, { types: ['normal'], moves: ['tackle'] }),
  makeMon(12, { types: ['ghost'], moves: ['shadow-ball'] }),
  makeMon(13, {
    types: ['fire'],
    moves: ['ember', 'flamethrower', 'fire-blast', 'blast-burn', 'tackle'],
  }),
  makeMon(14, {
    types: ['electric'],
    moves: ['thunderbolt', 'discharge', 'tackle', 'ice-beam'],
  }),
  makeMon(15, {
    types: ['fire'],
    moves: ['ember', 'flamethrower', 'water-gun', 'tackle'],
  }),
  makeMon(16, { types: ['normal'], moves: ['tri-attack'] }),
  makeMon(17, {
    types: ['normal'],
    moves: ['tackle', 'spore', 'will-o-wisp'],
  }),
  makeMon(18, { types: ['normal'], moves: ['tackle', 'toxic'] }),
];

const BOSSES = [
  {
    id: 101,
    pokemonId: 11,
    region: 'kanto',
    hpMult: 1,
    counterMoveId: null,
    burstMoveId: null,
  },
  {
    id: 102,
    pokemonId: 12,
    region: 'kanto',
    hpMult: 2,
    counterMoveId: null,
    burstMoveId: null,
  },
  {
    id: 103,
    pokemonId: 13,
    region: 'johto',
    hpMult: 1.5,
    counterMoveId: null,
    burstMoveId: null,
  },
  {
    id: 104,
    pokemonId: 14,
    region: 'hoenn',
    hpMult: 1.25,
    counterMoveId: null,
    burstMoveId: null,
  },
  {
    id: 105,
    pokemonId: 15,
    region: 'sinnoh',
    hpMult: 1,
    counterMoveId: 'water-gun',
    burstMoveId: 'flamethrower',
  },
];

function buildGameData(overrides = {}) {
  const { constants: constantOverrides = {}, ...rest } = overrides;
  return {
    constants: { ...CONSTANTS, ...constantOverrides },
    moves: MOVES,
    pokemon: POKEMON,
    bosses: BOSSES,
    ...rest,
  };
}

function score(overrides = {}) {
  const gameData = buildGameData(overrides);
  return { gameData, result: scoreBosses(gameData, createRules(gameData)) };
}

function bossById(result, id) {
  return result.bosses.find((boss) => boss.id === id);
}

function approx(actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    typeof actual === 'number'
      && Number.isFinite(actual)
      && Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${expected}, got ${actual}`,
  );
}

test('returns boss entries, roster-length grade arrays, and 16-slot detail tuples', () => {
  const { gameData, result } = score();
  assert.deepEqual(Object.keys(result).sort(), ['bosses', 'grades', 'med']);
  assert.equal(result.bosses.length, gameData.bosses.length);

  for (const boss of result.bosses) {
    const raw = gameData.bosses.find((entry) => entry.id === boss.id);
    assert.equal(boss.mon, gameData.pokemon.findIndex((mon) => mon.id === raw.pokemonId));
    assert.equal(boss.region, raw.region);
    assert.equal(boss.hp, 775);
    approx(boss.bhp, 775 * (1 + 0.7 * 5) * raw.hpMult, 1e-9, `bhp ${boss.id}`);
    assert.ok(Number.isInteger(boss.counter));
    assert.ok(Number.isInteger(boss.burst));
    assert.equal(boss.grades.o.length, gameData.pokemon.length);
    assert.equal(boss.grades.d.length, gameData.pokemon.length);
    assert.equal(boss.x.length, gameData.pokemon.length);
    assert.ok(boss.grades.o.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
    assert.ok(boss.grades.d.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));

    for (const tuple of boss.x) {
      assert.equal(tuple.length, 16);
      assert.ok(Array.isArray(tuple[2]));
      assert.ok(tuple[2].every((index) => Number.isInteger(index) && index >= 0));
      for (let slot = 0; slot < tuple.length; slot += 1) {
        if (slot === 2) continue;
        assert.equal(typeof tuple[slot], 'number', `slot ${slot} must be numeric`);
        assert.ok(!Number.isNaN(tuple[slot]), `slot ${slot} must not be NaN`);
      }
    }

    const normalized = normalizeScores(boss.x.map((tuple) => ({
      offense: tuple[4],
      defense: tuple[11],
    })));
    assert.deepEqual(boss.grades, { o: normalized.o, d: normalized.d });
    assert.deepEqual(boss.med, normalized.med);
  }

  assert.deepEqual(result.grades, {
    o: meanGrades(result.bosses.map((boss) => boss.grades.o)),
    d: meanGrades(result.bosses.map((boss) => boss.grades.d)),
  });
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.deepEqual(result.med, {
    o: mean(result.bosses.map((boss) => boss.med.o)),
    d: mean(result.bosses.map((boss) => boss.med.d)),
  });
});

test('zero-damage candidates get offense 0 and immune candidates get infinite defense -> 200', () => {
  const { result } = score();
  const tackleOnlyIndex = POKEMON.findIndex((mon) => mon.id === 4);
  const ghostIndex = POKEMON.findIndex((mon) => mon.id === 3);

  const bossGhost = bossById(result, 102);
  const zeroOffense = bossGhost.x[tackleOnlyIndex];
  assert.equal(zeroOffense[0], -1);
  assert.equal(zeroOffense[1], 0);
  assert.deepEqual(zeroOffense[2], []);
  assert.equal(zeroOffense[3], 0);
  assert.equal(zeroOffense[4], 0);
  assert.equal(zeroOffense[12], 0);
  assert.equal(bossGhost.grades.o[tackleOnlyIndex], 0);

  const bossNormal = bossById(result, 101);
  const immuneDefense = bossNormal.x[ghostIndex];
  assert.equal(immuneDefense[5], -1);
  assert.equal(immuneDefense[6], 0);
  assert.equal(immuneDefense[7], -1);
  assert.equal(immuneDefense[8], 0);
  assert.equal(immuneDefense[9], -1);
  assert.equal(immuneDefense[10], 0);
  assert.equal(immuneDefense[11], Infinity);
  assert.equal(bossNormal.grades.d[ghostIndex], 200);
});

test('offense uses mean roll, DOT fixed point, and status-move turn cost', () => {
  const { result } = score();
  const bossNormal = bossById(result, 101);
  const bossHp = 775 * (1 + 0.7 * 5);

  const fireIndex = POKEMON.findIndex((mon) => mon.id === 1);
  const fireTuple = bossNormal.x[fireIndex];
  const fireHitShare = 78.6 * MEAN_ROLL / bossHp;
  assert.equal(fireTuple[0], MOVE_INDEX.get('flamethrower'));
  approx(fireTuple[1], fireHitShare, 1e-12, 'fire hitShare');
  assert.deepEqual(fireTuple[2], []);
  assert.equal(fireTuple[3], 0);
  approx(fireTuple[4], fireHitShare, 1e-12, 'fire offenseRaw');
  assert.equal(fireTuple[12], 0);

  const burnIndex = POKEMON.findIndex((mon) => mon.id === 5);
  const burnTuple = bossNormal.x[burnIndex];
  const burnRate = 0.3 * 0.6;
  const burnMajor = (4 * burnRate) / (1 + 4 * burnRate);
  const burnStatusShare = 0.3 * (1 - burnMajor);
  const burnHitShare = 53.4 * MEAN_ROLL / bossHp;
  approx(burnTuple[1], burnHitShare, 1e-12, 'burn hitShare');
  assert.deepEqual(burnTuple[2], [MOVE_INDEX.get('will-o-wisp')]);
  approx(burnTuple[3], burnStatusShare, 1e-12, 'burn statusShare');
  approx(burnTuple[4], burnHitShare * (1 - burnStatusShare) + burnMajor / 60, 1e-12, 'burn offenseRaw');
  approx(burnTuple[12], burnMajor, 1e-12, 'burn dot occupancy');
  assert.equal(burnTuple[13], 0);
  assert.equal(burnTuple[14], 0);
  assert.equal(burnTuple[15], 0);

  const confuseIndex = POKEMON.findIndex((mon) => mon.id === 8);
  const confuseTuple = bossNormal.x[confuseIndex];
  const confuseRate = 0.3 * 0.6;
  const confused = (3.5 * confuseRate) / (1 + 3.5 * confuseRate);
  const confuseStatusShare = 0.3 * (1 - confused);
  const confuseHitShare = 53.4 * MEAN_ROLL / bossHp;
  approx(confuseTuple[3], confuseStatusShare, 1e-12, 'confuse statusShare');
  approx(confuseTuple[4], confuseHitShare * (1 - confuseStatusShare), 1e-12, 'confuse offenseRaw');
  assert.equal(confuseTuple[12], 0);
  approx(confuseTuple[15], confused, 1e-12, 'confused occupancy');
});

test('elite-5 resistance and team HP scaling affect raw values', () => {
  const burnIndex = POKEMON.findIndex((mon) => mon.id === 5);

  const { result: resistant } = score();
  const burnResisted = bossById(resistant, 101).x[burnIndex];

  const { result: unresisted } = score({
    constants: { elite: { ...CONSTANTS.elite, RESIST: { 5: 1 } } },
  });
  const burnUnresisted = bossById(unresisted, 101).x[burnIndex];
  assert.ok(burnResisted[3] > burnUnresisted[3], 'elite resistance means more status-move turns');
  assert.ok(burnResisted[12] < burnUnresisted[12], 'elite resistance lowers DOT');

  const rate = 0.3;
  const major = (4 * rate) / (1 + 4 * rate);
  approx(burnUnresisted[12], major, 1e-12, 'unresisted burn dot occupancy');
  approx(burnUnresisted[3], 0.3 * (1 - major), 1e-12, 'unresisted burn statusShare');

  const { result: noAllyHp } = score({
    constants: { enemyHpPerAlly: 0 },
  });
  const noAllyBoss = bossById(noAllyHp, 101);
  assert.equal(noAllyBoss.bhp, 775);
  const fireIndex = POKEMON.findIndex((mon) => mon.id === 1);
  approx(noAllyBoss.x[fireIndex][1], (78.6 * MEAN_ROLL) / 775, 1e-12, 'unscaled hitShare');

  const { result: fourPerson } = score({
    constants: { teamSize: 4, enemyHpPerAlly: 0.7 },
  });
  const fourPersonBoss = bossById(fourPerson, 101);
  approx(fourPersonBoss.bhp, 775 * (1 + 0.7 * 3), 1e-12, 'teamSize=4 boss HP');
  approx(
    fourPersonBoss.x[fireIndex][1],
    (78.6 * MEAN_ROLL) / (775 * 3.1),
    1e-12,
    'teamSize=4 hitShare',
  );

  const { result: customStatus } = score({
    constants: {
      bossStatus: { ...CONSTANTS.bossStatus, HURT: 30, DOT_TURNS: 2 },
    },
  });
  const customBurn = bossById(customStatus, 101).x[burnIndex];
  const customRate = 0.3 * 0.6;
  const customMajor = (2 * customRate) / (1 + 2 * customRate);
  approx(customBurn[12], customMajor, 1e-12, 'custom bossStatus DOT occupancy');
  approx(
    customBurn[4],
    customBurn[1] * (1 - customBurn[3]) + customMajor / 30,
    1e-12,
    'custom bossStatus DOT damage',
  );
  approx(customBurn[3], 0.3 * (1 - customMajor), 1e-12, 'custom bossStatus duration');
});

test('Elite V rank applies to boss HP, defense, and attack stats', () => {
  const { result } = score({ bosses: [{ ...BOSSES[0], rank: 5, hpMult: 6 }] });
  const [boss] = result.bosses;
  const tuple = boss.x[POKEMON.findIndex((mon) => mon.id === 4)];
  assert.equal(boss.hp, 1557);
  assert.equal(boss.bhp, 42039);
  const candidateDamage = (33.6 * 205 / 412 + 2) * 1.5;
  const bossDamage = (33.6 * 412 / 205 + 2) * 1.5;
  approx(tuple[1], candidateDamage * MEAN_ROLL / 42039, 1e-12, 'hit share against ranked defense');
  approx(tuple[6], bossDamage, 1e-9, 'damage from ranked attack');
});

test('Elite power and static damage scale every boss attack before defense is scored', () => {
  const { result } = score({
    bosses: [{ ...BOSSES[4], powerMult: 0.6 }],
    constants: { enemyDamage: { static: 0.8 } },
  });
  const [boss] = result.bosses;
  const tuple = boss.x[POKEMON.findIndex((mon) => mon.id === 2)];
  approx(tuple[6], 18.864, 1e-9, 'normal damage');
  approx(tuple[8], 8.544, 1e-9, 'counter damage');
  approx(tuple[10], 18.864, 1e-9, 'burst damage');
  approx(tuple[11], 310 / (18.864 / 6 + 0.3 * 8.544 + 6 / 8 * 18.864), 1e-9, 'raw defense');
});

test('an immune candidate takes the best hitting move in place of the configured burst', () => {
  const { result } = score({ bosses: [{ ...BOSSES[4], burstMoveId: 'tackle', powerMult: 0.6 }] });
  const [boss] = result.bosses;
  const tuple = boss.x[POKEMON.findIndex((mon) => mon.id === 3)];
  assert.equal(boss.burst, MOVE_INDEX.get('tackle'));
  assert.equal(tuple[9], MOVE_INDEX.get('flamethrower'));
  approx(tuple[10], 47.16, 1e-9, 'scaled fallback burst damage');
  approx(tuple[11], 310 / (47.16 / 6 + 0.3 * 21.36 + 6 / 8 * 47.16), 1e-9, 'raw defense');
});

test('an immune candidate takes typeless Struggle when every learned attack is immune', () => {
  const { result } = score({
    moves: [...MOVES, makeMove('struggle', { power: 50 })],
    bosses: [{ ...BOSSES[0], burstMoveId: 'tackle', powerMult: 0.6 }],
  });
  const [boss] = result.bosses;
  const tuple = boss.x[POKEMON.findIndex((mon) => mon.id === 3)];
  assert.equal(tuple[5], -1);
  assert.equal(tuple[9], MOVES.length);
  approx(tuple[10], 26.4, 1e-9, 'scaled Struggle without STAB or immunity');
});

test('zone counter and burst override defaults; default counter picks lower-median STAB or weakest coverage', () => {
  const { result } = score();
  const waterIndex = POKEMON.findIndex((mon) => mon.id === 2);
  const groundIndex = POKEMON.findIndex((mon) => mon.id === 9);

  const zoneBoss = bossById(result, 105);
  const zoneTuple = zoneBoss.x[waterIndex];
  assert.equal(zoneBoss.counter, MOVE_INDEX.get('water-gun'));
  assert.equal(zoneBoss.burst, MOVE_INDEX.get('flamethrower'));
  assert.equal(zoneTuple[7], MOVE_INDEX.get('water-gun'));
  assert.equal(zoneTuple[9], MOVE_INDEX.get('flamethrower'));
  approx(zoneTuple[8], 17.8, 1e-9, 'zone counter damage');
  approx(zoneTuple[10], 39.3, 1e-9, 'zone burst damage');

  const fireBoss = bossById(result, 103);
  const fireTuple = fireBoss.x[waterIndex];
  assert.equal(fireBoss.counter, -1);
  assert.equal(fireBoss.burst, -1);
  assert.equal(fireTuple[7], MOVE_INDEX.get('flamethrower'));
  approx(fireTuple[8], 39.3, 1e-9, 'lower-median STAB counter damage');
  assert.equal(fireTuple[9], fireTuple[5]);
  assert.equal(fireTuple[10], fireTuple[6]);
  assert.equal(fireTuple[5], MOVE_INDEX.get('blast-burn'));
  approx(fireTuple[6], 77.1, 1e-9, 'targeted damage');

  const electricBoss = bossById(result, 104);
  const electricTuple = electricBoss.x[groundIndex];
  assert.equal(electricTuple[7], MOVE_INDEX.get('tackle'));
  approx(electricTuple[8], 35.6, 1e-9, 'weakest coverage counter damage');
  assert.equal(electricTuple[5], MOVE_INDEX.get('ice-beam'));
  approx(electricTuple[6], 155.2, 1e-9, 'targeted damage');
  assert.equal(electricTuple[9], MOVE_INDEX.get('ice-beam'));
});

test('boss status effects reduce normal, counter, and burst damage in defense', () => {
  const { result } = score();
  const bossNormal = bossById(result, 101);
  const bossHpStat = 310;
  const tackleDamage = 53.4;

  const paraIndex = POKEMON.findIndex((mon) => mon.id === 6);
  const paraTuple = bossNormal.x[paraIndex];
  const paraRate = 0.3 * AVERAGE_RESIST * 0.6;
  const paraTurns = 1.5;
  const para = (paraTurns * paraRate) / (1 + paraTurns * paraRate);
  assert.equal(paraTuple[12], 0);
  approx(paraTuple[13], para, 1e-12, 'paralysis occupancy');
  assert.equal(paraTuple[14], 0);
  assert.equal(paraTuple[15], 0);
  const paraPerRound = (
    tackleDamage / 6
    + (1 - 0.2 * para) * 0.3 * tackleDamage
    + (6 / 8) * tackleDamage
  );
  approx(paraTuple[11], bossHpStat / paraPerRound, 1e-9, 'paralysis defenseRaw');

  const sleepIndex = POKEMON.findIndex((mon) => mon.id === 7);
  const sleepTuple = bossNormal.x[sleepIndex];
  const sleepRate = 0.3 * AVERAGE_RESIST * 0.6;
  const lockTurns = 7 / 6;
  const lockCooldown = 3;
  const lock = (lockTurns * sleepRate)
    / (1 + (lockTurns + lockCooldown) * sleepRate);
  assert.equal(sleepTuple[12], 0);
  approx(sleepTuple[14], lock, 1e-12, 'lock occupancy');
  assert.equal(sleepTuple[13], 0);
  assert.equal(sleepTuple[15], 0);
  const sleepPerRound = (
    (1 - lock) * tackleDamage / 6
    + (1 - lock) * 0.3 * tackleDamage
    + (6 / 8) * tackleDamage
  );
  approx(sleepTuple[11], bossHpStat / sleepPerRound, 1e-9, 'lock defenseRaw');

  const confuseIndex = POKEMON.findIndex((mon) => mon.id === 8);
  const confuseTuple = bossNormal.x[confuseIndex];
  const confuseRate = 0.3 * 0.6;
  const confused = (3.5 * confuseRate) / (1 + 3.5 * confuseRate);
  approx(confuseTuple[15], confused, 1e-12, 'confused occupancy');
  assert.equal(confuseTuple[13], 0);
  assert.equal(confuseTuple[14], 0);
  const confusePerRound = (
    (1 - 0.33 * confused) * tackleDamage / 6
    + 0.3 * tackleDamage
    + (6 / 8) * tackleDamage
  );
  approx(confuseTuple[11], bossHpStat / confusePerRound, 1e-9, 'confusion defenseRaw');

  const fireIndex = POKEMON.findIndex((mon) => mon.id === 1);
  const fireTuple = bossNormal.x[fireIndex];
  const simplePerRound = tackleDamage / 6 + 0.3 * tackleDamage + (6 / 8) * tackleDamage;
  approx(fireTuple[11], bossHpStat / simplePerRound, 1e-9, 'HP stat defenseRaw');
});

test('parameterizes legendZone constants in defense and keeps grades finite', () => {
  const fireIndex = POKEMON.findIndex((mon) => mon.id === 1);
  const { result: base } = score();
  const baseRaw = bossById(base, 101).x[fireIndex][11];

  const { result: strongCounter } = score({
    constants: { legendZone: { ...CONSTANTS.legendZone, COUNTER: 0.6 } },
  });
  const strongCounterRaw = bossById(strongCounter, 101).x[fireIndex][11];
  assert.ok(strongCounterRaw < baseRaw, 'higher counter multiplier lowers defense raw');

  const { result: slowerRage } = score({
    constants: { legendZone: { ...CONSTANTS.legendZone, RAGE: 16 } },
  });
  const slowerRageRaw = bossById(slowerRage, 101).x[fireIndex][11];
  assert.ok(slowerRageRaw > baseRaw, 'higher rage threshold lowers incoming damage');

  for (const boss of base.bosses) {
    assert.ok(boss.grades.o.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
    assert.ok(boss.grades.d.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
  }
});

test('Tri Attack DOT uses only the burn branch; paralysis and freeze do not add DOT', () => {
  const { result } = score();
  const bossNormal = bossById(result, 101);
  const triIndex = POKEMON.findIndex((mon) => mon.id === 16);
  const tuple = bossNormal.x[triIndex];
  const bossHp = 775 * (1 + 0.7 * 5);
  const hitShare = 103.8 * MEAN_ROLL / bossHp;

  const burnRate = 0.1 * 0.6;
  const paraRate = 0.1 * 0.6;
  const freezeRate = 0.1 * 0.6;
  const totalRate = burnRate + paraRate + freezeRate;
  const held = (4 * totalRate) / (1 + 4 * totalRate);
  const dot = held * (burnRate / totalRate);
  const paraWithFade = paraRate * AVERAGE_RESIST;
  const para = (1.5 * paraWithFade) / (1 + 1.5 * paraWithFade);
  const lockTurns = 7 / 6;
  const lockCooldown = 3;
  const freezeWithFade = freezeRate * AVERAGE_RESIST;
  const lock = (lockTurns * freezeWithFade)
    / (1 + (lockTurns + lockCooldown) * freezeWithFade);

  assert.equal(tuple[3], 0);
  approx(tuple[4], hitShare + dot / 60, 1e-12, 'tri-attack offenseRaw');
  approx(tuple[12], dot, 1e-12, 'tri-attack burn-only dot');
  assert.ok(tuple[12] < held, 'paralysis and freeze branches must not inflate DOT');
  approx(tuple[13], para, 1e-12, 'tri-attack para');
  approx(tuple[14], lock, 1e-12, 'tri-attack lock');
  assert.equal(tuple[15], 0);
});

test('uses the last applicable status move while still reporting all applicable status moves', () => {
  const { result } = score();
  const bossNormal = bossById(result, 101);
  const mixedIndex = POKEMON.findIndex((mon) => mon.id === 17);
  const tuple = bossNormal.x[mixedIndex];
  const rate = 0.3 * 0.6;
  const major = (4 * rate) / (1 + 4 * rate);

  assert.deepEqual(tuple[2], [MOVE_INDEX.get('spore'), MOVE_INDEX.get('will-o-wisp')]);
  approx(tuple[3], 0.3 * (1 - major), 1e-12, 'last-applicable statusShare');
  approx(tuple[4], tuple[1] * (1 - tuple[3]) + major / 60, 1e-12, 'last-applicable offenseRaw');
  approx(tuple[12], major, 1e-12, 'last-applicable dot occupancy');
  assert.equal(tuple[13], 0);
  assert.equal(tuple[14], 0);
  assert.equal(tuple[15], 0);
});

test('only burn and poison contribute DOT; paralysis, sleep, and freeze add zero DOT', () => {
  const { result } = score();
  const bossNormal = bossById(result, 101);
  const bossHp = 775 * (1 + 0.7 * 5);
  const tackleHitShare = 53.4 * MEAN_ROLL / bossHp;

  const paraIndex = POKEMON.findIndex((mon) => mon.id === 6);
  const paraTuple = bossNormal.x[paraIndex];
  assert.equal(paraTuple[12], 0);
  assert.ok(paraTuple[13] > 0);
  approx(
    paraTuple[4],
    tackleHitShare * (1 - paraTuple[3]),
    1e-12,
    'Thunder Wave must not add DOT offense',
  );

  const sleepIndex = POKEMON.findIndex((mon) => mon.id === 7);
  const sleepTuple = bossNormal.x[sleepIndex];
  assert.equal(sleepTuple[12], 0);
  assert.ok(sleepTuple[14] > 0);
  approx(
    sleepTuple[4],
    tackleHitShare * (1 - sleepTuple[3]),
    1e-12,
    'Spore must not add DOT offense',
  );

  const burnIndex = POKEMON.findIndex((mon) => mon.id === 5);
  const burnTuple = bossNormal.x[burnIndex];
  assert.ok(burnTuple[12] > 0);
  approx(
    burnTuple[4],
    tackleHitShare * (1 - burnTuple[3]) + burnTuple[12] / 60,
    1e-12,
    'Will-O-Wisp adds DOT offense',
  );

  const poisonIndex = POKEMON.findIndex((mon) => mon.id === 18);
  const poisonTuple = bossNormal.x[poisonIndex];
  assert.ok(poisonTuple[12] > 0);
  assert.equal(poisonTuple[13], 0);
  assert.equal(poisonTuple[14], 0);
  assert.equal(poisonTuple[15], 0);
  approx(
    poisonTuple[4],
    tackleHitShare * (1 - poisonTuple[3]) + poisonTuple[12] / 60,
    1e-12,
    'Toxic adds DOT offense',
  );
});

test('paralysis blocks counters only while sleep/freeze lock normal and counter attacks', () => {
  const { result } = score();
  const bossNormal = bossById(result, 101);
  const bossHpStat = 310;
  const targetedDamage = 53.4;
  const counterDamage = 53.4;
  const burstDamage = 53.4;
  const baselinePerRound = (
    targetedDamage / 6
    + 0.3 * counterDamage
    + (6 / 8) * burstDamage
  );

  const paraIndex = POKEMON.findIndex((mon) => mon.id === 6);
  const paraTuple = bossNormal.x[paraIndex];
  const para = paraTuple[13];
  const paraPerRound = (
    targetedDamage / 6
    + (1 - 0.2 * para) * 0.3 * counterDamage
    + (6 / 8) * burstDamage
  );
  approx(paraTuple[11], bossHpStat / paraPerRound, 1e-9, 'paralysis defenseRaw');
  assert.ok(paraTuple[11] > bossHpStat / baselinePerRound);

  const sleepIndex = POKEMON.findIndex((mon) => mon.id === 7);
  const sleepTuple = bossNormal.x[sleepIndex];
  const lock = sleepTuple[14];
  const lockPerRound = (
    (1 - lock) * targetedDamage / 6
    + (1 - lock) * 0.3 * counterDamage
    + (6 / 8) * burstDamage
  );
  approx(sleepTuple[11], bossHpStat / lockPerRound, 1e-9, 'lock defenseRaw');
  assert.ok(sleepTuple[11] > paraTuple[11]);
});

test('parameterizes repeat resist, paralysis/lock fade turns, and lock cooldown', () => {
  const paraIndex = POKEMON.findIndex((mon) => mon.id === 6);
  const sleepIndex = POKEMON.findIndex((mon) => mon.id === 7);
  const burnIndex = POKEMON.findIndex((mon) => mon.id === 5);
  const triIndex = POKEMON.findIndex((mon) => mon.id === 16);
  const { result: base } = score();
  const baseBoss = bossById(base, 101);
  const basePara = baseBoss.x[paraIndex][13];
  const baseLock = baseBoss.x[sleepIndex][14];
  const baseBurnDot = baseBoss.x[burnIndex][12];
  const baseBurnOffense = baseBoss.x[burnIndex][4];
  const baseTriDot = baseBoss.x[triIndex][12];

  const { result: floorRaised } = score({
    constants: {
      statusResist: { ...STATUS_RESIST, FLOOR: 0.5 },
    },
  });
  const raisedBoss = bossById(floorRaised, 101);
  assert.ok(
    raisedBoss.x[paraIndex][13] > basePara,
    'higher repeat-resist floor raises paralysis occupancy',
  );
  const raisedParaRate = 0.3 * 0.6 * 0.6;
  const raisedPara = (1.5 * raisedParaRate) / (1 + 1.5 * raisedParaRate);
  approx(raisedBoss.x[paraIndex][13], raisedPara, 1e-12, 'boss-only repeat resist floor');
  assert.ok(
    raisedBoss.x[sleepIndex][14] > baseLock,
    'higher repeat-resist floor raises lock occupancy',
  );
  approx(raisedBoss.x[burnIndex][12], baseBurnDot, 1e-12, 'repeat resist must not apply to DOT');
  approx(raisedBoss.x[burnIndex][4], baseBurnOffense, 1e-12, 'repeat resist must not affect burn offense');
  approx(raisedBoss.x[triIndex][12], baseTriDot, 1e-12, 'repeat resist must not affect Tri Attack DOT');

  const { result: fallbackResist } = score({
    constants: { statusResist: undefined },
  });
  const fallbackBoss = bossById(fallbackResist, 101);
  approx(fallbackBoss.x[paraIndex][13], basePara, 1e-12, 'fallback repeat resist para');
  approx(fallbackBoss.x[sleepIndex][14], baseLock, 1e-12, 'fallback repeat resist lock');

  const { result: oneTurnPara } = score({
    constants: {
      bossStatus: {
        ...CONSTANTS.bossStatus,
        FADE: { ...CONSTANTS.bossStatus.FADE, paralysis: [1] },
      },
    },
  });
  assert.ok(
    bossById(oneTurnPara, 101).x[paraIndex][13] < basePara,
    'shorter paralysis fade lowers paralysis occupancy',
  );

  const { result: shortCooldown } = score({
    constants: {
      bossStatus: { ...CONSTANTS.bossStatus, LOCK_CD: 0 },
    },
  });
  assert.ok(
    bossById(shortCooldown, 101).x[sleepIndex][14] > baseLock,
    'shorter lock cooldown raises lock occupancy',
  );
});

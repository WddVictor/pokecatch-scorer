const test = require('node:test');
const assert = require('node:assert/strict');

const { createRules } = require('../lib/rules.cjs');
const {
  meanGrades,
  normalize,
  rosterMedian,
} = require('../lib/normalize.cjs');
const { scalePokemon } = require('../lib/score-underground.cjs');
const { scoreLeague } = require('../lib/score-league.cjs');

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
  {
    id: 'will-o-wisp',
    names: { zh: '鬼火', en: 'Will-O-Wisp' },
    type: 'fire',
    category: 'status',
    power: 0,
    accuracy: 1,
    status: 'burn',
    statusChance: 1,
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
    region: 'kanto',
    moves,
  };
}

const POKEMON = [
  makeMon(1, {
    stats: { hp: 80, atk: 250, def: 80, spa: 80, spd: 80, spe: 250 },
    moves: ['mega-hit'],
  }),
  makeMon(2, {
    stats: { hp: 10, atk: 5, def: 5, spa: 5, spd: 5, spe: 5 },
  }),
  makeMon(3, {
    stats: { hp: 160, atk: 100, def: 140, spa: 80, spd: 120, spe: 60 },
  }),
  makeMon(4, {
    stats: { hp: 100, atk: 120, def: 80, spa: 120, spd: 80, spe: 90 },
    moves: ['tackle', 'will-o-wisp'],
  }),
  makeMon(5, {
    stats: { hp: 100, atk: 90, def: 80, spa: 90, spd: 80, spe: 80 },
    moves: ['growl'],
  }),
  makeMon(6, {
    stats: { hp: 120, atk: 110, def: 100, spa: 90, spd: 100, spe: 70 },
  }),
  makeMon(7, {
    stats: { hp: 60, atk: 140, def: 50, spa: 80, spd: 50, spe: 120 },
  }),
  makeMon(8, {
    stats: { hp: 140, atk: 80, def: 120, spa: 80, spd: 120, spe: 40 },
  }),
  makeMon(101, {
    stats: { hp: 30, atk: 60, def: 30, spa: 30, spd: 30, spe: 10 },
  }),
  makeMon(102, {
    stats: { hp: 40, atk: 90, def: 35, spa: 40, spd: 35, spe: 20 },
  }),
];

const LEAGUE = [
  {
    region: 'kanto',
    leaderKey: 'Olga',
    names: { zh: '科拿', en: 'Lorelei' },
    type: 'ice',
    champion: false,
    team: [101, 101, 102],
    power: 0.5,
  },
  {
    region: 'kanto',
    leaderKey: 'Blue',
    names: { zh: '青绿', en: 'Blue' },
    type: 'normal',
    champion: true,
    team: [102, 101, 102, 101, 102, 101],
    power: 0.9,
  },
  {
    region: 'sinnoh',
    leaderKey: 'Cynthia',
    names: { zh: '竹兰', en: 'Cynthia' },
    type: 'dragon',
    champion: true,
    team: [102, 101],
    power: 1.2,
  },
];

function buildGameData(overrides = {}) {
  const { constants: constantOverrides = {}, ...rest } = overrides;
  return {
    constants: { ...CONSTANTS, ...constantOverrides },
    moves: MOVES,
    pokemon: POKEMON,
    league: LEAGUE,
    ...rest,
  };
}

function scaleHpOnly(mon, scale) {
  const scaled = scalePokemon(mon, scale);
  return { ...mon, stats: { ...mon.stats, hp: scaled.stats.hp } };
}

function expectedLeague(gameData, rules) {
  const constants = gameData.constants;
  const rankScale = constants.rankStat ** constants.rankMax;
  const resist = constants.elite.RESIST['5'];
  const monById = new Map(gameData.pokemon.map((mon) => [mon.id, mon]));
  const trainers = gameData.league.map((trainer) => {
    const hpScale = constants.gymHpMult
      * trainer.power
      * (Math.max(1, 6 / trainer.team.length) ** constants.gymTeamExp);
    const opponents = trainer.team.map((id) => (
      scaleHpOnly(scalePokemon(monById.get(id), rankScale), hpScale)
    ));
    const rows = gameData.pokemon.map((candidate) => rules.chapterTime(candidate, opponents, {
      foeDamage: constants.gymDamage * trainer.power,
      resist,
    }));
    const raw = rows.map((row) => {
      const costs = row.map((entry) => entry[1]);
      if (!costs.some((cost) => cost > 0)) return Infinity;
      return 1 / costs.reduce((sum, cost) => sum + cost, 0);
    });
    return {
      raw,
      x: rows.map((row) => [
        row.reduce((sum, entry) => sum + entry[0], 0),
        row.map((entry) => entry[1]),
      ]),
      grades: { o: normalize(raw) },
      med: { o: rosterMedian(raw) },
    };
  });
  return {
    trainers,
    grades: { o: meanGrades(trainers.map((trainer) => trainer.grades.o)) },
    med: {
      o: trainers.reduce((sum, trainer) => sum + trainer.med.o, 0) / trainers.length,
    },
  };
}

function approx(actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    typeof actual === 'number'
      && Number.isFinite(actual)
      && Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${expected}, got ${actual}`,
  );
}

test('scores each league trainer with rank-5 stats, gym scaling, team exponent, and heals', () => {
  const gameData = buildGameData();
  const rules = createRules(gameData);
  const result = scoreLeague(gameData, rules);
  const expected = expectedLeague(gameData, rules);

  assert.deepEqual(Object.keys(result).sort(), ['grades', 'med', 'trainers']);
  assert.equal(result.trainers.length, LEAGUE.length);
  assert.equal(result.grades.o.length, POKEMON.length);
  assert.ok(result.grades.o.every((value) => (
    Number.isFinite(value) && value >= 0 && value <= 200
  )));
  assert.deepEqual(result.grades.o, expected.grades.o);
  approx(result.med.o, expected.med.o, 1e-12, 'top-level median');

  for (let trainerIndex = 0; trainerIndex < result.trainers.length; trainerIndex += 1) {
    const trainer = result.trainers[trainerIndex];
    const source = LEAGUE[trainerIndex];
    const match = expected.trainers[trainerIndex];

    assert.equal(trainer.region, source.region);
    assert.equal(trainer.leaderKey, source.leaderKey);
    assert.deepEqual(trainer.names, source.names);
    assert.equal(trainer.type, source.type);
    assert.equal(trainer.champion, source.champion);
    assert.equal(trainer.power, source.power);
    assert.deepEqual(
      trainer.team,
      source.team.map((id) => POKEMON.findIndex((mon) => mon.id === id)),
    );
    assert.deepEqual(trainer.grades.o, match.grades.o);
    assert.equal(trainer.med.o, match.med.o);
    assert.equal(trainer.x.length, POKEMON.length);
    assert.ok(trainer.grades.o.every((value) => (
      Number.isFinite(value) && value >= 0 && value <= 200
    )));
    assert.ok(Number.isFinite(trainer.med.o));

    for (let candidateIndex = 0; candidateIndex < POKEMON.length; candidateIndex += 1) {
      const row = trainer.x[candidateIndex];
      const expectedRow = match.x[candidateIndex];
      assert.equal(row.length, 2);
      assert.ok(Array.isArray(row[1]));
      assert.equal(row[1].length, source.team.length);
      approx(row[0], expectedRow[0], 1e-9, `trainer ${trainerIndex} actions ${candidateIndex}`);
      for (let opponentIndex = 0; opponentIndex < expectedRow[1].length; opponentIndex += 1) {
        approx(
          row[1][opponentIndex],
          expectedRow[1][opponentIndex],
          1e-9,
          `trainer ${trainerIndex} cost ${candidateIndex}:${opponentIndex}`,
        );
      }
    }

    const fast = trainer.x[0];
    assert.deepEqual(fast[1], fast[1].map(() => 0));
    assert.equal(trainer.grades.o[0], 200);

    const weak = trainer.x[1];
    assert.ok(weak[1].some((cost) => cost > 0 && Number.isFinite(cost)));
    assert.ok(Number.isFinite(trainer.grades.o[1]));
    assert.ok(Number.isFinite(trainer.grades.o[4]));
  }
});

test('keeps each trainer independent so healing happens before every fight', () => {
  const gameData = buildGameData();
  const rules = createRules(gameData);
  const full = scoreLeague(gameData, rules);
  const solo = scoreLeague({ ...gameData, league: [LEAGUE[1]] }, rules);

  assert.equal(solo.trainers.length, 1);
  assert.deepEqual(solo.trainers[0], full.trainers[1]);
});

test('reads rank, gym, and elite-resistance constants for league scoring', () => {
  const withStatusFoe = buildGameData();
  withStatusFoe.pokemon = withStatusFoe.pokemon.map((mon) => (
    mon.id === 102 ? { ...mon, moves: ['tackle', 'will-o-wisp'] } : mon
  ));
  const overrides = {
    rankStat: 1.1,
    rankMax: 4,
    gymHpMult: 2.1,
    gymDamage: 1.7,
    gymTeamExp: 0.4,
    elite: { RESIST: { 5: 0.25 } },
  };
  const tuned = {
    ...withStatusFoe,
    constants: { ...withStatusFoe.constants, ...overrides },
  };
  const tunedRules = createRules(tuned);
  const actual = scoreLeague(tuned, tunedRules);
  const expected = expectedLeague(tuned, tunedRules);

  assert.deepEqual(actual.grades.o, expected.grades.o);
  approx(actual.med.o, expected.med.o, 1e-12, 'tuned median');
  for (let trainerIndex = 0; trainerIndex < actual.trainers.length; trainerIndex += 1) {
    assert.deepEqual(actual.trainers[trainerIndex].grades.o, expected.trainers[trainerIndex].grades.o);
    assert.equal(actual.trainers[trainerIndex].med.o, expected.trainers[trainerIndex].med.o);
    for (let candidateIndex = 0; candidateIndex < POKEMON.length; candidateIndex += 1) {
      approx(
        actual.trainers[trainerIndex].x[candidateIndex][0],
        expected.trainers[trainerIndex].x[candidateIndex][0],
        1e-9,
      );
      for (let opponentIndex = 0; opponentIndex < expected.trainers[trainerIndex].x[candidateIndex][1].length; opponentIndex += 1) {
        approx(
          actual.trainers[trainerIndex].x[candidateIndex][1][opponentIndex],
          expected.trainers[trainerIndex].x[candidateIndex][1][opponentIndex],
          1e-9,
        );
      }
    }
  }
});

test('fails loudly when a league team references an unknown Pokémon', () => {
  const gameData = buildGameData({
    league: [{ ...LEAGUE[0], team: [101, 9999] }],
  });
  const rules = createRules(gameData);
  assert.throws(() => scoreLeague(gameData, rules), /unknown league/i);
});

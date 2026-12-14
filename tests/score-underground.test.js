const test = require('node:test');
const assert = require('node:assert/strict');

const { createRules } = require('../lib/rules.cjs');
const { meanGrades, normalizeScores } = require('../lib/normalize.cjs');
const { scoreUnderground } = require('../lib/score-underground.cjs');

const MEAN_ROLL = 0.925 * (1 + (1 / 24) * 0.5);

const TYPE_CHART = {
  fire: { fire: 0.5, water: 0.5, grass: 2, rock: 0.5, ice: 2, bug: 2, steel: 2 },
  water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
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
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
  rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
  fighting: {
    normal: 2,
    ice: 2,
    poison: 0.5,
    flying: 0.5,
    psychic: 0.5,
    bug: 0.5,
    rock: 2,
    ghost: 0,
    dark: 2,
    steel: 2,
    fairy: 0.5,
  },
  flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
};

function makeMove(id, overrides = {}) {
  return {
    id,
    names: { zh: id, en: id },
    type: 'normal',
    category: 'physical',
    power: 60,
    accuracy: 1,
    status: null,
    statusChance: 0,
    ...overrides,
  };
}

const MOVES = [
  makeMove('flame', { type: 'fire', category: 'special' }),
  makeMove('aqua', { type: 'water', category: 'special' }),
  makeMove('grass-knot', { type: 'grass', category: 'special' }),
  makeMove('thunderbolt', { type: 'electric', category: 'special' }),
  makeMove('rockfall', { type: 'rock' }),
  makeMove('tackle', { type: 'normal', power: 40 }),
  makeMove('shadow', { type: 'ghost', category: 'special' }),
  makeMove('poison-sting', {
    type: 'poison',
    power: 50,
    status: 'poison',
    statusChance: 0.3,
  }),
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
];

const CONSTANTS = {
  maxLevel: 100,
  shinyStatBonus: 0.1,
  hpLevelScale: 1.5,
  hpLevelMax: 2.5,
  hpBoost: 1.1,
  rankStat: 1.15,
  typeChart: TYPE_CHART,
  statusFx: { DOT_TURNS: 5, PARA_TURNS: 3 },
  statusMoveChance: 0.3,
  statusResist: { STEP: 0.6, FLOOR: 0.25, EDGE_LANDS: 6 },
  fullParaChance: 0.25,
  thawChance: 0.2,
  confusionSelfHit: 0.33,
  maxRounds: 200,
  enemyDamage: { wild: 0.85, trainer: 0.9, static: 1 },
  singleForms: [386],
  teamApart: [[643, [64602]]],
  underground: {
    TEAM: 3,
    LV0: 30,
    STEP: 0.7,
    OVER: 0.007,
    FLOORS: 500,
    CAMP: 0.17,
    GUARD_EVERY: 10,
    GUARD_MULT: 2,
    GUARD_POOL: 10,
    DEEP_FROM: 200,
    DEEP_OVER: 0.002,
  },
};

function makeMon(id, {
  types = ['normal'],
  stats = {},
  moves = [],
  underground = false,
  shinyEligible = false,
  baseId = id,
} = {}) {
  return {
    id,
    dex: id,
    baseId,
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
    rarity: underground ? 'rare' : 'common',
    shinyEligible,
    underground,
    moves,
  };
}

const POKEMON = [
  makeMon(1, {
    types: ['fire'],
    stats: { hp: 80, atk: 80, def: 80, spa: 110, spd: 85, spe: 100 },
    moves: ['flame', 'will-o-wisp'],
  }),
  makeMon(2, {
    types: ['water'],
    stats: { hp: 90, atk: 80, def: 90, spa: 100, spd: 90, spe: 80 },
    moves: ['aqua', 'will-o-wisp'],
  }),
  makeMon(3, {
    types: ['normal'],
    stats: { hp: 100, atk: 90, def: 100, spa: 60, spd: 90, spe: 70 },
    moves: ['tackle'],
  }),
  makeMon(4, {
    types: ['rock'],
    stats: { hp: 110, atk: 100, def: 120, spa: 50, spd: 70, spe: 40 },
    moves: ['rockfall'],
  }),
  makeMon(5, {
    types: ['grass'],
    stats: { hp: 85, atk: 70, def: 85, spa: 105, spd: 90, spe: 90 },
    moves: ['grass-knot', 'toxic'],
  }),
  makeMon(6, {
    types: ['ghost'],
    stats: { hp: 80, atk: 60, def: 80, spa: 110, spd: 90, spe: 95 },
    moves: ['shadow', 'toxic'],
  }),
  makeMon(201, {
    types: ['fire', 'rock'],
    stats: { hp: 80, atk: 90, def: 90, spa: 70, spd: 70, spe: 60 },
    moves: ['rockfall', 'will-o-wisp'],
    underground: true,
  }),
  makeMon(202, {
    types: ['rock'],
    stats: { hp: 85, atk: 95, def: 100, spa: 60, spd: 75, spe: 50 },
    moves: ['rockfall', 'toxic'],
    underground: true,
  }),
  makeMon(203, {
    types: ['water'],
    stats: { hp: 90, atk: 80, def: 90, spa: 90, spd: 85, spe: 70 },
    moves: ['aqua'],
    underground: true,
  }),
  makeMon(204, {
    types: ['fire'],
    stats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
    moves: ['flame'],
    underground: false,
  }),
  makeMon(205, {
    types: ['grass', 'fire'],
    stats: { hp: 90, atk: 75, def: 85, spa: 95, spd: 85, spe: 75 },
    moves: ['grass-knot', 'flame'],
    underground: true,
  }),
  makeMon(206, {
    types: ['electric', 'water'],
    stats: { hp: 80, atk: 70, def: 80, spa: 105, spd: 85, spe: 100 },
    moves: ['thunderbolt'],
    underground: true,
  }),
  makeMon(301, {
    types: ['rock'],
    stats: { hp: 100, atk: 100, def: 110, spa: 70, spd: 80, spe: 60 },
    moves: ['rockfall', 'will-o-wisp'],
    underground: true,
  }),
  makeMon(302, {
    types: ['water'],
    stats: { hp: 100, atk: 80, def: 100, spa: 100, spd: 90, spe: 70 },
    moves: ['aqua', 'toxic'],
    underground: true,
  }),
  makeMon(303, {
    types: ['ghost'],
    stats: { hp: 90, atk: 70, def: 90, spa: 100, spd: 90, spe: 80 },
    moves: ['shadow', 'toxic'],
    underground: true,
  }),
  makeMon(401, {
    types: ['fire'],
    stats: { hp: 85, atk: 85, def: 85, spa: 95, spd: 85, spe: 85 },
    moves: ['flame', 'tackle'],
  }),
  makeMon(402, {
    types: ['water'],
    stats: { hp: 95, atk: 80, def: 95, spa: 90, spd: 90, spe: 75 },
    moves: ['aqua', 'toxic'],
  }),
  makeMon(403, {
    types: ['grass'],
    stats: { hp: 80, atk: 75, def: 80, spa: 100, spd: 90, spe: 85 },
    moves: ['grass-knot', 'tackle'],
  }),
  makeMon(404, {
    types: ['electric'],
    stats: { hp: 75, atk: 70, def: 75, spa: 105, spd: 85, spe: 105 },
    moves: ['thunderbolt', 'tackle'],
  }),
  makeMon(405, {
    types: ['rock'],
    stats: { hp: 105, atk: 100, def: 115, spa: 55, spd: 75, spe: 45 },
    moves: ['rockfall', 'tackle'],
  }),
  makeMon(406, {
    types: ['normal'],
    stats: { hp: 95, atk: 95, def: 90, spa: 65, spd: 85, spe: 80 },
    moves: ['tackle'],
  }),
  makeMon(407, {
    types: ['ghost'],
    stats: { hp: 80, atk: 65, def: 80, spa: 105, spd: 90, spe: 90 },
    moves: ['shadow', 'toxic'],
  }),
  makeMon(408, {
    types: ['fire', 'rock'],
    stats: { hp: 100, atk: 95, def: 105, spa: 75, spd: 80, spe: 55 },
    moves: ['flame', 'rockfall'],
  }),
  makeMon(409, {
    types: ['water', 'electric'],
    stats: { hp: 85, atk: 75, def: 85, spa: 100, spd: 85, spe: 95 },
    moves: ['aqua', 'thunderbolt'],
  }),
];

const BIOMES = [
  { id: 'volcanic', names: { zh: '火山', en: 'Volcanic' }, types: ['fire', 'rock'], guardIds: [301] },
  { id: 'flooded', names: { zh: '水淹', en: 'Flooded' }, types: ['water', 'grass', 'electric'], guardIds: [302] },
  { id: 'ghost', names: { zh: '幽暗', en: 'Shadowy' }, types: ['ghost'], guardIds: [303] },
];

function makeGameData() {
  const gameData = {
    constants: CONSTANTS,
    pokemon: POKEMON,
    moves: MOVES,
    biomes: BIOMES,
  };
  return { gameData, rules: createRules(gameData) };
}

function approx(actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${expected}, got ${actual}`,
  );
}

function scaleBaseStats(stats, scale) {
  return {
    hp: (scale * (2 * stats.hp + 110) - 110) / 2,
    atk: (scale * (2 * stats.atk + 5) - 5) / 2,
    def: (scale * (2 * stats.def + 5) - 5) / 2,
    spa: (scale * (2 * stats.spa + 5) - 5) / 2,
    spd: (scale * (2 * stats.spd + 5) - 5) / 2,
    spe: (scale * (2 * stats.spe + 5) - 5) / 2,
  };
}

function scaledMon(mon, scale) {
  return { ...mon, stats: scaleBaseStats(mon.stats, scale) };
}

function weightedGeomean(values, weights) {
  let totalWeight = 0;
  let weightedLogs = 0;
  for (let index = 0; index < values.length; index += 1) {
    totalWeight += weights[index];
    weightedLogs += weights[index] * Math.log(values[index]);
  }
  return Math.exp(weightedLogs / totalWeight);
}

function expectedPool(gameData, rules, biome, candidateIndex) {
  const constantUnderground = gameData.constants.underground;
  const guardShare = 1 / (constantUnderground.GUARD_EVERY + 1);
  const seen = new Set();
  const wild = [];
  for (let index = 0; index < gameData.pokemon.length; index += 1) {
    const mon = gameData.pokemon[index];
    if (!mon.underground || seen.has(mon.id)) continue;
    if (!mon.types.some((type) => biome.types.includes(type))) continue;
    seen.add(mon.id);
    wild.push(index);
  }
  const guardIndices = biome.guardIds.map((id) => (
    gameData.pokemon.findIndex((mon) => mon.id === id)
  ));
  const opponents = [
    ...wild.map((index) => ({
      mon: gameData.pokemon[index],
      globalIndex: index,
      isGuard: 0,
      weight: (1 - guardShare) / wild.length,
    })),
    ...guardIndices.map((index) => ({
      mon: scaledMon(gameData.pokemon[index], constantUnderground.GUARD_MULT),
      globalIndex: index,
      isGuard: 1,
      weight: guardShare / guardIndices.length,
    })),
  ];

  const candidate = gameData.pokemon[candidateIndex];
  const rounds = [];
  const incoming = [];
  const entries = [];
  for (const opponent of opponents) {
    const best = rules.bestAttack(candidate, opponent.mon, {
      attackerCandidate: true,
      defenderCandidate: false,
    });
    const rates = rules.statusRates(candidate, opponent.mon, best);
    const hp = rules.battleHp(opponent.mon, { candidate: false });
    const rawRounds = rules.roundsToKo((MEAN_ROLL * best.dealt) / hp, rates);
    const cappedRounds = Math.max(
      1,
      Math.min(Number.isFinite(rawRounds) ? rawRounds : CONSTANTS.maxRounds, CONSTANTS.maxRounds),
    );
    const taken = rules.statusTaken(opponent.mon, candidate);
    const damage = (taken.hit + taken.status) / (1 - taken.lost);
    rounds.push(cappedRounds);
    incoming.push(damage);
    entries.push({
      globalIndex: opponent.globalIndex,
      roundValue: cappedRounds,
      incomingValue: damage,
      isGuard: opponent.isGuard,
    });
  }

  const weights = opponents.map((opponent) => opponent.weight);
  const roundsMean = weightedGeomean(rounds, weights);
  const incomingMean = weightedGeomean(incoming, weights);
  const top3 = (key) => (
    entries
      .map((entry, order) => ({ ...entry, order }))
      .sort((left, right) => right[key] - left[key] || left.order - right.order)
      .slice(0, 3)
      .map((entry) => [entry.globalIndex, entry[key], entry.isGuard])
  );
  return {
    wild,
    guardIndices,
    roundsMean,
    incomingMean,
    slowest: top3('roundValue'),
    hardest: top3('incomingValue'),
    offense: 1 / roundsMean,
    defense: rules.statsOf(candidate, { candidate: true }).hp / incomingMean,
  };
}

const SMALL_TEAM_OPTIONS = {
  searchRuns: 2,
  finalRuns: 2,
  poolTop: 24,
  poolSpecialists: 1,
  poolScoreTop: 12,
  floors: 104,
  seed: 1,
};

test('scores wild and guard pools with 10/11 vs 1/11 weights and doubled guard stats', () => {
  const { gameData, rules } = makeGameData();
  const result = scoreUnderground(gameData, rules, SMALL_TEAM_OPTIONS);
  const volcanic = result.biomes.find((biome) => biome.id === 'volcanic');
  const expected = expectedPool(gameData, rules, BIOMES[0], 0);
  const tuple = volcanic.x[0];

  assert.equal(volcanic.opponents, expected.wild.length);
  assert.equal(volcanic.opponents, 4, 'dual-type wild species counts once and non-underground is excluded');
  assert.deepEqual(volcanic.guards, expected.guardIndices);
  assert.equal(tuple.length, 5);
  assert.equal(tuple[4], 0, 'Underground has no speed component');
  approx(tuple[0], expected.roundsMean, 1e-9, 'weighted geometric mean rounds');
  approx(tuple[1], expected.incomingMean, 1e-9, 'weighted geometric mean incoming');

  for (const [name, group] of [['slowest', tuple[2]], ['hardest', tuple[3]]]) {
    const expectedGroup = name === 'slowest' ? expected.slowest : expected.hardest;
    assert.equal(group.length, 3, `${name} has top three entries`);
    for (let index = 0; index < 3; index += 1) {
      assert.equal(group[index].length, 3);
      assert.equal(group[index][0], expectedGroup[index][0], `${name} index ${index}`);
      approx(group[index][1], expectedGroup[index][1], 1e-9, `${name} value ${index}`);
      assert.equal(group[index][2], expectedGroup[index][2], `${name} guard flag ${index}`);
    }
  }

  const guardEntry = tuple[2].find((entry) => entry[2] === 1);
  assert.ok(guardEntry, 'the doubled guard is among the slowest matchups');
  assert.equal(guardEntry[0], expected.guardIndices[0]);
  const guardMon = gameData.pokemon[expected.guardIndices[0]];
  const guardStats = rules.statsOf(scaledMon(guardMon, 2), { candidate: false });
  assert.deepEqual(guardStats, {
    hp: 620,
    atk: 410,
    def: 450,
    spa: 290,
    spd: 330,
    spe: 250,
  });
  assert.equal(
    rules.battleHp(scaledMon(guardMon, 2), { candidate: false }),
    1705,
    'doubled guard stats produce doubled battle HP',
  );
});

test('uses status-aware rounds and incoming damage for weighted geometric means', () => {
  const { gameData, rules } = makeGameData();
  const result = scoreUnderground(gameData, rules, SMALL_TEAM_OPTIONS);
  const flooded = result.biomes.find((biome) => biome.id === 'flooded');
  const expected = expectedPool(gameData, rules, BIOMES[1], 1);
  const tuple = flooded.x[1];

  approx(tuple[0], expected.roundsMean, 1e-9, 'status-aware rounds');
  approx(tuple[1], expected.incomingMean, 1e-9, 'status-aware incoming');
  assert.ok(tuple[1] > 0);

  const ghost = result.biomes.find((biome) => biome.id === 'ghost');
  const normalIndex = gameData.pokemon.findIndex((mon) => mon.id === 3);
  assert.equal(ghost.x[normalIndex][0], CONSTANTS.maxRounds);
  assert.ok(Number.isFinite(ghost.x[normalIndex][0]));
  assert.ok(Number.isFinite(ghost.x[normalIndex][1]));
  approx(1 / ghost.x[normalIndex][0], 1 / CONSTANTS.maxRounds, 1e-12);
});

test('normalizes each biome over the full roster and aggregates biome grades and medians', () => {
  const { gameData, rules } = makeGameData();
  const result = scoreUnderground(gameData, rules, SMALL_TEAM_OPTIONS);

  assert.deepEqual(Object.keys(result).sort(), ['biomes', 'grades', 'med', 'teams']);
  assert.deepEqual(result.biomes.map((biome) => biome.id), BIOMES.map((biome) => biome.id));
  assert.equal(result.biomes.length, 3);

  for (const biome of result.biomes) {
    assert.equal(biome.x.length, gameData.pokemon.length);
    assert.equal(biome.grades.o.length, gameData.pokemon.length);
    assert.equal(biome.grades.d.length, gameData.pokemon.length);
    assert.ok(biome.grades.o.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
    assert.ok(biome.grades.d.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));

    const raw = biome.x.map((tuple, index) => ({
      offense: tuple[0] > 0 ? 1 / tuple[0] : 0,
      defense: rules.statsOf(gameData.pokemon[index], { candidate: true }).hp / tuple[1],
    }));
    const normalized = normalizeScores(raw);
    assert.deepEqual(biome.grades, { o: normalized.o, d: normalized.d });
    assert.deepEqual(biome.med, normalized.med);
    assert.ok(Number.isFinite(biome.med.o) && Number.isFinite(biome.med.d));

    assert.equal(biome.best.length, 3);
    assert.equal(biome.teams.length, 2);
    for (const team of [biome.best, ...biome.teams]) {
      assert.equal(team.length, 3);
      assert.equal(new Set(team).size, 3);
      assert.ok(team.every((index) => Number.isInteger(index) && index >= 0 && index < gameData.pokemon.length));
    }

    assert.deepEqual(result.teams[biome.id], { best: biome.best, teams: biome.teams });
  }

  assert.deepEqual(result.grades, {
    o: meanGrades(result.biomes.map((biome) => biome.grades.o)),
    d: meanGrades(result.biomes.map((biome) => biome.grades.d)),
  });
  const meanOf = (key) => (
    result.biomes.reduce((sum, biome) => sum + biome.med[key], 0) / result.biomes.length
  );
  assert.deepEqual(result.med, { o: meanOf('o'), d: meanOf('d') });
  assert.ok(result.grades.o.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
  assert.ok(result.grades.d.every((value) => Number.isFinite(value) && value >= 0 && value <= 200));
});

test('fails loudly when the roster cannot supply disjoint A/B teams', () => {
  const pokemon = [
    POKEMON[0],
    POKEMON[6],
    POKEMON[7],
    POKEMON[12],
  ];
  const gameData = {
    constants: CONSTANTS,
    pokemon,
    moves: MOVES,
    biomes: [{
      id: 'volcanic',
      names: { zh: '火山', en: 'Volcanic' },
      types: ['fire', 'rock'],
      guardIds: [301],
    }],
  };
  const rules = createRules(gameData);
  assert.throws(
    () => scoreUnderground(gameData, rules, {
      searchRuns: 2,
      finalRuns: 2,
      poolTop: 4,
      poolSpecialists: 1,
      poolScoreTop: 4,
      floors: 103,
      seed: 1,
    }),
    /Unable to assign disjoint Underground B teams/,
  );
});

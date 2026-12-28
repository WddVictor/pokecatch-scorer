const test = require('node:test');
const assert = require('node:assert/strict');

const { createRules } = require('../lib/rules.cjs');
const {
  bandMidpoint,
  buildUndergroundTeams,
  buildRunPlan,
  floorOpponentMultiplier,
  floorRankInfo,
  isLegalTeam,
  sampleFloorRank,
  simulateDepth,
  statMult,
} = require('../lib/teams.cjs');

const TYPE_CHART = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
  water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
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
  ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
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
  poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
  ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
  flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
  bug: {
    fire: 0.5,
    grass: 2,
    fighting: 0.5,
    poison: 0.5,
    flying: 0.5,
    psychic: 2,
    ghost: 0.5,
    dark: 2,
    steel: 0.5,
    fairy: 0.5,
  },
  rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  dragon: { dragon: 2, steel: 0.5, fairy: 0 },
  dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
  steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
  fairy: { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 },
};

const TYPES = Object.keys(TYPE_CHART);
const MOVES = [
  ...TYPES.map((type) => ({
    id: `move-${type}`,
    names: { zh: type, en: type },
    type,
    category: 'special',
    power: 80,
    accuracy: 1,
    status: null,
    statusChance: 0,
  })),
  {
    id: 'move-tackle',
    names: { zh: '撞击', en: 'Tackle' },
    type: 'normal',
    category: 'physical',
    power: 40,
    accuracy: 1,
    status: null,
    statusChance: 0,
  },
];

const BIOME_DEFS = [
  { id: 'flooded', names: { zh: '水淹', en: 'Flooded' }, types: ['water', 'grass', 'electric'] },
  { id: 'volcanic', names: { zh: '火山', en: 'Volcanic' }, types: ['fire', 'rock', 'ground'] },
  { id: 'crystal', names: { zh: '水晶', en: 'Crystal' }, types: ['ice', 'psychic', 'steel'] },
  { id: 'dark', names: { zh: '幽暗', en: 'Shadowy' }, types: ['ghost', 'dark', 'poison'] },
  { id: 'ancient', names: { zh: '远古', en: 'Ancient' }, types: ['dragon', 'fighting'] },
  { id: 'galleries', names: { zh: '坑道', en: 'Tunnels' }, types: ['normal', 'bug', 'flying'] },
];

const BASE_CONSTANTS = {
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
  singleForms: [],
  teamApart: [],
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
  moves = ['move-tackle'],
  underground = false,
  baseId = id,
  shinyEligible = false,
} = {}) {
  return {
    id,
    dex: id,
    baseId,
    names: { zh: `Mon ${id}`, en: `Mon ${id}` },
    types,
    stats: {
      hp: 90,
      atk: 90,
      def: 90,
      spa: 90,
      spd: 90,
      spe: 90,
      ...stats,
    },
    rarity: underground ? 'rare' : 'common',
    shinyEligible,
    underground,
    moves,
  };
}

function makeGameData({
  pokemon,
  biomes,
  singleForms = [],
  teamApart = [],
  underground = {},
}) {
  const gameData = {
    constants: {
      ...BASE_CONSTANTS,
      singleForms,
      teamApart,
      underground: { ...BASE_CONSTANTS.underground, ...underground },
    },
    pokemon,
    moves: MOVES,
    biomes: biomes.map((biome) => ({
      ...biome,
      guardIds: biome.guardIds || [],
    })),
  };
  return { gameData, rules: createRules(gameData) };
}

function makeLegalGameData() {
  const pokemon = [
    makeMon(386, { baseId: 386 }),
    makeMon(38601, { baseId: 386 }),
    makeMon(479, { baseId: 479 }),
    makeMon(47901, { baseId: 479 }),
    makeMon(643, { baseId: 643 }),
    makeMon(64602, { baseId: 646 }),
    makeMon(644, { baseId: 644 }),
    makeMon(64601, { baseId: 646 }),
    makeMon(351, { baseId: 351 }),
    makeMon(35101, { baseId: 351 }),
    makeMon(25),
    makeMon(26),
  ];
  return makeGameData({
    pokemon,
    biomes: [],
    singleForms: [386, 479],
    teamApart: [[643, [64602]], [644, [64601]]],
  }).gameData;
}

function makePlan(wilds, camps = [], guards = []) {
  const floorCount = wilds.length;
  const pad = (values, fallback) => (
    values.length === floorCount ? values : [...values, ...Array(floorCount - values.length).fill(fallback)]
  );
  return {
    runCount: 1,
    floorCount,
    startFloor: 100,
    wilds: Int32Array.from(wilds),
    camps: Uint8Array.from(pad(camps, 0)),
    guards: Int32Array.from(pad(guards, -1)),
    bandSize: 50,
  };
}

function makeSixBiomeGameData() {
  const pokemon = [];
  const biomes = [];
  let nextId = 1000;

  for (let groupIndex = 0; groupIndex < BIOME_DEFS.length; groupIndex += 1) {
    const biome = BIOME_DEFS[groupIndex];
    const group = [];
    for (let index = 0; index < 8; index += 1) {
      const type = biome.types[index % biome.types.length];
      const id = nextId;
      nextId += 1;
      const mon = makeMon(id, {
        types: [type],
        underground: true,
        moves: [`move-${type}`, 'move-tackle'],
        stats: {
          hp: 72 + ((index * 7) % 28),
          atk: 85 + ((index * 11) % 30),
          def: 75 + ((index * 5) % 30),
          spa: 85 + ((index * 13) % 30),
          spd: 75 + ((index * 9) % 30),
          spe: 60 + ((index * 11) % 45),
        },
      });
      group.push(mon);
      pokemon.push(mon);
    }
    biomes.push({
      ...biome,
      guardIds: [group[0].id, group[1].id],
    });
  }

  const specials = [
    makeMon(386, { baseId: 386, types: ['psychic'], moves: ['move-psychic', 'move-ice'] }),
    makeMon(38601, { baseId: 386, types: ['psychic'], moves: ['move-psychic', 'move-fighting'] }),
    makeMon(643, { baseId: 643, types: ['dragon', 'fire'], moves: ['move-dragon', 'move-fire'] }),
    makeMon(64602, { baseId: 646, types: ['dragon', 'ice'], moves: ['move-dragon', 'move-ice'] }),
  ];
  for (const mon of specials) {
    pokemon.push({
      ...mon,
      stats: { hp: 105, atk: 110, def: 100, spa: 110, spd: 100, spe: 105 },
    });
  }

  for (let index = 0; index < 8; index += 1) {
    const type = TYPES[(index * 5) % TYPES.length];
    pokemon.push(makeMon(2000 + index, {
      types: [type],
      underground: false,
      moves: [`move-${type}`, 'move-water'],
      stats: {
        hp: 100 + (index % 3) * 6,
        atk: 105 + (index % 4) * 5,
        def: 95 + (index % 2) * 10,
        spa: 105 + ((index + 1) % 4) * 5,
        spd: 95 + (index % 3) * 6,
        spe: 90 + (index % 4) * 8,
      },
    }));
  }

  return makeGameData({
    pokemon,
    biomes,
    singleForms: [386],
    teamApart: [[643, [64602]]],
  });
}

function makeDominantTrioGameData() {
  const strong = [
    makeMon(1, {
      types: ['water'],
      moves: ['move-water'],
      stats: { hp: 250, atk: 250, def: 250, spa: 250, spd: 250, spe: 500 },
    }),
    makeMon(2, {
      types: ['water'],
      moves: ['move-water'],
      stats: { hp: 250, atk: 250, def: 250, spa: 250, spd: 250, spe: 500 },
    }),
    makeMon(3, {
      types: ['water'],
      moves: ['move-water'],
      stats: { hp: 250, atk: 250, def: 250, spa: 250, spd: 250, spe: 500 },
    }),
  ];
  const weak = [
    makeMon(10, {
      types: ['fire'],
      underground: true,
      moves: ['move-fire'],
      stats: { hp: 30, atk: 30, def: 30, spa: 30, spd: 30, spe: 20 },
    }),
    makeMon(11, {
      types: ['fire'],
      underground: true,
      moves: ['move-fire'],
      stats: { hp: 30, atk: 30, def: 30, spa: 30, spd: 30, spe: 20 },
    }),
    makeMon(12, {
      types: ['fire'],
      underground: true,
      moves: ['move-fire'],
      stats: { hp: 30, atk: 30, def: 30, spa: 30, spd: 30, spe: 20 },
    }),
  ];
  const opponents = [
    makeMon(20, {
      types: ['fire'],
      underground: true,
      moves: ['move-fire'],
      stats: { hp: 70, atk: 70, def: 70, spa: 70, spd: 70, spe: 40 },
    }),
    makeMon(21, {
      types: ['fire'],
      underground: true,
      moves: ['move-fire'],
      stats: { hp: 70, atk: 70, def: 70, spa: 70, spd: 70, spe: 40 },
    }),
  ];
  return makeGameData({
    pokemon: [...strong, ...weak, ...opponents],
    biomes: [{
      id: 'volcanic',
      names: { zh: '火山', en: 'Volcanic' },
      types: ['fire'],
      guardIds: [20, 21],
    }],
  });
}

function makeSharedDominantGameData() {
  const pokemon = [];
  const biomes = [];
  const allMoves = TYPES.map((type) => `move-${type}`);

  for (let index = 0; index < 3; index += 1) {
    pokemon.push(makeMon(3000 + index, {
      types: ['normal'],
      underground: false,
      moves: allMoves,
      stats: { hp: 250, atk: 250, def: 250, spa: 260, spd: 250, spe: 260 },
    }));
  }

  let nextId = 4000;
  for (const biome of BIOME_DEFS) {
    const group = [];
    for (let index = 0; index < 7; index += 1) {
      const type = biome.types[index % biome.types.length];
      const mon = makeMon(nextId, {
        types: [type],
        underground: true,
        moves: [`move-${type}`, 'move-tackle'],
        stats: {
          hp: 70 + ((index * 5) % 20),
          atk: 80 + ((index * 7) % 20),
          def: 75 + ((index * 3) % 20),
          spa: 80 + ((index * 11) % 20),
          spd: 75 + ((index * 6) % 20),
          spe: 70 + ((index * 9) % 25),
        },
      });
      nextId += 1;
      group.push(mon);
      pokemon.push(mon);
    }
    biomes.push({ ...biome, guardIds: [group[0].id, group[1].id] });
  }

  return makeGameData({ pokemon, biomes });
}

function approx(actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ? `${message}: ` : ''}expected ${expected}, got ${actual}`,
  );
}

test('team legality rejects duplicate members, same singleForms group, and teamApart pairs', () => {
  const gameData = makeLegalGameData();
  const legal = (team, teamSize = 3) => isLegalTeam(team, gameData, { teamSize });

  assert.equal(legal([0, 1, 10]), false, 'two Deoxys forms share singleForms base 386');
  assert.equal(legal([2, 3, 10]), false, 'Rotom and Rotom-Wash share singleForms base 479');
  assert.equal(legal([4, 5, 10]), false, 'Reshiram and Kyurem-White are teamApart');
  assert.equal(legal([6, 7, 10]), false, 'Zekrom and Kyurem-Black are teamApart');
  assert.equal(legal([4, 7, 10]), true, 'Reshiram and Kyurem-Black are allowed together');
  assert.equal(legal([8, 9, 10]), true, 'non-single forms may share a base species');
  assert.equal(legal([0, 0, 10]), false, 'duplicate Pokémon index');
  assert.equal(isLegalTeam([0, 2], gameData), true);
  assert.equal(isLegalTeam([0, 1], gameData), false);
});

test('team legality applies the shared Mega slot alongside singleForms and teamApart', () => {
  const { gameData } = makeGameData({
    pokemon: [
      { ...makeMon(38601, { baseId: 386 }), mega: true },
      { ...makeMon(30201, { baseId: 302 }), mega: true },
      makeMon(386),
      makeMon(643),
      makeMon(25),
    ],
    biomes: [],
    singleForms: [386],
    teamApart: [[386, [643]]],
  });

  assert.equal(isLegalTeam([0, 1], gameData), false, 'Megas of different species conflict');
  assert.equal(isLegalTeam([0, 2], gameData), false, 'the singleForms group still applies');
  assert.equal(isLegalTeam([0, 3], gameData), false, 'teamApart still matches base aliases');
  assert.equal(isLegalTeam([1, 2, 4], gameData), true, 'a single Mega can be used');
});

test('simulateDepth carries HP, auto-switches to the cheapest member, camps heal, and guard floors heal before guards', () => {
  const costs = [[
    [0.5, 2.0],
    [0.5, 2.0],
    [0.5, 0.25],
  ]];
  const team = [0, 1, 2];

  assert.equal(simulateDepth(team, costs, makePlan(Array(20).fill(0))), 6);

  const campFloors = Array.from({ length: 20 }, () => 0);
  campFloors[4] = 1;
  assert.equal(simulateDepth(team, costs, makePlan(Array(20).fill(0), campFloors)), 11);

  assert.equal(simulateDepth(team, costs, makePlan(Array(20).fill(1))), 5);

  const equalCosts = [[
    [0.9, 0.9],
    [0.9, 0.9],
    [0.9, 0.9],
  ]];
  const guardPlan = makePlan([0, 0, 0, 0], [0, 0, 0, 0], [1, -1, -1, -1]);
  assert.equal(simulateDepth(team, equalCosts, guardPlan), 3);

  const campedGuardPlan = makePlan([0, 0, 0, 0], [1, 0, 0, 0], [1, -1, -1, -1]);
  assert.equal(
    simulateDepth(team, equalCosts, campedGuardPlan),
    3,
    'a guard-floor camp heals before the guard and is not applied again after the guard',
  );
});

test('buildRunPlan draws deterministic wild, camp, and guard-floor runs', () => {
  const { rules } = makeGameData({ pokemon: [makeMon(1)], biomes: [] });
  const options = {
    rules,
    runs: 4,
    startFloor: 100,
    endFloor: 110,
    wildCount: 5,
    guardCount: 2,
    camp: 0.17,
    guardEvery: 10,
    seed: 7,
  };
  const plan = buildRunPlan(options);
  const rerun = buildRunPlan(options);

  assert.equal(plan.runCount, 4);
  assert.equal(plan.floorCount, 11);
  assert.deepEqual(rerun, plan);
  for (let run = 0; run < plan.runCount; run += 1) {
    for (let floorOffset = 0; floorOffset < plan.floorCount; floorOffset += 1) {
      const index = run * plan.floorCount + floorOffset;
      const floor = plan.startFloor + floorOffset;
      assert.ok(plan.wilds[index] >= 0 && plan.wilds[index] < 5);
      assert.ok(plan.camps[index] === 0 || plan.camps[index] === 1);
      if (floor % 10 === 0) {
        assert.ok(plan.guards[index] >= 5 && plan.guards[index] < 7);
      } else {
        assert.equal(plan.guards[index], -1);
      }
    }
  }

  const noCamps = buildRunPlan({ ...options, camp: 0 });
  assert.ok(noCamps.camps.every((value) => value === 0));
  const allCamps = buildRunPlan({ ...options, camp: 1 });
  assert.ok(allCamps.camps.every((value) => value === 1));
});

test('buildRunPlan rounds extra wild counts by the fractional chance before drawing camp and guard', () => {
  const cases = [
    { floor: 250, rolls: [], expected: [] },
    { floor: 251, rolls: [0.01, 0.4], expected: [1] },
    { floor: 251, rolls: [0.02], expected: [] },
    { floor: 325, rolls: [0.4], expected: [1] },
    { floor: 375, rolls: [0.66, 0.4, 0.9], expected: [1, 2] },
    { floor: 375, rolls: [0.67, 0.4], expected: [1] },
    { floor: 400, rolls: [0.4, 0.9], expected: [1, 2] },
    { floor: 500, rolls: [0.4, 0.9], expected: [1, 2] },
  ];

  for (const { floor, rolls, expected } of cases) {
    const draws = [0.1, ...rolls, 0.05, 0.8].values();
    const plan = buildRunPlan({
      rules: { rng: () => () => draws.next().value },
      runs: 1,
      startFloor: floor,
      endFloor: floor,
      wildCount: 3,
      guardCount: 2,
      guardEvery: 1,
      extraFights: { FROM: 250, TO: 400, MAX: 2 },
    });

    assert.equal(plan.wilds[0], 0, `first wild fight at floor ${floor}`);
    assert.deepEqual(Array.from(plan.extraWilds ?? []), expected, `extra fights at floor ${floor}`);
    assert.equal(plan.camps[0], 1, `camp at floor ${floor}`);
    assert.equal(plan.guards[0], 4, `guard at floor ${floor}`);
    assert.equal(draws.next().done, true);
  }
});

test('simulateDepth resolves all wild fights before healing and carries guard damage forward', () => {
  const { rules } = makeGameData({ pokemon: [makeMon(1)], biomes: [] });
  const options = {
    rules,
    runs: 2,
    startFloor: 400,
    endFloor: 401,
    wildCount: 1,
    camp: 1,
    seed: 17,
    extraFights: { FROM: 250, TO: 400, MAX: 2 },
  };
  const campPlan = buildRunPlan(options);
  const guardPlan = buildRunPlan({ ...options, guardCount: 1, guardEvery: 400 });

  assert.deepEqual(buildRunPlan({ ...options, guardCount: 1, guardEvery: 400 }), guardPlan);
  assert.equal(simulateDepth([0], [[[0.4]]], campPlan), 0, 'cannot reach a camp after losing a wild fight');
  assert.equal(simulateDepth([0], [[[0.4, 0.7]]], guardPlan), 0, 'cannot reach guard healing after losing a wild fight');
  assert.equal(simulateDepth([0], [[[0.25]]], campPlan), 2, 'camp restores HP after the three wild fights');
  assert.equal(simulateDepth([0], [[[0.25, 0.7]]], guardPlan), 1, 'guard starts at full HP and its damage carries over');
});

test('statMult uses FOE_RANKS precedence and otherwise keeps the legacy tier curve', () => {
  const legacy = { OVER: 0.007, DEEP_FROM: 200, DEEP_OVER: 0.002 };
  approx(statMult(101, legacy), 1);
  approx(statMult(150, legacy), 1 + 49 * 0.007);
  approx(statMult(200, legacy), 1 + 99 * 0.007);
  approx(statMult(250, legacy), 1 + 99 * 0.007 + 50 * 0.002);

  const threeTier = {
    OVER: 0.007,
    DEEP_FROM: 200,
    DEEP_OVER: 0.002,
    DEEP2_FROM: 250,
    DEEP2_OVER: 0.003,
  };
  approx(
    statMult(300, threeTier),
    1 + 99 * 0.007 + 50 * 0.002 + 50 * 0.003,
  );

  const live = {
    FOE_RANKS: { FROM: 100, EVERY: 50, AFTER: 0.01 },
    RANK_MAX: 5,
    RANK_STAT: 1.15,
    ...threeTier,
  };
  approx(statMult(150, live), 1, 1e-12, 'FOE_RANKS overrides legacy scaling below rank cap');
  approx(statMult(350, live), 1, 1e-12);
  approx(statMult(500, live), 2.5, 1e-12);
});

test('floorRankInfo and floorOpponentMultiplier apply interpolated FOE_RANKS stats', () => {
  const live = {
    FOE_RANKS: { FROM: 100, EVERY: 50, AFTER: 0.01 },
    RANK_MAX: 5,
    RANK_STAT: 1.15,
    OVER: 0.007,
    DEEP_FROM: 200,
    DEEP_OVER: 0.002,
  };

  const at150 = floorRankInfo(150, live);
  assert.equal(at150.enabled, true);
  assert.equal(at150.points, 1);
  assert.equal(at150.low, 1);
  assert.equal(at150.high, 2);
  assert.equal(at150.p, 0);
  assert.equal(at150.expectedRank, 1);
  approx(floorOpponentMultiplier(150, live), 1.15, 1e-12);

  const at500 = floorRankInfo(500, live);
  assert.equal(at500.points, 8);
  assert.equal(at500.low, 5);
  assert.equal(at500.high, 5);
  assert.equal(at500.p, 0);
  assert.equal(at500.expectedRank, 5);
  approx(floorOpponentMultiplier(500, live), (1.15 ** 5) * 2.5, 1e-12);
  approx(floorOpponentMultiplier(500, live), 5.02839296875, 1e-12);

  const fractional = floorRankInfo(125, live);
  assert.equal(fractional.low, 0);
  assert.equal(fractional.high, 1);
  assert.equal(fractional.p, 0.5);
  assert.equal(sampleFloorRank(125, live, () => 0.49), 1);
  assert.equal(sampleFloorRank(125, live, () => 0.5), 0);
  assert.equal(floorOpponentMultiplier(125, live, { random: () => 0.49 }), 1.15);
  assert.equal(floorOpponentMultiplier(125, live, { random: () => 0.5 }), 1);
  assert.equal(floorOpponentMultiplier(150, live, { random: () => 0 }), 1.15);

  const legacy = { OVER: 0.007, DEEP_FROM: 200, DEEP_OVER: 0.002 };
  assert.equal(floorRankInfo(150, legacy).enabled, false);
  assert.equal(floorRankInfo(150, legacy).expectedRank, 0);
  approx(floorOpponentMultiplier(150, legacy), 1 + 49 * 0.007);
});

test('bandMidpoint clamps to the configured band and floor range', () => {
  assert.equal(bandMidpoint(0, 100, 500, 50), 125);
  assert.equal(bandMidpoint(7, 100, 500, 50), 475);
  assert.equal(bandMidpoint(8, 100, 500, 50), 500);
  assert.equal(bandMidpoint(0, 100, 106, 50), 106);
});

test('buildUndergroundTeams assigns disjoint legal A/B teams across six biomes deterministically', () => {
  const { gameData, rules } = makeSixBiomeGameData();
  const options = {
    searchRuns: 4,
    finalRuns: 4,
    poolTop: 4,
    poolSpecialists: 2,
    floors: 106,
    startFloor: 100,
    seed: 11,
    finalSeed: 12,
  };
  const result = buildUndergroundTeams(gameData, rules, options);
  const rerun = buildUndergroundTeams(gameData, rules, options);

  assert.deepEqual(Object.keys(result), BIOME_DEFS.map((biome) => biome.id));
  assert.deepEqual(rerun, result, 'fixed seeds produce identical teams');

  const allA = [];
  const allB = [];
  for (const biome of BIOME_DEFS) {
    const entry = result[biome.id];
    assert.ok(entry, `missing result for ${biome.id}`);
    assert.equal(entry.best.length, 3);
    assert.equal(entry.teams.length, 2);
    for (const team of [entry.best, ...entry.teams]) {
      assert.equal(team.length, 3);
      assert.ok(team.every((index) => Number.isInteger(index) && index >= 0 && index < gameData.pokemon.length));
      assert.equal(isLegalTeam(team, gameData, { teamSize: 3 }), true, `${biome.id} team must be legal`);
    }
    allA.push(...entry.teams[0]);
    allB.push(...entry.teams[1]);
  }

  assert.equal(new Set(allA).size, allA.length, 'A teams are disjoint across biomes');
  assert.equal(new Set(allB).size, allB.length, 'B teams are disjoint across biomes');
  const aSet = new Set(allA);
  assert.ok(allB.every((index) => !aSet.has(index)), 'B teams are disjoint from A teams');
});

test('best teams may repeat A members and are never worse than A', () => {
  const { gameData, rules } = makeDominantTrioGameData();
  const options = {
    searchRuns: 8,
    finalRuns: 8,
    poolTop: 6,
    poolSpecialists: 1,
    poolScoreTop: 6,
    floors: 160,
    startFloor: 100,
    seed: 3,
    finalSeed: 4,
  };
  const result = buildUndergroundTeams(gameData, rules, options);
  const entry = result.volcanic;
  const [teamA, teamB] = entry.teams;

  assert.equal(isLegalTeam(teamA, gameData, { teamSize: 3 }), true);
  assert.equal(isLegalTeam(teamB, gameData, { teamSize: 3 }), true);
  assert.equal(isLegalTeam(entry.best, gameData, { teamSize: 3 }), true);
  assert.ok(teamA.every((index) => !teamB.includes(index)));
  assert.ok(
    entry.best.some((index) => teamA.includes(index)),
    'repeat-allowed best may reuse members from A',
  );
});

test('every Underground suggestion respects the shared Mega slot when Megas dominate', () => {
  const { gameData, rules } = makeDominantTrioGameData();
  for (const mon of gameData.pokemon.slice(0, 3)) mon.mega = true;

  const { volcanic } = buildUndergroundTeams(gameData, rules, {
    searchRuns: 4,
    finalRuns: 4,
    poolTop: 8,
    startFloor: 100,
    floors: 106,
  });

  for (const team of [volcanic.best, ...volcanic.teams]) {
    assert.equal(team.length, 3);
    assert.ok(team.filter((index) => gameData.pokemon[index].mega).length <= 1);
  }
  assert.ok(volcanic.best.some((index) => gameData.pokemon[index].mega));
});

test('assigns disjoint A/B teams even when every biome prefers the same dominant trio', () => {
  const { gameData, rules } = makeSharedDominantGameData();
  const options = {
    searchRuns: 4,
    finalRuns: 4,
    poolTop: 10,
    poolSpecialists: 2,
    floors: 106,
    startFloor: 100,
    seed: 31,
    finalSeed: 32,
  };
  const result = buildUndergroundTeams(gameData, rules, options);
  const rerun = buildUndergroundTeams(gameData, rules, options);
  assert.deepEqual(rerun, result, 'fixed seeds produce identical teams');

  const allA = [];
  const allB = [];
  for (const biome of BIOME_DEFS) {
    const entry = result[biome.id];
    assert.ok(entry, `missing result for ${biome.id}`);
    for (const team of [entry.best, ...entry.teams]) {
      assert.equal(team.length, 3);
      assert.equal(new Set(team).size, 3);
      assert.equal(isLegalTeam(team, gameData, { teamSize: 3 }), true);
    }
    allA.push(...entry.teams[0]);
    allB.push(...entry.teams[1]);
  }

  assert.equal(new Set(allA).size, 18, 'A teams are pairwise disjoint');
  assert.equal(new Set(allB).size, 18, 'B teams are pairwise disjoint');
  const aSet = new Set(allA);
  assert.ok(allB.every((member) => !aSet.has(member)), 'B teams are disjoint from all A teams');
});

test('buildUndergroundTeams fails loudly instead of returning an illegal team', () => {
  const pokemon = [386, 38601, 38602, 38603, 38604, 38605].map((id) => makeMon(id, {
    baseId: 386,
    types: ['fire'],
    underground: true,
    moves: ['move-fire'],
  }));
  const { gameData, rules } = makeGameData({
    pokemon,
    biomes: [{
      id: 'volcanic',
      names: { zh: '火山', en: 'Volcanic' },
      types: ['fire'],
      guardIds: [386],
    }],
    singleForms: [386],
  });

  assert.throws(
    () => buildUndergroundTeams(gameData, rules, {
      searchRuns: 1,
      finalRuns: 1,
      poolTop: 6,
      floors: 101,
    }),
    /Unable to assign disjoint Underground A teams/,
  );
});

test('buildUndergroundTeams fails loudly when B cannot be disjoint from A', () => {
  const pokemon = [1, 2, 3, 4, 5].map((id) => makeMon(id, {
    types: ['fire'],
    underground: id === 1 || id === 2 || id === 3,
    moves: ['move-fire'],
  }));
  const { gameData, rules } = makeGameData({
    pokemon,
    biomes: [{
      id: 'volcanic',
      names: { zh: '火山', en: 'Volcanic' },
      types: ['fire'],
      guardIds: [1],
    }],
  });

  assert.throws(
    () => buildUndergroundTeams(gameData, rules, {
      searchRuns: 1,
      finalRuns: 1,
      poolTop: 5,
      floors: 101,
    }),
    /Unable to assign disjoint Underground B teams/,
  );
});

test('disjoint team search resolves contested members across twelve biomes by total depth', () => {
  const { selectDisjointTeams } = require('../lib/teams.cjs');
  const lists = Array.from({ length: 12 }, (_, i) => [
    { team: [0, 1, 2], depth: 100 + i },
    { team: [3 + i * 3, 4 + i * 3, 5 + i * 3], depth: 99 },
  ]);
  const expected = lists.map((list, i) => list[i === 11 ? 0 : 1].team);
  assert.deepEqual(selectDisjointTeams(lists), expected);
  assert.equal(selectDisjointTeams(lists.map((list) => list.slice(0, 1))), null);
});

test('disjoint team search keeps the earliest choice in biome order for a tie', () => {
  const { selectDisjointTeams } = require('../lib/teams.cjs');
  const lists = [
    [{ team: [0, 1, 2], depth: 15 }, { team: [3, 4, 5], depth: 10 }],
    [{ team: [0, 6, 7], depth: 14 }, { team: [8, 9, 10], depth: 9 }],
  ];
  assert.deepEqual(selectDisjointTeams(lists), [[0, 1, 2], [8, 9, 10]]);
});

test('disjoint team search rejects oversubscribed members even with plenty of reserves', () => {
  const { selectDisjointTeams } = require('../lib/teams.cjs');
  // Six teams must all use one of the same five members. Private reserves
  // make the roster large enough but cannot solve the conflict.
  const lists = Array.from({ length: 6 }, (_, i) => Array.from({ length: 5 }, (_, m) => ({
    team: [m, 10 + 2 * i, 11 + 2 * i], depth: 100 - m,
  })));
  assert.equal(selectDisjointTeams(lists), null);
});

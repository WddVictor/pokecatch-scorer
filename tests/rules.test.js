const test = require('node:test');
const assert = require('node:assert/strict');

const { createGameData } = require('../lib/game-data.cjs');
const { createRules } = require('../lib/rules.cjs');
const fixture = require('./fixtures/mini-client.cjs');

const NOW = '2026-12-14T00:00:00.000Z';
const mini = createGameData({ ...fixture, now: NOW });
const STATUS_RESIST = { STEP: 0.6, FLOOR: 0.25, EDGE_LANDS: 6, ON: ['sleep', 'freeze', 'paralysis'] };
const STATUS_FX = { DOT_TURNS: 5, PARA_TURNS: 3 };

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

function makeMon({ id = 1, types = ['normal'], stats = {}, shinyEligible = false, moves = [] } = {}) {
  return {
    id,
    types,
    shinyEligible,
    moves,
    stats: {
      hp: 100,
      atk: 100,
      def: 100,
      spa: 100,
      spd: 100,
      spe: 100,
      ...stats,
    },
  };
}

const extraMoves = [
  makeMove('tackle'),
  makeMove('burn-move', {
    type: 'fire',
    category: 'status',
    power: 0,
    status: 'burn',
    statusChance: 0.75,
  }),
  makeMove('poison-move', {
    type: 'poison',
    category: 'status',
    power: 0,
    status: 'poison',
    statusChance: 0.75,
  }),
  makeMove('para-move', {
    type: 'electric',
    category: 'status',
    power: 0,
    status: 'paralysis',
    statusChance: 0.75,
  }),
  makeMove('sleep-move', {
    category: 'status',
    power: 0,
    status: 'sleep',
    statusChance: 0.6,
  }),
  makeMove('freeze-move', {
    type: 'ice',
    category: 'status',
    power: 0,
    status: 'freeze',
    statusChance: 0.75,
  }),
  makeMove('confuse-move', {
    category: 'status',
    power: 0,
    status: 'confusion',
    statusChance: 0.75,
  }),
  makeMove('tri-attack', {
    category: 'special',
    power: 80,
    status: 'tri',
    statusChance: 0.3,
  }),
];

const rules = createRules({
  ...mini,
  moves: [...mini.moves, ...extraMoves],
  constants: {
    ...mini.constants,
    statusFx: STATUS_FX,
    statusResist: STATUS_RESIST,
  },
});

test('shiny eligibility alone leaves baseline stats ordinary, including at League rank 5', () => {
  const mon = makeMon({ shinyEligible: true });
  const ordinary = {
    hp: 310,
    atk: 205,
    def: 205,
    spa: 205,
    spd: 205,
    spe: 205,
  };
  assert.deepEqual(rules.statsOf(mon), ordinary);
  assert.equal(rules.statsOf(mon, { rank: 5 }).hp, 623);
  const shiny = { ...mon, shiny: true };
  assert.deepEqual(rules.statsOf(shiny, { candidate: false }), ordinary);
  assert.deepEqual(rules.statsOf(shiny), {
    hp: 372,
    atk: 246,
    def: 246,
    spa: 246,
    spd: 246,
    spe: 246,
  });
  assert.deepEqual(rules.statsOf(mon, { candidate: false, rank: 1 }), {
    hp: 356,
    atk: 235,
    def: 235,
    spa: 235,
    spd: 235,
    spe: 235,
  });
  assert.deepEqual(rules.statsOf({ ...shiny, shinyEligible: false }), ordinary);
});

test('a shiny candidate uses the client Shiny Dex cap and falls back only when disabled', () => {
  const mon = { ...makeMon({ shinyEligible: true }), shiny: true };
  const stats = (ON) => createRules({
    constants: { shinyDex: { ON, MAX: 0.25, STEPS: 10 }, shinyStatBonus: 0.1 },
  }).statsOf(mon);
  assert.equal(stats(true).hp, 387);
  assert.equal(stats(false).hp, 341);
});

test('a collection bonus multiplies the Shiny Dex bonus for candidates only', () => {
  const mon = { ...makeMon({ shinyEligible: true }), shiny: true, collectionBonus: 0.2 };
  assert.equal(rules.statsOf(mon).hp, 446);
  assert.equal(rules.statsOf(mon, { candidate: false }).hp, 310);
});

test('statsOf applies the actual shared taste bonuses and one disliked taste', () => {
  const mon = makeMon({
    shinyEligible: false,
    stats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 },
  });
  mon.taste = { boosts: { atk: 0.14, spe: 0.048 }, down: 'spa' };
  assert.deepEqual(rules.statsOf(mon, { candidate: true }), {
    hp: 310,
    atk: 233,
    def: 205,
    spa: 164,
    spd: 205,
    spe: 214,
  });
  assert.deepEqual(rules.statsOf(mon, { candidate: false }), {
    hp: 310,
    atk: 205,
    def: 205,
    spa: 205,
    spd: 205,
    spe: 205,
  });

  const customRules = createRules({
    ...mini,
    constants: {
      ...mini.constants,
      tastes: { ...mini.constants.tastes, CAP: 0.25, DIS0: 0.1 },
    },
  });
  assert.deepEqual(customRules.statsOf(mon, { candidate: true }), {
    hp: 310,
    atk: 233,
    def: 205,
    spa: 184,
    spd: 205,
    spe: 214,
  });
});

test('battleHp applies level scaling and the non-zone boost', () => {
  const mon = { ...makeMon({ shinyEligible: true }), shiny: true };
  assert.equal(rules.battleHp(mon, { candidate: false, zone: false }), 852);
  assert.equal(rules.battleHp(mon, { candidate: false, zone: true }), 775);
  assert.equal(rules.battleHp(mon, { candidate: true, zone: false }), 1023);
  assert.equal(rules.battleHp(mon, { candidate: true, zone: true }), 930);
});

test('typeMultiplier multiplies every defender type through the client chart', () => {
  assert.equal(rules.typeMultiplier('fire', ['grass', 'steel']), 4);
  assert.equal(rules.typeMultiplier('electric', ['ground', 'flying']), 0);
  assert.equal(rules.typeMultiplier('water', ['dragon']), 0.5);
  assert.equal(rules.typeMultiplier('water', ['fire', 'dragon']), 1);
  assert.equal(rules.typeMultiplier('normal', []), 1);
});

test('damage includes STAB, type effectiveness, accuracy, and the +2 term', () => {
  const attacker = makeMon({
    types: ['fire'],
    stats: { atk: 97.5 },
  });
  const defender = makeMon({
    types: ['grass'],
    stats: { def: 47.5 },
  });
  const move = makeMove('flame-test', {
    type: 'fire',
    power: 80,
    accuracy: 1,
  });

  const dealt = rules.damage(attacker, defender, move, {
    attackerCandidate: false,
    defenderCandidate: false,
  });
  assert.ok(Math.abs(dealt - 409.2) < 1e-9, `expected 409.2, got ${dealt}`);

  assert.equal(
    rules.damage(attacker, defender, { ...move, accuracy: 0.5 }, {
      attackerCandidate: false,
      defenderCandidate: false,
    }),
    204.6,
  );
  assert.equal(
    rules.damage(attacker, defender, { ...move, category: 'status', power: 0 }, {
      attackerCandidate: false,
      defenderCandidate: false,
    }),
    0,
  );
});

test('bestAttack picks the highest expected damage and returns {move:null, dealt:0} when immune', () => {
  const attacker = makeMon({ moves: ['tackle', 'tri-attack'] });
  const defender = makeMon({ types: ['water'] });
  const best = rules.bestAttack(attacker, defender, {
    attackerCandidate: false,
    defenderCandidate: false,
  });
  assert.equal(best.move.id, 'tri-attack');
  assert.ok(best.dealt > 0);

  const ghost = makeMon({ types: ['ghost'] });
  const normals = makeMon({ moves: ['tackle'] });
  const immune = rules.bestAttack(normals, ghost, {
    attackerCandidate: false,
    defenderCandidate: false,
  });
  assert.equal(immune.move, null);
  assert.equal(immune.dealt, 0);
  assert.deepEqual(immune, { move: null, dealt: 0 });
});

test('statusChance handles immunity and Tri Attack', () => {
  assert.equal(rules.statusChance('burn-move', makeMon({ types: ['fire'] })), 0);
  assert.equal(rules.statusChance('poison-move', makeMon({ types: ['steel'] })), 0);
  assert.equal(rules.statusChance('freeze-move', makeMon({ types: ['ice'] })), 0);
  assert.equal(rules.statusChance('para-move', makeMon({ types: ['ground'] })), 0);

  const water = makeMon({ types: ['water'] });
  assert.equal(rules.statusChance('burn-move', water), 0.75);
  assert.equal(rules.statusChance('para-move', water), 0.75);
  assert.ok(Math.abs(
    rules.statusChance('tri-attack', water) - 0.3,
  ) < 1e-12);
  assert.ok(Math.abs(
    rules.statusChance('tri-attack', makeMon({ types: ['fire'] })) - 0.2,
  ) < 1e-12);
  assert.ok(Math.abs(
    rules.statusChance('tri-attack', makeMon({ types: ['ice'] })) - 0.2,
  ) < 1e-12);
  assert.equal(rules.statusChance('tri-attack', makeMon({ types: ['ghost'] })), 0);
});

test('statusRates selects the last currently applicable status move', () => {
  const attacker = makeMon({ moves: ['burn-move', 'para-move', 'confuse-move'] });
  const target = makeMon({ types: ['water'] });
  const best = { move: extraMoves.find((move) => move.id === 'tackle'), dealt: 10 };
  const { moves, rates } = rules.statusRates(attacker, target, best);

  assert.deepEqual(moves.map((move) => move.id), ['burn-move', 'para-move', 'confuse-move']);
  assert.deepEqual(rates(false, false), [0.3, 0, 0.225]);
  assert.deepEqual(rates(false, true), [0.3, 0.225, 0]);
  assert.deepEqual(rates(true, false), [0.3, 0, 0.225]);
  assert.deepEqual(rates(true, true), [0, 0, 0]);
});

test('statusRates excludes immune status moves and applies attack status effects', () => {
  const fire = makeMon({ types: ['fire'] });
  const burnOnly = makeMon({ moves: ['burn-move'] });
  assert.deepEqual(rules.statusRates(burnOnly, fire, null).rates(false, false), [0, 0, 0]);

  const para = makeMon({ moves: ['para-move'] });
  const rates = rules.statusRates(para, makeMon({ types: ['water'] }), null).rates;
  assert.ok(Math.abs(rates(false, false)[1] - 0.3 * 0.75) < 1e-12);

  const triUser = makeMon({ moves: ['tri-attack'] });
  const triBest = rules.bestAttack(triUser, makeMon({ types: ['water'] }), {
    attackerCandidate: false,
    defenderCandidate: false,
  });
  const triRates = rules.statusRates(triUser, makeMon({ types: ['water'] }), triBest).rates;
  assert.ok(Math.abs(
    triRates(false, false)[1] - 0.3,
  ) < 1e-12);
  assert.deepEqual(triRates(true, false), [0, 0, 0]);
});

test('statusRates applies only the scalar resist argument and ignores statusResist constants', () => {
  const altered = createRules({
    ...mini,
    moves: [...mini.moves, ...extraMoves],
    constants: {
      ...mini.constants,
      statusFx: STATUS_FX,
      statusResist: {
        STEP: 0.1,
        FLOOR: 0.05,
        EDGE_LANDS: 2,
        ON: ['sleep', 'freeze', 'paralysis'],
      },
    },
  });
  const target = makeMon({ types: ['water'] });
  const best = { move: extraMoves.find((move) => move.id === 'tackle'), dealt: 10 };
  const cases = [
    ['para-move', 0.3 * 0.75],
    ['sleep-move', 0.3 * 0.6],
    ['freeze-move', 0.3 * 0.75],
  ];

  for (const [moveId, expected] of cases) {
    const attacker = makeMon({ moves: [moveId] });
    const full = rules.statusRates(attacker, target, best, 1).rates(false, false)[1];
    const alteredFull = altered.statusRates(attacker, target, best, 1).rates(false, false)[1];
    const scaled = rules.statusRates(attacker, target, best, 0.6).rates(false, false)[1];
    const alteredScaled = altered.statusRates(attacker, target, best, 0.6).rates(false, false)[1];

    assert.ok(Math.abs(full - expected) < 1e-12, `${moveId} scalar resist 1`);
    assert.ok(Math.abs(alteredFull - expected) < 1e-12, `${moveId} ignores statusResist`);
    assert.ok(Math.abs(scaled - expected * 0.6) < 1e-12, `${moveId} scalar resist 0.6`);
    assert.ok(
      Math.abs(alteredScaled - expected * 0.6) < 1e-12,
      `${moveId} resist 0.6 ignores statusResist`,
    );
  }

  const triAttacker = makeMon({ moves: ['tri-attack'] });
  const triBest = rules.bestAttack(triAttacker, target, {
    attackerCandidate: false,
    defenderCandidate: false,
  });
  const triFull = rules.statusRates(triAttacker, target, triBest, 1).rates(false, false)[1];
  const triAltered = altered.statusRates(triAttacker, target, triBest, 1).rates(false, false)[1];
  const triScaled = rules.statusRates(triAttacker, target, triBest, 0.6).rates(false, false)[1];
  assert.ok(Math.abs(triFull - 0.3) < 1e-12);
  assert.ok(Math.abs(triAltered - 0.3) < 1e-12);
  assert.ok(Math.abs(triScaled - 0.18) < 1e-12);
});

test('roundsToKo applies the round cap, status DOT, status-move turns, and confusion', () => {
  assert.equal(rules.roundsToKo(0.25), 4);
  assert.equal(rules.roundsToKo(0), Infinity);
  assert.equal(rules.roundsToKo(undefined), Infinity);
  assert.equal(rules.roundsToKo(0.000001), 200);
  assert.equal(rules.roundsToKo(0.25, () => [0.5, 0, 0]), 8);
  assert.equal(rules.roundsToKo(0.2, () => [0, 1, 0]), 4);
  assert.equal(rules.roundsToKo(0, () => [1, 1, 0]), 10);
  assert.equal(rules.roundsToKo(0, () => [1, 0, 1]), Infinity);

  const partialConfusionRates = (held, confused) => (confused ? [0.5, 0, 0] : [0, 0, 1]);
  assert.equal(rules.roundsToKo(0.25, partialConfusionRates), 7);
  const confusionRates = (held, confused) => (confused ? [1, 0, 0] : [0, 0, 1]);
  assert.equal(rules.roundsToKo(0.25, confusionRates), 17);
});

test('statusTaken reports HP damage, damage status, and lost turns for each status', () => {
  const target = makeMon({ types: ['water'] });

  const immuneFoe = makeMon({ types: ['normal'], moves: ['tackle'] });
  assert.deepEqual(rules.statusTaken(immuneFoe, makeMon({ types: ['ghost'] })), {
    hit: 1,
    status: 0,
    lost: 0,
  });

  const burn = rules.statusTaken(makeMon({ moves: ['burn-move'] }), target);
  assert.equal(burn.hit, 1);
  assert.ok(Math.abs(burn.status - 56.38235294117647) < 1e-9);
  assert.equal(burn.lost, 0);

  const para = rules.statusTaken(makeMon({ moves: ['para-move'] }), target);
  assert.equal(para.hit, 1);
  assert.equal(para.status, 0);
  assert.ok(Math.abs(para.lost - 0.10074626865671642) < 1e-12);

  const sleep = rules.statusTaken(makeMon({ moves: ['sleep-move'] }), target);
  assert.equal(sleep.hit, 1);
  assert.equal(sleep.status, 0);
  assert.ok(Math.abs(sleep.lost - 0.23376623376623376) < 1e-12);

  const freeze = rules.statusTaken(makeMon({ moves: ['freeze-move'] }), target);
  assert.equal(freeze.hit, 1);
  assert.equal(freeze.status, 0);
  assert.ok(Math.abs(freeze.lost - 0.42352941176470593) < 1e-12);

  const confused = rules.statusTaken(makeMon({ moves: ['confuse-move'] }), target);
  assert.equal(confused.hit, 1);
  assert.ok(Math.abs(confused.status - 5.088461538461539) < 1e-12);
  assert.ok(Math.abs(confused.lost - 0.1453846153846154) < 1e-12);

  const combined = rules.statusTaken(
    makeMon({ types: ['fire'], moves: ['tackle', 'burn-move'] }),
    target,
  );
  assert.ok(Math.abs(combined.hit - 30.574117647058823) < 1e-9);
  assert.ok(Math.abs(combined.status - 56.38235294117647) < 1e-9);
});

test('hitsToKo preserves short estimates and samples weak attacks up to the round cap', () => {
  const first = rules.hitsToKo(0.5);
  assert.equal(rules.hitsToKo(0.5), first);
  assert.equal(createRules(mini).hitsToKo(0.5), first);
  assert.equal(first, 2.919);
  assert.ok(rules.hitsToKo(0.02) > 40 && rules.hitsToKo(0.02) < 60);
  assert.equal(rules.hitsToKo(0.0014), 200);
  const shortRules = createRules({ ...mini, constants: { ...mini.constants, maxRounds: 5 } });
  assert.equal(shortRules.hitsToKo(0.02), 5);
  assert.ok(rules.hitsToKo(0.6) <= first);
  assert.equal(rules.hitsToKo(2), 1);
  assert.equal(rules.hitsToKo(0), Infinity);
  assert.equal(rules.hitsToKo(-1), Infinity);
});

test('chapterTime computes per-opponent actions and HP cost with speed ordering', () => {
  const carry = makeMon({
    types: ['fire'],
    moves: ['tackle'],
  });
  const weak = makeMon({
    types: ['normal'],
    stats: { hp: 10, atk: 10, def: 10, spa: 10, spd: 10, spe: 10 },
    moves: ['tackle'],
  });
  assert.deepEqual(rules.chapterTime(carry, [weak], { foeDamage: 1, resist: 1 }), [[1, 0]]);

  const fastWeak = makeMon({
    types: ['normal'],
    stats: { hp: 10, atk: 100, def: 10, spa: 10, spd: 10, spe: 300 },
    moves: ['tackle'],
  });
  const slowResult = rules.chapterTime(carry, [fastWeak], { foeDamage: 1, resist: 1 });
  assert.equal(slowResult.length, 1);
  assert.equal(slowResult[0][0], 2);
  assert.ok(slowResult[0][1] > 0 && slowResult[0][1] < 0.1);

  const doubled = rules.chapterTime(carry, [fastWeak], { foeDamage: 2, resist: 1 });
  assert.ok(doubled[0][1] > slowResult[0][1] * 1.8);
});

test('chapterTime reports over-100% HP cost when the carry cannot win', () => {
  const fragile = makeMon({
    types: ['fire'],
    stats: { hp: 10, atk: 10, def: 10, spa: 10, spd: 10, spe: 10 },
    moves: ['tackle'],
  });
  const brute = makeMon({
    types: ['normal'],
    stats: { hp: 500, atk: 500, def: 500, spa: 500, spd: 500, spe: 500 },
    moves: ['tackle'],
  });
  const result = rules.chapterTime(fragile, [brute], { foeDamage: 1, resist: 1 });
  assert.ok(result[0][0] > 80);
  assert.ok(result[0][1] > 1);
});

test('chapterTime caps a mutually unbreakable matchup at 200 rounds', () => {
  const carry = makeMon({ types: ['ghost'], moves: ['tackle'] });
  const foe = makeMon({ types: ['ghost'], moves: ['tackle'] });
  const [actions, hpShare] = rules.chapterTime(carry, [foe], {
    foeDamage: 1,
    resist: 1,
  })[0];

  assert.equal(actions, 399);
  assert.ok(Math.abs(hpShare - 199 / 1713) < 1e-12);
});

test('chapterTime applies elite status resistance to the opponent only', () => {
  const carry = makeMon({ types: ['fire'], moves: ['tackle'] });
  const foe = makeMon({ types: ['water'], moves: ['tackle', 'para-move'] });
  const neutral = rules.chapterTime(carry, [foe], { resist: 1 });
  assert.ok(neutral[0][1] > 0);
  assert.deepEqual(rules.chapterTime(carry, [foe], { resist: 0.6 }), neutral);
});

test('chapterTime follows the ruled turns and HP-cost formula without opponent lost scaling', () => {
  const carry = makeMon({
    types: ['fire'],
    moves: ['tackle', 'para-move'],
  });
  const foe = makeMon({
    types: ['water'],
    stats: { hp: 200, atk: 100, def: 500, spa: 100, spd: 100, spe: 300 },
    moves: ['tackle'],
  });
  const [actions, hpShare] = rules.chapterTime(carry, [foe], {
    foeDamage: 1,
    resist: 1,
  })[0];

  const dealt = rules.damage(carry, foe, 'tackle', { attackerRank: 5, defenderCandidate: false });
  const foeHp = rules.battleHp(foe, { candidate: false });
  const turns = rules.hitsToKo(dealt / foeHp) / 0.7;
  assert.ok(turns > 1 && turns < 200);
  assert.ok(Math.abs(actions - 2 * turns) < 1e-9);
  const incoming = rules.statusTaken(foe, carry, { defenderRank: 5 });
  assert.ok(Math.abs(hpShare - turns * incoming.hit / rules.battleHp(carry, { rank: 5 })) < 1e-9);
});

test('rules do not expose the removed Chasm death simulator', () => {
  assert.equal(Object.hasOwn(rules, 'chapterDeaths'), false);
});

test('rng produces repeatable values in [0, 1)', () => {
  const first = rules.rng(12345);
  const second = rules.rng(12345);
  const other = rules.rng(12346);
  const values = Array.from({ length: 6 }, () => first());
  const repeat = Array.from({ length: 6 }, () => second());
  const different = Array.from({ length: 6 }, () => other());
  assert.deepEqual(values, repeat);
  assert.notDeepEqual(values, different);
  assert.ok(values.every((value) => value >= 0 && value < 1));
});

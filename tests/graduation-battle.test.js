const test = require('node:test');
const assert = require('node:assert/strict');
const { createRules } = require('../lib/rules.cjs');
const { prepareBattle } = require('../lib/graduation/battle.cjs');

const team = [0, 1, 2, 3, 4, 5];
function fixture({
  rounds = 2,
  rage = 8,
  move = {},
  enemy = {},
  types = ['rock'],
  supportMoves = [],
  entry = {},
  constants = {},
} = {}) {
  const hitter = { category: 'physical', type: 'normal', accuracy: 1, power: 20 };
  const stats = { hp: 100, atk: 50, def: 50, spa: 50, spd: 50, spe: 20 };
  const allies = team.map((i) => ({
    id: i + 1,
    types: ['water'],
    moves: ['ally'],
    stats: { ...stats, spe: 70 - i },
  }));
  allies[0].moves.push(...supportMoves.map((m) => m.id));
  const boss = { id: 99, types, stats, moves: ['enemy'] };
  const data = {
    constants: {
      maxLevel: 100,
      maxRounds: rounds,
      stallRounds: 8,
      enemyHpPerAlly: 0.7,
      multiHit: {},
      statusMoveChance: 1,
      critChance: 0,
      critMult: 1.5,
      elite: { RESIST: { 5: 1 }, HURT: { 5: 60 } },
      statusFx: { STAT: {}, PARA_TURNS: 3, DOT_TURNS: 5 },
      statusResist: { ON: ['sleep', 'freeze', 'paralysis'], FLOOR: 0.25, STEP: 0.6 },
      legendZone: { RAGE: rage, BURST: 1, COUNTER: 0.3 },
      bossStatus: {
        PARA_BLOCK: 0.2,
        LOCK_CD: 2,
        LOCK_MAX: 2,
        DOT_TURNS: 4,
        FADE: { paralysis: [3, 2, 1], sleep: [2, 1], freeze: [2, 1] },
      },
      typeChart: { ghost: { water: 0 } },
      ...constants,
    },
    pokemon: [...allies, boss],
    moves: [
      ...supportMoves,
      { ...hitter, id: 'ally', ...move },
      { ...hitter, id: 'enemy', ...enemy },
      { ...hitter, id: 'immune', type: 'ghost' },
      { ...hitter, id: 'struggle' },
    ],
  };
  return prepareBattle(data, createRules(data), allies, {
    pokemonId: 99,
    rank: 0,
    hpMult: 1,
    powerMult: 1,
    ...entry,
  });
}

function play(options) {
  const events = [];
  const result = fixture(options)(team, () => 0.5, events);
  const count = (type) => events.filter((event) => event.type === type).length;
  return { result, events, count };
}

test('twelve hits trigger eleven counters and one burst that switches moves on immunity', () => {
  const { result, events, count } = play({ entry: { burstMoveId: 'immune' } });
  assert.equal(count('counter'), 11);
  assert.equal(count('burst'), 6);
  assert.equal(count('normal'), 2);
  assert.equal(result.outcome, 'timeout');
  assert.equal(result.rounds, 2);
  assert.equal(result.bossHp, 3487);
  assert.ok(events.filter((e) => e.type === 'burst').every((e) => e.move === 'enemy' && e.damage === 17));
  assert.equal(result.rows[0].physical, 34);
  assert.equal(result.rows[0].taken, 17);
  assert.equal(result.rows[3].taken, 106);
});

test('six misses give no rage, followed by six guaranteed special hits', () => {
  const { count, result } = play({ move: { accuracy: 0.1, category: 'special' } });
  assert.equal(count('counter'), 6);
  assert.equal(count('burst'), 0);
  assert.equal(result.rows[0].special, 17);
});

test('only the member applying poison gets credit for the shared four ticks', () => {
  const { result } = play({ rounds: 4, move: { status: 'poison', statusChance: 1 } });
  assert.deepEqual(
    result.rows.map((r) => r.dot),
    [232, 0, 0, 0, 0, 0],
  );
  assert.equal(result.rows[0].dealt, 300);
});

test('sleep stops incoming hits and rage, then expires with a control cooldown', () => {
  const { count, events } = play({ rounds: 4, move: { status: 'sleep', statusChance: 1 } });
  assert.equal(count('counter'), 6);
  assert.equal(count('normal'), 2);
  assert.equal(events.find((e) => e.type === 'counter').round, 4);
});

test('a waking Boss can be poisoned during the sleep cooldown, unless immune', () => {
  const supportMoves = ['poison', 'sleep'].map((status) => ({
    id: status,
    type: 'grass',
    category: 'status',
    power: 0,
    status,
    statusChance: 1,
  }));
  const moves = (types) =>
    play({ rounds: 4, supportMoves, types })
      .events.filter((e) => e.source === 1 && e.type === 'attack')
      .map((e) => e.move);
  assert.deepEqual(moves(['rock']), ['sleep', 'ally', 'ally', 'poison']);
  assert.deepEqual(moves(['steel']), ['sleep', 'ally', 'ally', 'ally']);
});

test('sleep lowers physical defense only, including hits later in the same round', () => {
  const constants = { statusFx: { STAT: { sleep: ['def', 0.75] } } };
  const damage = (category) =>
    play({ rounds: 1, constants, move: { category, status: 'sleep', statusChance: 1 } }).result.rows.map(
      (r) => r.dealt,
    );
  assert.deepEqual(damage('physical'), [17, 22, 22, 22, 22, 22]);
  assert.deepEqual(damage('special'), [17, 17, 17, 17, 17, 17]);
});

test('electric immunity and elite resistance both prevent paralysis', () => {
  const move = { status: 'paralysis', statusChance: 1 };
  assert.ok(play({ move }).events.some((e) => e.inflict === 'paralysis'));
  for (const options of [{ types: ['electric'] }, { constants: { elite: { RESIST: { 5: 0.4 } } } }]) {
    assert.ok(!play({ ...options, move }).events.some((e) => e.inflict));
  }
});

test('a lethal burst interrupts the queue but slower allies still have exposure', () => {
  const { result, count } = play({ rage: 1, enemy: { power: 2000 } });
  assert.equal(result.outcome, 'loss');
  assert.equal(result.rounds, 1);
  assert.equal(count('attack'), 1);
  assert.ok(result.rows.every((r) => r.ko && r.rounds === 1));
  assert.equal(result.rows[1].dealt, 0);
  assert.ok(result.rows.every((r) => r.hpLost === 775 && r.taken > r.hpLost));
});

test('KO ends combat before counter, trace does not affect outcome, roster is checked', () => {
  const battle = fixture({ move: { power: 10000 } });
  const events = [];
  const result = battle(team, () => 0.5, events);
  assert.equal(result.outcome, 'win');
  assert.equal(result.bossLeft, 0);
  assert.equal(result.rows[0].hpRemoved, 3487);
  assert.ok(result.rows[0].dealt > result.rows[0].hpRemoved);
  assert.equal(events[0].hpLost, 3487);
  assert.equal(events.length, 1);
  assert.deepEqual(
    result,
    battle(team, () => 0.5),
  );
  assert.throws(() => battle([0, 1], Math.random), /six/i);
  assert.throws(() => battle([0, 1, 2, 3, 4, 4], Math.random), /six/i);
});

test('a midround KO changes the rage pace in RAGE_TEAM battles', () => {
  const { events } = play({
    rounds: 1,
    enemy: { power: 10000 },
    constants: { legendZone: { RAGE_TEAM: true, RAGE: 8, COUNTER: 0.3, BURST: 1 } },
  });
  const counters = events.filter((e) => e.type === 'counter');
  assert.equal(counters[1].rage, 2.2);
});
test('current HP affects damage, including moves the attacker uses after losing HP', () => {
  const opts = { rounds: 2, constants: { powerHP: { ally: { user: true } } }, enemy: { power: 45 } };
  const { events } = play(opts);
  const hits = events.filter((e) => e.type === 'attack' && e.source === 4);
  assert.ok(hits[1].damage < hits[0].damage);
});

test('an unscripted boss counter breaks ties by learn order, irrespective of matchup damage', () => {
  const { attacks } = require('../lib/graduation/battle.cjs');
  const target = { mon: { types: ['fire'] }, stats: { def: 100, spd: 100 } };
  const source = {
    mon: { types: ['electric', 'flying'], moves: ['pluck', 'shock-wave'] },
    stats: { atk: 90, spa: 125 },
  };
  const catalog = new Map([
    ['pluck', { id: 'pluck', type: 'flying', category: 'physical', power: 60, accuracy: 1 }],
    ['shock-wave', { id: 'shock-wave', type: 'electric', category: 'special', power: 60, accuracy: 1 }],
  ]);
  const choices = attacks(
    source,
    target,
    catalog,
    { typeMultiplier: () => 1 },
    { maxLevel: 100, multiHit: {}, statusFx: { STAT: {} } },
    1,
    {},
  )('', '');
  assert.equal(choices.best.move.id, 'shock-wave');
  assert.equal(choices.counter.move.id, 'pluck');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRules } = require('../../lib/rules.cjs');
const { prepareDuel, summarize, sample, spearman } = require('./duel.cjs');

test('rank correlation averages tied positions instead of imposing a dex tie break', () => {
  assert.equal(spearman([3, 1, 2], [0.3, 0.7, 0.5]), -1);
  // ranks [1.5, 1.5, 3] and [1, 2.5, 2.5]
  assert.equal(spearman([0, 0, 1], [2, 6, 6]), 0.5);
  assert.equal(spearman([1, 1], [3, 4]), null);
});

const hit = { id: 'hit', type: 'normal', category: 'physical', power: 1000, accuracy: 1 };
const tap = { ...hit, id: 'tap', power: 1 };
const status = { id: 'effect', type: 'normal', category: 'status', power: 0, statusChance: 1, status: 'sleep' };
const mon = (move, spe = 60) => ({
  types: ['normal'], moves: [move.id],
  stats: { hp: 50, atk: 50, def: 50, spa: 50, spd: 50, spe },
});

function trial(a, b, moves, overrides = {}, random = () => 0.5) {
  const constants = {
    maxRounds: 200, stallRounds: 8, statusMoveChance: 1, critChance: 0, critMult: 1.5,
    statusFx: { STAT: {}, DOT_TURNS: 5, PARA_TURNS: 3 }, confusionSelfHit: 0.33,
    fullParaChance: 0.25, thawChance: 0.2, statusResist: { ON: [], STEP: 0.6, FLOOR: 0.25 },
    ...overrides,
  };
  const data = { constants, moves };
  return prepareDuel(data, createRules(data), a, b, 1)(random);
}

test('a faster KO preempts retaliation and a tie is rolled, including on the last round', () => {
  assert.deepEqual(trial(mon(hit), mon(hit, 59), [hit], { maxRounds: 1 }), { outcome: 'win', round: 1 });
  assert.equal(trial(mon(hit, 59), mon(hit), [hit]).outcome, 'loss');
  assert.equal(trial(mon(hit), mon(hit), [hit], {}, () => 0.2).outcome, 'win');
  assert.equal(trial(mon(hit), mon(hit), [hit], {}, () => 0.8).outcome, 'loss');
});

test('prioritize a guaranteed KO over an available status move', () => {
  assert.equal(trial({ ...mon(hit), moves: ['hit', 'effect'] }, mon(hit, 59),
    [hit, status], { maxRounds: 1 }).outcome, 'win');
});

test('sleep can stop a lethal response immediately, then wear off', () => {
  assert.deepEqual(trial(mon(status), mon(hit, 59), [hit, status]), { outcome: 'loss', round: 3 });
});

test('paralysis reverses initiative next round even without a skipped attack', () => {
  const heavy = { ...hit, power: 400 };
  const shock = { ...heavy, id: 'shock', status: 'paralysis', statusChance: 1 };
  assert.deepEqual(trial(mon(heavy), mon(heavy, 61), [heavy]), { outcome: 'loss', round: 2 });
  assert.deepEqual(trial(mon(shock), mon(heavy, 61), [heavy, shock]), { outcome: 'win', round: 2 });
});

test('an immediately applied freeze can prevent a response while thawing releases it', () => {
  const ice = { ...tap, status: 'freeze', statusChance: 1 };
  const fight = thawChance => trial(mon(ice), mon(hit, 59), [ice, hit], { maxRounds: 2, thawChance });
  assert.equal(fight(0).outcome, 'timeout');
  assert.deepEqual(fight(1), { outcome: 'loss', round: 1 });
});

test('each strike rolls its own damage and KO checks use the hit total', () => {
  const attack = { ...hit, id: 'pair', power: 400 };
  const rolls = [0.5, 0.5, 0.5, 0.1, 0.5];
  const result = (critChance, rng) => trial(mon(attack), mon(hit, 59), [attack, hit],
    { multiHit: { pair: 2 }, critChance }, rng);
  assert.equal(result(0).outcome, 'loss');
  assert.deepEqual(result(0.25, () => rolls.shift() ?? 0.5), { outcome: 'win', round: 1 });
});

test('poison ticks after the afflicted action, including the turn when applied, until expiry', () => {
  const poison = { ...status, status: 'poison' };
  // With 577 HP, 8 ticks leave one HP. The ninth tick finishes the opponent.
  assert.deepEqual(trial(mon(poison), mon(tap, 59), [poison, tap]), { outcome: 'win', round: 9 });
  const steel = { ...mon(tap, 59), types: ['steel'] };
  assert.equal(trial(mon(poison), steel, [poison, tap], { maxRounds: 10 }).outcome, 'timeout');
});

test('an attack miss is followed by a guaranteed hit even with an unlucky second roll', () => {
  const inaccurate = { ...hit, accuracy: 0.2 };
  assert.deepEqual(trial(mon(inaccurate), mon(tap, 59), [inaccurate, tap]), { outcome: 'win', round: 2 });
});

test('distinguish eight inactive rounds from reaching the combat limit with damage', () => {
  const idle = { ...mon(hit), moves: [] };
  assert.deepEqual(trial(idle, idle, []), { outcome: 'stall', round: 8 });
  assert.deepEqual(trial(mon(tap), mon(tap, 59), [tap], { maxRounds: 2 }), { outcome: 'timeout', round: 2 });
});

test('pool by opponent weight and condition winning duration on wins only', () => {
  const a = { win: 0.25, timeout: 0.25, stall: 0, winRounds: 2.5 };
  const b = { win: 0.75, timeout: 0, stall: 0, winRounds: 1.5 };
  assert.deepEqual(summarize([a, b]), { win: 0.5, timeout: 0.125, stall: 0, winningTurns: 4 });
  assert.equal(summarize([{ win: 0, timeout: 1, stall: 0, winRounds: 0 }]).winningTurns, null);
});

test('a common fast opponent outweighs a rare slow opponent even with equal trial counts', () => {
  const data = { moves: [hit], constants: { maxRounds: 5, stallRounds: 8, statusFx: { STAT: {} },
    statusResist: { ON: [] }, critChance: 0 } };
  const opponents = [{ mon: mon(hit, 59), weight: 0.25 }, { mon: mon(hit, 61), weight: 0.75 }];
  const results = sample(data, createRules(data), mon(hit), opponents, 1, [17, 29], 8);
  assert.deepEqual(results.map(r => r.win), [0.25, 0.25]);
  assert.equal(summarize(results).winningTurns, 1);
});

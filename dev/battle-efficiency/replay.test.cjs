const test = require('node:test');
const assert = require('node:assert/strict');
const { createRules } = require('../../lib/rules.cjs');
const {
  roster, studyFloors, summarizePool, combinePools, towerPool, evaluatePool, compare, pickTrio, substitutions, towerDuration,
} = require('./replay.cjs');

test('studies use only the published max build and its scoring floor', () => {
  const data = { pokemon: [{ shinyEligible: true }, { shinyEligible: false }] };
  const taste = { up: 'spe', down: 'atk' };
  const current = { tower: { floor: 200 }, pokemon: [{ taste }, { taste }] };
  assert.deepEqual(roster(data, current), [
    { shinyEligible: true, shiny: true, rank: 5, taste },
    { shinyEligible: false, shiny: false, rank: 5, taste },
  ]);
  assert.deepEqual(studyFloors(current), [200, 220]);
  assert.deepEqual(studyFloors({ tower: { floor: 180 } }), [180, 200]);
  assert.throws(() => studyFloors({ tower: {}, full: { tower: {} } }), /snapshot/i);
});

test('substitutions keep shared members and change one compatible teammate at a time', () => {
  const data = { pokemon: [{}, { mega: true }, {}, { mega: true }, {}] };
  const swaps = substitutions(data, [0, 1, 2], [0, 3, 4]);
  assert.deepEqual(swaps, [[0, 3, 2], [0, 4, 2], [0, 1, 4]]);
});

test('hitting the round limit exactly differs from never being able to damage the foe', () => {
  const stats = { hp: 50, atk: 50, def: 50, spa: 50, spd: 50, spe: 50 };
  const foe = { id: 1, types: ['normal'], stats, tower: true, moves: ['hit'] };
  const data = {
    pokemon: [foe], constants: { typeChart: { normal: {}, fire: {} }, maxRounds: 1 },
    moves: [{ id: 'hit', type: 'normal', power: 1000, category: 'physical', accuracy: 1 }],
  };
  const time = towerDuration(data, [foe, { ...foe, moves: [] }], 140);
  assert.deepEqual(time, { turns: 1, timeout: 0.5 });
});

test('a quick trio follows the biome ranking and skips hidden and incompatible forms', () => {
  const data = {
    pokemon: [{ id: 1, mega: true }, { id: 2, mega: true }, { id: 3 }, { id: 4 },
      { id: 5, ranked: false }, { id: 6 }],
    constants: { teamApart: [[2, 4]] },
  };
  assert.deepEqual(pickTrio(data, { o: [130, 160, 125, 150, 200, 90] }), [1, 2, 5]);
});

test('stress results measure the original selections without re-ranking at the harder floor', () => {
  const pokemon = [{ id: 1 }, { id: 2 }, { id: 3, ranked: false }];
  const tower = { o: [100, 130, 200], d: [100, 130, 200], s: [100, 20, 200] };
  const base = { mean: [110, 90, 200], smooth: [110, 90, 200], cost: [2, 3, 1], coverage: [0.4, 0.3, 1] };
  const stress = { cost: [9, 5, 3], coverage: [0.1, 0.2, 0.3] };
  const { summary, rows } = compare(pokemon, 'tower', tower, base, stress, 1);
  assert.equal(rows.length, 2);
  assert.equal(summary.current.stressCost, 9);
  assert.equal(summary.weighted.stressCost, 5);
  assert.equal(summary.weighted.common, 0);
  assert.equal(summary.mean.stressCoverage, 0.1);
  assert.equal(summary.smooth.common, 1);
});

test('a free fight does not erase a costly one, and a full HP bar is not a surviving finish', () => {
  const pool = summarizePool([[0, 1], [0, 0], [2, 2], [1, 1]], [0.75, 0.25]);
  assert.deepEqual(pool.cost, [0.25, 0, 2, 1]);
  assert.deepEqual(pool.coverage, [0.75, 1, 0, 0]);
  assert.deepEqual(pool.mean, [180, 200, 50, 100]);
  assert.equal(pool.smooth[1], 200);
});

test('shifted geometric cost reduces the effect of rare, very expensive matchups', () => {
  const pool = summarizePool([[0, 8], [2, 2], [3, 3]], [0.5, 0.5]);
  // sqrt((1 + 0) * (1 + 8)) - 1 = 2
  assert.deepEqual(pool.smooth, [100, 100, 68.9]);
  assert.ok(pool.mean[0] < pool.mean[2]);
});

test('biomes carry equal weight after each has normalized its own costs', () => {
  const a = summarizePool([[1], [2], [4]], [1]);
  const b = summarizePool([[40, 40], [20, 20], [10, 10]], [0.5, 0.5]);
  assert.deepEqual(combinePools([a, b]).mean, [100, 100, 100]);
});

test('a first-turn KO avoids one direct hit, a tie avoids half', () => {
  const stats = { hp: 50, atk: 50, def: 50, spa: 50, spd: 50, spe: 50 };
  const foe = { id: 1, types: ['normal'], stats, tower: true, moves: ['hit'] };
  const data = {
    pokemon: [foe], constants: { typeChart: { normal: {}, fire: {} }, maxRounds: 200 },
    moves: [{ id: 'hit', type: 'normal', power: 1000, category: 'physical', accuracy: 1 }],
  };
  const rules = createRules(data);
  const candidates = [51, 50, 49].map(spe => ({ ...foe, stats: { ...stats, spe } }));
  const { cost } = evaluatePool(data, rules, candidates, towerPool(data, rules, 140));
  assert.equal(cost[0], 0);
  assert.ok(cost[2] > 0);
  assert.equal(cost[1], cost[2] / 2);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { gentle, overall } = require('./impact.cjs');
const { summarizePool } = require('./replay.cjs');

test('k=1 uses the full roster of positive finite efficiencies before any display filtering', () => {
  const pool = summarizePool([[0], [0.5], [1], [2]], [1]);
  assert.deepEqual(gentle(pool.shifted), [200, 133.3, 100, 66.7]);
  assert.deepEqual(pool.smooth, [200, 150, 100, 50]);
});

test('replacing only Tower changes overall by one third or one quarter of its score difference', () => {
  const scores = { pokemon: [{ id: 1 }, { id: 2 }, { id: 3, ranked: false }] };
  const flat = { o: [100, 100, 200] };
  const grades = { bosses: flat, biomes: flat, league: flat, tower: { ...flat, s: [112, 100, 200] } };
  const result = overall(scores, grades, { smooth: [94, 100, 200], gentle: [100, 100, 200] });
  assert.equal(result.rows.length, 2);
  const row = result.rows.find(r => r.id === 1);
  assert.equal(row.current.standard.score, 102);
  assert.equal(row.smooth.standard.score, 98);
  assert.equal(row.smooth.withLeague.score, 98.5);
  assert.equal(row.smooth.standard.rank, 2);
  assert.equal(row.gentle.standard.rank, 1);
  assert.equal(result.summary.smooth.standard.medianShift, 1);
  assert.equal(result.summary.gentle.standard.medianShift, 0);
});

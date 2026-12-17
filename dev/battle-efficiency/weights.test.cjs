const test = require('node:test');
const assert = require('node:assert/strict');
const { aggregate, covariance, shares, search, compare } = require('./weights.cjs');

test('renormalize only selected finite scores and retain real zero scores', () => {
  assert.equal(aggregate([100, 0, undefined, 170], [2, 2, 1, 0]), 50);
  assert.equal(aggregate([100, null, 160, 40], [2, 2, 1]), 120);
  assert.equal(aggregate([NaN, undefined], [1, 1]), undefined);
  assert.equal(aggregate([200, 100], [0, 0]), undefined);
});

test('a perfectly correlated mode with twice the spread needs half the weight for equal shares', () => {
  const cov = covariance([[0, 60], [1, 62], [2, 64]]);
  assert.deepEqual(shares(cov, [1, 1]), [1 / 3, 2 / 3]);
  assert.deepEqual(shares(cov, [2, 1]), [0.5, 0.5]);
  assert.deepEqual(shares(cov, [0, 1]), [0, 1]);
  assert.equal(shares(cov, [0, 0]), null);
  assert.throws(() => covariance([[1, 2], [null, 3]]));
});

test('joint search uses the same relative weights with and without League', () => {
  const cov = covariance([[1, 1, 2, 2], [2, 2, 4, 4]]);
  const result = search([cov, cov], 3);
  assert.deepEqual(result.weights, [2, 2, 1, 1]);
  assert.equal(result.error, 0);
});

test('measure rank changes relative to the same formula and break ties in roster order supplied', () => {
  const rows = [[100, 120, 60], [80, 80, 140], [105, 80, 95]];
  const result = compare(rows, [2, 2, 1], 2);
  assert.deepEqual(result.ranks, [1, 3, 2]);
  assert.deepEqual(result.equalRanks, [2, 1, 3]);
  assert.equal(result.retained, 1);
  assert.equal(result.medianShift, 1);
});

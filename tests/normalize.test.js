const test = require('node:test');
const assert = require('node:assert/strict');

const {
  rosterMedian,
  normalize,
  normalizeScores,
  geomean,
  meanGrades,
  scoreFromGrades,
} = require('../lib/normalize.cjs');

test('normalize maps raw values to 0-200 around the positive finite median', () => {
  assert.deepEqual(normalize([0, 2, 4, 8, Infinity]), [0, 50, 100, 150, 200]);
  assert.deepEqual(normalize([0, Infinity]), [0, 200]);
  assert.deepEqual(normalize([]), []);
});

test('rosterMedian ignores zero, negative, non-finite, and missing values', () => {
  assert.equal(rosterMedian([0, -2, NaN, Infinity, 2, 4, 8]), 4);
  assert.equal(rosterMedian([1, 2, 10, 20]), 6);
  assert.equal(rosterMedian([0, -1, Infinity, NaN]), 0);
  assert.equal(rosterMedian([]), 0);
});

test('normalizeScores returns component grade arrays and their raw medians', () => {
  const result = normalizeScores([
    { offense: 0, defense: 4 },
    { offense: 2, defense: 0 },
    { offense: 4, defense: 2 },
    { offense: 8, defense: 8 },
    { offense: Infinity, defense: Infinity },
  ]);

  assert.deepEqual(result, {
    o: [0, 50, 100, 150, 200],
    d: [100, 0, 50, 150, 200],
    med: { o: 4, d: 4 },
  });
});

test('normalizeScores includes speed only when a score provides it', () => {
  const result = normalizeScores([
    { offense: 2, defense: 4, speed: 10 },
    { offense: 4, defense: 2, speed: 20 },
    { offense: 8, defense: 8, speed: 40 },
    { offense: 2, defense: 2, speed: 20 },
  ]);

  assert.deepEqual(result.s, [50, 100, 150, 100]);
  assert.equal(result.med.s, 20);
});

test('normalizeScores can compare modified candidates with the original medians', () => {
  const medians = { o: 4, d: 10, s: 0.2 };
  assert.deepEqual(normalizeScores([{ offense: 8, defense: 5, speed: 0.4 }], medians), {
    o: [150], d: [50], s: [150], med: medians,
  });
});

test('geomean supports unweighted and weighted geometric means', () => {
  assert.equal(geomean([1, 4]), 2);
  assert.ok(Math.abs(geomean([1, 4], [1, 3]) - 2.82842712474619) < 1e-12);
  assert.equal(geomean([1, 0]), 0);
  assert.equal(geomean([]), 0);
  assert.equal(geomean([1, 4], [0, 0]), 0);
});

test('meanGrades averages arrays component-wise', () => {
  assert.deepEqual(meanGrades([[0, 100, 200], [100, 200, 0]]), [50, 150, 100]);
  assert.deepEqual(meanGrades([[10, 20], [30]]), [20, 20]);
  assert.deepEqual(meanGrades([]), []);
});

test('scoreFromGrades averages available o/d/s values at an index', () => {
  assert.equal(scoreFromGrades({ o: [100, 50], d: [80, 0], s: [60, 100] }, 0), 80);
  assert.equal(scoreFromGrades({ o: [100, 50], d: [80, 0], s: [60, 100] }, 1), 50);
  assert.equal(scoreFromGrades({ o: [100], d: [50] }, 0), 75);
  assert.equal(scoreFromGrades({ o: [100], d: [50] }, 1), 0);
});

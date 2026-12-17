const test = require('node:test');
const assert = require('node:assert/strict');
const { simulateDepth } = require('../../lib/teams.cjs');
const { depths, stats } = require('./underground.cjs');

test('individual routes retain their own guards, camps and offset into the shared extra fights', () => {
  const bands = [[[0.4, 2]]];
  const plan = {
    floorCount: 3, runCount: 3, bandSize: 50,
    wilds: new Int32Array(9),
    guards: Int32Array.from([-1,-1,-1, -1,-1,-1, -1,1,-1]),
    camps: Uint8Array.from([0,1,0, 0,0,0, 0,0,0]),
    extraWildOffsets: Int32Array.from([0,0,0,1, 2,2,2, 2,2,2]),
    extraWilds: Int32Array.from([0,1]),
  };
  const samples = depths([0], bands, plan);
  assert.deepEqual(samples, [3, 0, 1]);
  assert.equal(stats(samples).average, simulateDepth([0], bands, plan));
});

test('P10 uses nearest rank across routes, including runs lost on the first floor', () => {
  assert.deepEqual(stats([0, 8, 4, 2, 9, 5, 6, 1, 3, 7]), { average: 4.5, p10: 0 });
  assert.equal(stats([8, 0, 6, 4, 2, 5, 1, 3, 7, 10, 9]).p10, 1);
});

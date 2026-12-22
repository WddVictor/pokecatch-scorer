const test = require('node:test');
const assert = require('node:assert/strict');
const { compareFloor } = require('./tower-floors.cjs');

test('hold the selected lineup fixed when testing it on a different floor', () => {
  const ranking = [{ id: 2, score: 180 }, { id: 1, score: 170 }, { id: 3, score: 160 }];
  const trial = (win, turns) => ({ win, winRounds: win * turns, stall: 0, timeout: 0 });
  const roster = new Map([[1, 0.75], [2, 0.25], [3, 1]]);
  const finalists = new Map([
    [1, [trial(0.75, 4), trial(1, 3)]],
    [2, [trial(0, 0), trial(0.25, 8)]],
  ]);
  const result = compareFloor(ranking, roster, finalists, 2);
  assert.equal(result.rho, -1);
  assert.equal(result.win, 0.5);
  assert.equal(result.winningTurns, 4);
  assert.deepEqual(result.bySeed, [0.375, 0.625]);
  assert.throws(() => compareFloor(ranking, roster, finalists, 3), /Missing/);
  roster.delete(3);
  assert.throws(() => compareFloor(ranking, roster, finalists, 2), /Missing/);
});

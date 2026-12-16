const test = require('node:test');
const assert = require('node:assert/strict');
const { pickTaste } = require('../lib/score-tastes.cjs');

test('universal taste favors holding every mode, then the mean of available modes', () => {
  const uneven = { up: 'spe', down: 'atk', deltas: { bosses: -1, tower: 20 } };
  const safe = { up: 'spa', down: 'atk', deltas: { bosses: 1, tower: 1 } };
  const best = { up: 'def', down: 'atk', deltas: { bosses: 0, tower: 4 } };
  assert.equal(pickTaste([uneven, safe, best]), best);
});

test('universal taste favors the smallest loss when every option drops a mode', () => {
  const uneven = { up: 'spe', down: 'atk', deltas: { bosses: -2, tower: 20 } };
  const lowerMean = { up: 'spa', down: 'atk', deltas: { bosses: -1, tower: 2 } };
  const best = { up: 'def', down: 'atk', deltas: { bosses: -1, tower: 4 } };
  const tie = { up: 'spd', down: 'atk', deltas: { bosses: -1, tower: 4 } };
  assert.equal(pickTaste([uneven, lowerMean, best, tie]), best);
});

test('published forms retain the v0.6.1 taste pairs on the current scoring board', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const window = {};
  const file = path.join(__dirname, '../docs/scores.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { window });
  const tastes = new Map(window.SCORES.pokemon.map(({ id, taste }) => [id, taste]));
  for (const [id, up, down] of [[448, 'atk', 'spa'], [245, 'spa', 'atk'], [242, 'def', 'atk']]) {
    assert.equal(tastes.get(id).up, up);
    assert.equal(tastes.get(id).down, down);
  }
});

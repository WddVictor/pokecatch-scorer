const test = require('node:test');
const assert = require('node:assert/strict');
const { findStrongestModes, pickTaste } = require('../lib/score-tastes.cjs');
const { findTasteStrengths } = require('../lib/taste-strengths.cjs');

test('taste strengths use the type of the best move, effective durability, and useful initiative', () => {
  const pokemon = Array.from({ length: 20 }, (_, index) => ({
    id: index, types: ['normal'], tower: true,
    stats: { hp: 100, atk: 200, spa: 100, def: 10 + index, spd: 10 + index, spe: index < 10 ? 100 : 130 },
  }));
  const gameData = { pokemon, constants: { typeChart: { normal: {}, grass: {} } } };
  const candidates = pokemon.map((mon) => ({ ...mon, rank: 5, taste: null }));
  const rules = {
    battleHp: () => 100,
    statsOf: (mon) => ({ ...mon.stats, spe: mon.taste?.up === 'spe' ? mon.stats.spe * 1.2 : mon.stats.spe }),
    bestAttack(mon, opponent) {
      if (mon.id === 0) return { move: { category: 'special' }, dealt: 100 };
      if (mon.id === 1) return { move: { category: opponent.id < 10 ? 'physical' : 'special' }, dealt: 80 };
      return { move: { category: 'physical' }, dealt: 30 };
    },
  };
  const strengths = findTasteStrengths(gameData, rules, candidates);
  assert.deepEqual(strengths[0], { spa: 1 });
  assert.deepEqual(strengths[1], { atk: 1, spa: 2 });
  assert.deepEqual(strengths[19], { def: 1, spd: 1, spe: 1 });
});

test('a boost to a recognized strength wins even if an unqualified boost avoids all losses', () => {
  const unrelated = { up: 'atk', down: 'spa', deltas: { biomes: 3.13, bosses: 3.39 } };
  const physical = { up: 'def', down: 'spa', deltas: { biomes: 0.46, bosses: -0.83 } };
  const special = { up: 'spd', down: 'spa', deltas: { biomes: -0.47, bosses: -1.43 } };
  assert.equal(pickTaste([unrelated, physical, special], ['biomes'], { def: 75, spd: 67 }), physical);
});

test('initiative qualifies only when the speed boost adds at least one percentage point', () => {
  const stats = { hp: 100, atk: 100, spa: 100, def: 100, spd: 100 };
  const pokemon = Array.from({ length: 200 }, (_, index) => ({
    types: ['normal'], tower: true, stats: { ...stats, spe: index < 198 ? 90 : index === 198 ? 110 : 125 },
  }));
  const gameData = { pokemon, tower: { bossTop: 0 }, constants: { typeChart: { normal: {}, grass: {} } } };
  const rules = {
    battleHp: () => 100,
    statsOf: (mon) => ({ ...mon.stats, spe: mon.taste?.up === 'spe' ? mon.stats.spe * 1.2 : mon.stats.spe }),
    bestAttack: () => ({ move: null, dealt: 0 }),
  };
  const qualified = (spe) => findTasteStrengths(gameData, rules, [{ stats: { ...stats, spe } }])[0];
  assert.equal(qualified(100).spe, undefined);
  assert.equal(qualified(105).spe, 1);
  assert.equal(qualified(130).spe, undefined);
});

test('strongest modes use neutral roster ranks, with identical scores sharing a rank', () => {
  assert.deepEqual(findStrongestModes({
    bosses: [100, 100, 95],
    tower: [90, 110, 95],
    league: [180, 190, 180],
  }), [['bosses'], ['bosses', 'tower', 'league'], ['tower', 'league']]);
  assert.deepEqual(findStrongestModes({ tower: [100, 50] }), [['tower'], ['tower']]);
  assert.deepEqual(findStrongestModes({ tower: [] }), []);
});

test('universal taste holds every mode and favors gain in the strongest mode before the mean', () => {
  const uneven = { up: 'spe', down: 'atk', deltas: { bosses: 20, tower: -1 } };
  const higherMean = { up: 'spa', down: 'atk', deltas: { bosses: 1, tower: 8 } };
  const best = { up: 'def', down: 'atk', deltas: { bosses: 3, tower: 0 } };
  assert.equal(pickTaste([uneven, higherMean, best], ['bosses']), best);
});

test('tied strongest modes compete on their largest gain, then the mean and original order', () => {
  const lowerPeak = { up: 'spe', down: 'atk', deltas: { bosses: 3, tower: 3, league: 12 } };
  const lowerMean = { up: 'spa', down: 'atk', deltas: { bosses: 4, tower: 1, league: 1 } };
  const best = { up: 'def', down: 'atk', deltas: { bosses: 2, tower: 4, league: 1 } };
  const tie = { up: 'spd', down: 'atk', deltas: { bosses: 2, tower: 4, league: 1 } };
  assert.equal(pickTaste([lowerPeak, lowerMean, best, tie], ['bosses', 'tower']), best);
});

test('universal taste favors the smallest worst loss when every option drops a mode', () => {
  const uneven = { up: 'spe', down: 'atk', deltas: { bosses: 20, tower: -2, league: 5 } };
  const lowerFocus = { up: 'spa', down: 'atk', deltas: { bosses: 2, tower: -1, league: 9 } };
  const lowerMean = { up: 'def', down: 'atk', deltas: { bosses: 4, tower: -1, league: 2 } };
  const best = { up: 'spd', down: 'atk', deltas: { bosses: 4, tower: -1, league: 3 } };
  assert.equal(pickTaste([uneven, lowerFocus, lowerMean, best], ['bosses']), best);
});

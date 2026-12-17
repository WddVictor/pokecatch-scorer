const test = require('node:test');
const assert = require('node:assert/strict');
const { pickTaste, recommendTaste, strongestTasteModes } = require('../lib/score-tastes.cjs');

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

test('taste strengths rank raw neutral scores against public forms with competition ties', () => {
  const forms = [{}, { ranked: true }, {}, { ranked: false }, {}];
  const scores = {
    bosses: [100.04, 100.03, 80, 200, 70],
    tower: [100.03, 100.04, 100.04, 0, 70],
  };
  assert.deepEqual(strongestTasteModes(forms, scores), ['bosses', 'tower', 'tower', null, null]);
  const secondInBosses = { ...scores, bosses: [100.03, 100.04, 80, 200, 70] };
  assert.equal(strongestTasteModes(forms, secondInBosses)[0], 'bosses');
  assert.deepEqual(strongestTasteModes(forms, { tower: scores.tower }), ['tower', 'tower', 'tower', null, 'tower']);
});

test('specialization includes both loss limits and the exact minimum gain', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2, biomes: 2, tower: 4 } };
  const boundary = { up: 'def', down: 'spa', deltas: { bosses: 1, biomes: 2.25, tower: 4.25 } };
  const weightedLoss = { up: 'spd', down: 'spa', deltas: { bosses: 1, biomes: 2, tower: 4.5 } };
  const modeLoss = { up: 'spe', down: 'spa', deltas: { bosses: 0.99, biomes: 2.5, tower: 4.75 } };
  const unsafe = { up: 'spa', down: 'atk', deltas: { bosses: 8, biomes: -0.01, tower: 8 } };
  const result = recommendTaste([base, weightedLoss, modeLoss, unsafe, boundary], 'tower');
  assert.deepEqual(result, {
    ...boundary,
    gaps: { bosses: -7, biomes: -0.25, tower: -3.75 },
    overall: 2.15,
    bestByMode: {
      bosses: { up: 'spa', down: 'atk', delta: 8 },
      biomes: { up: 'spe', down: 'spa', delta: 2.5 },
      tower: { up: 'spa', down: 'atk', delta: 8 },
    },
  });
  const tooSmall = { ...boundary, deltas: { bosses: 1, biomes: 2.26, tower: 4.24 } };
  assert.equal(recommendTaste([base, tooSmall], 'tower').up, base.up);
});

test('a tied mode displays the recommended pair even when a different pair ranks first overall', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2, tower: 4 } };
  const prior = { up: 'def', down: 'spa', deltas: { bosses: 1.75, tower: 4 } };
  const { bestByMode } = recommendTaste([base, prior], null, prior);
  assert.deepEqual(bestByMode, {
    bosses: { up: 'atk', down: 'spa', delta: 2 },
    tower: { up: 'def', down: 'spa', delta: 4 },
  });
});

test('published tastes stay only while eligible and less than 0.25 behind the specialty', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2, tower: 4 } };
  const specialist = { up: 'def', down: 'spa', deltas: { bosses: 1.5, tower: 4.5 } };
  const published = { up: 'spd', down: 'atk' };
  const prior = { ...published, deltas: { bosses: 1.75, tower: 4.25 } };
  assert.equal(recommendTaste([base, specialist, prior], 'tower', published).up, specialist.up);

  const close = { ...prior, deltas: { bosses: 1.75, tower: 4.251 } };
  assert.equal(recommendTaste([base, specialist, close], 'tower', published).up, published.up);

  const weightedLoss = { ...prior, deltas: { bosses: 1.35, tower: 4.5 } };
  assert.equal(recommendTaste([base, specialist, weightedLoss], 'tower', published).up, specialist.up);
  const modeLoss = { ...prior, deltas: { bosses: 0.99, tower: 6 } };
  const leagueBase = { ...base, deltas: { ...base.deltas, league: 2 } };
  const leagueSpec = { ...specialist, deltas: { ...specialist.deltas, league: 2 } };
  const leaguePrior = { ...modeLoss, deltas: { ...modeLoss.deltas, league: 2 } };
  assert.equal(recommendTaste([leagueBase, leagueSpec, leaguePrior], 'tower', published).up, specialist.up);
});

test('decimal specialty gains reach the minimum within score tolerance', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2.2, tower: 3.85 } };
  const specialist = { up: 'def', down: 'spa', deltas: { bosses: 1.95, tower: 4.10 } };
  assert.equal(recommendTaste([base, specialist], 'tower').up, specialist.up);

  const tooSmall = { ...specialist, deltas: { ...specialist.deltas, tower: 4.10 - 2e-12 } };
  assert.equal(recommendTaste([base, tooSmall], 'tower').up, base.up);
});

test('decimal stability gaps at the minimum allow replacing the published pair', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2.2, tower: 3.7 } };
  const specialist = { up: 'def', down: 'spa', deltas: { bosses: 1.95, tower: 4.10 } };
  const published = { up: 'spd', down: 'atk', deltas: { bosses: 2.02, tower: 3.85 } };
  assert.equal(recommendTaste([base, specialist, published], 'tower', published).up, specialist.up);

  const closer = { ...published, deltas: { ...published.deltas, tower: 3.85 + 2e-12 } };
  assert.equal(recommendTaste([base, specialist, closer], 'tower', published).up, published.up);
});

test('decimal weighted losses use the tolerance in average score units', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2.31, biomes: 2.16, tower: 3.85 } };
  const specialist = { up: 'def', down: 'spa', deltas: { bosses: 1.61, biomes: 2.01, tower: 4.30 } };
  assert.equal(recommendTaste([base, specialist], 'tower').up, specialist.up);

  const within = { ...specialist, deltas: { ...specialist.deltas, tower: 4.30 - 2.5e-12 } };
  assert.equal(recommendTaste([base, within], 'tower').up, specialist.up);

  const outside = { ...specialist, deltas: { ...specialist.deltas, tower: 4.30 - 1e-11 } };
  assert.equal(recommendTaste([base, outside], 'tower').up, base.up);
});

test('decimal per-mode losses include the cap within score tolerance', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2.2, biomes: 2.2, tower: 3.85 } };
  const specialist = { up: 'def', down: 'spa', deltas: { bosses: 1.2, biomes: 2.4, tower: 4.55 } };
  assert.equal(recommendTaste([base, specialist], 'tower').up, specialist.up);

  const outside = { ...specialist, deltas: { ...specialist.deltas, bosses: 1.2 - 2e-12 } };
  assert.equal(recommendTaste([base, outside], 'tower').up, base.up);
});

test('a form without a unique strength keeps its eligible published taste', () => {
  const base = { up: 'atk', down: 'spa', deltas: { bosses: 2, tower: 4 } };
  const specialist = { up: 'def', down: 'spa', deltas: { bosses: 1.5, tower: 4.5 } };
  const prior = { up: 'spd', down: 'atk', deltas: { bosses: 1.75, tower: 3.75 } };
  assert.equal(recommendTaste([base, specialist, prior], null).up, base.up);
  assert.equal(recommendTaste([base, specialist, prior], null, prior).up, prior.up);
});

test('fallback maximizes the worst mode and uses weighted gain before published and enumeration ties', () => {
  const first = { up: 'atk', down: 'spa', deltas: { bosses: 1, tower: -1 } };
  const same = { up: 'def', down: 'spa', deltas: { bosses: 1, tower: -1 } };
  const lowerWeighted = { up: 'spd', down: 'atk', deltas: { bosses: -1, tower: 2.75 } };
  const lowerWorst = { up: 'spe', down: 'atk', deltas: { bosses: 10, tower: -1.25 } };
  const choices = [lowerWeighted, lowerWorst, first, same];
  assert.deepEqual(recommendTaste(choices, 'tower', lowerWorst), {
    ...first,
    overall: 1 / 3,
    gaps: { bosses: -9, tower: -3.75 },
    bestByMode: {
      bosses: { up: 'spe', down: 'atk', delta: 10 },
      tower: { up: 'spd', down: 'atk', delta: 2.75 },
    },
  });
  assert.equal(recommendTaste(choices, 'tower', same).up, same.up);
});

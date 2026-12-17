const test = require('node:test');
const assert = require('node:assert/strict');
const { TASTE_STATS } = require('../../lib/rules.cjs');
const { decide, byDislike } = require('./tastes.cjs');
const { audit, compareSite, neutralRanks, recommend } = require('./taste-thresholds.cjs');

function choice(up, down, bosses, biomes, tower, league) {
  return { up, down, deltas: { bosses, biomes, tower, league } };
}

test('default overall weights and the optional League can choose different tastes', () => {
  const old = choice('atk', 'spa', 2, 2, 2, 2);
  const a = choice('spa', 'atk', 4, 4, 2, 2);
  const b = choice('spe', 'def', 2, 2, 7, 8);
  const picks = decide([a, b, old], old);
  assert.equal(picks.default, a);
  assert.equal(picks.all, b);
  assert.equal(picks.modes.tower, b);
});

test('a positive gain over neutral can still be a loss relative to the current pair', () => {
  const old = choice('atk', 'spa', 4, 4, 4, 4);
  const trade = choice('def', 'spa', 8, 8, 3, 5);
  const narrow = choice('spe', 'spa', 4, 4, 4.1, 4);
  const picks = decide([trade, narrow, old], old);
  assert.equal(picks.default, trade);
  assert.equal(picks.dominant, narrow);
  assert.equal(picks.modes.tower, narrow);
});

test('a tie retains the published pair and a neutral loss disqualifies a universal pair', () => {
  const old = choice('atk', 'spa', 2, 2, 2, 2);
  const tie = choice('atk', 'def', 2, 2, 2, 2);
  const specialist = choice('spe', 'spd', 9, 9, 10, -1);
  const picks = decide([tie, specialist, old], old);
  assert.equal(picks.default, old);
  assert.equal(picks.dominant, old);
  assert.equal(picks.unrestricted, specialist);
  assert.equal(picks.modes.league, old);
});

test('one reroll excludes the current dislike and assumes retraining after each draw', () => {
  const keep = choice('atk', 'spa', 3, 3, 3, 0);
  const fallback = choice('spa', 'atk', -1, -1, -1, 2);
  const choices = [
    keep, choice('def', 'spa', 2, 2, 2, 8),
    fallback, choice('def', 'atk', -2, -2, -2, 1),
    choice('atk', 'spe', 5, 5, 5, 5), choice('atk', 'def', 3, 3, 3, 3),
    choice('atk', 'spd', 1, 1, 1, 1),
  ];
  const results = byDislike(choices);
  // Only +5 beats +3. The four alternatives average +2, including the negative one.
  assert.deepEqual(results.spa, { choice: keep, gap: 2, betterChance: 0.25, expectedChange: -1 });
  assert.equal(results.atk.choice, fallback);
  assert.equal(byDislike(choices, ['league']).spa.choice.up, 'def');
  assert.throws(() => byDislike(choices.slice(0, -1)), /spd/);
});

test('neutral ranks use raw scores, shared competition ranks, and visible forms only', () => {
  const rows = [true, true, true, false, true].map(visible => ({ visible }));
  const neutral = { bosses: [9.00001, 9, 9, 10, 8], tower: [6, 7, 8, 10, 5] };
  assert.deepEqual(neutralRanks(rows, neutral, ['bosses', 'tower']), [
    { bosses: 1, tower: 3 }, { bosses: 2, tower: 2 }, { bosses: 2, tower: 1 },
    null, { bosses: 4, tower: 4 },
  ]);
});

test('specialization accepts boundary costs and independently enforces both caps', () => {
  const modes = ['bosses', 'tower'];
  const base = choice('atk', 'spa', 4, undefined, 4);
  const boundary = choice('atk', 'spe', 3.5, undefined, 4.25);
  const largerBonus = choice('def', 'spe', 3.25, undefined, 5);
  const choices = [base, boundary, largerBonus];
  const pick = (overall, mode) => recommend(choices, modes, 'tower', undefined, { overall, mode }).chosen;
  assert.equal(pick(0.25, 0.5), boundary);
  assert.equal(pick(0.24, 0.5), base);
  assert.equal(pick(0.25, 1), largerBonus);
});

test('decimal arithmetic preserves exact overall and per-mode caps in score units', () => {
  const overallBase = choice('atk', 'spa', 1.5, 1, 0.5, 0.75);
  const overallBoundary = choice('atk', 'spe', 0.5, 1, 1, 0.75);
  const overallPick = overall => recommend([overallBase, overallBoundary],
    ['bosses', 'biomes', 'tower', 'league'], 'tower', undefined, { overall, mode: 1 }).chosen;
  assert.equal(overallPick(0.25), overallBoundary);
  assert.equal(overallPick(0.25 - 2e-12), overallBase);

  const modeBase = choice('atk', 'spa', 1.1, undefined, 1);
  const modeBoundary = choice('atk', 'spe', 0.6, undefined, 1.5);
  const modePick = mode => recommend([modeBase, modeBoundary],
    ['bosses', 'tower'], 'tower', undefined, { overall: 0.25, mode }).chosen;
  assert.equal(modePick(0.5), modeBoundary);
  assert.equal(modePick(0.5 - 2e-12), modeBase);
});

test('decimal arithmetic preserves the inclusive specialty and strict retention boundaries', () => {
  const modes = ['bosses', 'tower'];
  const caps = { overall: 0.25, mode: 1 };
  const base = choice('atk', 'spa', 1.3, undefined, 0.1);
  const boundary = choice('atk', 'spe', 1.1, undefined, 0.35);
  const below = choice('atk', 'spe', 1.1, undefined, 0.35 - 2e-12);
  assert.equal(recommend([base, boundary], modes, 'tower', undefined, caps).chosen, boundary);
  assert.equal(recommend([base, below], modes, 'tower', undefined, caps).chosen, base);

  const higherWeighted = choice('atk', 'spa', 1.3, undefined, 0);
  const published = choice('def', 'spe', 1.2, undefined, 0.1);
  const close = choice('def', 'spe', 1.2, undefined, 0.1 + 2e-12);
  const pick = prior => recommend([higherWeighted, boundary, prior], modes, 'tower', prior, caps).chosen;
  assert.equal(pick(published), boundary);
  assert.equal(pick(close), close);
});

test('eligible published pairs stay only within a strict quarter point of the specialist', () => {
  const modes = ['bosses', 'tower'];
  const base = choice('atk', 'spa', 4, undefined, 4);
  const specialist = choice('atk', 'spe', 3.5, undefined, 4.25);
  const caps = { overall: 0.25, mode: 1 };
  const publishedAtBoundary = choice('def', 'spe', 3.75, undefined, 4);
  const publishedClose = choice('def', 'spe', 3.75, undefined, 4.125);
  const pick = (published, strongest) => recommend([base, specialist, published], modes, strongest, published, caps);
  assert.equal(pick(publishedAtBoundary, 'tower').chosen, specialist);
  assert.equal(pick(publishedClose, 'tower').chosen, publishedClose);
  assert.equal(pick(publishedClose, 'tower').preservedByStability, true);
  assert.equal(pick(publishedAtBoundary, null).chosen, publishedAtBoundary);
  assert.equal(pick(choice('def', 'spe', 2, undefined, 5), null).chosen, base);
});

test('fallback maximizes the worst active mode before comparing weighted gains', () => {
  const modes = ['bosses', 'tower'];
  const safer = choice('atk', 'spa', -1, undefined, 2);
  const betterOverall = choice('atk', 'spe', -1, undefined, 3);
  const published = choice('def', 'spe', -2, undefined, 10);
  const pick = recommend([safer, betterOverall, published], modes, 'tower', published, { overall: 0.25, mode: 1 });
  assert.equal(pick.fallback, true);
  assert.equal(pick.chosen, betterOverall);
  assert.equal(pick.publishedEligible, false);
});

test('equal strongest-mode gains use weighted gains, then the published pair, then enumeration', () => {
  const modes = ['bosses', 'tower'];
  const base = choice('atk', 'spa', 4, undefined, 4);
  const lowerWeight = choice('atk', 'spe', 3.25, undefined, 5);
  const first = choice('def', 'spe', 3.375, undefined, 5);
  const second = choice('spd', 'spe', 3.375, undefined, 5);
  const choices = [base, lowerWeight, first, second];
  const pick = published => recommend(choices, modes, 'tower', published, { overall: 0.25, mode: 1 });
  assert.equal(pick(lowerWeight).candidate, first);
  assert.equal(pick(second).candidate, second);
  assert.equal(pick(undefined).chosen, first);
});

test('the neutral scores and every scanned pair must cover the same modes', () => {
  const choices = TASTE_STATS.flatMap(up => TASTE_STATS.filter(down => down !== up)
    .map(down => ({ up, down, deltas: { tower: 2, league: 3 } })));
  const scan = { rows: [{ id: 1, visible: true, choices }] };
  const neutral = { league: [101], tower: [100] };
  assert.equal(audit(scan, neutral).visible, 1);
  assert.throws(() => audit(scan, { tower: [100] }), /Neutral mode keys must match scan delta keys for 1/);

  delete choices[0].deltas.league;
  assert.throws(() => audit(scan, neutral), /Neutral mode keys must match scan delta keys for 1/);
  for (const { deltas } of choices) delete deltas.league;
  assert.deepEqual(audit(scan, { tower: [100] }).defaults[0].ranks, { tower: 1 });
});

test('site pairs and their rounded deltas are checked separately from the historical reference', () => {
  const published = { up: 'atk', down: 'spa', deltas: { tower: 2 } };
  const chosen = { up: 'atk', down: 'spe', deltas: { tower: 2.34567 } };
  const meta = { clientSha: 'client', packs: {} };
  const scan = { meta, rows: [{ id: 1, visible: true, choices: [published, chosen] }] };
  const defaults = [{ published, chosen }];
  const before = compareSite(scan, defaults, { meta, pokemon: [{ id: 1, taste: published }] });
  assert.equal(before.changedFromPublished, 0);
  assert.equal(before.disagreements, 1);
  assert.deepEqual(before.invalidDeltas, []);
  const taste = { ...chosen, deltas: { tower: 2.346 } };
  const after = compareSite(scan, defaults, { meta, pokemon: [{ id: 1, taste }] });
  assert.equal(after.changedFromPublished, 1);
  assert.equal(after.disagreements, 0);
  assert.deepEqual(after.invalidDeltas, []);
  taste.deltas.tower = 2.345;
  assert.deepEqual(compareSite(scan, defaults, { meta, pokemon: [{ id: 1, taste }] }).invalidDeltas, [1]);
});

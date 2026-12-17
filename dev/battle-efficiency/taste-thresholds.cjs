// Independent replay of the recommendation policy using the raw scan.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { MODES, MODE_WEIGHTS } = require('../../docs/state.js');
const publishedTastes = require('../../lib/published-tastes.json');
const { readScoreBundle } = require('../../scripts/score-assets.cjs');

const DEFAULT_CAPS = { overall: 0.25, mode: 1 };
const MIN_BONUS = 0.25;
// Treat subtraction noise within this many score points as equality at a threshold.
const SCORE_TOLERANCE = 1e-12;
const SCENARIOS = [
  DEFAULT_CAPS,
  ...[0.1, 0.2, 0.3, 0.5].map(overall => ({ ...DEFAULT_CAPS, overall })),
  ...[0.5, 1.5].map(mode => ({ ...DEFAULT_CAPS, mode })),
];

function samePair(a, b) {
  return !!a && !!b && a.up === b.up && a.down === b.down;
}

function neutralRanks(rows, neutral, modes) {
  for (const mode of modes) {
    assert.equal(neutral[mode].length, rows.length, 'Neutral roster length for ' + mode);
    assert.ok(neutral[mode].every(Number.isFinite), 'Invalid neutral scores for ' + mode);
  }
  const publicScores = modes.map(mode => neutral[mode].filter((_, i) => rows[i].visible));
  return rows.map((row, index) => row.visible ? Object.fromEntries(modes.map((mode, i) => [
    mode, 1 + publicScores[i].filter(score => score > neutral[mode][index]).length,
  ])) : null);
}

function recommend(choices, modes, strongest, publishedPair, caps) {
  const shares = modes.reduce((sum, mode) => sum + MODE_WEIGHTS[mode], 0);
  const entries = choices.map(pair => ({
    pair,
    overall: modes.reduce((sum, mode) => sum + MODE_WEIGHTS[mode] * pair.deltas[mode], 0) / shares,
    worst: Math.min(...modes.map(mode => pair.deltas[mode])),
    published: samePair(pair, publishedPair),
  }));
  const byOverall = (a, b) => b.overall - a.overall || Number(b.published) - Number(a.published);
  const published = entries.find(entry => entry.published);
  assert.ok(!publishedPair || published, 'Frozen published pair is absent from the scan');
  const safe = entries.filter(entry => entry.worst >= 0).sort(byOverall);
  const base = safe[0] ?? entries.sort((a, b) => b.worst - a.worst || byOverall(a, b))[0];
  const eligible = safe.filter(entry => (
    base.overall - entry.overall <= caps.overall + SCORE_TOLERANCE
    && modes.every(mode => base.pair.deltas[mode] - entry.pair.deltas[mode] <= caps.mode + SCORE_TOLERANCE)
  ));

  let candidate = base;
  if (strongest && eligible.length) {
    const specialist = [...eligible].sort((a, b) => (
      b.pair.deltas[strongest] - a.pair.deltas[strongest] || byOverall(a, b)
    ))[0];
    if (specialist.pair.deltas[strongest] - base.pair.deltas[strongest] >= MIN_BONUS - SCORE_TOLERANCE) {
      candidate = specialist;
    }
  }
  const publishedEligible = eligible.includes(published);
  const retainPublished = publishedEligible && (
    !strongest || candidate.pair.deltas[strongest] - published.pair.deltas[strongest] < MIN_BONUS - SCORE_TOLERANCE
  );
  const chosen = retainPublished ? published : candidate;
  const maxLoss = reference => Math.max(0, ...modes.map(mode => reference.pair.deltas[mode] - chosen.pair.deltas[mode]));
  return {
    base: base.pair, candidate: candidate.pair, chosen: chosen.pair,
    published: published?.pair, publishedEligible,
    preservedByStability: retainPublished && chosen !== candidate,
    fallback: safe.length === 0,
    bonus: strongest ? chosen.pair.deltas[strongest] - base.pair.deltas[strongest] : 0,
    overallCost: base.overall - chosen.overall,
    modeCost: maxLoss(base),
    publishedLoss: published ? maxLoss(published) : null,
  };
}

function summarize(results) {
  const count = predicate => results.filter(predicate).length;
  return {
    bonusPositive: count(row => row.bonus > 0),
    bonusAtLeastHalf: count(row => row.bonus >= 0.5),
    bonusNegative: count(row => row.bonus < 0),
    meanOverallCost: results.reduce((sum, row) => sum + row.overallCost, 0) / results.length,
    maxOverallCost: Math.max(0, ...results.map(row => row.overallCost)),
    maxModeCost: Math.max(0, ...results.map(row => row.modeCost)),
    fallback: count(row => row.fallback),
    withPublished: count(row => row.published),
    publishedEligible: count(row => row.publishedEligible),
    preservedByStability: count(row => row.preservedByStability),
    changedFromPublished: count(row => row.published && !samePair(row.published, row.chosen)),
    lossOverOneFromPublished: count(row => row.publishedLoss > 1),
    maxLossFromPublished: Math.max(0, ...results.map(row => row.publishedLoss ?? 0)),
  };
}

function audit(scan, neutral = scan.neutral) {
  assert.ok(neutral, 'Provide the raw neutral R5 scores for this scan');
  const modes = MODES.filter(mode => Object.hasOwn(neutral, mode));
  assert.ok(modes.length, 'No available modes');
  assert.equal(Object.keys(neutral).length, modes.length, 'Unknown neutral mode key');
  const ranks = neutralRanks(scan.rows, neutral, modes);
  const rows = scan.rows.map(({ id, name, visible, choices }, i) => {
    assert.equal(choices.length, 20, 'Expected 20 taste pairs for ' + id);
    for (const { deltas } of choices) {
      assert.ok(Object.keys(deltas).length === modes.length && modes.every(mode => Object.hasOwn(deltas, mode)),
        'Neutral mode keys must match scan delta keys for ' + id);
      assert.ok(modes.every(mode => Number.isFinite(deltas[mode])), 'Invalid raw choice deltas for ' + id);
    }
    const rank = ranks[i];
    const best = rank ? modes.filter(mode => rank[mode] === Math.min(...Object.values(rank))) : [];
    return { id, name, visible, choices, ranks: rank, strongest: best.length === 1 ? best[0] : null };
  });
  const evaluate = ({ id, name, visible, choices, ranks, strongest }, caps) => ({
    id, name, visible, ranks, strongest,
    ...recommend(choices, modes, strongest, publishedTastes[id], caps),
  });
  const defaults = rows.map(row => evaluate(row, DEFAULT_CAPS));
  const visible = rows.filter(row => row.visible);
  return {
    meta: scan.meta,
    total: rows.length,
    visible: visible.length,
    withoutUniqueStrongest: visible.filter(row => !row.strongest).length,
    defaultAll: summarize(defaults),
    sensitivity: SCENARIOS.map(caps => ({
      ...caps,
      ...summarize(caps === DEFAULT_CAPS ? defaults.filter(row => row.visible) : visible.map(row => evaluate(row, caps))),
    })),
    defaults,
  };
}

function compareSite(scan, defaults, site) {
  assert.equal(scan.meta.clientSha, site.meta.clientSha, 'Site and scan clients differ');
  assert.deepEqual(scan.meta.packs, { ...site.meta.packs }, 'Site and scan language packs differ');
  assert.equal(scan.rows.length, site.pokemon.length, 'Site and scan roster sizes differ');
  const differences = [], invalidDeltas = [];
  let changedFromPublished = 0;
  let visibleChangedFromPublished = 0;
  for (const [i, { id, ranked, taste }] of site.pokemon.entries()) {
    const row = scan.rows[i];
    assert.equal(row.id, id, 'Site and scan roster order differs');
    assert.equal(row.visible, ranked !== false, 'Site and scan visibility differs for ' + id);
    const { chosen, published } = defaults[i];
    if (published && !samePair(published, taste)) {
      changedFromPublished++;
      if (row.visible) visibleChangedFromPublished++;
    }
    if (!samePair(chosen, taste)) differences.push({ id, visible: row.visible, expected: chosen, site: taste });
    const actual = row.choices.find(choice => samePair(choice, taste));
    if (!actual || Object.entries(actual.deltas).some(([mode, delta]) => (
      Number(delta.toPrecision(4)) !== taste?.deltas?.[mode]
    ))) invalidDeltas.push(id);
  }
  return {
    version: site.meta.version, changedFromPublished, visibleChangedFromPublished,
    disagreements: differences.length,
    visibleDisagreements: differences.filter(row => row.visible).length,
    differences, invalidDeltas,
  };
}

if (require.main === module) {
  const [scanFile, ...args] = process.argv.slice(2);
  assert.ok(scanFile, 'Use taste-thresholds.cjs scan.json [neutral.json] [--site path/to/scores.js]');
  const scan = JSON.parse(fs.readFileSync(scanFile, 'utf8'));
  const neutral = args.length && args[0] !== '--site' ? JSON.parse(fs.readFileSync(args.shift(), 'utf8')) : scan.neutral;
  const report = audit(scan, neutral);
  if (args.length) {
    assert.ok(args.length === 2 && args[0] === '--site', 'Use --site path/to/scores.js');
    report.site = compareSite(scan, report.defaults, readScoreBundle(args[1]).scores);
  }
  process.stdout.write(JSON.stringify(report) + '\n');
}

module.exports = { audit, compareSite, neutralRanks, recommend };

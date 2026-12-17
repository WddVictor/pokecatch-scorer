// Offline overall-weight study. Input is the frozen JSON from replay.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const App = require('../../docs/app.js');
const State = require('../../docs/state.js');
const { readScoreBundle } = require('../../scripts/score-assets.cjs');
const { controlGrades, controlState } = require('./replay.cjs');

const sum = xs => xs.reduce((s, x) => s + x, 0);
const mean = xs => sum(xs) / xs.length;
function median(xs) {
  const a = [...xs].sort((x, y) => x - y);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
}

function aggregate(values, weights) {
  let total = 0, divisor = 0;
  for (const [i, w] of weights.entries()) {
    if (w > 0 && Number.isFinite(values[i])) {
      total += w * values[i];
      divisor += w;
    }
  }
  return divisor ? total / divisor : undefined;
}

// Population covariance on the full visible sample. No pairwise deletion.
function covariance(rows) {
  assert.ok(rows.every(r => r.length === rows[0].length && r.every(Number.isFinite)));
  const centered = rows[0].map((_, i) => {
    const m = mean(rows.map(r => r[i]));
    return rows.map(r => r[i] - m);
  });
  return centered.map(x => centered.map(y => mean(x.map((v, i) => v * y[i]))));
}

function shares(cov, weights) {
  const parts = weights.map((w, i) => w * sum(weights.map((v, j) => v * cov[i][j])));
  const variance = sum(parts);
  return variance > 0 ? parts.map(x => x / variance) : null;
}

function worstError(matrices, weights, masks) {
  let error = 0;
  for (const mask of masks) {
    const selected = weights.map((w, i) => mask & (1 << i) ? w : 0);
    const target = 1 / selected.filter(Boolean).length;
    for (const cov of matrices) {
      const parts = shares(cov, selected);
      if (!parts) return Infinity;
      for (const [i, part] of parts.entries()) {
        if (selected[i]) error = Math.max(error, Math.abs(part - target));
      }
    }
  }
  return error;
}

// Bits follow State.MODES. Prioritize the default three modes and all four together.
function search(matrices, limit, masks = [7, 15]) {
  let best = { error: Infinity };
  function visit(weights) {
    if (weights.length < 4) {
      for (let w = 1; w <= limit; w++) visit([...weights, w]);
      return;
    }
    const error = worstError(matrices, weights, masks);
    if (error < best.error - 1e-12) best = { weights, error };
  }
  visit([]);
  return best;
}

function ranksOf(values) {
  const ranks = [];
  values.map((v, i) => i).sort((i, j) => values[j] - values[i] || i - j)
    .forEach((index, rank) => { ranks[index] = rank + 1; });
  return ranks;
}

function compare(rows, weights, limit = 20) {
  const rank = w => ranksOf(rows.map(row => aggregate(row, w)));
  const equalRanks = rank(weights.map(() => 1));
  const ranks = rank(weights);
  const shifts = ranks.map((r, i) => Math.abs(r - equalRanks[i]));
  const byMode = weights.map((_, j) => ranksOf(rows.map(r => r[j])));
  const weakest = ranks.map((r, i) => Math.max(...byMode.map(mode => mode[i])));
  const weakestMean = (order, n) => mean(weakest.filter((_, i) => order[i] <= n));
  const removed = weights.map((_, j) => {
    const without = rank(weights.map((w, i) => i === j ? 0 : w));
    return median(without.map((r, i) => Math.abs(r - ranks[i])));
  });
  return {
    weights, ranks, equalRanks, medianShift: median(shifts), moved50: shifts.filter(x => x >= 50).length,
    retained: ranks.filter((r, i) => r <= limit && equalRanks[i] <= limit).length,
    weakest20: weakestMean(ranks, 20), weakest50: weakestMean(ranks, 50), removed,
  };
}

function measure(scores, previous, board, formula, indices) {
  const grades = controlGrades(board === 'full' ? scores.full : scores);
  const frozen = new Map(previous[board].tower.rows.map(r => [r.id, r]));
  const rows = indices.map(i => {
    const snapshot = frozen.get(scores.pokemon[i].id);
    const values = State.MODES.map(key => State.scoreFromGrades(grades[key], i));
    assert.equal(values[2], snapshot.current.score);
    values[2] = snapshot[formula].score;
    return values;
  });
  const cov = covariance(rows);
  const sd = cov.map((row, i) => Math.sqrt(row[i]));
  const correlation = cov.map((row, i) => row.map((v, j) => v / sd[i] / sd[j]));
  const subset = fn => rows.filter((_, i) => fn(scores.pokemon[indices[i]]));
  const noMega = subset(p => !p.mega);
  const accessible = subset(p => !p.mega && p.rarity !== 'legendary');
  const matrices = { all: cov, noMega: covariance(noMega), noMegaOrLegendary: covariance(accessible) };
  const counts = { all: rows.length, noMega: noMega.length, noMegaOrLegendary: accessible.length };
  const scenarios = {};
  for (const [key, weights] of Object.entries({
    equal: [1, 1, 1, 1], currentPick: [2, 2, 2, 1], smoothPick: [2, 2, 1, 1], middle: [3, 3, 2, 2],
  })) {
    scenarios[key] = {};
    for (const n of [3, 4]) {
      const w = weights.slice(0, n);
      const { equalRanks, ...result } = compare(rows, w);
      if (key === 'equal' && formula === 'current') {
        const order = App.rankIndices(scores, controlState, grades, { tab: 'overall', fields: State.MODES.slice(0, n) });
        indices.forEach((index, i) => assert.equal(order[equalRanks[i] - 1].index, index));
      }
      result.shares = Object.fromEntries(Object.entries(matrices).map(([k, m]) => [k, shares(m, w)]));
      scenarios[key][n] = result;
    }
  }
  return { rows, counts, cov, sd, correlation, scenarios };
}

function study(scores, previous) {
  assert.deepEqual(scores.meta, previous.meta);
  assert.deepEqual(State.MODES, ['bosses', 'biomes', 'tower', 'league']);
  assert.deepEqual(State.DEFAULT_FIELDS, State.MODES.slice(0, 3));
  // Ranking a constant grade obtains the site's exact dex / form ID tie order.
  const flat = { tower: { o: scores.pokemon.map(() => 0) } };
  const indices = App.rankIndices(scores, State, flat, { tab: 'tower' }).map(r => r.index);
  const ids = indices.map(i => scores.pokemon[i].id);
  const result = { meta: scores.meta, modes: State.MODES, ids };
  const allMasks = Array.from({ length: 15 }, (_, i) => i + 1);
  for (const formula of ['current', 'smooth']) {
    const baseline = measure(scores, previous, 'baseline', formula, indices);
    const full = measure(scores, previous, 'full', formula, indices);
    const matrices = [baseline.cov, full.cov];
    const errors = {};
    for (const [key, scenario] of Object.entries(baseline.scenarios)) {
      const w = scenario[4].weights;
      errors[key] = { main: worstError(matrices, w, [7, 15]), all: worstError(matrices, w, allMasks) };
    }
    result[formula] = { baseline, full, errors, best: search(matrices, 6), all: search(matrices, 6, allMasks) };
  }
  return result;
}

if (require.main === module) {
  const { scores } = readScoreBundle(path.resolve(__dirname, '../../docs/scores.js'));
  const previous = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(JSON.stringify(study(scores, previous)) + '\n');
}
module.exports = { aggregate, covariance, shares, search, compare };

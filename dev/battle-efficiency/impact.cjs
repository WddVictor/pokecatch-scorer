// Sensitivity of overall rankings to the Tower score, with all other modes frozen.
const assert = require('node:assert/strict');
const App = require('../../docs/app.js');
const State = require('../../docs/state.js');
const { rosterMedian } = require('../../lib/normalize.cjs');
const { createRules } = require('../../lib/rules.cjs');
const { readStudy, roster, evaluatePool, towerPool, controlGrades, controlState } = require('./replay.cjs');

function gentle(costs) {
  const median = rosterMedian(costs.map(c => 1 / c));
  // k=1, expressed in costs to keep a zero-cost matchup pool at 200.
  return costs.map(c => Math.round(2000 / (1 + median * c)) / 10);
}

function overall(scores, grades, variants) {
  const rows = scores.pokemon.map(({ id }) => ({ id }));
  const summary = {};
  const tabs = { tower: { tab: 'tower' }, standard: { tab: 'overall', fields: State.DEFAULT_FIELDS },
    withLeague: { tab: 'overall', fields: State.MODES } };
  for (const [key, tower] of Object.entries({
    current: grades.tower, smooth: { o: variants.smooth }, gentle: { o: variants.gentle },
  })) {
    const stats = summary[key] = {};
    for (const [tab, state] of Object.entries(tabs)) {
      const ranked = App.rankIndices(scores, controlState, { ...grades, tower }, state);
      const shifts = ranked.map(({ index, score }, i) => {
        const entry = rows[index];
        entry[key] ??= {};
        entry[key][tab] = { rank: i + 1, score };
        return Math.abs(entry.current[tab].rank - i - 1);
      }).sort((a, b) => a - b);
      const mid = Math.floor(shifts.length / 2);
      const mean = ranked.reduce((sum, row) => sum + row.score, 0) / ranked.length;
      stats[tab] = {
        common: ranked.slice(0, 20).filter(({ index }) => rows[index].current[tab].rank <= 20).length,
        medianShift: (shifts[mid] + shifts[shifts.length - 1 - mid]) / 2,
        moved50: shifts.filter(n => n >= 50).length,
        sd: Math.sqrt(ranked.reduce((sum, row) => sum + (row.score - mean) ** 2, 0) / ranked.length),
      };
    }
  }
  return { rows: rows.filter(row => row.current), summary };
}

function measure({ data, scores, previous }, board) {
  const full = board === 'full';
  const view = full ? scores.full : scores;
  const rules = createRules(data);
  const pool = evaluatePool(data, rules, roster(data, scores, full), towerPool(data, rules, 140), view.tower);
  const result = overall(scores, controlGrades(view), {
    smooth: pool.smooth, gentle: gentle(pool.shifted),
  });
  const frozen = new Map(previous[board].tower.rows.map(row => [row.id, row]));
  assert.equal(result.rows.length, frozen.size);
  for (const row of result.rows) {
    for (const key of ['current', 'smooth']) assert.deepEqual(row[key].tower, frozen.get(row.id)[key]);
  }
  return result;
}

if (require.main === module) {
  const study = readStudy(process.argv[2]);
  const report = { meta: study.scores.meta, baseline: measure(study, 'baseline'), full: measure(study, 'full') };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}
module.exports = { gentle, overall };

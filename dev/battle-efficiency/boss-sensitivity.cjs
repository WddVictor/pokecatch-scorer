// Offline sensitivity analysis only. The three incremental adjustments are proxies,
// not a replacement for the scorer or a simulation of the cooldown state machine.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { battleInputs, withoutSleep } = require('./boss-study.cjs');
const { scoreBosses } = require('../../lib/score-bosses.cjs');
const { createRules } = require('../../lib/rules.cjs');
const { normalizeScores } = require('../../lib/normalize.cjs');
const { meanGrades, scoreFromGrades } = require('../../docs/state.js');

const variants = ['base', 'rage', 'rage+phys', 'rage+phys+fallback'];

function probe(stage, current, alternate, hp, physical, settings) {
  const { offense, defense, lock, burst, share } = current;
  const extra = Math.max(0, lock - alternate.lock);
  if (!stage || !extra) return { offense, defense };
  // burst already includes the team's hits per rage cycle in the exported constants.
  const incoming = hp / defense - extra * settings.burst * burst;
  const bonus = stage >= 2 && physical ? extra * share * (1 / settings.defenseFactor - 1) : 0;
  const fallback = stage >= 3 ? Math.min(1 - extra, extra * settings.cooldownRatio) : 0;
  return { offense: offense + bonus + fallback * (alternate.offense - offense),
    defense: incoming > 0 ? hp / incoming : Infinity };
}

function unpack(tuple) {
  return { share: tuple[1], offense: tuple[4], burst: tuple[10], defense: tuple[11], lock: tuple[14] };
}

function metrics(rows) {
  const avg = f => rows.reduce((n, r) => n + f(r), 0) / rows.length;
  return { n: rows.length, mae: avg(r => Math.abs(r.simulated - r.value)),
    bias: avg(r => r.simulated - r.value), higher: rows.filter(r => r.simulated > r.value).length,
    improved: rows.filter(r => Math.abs(r.simulated - r.value) < Math.abs(r.delta) - 1e-7).length,
    oMAE: avg(r => Math.abs(r.simOffense - r.o)), dMAE: avg(r => Math.abs(r.simDefense - r.d)) };
}

function sensitivity(results) {
  const { data, scores, mons } = battleInputs();
  assert.deepEqual(scores.meta, results.meta);
  const rules = createRules(data);
  const hp = mons.map(mon => rules.statsOf(mon).hp);
  const off = mons.map(mon => withoutSleep(mon, data.moves));
  const sleepers = mons.map((mon, i) => off[i].moves.length !== mon.moves.length);
  const base = scoreBosses(data, rules, { candidates: mons }).bosses;
  const alternate = scoreBosses(data, rules, { candidates: off }).bosses;
  const { statusResist, bossStatus, statusFx } = data.constants;
  const fade = bossStatus.FADE.sleep;
  const lengths = Array.from({ length: statusResist.EDGE_LANDS }, (_, n) => fade[Math.min(n, fade.length - 1)]);
  const settings = { burst: scores.constants.burstMult, defenseFactor: statusFx.STAT.sleep[1],
    cooldownRatio: (bossStatus.LOCK_CD + 1) * lengths.length / lengths.reduce((a, b) => a + b) };
  const report = { meta: scores.meta, seeds: results.seeds };
  for (const [stage, variant] of variants.entries()) {
    const grades = base.map((boss, j) => {
      const raw = boss.x.map((tuple, i) => probe(stage, unpack(tuple), unpack(alternate[j].x[i]),
        hp[i], data.moves[tuple[0]]?.category === 'physical', settings));
      const norm = normalizeScores(raw);
      // Reproduce published per-matchup rounding before aggregating across Bosses.
      const rounded = key => norm[key].map(x => Math.round(x * 10) / 10);
      return { o: rounded('o'), d: rounded('d') };
    });
    const means = meanGrades(grades);
    const values = mons.flatMap((m, i) => m.ranked ? [{ id: m.id, sleep: sleepers[i],
      value: scoreFromGrades(means, i), o: means.o[i], d: means.d[i] }] : []);
    report[variant] = {};
    for (const scenario of ['mixed', 'advantage']) {
      const ref = results[scenario].rows;
      assert.equal(ref.length, values.length);
      const joined = values.map((row, i) => {
        assert.equal(row.id, ref[i].id);
        if (!stage) assert.ok(Math.abs(row.value - ref[i].current) < 1e-8);
        return { ...row, ...ref[i] };
      });
      report[variant][scenario] = { all: metrics(joined), sleep: metrics(joined.filter(r => r.sleep)),
        rest: metrics(joined.filter(r => !r.sleep)) };
    }
    report[variant].rows = values.filter(r => r.sleep);
  }
  return report;
}

if (require.main === module) {
  const results = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  console.log(JSON.stringify(sensitivity(results), null, 2));
}
module.exports = { probe, sensitivity };

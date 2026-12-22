// Paired Tower validation for the taste scan. Scores only select the pairs to test.
const assert = require('node:assert/strict');
const { extractLiteral } = require('../../lib/client-ast.cjs');
const { createRules, maxBuildCandidate } = require('../../lib/rules.cjs');
const { prepareTowerOpponents } = require('../../lib/score-tower.cjs');
const { readStudy, studyFloors } = require('./replay.cjs');
const { gain } = require('./tastes.cjs');
const { sample, summarize } = require('./duel.cjs');
const { DEFAULT_FIELDS, MODE_WEIGHTS } = require('../../docs/state.js');

const { data, scores, clientSource, previous: scan } = readStudy(process.argv[2]);
assert.deepEqual(scan.fields, DEFAULT_FIELDS);
assert.deepEqual(scan.weights, MODE_WEIGHTS);
const { constants } = data;
constants.critChance = extractLiteral(clientSource, 'CRIT_CHANCE:');
constants.critMult = extractLiteral(clientSource, 'CRIT_MULT:');
constants.stallRounds = extractLiteral(clientSource, 'STALL_ROUNDS:');
const rules = createRules(data);
const seeds = [383, 727, 1051], runs = 64;
const pool = scan.rows.filter(r => r.visible && gain(r.picks.dominant) > gain(r.picks.current));
const cases = [];
for (const floor of studyFloors(scores)) {
  const opponents = prepareTowerOpponents(data, rules, floor);
  for (const scale of [constants.enemyDamage.trainer, 1]) {
    const rows = pool.map(({ id, name, picks }) => {
      const mon = data.pokemon.find(p => p.id === id);
      assert.ok(mon);
      function run(taste) {
        const candidate = maxBuildCandidate(mon, taste);
        const samples = sample(data, rules, candidate, opponents, scale, seeds, runs);
        return { ...summarize(samples), seeds: samples.map(s => s.win) };
      }
      return {
        id, name, gain: gain(picks.dominant) - gain(picks.current),
        old: run(picks.current), candidate: run(picks.dominant),
      };
    });
    cases.push({ floor, scale, opponents: opponents.length, rows });
  }
}
process.stdout.write(JSON.stringify({ meta: scan.meta, seeds, runs, cases }) + '\n');

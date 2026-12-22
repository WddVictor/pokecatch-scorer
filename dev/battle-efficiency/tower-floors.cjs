const assert = require('node:assert/strict');
const { extractLiteral } = require('../../lib/client-ast.cjs');
const { createRules } = require('../../lib/rules.cjs');
const { prepareTowerOpponents, scoreTower } = require('../../lib/score-tower.cjs');
const App = require('../../docs/app.js');
const State = require('../../docs/state.js');
const { sample, summarize, spearman } = require('./duel.cjs');
const { readInputs, roster } = require('./replay.cjs');

function compareFloor(ranking, wins, finalists, limit = 20) {
  const outcomes = ranking.map(({ id }) => {
    assert.ok(wins.has(id), 'Missing win rate for ' + id);
    return wins.get(id);
  });
  const selected = ranking.slice(0, limit).map(({ id }) => {
    assert.ok(finalists.has(id), 'Missing finalist samples for ' + id);
    return finalists.get(id);
  });
  return {
    rho: spearman(ranking.map(row => row.score), outcomes),
    ...summarize(selected.flat()),
    bySeed: selected[0].map((_, i) => summarize(selected.map(row => row[i])).win),
  };
}

function study() {
  const { data, scores, names, clientSource } = readInputs();
  const { constants } = data;
  constants.critChance = extractLiteral(clientSource, 'CRIT_CHANCE:');
  constants.critMult = extractLiteral(clientSource, 'CRIT_MULT:');
  constants.stallRounds = extractLiteral(clientSource, 'STALL_ROUNDS:');
  const rules = createRules(data);
  const candidates = roster(data, scores);
  const byId = new Map(candidates.map(mon => [mon.id, mon]));
  const floors = [140, 160, 180, 200];
  const limit = 20;
  const rankings = {};
  const finalistIds = new Set();
  for (const floor of floors) {
    const tower = scoreTower(data, rules, { candidates, floor, gradesOnly: true });
    const efficiency = tower.grades.efficiency.map(value => Math.round(value * 10) / 10);
    if (floor === scores.tower.floor) assert.deepEqual(efficiency, scores.tower.efficiency);
    const rows = App.rankIndices(scores, State, { tower: { efficiency } }, { tab: 'tower' });
    rankings[floor] = rows.map(({ index, score }) => {
      const { id } = candidates[index];
      return { id, name: names[id], score, cost: tower.costs[index] };
    });
    for (const row of rankings[floor].slice(0, limit)) finalistIds.add(row.id);
  }

  // Use the same opponents and random streams for every lineup on a given floor.
  const all = { seeds: [4523, 5683, 8971], runs: 8 };
  const top = { seeds: [383, 727, 1051], runs: 64 };
  const scale = constants.enemyDamage.trainer;
  const trials = {};
  for (const floor of [...floors, 220]) {
    const opponents = prepareTowerOpponents(data, rules, floor);
    const fight = (id, config) => sample(data, rules, byId.get(id), opponents, scale, config.seeds, config.runs);
    const wins = new Map(rankings[140].map(({ id }) => [id, summarize(fight(id, all)).win]));
    const finalists = new Map([...finalistIds].map(id => [id, fight(id, top)]));
    const comparison = {};
    for (const source of floors) comparison[source] = compareFloor(rankings[source], wins, finalists, limit);
    trials[floor] = {
      opponents: opponents.length, comparison,
      wins: Object.fromEntries(wins),
      finalists: Object.fromEntries([...finalists].map(([id, samples]) => [id, summarize(samples)])),
    };
  }
  return { meta: scores.meta, scale, all, top, limit, rankings, trials };
}

if (require.main === module) process.stdout.write(JSON.stringify(study()) + '\n');
module.exports = { compareFloor };

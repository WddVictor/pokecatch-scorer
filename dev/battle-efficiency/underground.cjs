// Underground validation outside the ranking pipeline.
const assert = require('node:assert/strict');
const { createRules } = require('../../lib/rules.cjs');
const {
  UNDERGROUND_PRECOMPUTED, evaluateBiomeScoring, prepareBiomeContext,
} = require('../../lib/score-underground.cjs');
const { buildRunPlan, buildUndergroundTeams, simulateDepth } = require('../../lib/teams.cjs');
const { readStudy, roster, prepareRoutes, summarizePool } = require('./replay.cjs');

const seeds = [101, 211, 307];

function depths(team, bands, plan) {
  const n = plan.floorCount;
  // Offsets are absolute indices into extraWilds, so keep the original extraWilds array.
  return Array.from({ length: plan.runCount }, (_, run) => {
    const start = run * n;
    const end = start + n;
    return simulateDepth(team, bands, {
      ...plan, runCount: 1,
      wilds: plan.wilds.subarray(start, end),
      camps: plan.camps.subarray(start, end),
      guards: plan.guards.subarray(start, end),
      extraWildOffsets: plan.extraWildOffsets?.subarray(start, end + 1),
    });
  });
}

function stats(values) {
  const average = values.reduce((sum, x) => sum + x, 0) / values.length;
  const p10 = [...values].sort((a, b) => a - b)[Math.ceil(values.length / 10) - 1];
  return { average, p10 };
}

function search(data, rules, candidates, published) {
  const current = {}, mean = {};
  for (const biome of data.biomes) {
    const { byScore, baseCosts, weights } = evaluateBiomeScoring(data, rules, biome, { candidates });
    const { cost } = summarizePool(baseCosts, weights);
    // Use unrounded efficiency order, with the existing roster-index tie break.
    const order = [...byScore].sort((i, j) => cost[i] - cost[j] || i - j);
    current[biome.id] = { byScore, baseCosts };
    mean[biome.id] = { byScore: order, baseCosts };
  }
  const run = precomputed => buildUndergroundTeams(data, rules, {
    candidates, [UNDERGROUND_PRECOMPUTED]: precomputed,
  });
  const original = run(current);
  for (const { id, best, teams } of published) assert.deepEqual(original[id], { best, teams });
  return { original, changed: run(mean) };
}

function validate({ data, scores, previous }, board) {
  const rules = createRules(data);
  const full = board === 'full';
  const candidates = roster(data, scores, full);
  const indices = new Map(candidates.map((mon, i) => [mon.id, i]));
  const { original, changed } = search(data, rules, candidates, (full ? scores.full : scores).biomes);
  const results = {};
  for (const biome of data.biomes) {
    const id = biome.id;
    const teams = {};
    for (const [label, row] of Object.entries(previous[board].teams[id])) {
      teams[label] = row.ids.map(key => indices.get(key));
    }
    for (const [key, group] of Object.entries({ original, changed })) {
      const { best, teams: [a, b] } = group[id];
      teams[key + 'Best'] = best;
      teams[key + 'A'] = a;
      teams[key + 'B'] = b;
    }
    const context = prepareBiomeContext(data, biome);
    const { bands, routeOptions } = prepareRoutes(data, rules, candidates, context, teams);
    const samples = new Map();
    for (const seed of seeds) {
      const plan = buildRunPlan({ ...routeOptions, seed });
      for (const key of new Set(Object.values(teams).map(team => team.join(',')))) {
        const team = key.split(',').map(Number);
        const runs = depths(team, bands, plan);
        assert.equal(stats(runs).average, simulateDepth(team, bands, plan));
        if (!samples.has(key)) samples.set(key, []);
        samples.get(key).push(runs);
      }
    }
    results[id] = {};
    for (const [label, team] of Object.entries(teams)) {
      const runs = samples.get(team.join(','));
      results[id][label] = {
        ids: team.map(i => candidates[i].id), ...stats(runs.flat()), bySeed: runs.map(stats),
      };
    }
  }
  return results;
}

if (require.main === module) {
  const study = readStudy(process.argv[2]);
  const report = { meta: study.scores.meta, seeds, runsPerSeed: 2000 };
  for (const board of ['baseline', 'full']) report[board] = validate(study, board);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}
module.exports = { depths, stats };

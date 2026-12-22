// Offline study. The published scorers never import this file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const App = require('../../docs/app.js');
const State = require('../../docs/state.js');
const { CLIENT_PACK_LOCALES } = require('../../docs/i18n.js');
const { readScoreBundle } = require('../../scripts/score-assets.cjs');
const { createGameData } = require('../../lib/game-data.cjs');
const { createRules, maxBuildCandidate } = require('../../lib/rules.cjs');
const { normalize, meanGrades } = require('../../lib/normalize.cjs');
const { prepareTowerOpponents } = require('../../lib/score-tower.cjs');
const {
  MEAN_ROLL, evaluateBiomeScoring, prepareBiomeContext, scalePokemon,
} = require('../../lib/score-underground.cjs');
const {
  bandMidpoint, buildRunPlan, createTeamLegality, floorOpponentMultiplier, simulateDepth,
} = require('../../lib/teams.cjs');

const round = n => Math.round(n * 10) / 10;

// Freeze the v0.6.3 control so newer site rankings can still be checked against it.
const controlState = {
  ...State,
  overallScore(grades, fields, index) {
    const scores = fields.map(mode => State.modeScore(grades[mode], index)).filter(Number.isFinite);
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : undefined;
  },
};

function controlGrades(view) {
  const { o, d, s } = view.tower;
  return { ...App.buildModeGrades(view, State), tower: { o, d, s } };
}

function summarizePool(rows, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(total - 1) < 1e-9 && weights.every(w => w >= 0));
  const cost = [], shifted = [], coverage = [];
  for (const row of rows) {
    assert.equal(row.length, weights.length);
    let sum = 0, logSum = 0, underOne = 0;
    for (let j = 0; j < row.length; j++) {
      const c = row[j], w = weights[j] / total;
      assert.ok(Number.isFinite(c) && c >= 0);
      sum += w * c;
      logSum += w * Math.log1p(c);
      if (c < 1) underOne += w;
    }
    cost.push(sum);
    shifted.push(Math.expm1(logSum));
    coverage.push(underOne);
  }
  // Invert only after pooling. A lone free fight must not yield 200.
  const grades = values => normalize(values.map(c => 1 / c)).map(round);
  return { cost, shifted, coverage, mean: grades(cost), smooth: grades(shifted) };
}

function combinePools(pools) {
  return Object.fromEntries(['cost', 'coverage', 'mean', 'smooth'].map(key =>
    [key, meanGrades(pools.map(pool => pool[key]))]));
}

function towerPool(data, rules, floor) {
  const opponents = prepareTowerOpponents(data, rules, floor);
  return {
    opponents, weights: opponents.map(o => o.weight),
    settings: { maxRounds: data.constants.maxRounds, foeDamage: 1 },
  };
}

function towerDuration(data, selected, floor) {
  const limit = data.constants.maxRounds;
  // One extra diagnostic step disambiguates a KO on the last turn from a timeout.
  // No additional turn is credited to the score or included in the measured time.
  const rules = createRules({ ...data, constants: { ...data.constants, maxRounds: limit + 1 } });
  const opponents = prepareTowerOpponents(data, rules, floor);
  let turns = 0, timeout = 0;
  for (const candidate of selected) {
    for (const { mon, hp, weight } of opponents) {
      const best = rules.bestAttack(candidate, mon, { attackerCandidate: true, defenderCandidate: false });
      const rates = rules.statusRates(candidate, mon, best, 1);
      const rounds = rules.roundsToKo(MEAN_ROLL * best.dealt / hp, rates);
      const { lost } = rules.statusTaken(mon, candidate);
      turns += weight * Math.min(rounds, limit) / (1 - lost);
      if (rounds > limit) timeout += weight;
    }
  }
  return { turns: turns / selected.length, timeout: timeout / selected.length };
}

function evaluatePool(data, rules, candidates, context, published) {
  // The Underground helper accepts an explicit opponent pool. Keep the Tower
  // opponent stats, weights and incoming damage, and reuse the HP cost rows.
  const { baseCosts, normalized } = evaluateBiomeScoring(data, rules, {}, { candidates }, context);
  if (published) {
    for (const key of ['o', 'd']) assert.deepEqual(normalized[key].map(round), published[key]);
  }
  return summarizePool(baseCosts, context.weights);
}

function compare(pokemon, mode, current, base, stress, limit = 20) {
  const variants = { current };
  if (mode === 'tower') {
    variants.weighted = { o: current.o.map((o, i) => (2 * o + 2 * current.d[i] + current.s[i]) / 5) };
  }
  variants.mean = { o: base.mean };
  variants.smooth = { o: base.smooth };
  const summary = {};
  const entries = pokemon.map(({ id }, i) => ({
    id, cost: base.cost[i], coverage: base.coverage[i],
    stressCost: stress.cost[i], stressCoverage: stress.coverage[i],
  }));
  for (const [key, grades] of Object.entries(variants)) {
    const ranked = App.rankIndices({ pokemon }, State, { [mode]: grades }, { tab: mode });
    ranked.forEach(({ index, score }, i) => {
      entries[index][key] = { rank: i + 1, score };
    });
    const top = ranked.slice(0, limit).map(({ index }) => entries[index]);
    const shifts = ranked.map(({ index }, i) => Math.abs(entries[index].current.rank - i - 1))
      .sort((a, b) => a - b);
    const medianShift = (shifts[Math.floor(shifts.length / 2)] + shifts[Math.floor((shifts.length - 1) / 2)]) / 2;
    const average = field => top.reduce((sum, row) => sum + row[field], 0) / top.length;
    summary[key] = {
      common: top.filter(row => row.current.rank <= limit).length, medianShift,
      cost: average('cost'), coverage: average('coverage'),
      stressCost: average('stressCost'), stressCoverage: average('stressCoverage'),
    };
  }
  return { summary, rows: entries.filter(row => row.current) };
}

function pickTrio(data, grades) {
  const { legalTeam } = createTeamLegality(data);
  const team = [];
  for (const { index } of App.rankIndices(data, State, { biomes: grades }, { tab: 'biomes' })) {
    if (legalTeam([...team, index])) team.push(index);
    if (team.length === 3) return team;
  }
  throw new Error('No legal trio');
}

function scaledPool(context, floor) {
  const scale = floorOpponentMultiplier(floor, context.settings.underground);
  const opponents = context.opponents.map(o => ({ ...o, mon: scalePokemon(o.mon, scale) }));
  return { ...context, opponents };
}

function substitutions(data, current, alternative) {
  const { legalTeam } = createTeamLegality(data);
  const swaps = [];
  for (const from of current.filter(i => !alternative.includes(i))) {
    for (const to of alternative.filter(i => !current.includes(i))) {
      const swapped = current.map(i => i === from ? to : i);
      if (legalTeam(swapped)) swaps.push(swapped);
    }
  }
  return swaps;
}

function compareTeams(data, rules, candidates, context, current, base) {
  const teams = {
    current: pickTrio(data, current),
    mean: pickTrio(data, { o: base.mean }),
    smooth: pickTrio(data, { o: base.smooth }),
  };
  if (context.id === 'ancient') {
    const swaps = substitutions(data, teams.current, teams.mean);
    swaps.forEach((team, i) => { teams['swap' + (i + 1)] = team; });
  }
  const { bands, routeOptions } = prepareRoutes(data, rules, candidates, context, teams);
  const results = {};
  for (const seed of [17, 29, 43]) {
    const plan = buildRunPlan({ ...routeOptions, seed });
    for (const [key, team] of Object.entries(teams)) {
      results[key] ??= { ids: team.map(i => candidates[i].id), cleared: [] };
      results[key].cleared.push(simulateDepth(team, bands, plan));
    }
  }
  return results;
}

function prepareRoutes(data, rules, candidates, context, teams) {
  const { underground, guardEvery } = context.settings;
  const startFloor = 100, endFloor = Math.min(500, underground.FLOORS), bandSize = 50;
  const members = [...new Set(Object.values(teams).flat())];
  const selected = members.map(i => candidates[i]);
  const bands = [];
  for (let floor = startFloor; floor <= endFloor; floor += bandSize) {
    const midpoint = bandMidpoint(bands.length, startFloor, endFloor, bandSize);
    const pool = scaledPool(context, midpoint);
    // Only HP costs are used here. All team selections are already frozen.
    const { baseCosts } = evaluateBiomeScoring(data, rules, {}, { candidates: selected }, pool);
    bands.push(Object.fromEntries(members.map((id, i) => [id, baseCosts[i]])));
  }
  const routeOptions = {
    rules, runs: 2000, startFloor, endFloor, bandSize, guardEvery,
    wildCount: context.wild.length, guardCount: context.guards.length,
    camp: underground.CAMP, extraFights: underground.EXTRA_FIGHTS,
  };
  return { bands, routeOptions };
}

function roster(data, scores) {
  return data.pokemon.map((mon, i) => maxBuildCandidate(mon, scores.pokemon[i].taste));
}

function studyFloors(scores) {
  const floor = scores.tower.floor;
  assert.ok(!scores.full && Number.isSafeInteger(floor) && floor > 0,
    'Use the matching scorer revision for an archived ranking snapshot');
  return [floor, floor + 20];
}

function replay(data, scores) {
  const rules = createRules(data);
  const [baseFloor, stressFloor] = studyFloors(scores);
  const candidates = roster(data, scores);
  const grades = controlGrades(scores);
  const tower = floor => evaluatePool(data, rules, candidates, towerPool(data, rules, floor),
    floor === baseFloor ? scores.tower : null);
  const teams = {};
  const underground = floor => combinePools(data.biomes.map((biome, i) => {
    const context = prepareBiomeContext(data, biome);
    assert.equal(scores.biomes[i].id, biome.id);
    if (floor) return evaluatePool(data, rules, candidates, scaledPool(context, floor));
    const base = evaluatePool(data, rules, candidates, context, scores.biomes[i]);
    teams[biome.id] = compareTeams(data, rules, candidates, context, scores.biomes[i], base);
    return base;
  }));
  const rankedTower = compare(scores.pokemon, 'tower', grades.tower, tower(baseFloor), tower(stressFloor));
  const byId = new Map(candidates.map(mon => [mon.id, mon]));
  for (const [key, summary] of Object.entries(rankedTower.summary)) {
    const selected = rankedTower.rows.filter(row => row[key].rank <= 20).map(row => byId.get(row.id));
    summary['time' + baseFloor] = towerDuration(data, selected, baseFloor);
    summary['time' + stressFloor] = towerDuration(data, selected, stressFloor);
  }
  return {
    tower: rankedTower,
    underground: compare(scores.pokemon, 'biomes', grades.biomes, underground(), underground(250)),
    teams,
  };
}

function readInputs() {
  const root = path.resolve(__dirname, '../..');
  const read = file => fs.readFileSync(path.join(root, 'dev/local', file), 'utf8');
  const { scores, locales } = readScoreBundle(path.join(root, 'docs/scores.js'));
  studyFloors(scores);
  const clientSource = read('bundle-app.js');
  const data = createGameData({
    clientSource,
    localeSources: Object.fromEntries(CLIENT_PACK_LOCALES.map(code => [code, read('lang-' + code + '.js')])),
  });
  assert.equal(data.meta.clientSha, scores.meta.clientSha, 'Client and score snapshot differ');
  assert.deepEqual(data.meta.packs, scores.meta.packs);
  assert.deepEqual(data.pokemon.map(p => p.id), scores.pokemon.map(p => p.id));
  const names = Object.fromEntries(scores.pokemon.map((p, i) => [p.id, locales['zh-Hans'].names.pokemon[i]]));
  return { clientSource, data, scores, names };
}

function readStudy(file) {
  const inputs = readInputs();
  const previous = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(previous.meta, inputs.scores.meta, 'Rebuild the study with matching inputs');
  return { ...inputs, previous };
}

function main() {
  const { data, scores, names } = readInputs();
  const report = { meta: scores.meta, names, full: replay(data, scores) };
  process.stdout.write(JSON.stringify(report) + '\n');
}

if (require.main === module) main();
module.exports = {
  summarizePool, combinePools, towerPool, evaluatePool, compare, pickTrio, substitutions, towerDuration,
  readInputs, readStudy, roster, prepareRoutes, studyFloors,
  controlState, controlGrades,
};

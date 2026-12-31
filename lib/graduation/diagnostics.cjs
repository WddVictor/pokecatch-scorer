'use strict';
const { scoreBosses } = require('../score-bosses.cjs');
const { evaluateBiomeScoring } = require('../score-underground.cjs');
const { scoreTower } = require('../score-tower.cjs');
const { scoreLeague } = require('../score-league.cjs');
const { maxBuildCandidate } = require('../rules.cjs');
const { createTeamLegality } = require('../teams.cjs');
const { meanGrades } = require('../normalize.cjs');

function chooseReferenceTeams(evaluations, samples, legalTeam) {
  const ordered = samples.map(list => list.toSorted((a, b) => b.depth - a.depth));
  const used = new Set();
  const result = evaluations.map((evaluation, index) => {
    const best = ordered[index][0]?.team;
    if (!best || !legalTeam(best, 3)) throw new Error('Missing legal reference for ' + evaluation.id);
    return { best, teams: [] };
  });
  // Use a fixed biome order. Each group contains one team for every biome.
  for (let group = 0; group < 2; group++) {
    evaluations.forEach(({ id, byScore }, index) => {
      let team = ordered[index].find(row => row.team.every(member => !used.has(member)))?.team;
      if (!team) {
        // The sampled teams can all overlap an earlier biome. Fill from the
        // same biome's single-match estimates using the existing legality rules.
        team = [];
        for (const member of byScore) {
          if (!used.has(member) && legalTeam([...team, member], null)) team.push(member);
          if (team.length === 3) break;
        }
      }
      if (!legalTeam(team, 3)) throw new Error('Unable to assign a legal reference for ' + id);
      team.forEach(member => used.add(member));
      result[index].teams.push(team);
    });
  }
  return result;
}

function undergroundDiagnostics(data, rules, model, options) {
  const position = new Map(model.base.map((index, i) => [index, i]));
  const samples = model.undergroundReferences.map(list => list.map(({ team, depth }) => ({
    team: team.map(index => position.get(index)), depth,
  })));
  const { legalTeam } = createTeamLegality(data);
  const evaluations = data.biomes.map(biome => evaluateBiomeScoring(data, rules, biome, options));
  const references = chooseReferenceTeams(evaluations, samples, legalTeam);
  const biomes = evaluations.map(({ id, wildCount, guards, normalized, tuples }, i) => ({
    id,
    opponents: wildCount,
    guards,
    grades: { o: normalized.o, d: normalized.d },
    med: normalized.med,
    x: tuples,
    ...references[i],
  }));
  const mean = key => biomes.length ? biomes.reduce((sum, biome) => sum + biome.med[key], 0) / biomes.length : 0;
  return {
    biomes,
    grades: { o: meanGrades(biomes.map(biome => biome.grades.o)), d: meanGrades(biomes.map(biome => biome.grades.d)) },
    med: { o: mean('o'), d: mean('d') },
    teams: Object.fromEntries(biomes.map(({ id }, i) => [id, references[i]])),
  };
}

// Auxiliary attack/defence readouts still use the original single-opponent model.
// Work on one candidate per ranking slot, then scatter back to stable dex indices.
// Only Underground's team search uses a shared candidate/opponent index space.
function expand(scores, base, forms) {
  if (forms.length < 2) return;
  const toDex = (i) => base[i];
  const positions = [];
  base.forEach((i, j) => {
    positions[i] = j;
  });
  for (const i of forms) positions[i] = positions[forms[0]];
  const scatter = (list) => positions.map((j) => list[j]);
  const { bosses, underground, tower, league } = scores;
  for (const biome of underground.biomes) {
    biome.guards = biome.guards.map(toDex);
    biome.best = biome.best.map(toDex);
    biome.teams = biome.teams.map((team) => team.map(toDex));
    underground.teams[biome.id] = { best: biome.best, teams: biome.teams };
    for (const row of biome.x) {
      for (const opponent of [...row[2], ...row[3]]) opponent[0] = toDex(opponent[0]);
    }
  }
  tower.costs = scatter(tower.costs);
  for (const entry of [
    bosses,
    ...bosses.bosses,
    underground,
    ...underground.biomes,
    tower,
    league,
    ...league.trainers,
  ]) {
    for (const field of Object.keys(entry.grades)) entry.grades[field] = scatter(entry.grades[field]);
    if (entry.x) entry.x = scatter(entry.x);
  }
}

function diagnostics(data, rules, model, options) {
  const { tastes, base, forms } = model;
  const pokemon = base.map((i) => data.pokemon[i]);
  const candidates = base.map((i) => maxBuildCandidate(data.pokemon[i], tastes[i]));
  if (forms.slice(1).some((i) => data.pokemon[i].underground)) {
    throw Error('Underground opponents now include plates. Recheck the team pool.');
  }
  const scores = {
    bosses: scoreBosses(data, rules, { candidates }),
    underground: undergroundDiagnostics({ ...data, pokemon }, rules, model, { ...options.underground, candidates }),
    tower: scoreTower(data, rules, { ...options.tower, candidates }),
    league: scoreLeague(data, rules, { candidates }),
  };
  expand(scores, base, forms);
  return scores;
}

module.exports = { diagnostics, expand, chooseReferenceTeams };

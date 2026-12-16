const { availableParallelism } = require('node:os');
const { competitionRanks, meanGrades, scoreFromGrades } = require('./normalize.cjs');
const { TASTE_STATS } = require('./rules.cjs');
const { scoreBosses } = require('./score-bosses.cjs');
const { scoreTower } = require('./score-tower.cjs');
const { evaluateBiomeScoring, prepareBiomeContext } = require('./score-underground.cjs');
const { scoreLeague } = require('./score-league.cjs');
const { findTasteStrengths } = require('./taste-strengths.cjs');

function modeScores(candidates, modes) {
  return Object.fromEntries(Object.entries(modes).map(([mode, grades]) => [
    mode, candidates.map((_, index) => scoreFromGrades(grades, index)),
  ]));
}

function meanBiomeGrades(grades) {
  return {
    o: meanGrades(grades.map(({ o }) => o)),
    d: meanGrades(grades.map(({ d }) => d)),
  };
}

function createTasteContext(gameData, rules, baseline, { underground, tower }) {
  const candidates = gameData.pokemon.map((mon) => ({ ...mon, rank: 5, taste: null }));
  const options = { candidates, gradesOnly: true };
  const bossReference = scoreBosses(gameData, rules, options);
  const towerReference = scoreTower(gameData, rules, { ...tower, ...options });
  const leagueReference = baseline?.league ?? scoreLeague(gameData, rules, options);
  const biomeReferences = (gameData.biomes || []).map((biome) => {
    const context = prepareBiomeContext(gameData, biome, underground);
    const { normalized } = evaluateBiomeScoring(gameData, rules, biome, options, context);
    return { biome, context, normalized };
  });
  const bossMedians = bossReference.bosses.map((boss) => boss.med);
  const leagueMedians = leagueReference.trainers.map((trainer) => trainer.med);
  const neutral = modeScores(candidates, {
    ...(bossMedians.length > 0 && { bosses: bossReference.grades }),
    ...(biomeReferences.length > 0 && {
      biomes: meanBiomeGrades(biomeReferences.map(({ normalized }) => normalized)),
    }),
    tower: towerReference.grades,
    ...(leagueMedians.length > 0 && { league: leagueReference.grades }),
  });
  const biomes = biomeReferences.map(({ biome, context, normalized }) => ({
    biome, context, median: normalized.med,
  }));
  return { candidates, bossMedians, towerMedian: towerReference.med, biomes, leagueMedians, neutral, floor: tower?.floor };
}

function evaluateTaste(gameData, rules, context, taste) {
  const { bossMedians, towerMedian, biomes, leagueMedians, floor } = context;
  const candidates = context.candidates.map((mon) => ({ ...mon, taste }));
  const options = { candidates, gradesOnly: true };
  // Each flavor uses the same opponents and R5 neutral medians.
  const modes = {
    tower: scoreTower(gameData, rules, { ...options, floor, referenceMedians: towerMedian }).grades,
  };
  if (bossMedians.length) {
    modes.bosses = scoreBosses(gameData, rules, { ...options, referenceMedians: bossMedians }).grades;
  }
  if (biomes.length) {
    modes.biomes = meanBiomeGrades(biomes.map(({ biome, context: biomeContext, median }) => (
      evaluateBiomeScoring(gameData, rules, biome, { ...options, referenceMedians: median }, biomeContext).normalized
    )));
  }
  if (leagueMedians.length) {
    modes.league = scoreLeague(gameData, rules, { ...options, referenceMedians: leagueMedians }).grades;
  }
  return modeScores(candidates, modes);
}

function findStrongestModes(neutralScores) {
  const modes = Object.entries(neutralScores);
  const strongestModes = (modes[0]?.[1] ?? []).map(() => []);
  const bestRanks = strongestModes.map(() => Infinity);
  for (const [mode, scores] of modes) {
    competitionRanks(scores).forEach((rank, index) => {
      if (rank < bestRanks[index]) {
        bestRanks[index] = rank;
        strongestModes[index] = [mode];
      } else if (rank === bestRanks[index]) {
        strongestModes[index].push(mode);
      }
    });
  }
  return strongestModes;
}

function pickTaste(choices, strongestModes, strengths) {
  let best = null;
  let bestWorst = -Infinity;
  let bestStrongest = -Infinity;
  let bestMean = -Infinity;
  for (const choice of choices) {
    if (strengths && !Object.hasOwn(strengths, choice.up)) continue;
    const deltas = Object.values(choice.deltas);
    // Treat all nonnegative worst results alike, then compare the strongest modes.
    const worst = Math.min(0, ...deltas);
    if (worst < bestWorst) continue;
    const strongest = Math.max(...strongestModes.map((mode) => choice.deltas[mode]));
    const mean = deltas.reduce((sum, value) => sum + value, 0) / deltas.length;
    if (worst > bestWorst || strongest > bestStrongest || (strongest === bestStrongest && mean > bestMean)) {
      best = choice;
      bestWorst = worst;
      bestStrongest = strongest;
      bestMean = mean;
    }
  }
  return best;
}

function scoreTastes(gameData, rules, baseline, options = {}) {
  const context = createTasteContext(gameData, rules, baseline, options);
  const tastes = [];
  for (const up of TASTE_STATS) {
    for (const down of TASTE_STATS) {
      if (up !== down) tastes.push({ up, down });
    }
  }
  const workerCount = options.parallel && context.candidates.length >= 100
    ? Math.min(8, availableParallelism(), tastes.length)
    : 1;
  const scores = workerCount > 1
    ? require('./taste-workers.cjs').evaluateInWorkers(gameData, context, tastes, workerCount)
    : tastes.map((taste) => evaluateTaste(gameData, rules, context, taste));
  const neutralModes = Object.entries(context.neutral);
  const strongestModes = findStrongestModes(context.neutral);
  const strengths = findTasteStrengths(gameData, rules, context.candidates, context.floor);
  return strengths.map((profile, index) => {
    const choices = tastes.map((taste, variant) => ({
      ...taste,
      deltas: Object.fromEntries(neutralModes.map(([mode, neutral]) => [
        mode, scores[variant][mode][index] - neutral[index],
      ])),
    }));
    const best = pickTaste(choices, strongestModes[index], profile);
    return { ...best, strengthRank: profile[best.up] };
  });
}

module.exports = { evaluateTaste, findStrongestModes, pickTaste, scoreTastes };

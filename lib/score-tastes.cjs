const { availableParallelism } = require('node:os');
const { meanGrades, scoreFromGrades } = require('./normalize.cjs');
const { TASTE_STATS } = require('./rules.cjs');
const { scoreBosses } = require('./score-bosses.cjs');
const { scoreTower } = require('./score-tower.cjs');
const { evaluateBiomeScoring, prepareBiomeContext } = require('./score-underground.cjs');
const { scoreLeague } = require('./score-league.cjs');
const publishedTastes = require('./published-tastes.json');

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
  const candidates = context.candidates.map((mon) => ({ ...mon, taste }));
  return evaluateCandidates(gameData, rules, context, candidates);
}

function evaluateCandidates(gameData, rules, context, candidates) {
  const { bossMedians, towerMedian, biomes, leagueMedians, floor } = context;
  const options = { candidates, gradesOnly: true };
  // All candidates use the same opponents and R5 neutral medians.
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

function pickTaste(choices) {
  let best = null;
  let bestWorst = -Infinity;
  let bestMean = -Infinity;
  for (const choice of choices) {
    const deltas = Object.values(choice.deltas);
    // All combinations that hold every mode compete on their mean gain.
    const worst = Math.min(0, ...deltas);
    const mean = deltas.reduce((sum, value) => sum + value, 0) / deltas.length;
    if (worst > bestWorst || (worst === bestWorst && mean > bestMean)) {
      best = choice;
      bestWorst = worst;
      bestMean = mean;
    }
  }
  return best;
}

function scoreTastes(gameData, rules, baseline, options = {}) {
  const context = createTasteContext(gameData, rules, baseline, options);
  const neutralModes = Object.entries(context.neutral);
  const published = context.candidates.map(({ id }) => publishedTastes[id]);
  const withDeltas = (taste, scores, index) => ({
    ...taste,
    deltas: Object.fromEntries(neutralModes.map(([mode, neutral]) => [
      mode, scores[mode][index] - neutral[index],
    ])),
  });
  if (published.every(Boolean)) {
    const candidates = context.candidates.map((mon, index) => ({ ...mon, taste: published[index] }));
    const scores = evaluateCandidates(gameData, rules, context, candidates);
    return published.map((taste, index) => withDeltas(taste, scores, index));
  }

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
  return published.map((taste, index) => {
    if (taste) {
      const variant = tastes.findIndex(({ up, down }) => up === taste.up && down === taste.down);
      return withDeltas(taste, scores[variant], index);
    }
    return pickTaste(tastes.map((pair, variant) => withDeltas(pair, scores[variant], index)));
  });
}

module.exports = { evaluateTaste, pickTaste, scoreTastes };

const { availableParallelism } = require('node:os');
const { meanGrades, scoreFromGrades } = require('./normalize.cjs');
const { TASTE_STATS, maxBuildCandidate } = require('./rules.cjs');
const { scoreBosses } = require('./score-bosses.cjs');
const { scoreTower } = require('./score-tower.cjs');
const { evaluateBiomeScoring, prepareBiomeContext } = require('./score-underground.cjs');
const { scoreLeague } = require('./score-league.cjs');
const { MODE_WEIGHTS } = require('../docs/state.js');
const history = require('./published-tastes.json');

const MAX_WEIGHTED_LOSS = 0.25;
const MAX_MODE_LOSS = 1;
const MIN_SPECIALTY_GAIN = 0.25;
const SCORE_TOLERANCE = 1e-12;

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

function createTasteContext(gameData, rules, { underground, tower } = {}) {
  const candidates = gameData.pokemon.map((mon) => maxBuildCandidate(mon));
  const options = { candidates, gradesOnly: true };
  const bossReference = scoreBosses(gameData, rules, options);
  const towerReference = scoreTower(gameData, rules, { ...tower, ...options });
  const leagueReference = scoreLeague(gameData, rules, options);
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
  return { candidates, bossMedians, towerMedian: towerReference.med, biomes, leagueMedians, neutral, floor: towerReference.floor };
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

function strongestTasteModes(forms, neutral) {
  const publicIndices = forms.flatMap(({ ranked }, index) => ranked !== false ? [index] : []);
  const strongest = forms.map(() => null);
  const bestRanks = forms.map(() => Infinity);
  for (const [mode, scores] of Object.entries(neutral)) {
    const ordered = publicIndices.toSorted((a, b) => scores[b] - scores[a]);
    let rank = 0;
    for (const [position, index] of ordered.entries()) {
      if (scores[index] !== scores[ordered[position - 1]]) rank = position + 1;
      if (rank < bestRanks[index]) {
        strongest[index] = mode;
        bestRanks[index] = rank;
      } else if (rank === bestRanks[index]) {
        strongest[index] = null;
      }
    }
  }
  return strongest;
}

function recommendTaste(choices, strongestMode, published) {
  const modes = Object.keys(choices[0].deltas);
  const weight = modes.reduce((sum, mode) => sum + MODE_WEIGHTS[mode], 0);
  const rated = choices.map(({ up, down, deltas }) => ({
    up,
    down,
    deltas,
    worst: Math.min(0, ...Object.values(deltas)),
    weightedSum: modes.reduce((sum, mode) => sum + deltas[mode] * MODE_WEIGHTS[mode], 0),
    published: up === published?.up && down === published?.down,
  }));
  // Stable sorting leaves enumeration order as the last tie-break.
  rated.sort((a, b) => b.worst - a.worst || b.weightedSum - a.weightedSum || b.published - a.published);
  const base = rated[0];
  let chosen = base;

  if (base.worst === 0) {
    const maxWeightedLoss = (MAX_WEIGHTED_LOSS + SCORE_TOLERANCE) * weight;
    // Gains and gaps within the tolerance of the minimum count as meeting it.
    const minSpecialtyGain = MIN_SPECIALTY_GAIN - SCORE_TOLERANCE;
    const eligible = rated.filter((choice) => (
      choice.worst === 0
      && base.weightedSum - choice.weightedSum <= maxWeightedLoss
      && modes.every((mode) => base.deltas[mode] - choice.deltas[mode] <= MAX_MODE_LOSS + SCORE_TOLERANCE)
    ));
    if (strongestMode) {
      const specialty = eligible.reduce((best, choice) => (
        choice.deltas[strongestMode] > best.deltas[strongestMode] ? choice : best
      ));
      if (specialty.deltas[strongestMode] - base.deltas[strongestMode] >= minSpecialtyGain) {
        chosen = specialty;
      }
    }
    const prior = eligible.find((choice) => choice.published);
    if (prior && (!strongestMode || chosen.deltas[strongestMode] - prior.deltas[strongestMode] < minSpecialtyGain)) {
      chosen = prior;
    }
  }

  const { up, down, deltas, weightedSum } = chosen;
  const bestByMode = {};
  const gaps = {};
  for (const mode of modes) {
    // Compare all pairs. Keep the recommendation if it ties for first.
    const best = rated.reduce((winner, choice) => (
      choice.deltas[mode] > winner.deltas[mode] ? choice : winner
    ), chosen);
    const delta = best.deltas[mode];
    bestByMode[mode] = { up: best.up, down: best.down, delta };
    gaps[mode] = deltas[mode] - delta;
  }
  return { up, down, deltas, gaps, overall: weightedSum / weight, bestByMode };
}

function scoreTastes(gameData, rules, options = {}) {
  const publishedTastes = options.publishedTastes ?? history.pairs;
  const context = createTasteContext(gameData, rules, options);
  const neutralModes = Object.entries(context.neutral);
  const strongest = strongestTasteModes(context.candidates, context.neutral);
  const withDeltas = (taste, scores, index) => ({
    ...taste,
    deltas: Object.fromEntries(neutralModes.map(([mode, neutral]) => [
      mode, scores[mode][index] - neutral[index],
    ])),
  });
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
  return context.candidates.map(({ id }, index) => recommendTaste(
    tastes.map((pair, variant) => withDeltas(pair, scores[variant], index)),
    strongest[index],
    publishedTastes[id],
  ));
}

module.exports = { createTasteContext, evaluateTaste, pickTaste, recommendTaste, scoreTastes, strongestTasteModes };

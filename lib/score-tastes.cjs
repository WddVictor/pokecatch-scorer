const { meanGrades, scoreFromGrades } = require('./normalize.cjs');
const { TASTE_STATS } = require('./rules.cjs');
const { scoreBosses } = require('./score-bosses.cjs');
const { scoreTower } = require('./score-tower.cjs');
const { evaluateBiomeScoring, prepareBiomeContext } = require('./score-underground.cjs');

function createTasteContext(gameData, baseline, options = {}) {
  const { underground, tower } = options;
  const bossMedians = baseline.bosses.bosses.map((boss) => boss.med);
  const biomes = (gameData.biomes || []).map((biome, index) => ({
    biome,
    context: prepareBiomeContext(gameData, biome, underground),
    med: baseline.underground.biomes[index].med,
  }));
  const baselineModes = [baseline.tower.grades];
  if (bossMedians.length) baselineModes.push(baseline.bosses.grades);
  if (biomes.length) baselineModes.push(baseline.underground.grades);

  const neutral = gameData.pokemon.map((_, index) => (
    baselineModes.reduce((sum, grades) => sum + scoreFromGrades(grades, index), 0) / baselineModes.length
  ));
  return { baseline, bossMedians, biomes, neutral, underground, tower };
}

function evaluateTaste(gameData, rules, context, taste) {
  const {
    baseline,
    bossMedians,
    biomes,
    underground,
    tower,
  } = context;
  const candidates = gameData.pokemon.map((mon) => ({ ...mon, taste }));
  const options = { candidates, gradesOnly: true };

  // Reuse the unmodified roster's opponents and medians for every taste.
  const modes = [scoreTower(gameData, rules, {
    ...tower, ...options, referenceMedians: baseline.tower.med,
  }).grades];
  if (bossMedians.length) {
    modes.push(scoreBosses(gameData, rules, {
      ...options, referenceMedians: bossMedians,
    }).grades);
  }
  if (biomes.length) {
    const grades = biomes.map(({ biome, context: biomeContext, med }) => evaluateBiomeScoring(
      gameData, rules, biome, { ...underground, ...options, referenceMedians: med }, biomeContext,
    ).normalized);
    modes.push({
      o: meanGrades(grades.map(({ o }) => o)),
      d: meanGrades(grades.map(({ d }) => d)),
    });
  }

  return gameData.pokemon.map((_, index) => (
    modes.reduce((sum, grades) => sum + scoreFromGrades(grades, index), 0) / modes.length
  ));
}

function recordBest(best, scores, neutral, makeTaste) {
  neutral.forEach((value, index) => {
    const delta = scores[index] - value;
    if (!best[index] || delta > best[index].delta) {
      best[index] = { ...makeTaste(), delta };
    }
  });
}

function scoreTastes(gameData, rules, baseline, options = {}) {
  const context = createTasteContext(gameData, baseline, options);
  const best = context.neutral.map(() => null);
  for (const up of TASTE_STATS) {
    for (const down of TASTE_STATS) {
      if (up === down) continue;
      const scores = evaluateTaste(gameData, rules, context, { up, down });
      recordBest(best, scores, context.neutral, () => ({ up, down }));
    }
  }
  return best;
}

function combinations(values, count) {
  if (count <= 0) return [[]];
  const result = [];
  const chosen = [];
  function visit(start) {
    if (chosen.length === count) {
      result.push(chosen.slice());
      return;
    }
    const remainingNeeded = count - chosen.length;
    for (let index = start; index <= values.length - remainingNeeded; index += 1) {
      chosen.push(values[index]);
      visit(index + 1);
      chosen.pop();
    }
  }
  visit(0);
  return result;
}

function scoreMaxTastes(gameData, rules, baseline, options = {}) {
  const context = createTasteContext(gameData, baseline, options);
  const configured = Number(gameData?.constants?.tastes?.RAISED);
  const raised = Number.isFinite(configured) && configured >= 1
    ? Math.min(TASTE_STATS.length - 1, Math.trunc(configured))
    : 2;
  const best = context.neutral.map(() => null);
  for (const down of TASTE_STATS) {
    const liked = TASTE_STATS.filter((stat) => stat !== down);
    for (const ups of combinations(liked, raised)) {
      const scores = evaluateTaste(gameData, rules, context, { ups, down });
      recordBest(best, scores, context.neutral, () => ({ ups: [...ups], down }));
    }
  }
  return best;
}

module.exports = { scoreMaxTastes, scoreTastes };

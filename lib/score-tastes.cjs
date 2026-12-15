const { meanGrades, scoreFromGrades } = require('./normalize.cjs');
const { TASTE_STATS } = require('./rules.cjs');
const { scoreBosses } = require('./score-bosses.cjs');
const { scoreTower } = require('./score-tower.cjs');
const { evaluateBiomeScoring, prepareBiomeContext } = require('./score-underground.cjs');

function scoreTastes(gameData, rules, baseline, { underground, tower }) {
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
  const best = neutral.map(() => null);
  for (const up of TASTE_STATS) {
    for (const down of TASTE_STATS) {
      if (up === down) continue;
      const taste = { up, down };
      const candidates = gameData.pokemon.map((mon) => ({ ...mon, taste }));
      const options = { candidates, gradesOnly: true };

      // Reuse the unmodified roster's opponents and medians for every pair.
      const modes = [scoreTower(gameData, rules, {
        ...tower, ...options, referenceMedians: baseline.tower.med,
      }).grades];
      if (bossMedians.length) {
        modes.push(scoreBosses(gameData, rules, {
          ...options, referenceMedians: bossMedians,
        }).grades);
      }
      if (biomes.length) {
        const grades = biomes.map(({ biome, context, med }) => evaluateBiomeScoring(
          gameData, rules, biome, { ...underground, ...options, referenceMedians: med }, context,
        ).normalized);
        modes.push({ o: meanGrades(grades.map(({ o }) => o)), d: meanGrades(grades.map(({ d }) => d)) });
      }

      neutral.forEach((value, index) => {
        const score = modes.reduce((sum, grades) => sum + scoreFromGrades(grades, index), 0) / modes.length;
        const delta = score - value;
        if (!best[index] || delta > best[index].delta) best[index] = { up, down, delta };
      });
    }
  }
  return best;
}

module.exports = { scoreTastes };

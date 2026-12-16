const { competitionRanks } = require('./normalize.cjs');
const { TASTE_STATS } = require('./rules.cjs');
const { initiative, prepareTowerOpponents } = require('./score-tower.cjs');

const MIN_INITIATIVE_GAIN = 0.01;
const CLOSE_RANK_SHARE = 0.1;

function profileStrengths(candidate, opponents, rules) {
  const { hp, def, spd, spe } = rules.statsOf(candidate);
  const boostedSpeed = rules.statsOf({ ...candidate, taste: { up: 'spe' } }).spe;
  const strengths = { atk: 0, def: hp * def, spa: 0, spd: hp * spd, spe: 0 };
  let initiativeGain = 0;

  for (const opponent of opponents) {
    const best = rules.bestAttack(candidate, opponent.mon, { defenderCandidate: false });
    if (best.move && opponent.hp > 0) {
      const stat = best.move.category === 'physical' ? 'atk' : 'spa';
      strengths[stat] += opponent.weight * best.dealt / opponent.hp;
    }
    const first = initiative(spe, opponent.speed);
    strengths.spe += opponent.weight * first;
    initiativeGain += opponent.weight * (initiative(boostedSpeed, opponent.speed) - first);
  }
  return { strengths, initiativeGain };
}

function findTasteStrengths(gameData, rules, candidates, floor) {
  if (candidates.length === 0) return [];
  const opponents = prepareTowerOpponents(gameData, rules, floor);
  const profiles = candidates.map((candidate) => profileStrengths(candidate, opponents, rules));
  const statRanks = TASTE_STATS.map((stat) => [stat, competitionRanks(profiles.map(({ strengths }) => strengths[stat]))]);
  const closeRankDistance = candidates.length * CLOSE_RANK_SHARE;

  return profiles.map(({ initiativeGain }, index) => {
    const rankedStats = statRanks
      .filter(([stat]) => stat !== 'spe' || initiativeGain + Number.EPSILON >= MIN_INITIATIVE_GAIN)
      .map(([stat, ranks]) => [stat, ranks[index]])
      .sort((left, right) => left[1] - right[1]);
    const bestRank = rankedStats[0][1];
    const cutoff = Math.min(bestRank + closeRankDistance, rankedStats[1][1]);
    return Object.fromEntries(rankedStats.filter(([, rank]) => rank <= cutoff));
  });
}

module.exports = { findTasteStrengths };

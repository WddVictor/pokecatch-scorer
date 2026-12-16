const {
  meanGrades,
  normalize,
  rosterMedian,
} = require('./normalize.cjs');
const { scalePokemon } = require('./score-underground.cjs');

const DEFAULT_TEAM_SIZE = 6;
const DEFAULT_RANK_MAX = 5;
const DEFAULT_RANK_STAT = 1.15;
const DEFAULT_GYM_HP_MULT = 1.3;
const DEFAULT_GYM_DAMAGE = 1.3;
const DEFAULT_GYM_TEAM_EXP = 0.7;
const DEFAULT_ELITE_RESIST = 0.6;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function positiveOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function scaleHpOnly(mon, scale) {
  if (!mon || scale === 1) return mon;
  const scaled = scalePokemon(mon, scale);
  return { ...mon, stats: { ...mon.stats, hp: scaled.stats.hp } };
}

function scoreLeague(gameData = {}, rules, { candidates, gradesOnly, referenceMedians } = {}) {
  if (!rules) throw new TypeError('rules is required');
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const roster = candidates ?? pokemon;
  const league = Array.isArray(gameData.league) ? gameData.league : [];
  const indexById = new Map();
  for (let index = 0; index < pokemon.length; index += 1) {
    if (pokemon[index]?.id != null) indexById.set(Number(pokemon[index].id), index);
  }

  const rankStat = positiveOr(constants.rankStat, DEFAULT_RANK_STAT);
  const rankMax = Math.max(0, Math.trunc(finiteOr(constants.rankMax, DEFAULT_RANK_MAX)));
  const rankScale = rankStat ** rankMax;
  const gymHpMult = positiveOr(constants.gymHpMult, DEFAULT_GYM_HP_MULT);
  const gymDamage = finiteOr(constants.gymDamage, DEFAULT_GYM_DAMAGE);
  const gymTeamExp = finiteOr(constants.gymTeamExp, DEFAULT_GYM_TEAM_EXP);
  const teamSizeBase = positiveOr(constants.teamSize, DEFAULT_TEAM_SIZE);
  const eliteResist = finiteOr(
    constants.elite?.RESIST?.['5'] ?? constants.elite?.RESIST?.[5],
    DEFAULT_ELITE_RESIST,
  );

  const trainers = league.map((trainer, trainerIndex) => {
    if (!Array.isArray(trainer?.team) || trainer.team.length === 0) {
      throw new Error(`League trainer ${trainer?.leaderKey ?? 'unknown'} has no team`);
    }
    const teamIndices = trainer.team.map((pokemonId) => {
      const index = indexById.get(Number(pokemonId));
      if (index === undefined) {
        throw new Error(`Unknown league Pokémon ${pokemonId}`);
      }
      return index;
    });
    const teamSize = teamIndices.length;
    const hpScale = gymHpMult
      * positiveOr(trainer.power, 1)
      * (Math.max(1, teamSizeBase / teamSize) ** gymTeamExp);
    const opponents = teamIndices.map((index) => {
      const ranked = scalePokemon(pokemon[index], rankScale);
      return scaleHpOnly(ranked, hpScale);
    });
    const foeDamage = gymDamage * positiveOr(trainer.power, 1);
    const raw = new Array(roster.length);
    const detailRows = gradesOnly ? null : new Array(roster.length);

    for (let candidateIndex = 0; candidateIndex < roster.length; candidateIndex += 1) {
      const results = rules.chapterTime(roster[candidateIndex], opponents, {
        foeDamage,
        resist: eliteResist,
      });
      const costs = results.map((entry) => Number(entry?.[1]));
      const hasPositiveCost = costs.some((cost) => cost > 0);
      const totalCost = costs.reduce((sum, cost) => sum + cost, 0);
      raw[candidateIndex] = hasPositiveCost ? 1 / totalCost : Infinity;
      if (detailRows) {
        const actions = results.reduce((sum, entry) => sum + Number(entry?.[0]), 0);
        detailRows[candidateIndex] = [actions, costs];
      }
    }

    const median = referenceMedians?.[trainerIndex]?.o ?? rosterMedian(raw);
    return {
      region: trainer.region,
      leaderKey: trainer.leaderKey,
      names: trainer.names,
      type: trainer.type,
      champion: trainer.champion,
      team: teamIndices,
      power: trainer.power,
      grades: { o: normalize(raw, median) },
      med: { o: median },
      ...(detailRows && { x: detailRows }),
    };
  });

  return {
    trainers,
    grades: {
      o: meanGrades(trainers.map((trainer) => trainer.grades.o)),
    },
    med: {
      o: trainers.length > 0
        ? trainers.reduce((sum, trainer) => sum + trainer.med.o, 0) / trainers.length
        : 0,
    },
  };
}

module.exports = { scoreLeague };

const { geomean, normalize, normalizeScores, rosterMedian } = require('./normalize.cjs');
const { MEAN_ROLL, scalePokemon, initiative, encounterCost } = require('./score-underground.cjs');

const DEFAULT_FLOOR = 200;
const DEFAULT_BOSS_EVERY = 10;
const DEFAULT_BOSS_TOP = 8;
const DEFAULT_SIZE = 3;
const DEFAULT_RANK_MAX = 5;
const DEFAULT_RANK_STAT = 1.15;
const DEFAULT_OVER_PT = 0.1;
const DEFAULT_MAX_ROUNDS = 200;
const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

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

function statTotal(stats) {
  if (!isPlainObject(stats)) return 0;
  return STAT_KEYS.reduce((sum, key) => sum + finiteOr(stats[key], 0), 0);
}

function towerStatMult(floor = DEFAULT_FLOOR, tower = {}) {
  const config = isPlainObject(tower) ? tower : {};
  const requestedFloor = finiteOr(floor, DEFAULT_FLOOR);
  const curve = (Array.isArray(config.rankCurve) ? config.rankCurve : [])
    .filter((row) => (
      Array.isArray(row)
      && row.length >= 2
      && Number.isFinite(Number(row[0]))
      && Number.isFinite(Number(row[1]))
    ))
    .map((row) => [Number(row[0]), Number(row[1])])
    .sort((left, right) => left[0] - right[0]);

  let points = 0;
  if (curve.length >= 2 && requestedFloor > curve[0][0]) {
    let segment = null;
    for (let index = 0; index < curve.length - 1; index += 1) {
      if (curve[index + 1][0] >= requestedFloor) {
        segment = [curve[index], curve[index + 1]];
        break;
      }
    }
    if (!segment) segment = [curve[curve.length - 2], curve[curve.length - 1]];
    const [start, end] = segment;
    const span = end[0] - start[0];
    const interpolated = span === 0
      ? start[1]
      : start[1] + ((requestedFloor - start[0]) * (end[1] - start[1])) / span;
    points = Math.max(0, Math.trunc(interpolated));
  }

  const size = Math.max(1, Math.trunc(positiveOr(config.size, DEFAULT_SIZE)));
  const rankMax = Math.max(0, Math.trunc(finiteOr(config.rankMax, DEFAULT_RANK_MAX)));
  const rankStat = positiveOr(config.rankStat, DEFAULT_RANK_STAT);
  const overPt = finiteOr(config.overPt ?? config.OVER_PT, DEFAULT_OVER_PT);
  const used = Math.min(points, size * rankMax);
  let rankTotal = 0;
  for (let index = 0; index < size; index += 1) {
    const rank = Math.floor(used / size) + (index < used % size ? 1 : 0);
    rankTotal += rankStat ** rank;
  }
  const overshoot = 1 + overPt * Math.max(0, points - size * rankMax);
  return (rankTotal / size) * overshoot;
}

function buildTowerPool(gameData = {}) {
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const tower = isPlainObject(gameData.tower) ? gameData.tower : {};
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const typeChart = isPlainObject(constants.typeChart) ? constants.typeChart : {};
  const types = Object.keys(typeChart);
  if (types.length < 2) {
    throw new Error('Tower requires at least two types in constants.typeChart');
  }

  const eligible = [];
  for (let index = 0; index < pokemon.length; index += 1) {
    const mon = pokemon[index];
    if (!mon || mon.tower !== true) continue;
    eligible.push({
      globalIndex: index,
      mon,
      total: statTotal(mon.stats),
    });
  }
  if (eligible.length === 0) {
    throw new Error('No eligible Tower opponents');
  }

  const pairs = [];
  for (let left = 0; left < types.length; left += 1) {
    for (let right = left + 1; right < types.length; right += 1) {
      pairs.push([types[left], types[right]]);
    }
  }
  const pairCount = pairs.length;
  const bossEvery = positiveOr(tower.bossEvery, DEFAULT_BOSS_EVERY);
  const bossTop = Math.max(0, Math.trunc(finiteOr(tower.bossTop, DEFAULT_BOSS_TOP)));
  const bossShare = 1 / bossEvery;
  const weights = new Map(eligible.map((entry) => [entry.globalIndex, 0]));

  for (const [firstType, secondType] of pairs) {
    const pool = eligible.filter((entry) => (
      Array.isArray(entry.mon.types)
      && entry.mon.types.some((type) => type === firstType || type === secondType)
    ));
    if (pool.length === 0) continue;

    const bosses = [...pool]
      .sort((left, right) => right.total - left.total)
      .slice(0, bossTop);
    const baseShare = (1 - bossShare) / pool.length / pairCount;
    for (const entry of pool) {
      weights.set(entry.globalIndex, weights.get(entry.globalIndex) + baseShare);
    }
    if (bosses.length > 0) {
      const extraShare = bossShare / bosses.length / pairCount;
      for (const entry of bosses) {
        weights.set(entry.globalIndex, weights.get(entry.globalIndex) + extraShare);
      }
    }
  }

  const opponents = eligible.filter((entry) => weights.get(entry.globalIndex) > 0);
  let opponentWeights = opponents.map((entry) => weights.get(entry.globalIndex));
  const totalWeight = opponentWeights.reduce((sum, weight) => sum + weight, 0);
  if (!(totalWeight > 0)) {
    throw new Error('No Tower opponent weights available');
  }
  if (Math.abs(totalWeight - 1) > 1e-12) {
    opponentWeights = opponentWeights.map((weight) => weight / totalWeight);
  }
  return { opponents, weights: opponentWeights };
}

function topThree(entries) {
  entries.sort((left, right) => (
    (right[1] - left[1]) || (left[2] - right[2])
  ));
  return entries.slice(0, 3).map(([globalIndex, value]) => [globalIndex, value, false]);
}

function prepareTowerOpponents(gameData, rules, floor) {
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const tower = isPlainObject(gameData.tower) ? gameData.tower : {};
  const config = {
    ...tower,
    rankMax: tower.rankMax ?? constants.rankMax,
    rankStat: tower.rankStat ?? constants.rankStat,
    overPt: tower.overPt ?? constants.tower?.OVER_PT,
  };
  const statMult = towerStatMult(finiteOr(floor, DEFAULT_FLOOR), config);
  const { opponents, weights } = buildTowerPool(gameData);
  return opponents.map((entry, index) => {
    const mon = scalePokemon(entry.mon, statMult);
    return {
      globalIndex: entry.globalIndex,
      mon,
      weight: weights[index],
      hp: rules.battleHp(mon, { candidate: false }),
      speed: rules.statsOf(mon, { candidate: false }).spe,
    };
  });
}

function scoreTower(gameData = {}, rules, options = {}) {
  if (!rules) throw new TypeError('rules is required');
  const input = isPlainObject(options) ? options : {};
  const maxRounds = Math.max(1, Math.trunc(positiveOr(gameData.constants?.maxRounds, DEFAULT_MAX_ROUNDS)));
  const pokemon = input.candidates ?? (Array.isArray(gameData.pokemon) ? gameData.pokemon : []);
  const withDetails = !input.gradesOnly;
  const floor = finiteOr(input.floor, DEFAULT_FLOOR);
  const opponents = prepareTowerOpponents(gameData, rules, floor);
  const weights = opponents.map((opponent) => opponent.weight);
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  const costs = new Array(pokemon.length);
  const rawScores = new Array(pokemon.length);
  const detailTuples = new Array(pokemon.length);

  for (let candidateIndex = 0; candidateIndex < pokemon.length; candidateIndex += 1) {
    const candidate = pokemon[candidateIndex];
    const battleHp = rules.battleHp(candidate, { candidate: true });
    const candidateHp = rules.statsOf(candidate, { candidate: true }).hp;
    const candidateSpeed = rules.statsOf(candidate, { candidate: true }).spe;
    const roundsValues = new Array(opponents.length);
    const incomingValues = new Array(opponents.length);
    const slowest = withDetails ? new Array(opponents.length) : null;
    const hardest = withDetails ? new Array(opponents.length) : null;
    const costliest = withDetails ? new Array(opponents.length) : null;
    let logCost = 0;
    let speed = 0;

    for (let opponentIndex = 0; opponentIndex < opponents.length; opponentIndex += 1) {
      const opponent = opponents[opponentIndex];
      const best = rules.bestAttack(candidate, opponent.mon, {
        attackerCandidate: true,
        defenderCandidate: false,
      });
      const rates = rules.statusRates(candidate, opponent.mon, best, 1);
      const hitShare = opponent.hp > 0 ? (MEAN_ROLL * best.dealt) / opponent.hp : 0;
      const rawRounds = rules.roundsToKo(hitShare, rates);
      const rounds = Math.max(1, Math.min(finiteOr(rawRounds, maxRounds), maxRounds));
      roundsValues[opponentIndex] = rounds;

      const taken = rules.statusTaken(opponent.mon, candidate);
      const lost = Math.min(0.95, Math.max(0, finiteOr(taken?.lost, 0)));
      const hit = Math.max(0, finiteOr(taken?.hit, 0));
      const status = Math.max(0, finiteOr(taken?.status, 0));
      const incoming = (hit + status) / (1 - lost);
      incomingValues[opponentIndex] = incoming;
      const first = initiative(candidateSpeed, opponent.speed);
      const cost = encounterCost({ rounds, lost, first, hit, status, battleHp, foeDamage: 1 });
      logCost += (opponent.weight / totalWeight) * Math.log1p(cost);

      if (withDetails) {
        slowest[opponentIndex] = [opponent.globalIndex, rounds, opponentIndex];
        hardest[opponentIndex] = [opponent.globalIndex, incoming, opponentIndex];
        costliest[opponentIndex] = [opponent.globalIndex, cost, opponentIndex];
      }
      speed += opponent.weight * first;
    }

    // Pool before inversion so one free encounter cannot saturate the score.
    costs[candidateIndex] = Math.expm1(logCost);
    const roundsMean = geomean(roundsValues, weights);
    const incomingMean = geomean(incomingValues, weights);
    const offense = roundsMean > 0 && Number.isFinite(roundsMean) ? 1 / roundsMean : 0;
    const defense = incomingMean > 0 && Number.isFinite(incomingMean)
      ? candidateHp / incomingMean
      : Infinity;

    rawScores[candidateIndex] = { offense, defense, speed };
    if (!withDetails) continue;
    detailTuples[candidateIndex] = [
      roundsMean,
      incomingMean,
      topThree(slowest),
      topThree(hardest),
      speed,
      topThree(costliest),
    ];
  }

  const normalized = normalizeScores(rawScores, input.referenceMedians);
  const efficiency = costs.map(cost => 1 / cost);
  const median = input.referenceMedians?.efficiency ?? rosterMedian(efficiency);
  return {
    floor,
    opponents: opponents.length,
    costs,
    grades: {
      efficiency: normalize(efficiency, median),
      o: normalized.o,
      d: normalized.d,
      s: normalized.s,
    },
    med: { ...normalized.med, efficiency: median },
    x: detailTuples,
  };
}

module.exports = {
  scoreTower,
  buildTowerPool,
  towerStatMult,
  initiative,
  prepareTowerOpponents,
};

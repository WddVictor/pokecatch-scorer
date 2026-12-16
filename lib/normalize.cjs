const K = Math.log2(3);
const GRADE_DECIMALS = 12;
const GRADE_SCALE = 10 ** GRADE_DECIMALS;

function roundGrade(value) {
  return Math.round(value * GRADE_SCALE) / GRADE_SCALE;
}

function isPositiveFinite(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function rawScore(value) {
  if (value === Infinity) return Infinity;
  return isPositiveFinite(value) ? value : 0;
}

function rosterMedian(values) {
  if (!Array.isArray(values)) return 0;
  const sorted = values.filter(isPositiveFinite).sort((left, right) => left - right);
  if (sorted.length === 0) return 0;
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function normalize(values, median = rosterMedian(values)) {
  if (!Array.isArray(values)) return [];
  const medianPower = median > 0 ? Math.pow(median, K) : 0;

  return values.map((value) => {
    if (value === Infinity) return 200;
    if (!isPositiveFinite(value) || !(median > 0)) return 0;
    const powered = Math.pow(value, K);
    return roundGrade((200 * powered) / (powered + medianPower));
  });
}

function normalizeScores(scores, referenceMedians = {}) {
  if (!Array.isArray(scores) || scores.length === 0) {
    return { o: [], d: [], med: { o: 0, d: 0 } };
  }

  const offense = scores.map((score) => rawScore(score?.offense));
  const defense = scores.map((score) => rawScore(score?.defense));
  const hasSpeed = scores.some((score) => (
    score != null
    && Object.hasOwn(score, 'speed')
    && score.speed !== undefined
  ));

  const med = {
    o: referenceMedians.o ?? rosterMedian(offense),
    d: referenceMedians.d ?? rosterMedian(defense),
  };
  const result = { o: normalize(offense, med.o), d: normalize(defense, med.d) };
  if (hasSpeed) {
    const speed = scores.map((score) => rawScore(score?.speed));
    med.s = referenceMedians.s ?? rosterMedian(speed);
    result.s = normalize(speed, med.s);
  }

  result.med = med;
  return result;
}

function geomean(values, weights) {
  if (!Array.isArray(values) || values.length === 0) return 0;

  let weightedLogs = 0;
  let totalWeight = 0;
  for (let index = 0; index < values.length; index += 1) {
    const weight = weights == null ? 1 : Number(weights[index]);
    if (!Number.isFinite(weight) || weight <= 0) continue;

    const value = values[index];
    if (value === 0) return 0;
    if (!isPositiveFinite(value)) return value === Infinity ? Infinity : 0;

    weightedLogs += weight * Math.log(value);
    totalWeight += weight;
  }

  if (totalWeight <= 0) return 0;
  return Math.exp(weightedLogs / totalWeight);
}

function meanGrades(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const width = entries.reduce(
    (max, entry) => (Array.isArray(entry) ? Math.max(max, entry.length) : max),
    0,
  );
  if (width === 0) return [];

  const totals = Array(width).fill(0);
  const counts = Array(width).fill(0);
  for (const entry of entries) {
    if (!Array.isArray(entry)) continue;
    for (let index = 0; index < entry.length; index += 1) {
      const value = entry[index];
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      totals[index] += value;
      counts[index] += 1;
    }
  }

  return totals.map((total, index) => (counts[index] > 0 ? total / counts[index] : 0));
}

function scoreFromGrades(grades, index) {
  if (!grades || index == null) return 0;
  const values = [];
  for (const key of ['o', 'd', 's']) {
    const entry = grades[key];
    const value = Array.isArray(entry) ? entry[index] : undefined;
    if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
  }
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function competitionRanks(scores) {
  const byScore = new Map();
  [...scores].sort((left, right) => right - left).forEach((score, index) => {
    if (!byScore.has(score)) byScore.set(score, index + 1);
  });
  return scores.map((score) => byScore.get(score));
}

module.exports = {
  competitionRanks,
  rosterMedian,
  normalize,
  normalizeScores,
  geomean,
  meanGrades,
  scoreFromGrades,
};

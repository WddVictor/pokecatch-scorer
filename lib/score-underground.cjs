const { geomean, meanGrades, normalizeScores } = require('./normalize.cjs');

const MEAN_ROLL = 0.925 * (1 + (1 / 24) * 0.5);
const DEFAULT_GUARD_MULT = 2;
const DEFAULT_GUARD_EVERY = 10;
const DEFAULT_TEAM_SIZE = 3;
const DEFAULT_MAX_ROUNDS = 200;
const DEFAULT_FOE_DAMAGE = 0.9;
const UNDERGROUND_PRECOMPUTED = Symbol('undergroundPrecomputed');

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

function hasTypeOverlap(monTypes, biomeTypes) {
  if (!Array.isArray(monTypes) || !Array.isArray(biomeTypes)) return false;
  const types = new Set(monTypes.map((type) => String(type).toLowerCase()));
  return biomeTypes.some((type) => types.has(String(type).toLowerCase()));
}

// rules.statsOf computes level-100 stats as 2*base + 110 (HP) and 2*base + 5
// (others). Scaling the base values this way makes statsOf produce the desired
// scaled level-100 stats without changing rules.cjs.
function scaleBaseStats(stats = {}, scale = 1) {
  const factor = positiveOr(scale, 1);
  const hp = finiteOr(stats.hp, 0);
  const atk = finiteOr(stats.atk, 0);
  const def = finiteOr(stats.def, 0);
  const spa = finiteOr(stats.spa, 0);
  const spd = finiteOr(stats.spd, 0);
  const spe = finiteOr(stats.spe, 0);
  const hpBase = (factor * (2 * hp + 110) - 110) / 2;
  const other = (value) => (factor * (2 * value + 5) - 5) / 2;
  return {
    hp: hpBase,
    atk: other(atk),
    def: other(def),
    spa: other(spa),
    spd: other(spd),
    spe: other(spe),
  };
}

function scalePokemon(mon, scale = 1) {
  if (!mon || scale === 1) return mon;
  return { ...mon, stats: scaleBaseStats(mon.stats, scale) };
}

function resolveUndergroundSettings(gameData = {}, options = {}) {
  const input = isPlainObject(options) ? options : {};
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const underground = isPlainObject(constants.underground) ? constants.underground : {};
  const enemyDamage = isPlainObject(constants.enemyDamage) ? constants.enemyDamage : {};
  return {
    underground,
    guardMult: positiveOr(
      input.guardMult ?? underground.GUARD_MULT,
      DEFAULT_GUARD_MULT,
    ),
    guardEvery: Math.max(
      1,
      Math.trunc(finiteOr(input.guardEvery ?? underground.GUARD_EVERY, DEFAULT_GUARD_EVERY)),
    ),
    teamSize: Math.max(
      1,
      Math.trunc(positiveOr(input.teamSize ?? underground.TEAM, DEFAULT_TEAM_SIZE)),
    ),
    maxRounds: Math.max(
      1,
      Math.trunc(positiveOr(input.maxRounds ?? constants.maxRounds, DEFAULT_MAX_ROUNDS)),
    ),
    foeDamage: finiteOr(
      input.foeDamage ?? enemyDamage.trainer,
      DEFAULT_FOE_DAMAGE,
    ),
  };
}

function prepareBiomeContext(gameData = {}, biome = {}, options = {}) {
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const biomeTypes = Array.isArray(biome.types) ? biome.types : [];
  const settings = resolveUndergroundSettings(gameData, options);

  const wild = [];
  const seenWild = new Set();
  for (let index = 0; index < pokemon.length; index += 1) {
    const mon = pokemon[index];
    if (!mon || mon.underground !== true) continue;
    if (!hasTypeOverlap(mon.types, biomeTypes)) continue;
    const key = mon.id ?? index;
    if (seenWild.has(key)) continue;
    seenWild.add(key);
    wild.push(index);
  }
  if (wild.length === 0) {
    throw new Error(`No Underground wild Pokémon for biome ${biome?.id ?? 'unknown'}`);
  }

  const indexById = new Map();
  for (let index = 0; index < pokemon.length; index += 1) {
    if (pokemon[index]?.id != null) indexById.set(pokemon[index].id, index);
  }
  const guardIds = Array.isArray(biome.guardIds) ? biome.guardIds : [];
  const guards = [];
  const seenGuards = new Set();
  for (const guardId of guardIds) {
    const guardIndex = indexById.get(Number(guardId));
    if (guardIndex === undefined) {
      throw new Error(`Unknown guard Pokémon ${guardId} for biome ${biome?.id ?? 'unknown'}`);
    }
    if (seenGuards.has(guardIndex)) continue;
    seenGuards.add(guardIndex);
    guards.push(guardIndex);
  }

  const opponentCount = wild.length + guards.length;
  const weights = new Float64Array(opponentCount);
  const guardShare = guards.length > 0 ? 1 / (settings.guardEvery + 1) : 0;
  const wildWeight = guards.length > 0 ? (1 - guardShare) / wild.length : 1 / wild.length;
  for (let index = 0; index < wild.length; index += 1) {
    weights[index] = wildWeight;
  }
  for (let index = 0; index < guards.length; index += 1) {
    weights[wild.length + index] = guardShare / guards.length;
  }

  const opponents = [];
  for (let index = 0; index < wild.length; index += 1) {
    const globalIndex = wild[index];
    opponents.push({
      globalIndex,
      mon: pokemon[globalIndex],
      isGuard: 0,
      weight: weights[index],
    });
  }
  for (let index = 0; index < guards.length; index += 1) {
    const globalIndex = guards[index];
    opponents.push({
      globalIndex,
      mon: scalePokemon(pokemon[globalIndex], settings.guardMult),
      isGuard: 1,
      weight: weights[wild.length + index],
    });
  }

  return {
    id: biome.id,
    biome,
    wild,
    guards,
    weights,
    opponents,
    wildCount: wild.length,
    settings,
  };
}

function topThree(entries) {
  entries.sort((left, right) => right[1] - left[1] || left[3] - right[3]);
  return entries.slice(0, 3).map(([globalIndex, value, isGuard]) => [globalIndex, value, isGuard]);
}

function weightedGeomean(values, weights) {
  if (values.length === 0) return 0;
  const first = values[0];
  if (values.every((value) => value === first)) return first;
  return geomean(values, weights);
}

function initiative(speed, opponentSpeed) {
  return speed > opponentSpeed ? 1 : speed === opponentSpeed ? 0.5 : 0;
}

// A faster knockout prevents a direct hit. Status damage accrues for the full fight.
function encounterCost({ rounds, lost, first, hit, status, battleHp, foeDamage }) {
  if (!(battleHp > 0)) return Infinity;
  const turns = rounds / (1 - lost);
  const cost = ((turns - first) * foeDamage * hit + turns * status) / battleHp;
  return Number.isFinite(cost) && cost >= 0 ? cost : Infinity;
}

function evaluateBiomeScoring(gameData = {}, rules, biome = {}, options = {}, contextInput = null) {
  if (!rules) throw new TypeError('rules is required');
  const context = contextInput || prepareBiomeContext(gameData, biome, options);
  const pokemon = options.candidates ?? (Array.isArray(gameData.pokemon) ? gameData.pokemon : []);
  const withDetails = !options.gradesOnly;
  const settings = context.settings;
  const opponentInfo = context.opponents.map((opponent) => ({
    ...opponent,
    hp: rules.battleHp(opponent.mon, { candidate: false }),
    speed: rules.statsOf(opponent.mon, { candidate: false }).spe,
  }));

  const rosterSize = pokemon.length;
  const raw = new Array(rosterSize);
  const tuples = new Array(rosterSize);
  const baseCosts = new Array(rosterSize);

  for (let candidateIndex = 0; candidateIndex < rosterSize; candidateIndex += 1) {
    const candidate = pokemon[candidateIndex];
    const combatHp = rules.statsOf(candidate, { candidate: true }).hp;
    const battleHp = withDetails ? rules.battleHp(candidate, { candidate: true }) : 0;
    const candidateSpeed = withDetails ? rules.statsOf(candidate, { candidate: true }).spe : 0;
    const roundsValues = [];
    const incomingValues = [];
    const costRow = withDetails ? new Float64Array(opponentInfo.length) : null;
    const slowest = [];
    const hardest = [];

    for (let opponentIndex = 0; opponentIndex < opponentInfo.length; opponentIndex += 1) {
      const opponent = opponentInfo[opponentIndex];
      const best = rules.bestAttack(candidate, opponent.mon, {
        attackerCandidate: true,
        defenderCandidate: false,
      });
      const rates = rules.statusRates(candidate, opponent.mon, best);
      const hitShare = opponent.hp > 0 ? (MEAN_ROLL * best.dealt) / opponent.hp : 0;
      const rawRounds = rules.roundsToKo(hitShare, rates);
      const rounds = Math.max(
        1,
        Math.min(
          Number.isFinite(rawRounds) ? rawRounds : settings.maxRounds,
          settings.maxRounds,
        ),
      );
      const taken = rules.statusTaken(opponent.mon, candidate);
      const lost = Math.max(0, Math.min(0.95, finiteOr(taken.lost, 0)));
      const hit = Math.max(0, finiteOr(taken.hit, 0));
      const status = Math.max(0, finiteOr(taken.status, 0));
      const incoming = (hit + status) / (1 - lost);

      roundsValues.push(rounds);
      incomingValues.push(incoming);
      if (!withDetails) continue;
      slowest.push([opponent.globalIndex, rounds, opponent.isGuard, opponentIndex]);
      hardest.push([opponent.globalIndex, incoming, opponent.isGuard, opponentIndex]);

      costRow[opponentIndex] = encounterCost({
        rounds, lost, hit, status, battleHp,
        first: initiative(candidateSpeed, opponent.speed), foeDamage: settings.foeDamage,
      });
    }

    const rawRoundsMean = weightedGeomean(roundsValues, context.weights);
    const roundsMean = Math.min(
      settings.maxRounds,
      Math.max(1, Number.isFinite(rawRoundsMean) ? rawRoundsMean : settings.maxRounds),
    );
    const incomingMean = weightedGeomean(incomingValues, context.weights);
    const offense = roundsMean > 0 && Number.isFinite(roundsMean) ? 1 / roundsMean : 0;
    const defense = incomingMean > 0 && Number.isFinite(incomingMean) && combatHp > 0
      ? combatHp / incomingMean
      : 0;

    raw[candidateIndex] = {
      offense: Number.isFinite(offense) && offense > 0 ? offense : 0,
      defense: Number.isFinite(defense) && defense > 0 ? defense : 0,
    };
    if (!withDetails) continue;
    tuples[candidateIndex] = [
      roundsMean,
      incomingMean,
      topThree(slowest),
      topThree(hardest),
      0,
    ];
    baseCosts[candidateIndex] = costRow;
  }

  const normalized = normalizeScores(raw, options.referenceMedians);
  if (!withDetails) return { normalized };
  const byScore = Array.from({ length: rosterSize }, (_, index) => index)
    .sort((left, right) => (
      (normalized.o[right] + normalized.d[right])
      - (normalized.o[left] + normalized.d[left])
      || left - right
    ));

  return {
    ...context,
    raw,
    tuples,
    normalized,
    byScore,
    baseCosts,
  };
}

function scoreUnderground(gameData = {}, rules, options = {}) {
  if (!rules) throw new TypeError('rules is required');
  const input = isPlainObject(options) ? options : {};
  const biomesInput = Array.isArray(gameData.biomes) ? gameData.biomes : [];
  const precomputed = {};
  const evaluations = biomesInput.map((biome) => {
    const evaluation = evaluateBiomeScoring(gameData, rules, biome, input);
    precomputed[biome.id] = {
      byScore: evaluation.byScore,
      baseCosts: evaluation.baseCosts,
    };
    return evaluation;
  });

  const { buildUndergroundTeams } = require('./teams.cjs');
  const teamOptions = {
    ...input,
    [UNDERGROUND_PRECOMPUTED]: precomputed,
  };
  const teams = buildUndergroundTeams(gameData, rules, teamOptions);

  const biomes = evaluations.map((evaluation) => {
    const teamResult = teams[evaluation.id] || { best: [], teams: [[], []] };
    return {
      id: evaluation.id,
      opponents: evaluation.wildCount,
      guards: [...evaluation.guards],
      grades: {
        o: evaluation.normalized.o,
        d: evaluation.normalized.d,
      },
      med: {
        o: evaluation.normalized.med.o,
        d: evaluation.normalized.med.d,
      },
      x: evaluation.tuples,
      best: [...teamResult.best],
      teams: teamResult.teams.map((team) => [...team]),
    };
  });

  const grades = {
    o: meanGrades(biomes.map((biome) => biome.grades.o)),
    d: meanGrades(biomes.map((biome) => biome.grades.d)),
  };
  const meanMedian = (key) => (
    biomes.length > 0
      ? biomes.reduce((sum, biome) => sum + biome.med[key], 0) / biomes.length
      : 0
  );

  return {
    biomes,
    grades,
    med: {
      o: meanMedian('o'),
      d: meanMedian('d'),
    },
    teams,
  };
}

module.exports = {
  MEAN_ROLL,
  initiative,
  encounterCost,
  UNDERGROUND_PRECOMPUTED,
  scaleBaseStats,
  scalePokemon,
  resolveUndergroundSettings,
  prepareBiomeContext,
  evaluateBiomeScoring,
  scoreUnderground,
};

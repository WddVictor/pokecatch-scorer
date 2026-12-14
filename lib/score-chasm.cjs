const { normalize, rosterMedian } = require('./normalize.cjs');
const { scalePokemon } = require('./score-underground.cjs');

const DEFAULT_RUNS = 200;
const DEFAULT_SEED = 0;
const DEFAULT_FOE_DAMAGE = 0.9;
const DEFAULT_RANK_MAX = 5;
const DEFAULT_GYM_HP_MULT = 1.3;
const WIPE_ACTIONS = 15;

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

function buildSampler(ids, weights) {
  const cumulative = [];
  let running = 0;
  for (const weight of weights) {
    running += weight;
    cumulative.push(running);
  }
  return { ids, cumulative, total: running };
}

function sampleSampler(sampler, random) {
  const target = random() * sampler.total;
  let low = 0;
  let high = sampler.cumulative.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sampler.cumulative[middle] > target) high = middle;
    else low = middle + 1;
  }
  return sampler.ids[low];
}

function roundOne(value) {
  return Math.round(value * 10) / 10;
}

function scoreChasm(gameData = {}, rules, options = {}) {
  if (!rules) throw new TypeError('rules is required');
  const input = isPlainObject(options) ? options : {};
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const chasm = isPlainObject(gameData.chasm) ? gameData.chasm : {};
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const segments = Array.isArray(chasm.segments) ? chasm.segments : [];
  if (segments.length === 0) throw new Error('Chasm has no encounter segments');
  if (!Array.isArray(chasm.segmentCounts) || chasm.segmentCounts.length !== segments.length) {
    throw new Error('Chasm segmentCounts must match segments length');
  }
  const segmentCounts = chasm.segmentCounts.map((count, index) => {
    const value = Number(count);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Invalid chasm segmentCounts[${index}]`);
    }
    return value;
  });

  const indexById = new Map();
  for (let index = 0; index < pokemon.length; index += 1) {
    if (pokemon[index]?.id != null) indexById.set(Number(pokemon[index].id), index);
  }

  const wildById = new Map();
  const segmentSamplers = [];
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    const entries = Array.isArray(segments[segmentIndex]) ? segments[segmentIndex] : [];
    const weightsById = new Map();
    for (const entry of entries) {
      const pokemonId = Number(entry?.pokemonId);
      const weight = Number(entry?.weight);
      if (!Number.isFinite(pokemonId) || !indexById.has(pokemonId)) {
        throw new Error(`Unknown chasm Pokémon ${entry?.pokemonId}`);
      }
      if (!Number.isFinite(weight) || weight <= 0) continue;
      weightsById.set(pokemonId, (weightsById.get(pokemonId) || 0) + weight);
    }
    const totalWeight = [...weightsById.values()].reduce((sum, weight) => sum + weight, 0);
    if (!(totalWeight > 0)) {
      throw new Error(`Chasm segment ${segmentIndex} has no encounter weights`);
    }
    const ids = [];
    const weights = [];
    for (const [pokemonId, weight] of weightsById) {
      ids.push(pokemonId);
      weights.push(weight / totalWeight);
    }
    const count = segmentCounts[segmentIndex];
    for (let entryIndex = 0; entryIndex < ids.length; entryIndex += 1) {
      const pokemonId = ids[entryIndex];
      const expected = count * weights[entryIndex];
      if (!wildById.has(pokemonId)) {
        const globalIndex = indexById.get(pokemonId);
        wildById.set(pokemonId, {
          pokemonId,
          globalIndex,
          mon: pokemon[globalIndex],
          weight: 0,
        });
      }
      wildById.get(pokemonId).weight += expected;
    }
    segmentSamplers.push(buildSampler(ids, weights));
  }
  const wildFights = [...wildById.values()];
  const wildIndexById = new Map(
    wildFights.map((fight, index) => [fight.pokemonId, index]),
  );

  const bossTeam = Array.isArray(chasm.bossTeam) ? chasm.bossTeam : [];
  const hpScale = positiveOr(constants.gymHpMult, DEFAULT_GYM_HP_MULT)
    * positiveOr(chasm.power, 1);
  const bossFights = bossTeam.map((entry) => {
    const pokemonId = Number(entry?.pokemonId);
    const globalIndex = indexById.get(pokemonId);
    if (globalIndex === undefined) {
      throw new Error(`Unknown chasm boss Pokémon ${entry?.pokemonId}`);
    }
    const level = Number(entry?.level);
    if (!Number.isFinite(level) || level <= 0) {
      throw new Error(`Invalid chasm boss level for ${pokemonId}`);
    }
    const leveled = scalePokemon(pokemon[globalIndex], level / 100);
    return {
      globalIndex,
      mon: scaleHpOnly(leveled, hpScale),
    };
  });
  const bossOffset = wildFights.length;
  const flatOpponents = [
    ...wildFights.map((fight) => fight.mon),
    ...bossFights.map((fight) => fight.mon),
  ];

  const runs = Math.max(1, Math.trunc(positiveOr(input.runs, DEFAULT_RUNS)));
  const seed = finiteOr(input.seed, DEFAULT_SEED);
  const random = rules.rng(seed);
  const lastSegmentIndex = segments.length - 1;
  const plan = new Array(runs);
  for (let run = 0; run < runs; run += 1) {
    const runPlan = new Array(segments.length);
    for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
      const count = segmentCounts[segmentIndex];
      const whole = Math.floor(count);
      const fraction = count - whole;
      const k = whole + (random() < fraction ? 1 : 0);
      const stretch = new Array(k);
      for (let draw = 0; draw < k; draw += 1) {
        const pokemonId = sampleSampler(segmentSamplers[segmentIndex], random);
        stretch[draw] = wildIndexById.get(pokemonId);
      }
      if (segmentIndex === lastSegmentIndex) {
        for (let bossIndex = 0; bossIndex < bossFights.length; bossIndex += 1) {
          stretch.push(bossOffset + bossIndex);
        }
      }
      runPlan[segmentIndex] = stretch;
    }
    plan[run] = runPlan;
  }

  const rawFoeDamage = constants.enemyDamage?.trainer;
  const foeDamage = rawFoeDamage == null
    ? DEFAULT_FOE_DAMAGE
    : finiteOr(rawFoeDamage, DEFAULT_FOE_DAMAGE);
  const speeds = new Array(pokemon.length);
  const detailRows = new Array(pokemon.length);

  for (let candidateIndex = 0; candidateIndex < pokemon.length; candidateIndex += 1) {
    const results = rules.chapterTime(pokemon[candidateIndex], flatOpponents, {
      foeDamage,
      resist: 1,
    });
    const wildRows = results.slice(0, wildFights.length);
    const bossRows = results.slice(wildFights.length);
    const costs = results.map((entry) => Number(entry?.[1]));
    const totalDeaths = rules.chapterDeaths(costs, plan);
    const deaths = runs > 0 ? totalDeaths / runs : 0;
    const wildWeightedActions = wildFights.reduce((sum, fight, index) => (
      sum + fight.weight * Number(wildRows[index]?.[0])
    ), 0);
    const bossActions = bossRows.reduce((sum, entry) => sum + Number(entry?.[0]), 0);
    const totalActions = wildWeightedActions + bossActions + WIPE_ACTIONS * deaths;
    const slowest = wildFights
      .map((fight, index) => {
        const actions = Number(wildRows[index]?.[0]);
        return {
          globalIndex: fight.globalIndex,
          actions,
          weight: fight.weight,
          score: fight.weight * (actions - 1),
        };
      })
      .sort((left, right) => (
        (right.score - left.score) || (left.globalIndex - right.globalIndex)
      ))
      .slice(0, 3)
      .map((entry) => [entry.globalIndex, entry.actions, entry.weight]);

    speeds[candidateIndex] = totalActions > 0 ? 1 / totalActions : Infinity;
    detailRows[candidateIndex] = [totalActions, bossActions, slowest, deaths];
  }

  return {
    ...chasm,
    name: chasm.names,
    leader: chasm.leaderNames,
    first: chasm.firstNames,
    power: chasm.power,
    rank: finiteOr(constants.rankMax, DEFAULT_RANK_MAX),
    wipe: WIPE_ACTIONS,
    opponents: roundOne(segmentCounts.reduce((sum, count) => sum + count, 0)),
    team: bossFights.map((fight) => fight.globalIndex),
    grades: { o: normalize(speeds) },
    med: { o: rosterMedian(speeds) },
    x: detailRows,
  };
}

module.exports = { scoreChasm };

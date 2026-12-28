const {
  MEAN_ROLL,
  UNDERGROUND_PRECOMPUTED,
  resolveUndergroundSettings,
  prepareBiomeContext,
  evaluateBiomeScoring,
  scalePokemon,
} = require('./score-underground.cjs');

const DEFAULT_START_FLOOR = 100;
const DEFAULT_REFERENCE_END_FLOOR = 500;
const DEFAULT_BAND_SIZE = 50;
const DEFAULT_CAMP = 0.17;
const DEFAULT_SEARCH_RUNS = 300;
const DEFAULT_FINAL_RUNS = 2000;
const DEFAULT_POOL_TOP = 40;
const DEFAULT_POOL_SPECIALISTS = 2;
const DEFAULT_POOL_SCORE_TOP = 12;
const DEFAULT_ASSIGN_TOP = 150;
const DEFAULT_FINAL_CANDIDATES = 4;
const MAX_ASSIGN_ITERATIONS = 30;
const DEFAULT_FLOOR_SCALE_START = 101;
const DEFAULT_DEEP_FROM = 200;
const DEFAULT_OVER = 0.007;
const DEFAULT_DEEP_OVER = 0.002;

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

function hasFoeRanks(underground) {
  return isPlainObject(underground) && isPlainObject(underground.FOE_RANKS);
}

function statMult(floor, underground = {}) {
  const value = Number(floor);
  if (!Number.isFinite(value)) return 1;
  if (hasFoeRanks(underground)) {
    const foe = underground.FOE_RANKS;
    const from = finiteOr(foe.FROM, 100);
    const every = positiveOr(foe.EVERY, 50);
    const rankMax = Math.max(0, Math.trunc(finiteOr(underground.RANK_MAX, 5)));
    const after = finiteOr(foe.AFTER, 0);
    return 1 + Math.max(0, value - (from + rankMax * every)) * after;
  }
  const deepFrom = finiteOr(underground?.DEEP_FROM, DEFAULT_DEEP_FROM);
  const over = finiteOr(underground?.OVER, DEFAULT_OVER);
  const deepOver = finiteOr(underground?.DEEP_OVER, DEFAULT_DEEP_OVER);
  const deep2From = finiteOr(underground?.DEEP2_FROM, Infinity);
  const deep2Over = finiteOr(underground?.DEEP2_OVER, deepOver);
  const first = Math.max(0, Math.min(value, deepFrom) - DEFAULT_FLOOR_SCALE_START);
  const deep = Math.max(0, Math.min(value, deep2From) - deepFrom);
  const deep2 = Math.max(0, value - deep2From);
  return 1 + first * over + deep * deepOver + deep2 * deep2Over;
}

function floorRankInfo(floor, underground = {}) {
  const value = Number(floor);
  const rankMax = Math.max(0, Math.trunc(finiteOr(underground?.RANK_MAX, 5)));
  const rankStat = positiveOr(underground?.RANK_STAT, 1.15);
  if (!hasFoeRanks(underground)) {
    return {
      enabled: false,
      from: 0,
      every: 1,
      maxRank: rankMax,
      rankStat,
      points: 0,
      low: 0,
      high: 0,
      p: 0,
      expectedRank: 0,
    };
  }

  const foe = underground.FOE_RANKS;
  const from = finiteOr(foe.FROM, 100);
  const every = positiveOr(foe.EVERY, 50);
  const points = Number.isFinite(value) && value >= from
    ? (value - from) / every
    : 0;
  if (points >= rankMax) {
    return {
      enabled: true,
      from,
      every,
      maxRank: rankMax,
      rankStat,
      points,
      low: rankMax,
      high: rankMax,
      p: 0,
      expectedRank: rankMax,
    };
  }

  const low = Math.max(0, Math.floor(points));
  const high = Math.min(rankMax, low + 1);
  const p = points - low;
  return {
    enabled: true,
    from,
    every,
    maxRank: rankMax,
    rankStat,
    points,
    low,
    high,
    p,
    expectedRank: low + p,
  };
}

function rankForInfo(info, random = null) {
  if (!info.enabled) return 0;
  if (info.p === 0) return info.low;
  if (typeof random === 'function') return random() < info.p ? info.high : info.low;
  return info.expectedRank;
}

function sampleFloorRank(floor, underground = {}, random = null) {
  return rankForInfo(floorRankInfo(floor, underground), random);
}

function floorOpponentMultiplier(floor, underground = {}, options = {}) {
  const info = floorRankInfo(floor, underground);
  let rank;
  if (options.rank !== undefined) {
    rank = info.enabled
      ? Math.max(0, Math.min(info.maxRank, finiteOr(options.rank, 0)))
      : 0;
  } else {
    rank = rankForInfo(info, options.random);
  }
  return (info.rankStat ** rank) * statMult(floor, underground);
}

function floorStatMultiplier(floor, underground = {}, options = {}) {
  return floorOpponentMultiplier(floor, underground, options);
}

function bandMidpoint(bandIndex, startFloor, endFloor, bandSize) {
  const start = startFloor + bandIndex * bandSize;
  const end = Math.min(endFloor, start + bandSize - 1);
  const midpoint = start + Math.floor(bandSize / 2);
  return Math.max(start, Math.min(end, midpoint));
}

function resolveTeamOptions(gameData = {}, options = {}) {
  const input = isPlainObject(options) ? options : {};
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const underground = isPlainObject(constants.underground) ? constants.underground : {};
  const scoring = resolveUndergroundSettings(gameData, input);
  const startFloor = Math.trunc(finiteOr(input.startFloor, DEFAULT_START_FLOOR));
  const clientFloors = Math.trunc(positiveOr(underground.FLOORS, 0));
  const defaultEndFloor = clientFloors > 0
    ? Math.min(clientFloors, DEFAULT_REFERENCE_END_FLOOR)
    : DEFAULT_REFERENCE_END_FLOOR;
  const endFloor = Math.max(
    startFloor,
    Math.trunc(finiteOr(input.floors ?? input.endFloor, defaultEndFloor)),
  );
  const bandSize = Math.max(
    1,
    Math.trunc(positiveOr(input.bandSize ?? input.band, DEFAULT_BAND_SIZE)),
  );
  const seed = Math.trunc(finiteOr(input.seed, 1));

  return {
    ...scoring,
    startFloor,
    endFloor,
    bandSize,
    camp: Math.max(0, Math.min(1, finiteOr(input.camp ?? underground.CAMP, DEFAULT_CAMP))),
    guardEvery: Math.max(
      1,
      Math.trunc(finiteOr(input.guardEvery ?? scoring.guardEvery, scoring.guardEvery)),
    ),
    searchRuns: Math.max(1, Math.trunc(positiveOr(input.searchRuns, DEFAULT_SEARCH_RUNS))),
    finalRuns: Math.max(0, Math.trunc(finiteOr(input.finalRuns, DEFAULT_FINAL_RUNS))),
    poolTop: Math.max(0, Math.trunc(finiteOr(input.poolTop, DEFAULT_POOL_TOP))),
    poolSpecialists: Math.max(
      0,
      Math.trunc(finiteOr(input.poolSpecialists, DEFAULT_POOL_SPECIALISTS)),
    ),
    poolScoreTop: Math.max(
      0,
      Math.trunc(finiteOr(input.poolScoreTop, DEFAULT_POOL_SCORE_TOP)),
    ),
    assignTop: Math.max(1, Math.trunc(positiveOr(input.assignTop, DEFAULT_ASSIGN_TOP))),
    finalCandidates: Math.max(
      0,
      Math.trunc(finiteOr(input.finalCandidates, DEFAULT_FINAL_CANDIDATES)),
    ),
    seed,
    finalSeed: Math.trunc(finiteOr(input.finalSeed, seed + 1)),
  };
}

function createTeamLegality(gameData = {}, defaultTeamSize = null, candidates = null) {
  const pokemon = Array.isArray(candidates)
    ? candidates
    : (Array.isArray(gameData.pokemon) ? gameData.pokemon : []);
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const rosterSize = pokemon.length;
  const isMega = pokemon.map((mon) => mon?.mega === true);

  const singleForms = new Set(
    (Array.isArray(constants.singleForms) ? constants.singleForms : [])
      .map(Number)
      .filter(Number.isFinite),
  );
  const singleGroup = new Array(rosterSize).fill(null);
  for (let index = 0; index < rosterSize; index += 1) {
    const mon = pokemon[index];
    const baseId = Number(mon?.baseId ?? mon?.id);
    if (singleForms.has(baseId)) singleGroup[index] = baseId;
  }

  const aliases = pokemon.map((mon) => {
    const values = new Set();
    if (mon?.id != null) values.add(String(mon.id));
    if (mon?.baseId != null) values.add(String(mon.baseId));
    return values;
  });
  const apartSet = new Set();
  const pairKey = (left, right) => (
    left < right
      ? left * rosterSize + right
      : right * rosterSize + left
  );
  const teamApart = Array.isArray(constants.teamApart) ? constants.teamApart : [];
  for (const entry of teamApart) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const leftKey = String(entry[0]);
    const rightEntries = Array.isArray(entry[1]) ? entry[1] : [entry[1]];
    const leftIndices = [];
    for (let index = 0; index < rosterSize; index += 1) {
      if (aliases[index].has(leftKey)) leftIndices.push(index);
    }
    for (const rightEntry of rightEntries) {
      const rightKey = String(rightEntry);
      const rightIndices = [];
      for (let index = 0; index < rosterSize; index += 1) {
        if (aliases[index].has(rightKey)) rightIndices.push(index);
      }
      for (const left of leftIndices) {
        for (const right of rightIndices) {
          if (left !== right) apartSet.add(pairKey(left, right));
        }
      }
    }
  }

  function conflicts(left, right) {
    if (left === right) return true;
    if (!Number.isInteger(left) || !Number.isInteger(right)) return true;
    if (left < 0 || left >= rosterSize || right < 0 || right >= rosterSize) return true;
    if (isMega[left] && isMega[right]) return true;
    if (singleGroup[left] != null && singleGroup[left] === singleGroup[right]) return true;
    return apartSet.has(pairKey(left, right));
  }

  function legalTeam(team, teamSize = defaultTeamSize) {
    if (!Array.isArray(team)) return false;
    if (teamSize != null && team.length !== teamSize) return false;
    const seen = new Set();
    for (let index = 0; index < team.length; index += 1) {
      const member = team[index];
      if (!Number.isInteger(member) || member < 0 || member >= rosterSize || seen.has(member)) {
        return false;
      }
      seen.add(member);
      for (let previous = 0; previous < index; previous += 1) {
        if (conflicts(team[previous], member)) return false;
      }
    }
    return true;
  }

  return { legalTeam, conflicts, singleGroup, apartSet };
}

function isLegalTeam(team, gameData, options = {}) {
  const teamSize = options.teamSize !== undefined ? options.teamSize : null;
  return createTeamLegality(gameData, teamSize).legalTeam(team, teamSize);
}

function extraFightExpectations(firstFloor, floorCount, extraFights) {
  const from = finiteOr(extraFights?.FROM, Infinity);
  const to = finiteOr(extraFights?.TO, from);
  const max = positiveOr(extraFights?.MAX, 0);
  if (max === 0 || to <= from || firstFloor + floorCount - 1 <= from) return [];

  return Array.from({ length: floorCount }, (_, offset) => (
    max * Math.max(0, Math.min(1, (firstFloor + offset - from) / (to - from)))
  ));
}

function buildRunPlan({
  rules,
  runs,
  startFloor = DEFAULT_START_FLOOR,
  endFloor = DEFAULT_REFERENCE_END_FLOOR,
  wildCount,
  guardCount = 0,
  camp = DEFAULT_CAMP,
  guardEvery = 10,
  seed = 1,
  bandSize = DEFAULT_BAND_SIZE,
  extraFights,
}) {
  if (!rules || typeof rules.rng !== 'function') {
    throw new TypeError('rules with rng is required');
  }
  const runCount = Math.max(0, Math.trunc(finiteOr(runs, 0)));
  const firstFloor = Math.trunc(finiteOr(startFloor, DEFAULT_START_FLOOR));
  const lastFloor = Math.trunc(finiteOr(endFloor, DEFAULT_REFERENCE_END_FLOOR));
  const floorCount = Math.max(0, lastFloor - firstFloor + 1);
  const wildsAvailable = Math.trunc(finiteOr(wildCount, 0));
  if (wildsAvailable <= 0) throw new Error('Underground run plan requires at least one wild opponent');
  const guardsAvailable = Math.max(0, Math.trunc(finiteOr(guardCount, 0)));
  const campChance = Math.max(0, Math.min(1, finiteOr(camp, DEFAULT_CAMP)));
  const every = Math.max(0, Math.trunc(finiteOr(guardEvery, 10)));
  const random = rules.rng(seed);

  const total = runCount * floorCount;
  const wilds = new Int32Array(total);
  const camps = new Uint8Array(total);
  const guards = new Int32Array(total);
  guards.fill(-1);
  const extraCounts = extraFightExpectations(firstFloor, floorCount, extraFights);
  const extraCapacity = runCount * extraCounts.reduce((sum, count) => sum + Math.ceil(count), 0);
  // Offsets delimit each floor's extra encounters in the shared, packed list.
  const extraWilds = extraCapacity > 0 ? new Int32Array(extraCapacity) : null;
  const extraWildOffsets = extraWilds ? new Int32Array(total + 1) : null;
  const drawWild = () => Math.min(wildsAvailable - 1, Math.floor(random() * wildsAvailable));

  let cursor = 0;
  let extraCursor = 0;
  for (let run = 0; run < runCount; run += 1) {
    for (let offset = 0; offset < floorCount; offset += 1) {
      const floor = firstFloor + offset;
      wilds[cursor] = drawWild();
      if (extraWildOffsets) {
        const expected = extraCounts[offset];
        let count = Math.floor(expected);
        const fraction = expected - count;
        if (fraction > 0 && random() < fraction) count += 1;
        for (let fight = 0; fight < count; fight += 1) {
          extraWilds[extraCursor] = drawWild();
          extraCursor += 1;
        }
        extraWildOffsets[cursor + 1] = extraCursor;
      }
      camps[cursor] = random() < campChance ? 1 : 0;
      if (guardsAvailable > 0 && every > 0 && floor % every === 0) {
        guards[cursor] = wildsAvailable
          + Math.min(guardsAvailable - 1, Math.floor(random() * guardsAvailable));
      }
      cursor += 1;
    }
  }

  return {
    runCount,
    floorCount,
    startFloor: firstFloor,
    endFloor: lastFloor,
    wilds,
    camps,
    guards,
    ...(extraWilds && { extraWilds: extraWilds.subarray(0, extraCursor), extraWildOffsets }),
    bandSize: Math.max(1, Math.trunc(finiteOr(bandSize, DEFAULT_BAND_SIZE))),
  };
}

function fightOpponent(rows, opponentIndex, hp) {
  let left = 1;
  while (left > 0) {
    let chosen = -1;
    let chosenCost = Infinity;
    for (let slot = 0; slot < hp.length; slot += 1) {
      if (!(hp[slot] > 0)) continue;
      const cost = rows[slot][opponentIndex];
      if (Number.isFinite(cost) && cost < chosenCost) {
        chosen = slot;
        chosenCost = cost;
      }
    }
    if (chosen < 0) return false;
    if (!(chosenCost > 0)) return true;

    const need = chosenCost * left;
    if (hp[chosen] > need) {
      hp[chosen] -= need;
      return true;
    }

    left -= hp[chosen] / chosenCost;
    hp[chosen] = 0;
    if (left <= 1e-15) return true;
  }
  return true;
}

function simulateDepth(team, costProvider, plan) {
  if (!Array.isArray(team) || team.length === 0) return 0;
  if (!plan || !(plan.runCount > 0) || !(plan.floorCount > 0)) return 0;

  const provider = costProvider && typeof costProvider.getBand === 'function'
    ? costProvider
    : null;
  const bandCount = provider
    ? provider.count
    : Array.isArray(costProvider)
      ? costProvider.length
      : 0;
  if (bandCount <= 0) return 0;

  const bandSize = Math.max(1, Math.trunc(finiteOr(plan.bandSize, DEFAULT_BAND_SIZE)));
  const { extraWilds, extraWildOffsets } = plan;
  const teamRows = new Array(bandCount);
  const rowsForBand = (band) => {
    if (!teamRows[band]) {
      const table = provider ? provider.getBand(band) : costProvider[band];
      if (!table) throw new Error(`Missing Underground cost band ${band}`);
      const rows = new Array(team.length);
      for (let slot = 0; slot < team.length; slot += 1) {
        const row = table[team[slot]];
        if (!row) throw new Error(`Missing Underground cost row for Pokémon ${team[slot]}`);
        rows[slot] = row;
      }
      teamRows[band] = rows;
    }
    return teamRows[band];
  };

  let total = 0;
  for (let run = 0; run < plan.runCount; run += 1) {
    const hp = new Array(team.length).fill(1);
    let cleared = 0;
    let band = 0;
    let nextBandAt = bandSize;
    const runOffset = run * plan.floorCount;

    floors:
    for (let offset = 0; offset < plan.floorCount; offset += 1) {
      if (offset >= nextBandAt) {
        band = Math.min(bandCount - 1, band + 1);
        nextBandAt += bandSize;
      }
      const rows = rowsForBand(band);
      const index = runOffset + offset;
      if (!fightOpponent(rows, plan.wilds[index], hp)) break;
      if (extraWildOffsets) {
        const end = extraWildOffsets[index + 1];
        for (let extra = extraWildOffsets[index]; extra < end; extra += 1) {
          if (!fightOpponent(rows, extraWilds[extra], hp)) break floors;
        }
      }
      const guard = plan.guards[index];
      if (guard >= 0) {
        hp.fill(1);
        if (!fightOpponent(rows, guard, hp)) break;
      } else if (plan.camps[index]) {
        hp.fill(1);
      }
      cleared += 1;
    }
    total += cleared;
  }

  return plan.runCount > 0 ? total / plan.runCount : 0;
}

function createBandCostProvider(gameData, rules, context, pool, settings, candidates = null) {
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const members = Array.isArray(candidates) ? candidates : pokemon;
  const bandCount = Math.max(
    1,
    Math.floor((settings.endFloor - settings.startFloor) / settings.bandSize) + 1,
  );
  const tables = new Array(bandCount);
  const wildMons = context.wild.map((index) => pokemon[index]);
  const guardMons = context.guards.map((index) => pokemon[index]);
  const opponentCount = context.wild.length + context.guards.length;

  function getBand(bandIndex) {
    const safeBand = Math.max(0, Math.min(bandCount - 1, Math.trunc(Number(bandIndex) || 0)));
    if (tables[safeBand]) return tables[safeBand];

    const midpoint = bandMidpoint(
      safeBand,
      settings.startFloor,
      settings.endFloor,
      settings.bandSize,
    );
    const scale = floorOpponentMultiplier(midpoint, settings.underground);
    const opponents = [
      ...wildMons.map((mon) => scalePokemon(mon, scale)),
      ...guardMons.map((mon) => scalePokemon(mon, scale * settings.guardMult)),
    ].map((mon) => ({
      mon,
      hp: rules.battleHp(mon, { candidate: false }),
      speed: rules.statsOf(mon, { candidate: false }).spe,
    }));

    const table = new Array(members.length);
    for (const memberIndex of pool) {
      const member = members[memberIndex];
      const memberHp = rules.battleHp(member, { candidate: true });
      const memberSpeed = rules.statsOf(member, { candidate: true }).spe;
      const row = new Float64Array(opponentCount);

      for (let opponentIndex = 0; opponentIndex < opponentCount; opponentIndex += 1) {
        const opponent = opponents[opponentIndex];
        const best = rules.bestAttack(member, opponent.mon, {
          attackerCandidate: true,
          defenderCandidate: false,
        });
        const rates = rules.statusRates(member, opponent.mon, best);
        const hitShare = opponent.hp > 0 ? (MEAN_ROLL * best.dealt) / opponent.hp : 0;
        const rawRounds = rules.roundsToKo(hitShare, rates);
        const rounds = Math.max(
          1,
          Math.min(
            Number.isFinite(rawRounds) ? rawRounds : settings.maxRounds,
            settings.maxRounds,
          ),
        );
        const taken = rules.statusTaken(opponent.mon, member);
        const lost = Math.max(0, Math.min(0.95, finiteOr(taken.lost, 0)));
        const turns = rounds / (1 - lost);
        const first = memberSpeed > opponent.speed
          ? 1
          : memberSpeed === opponent.speed
            ? 0.5
            : 0;
        const rawCost = memberHp > 0
          ? (
            ((turns - first) * settings.foeDamage * finiteOr(taken.hit, 0))
            + (turns * finiteOr(taken.status, 0))
          ) / memberHp
          : Infinity;
        row[opponentIndex] = Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : Infinity;
      }

      table[memberIndex] = row;
    }

    tables[safeBand] = table;
    return table;
  }

  return { count: bandCount, getBand };
}

function rankByBaseCost(gameData, context, baseCosts) {
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const rosterSize = pokemon.length;
  const opponentCount = context.wild.length + context.guards.length;
  const baseMean = new Float64Array(rosterSize);
  for (let member = 0; member < rosterSize; member += 1) {
    let total = 0;
    const row = baseCosts[member];
    for (let opponent = 0; opponent < opponentCount; opponent += 1) {
      const cost = row?.[opponent];
      total += context.weights[opponent] * (Number.isFinite(cost) ? cost : 1e9);
    }
    baseMean[member] = total;
  }

  const indices = Array.from({ length: rosterSize }, (_, index) => index);
  return [...indices].sort((left, right) => baseMean[left] - baseMean[right] || left - right);
}

function selectPool(gameData, context, byScore, baseCosts, settings, byMeanInput = null) {
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const rosterSize = pokemon.length;
  const opponentCount = context.wild.length + context.guards.length;
  const byMean = byMeanInput || rankByBaseCost(gameData, context, baseCosts);
  const indices = Array.from({ length: rosterSize }, (_, index) => index);
  const poolSet = new Set();

  for (let index = 0; index < settings.poolTop && index < byMean.length; index += 1) {
    poolSet.add(byMean[index]);
  }
  for (let index = 0; index < settings.poolScoreTop && index < byScore.length; index += 1) {
    poolSet.add(byScore[index]);
  }
  if (settings.poolSpecialists > 0) {
    for (let opponent = 0; opponent < opponentCount; opponent += 1) {
      const ranked = [...indices].sort((left, right) => (
        (Number.isFinite(baseCosts[left]?.[opponent]) ? baseCosts[left][opponent] : Infinity)
        - (Number.isFinite(baseCosts[right]?.[opponent]) ? baseCosts[right][opponent] : Infinity)
        || left - right
      ));
      for (
        let index = 0;
        index < settings.poolSpecialists && index < ranked.length;
        index += 1
      ) {
        poolSet.add(ranked[index]);
      }
    }
  }

  if (poolSet.size < settings.teamSize) {
    for (const index of byMean) {
      poolSet.add(index);
      if (poolSet.size >= settings.teamSize) break;
    }
  }
  return [...poolSet].sort((left, right) => left - right);
}

function expandPrepPool(prep, gameData, rules, settings, targetSize, candidates = null) {
  const desired = Math.min(prep.rosterSize, Math.max(prep.pool.length, targetSize));
  if (desired <= prep.pool.length) return prep;
  const poolSet = new Set(prep.pool);
  for (const member of prep.baseOrder) {
    poolSet.add(member);
    if (poolSet.size >= desired) break;
  }
  const pool = [...poolSet].sort((left, right) => left - right);
  const costProvider = createBandCostProvider(
    gameData,
    rules,
    prep.context,
    pool,
    settings,
    candidates,
  );
  return {
    ...prep,
    pool,
    costProvider,
    midTable: costProvider.getBand(prep.midBandIndex),
  };
}

function expansionTarget(prep, settings) {
  const bump = Math.max(settings.teamSize * 2, settings.poolTop, 6);
  return Math.min(prep.rosterSize, Math.max(prep.pool.length + bump, prep.pool.length * 2));
}

function canonicalTeam(team) {
  return [...team].sort((left, right) => left - right);
}

function teamKey(team) {
  return canonicalTeam(team).join(',');
}

function compareTeams(left, right) {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return left.length - right.length;
}

function samePicks(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  for (let biome = 0; biome < left.length; biome += 1) {
    if (left[biome].length !== right[biome].length) return false;
    for (let slot = 0; slot < left[biome].length; slot += 1) {
      if (left[biome][slot] !== right[biome][slot]) return false;
    }
  }
  return true;
}

function searchBiome({
  prep,
  allowedPool,
  starts,
  triedMap,
  settings,
}) {
  if (!Array.isArray(allowedPool) || allowedPool.length < settings.teamSize) return false;
  const allowedSet = new Set(allowedPool);
  const midTable = prep.midTable;

  const score = (team) => {
    const key = teamKey(team);
    const cached = prep.depthCache.get(key);
    if (cached) {
      triedMap.set(key, cached);
      return cached.depth;
    }
    const depth = simulateDepth(team, prep.costProvider, prep.searchPlan);
    const entry = { team: canonicalTeam(team), depth };
    prep.depthCache.set(key, entry);
    triedMap.set(key, entry);
    return depth;
  };

  const fill = (seedIndices) => {
    const kept = [];
    for (const member of seedIndices) {
      if (!allowedSet.has(member) || kept.includes(member)) continue;
      if (kept.length >= settings.teamSize) break;
      if (prep.legality.legalTeam([...kept, member], null)) kept.push(member);
    }

    while (kept.length < settings.teamSize) {
      let bestMember = -1;
      let bestValue = Infinity;
      for (const candidate of allowedPool) {
        if (kept.includes(candidate)) continue;
        if (!prep.legality.legalTeam([...kept, candidate], null)) continue;
        const candidateRow = midTable[candidate];
        if (!candidateRow) continue;
        let total = 0;
        for (let opponent = 0; opponent < prep.opponentCount; opponent += 1) {
          let value = candidateRow[opponent];
          for (const member of kept) {
            const memberValue = midTable[member][opponent];
            if (memberValue < value) value = memberValue;
          }
          total += Number.isFinite(value) ? value : 1e9;
        }
        if (bestMember === -1 || total < bestValue) {
          bestMember = candidate;
          bestValue = total;
        }
      }
      if (bestMember < 0) return null;
      kept.push(bestMember);
    }
    return canonicalTeam(kept);
  };

  const initialTeams = new Map();
  const greedy = fill([]);
  if (!greedy) return false;
  initialTeams.set(teamKey(greedy), greedy);
  for (const start of starts) {
    const team = fill(start);
    if (team) initialTeams.set(teamKey(team), team);
  }

  for (const initialTeam of initialTeams.values()) {
    let team = canonicalTeam(initialTeam);
    let best = score(team);
    let improved = true;
    while (improved) {
      improved = false;
      for (let slot = 0; slot < settings.teamSize; slot += 1) {
        for (const candidate of allowedPool) {
          if (team.includes(candidate)) continue;
          const trial = team.slice();
          trial[slot] = candidate;
          trial.sort((left, right) => left - right);
          if (!prep.legality.legalTeam(trial, settings.teamSize)) continue;
          const value = score(trial);
          if (value > best) {
            team = trial;
            best = value;
            improved = true;
          }
        }
      }
    }
  }
  return true;
}

// A small group of popular Pokémon can be required by too many biomes.
// For any subset, even the least demanding choice per biome must fit.
// Checking prefixes by popularity is cheap and only rejects proven conflicts.
function selectDisjointTeams(lists, runs = 1) {
  if (lists.some((list) => !list.length)) return null;
  const frequency = new Map();
  for (const list of lists) {
    for (const { team } of list) {
      for (const member of team) frequency.set(member, (frequency.get(member) || 0) + 1);
    }
  }
  const popular = [...frequency.keys()].sort((a, b) => frequency.get(b) - frequency.get(a));
  const slots = lists.reduce((total, list) => total + list[0].team.length, 0);
  if (popular.length < slots) return null;
  const subset = new Set();
  for (const member of popular.slice(0, slots - 1)) {
    subset.add(member);
    let required = 0;
    for (const list of lists) {
      let minimum = Infinity;
      for (const { team } of list) {
        let hits = 0;
        for (const index of team) if (subset.has(index)) hits++;
        minimum = Math.min(minimum, hits);
        if (minimum === 0) break;
      }
      required += minimum;
      if (required > subset.size) return null;
    }
  }

  // Work in integer cleared floors so ties do not depend on rounding.
  const options = lists.map((list) => list.map(({ team, depth }) => ({
    team, total: Math.round(depth * runs),
  })));
  // Charge a nonnegative price for each member. In a disjoint assignment
  // each price is paid at most once, so adding back the whole unused budget
  // to independent per-biome maxima gives an upper bound on total depth.
  // Adjust prices to tighten that bound when several biomes want the same
  // member. The exact search below is valid for ANY such prices.
  const prices = new Float64Array(Math.max(...popular) + 1);
  const demand = new Int32Array(prices.length);
  const net = (entry) => {
    let score = entry.total;
    for (const m of entry.team) score -= prices[m];
    return score;
  };
  // Small pools are already fast with the unadjusted depth bound.
  const iterations = lists.length > 6 ? 300 : 0;
  for (let step = 0; step < iterations; step++) {
    demand.fill(0);
    for (const list of options) {
      let best = list[0];
      let value = net(best);
      for (const entry of list) {
        const score = net(entry);
        if (score > value) {
          best = entry;
          value = score;
        }
      }
      for (const m of best.team) demand[m]++;
    }
    const rate = Math.ceil(2 * runs / (1 + step / 20) ** 1.5);
    for (const m of popular) prices[m] = Math.max(0, prices[m] + rate * (demand[m] - 1));
  }

  const suffix = new Array(options.length + 1).fill(0);
  const ordered = options.slice();
  for (let i = options.length - 1; i >= 0; i--) {
    for (const entry of options[i]) entry.net = net(entry);
    ordered[i] = options[i].toSorted((a, b) => b.net - a.net);
    suffix[i] = suffix[i + 1] + ordered[i][0].net;
  }
  let bestTotal = -Infinity;
  let bestPicks = null;
  const used = new Uint8Array(prices.length);
  const chosen = [];
  function visit(index, total, budget, search) {
    if (index === options.length) {
      if (total > bestTotal) {
        bestTotal = total;
        bestPicks = chosen.slice();
      }
      return;
    }
    const bound = total + budget + suffix[index + 1];
    for (const entry of search[index]) {
      if (bound + entry.net <= bestTotal) {
        if (search === ordered) break;
        continue;
      }
      if (entry.team.some((m) => used[m])) continue;
      for (const m of entry.team) used[m] = 1;
      chosen.push(entry.team);
      visit(index + 1, total + entry.total, budget - (entry.total - entry.net), search);
      chosen.pop();
      for (const m of entry.team) used[m] = 0;
      if (search === options && bestPicks) return;
    }
  }
  const budget = prices.reduce((sum, price) => sum + price, 0);
  visit(0, 0, budget, ordered);
  if (bestPicks && iterations) {
    // Recover the first optimum in the original depth / roster order.
    bestTotal--;
    bestPicks = null;
    visit(0, 0, budget, options);
  }
  return bestPicks;
}

function pickDisjoint(triedMaps, { assignTop, searchRuns }) {
  const allLists = triedMaps.map((map) => (
    [...map.values()].sort((left, right) => (
      right.depth - left.depth || compareTeams(left.team, right.team)
    ))
  ));
  if (allLists.some((list) => list.length > assignTop)) {
    const limited = allLists.map((list) => list.slice(0, assignTop));
    const picked = selectDisjointTeams(limited, searchRuns);
    if (picked) return picked;
  }
  return selectDisjointTeams(allLists, searchRuns);
}

function findFeasibleDisjointAssignment(preps, bannedSet, triedMaps, settings) {
  const teamSize = settings.teamSize;
  const available = preps.map((prep) => {
    const poolSet = new Set(prep.pool);
    return prep.byScore.filter((member) => poolSet.has(member) && !bannedSet.has(member));
  });
  if (available.some((list) => list.length < teamSize)) return null;

  const cached = preps.map((prep, biome) => {
    const tried = triedMaps ? triedMaps[biome] : null;
    if (!tried) return [];
    return [...tried.values()]
      .filter((entry) => (
        entry.team.length === teamSize
        && entry.team.every((member) => !bannedSet.has(member))
        && prep.legality.legalTeam(entry.team, teamSize)
      ))
      .sort((left, right) => right.depth - left.depth || compareTeams(left.team, right.team))
      .map((entry) => entry.team);
  });

  const order = preps.map((_, index) => index).sort((left, right) => (
    available[left].length - available[right].length || left - right
  ));
  const picks = new Array(preps.length).fill(null);
  const used = new Set();
  const budget = { remaining: 200000 };
  let exhausted = false;

  const recurse = (position) => {
    if (position === order.length) return true;
    const biome = order[position];
    const prep = preps[biome];
    const seen = new Set();

    const tryTeam = (team) => {
      for (const member of team) {
        if (used.has(member)) return false;
      }
      for (const member of team) used.add(member);
      picks[biome] = team;
      if (recurse(position + 1)) return true;
      picks[biome] = null;
      for (const member of team) used.delete(member);
      return false;
    };

    for (const team of cached[biome]) {
      const key = team.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      if (tryTeam(team)) return true;
      if (exhausted) return true;
    }

    const candidates = available[biome].filter((member) => !used.has(member));
    if (candidates.length < teamSize) return false;
    const kept = [];

    const search = (start) => {
      if (kept.length === teamSize) {
        if (!prep.legality.legalTeam(kept, teamSize)) return false;
        const team = canonicalTeam(kept);
        const key = team.join(',');
        if (seen.has(key)) return false;
        seen.add(key);
        if (budget.remaining <= 0) {
          exhausted = true;
          return true;
        }
        budget.remaining -= 1;
        return tryTeam(team);
      }
      for (let index = start; index < candidates.length; index += 1) {
        const member = candidates[index];
        if (!prep.legality.legalTeam([...kept, member], null)) continue;
        kept.push(member);
        if (search(index + 1)) return true;
        kept.pop();
        if (exhausted) return true;
      }
      return false;
    };

    return search(0);
  };

  const solved = recurse(0);
  if (exhausted) {
    throw new Error('Unable to assign disjoint Underground teams within the feasibility search limit');
  }
  return solved ? picks : null;
}

function assignTeams({ preps, initialStarts, bannedSet, settings }) {
  const triedMaps = preps.map(() => new Map());
  let picks = null;
  let bestPicks = null;
  let bestTotal = -Infinity;
  const seen = new Set();

  for (let iteration = 0; iteration < MAX_ASSIGN_ITERATIONS; iteration += 1) {
    for (let biome = 0; biome < preps.length; biome += 1) {
      const otherMembers = new Set();
      if (picks) {
        for (let other = 0; other < picks.length; other += 1) {
          if (other === biome) continue;
          for (const member of picks[other]) otherMembers.add(member);
        }
      }
      const allowedPool = preps[biome].pool.filter((member) => (
        !bannedSet.has(member) && !otherMembers.has(member)
      ));
      const starts = [...initialStarts[biome]];
      if (picks) starts.push(picks[biome]);
      searchBiome({
        prep: preps[biome],
        allowedPool,
        starts,
        triedMap: triedMaps[biome],
        settings,
      });
    }

    const nextPicks = pickDisjoint(triedMaps, settings);
    if (!nextPicks) {
      if (bestPicks) return bestPicks;
      return findFeasibleDisjointAssignment(preps, bannedSet, triedMaps, settings);
    }

    let total = 0;
    for (let biome = 0; biome < preps.length; biome += 1) {
      const key = teamKey(nextPicks[biome]);
      const entry = triedMaps[biome].get(key);
      total += entry ? entry.depth : 0;
    }
    if (total > bestTotal) {
      bestTotal = total;
      bestPicks = nextPicks;
    }
    if (picks && samePicks(picks, nextPicks)) return nextPicks;
    const signature = nextPicks.map((team) => team.join(',')).join('|');
    if (seen.has(signature)) return bestPicks || nextPicks;
    seen.add(signature);
    picks = nextPicks;
  }
  return bestPicks || picks;
}

function scoreSeeds(byScore, bannedSet, teamSize) {
  const ranked = byScore.filter((member) => !bannedSet.has(member));
  const seeds = [];
  for (let start = 0; start < ranked.length && seeds.length < 2; start += teamSize) {
    const group = ranked.slice(start, start + teamSize);
    if (group.length > 0) seeds.push(group);
  }
  return seeds;
}

function buildUndergroundTeams(gameData = {}, rules, options = {}) {
  if (!rules) throw new TypeError('rules is required');
  const input = isPlainObject(options) ? options : {};
  const biomesInput = Array.isArray(gameData.biomes) ? gameData.biomes : [];
  if (biomesInput.length === 0) return {};

  const settings = resolveTeamOptions(gameData, input);
  const candidates = Array.isArray(input.candidates) ? input.candidates : null;
  const legality = createTeamLegality(gameData, settings.teamSize, candidates);
  const precomputed = input[UNDERGROUND_PRECOMPUTED]
    ? input[UNDERGROUND_PRECOMPUTED]
    : null;

  const preps = biomesInput.map((biome) => {
    const context = prepareBiomeContext(gameData, biome, input);
    let byScore;
    let baseCosts;
    if (precomputed && precomputed[biome.id]) {
      byScore = precomputed[biome.id].byScore;
      baseCosts = precomputed[biome.id].baseCosts;
    } else {
      const evaluation = evaluateBiomeScoring(gameData, rules, biome, input, context);
      byScore = evaluation.byScore;
      baseCosts = evaluation.baseCosts;
    }

    const baseOrder = rankByBaseCost(gameData, context, baseCosts);
    const pool = selectPool(gameData, context, byScore, baseCosts, settings, baseOrder);
    const costProvider = createBandCostProvider(
      gameData,
      rules,
      context,
      pool,
      settings,
      candidates,
    );
    const searchPlan = buildRunPlan({
      rules,
      runs: settings.searchRuns,
      startFloor: settings.startFloor,
      endFloor: settings.endFloor,
      wildCount: context.wild.length,
      guardCount: context.guards.length,
      camp: settings.camp,
      guardEvery: settings.guardEvery,
      seed: settings.seed,
      bandSize: settings.bandSize,
      extraFights: settings.underground.EXTRA_FIGHTS,
    });
    const finalPlan = settings.finalRuns > 0
      ? buildRunPlan({
        rules,
        runs: settings.finalRuns,
        startFloor: settings.startFloor,
        endFloor: settings.endFloor,
        wildCount: context.wild.length,
        guardCount: context.guards.length,
        camp: settings.camp,
        guardEvery: settings.guardEvery,
        seed: settings.finalSeed,
        bandSize: settings.bandSize,
        extraFights: settings.underground.EXTRA_FIGHTS,
      })
      : null;
    const rawMidBand = Math.floor((200 - settings.startFloor) / settings.bandSize);
    const midBandIndex = Math.max(0, Math.min(costProvider.count - 1, rawMidBand));
    const midTable = costProvider.getBand(midBandIndex);

    return {
      id: biome.id,
      biome,
      pool,
      byScore,
      costProvider,
      searchPlan,
      finalPlan,
      midTable,
      context,
      baseCosts,
      baseOrder,
      midBandIndex,
      rosterSize: (candidates || gameData.pokemon).length,
      opponentCount: context.wild.length + context.guards.length,
      legality,
      depthCache: new Map(),
    };
  });

  const emptyBanned = new Set();
  let activePreps = preps;
  let aStarts = activePreps.map((prep) => scoreSeeds(prep.byScore, emptyBanned, settings.teamSize));
  let aPicks = assignTeams({
    preps: activePreps,
    initialStarts: aStarts,
    bannedSet: emptyBanned,
    settings,
  });
  while (!aPicks && activePreps.some((prep) => prep.pool.length < prep.rosterSize)) {
    activePreps = activePreps.map((prep) => (
      expandPrepPool(prep, gameData, rules, settings, expansionTarget(prep, settings), candidates)
    ));
    aStarts = activePreps.map((prep) => scoreSeeds(prep.byScore, emptyBanned, settings.teamSize));
    aPicks = assignTeams({
      preps: activePreps,
      initialStarts: aStarts,
      bannedSet: emptyBanned,
      settings,
    });
  }
  if (!aPicks) throw new Error('Unable to assign disjoint Underground A teams');

  const usedByA = new Set(aPicks.flat());
  let finalPreps = activePreps;
  let bStarts = finalPreps.map((prep) => scoreSeeds(prep.byScore, usedByA, settings.teamSize));
  let bPicks = assignTeams({
    preps: finalPreps,
    initialStarts: bStarts,
    bannedSet: usedByA,
    settings,
  });
  while (!bPicks && finalPreps.some((prep) => prep.pool.length < prep.rosterSize)) {
    finalPreps = finalPreps.map((prep) => (
      expandPrepPool(prep, gameData, rules, settings, expansionTarget(prep, settings), candidates)
    ));
    bStarts = finalPreps.map((prep) => scoreSeeds(prep.byScore, usedByA, settings.teamSize));
    bPicks = assignTeams({
      preps: finalPreps,
      initialStarts: bStarts,
      bannedSet: usedByA,
      settings,
    });
  }
  if (!bPicks) throw new Error('Unable to assign disjoint Underground B teams');

  const result = {};
  for (let biome = 0; biome < finalPreps.length; biome += 1) {
    const prep = finalPreps[biome];
    const teamA = canonicalTeam(aPicks[biome]);
    const teamB = canonicalTeam(bPicks[biome]);
    const triedBest = new Map();
    searchBiome({
      prep,
      allowedPool: prep.pool,
      starts: [...scoreSeeds(prep.byScore, emptyBanned, settings.teamSize), teamA],
      triedMap: triedBest,
      settings,
    });

    const aKey = teamKey(teamA);
    let aEntry = prep.depthCache.get(aKey);
    if (!aEntry) {
      const depth = simulateDepth(teamA, prep.costProvider, prep.searchPlan);
      aEntry = { team: teamA, depth };
      prep.depthCache.set(aKey, aEntry);
    }

    const sortedTried = [...triedBest.values()].sort((left, right) => (
      right.depth - left.depth || compareTeams(left.team, right.team)
    ));
    const finalSet = new Map();
    finalSet.set(aKey, aEntry);
    const finalLimit = settings.finalCandidates > 0 ? settings.finalCandidates : 1;
    for (const entry of sortedTried.slice(0, finalLimit)) {
      finalSet.set(teamKey(entry.team), entry);
    }

    let bestTeam = teamA;
    if (prep.finalPlan && settings.finalRuns > 0) {
      let bestDepth = -Infinity;
      for (const entry of finalSet.values()) {
        const depth = simulateDepth(entry.team, prep.costProvider, prep.finalPlan);
        if (
          depth > bestDepth
          || (depth === bestDepth && compareTeams(entry.team, bestTeam) < 0)
        ) {
          bestDepth = depth;
          bestTeam = entry.team;
        }
      }
    } else {
      let bestDepth = -Infinity;
      for (const entry of finalSet.values()) {
        if (
          entry.depth > bestDepth
          || (entry.depth === bestDepth && compareTeams(entry.team, bestTeam) < 0)
        ) {
          bestDepth = entry.depth;
          bestTeam = entry.team;
        }
      }
    }

    result[prep.id] = {
      best: canonicalTeam(bestTeam),
      teams: [teamA, teamB],
    };
  }

  return result;
}

module.exports = {
  MEAN_ROLL,
  bandMidpoint,
  buildUndergroundTeams,
  buildRunPlan,
  createTeamLegality,
  floorOpponentMultiplier,
  floorRankInfo,
  floorStatMultiplier,
  isLegalTeam,
  sampleFloorRank,
  selectDisjointTeams,
  simulateDepth,
  statMult,
};

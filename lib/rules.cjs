const MAJOR_STATUSES = ['burn', 'poison', 'paralysis', 'sleep', 'freeze'];
const DOT_STATUSES = ['burn', 'poison'];
const STATUS_IMMUNITIES = {
  burn: ['fire'],
  poison: ['poison', 'steel'],
  freeze: ['ice'],
};
const HIT_SAMPLES = 4000;
const MAX_HITS = 40;
const HIT_TABLE_SEED = 0x5eed1234;
const CRIT_CHANCE = 1 / 24;
const CRIT_MULT = 1.5;
const CONFUSION_DURATION = 5;
const CONFUSION_AVERAGE_TURNS = 3.5;

let hitTable = null;

function clamp01(value) {
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, value));
}

function roundOutput(value) {
  return Number.isFinite(value) ? Math.round(value * 1e12) / 1e12 : value;
}

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function typeList(value) {
  if (Array.isArray(value)) return value;
  return Array.isArray(value?.types) ? value.types : [];
}

function createRng(seed) {
  let state = Math.trunc(Number(seed) || 0) % 2147483647;
  if (state === 0) state = 1;
  if (state < 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function buildHitTable() {
  const random = createRng(HIT_TABLE_SEED);
  const sorted = Array.from({ length: MAX_HITS }, () => new Float64Array(HIT_SAMPLES));

  for (let sample = 0; sample < HIT_SAMPLES; sample += 1) {
    let total = 0;
    for (let hit = 0; hit < MAX_HITS; hit += 1) {
      const critical = random() < CRIT_CHANCE ? CRIT_MULT : 1;
      const roll = 0.85 + 0.15 * random();
      total += roll * critical;
      sorted[hit][sample] = total;
    }
  }

  for (const row of sorted) row.sort();
  return sorted;
}

function lowerBound(values, threshold) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] < threshold) low = middle + 1;
    else high = middle;
  }
  return low;
}

function createRules(gameData = {}) {
  const constants = gameData.constants || {};
  const moveCatalog = Array.isArray(gameData.moves) ? gameData.moves : [];
  const moveById = new Map(moveCatalog.map((move) => [move.id, move]));

  const maxLevel = finiteOr(constants.maxLevel, 100);
  const shinyStatBonus = finiteOr(constants.shinyStatBonus, 0.1);
  const hpLevelScale = finiteOr(constants.hpLevelScale, 1.5);
  const hpLevelMax = finiteOr(constants.hpLevelMax, 2.5);
  const hpBoost = finiteOr(constants.hpBoost, 1.1);
  const rankStat = finiteOr(constants.rankStat, 1.15);
  const typeChart = constants.typeChart && typeof constants.typeChart === 'object'
    ? constants.typeChart
    : {};
  const statusMoveChance = finiteOr(constants.statusMoveChance, 0.3);
  const fullParaChance = finiteOr(constants.fullParaChance, 0.25);
  const thawChance = finiteOr(constants.thawChance, 0.2);
  const confusionSelfHit = finiteOr(constants.confusionSelfHit, 0.33);
  const maxRounds = Math.max(1, Math.trunc(finiteOr(constants.maxRounds, 200)));
  const statusFx = constants.statusFx && typeof constants.statusFx === 'object'
    ? constants.statusFx
    : {};
  const dotTurns = Math.max(1, finiteOr(statusFx.DOT_TURNS, 5));
  const paraTurns = Math.max(1, finiteOr(statusFx.PARA_TURNS, 3));
  const statusResist = constants.statusResist && typeof constants.statusResist === 'object'
    ? constants.statusResist
    : {};
  const resistStep = finiteOr(statusResist.STEP, 0.6);
  const resistFloor = finiteOr(statusResist.FLOOR, 0.25);
  const resistEdges = Math.max(1, Math.trunc(finiteOr(statusResist.EDGE_LANDS, 6)));
  const resistOn = new Set(Array.isArray(statusResist.ON)
    ? statusResist.ON
    : ['sleep', 'freeze', 'paralysis']);
  const eliteResist = constants.elite && typeof constants.elite.RESIST === 'object'
    ? constants.elite.RESIST
    : {};

  let edgeResistAverage = 0;
  for (let index = 0; index < resistEdges; index += 1) {
    edgeResistAverage += Math.max(resistFloor, resistStep ** index);
  }
  edgeResistAverage /= resistEdges;

  function resolveMove(value) {
    if (value == null) return null;
    if (typeof value === 'string') return moveById.get(value) || null;
    if (typeof value !== 'object') return null;
    if (value.move != null) return resolveMove(value.move);
    if (typeof value.id === 'string' && !value.type && !value.category) {
      return moveById.get(value.id) || value;
    }
    return value;
  }

  function moveCategory(move) {
    if (move?.category) return move.category;
    if (move?.cat === 'phys' || move?.cat === 'physical') return 'physical';
    if (move?.cat === 'spec' || move?.cat === 'special') return 'special';
    return 'status';
  }

  function statsOf(mon, options = {}) {
    const candidate = options.candidate !== false;
    const rank = Math.max(0, Math.trunc(finiteOr(
      options.rank !== undefined ? options.rank : mon?.rank,
      0,
    )));
    if (!mon?.stats) {
      return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    }

    const shiny = candidate && Boolean(mon.shinyEligible || mon.shiny);
    const multiplier = (shiny ? 1 + shinyStatBonus : 1) * (rankStat ** rank);
    const base = (key) => finiteOr(mon.stats[key], 0);
    const hpBase = Math.floor((2 * base('hp') * maxLevel) / 100) + maxLevel + 10;
    const other = (key) => Math.floor(
      (Math.floor((2 * base(key) * maxLevel) / 100) + 5) * multiplier,
    );

    return {
      hp: Math.floor(hpBase * multiplier),
      atk: other('atk'),
      def: other('def'),
      spa: other('spa'),
      spd: other('spd'),
      spe: other('spe'),
    };
  }

  function battleHp(mon, options = {}) {
    const candidate = options.candidate !== false;
    const zone = Boolean(options.zone);
    const rank = options.rank !== undefined ? options.rank : mon?.rank;
    const stats = statsOf(mon, { candidate, rank });
    const scale = Math.min(hpLevelMax, 1 + (hpLevelScale * maxLevel) / 100);
    return Math.floor(stats.hp * scale * (zone ? 1 : hpBoost));
  }

  function typeMultiplier(moveType, targetTypes) {
    const chartRow = typeChart[moveType];
    if (!chartRow) return 1;
    let multiplier = 1;
    for (const type of typeList(targetTypes)) {
      if (Object.hasOwn(chartRow, type)) multiplier *= chartRow[type];
    }
    return multiplier;
  }

  function damage(attacker, defender, moveInput, options = {}) {
    const move = resolveMove(moveInput);
    if (!move) return 0;
    const power = finiteOr(move.power, 0);
    if (power <= 0 || moveCategory(move) === 'status') return 0;

    const attackerCandidate = options.attackerCandidate !== false;
    const defenderCandidate = options.defenderCandidate !== false;
    const attackerRank = options.attackerRank !== undefined
      ? options.attackerRank
      : options.rank !== undefined
        ? options.rank
        : attacker?.rank;
    const defenderRank = options.defenderRank !== undefined
      ? options.defenderRank
      : options.rank !== undefined
        ? options.rank
        : defender?.rank;
    const attackerStats = statsOf(attacker, { candidate: attackerCandidate, rank: attackerRank });
    const defenderStats = statsOf(defender, { candidate: defenderCandidate, rank: defenderRank });
    const physical = moveCategory(move) === 'physical';
    const attackStat = physical ? attackerStats.atk : attackerStats.spa;
    const defenseStat = physical ? defenderStats.def : defenderStats.spd;
    const effectiveness = typeMultiplier(move.type, defender?.types || []);
    if (effectiveness === 0) return 0;

    const accuracy = move.accuracy == null ? 1 : finiteOr(move.accuracy, 0);
    if (accuracy <= 0) return 0;

    const stab = (attacker?.types || []).includes(move.type) ? 1.5 : 1;
    const base = (((2 * maxLevel) / 5 + 2) * power * attackStat) /
      Math.max(1, defenseStat) / 50 + 2;
    return roundOutput(base * stab * effectiveness * accuracy);
  }

  function bestAttack(attacker, defender, options = {}) {
    let best = null;
    let bestDealt = 0;
    for (const moveInput of attacker?.moves || []) {
      const move = resolveMove(moveInput);
      if (!move || moveCategory(move) === 'status' || finiteOr(move.power, 0) <= 0) continue;
      const dealt = damage(attacker, defender, move, options);
      if (dealt > bestDealt) {
        best = move;
        bestDealt = dealt;
      }
    }
    return best ? { move: best, dealt: bestDealt } : { move: null, dealt: 0 };
  }

  function canApplyStatus(target, status) {
    const immune = STATUS_IMMUNITIES[status];
    if (!immune) return true;
    return !typeList(target).some((type) => immune.includes(type));
  }

  function resistanceFor(status, resist) {
    const repeat = resistOn.has(status) ? edgeResistAverage : 1;
    const scalar = finiteOr(resist, 1);
    return Math.max(0, Math.min(1, repeat * scalar));
  }

  function emptyStatusMap() {
    return {
      burn: 0,
      poison: 0,
      paralysis: 0,
      sleep: 0,
      freeze: 0,
      confusion: 0,
    };
  }

  function moveStatusChanceMap(moveInput, target, resist = 1) {
    const map = emptyStatusMap();
    const move = resolveMove(moveInput);
    if (!move?.status || finiteOr(move.statusChance, 0) <= 0) return map;
    if (typeMultiplier(move.type, typeList(target)) === 0) return map;

    const accuracy = move.accuracy == null ? 1 : Math.max(0, Math.min(1, finiteOr(move.accuracy, 0)));
    const base = Math.max(0, Math.min(1, finiteOr(move.statusChance, 0))) * accuracy;
    if (base <= 0) return map;

    const statuses = move.status === 'tri'
      ? ['burn', 'paralysis', 'freeze']
      : [move.status];
    for (const status of statuses) {
      if (!Object.hasOwn(map, status) || !canApplyStatus(target, status)) continue;
      map[status] += (base / statuses.length) * resistanceFor(status, resist);
    }
    return map;
  }

  function totalStatusChance(map) {
    return clamp01(Object.values(map).reduce((sum, value) => sum + value, 0));
  }

  function statusChance(...args) {
    let target;
    let move;
    let resist = 1;

    if (args.length >= 3 && Array.isArray(args[0]?.types)) {
      target = args[1];
      move = resolveMove(args[2]);
      resist = args[3] ?? 1;
    } else {
      move = resolveMove(args[0]);
      target = args[1];
      resist = args[2] ?? 1;
    }

    if (!move) return 0;
    return roundOutput(totalStatusChance(moveStatusChanceMap(move, target, resist)));
  }

  function normalizeHeld(value) {
    if (value == null || value === false) return false;
    if (value === true) return true;
    if (typeof value === 'string') return value.length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value?.size === 'number') return value.size > 0;
    return Boolean(value);
  }

  function normalizeKinds(kinds) {
    if (kinds == null) return MAJOR_STATUSES;
    if (typeof kinds === 'string') return [kinds];
    if (Array.isArray(kinds)) return kinds;
    if (typeof kinds[Symbol.iterator] === 'function') return [...kinds];
    return MAJOR_STATUSES;
  }

  function buildStatusModel(attacker, target, bestInput, resist = 1) {
    const best = resolveMove(bestInput);
    const orderedStatusMoves = [];
    for (const moveInput of attacker?.moves || []) {
      const move = resolveMove(moveInput);
      if (!move?.status) continue;
      if (!(moveCategory(move) === 'status' || finiteOr(move.power, 0) <= 0)) continue;
      if (totalStatusChance(moveStatusChanceMap(move, target, resist)) <= 0) continue;
      orderedStatusMoves.push(move);
    }

    function selectStatusMove(hasMajor, confused) {
      for (let index = orderedStatusMoves.length - 1; index >= 0; index -= 1) {
        const move = orderedStatusMoves[index];
        if (move.status === 'confusion') {
          if (!confused) return move;
        } else if (!hasMajor) {
          return move;
        }
      }
      return null;
    }

    function breakdown(held, confused) {
      const hasMajor = normalizeHeld(held);
      const isConfused = Boolean(confused);
      const selected = selectStatusMove(hasMajor, isConfused);
      const moveShare = selected ? clamp01(statusMoveChance) : 0;
      const probabilities = emptyStatusMap();

      if (selected) {
        const selectedChances = moveStatusChanceMap(selected, target, resist);
        for (const status of Object.keys(probabilities)) {
          probabilities[status] += moveShare * selectedChances[status];
        }
      }

      const attackShare = 1 - moveShare;
      if (attackShare > 0 && best) {
        const attackChances = moveStatusChanceMap(best, target, resist);
        for (const status of Object.keys(probabilities)) {
          if (hasMajor && status !== 'confusion') continue;
          if (isConfused && status === 'confusion') continue;
          probabilities[status] += attackShare * attackChances[status];
        }
      }

      return {
        statusMoveShare: moveShare,
        probabilities,
      };
    }

    function rates(held = false, confused = false, kinds = MAJOR_STATUSES) {
      const hasMajor = normalizeHeld(held);
      const isConfused = Boolean(confused);
      const state = breakdown(hasMajor, isConfused);
      const selectedKinds = normalizeKinds(kinds);
      let major = 0;
      if (!hasMajor) {
        for (const kind of selectedKinds) {
          if (MAJOR_STATUSES.includes(kind)) major += state.probabilities[kind] || 0;
        }
      }
      const confusion = isConfused ? 0 : state.probabilities.confusion;
      return [
        roundOutput(clamp01(state.statusMoveShare)),
        roundOutput(clamp01(major)),
        roundOutput(clamp01(confusion)),
      ];
    }

    return { moves: orderedStatusMoves, rates, breakdown };
  }

  function statusRates(attacker, target, best, resist = 1) {
    const model = buildStatusModel(attacker, target, best, resist);
    return { moves: model.moves, rates: model.rates };
  }

  function roundsToKo(hit, rates) {
    if (hit == null || Number.isNaN(Number(hit))) return Infinity;
    const damageShare = Number(hit);
    if (!Number.isFinite(damageShare)) return damageShare === Infinity ? 1 : Infinity;
    if (!(damageShare > 0)) return Infinity;

    const rateFn = typeof rates === 'function'
      ? rates
      : typeof rates?.rates === 'function'
        ? rates.rates
        : null;
    const statusDuration = Math.max(1, Math.trunc(dotTurns));
    let states = new Map([['0,0', { held: 0, confused: 0, probability: 1 }]]);
    let totalDamage = 0;

    for (let round = 1; round <= maxRounds; round += 1) {
      let roundDamage = 0;
      const next = new Map();

      for (const state of states.values()) {
        const isHeld = state.held > 0;
        const isConfused = state.confused > 0;
        let tuple = null;
        if (rateFn) {
          try {
            tuple = rateFn(isHeld, isConfused, DOT_STATUSES);
          } catch {
            tuple = null;
          }
        }

        const statusMoveShare = clamp01(finiteOr(tuple?.[0], 0));
        const majorChance = clamp01(finiteOr(tuple?.[1], 0));
        const confusionChance = clamp01(finiteOr(tuple?.[2], 0));
        const directDamage = damageShare * (1 - statusMoveShare);
        const dotDamage = isHeld ? 1 / 8 : 0;
        roundDamage += state.probability * (directDamage + dotDamage);

        const heldTransitions = isHeld
          ? [{ held: state.held - 1, probability: 1 }]
          : [
            { held: 0, probability: 1 - majorChance },
            { held: statusDuration, probability: majorChance },
          ];
        const confusionTransitions = isConfused
          ? [{ confused: state.confused - 1, probability: 1 }]
          : [
            { confused: 0, probability: 1 - confusionChance },
            { confused: CONFUSION_DURATION, probability: confusionChance },
          ];

        for (const heldState of heldTransitions) {
          if (!(heldState.probability > 0)) continue;
          for (const confusionState of confusionTransitions) {
            if (!(confusionState.probability > 0)) continue;
            const probability = state.probability
              * heldState.probability
              * confusionState.probability;
            const key = `${heldState.held},${confusionState.confused}`;
            const existing = next.get(key);
            if (existing) existing.probability += probability;
            else {
              next.set(key, {
                held: heldState.held,
                confused: confusionState.confused,
                probability,
              });
            }
          }
        }
      }

      totalDamage += roundDamage;
      if (totalDamage >= 1 - 1e-12) return round;
      states = next;
      if (states.size === 0) return round;
    }

    return maxRounds;
  }

  function statusTaken(foe, target, options = {}) {
    const attackerCandidate = options.attackerCandidate ?? false;
    const defenderCandidate = options.defenderCandidate ?? true;
    const attackerRank = options.attackerRank !== undefined ? options.attackerRank : foe?.rank;
    const defenderRank = options.defenderRank !== undefined ? options.defenderRank : target?.rank;
    const foeDamage = finiteOr(options.foeDamage, 1);
    const resist = options.resist !== undefined
      ? finiteOr(options.resist, 1)
      : foe?.elite != null
        ? finiteOr(eliteResist[foe.elite], 1)
        : 1;
    const zone = Boolean(options.zone);

    const best = bestAttack(foe, target, {
      attackerCandidate,
      defenderCandidate,
      attackerRank,
      defenderRank,
    });
    const model = buildStatusModel(foe, target, best, resist);
    const b00 = model.breakdown(false, false);
    const b10 = model.breakdown(true, false);
    const b01 = model.breakdown(false, true);
    const b11 = model.breakdown(true, true);

    const freezeDuration = thawChance > 0 ? 1 / thawChance : dotTurns;
    const durations = {
      burn: dotTurns,
      poison: dotTurns,
      paralysis: paraTurns,
      sleep: 3,
      freeze: freezeDuration,
    };

    let majorOccupancy = 0;
    let confusionOccupancy = 0;
    let kindOccupancy = emptyStatusMap();
    for (let iteration = 0; iteration < 64; iteration += 1) {
      const applyRates = {};
      for (const status of MAJOR_STATUSES) {
        applyRates[status] = (1 - confusionOccupancy) * b00.probabilities[status]
          + confusionOccupancy * b01.probabilities[status];
      }

      let busy = 0;
      for (const status of MAJOR_STATUSES) {
        busy += applyRates[status] * durations[status];
      }
      const denominator = 1 + busy;
      const nextMajor = busy / denominator;
      const nextKinds = emptyStatusMap();
      for (const status of MAJOR_STATUSES) {
        nextKinds[status] = (applyRates[status] * durations[status]) / denominator;
      }

      const confusionRate = (1 - nextMajor) * b00.probabilities.confusion
        + nextMajor * b10.probabilities.confusion;
      const nextConfusion = (confusionRate * CONFUSION_AVERAGE_TURNS)
        / (1 + confusionRate * CONFUSION_AVERAGE_TURNS);

      const delta = Math.abs(nextMajor - majorOccupancy)
        + Math.abs(nextConfusion - confusionOccupancy);
      majorOccupancy = nextMajor;
      confusionOccupancy = nextConfusion;
      kindOccupancy = nextKinds;
      if (delta < 1e-12) break;
    }

    const targetHp = battleHp(target, {
      candidate: defenderCandidate,
      zone,
      rank: defenderRank,
    });
    const targetStats = statsOf(target, {
      candidate: defenderCandidate,
      rank: defenderRank,
    });
    const selfHitDamage = Math.max(
      1,
      Math.floor(
        (((2 * maxLevel) / 5 + 2) * 40 * targetStats.atk) / Math.max(1, targetStats.def) / 50 + 2,
      ),
    );

    const dotDamage = (kindOccupancy.burn + kindOccupancy.poison) * (targetHp / 8);
    const confusionDamage = confusionOccupancy * confusionSelfHit * selfHitDamage;
    const statusDamage = dotDamage + confusionDamage;

    const lostTurns = (
      kindOccupancy.paralysis * fullParaChance
      + kindOccupancy.sleep * (2 / 3)
      + kindOccupancy.freeze * ((freezeDuration - 1) / Math.max(1, freezeDuration))
      + confusionOccupancy * confusionSelfHit
    );
    const lost = Math.min(0.95, Math.max(0, lostTurns));

    const p00 = (1 - majorOccupancy) * (1 - confusionOccupancy);
    const p10 = majorOccupancy * (1 - confusionOccupancy);
    const p01 = (1 - majorOccupancy) * confusionOccupancy;
    const p11 = majorOccupancy * confusionOccupancy;
    const averageStatusMoveShare = (
      p00 * b00.statusMoveShare
      + p10 * b10.statusMoveShare
      + p01 * b01.statusMoveShare
      + p11 * b11.statusMoveShare
    );
    const direct = best && best.dealt > 0
      ? best.dealt * foeDamage * (1 - averageStatusMoveShare)
      : 0;
    const hit = Math.max(1, direct);

    return { hit, status: statusDamage, lost };
  }

  function hitsToKo(share) {
    if (share == null || Number.isNaN(Number(share))) return MAX_HITS;
    const value = Number(share);
    if (value <= 0) return MAX_HITS;
    if (value === Infinity) return 1;
    if (!Number.isFinite(value)) return MAX_HITS;
    if (!hitTable) hitTable = buildHitTable();

    const threshold = 1 / value;
    let expected = 1;
    for (let hits = 1; hits < MAX_HITS; hits += 1) {
      const row = hitTable[hits - 1];
      const survived = lowerBound(row, threshold) / HIT_SAMPLES;
      expected += survived;
    }
    return expected;
  }

  function chapterTime(candidate, opponents, options = {}) {
    if (!Array.isArray(opponents)) return [];
    const foeDamage = finiteOr(options.foeDamage, 1);
    const resist = finiteOr(options.resist, 1);
    const candidateRank = options.candidateRank !== undefined
      ? options.candidateRank
      : options.rank !== undefined
        ? options.rank
        : constants.rankMax ?? 5;
    const zone = Boolean(options.zone);
    const candidateStats = statsOf(candidate, { candidate: true, rank: candidateRank });
    const candidateHp = battleHp(candidate, {
      candidate: true,
      zone,
      rank: candidateRank,
    });

    return opponents.map((opponentInput) => {
      const foe = opponentInput?.mon ?? opponentInput;
      const opponentRank = options.opponentRank !== undefined
        ? options.opponentRank
        : opponentInput?.rank !== undefined
          ? opponentInput.rank
          : foe?.rank ?? 0;
      const foeHp = battleHp(foe, {
        candidate: false,
        zone,
        rank: opponentRank,
      });
      const foeStats = statsOf(foe, { candidate: false, rank: opponentRank });

      const candidateBest = bestAttack(candidate, foe, {
        attackerCandidate: true,
        defenderCandidate: false,
        attackerRank: candidateRank,
        defenderRank: opponentRank,
      });
      const candidateShare = candidateBest.dealt > 0 && foeHp > 0
        ? candidateBest.dealt / foeHp
        : 0;
      const candidateAttacks = hitsToKo(candidateShare);

      const candidateStatus = buildStatusModel(candidate, foe, candidateBest, resist);
      const candidateMoveShare = candidateStatus.rates(false, false)[0];

      const incoming = statusTaken(foe, candidate, {
        attackerCandidate: false,
        defenderCandidate: true,
        attackerRank: opponentRank,
        defenderRank: candidateRank,
        foeDamage,
        resist,
        zone,
      });
      const opponentStatus = statusTaken(candidate, foe, {
        attackerCandidate: true,
        defenderCandidate: false,
        attackerRank: candidateRank,
        defenderRank: opponentRank,
        foeDamage: 1,
        resist,
        zone,
      });

      const candidateActChance = Math.max(1e-9, (1 - candidateMoveShare) * (1 - incoming.lost));
      const roundsToKill = candidateAttacks / candidateActChance;
      const killRound = Math.max(1, Math.ceil(roundsToKill - 1e-12));
      const candidateFaster = candidateStats.spe > foeStats.spe;
      const opponentRoundsBeforeKill = candidateFaster ? Math.max(0, killRound - 1) : killRound;
      const damagePerRound = incoming.hit + incoming.status;
      const damageTaken = opponentRoundsBeforeKill * damagePerRound;

      if (damageTaken >= candidateHp - 1e-9) {
        const deathRound = damagePerRound > 0
          ? Math.max(1, Math.ceil(candidateHp / damagePerRound - 1e-12))
          : maxRounds;
        const candidateRoundsActed = candidateFaster
          ? deathRound
          : Math.max(0, deathRound - 1);
        const candidateActions = candidateRoundsActed * (1 - incoming.lost);
        const opponentActions = deathRound * (1 - opponentStatus.lost);
        return [Math.max(1, candidateActions + opponentActions), 1];
      }

      const candidateActions = killRound * (1 - incoming.lost);
      const opponentActions = opponentRoundsBeforeKill * (1 - opponentStatus.lost);
      const actions = Math.max(1, candidateActions + opponentActions);
      const hpShare = clamp01(damageTaken / Math.max(1, candidateHp));
      return [actions, hpShare];
    });
  }

  function chapterDeaths(costs, plan) {
    if (!Array.isArray(costs) || !Array.isArray(plan)) return 0;
    let deaths = 0;

    for (const run of plan) {
      if (!Array.isArray(run)) continue;
      for (const stretch of run) {
        if (!Array.isArray(stretch)) continue;
        let hp = 1;
        for (const opponentIndex of stretch) {
          const cost = Number(costs[opponentIndex]);
          if (!(cost > 0)) continue;
          if (!Number.isFinite(cost) || cost >= hp) {
            deaths += 1;
            hp = 1;
            continue;
          }
          hp -= cost;
        }
      }
    }

    return deaths;
  }

  return {
    statsOf,
    battleHp,
    typeMultiplier,
    damage,
    bestAttack,
    statusChance,
    statusRates,
    roundsToKo,
    statusTaken,
    hitsToKo,
    chapterTime,
    chapterDeaths,
    rng: createRng,
  };
}

module.exports = { createRules };

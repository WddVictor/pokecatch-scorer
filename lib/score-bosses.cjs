const { meanGrades, normalizeScores } = require('./normalize.cjs');

const MEAN_ROLL = 0.925 * (1 + (1 / 24) * 0.5);
const DEFAULT_TEAM_SIZE = 6;
const DEFAULT_ENEMY_HP_PER_ALLY = 0.7;
const DEFAULT_ELITE_RESIST = 0.6;
const DEFAULT_BOSS_HURT = 60;
const DEFAULT_BOSS_DOT_TURNS = 4;
const DEFAULT_PARA_BLOCK = 0.2;
const DEFAULT_PARA_TURNS = 3;
const DEFAULT_LOCK_TURNS = 2;
const DEFAULT_LOCK_CD = 2;
const DEFAULT_EDGE_LANDS = 6;
const DEFAULT_REPEAT_RESIST = (1 + 0.6 + 0.36 + 0.25 + 0.25 + 0.25) / 6;
const DEFAULT_LEGEND_COUNTER = 0.3;
const DEFAULT_LEGEND_RAGE = 8;
const DEFAULT_LEGEND_BURST = 1;
const DEFAULT_CONFUSION_SELF_HIT = 0.33;
const STATUS_ITERATIONS = 30;
const CONFUSION_AVERAGE_TURNS = 3.5;
const DOT_STATUSES = ['burn', 'poison'];
const PARALYSIS_STATUSES = ['paralysis'];
const LOCK_STATUSES = ['sleep', 'freeze'];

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

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function fadeAverage(fade, edgeLands) {
  if (!Array.isArray(fade) || fade.length === 0) return null;
  let total = 0;
  for (let index = 0; index < edgeLands; index += 1) {
    total += finiteOr(fade[Math.min(index, fade.length - 1)], 0);
  }
  return total / edgeLands;
}

function repeatResistAverage(statusResist) {
  if (!isPlainObject(statusResist)) return DEFAULT_REPEAT_RESIST;
  const step = finiteOr(statusResist.STEP, 0.6);
  const floor = finiteOr(statusResist.FLOOR, 0.25);
  const edgeLands = Math.max(
    1,
    Math.trunc(positiveOr(statusResist.EDGE_LANDS, DEFAULT_EDGE_LANDS)),
  );
  let total = 0;
  for (let index = 0; index < edgeLands; index += 1) {
    total += Math.max(floor, step ** index);
  }
  return total / edgeLands;
}

function steadyOccupancy(rate, turns) {
  const value = rate * turns;
  return value > 0 ? value / (1 + value) : 0;
}

function lockOccupancy(rate, lockTurns, lockCooldown) {
  const denominator = 1 + (lockTurns + lockCooldown) * rate;
  return denominator > 0 ? (lockTurns * rate) / denominator : 0;
}

function resolveMove(value, moveById) {
  if (value == null) return null;
  if (typeof value === 'string') return moveById.get(value) || null;
  if (typeof value !== 'object') return null;
  if (typeof value.id === 'string' && moveById.has(value.id)) return moveById.get(value.id);
  return value;
}

function isDamagingMove(move) {
  return Boolean(move)
    && move.category !== 'status'
    && finiteOr(move.power, 0) > 0;
}

function lowerMedianByPower(moves) {
  const sorted = [...moves].sort((left, right) => (
    finiteOr(left.power, 0) - finiteOr(right.power, 0)
  ));
  return sorted[(sorted.length - 1) >> 1];
}

function weakestByPower(moves) {
  let weakest = null;
  for (const move of moves) {
    if (!weakest || finiteOr(move.power, 0) < finiteOr(weakest.power, 0)) {
      weakest = move;
    }
  }
  return weakest;
}

function defaultCounterMove(bossMon, target, rules, moveById) {
  const resolvedMoves = [];
  for (const moveInput of bossMon?.moves || []) {
    const move = resolveMove(moveInput, moveById);
    if (!move || !isDamagingMove(move)) continue;
    if (rules.typeMultiplier(move.type, target?.types) <= 0) continue;
    if (!resolvedMoves.some((entry) => entry.id === move.id)) resolvedMoves.push(move);
  }
  if (resolvedMoves.length === 0) return null;
  const bossTypes = Array.isArray(bossMon?.types) ? bossMon.types : [];
  const stabMoves = resolvedMoves.filter((move) => bossTypes.includes(move.type));
  if (stabMoves.length > 0) return lowerMedianByPower(stabMoves);
  return weakestByPower(resolvedMoves);
}

function solveBossStatus(model, {
  majorTurns,
  paraTurns,
  lockTurns,
  lockCooldown,
  repeatResist,
}) {
  const rates = model.rates;
  const state00 = rates(false, false);
  const state10 = rates(true, false);
  const state01 = rates(false, true);
  const state11 = rates(true, true);
  const dotFree = rates(false, false, DOT_STATUSES)[1];
  const dotFreeConfused = rates(false, true, DOT_STATUSES)[1];
  const paraFree = rates(false, false, PARALYSIS_STATUSES)[1];
  const paraFreeConfused = rates(false, true, PARALYSIS_STATUSES)[1];
  const lockFree = rates(false, false, LOCK_STATUSES)[1];
  const lockFreeConfused = rates(false, true, LOCK_STATUSES)[1];

  let held = 0;
  let confused = 0;
  for (let iteration = 0; iteration < STATUS_ITERATIONS; iteration += 1) {
    const nextHeldRate = (1 - confused) * state00[1] + confused * state01[1];
    const confusionRate = (1 - held) * state00[2] + held * state10[2];
    const nextHeld = (nextHeldRate * majorTurns) / (1 + nextHeldRate * majorTurns);
    const nextConfused = (confusionRate * CONFUSION_AVERAGE_TURNS)
      / (1 + confusionRate * CONFUSION_AVERAGE_TURNS);
    held = nextHeld;
    confused = nextConfused;
  }

  const statusShare = clamp01(
    (1 - held) * (1 - confused) * state00[0]
    + held * (1 - confused) * state10[0]
    + (1 - held) * confused * state01[0]
    + held * confused * state11[0],
  );

  const majorRate = (1 - confused) * state00[1] + confused * state01[1];
  const dotRate = (1 - confused) * dotFree + confused * dotFreeConfused;
  const dot = majorRate > 0 ? (held * dotRate) / majorRate : 0;
  const paraRate = ((1 - confused) * paraFree + confused * paraFreeConfused) * repeatResist;
  const lockRate = ((1 - confused) * lockFree + confused * lockFreeConfused) * repeatResist;
  const para = steadyOccupancy(paraRate, paraTurns);
  const lock = lockOccupancy(lockRate, lockTurns, lockCooldown);

  return {
    statusShare,
    dot: clamp01(dot),
    para: clamp01(para),
    lock: clamp01(lock),
    confused: clamp01(confused),
  };
}

function scoreCandidate({
  candidate,
  candidateHpStat,
  bossMon,
  bossHp,
  bossDamageScale,
  zoneCounter,
  zoneBurst,
  settings,
  rules,
  moveById,
  moveIndex,
}) {
  const {
    teamSize,
    eliteResist,
    dotTurns,
    bossHurt,
    paraBlock,
    counterMult,
    rage,
    burstMult,
    confusionSelfHit,
  } = settings;

  const best = rules.bestAttack(candidate, bossMon, {
    attackerCandidate: true,
    defenderCandidate: false,
  });
  const bestMove = best.move || null;
  const bestMoveIndex = bestMove ? (moveIndex.get(bestMove.id) ?? -1) : -1;
  const hitShare = bossHp > 0 ? (MEAN_ROLL * best.dealt) / bossHp : 0;

  const statusModel = rules.statusRates(candidate, bossMon, best, eliteResist);
  const status = solveBossStatus(statusModel, {
    majorTurns: dotTurns,
    paraTurns: settings.paraTurns,
    lockTurns: settings.lockTurns,
    lockCooldown: settings.lockCooldown,
    repeatResist: settings.repeatResist,
  });
  const statusMoves = statusModel.moves.map((move) => moveIndex.get(move.id) ?? -1);
  const offenseRaw = hitShare * (1 - status.statusShare) + status.dot / bossHurt;

  const bossAttackOptions = {
    attackerCandidate: false,
    defenderCandidate: true,
  };
  const bossDamage = (move) => rules.damage(bossMon, candidate, move, bossAttackOptions) * bossDamageScale;
  const targeted = rules.bestAttack(bossMon, candidate, bossAttackOptions);
  const targetedMove = targeted.move || null;
  const targetedMoveIndex = targetedMove ? (moveIndex.get(targetedMove.id) ?? -1) : -1;
  const targetedDamage = targeted.dealt * bossDamageScale;

  const counterMove = zoneCounter || defaultCounterMove(bossMon, candidate, rules, moveById);
  const counterMoveIndex = counterMove ? (moveIndex.get(counterMove.id) ?? -1) : -1;
  const counterDamage = counterMove ? bossDamage(counterMove) : 0;

  // For an immune target, the client chooses a move against that target alone.
  const burstImmune = zoneBurst && rules.typeMultiplier(zoneBurst.type, candidate.types) === 0;
  const struggle = burstImmune && !targetedMove ? moveById.get('struggle') : null;
  const burstMove = (burstImmune ? null : zoneBurst) || targetedMove || struggle;
  const burstMoveIndex = burstMove ? (moveIndex.get(burstMove.id) ?? -1) : -1;
  let burstDamage = 0;
  if (burstMove) {
    burstDamage = targetedMove && burstMove.id === targetedMove.id
      ? targetedDamage
      : bossDamage(struggle ? { ...struggle, type: null } : burstMove);
  }

  const normalFactor = (1 - status.lock) * (1 - confusionSelfHit * status.confused);
  const counterFactor = Math.max(0, 1 - status.lock - paraBlock * status.para);
  const perRoundDamage = (
    (normalFactor * targetedDamage) / teamSize
    + counterFactor * counterMult * counterDamage
    + (teamSize / rage) * burstMult * burstDamage
  );
  const defenseRaw = perRoundDamage > 0 ? candidateHpStat / perRoundDamage : Infinity;

  return {
    offenseRaw,
    defenseRaw,
    tuple: [
      bestMoveIndex,
      hitShare,
      statusMoves,
      status.statusShare,
      offenseRaw,
      targetedMoveIndex,
      targetedDamage,
      counterMoveIndex,
      counterDamage,
      burstMoveIndex,
      burstDamage,
      defenseRaw,
      status.dot,
      status.para,
      status.lock,
      status.confused,
    ],
  };
}

function scoreBosses(gameData = {}, rules, options = {}) {
  if (!rules) throw new TypeError('rules is required');

  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const pokemon = Array.isArray(gameData.pokemon) ? gameData.pokemon : [];
  const candidates = options.candidates ?? pokemon;
  const moves = Array.isArray(gameData.moves) ? gameData.moves : [];
  const bosses = Array.isArray(gameData.bosses) ? gameData.bosses : [];
  const elite = isPlainObject(constants.elite) ? constants.elite : {};
  const legendZone = isPlainObject(constants.legendZone) ? constants.legendZone : {};
  const bossStatus = isPlainObject(constants.bossStatus) ? constants.bossStatus : {};
  const statusFx = isPlainObject(constants.statusFx) ? constants.statusFx : {};
  const statusResist = isPlainObject(constants.statusResist) ? constants.statusResist : {};

  const moveById = new Map(moves.map((move) => [move.id, move]));
  const moveIndex = new Map(moves.map((move, index) => [move.id, index]));
  const pokemonIndex = new Map(pokemon.map((mon, index) => [mon.id, index]));
  const candidateHpStats = candidates.map((mon) => rules.statsOf(mon, { candidate: true }).hp);
  const staticDamage = finiteOr(constants.enemyDamage?.static, 1);

  const eliteResist = finiteOr(
    elite.RESIST?.['5'] !== undefined ? elite.RESIST['5'] : elite.RESIST?.[5],
    DEFAULT_ELITE_RESIST,
  );
  const edgeLands = Math.max(
    1,
    Math.trunc(positiveOr(statusResist.EDGE_LANDS, DEFAULT_EDGE_LANDS)),
  );
  const fade = isPlainObject(bossStatus.FADE) ? bossStatus.FADE : {};
  const paraTurns = fadeAverage(fade.paralysis, edgeLands)
    ?? positiveOr(statusFx.PARA_TURNS, DEFAULT_PARA_TURNS);
  const fadeLockTurns = [fade.sleep, fade.freeze]
    .map((entry) => fadeAverage(entry, edgeLands))
    .filter((entry) => entry != null);
  const lockTurns = fadeLockTurns.length > 0
    ? fadeLockTurns.reduce((sum, entry) => sum + entry, 0) / fadeLockTurns.length
    : positiveOr(bossStatus.LOCK_MAX, DEFAULT_LOCK_TURNS);
  const lockCooldown = finiteOr(bossStatus.LOCK_CD, DEFAULT_LOCK_CD) + 1;
  const repeatResist = repeatResistAverage(statusResist);
  const settings = {
    teamSize: positiveOr(constants.teamSize, DEFAULT_TEAM_SIZE),
    enemyHpPerAlly: finiteOr(constants.enemyHpPerAlly, DEFAULT_ENEMY_HP_PER_ALLY),
    eliteResist,
    dotTurns: positiveOr(bossStatus.DOT_TURNS ?? statusFx.DOT_TURNS, DEFAULT_BOSS_DOT_TURNS),
    bossHurt: positiveOr(
      bossStatus.HURT ?? elite.HURT?.['5'] ?? elite.HURT?.[5],
      DEFAULT_BOSS_HURT,
    ),
    paraBlock: finiteOr(bossStatus.PARA_BLOCK, DEFAULT_PARA_BLOCK),
    paraTurns,
    lockTurns,
    lockCooldown,
    repeatResist,
    counterMult: finiteOr(legendZone.COUNTER, DEFAULT_LEGEND_COUNTER),
    rage: positiveOr(legendZone.RAGE, DEFAULT_LEGEND_RAGE),
    burstMult: finiteOr(legendZone.BURST, DEFAULT_LEGEND_BURST),
    confusionSelfHit: finiteOr(constants.confusionSelfHit, DEFAULT_CONFUSION_SELF_HIT),
  };

  const scoredBosses = bosses.map((bossEntry, bossIndex) => {
    const mon = pokemonIndex.get(bossEntry.pokemonId);
    if (mon == null) {
      throw new Error(`Unknown boss Pokémon ${bossEntry.pokemonId} for boss ${bossEntry.id}`);
    }
    const bossMon = { ...pokemon[mon], rank: bossEntry.rank ?? pokemon[mon].rank };
    const hp = rules.battleHp(bossMon, { candidate: false, zone: true });
    const bhp = hp
      * (1 + settings.enemyHpPerAlly * (settings.teamSize - 1))
      * finiteOr(bossEntry.hpMult, 1);
    const bossDamageScale = staticDamage * (finiteOr(bossEntry.powerMult, 1) || 1);
    const zoneCounter = resolveMove(bossEntry.counterMoveId, moveById);
    const zoneBurst = resolveMove(bossEntry.burstMoveId, moveById);
    const counter = zoneCounter ? (moveIndex.get(zoneCounter.id) ?? -1) : -1;
    const burst = zoneBurst ? (moveIndex.get(zoneBurst.id) ?? -1) : -1;

    const rawScores = [];
    const detailTuples = [];
    for (let index = 0; index < candidates.length; index += 1) {
      const pair = scoreCandidate({
        candidate: candidates[index],
        candidateHpStat: candidateHpStats[index],
        bossMon,
        bossHp: bhp,
        bossDamageScale,
        zoneCounter,
        zoneBurst,
        settings,
        rules,
        moveById,
        moveIndex,
      });
      rawScores.push({ offense: pair.offenseRaw, defense: pair.defenseRaw });
      if (!options.gradesOnly) detailTuples.push(pair.tuple);
    }

    const normalized = normalizeScores(rawScores, options.referenceMedians?.[bossIndex]);
    return {
      id: bossEntry.id,
      mon,
      region: bossEntry.region,
      hp,
      bhp,
      counter,
      burst,
      grades: { o: normalized.o, d: normalized.d },
      med: { o: normalized.med.o, d: normalized.med.d },
      x: detailTuples,
    };
  });

  const meanMedians = (key) => {
    if (scoredBosses.length === 0) return 0;
    const total = scoredBosses.reduce((sum, boss) => sum + boss.med[key], 0);
    return total / scoredBosses.length;
  };

  return {
    bosses: scoredBosses,
    grades: {
      o: meanGrades(scoredBosses.map((boss) => boss.grades.o)),
      d: meanGrades(scoredBosses.map((boss) => boss.grades.d)),
    },
    med: {
      o: meanMedians('o'),
      d: meanMedians('d'),
    },
  };
}

module.exports = { scoreBosses };

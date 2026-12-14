const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const MOVE_CATEGORIES = new Set(['physical', 'special', 'status']);
const CONSTANT_KEYS = [
  'maxLevel',
  'shinyStatBonus',
  'hpLevelScale',
  'hpLevelMax',
  'hpBoost',
  'enemyHpPerAlly',
  'accCurve',
  'multiHit',
  'multiHitOdds',
  'moveBlacklist',
  'movePowerOverrides',
  'signaturePower',
  'rankMax',
  'rankStat',
  'teamApart',
  'singleForms',
  'typeChart',
  'statusFx',
  'bossStatus',
  'elite',
  'legendZone',
  'underground',
  'tower',
  'stageOdds',
  'gymHpMult',
  'gymDamage',
  'gymTeamExp',
  'enemyDamage',
];
const TOWER_KEYS = [
  'maxDex',
  'bossEvery',
  'bossTop',
  'size',
  'rankMax',
  'rankStat',
  'rankCurve',
  'levelStart',
  'levelStep',
  'levelMax',
];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function requireBilingualNames(names, label) {
  if (
    !isPlainObject(names)
    || typeof names.zh !== 'string'
    || !names.zh.trim()
    || typeof names.en !== 'string'
    || !names.en.trim()
  ) {
    throw new Error(`Missing bilingual names for ${label}`);
  }
}

function requireFiniteNumber(value, label) {
  if (!Number.isFinite(Number(value))) throw new Error(`Invalid ${label}`);
}

function requireType(type, typeKeys, label) {
  if (typeof type !== 'string' || !typeKeys.has(type)) {
    throw new Error(`${label} references unknown type ${String(type)}`);
  }
}

function validateGameData(gameData, options = {}) {
  const strict = Boolean(options?.strict);
  const warnings = [];
  if (!isPlainObject(gameData)) throw new Error('GameData must be an object');

  const topLevelKeys = [
    'meta',
    'constants',
    'pokemon',
    'moves',
    'bosses',
    'biomes',
    'tower',
    'league',
    'chasm',
    'regions',
  ];
  for (const key of topLevelKeys) {
    if (!hasOwn(gameData, key)) throw new Error(`Missing GameData.${key}`);
  }

  if (!isPlainObject(gameData.meta)) throw new Error('Missing GameData.meta');
  for (const key of ['clientVersion', 'clientSha', 'zhSha', 'enSha', 'generatedAt']) {
    if (typeof gameData.meta[key] !== 'string' || !gameData.meta[key].trim()) {
      throw new Error(`Missing GameData.meta.${key}`);
    }
  }
  if (Number.isNaN(new Date(gameData.meta.generatedAt).getTime())) {
    throw new Error('GameData.meta.generatedAt must be a valid timestamp');
  }

  if (!isPlainObject(gameData.constants)) throw new Error('Missing GameData.constants');
  for (const key of CONSTANT_KEYS) {
    if (!hasOwn(gameData.constants, key)) throw new Error(`Missing constants.${key}`);
  }
  if (!isPlainObject(gameData.constants.typeChart)) {
    throw new Error('constants.typeChart must be an object');
  }

  for (const key of ['pokemon', 'moves', 'bosses', 'biomes', 'league', 'regions']) {
    if (!Array.isArray(gameData[key])) throw new Error(`GameData.${key} must be an array`);
  }
  if (!isPlainObject(gameData.tower)) throw new Error('GameData.tower must be an object');
  if (!isPlainObject(gameData.chasm)) throw new Error('GameData.chasm must be an object');

  if (strict && gameData.pokemon.length === 0) {
    throw new Error('GameData pokemon roster is empty (strict mode)');
  }
  if (!strict && gameData.pokemon.length === 0) {
    warnings.push('Pokemon roster is empty');
  }

  const typeKeys = new Set(Object.keys(gameData.constants.typeChart));
  for (const [type, chart] of Object.entries(gameData.constants.typeChart)) {
    if (!isPlainObject(chart)) throw new Error(`Invalid type chart row ${type}`);
    for (const [target, multiplier] of Object.entries(chart)) {
      if (!typeKeys.has(target)) throw new Error(`Type chart row ${type} references unknown type ${target}`);
      if (!Number.isFinite(Number(multiplier))) throw new Error(`Invalid type chart multiplier ${type}:${target}`);
    }
  }

  const regionKeys = new Set();
  for (const region of gameData.regions) {
    if (!isPlainObject(region)) throw new Error('Invalid region entry');
    if (typeof region.key !== 'string' || !region.key) throw new Error('Region is missing key');
    if (regionKeys.has(region.key)) throw new Error(`Duplicate region key ${region.key}`);
    regionKeys.add(region.key);
    requireBilingualNames(region.names, `region ${region.key}`);
    if (!Array.isArray(region.dex) || region.dex.length < 2) {
      throw new Error(`Invalid dex range for region ${region.key}`);
    }
    requireFiniteNumber(region.dex[0], `dex start for region ${region.key}`);
    requireFiniteNumber(region.dex[1], `dex end for region ${region.key}`);
  }

  const moveIds = new Set();
  for (const move of gameData.moves) {
    if (!isPlainObject(move)) throw new Error('Invalid move entry');
    if (typeof move.id !== 'string' || !move.id) throw new Error('Move is missing id');
    if (moveIds.has(move.id)) throw new Error(`Duplicate move id ${move.id}`);
    moveIds.add(move.id);
    requireBilingualNames(move.names, `move ${move.id}`);
    requireType(move.type, typeKeys, `Move ${move.id}`);
    if (!MOVE_CATEGORIES.has(move.category)) {
      throw new Error(`Move ${move.id} has invalid category ${String(move.category)}`);
    }
    if (!Number.isFinite(Number(move.power)) || Number(move.power) < 0) {
      throw new Error(`Invalid power for move ${move.id}`);
    }
    if (!Number.isFinite(Number(move.accuracy)) || Number(move.accuracy) < 0 || Number(move.accuracy) > 1) {
      throw new Error(`Invalid accuracy for move ${move.id}`);
    }
    if (
      !Number.isFinite(Number(move.statusChance))
      || Number(move.statusChance) < 0
      || Number(move.statusChance) > 1
    ) {
      throw new Error(`Invalid statusChance for move ${move.id}`);
    }
    if (move.status != null && typeof move.status !== 'string') {
      throw new Error(`Invalid status for move ${move.id}`);
    }
  }

  const pokemonIds = new Set();
  for (const pokemon of gameData.pokemon) {
    if (!isPlainObject(pokemon)) throw new Error('Invalid pokemon entry');
    const id = Number(pokemon.id);
    if (!Number.isFinite(id)) throw new Error('Pokemon is missing id');
    if (pokemonIds.has(id)) throw new Error(`Duplicate pokemon id ${id}`);
    pokemonIds.add(id);
    requireBilingualNames(pokemon.names, `pokemon ${id}`);
    if (!Array.isArray(pokemon.types) || pokemon.types.length === 0) {
      throw new Error(`Pokemon ${id} is missing types`);
    }
    for (const type of pokemon.types) requireType(type, typeKeys, `Pokemon ${id}`);
    if (!isPlainObject(pokemon.stats)) throw new Error(`Pokemon ${id} is missing stats`);
    for (const stat of STAT_KEYS) {
      if (!Number.isFinite(Number(pokemon.stats[stat])) || Number(pokemon.stats[stat]) < 0) {
        throw new Error(`Pokemon ${id} has invalid ${stat} stat`);
      }
    }
    if (typeof pokemon.region !== 'string' || !regionKeys.has(pokemon.region)) {
      throw new Error(`Pokemon ${id} references unknown region ${String(pokemon.region)}`);
    }
    if (!Array.isArray(pokemon.moves)) throw new Error(`Pokemon ${id} moves must be an array`);
    for (const moveId of pokemon.moves) {
      if (typeof moveId !== 'string' || !moveIds.has(moveId)) {
        throw new Error(`Pokemon ${id} references unknown move ${String(moveId)}`);
      }
    }
  }

  const bossIds = new Set();
  for (const boss of gameData.bosses) {
    if (!isPlainObject(boss)) throw new Error('Invalid boss entry');
    const id = Number(boss.id);
    if (!Number.isFinite(id)) throw new Error('Boss is missing id');
    if (bossIds.has(id)) throw new Error(`Duplicate boss id ${id}`);
    bossIds.add(id);
    const pokemonId = Number(boss.pokemonId);
    if (!pokemonIds.has(pokemonId)) {
      throw new Error(`Boss ${id} references unknown pokemon ${String(boss.pokemonId)}`);
    }
    if (typeof boss.region !== 'string' || !regionKeys.has(boss.region)) {
      throw new Error(`Boss ${id} references unknown region ${String(boss.region)}`);
    }
    if (!Number.isFinite(Number(boss.hpMult)) || Number(boss.hpMult) <= 0) {
      throw new Error(`Boss ${id} has invalid hpMult`);
    }
    for (const key of ['counterMoveId', 'burstMoveId']) {
      const moveId = boss[key];
      if (moveId == null) continue;
      if (typeof moveId !== 'string' || !moveIds.has(moveId)) {
        throw new Error(`Boss ${id} references unknown move ${String(moveId)}`);
      }
    }
  }

  const biomeIds = new Set();
  for (const biome of gameData.biomes) {
    if (!isPlainObject(biome)) throw new Error('Invalid biome entry');
    if (typeof biome.id !== 'string' || !biome.id) throw new Error('Biome is missing id');
    if (biomeIds.has(biome.id)) throw new Error(`Duplicate biome id ${biome.id}`);
    biomeIds.add(biome.id);
    requireBilingualNames(biome.names, `biome ${biome.id}`);
    if (!Array.isArray(biome.types) || biome.types.length === 0) {
      throw new Error(`Biome ${biome.id} is missing types`);
    }
    for (const type of biome.types) requireType(type, typeKeys, `Biome ${biome.id}`);
    if (!Array.isArray(biome.guardIds)) throw new Error(`Biome ${biome.id} guardIds must be an array`);
    for (const guardId of biome.guardIds) {
      if (!pokemonIds.has(Number(guardId))) {
        throw new Error(`Biome ${biome.id} references unknown pokemon ${String(guardId)}`);
      }
    }
  }

  for (const key of TOWER_KEYS) {
    if (!hasOwn(gameData.tower, key)) throw new Error(`Missing tower.${key}`);
  }
  for (const key of TOWER_KEYS.filter((name) => name !== 'rankCurve')) {
    requireFiniteNumber(gameData.tower[key], `tower.${key}`);
  }
  if (!Array.isArray(gameData.tower.rankCurve) || gameData.tower.rankCurve.length === 0) {
    throw new Error('Invalid tower.rankCurve');
  }
  for (const row of gameData.tower.rankCurve) {
    if (
      !Array.isArray(row)
      || row.length < 2
      || !Number.isFinite(Number(row[0]))
      || !Number.isFinite(Number(row[1]))
    ) {
      throw new Error('Invalid tower.rankCurve');
    }
  }

  for (const trainer of gameData.league) {
    if (!isPlainObject(trainer)) throw new Error('Invalid league entry');
    if (typeof trainer.region !== 'string' || !regionKeys.has(trainer.region)) {
      throw new Error(`League trainer references unknown region ${String(trainer.region)}`);
    }
    if (typeof trainer.leaderKey !== 'string' || !trainer.leaderKey) {
      throw new Error('League trainer is missing leaderKey');
    }
    requireBilingualNames(trainer.names, `league trainer ${trainer.region}:${trainer.leaderKey}`);
    requireType(trainer.type, typeKeys, `League trainer ${trainer.region}:${trainer.leaderKey}`);
    if (typeof trainer.champion !== 'boolean') {
      throw new Error(`League trainer ${trainer.region}:${trainer.leaderKey} has invalid champion flag`);
    }
    if (!Array.isArray(trainer.team) || trainer.team.length === 0) {
      throw new Error(`League trainer ${trainer.region}:${trainer.leaderKey} team must be non-empty`);
    }
    for (const pokemonId of trainer.team) {
      if (!pokemonIds.has(Number(pokemonId))) {
        throw new Error(
          `League trainer ${trainer.region}:${trainer.leaderKey} references unknown pokemon ${String(pokemonId)}`,
        );
      }
    }
    if (!Number.isFinite(Number(trainer.power)) || Number(trainer.power) <= 0) {
      throw new Error(`League trainer ${trainer.region}:${trainer.leaderKey} has invalid power`);
    }
  }

  const chasm = gameData.chasm;
  if (typeof chasm.region !== 'string' || !regionKeys.has(chasm.region)) {
    throw new Error(`Chasm references unknown region ${String(chasm.region)}`);
  }
  if (typeof chasm.key !== 'string' || !chasm.key) throw new Error('Chasm is missing key');
  requireBilingualNames(chasm.names, 'chasm names');
  requireBilingualNames(chasm.leaderNames, 'chasm leaderNames');
  requireBilingualNames(chasm.firstNames, 'chasm firstNames');
  if (!Number.isFinite(Number(chasm.power)) || Number(chasm.power) <= 0) {
    throw new Error('Chasm has invalid power');
  }
  if (!Array.isArray(chasm.segments)) throw new Error('Chasm segments must be an array');
  if (chasm.segments.length === 0) warnings.push('Chasm has no encounter segments');
  for (const [segmentIndex, segment] of chasm.segments.entries()) {
    if (!Array.isArray(segment)) throw new Error(`Chasm segment ${segmentIndex} must be an array`);
    if (segment.length === 0) warnings.push(`Chasm segment ${segmentIndex} is empty`);
    for (const entry of segment) {
      if (!isPlainObject(entry)) throw new Error(`Invalid entry in chasm segment ${segmentIndex}`);
      const pokemonId = Number(entry.pokemonId);
      if (!pokemonIds.has(pokemonId)) {
        throw new Error(
          `Chasm segment ${segmentIndex} references unknown pokemon ${String(entry.pokemonId)}`,
        );
      }
      if (!Number.isFinite(Number(entry.weight)) || Number(entry.weight) <= 0) {
        throw new Error(`Chasm segment ${segmentIndex} has invalid weight`);
      }
    }
  }
  if (!Array.isArray(chasm.segmentCounts)) {
    throw new Error('Chasm segmentCounts must be an array');
  }
  if (chasm.segmentCounts.length !== chasm.segments.length) {
    if (chasm.segments.length > 0) {
      throw new Error('Chasm segmentCounts length must match segments length');
    }
    warnings.push('Chasm segmentCounts is non-empty without segments');
  }
  for (const [segmentIndex, count] of chasm.segmentCounts.entries()) {
    if (!Number.isFinite(Number(count)) || Number(count) < 0) {
      throw new Error(`Chasm segmentCounts has invalid count at segment ${segmentIndex}`);
    }
  }
  if (!Array.isArray(chasm.bossTeam)) throw new Error('Chasm bossTeam must be an array');
  if (chasm.bossTeam.length === 0) warnings.push('Chasm has no boss team');
  for (const entry of chasm.bossTeam) {
    if (!isPlainObject(entry)) throw new Error('Invalid chasm bossTeam entry');
    const pokemonId = Number(entry.pokemonId);
    if (!pokemonIds.has(pokemonId)) {
      throw new Error(`Chasm bossTeam references unknown pokemon ${String(entry.pokemonId)}`);
    }
    if (!Number.isFinite(Number(entry.level)) || Number(entry.level) <= 0) {
      throw new Error(`Chasm bossTeam has invalid level for pokemon ${pokemonId}`);
    }
  }

  return { warnings };
}

module.exports = { validateGameData };

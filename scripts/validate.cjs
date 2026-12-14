const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const MOVE_CATEGORIES = new Set(['physical', 'special', 'status']);
const TOP_LEVEL_KEYS = [
  'meta',
  'constants',
  'types',
  'chart',
  'regions',
  'pokemon',
  'moves',
  'bosses',
  'biomes',
  'tower',
  'league',
  'chasm',
];
const META_KEYS = ['built', 'version', 'clientVersion', 'clientSha', 'zhSha', 'enSha'];
const CONSTANT_KEYS = [
  'gradeK',
  'statusChance',
  'bossTick',
  'teamSize',
  'counterMult',
  'rageHits',
  'burstMult',
  'guardMult',
  'fightsPerGuard',
  'paraBlock',
  'confusionSelfHit',
];
const REGION_KEYS = ['key', 'names', 'dex'];
const POKEMON_KEYS = [
  'id',
  'dex',
  'names',
  'types',
  'rarity',
  'shiny',
  'region',
  'stats',
  'hp',
  'mv',
];
const MOVE_KEYS = [
  'id',
  'names',
  'type',
  'category',
  'power',
  'accuracy',
  'status',
  'statusChance',
];
const BOSS_KEYS = ['mon', 'region', 'hp', 'bhp', 'counter', 'burst', 'o', 'd', 'med', 'x'];
const BIOME_KEYS = [
  'id',
  'names',
  'types',
  'guards',
  'opponents',
  'o',
  'd',
  'med',
  'x',
  'best',
  'teams',
];
const TOWER_KEYS = ['opponents', 'o', 'd', 's', 'med', 'x'];
const LEAGUE_KEYS = ['region', 'name', 'type', 'champion', 'team', 'o', 'med', 'x'];
const CHASM_KEYS = [
  'name',
  'leader',
  'first',
  'power',
  'rank',
  'wipe',
  'opponents',
  'team',
  'o',
  'med',
  'x',
];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireKeys(value, keys, label) {
  if (!isPlainObject(value)) throw new Error(`${label} must be an object`);
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) throw new Error(`Missing ${label}.${key}`);
  }
}

function requireArray(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function requireNonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

function requireFiniteNumber(value, label, bounds = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid ${label}: expected a finite number, got ${String(value)}`);
  }
  if (bounds.min !== undefined && value < bounds.min) {
    throw new Error(`Invalid ${label}: expected at least ${bounds.min}, got ${value}`);
  }
  if (bounds.max !== undefined && value > bounds.max) {
    throw new Error(`Invalid ${label}: expected at most ${bounds.max}, got ${value}`);
  }
  return value;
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

function requireIndex(value, length, label, options = {}) {
  if (options.allowNone && value === -1) return;
  if (!Number.isInteger(value) || value < 0 || value >= length) {
    throw new Error(
      `Invalid ${label}: dangling index ${String(value)} outside 0..${length - 1}`,
    );
  }
}

function requireIndexArray(values, length, label) {
  requireArray(values, label);
  values.forEach((value, index) => {
    requireIndex(value, length, `${label}[${index}]`);
  });
}

function requireGradeArray(values, expectedLength, label) {
  requireArray(values, label);
  if (values.length !== expectedLength) {
    throw new Error(
      `Invalid ${label} length: expected ${expectedLength}, got ${values.length}`,
    );
  }
  values.forEach((value, index) => {
    if (
      typeof value !== 'number'
      || !Number.isFinite(value)
      || value < 0
      || value > 200
    ) {
      throw new Error(
        `Invalid ${label}[${index}]: final grade must be finite 0..200, got ${String(value)}`,
      );
    }
  });
}

function requireDetailArray(values, expectedLength, label) {
  requireArray(values, label);
  if (values.length !== expectedLength) {
    throw new Error(
      `Invalid ${label} length: expected ${expectedLength}, got ${values.length}`,
    );
  }
}

function requireMedian(value, keys, label) {
  requireKeys(value, keys, label);
  for (const key of keys) {
    requireFiniteNumber(value[key], `${label}.${key}`);
  }
}

function validateBuiltDate(value) {
  requireNonEmptyString(value, 'meta.built');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new Error(`Invalid meta.built: expected YYYY-MM-DD, got ${value}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid meta.built date: ${value}`);
  }
}

function validateScores(scores, options = {}) {
  const strict = Boolean(options?.strict);
  const warnings = [];
  if (!isPlainObject(scores)) throw new Error('SCORES must be an object');
  requireKeys(scores, TOP_LEVEL_KEYS, 'SCORES');

  requireKeys(scores.meta, META_KEYS, 'meta');
  validateBuiltDate(scores.meta.built);
  for (const key of ['version', 'clientVersion', 'clientSha', 'zhSha', 'enSha']) {
    requireNonEmptyString(scores.meta[key], `meta.${key}`);
  }

  requireKeys(scores.constants, CONSTANT_KEYS, 'constants');
  for (const key of CONSTANT_KEYS) {
    requireFiniteNumber(scores.constants[key], `constants.${key}`);
  }
  if (!(scores.constants.gradeK > 0)) {
    throw new Error('Invalid constants.gradeK: expected a positive number');
  }
  if (!(scores.constants.teamSize > 0)) {
    throw new Error('Invalid constants.teamSize: expected a positive number');
  }
  if (!(scores.constants.rageHits > 0)) {
    throw new Error('Invalid constants.rageHits: expected a positive number');
  }
  if (!(scores.constants.fightsPerGuard > 0)) {
    throw new Error('Invalid constants.fightsPerGuard: expected a positive number');
  }

  requireArray(scores.types, 'types');
  if (scores.types.length === 0) throw new Error('types must not be empty');
  const typeSet = new Set();
  scores.types.forEach((type, index) => {
    requireNonEmptyString(type, `types[${index}]`);
    if (typeSet.has(type)) throw new Error(`Duplicate type ${type}`);
    typeSet.add(type);
  });

  if (!isPlainObject(scores.chart)) throw new Error('chart must be an object');
  for (const [rowType, row] of Object.entries(scores.chart)) {
    if (!typeSet.has(rowType)) {
      throw new Error(`Type chart row ${rowType} is not listed in types`);
    }
    if (!isPlainObject(row)) {
      throw new Error(`Type chart row ${rowType} must be an object`);
    }
    for (const [targetType, multiplier] of Object.entries(row)) {
      if (!typeSet.has(targetType)) {
        throw new Error(`Type chart row ${rowType} references unknown type ${targetType}`);
      }
      requireFiniteNumber(multiplier, `chart.${rowType}.${targetType}`, { min: 0 });
    }
  }

  requireArray(scores.regions, 'regions');
  const regionKeys = new Set();
  scores.regions.forEach((region, index) => {
    const label = `regions[${index}]`;
    requireKeys(region, REGION_KEYS, label);
    requireNonEmptyString(region.key, `${label}.key`);
    if (regionKeys.has(region.key)) {
      throw new Error(`Duplicate region key ${region.key}`);
    }
    regionKeys.add(region.key);
    requireBilingualNames(region.names, `region ${region.key}`);
    requireArray(region.dex, `${label}.dex`);
    if (region.dex.length !== 2) {
      throw new Error(`Invalid ${label}.dex length: expected 2, got ${region.dex.length}`);
    }
    requireFiniteNumber(region.dex[0], `${label}.dex[0]`, { min: 0 });
    requireFiniteNumber(region.dex[1], `${label}.dex[1]`, { min: 0 });
    if (region.dex[0] > region.dex[1]) {
      throw new Error(`Invalid ${label}.dex range: ${region.dex[0]} > ${region.dex[1]}`);
    }
  });

  requireArray(scores.moves, 'moves');
  const moveIds = new Set();
  scores.moves.forEach((move, index) => {
    const label = isPlainObject(move) && typeof move.id === 'string'
      ? `move ${move.id}`
      : `moves[${index}]`;
    requireKeys(move, MOVE_KEYS, label);
    requireNonEmptyString(move.id, `${label}.id`);
    if (moveIds.has(move.id)) throw new Error(`Duplicate move id ${move.id}`);
    moveIds.add(move.id);
    requireBilingualNames(move.names, label);
    if (!typeSet.has(move.type)) {
      throw new Error(`${label} references unknown type ${String(move.type)}`);
    }
    if (!Object.hasOwn(scores.chart, move.type)) {
      throw new Error(`${label} type ${move.type} is missing from chart`);
    }
    if (!MOVE_CATEGORIES.has(move.category)) {
      throw new Error(`${label} has invalid category ${String(move.category)}`);
    }
    requireFiniteNumber(move.power, `${label}.power`, { min: 0 });
    requireFiniteNumber(move.accuracy, `${label}.accuracy`, { min: 0, max: 1 });
    if (move.status !== null && (typeof move.status !== 'string' || !move.status.trim())) {
      throw new Error(`${label} has invalid status ${String(move.status)}`);
    }
    requireFiniteNumber(move.statusChance, `${label}.statusChance`, { min: 0, max: 1 });
  });

  requireArray(scores.pokemon, 'pokemon');
  const pokemonCount = scores.pokemon.length;
  if (pokemonCount === 0) warnings.push('Pokemon roster is empty');
  const pokemonIds = new Set();
  scores.pokemon.forEach((pokemon, index) => {
    const label = isPlainObject(pokemon) && pokemon.id != null
      ? `pokemon ${pokemon.id}`
      : `pokemon[${index}]`;
    requireKeys(pokemon, POKEMON_KEYS, label);
    requireFiniteNumber(pokemon.id, `${label}.id`, { min: 0 });
    if (pokemonIds.has(pokemon.id)) {
      throw new Error(`Duplicate pokemon id ${pokemon.id}`);
    }
    pokemonIds.add(pokemon.id);
    requireFiniteNumber(pokemon.dex, `${label}.dex`, { min: 0 });
    requireBilingualNames(pokemon.names, label);
    requireArray(pokemon.types, `${label}.types`);
    if (pokemon.types.length === 0) throw new Error(`${label} is missing types`);
    const seenTypes = new Set();
    pokemon.types.forEach((type) => {
      if (!typeSet.has(type)) {
        throw new Error(`${label} references unknown type ${String(type)}`);
      }
      if (seenTypes.has(type)) throw new Error(`${label} has duplicate type ${type}`);
      seenTypes.add(type);
    });
    requireNonEmptyString(pokemon.rarity, `${label}.rarity`);
    if (typeof pokemon.shiny !== 'boolean') {
      throw new Error(`${label}.shiny must be a boolean`);
    }
    if (!regionKeys.has(pokemon.region)) {
      throw new Error(`${label} references unknown region ${String(pokemon.region)}`);
    }
    requireKeys(pokemon.stats, STAT_KEYS, `${label}.stats`);
    for (const stat of STAT_KEYS) {
      requireFiniteNumber(pokemon.stats[stat], `${label}.stats.${stat}`, { min: 0 });
    }
    requireFiniteNumber(pokemon.hp, `${label}.hp`, { min: 0 });
    requireArray(pokemon.mv, `${label}.mv`);
    pokemon.mv.forEach((moveIndex, movePosition) => {
      requireIndex(
        moveIndex,
        scores.moves.length,
        `${label} move index mv[${movePosition}]`,
      );
    });
  });

  requireArray(scores.bosses, 'bosses');
  scores.bosses.forEach((boss, index) => {
    const label = `bosses[${index}]`;
    requireKeys(boss, BOSS_KEYS, label);
    requireIndex(boss.mon, pokemonCount, `${label}.mon`);
    if (!regionKeys.has(boss.region)) {
      throw new Error(`${label} references unknown region ${String(boss.region)}`);
    }
    requireFiniteNumber(boss.hp, `${label}.hp`, { min: 0 });
    requireFiniteNumber(boss.bhp, `${label}.bhp`, { min: 0 });
    requireIndex(boss.counter, scores.moves.length, `${label}.counter`, { allowNone: true });
    requireIndex(boss.burst, scores.moves.length, `${label}.burst`, { allowNone: true });
    requireGradeArray(boss.o, pokemonCount, `${label}.o`);
    requireGradeArray(boss.d, pokemonCount, `${label}.d`);
    requireMedian(boss.med, ['o', 'd'], `${label}.med`);
    requireDetailArray(boss.x, pokemonCount, `${label}.x`);
  });

  requireArray(scores.biomes, 'biomes');
  const biomeIds = new Set();
  scores.biomes.forEach((biome, index) => {
    const label = `biomes[${index}]`;
    requireKeys(biome, BIOME_KEYS, label);
    requireNonEmptyString(biome.id, `${label}.id`);
    if (biomeIds.has(biome.id)) throw new Error(`Duplicate biome id ${biome.id}`);
    biomeIds.add(biome.id);
    requireBilingualNames(biome.names, `biome ${biome.id}`);
    requireArray(biome.types, `${label}.types`);
    if (biome.types.length === 0) throw new Error(`biome ${biome.id} is missing types`);
    for (const type of biome.types) {
      if (!typeSet.has(type)) {
        throw new Error(`biome ${biome.id} references unknown type ${String(type)}`);
      }
    }
    requireIndexArray(biome.guards, pokemonCount, `${label}.guards`);
    requireFiniteNumber(biome.opponents, `${label}.opponents`, { min: 0 });
    requireGradeArray(biome.o, pokemonCount, `${label}.o`);
    requireGradeArray(biome.d, pokemonCount, `${label}.d`);
    requireMedian(biome.med, ['o', 'd'], `${label}.med`);
    requireDetailArray(biome.x, pokemonCount, `${label}.x`);
    requireIndexArray(biome.best, pokemonCount, `${label}.best`);
    requireArray(biome.teams, `${label}.teams`);
    biome.teams.forEach((team, teamIndex) => {
      requireIndexArray(team, pokemonCount, `${label}.teams[${teamIndex}]`);
    });
  });

  requireKeys(scores.tower, TOWER_KEYS, 'tower');
  const tower = scores.tower;
  requireFiniteNumber(tower.opponents, 'tower.opponents', { min: 0 });
  requireGradeArray(tower.o, pokemonCount, 'tower.o');
  requireGradeArray(tower.d, pokemonCount, 'tower.d');
  requireGradeArray(tower.s, pokemonCount, 'tower.s');
  requireMedian(tower.med, ['o', 'd', 's'], 'tower.med');
  requireDetailArray(tower.x, pokemonCount, 'tower.x');

  requireArray(scores.league, 'league');
  scores.league.forEach((trainer, index) => {
    const label = `league[${index}]`;
    requireKeys(trainer, LEAGUE_KEYS, label);
    if (!regionKeys.has(trainer.region)) {
      throw new Error(`${label} references unknown region ${String(trainer.region)}`);
    }
    requireBilingualNames(trainer.name, `league trainer ${index}`);
    if (!typeSet.has(trainer.type)) {
      throw new Error(`${label} references unknown type ${String(trainer.type)}`);
    }
    if (typeof trainer.champion !== 'boolean') {
      throw new Error(`${label}.champion must be a boolean`);
    }
    requireIndexArray(trainer.team, pokemonCount, `${label}.team`);
    requireGradeArray(trainer.o, pokemonCount, `${label}.o`);
    requireMedian(trainer.med, ['o'], `${label}.med`);
    requireDetailArray(trainer.x, pokemonCount, `${label}.x`);
  });

  requireKeys(scores.chasm, CHASM_KEYS, 'chasm');
  const chasm = scores.chasm;
  requireBilingualNames(chasm.name, 'chasm name');
  requireBilingualNames(chasm.leader, 'chasm leader');
  requireBilingualNames(chasm.first, 'chasm first');
  requireFiniteNumber(chasm.power, 'chasm.power', { min: 0 });
  requireFiniteNumber(chasm.rank, 'chasm.rank', { min: 0 });
  requireFiniteNumber(chasm.wipe, 'chasm.wipe', { min: 0 });
  requireFiniteNumber(chasm.opponents, 'chasm.opponents', { min: 0 });
  requireIndexArray(chasm.team, pokemonCount, 'chasm.team');
  requireGradeArray(chasm.o, pokemonCount, 'chasm.o');
  requireMedian(chasm.med, ['o'], 'chasm.med');
  requireDetailArray(chasm.x, pokemonCount, 'chasm.x');

  if (strict) {
    if (pokemonCount <= 600) {
      throw new Error(
        `Strict validation requires more than 600 Pokemon in roster (got ${pokemonCount})`,
      );
    }
    if (scores.moves.length <= 300) {
      throw new Error(
        `Strict validation requires more than 300 moves (got ${scores.moves.length})`,
      );
    }
    if (scores.bosses.length <= 40) {
      throw new Error(
        `Strict validation requires more than 40 bosses (got ${scores.bosses.length})`,
      );
    }
    if (scores.biomes.length !== 6) {
      throw new Error(
        `Strict validation requires exactly 6 biomes (got ${scores.biomes.length})`,
      );
    }
    if (tower.opponents <= 200) {
      throw new Error(
        `Strict validation requires more than 200 Tower opponents (got ${tower.opponents})`,
      );
    }
    if (scores.league.length <= 20) {
      throw new Error(
        `Strict validation requires more than 20 League trainers (got ${scores.league.length})`,
      );
    }
  }

  return { warnings };
}

module.exports = { validateScores };

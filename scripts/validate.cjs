const { TASTE_STATS } = require('../lib/rules.cjs');
const { CLIENT_PACK_LOCALES, LOCALE_CODES } = require('../docs/i18n.js');
const STAT_KEYS = ['hp', ...TASTE_STATS];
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
];
const META_KEYS = ['built', 'version', 'clientVersion', 'clientSha', 'packs'];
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
const REGION_KEYS = ['key', 'dex'];
const POKEMON_KEYS = [
  'id',
  'dex',
  'types',
  'rarity',
  'shiny',
  'mega',
  'region',
  'stats',
  'hp',
  'hp5',
  'mv',
];
const MOVE_KEYS = [
  'id',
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
const TOWER_KEYS = ['opponents', 'efficiency', 'costs', 'o', 'd', 's', 'med', 'x'];
const LEAGUE_KEYS = ['region', 'type', 'champion', 'team', 'o', 'med', 'x'];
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

function validateFullTastes(tastes, pokemonCount, { tasteCap = 0.2, tasteMaxLikes = 2 }) {
  requireArray(tastes, 'full.tastes');
  if (tastes.length !== pokemonCount) {
    throw new Error(
      `Invalid full.tastes length: expected ${pokemonCount}, got ${tastes.length}`,
    );
  }
  tastes.forEach((taste, index) => {
    const label = `full.tastes[${index}]`;
    requireKeys(taste, ['down', 'delta'], label);
    const hasRates = Object.hasOwn(taste, 'boosts');
    if (hasRates && !isPlainObject(taste.boosts)) throw new Error('Invalid ' + label + '.boosts');
    const boosts = hasRates
      ? Object.entries(taste.boosts)
      : requireArray(taste.ups, label + '.ups').map((stat) => [stat, tasteCap]);
    const likes = new Set(boosts.map(([stat]) => stat));
    if (!likes.size || likes.size > tasteMaxLikes || likes.size !== boosts.length) {
      throw new Error('Invalid ' + label + ': expected distinct liked flavors');
    }
    if (!TASTE_STATS.includes(taste.down) || likes.has(taste.down)) {
      throw new Error('Invalid ' + label + '.down');
    }
    let total = 0;
    for (const [stat, boost] of boosts) {
      if (!TASTE_STATS.includes(stat)) throw new Error('Invalid ' + label + '.boosts stat ' + stat);
      requireFiniteNumber(boost, label + '.boosts.' + stat);
      if (boost <= 0) throw new Error('Invalid ' + label + '.boosts.' + stat);
      total += boost;
    }
    if (hasRates && total > tasteCap) throw new Error('Invalid ' + label + ': exceeds the shared taste cap');
    requireFiniteNumber(taste.delta, `${label}.delta`, { min: -200, max: 200 });
  });
}

function requireTasteModes(values, label, modes) {
  requireKeys(values, modes, label);
  if (Object.keys(values).length !== modes.length) {
    throw new Error('Invalid ' + label + ': expected values for the available modes');
  }
}

function validateTasteModes(values, label, modes, max) {
  requireTasteModes(values, label, modes);
  for (const mode of modes) {
    requireFiniteNumber(values[mode], label + '.' + mode, { min: -200, max });
  }
}

function validateTastePair(taste, label) {
  requireKeys(taste, ['up', 'down'], label);
  if (taste.up === taste.down || !TASTE_STATS.includes(taste.up) || !TASTE_STATS.includes(taste.down)) {
    throw new Error('Invalid ' + label + ': expected two distinct flavor stats');
  }
}

// sanitizeDetail rounds each gain and the gap independently to four significant digits.
function detailRoundingError(value) {
  if (value === 0) return 0;
  const magnitude = Math.abs(value);
  const halfStep = 0.5 * 10 ** (Math.floor(Math.log10(magnitude)) - 3);
  return halfStep + 2 * Number.EPSILON * magnitude;
}

function validateTaste(taste, label, modes, { unified, recommendations, hasBestPairs, pokemonCount }) {
  validateTastePair(taste, label);
  if (recommendations) {
    requireKeys(taste, ['deltas', 'gaps', 'overall'], label);
    validateTasteModes(taste.deltas, label + '.deltas', modes, 200);
    validateTasteModes(taste.gaps, label + '.gaps', modes, 0);
    requireFiniteNumber(taste.overall, label + '.overall');
    if (hasBestPairs) {
      requireTasteModes(taste.bestByMode, label + '.bestByMode', modes);
      for (const mode of modes) {
        const best = taste.bestByMode[mode];
        const path = label + '.bestByMode.' + mode;
        validateTastePair(best, path);
        const gain = taste.deltas[mode];
        const gap = taste.gaps[mode];
        requireFiniteNumber(best.delta, path + '.delta', { min: gain, max: 200 });
        if (Object.keys(best).length !== 3) throw new Error('Invalid ' + path + ': unexpected field');
        const samePair = best.up === taste.up && best.down === taste.down;
        const tolerance = detailRoundingError(gain) + detailRoundingError(best.delta) + detailRoundingError(gap);
        if (samePair !== (gap === 0) || (samePair && best.delta !== gain)
          || Math.abs(gain - best.delta - gap) > tolerance) {
          throw new Error('Invalid ' + path + ': inconsistent with the recommendation');
        }
      }
    }
    if (Object.keys(taste).length !== (hasBestPairs ? 6 : 5)) throw new Error('Invalid ' + label + ': unexpected field');
  } else if (unified || Object.hasOwn(taste, 'deltas')) {
    validateTasteModes(taste.deltas, label + '.deltas', modes, 200);
    const hasStrengthRank = Object.hasOwn(taste, 'strengthRank');
    if (hasStrengthRank && (!Number.isInteger(taste.strengthRank) || taste.strengthRank < 1 || taste.strengthRank > pokemonCount)) {
      throw new Error('Invalid ' + label + '.strengthRank');
    }
    if (Object.keys(taste).length !== (hasStrengthRank ? 4 : 3)) {
      throw new Error('Invalid ' + label + ': expected one flavor pair and gains for the available modes');
    }
  } else {
    requireFiniteNumber(taste.delta, label + '.delta', { min: -200, max: 200 });
  }
}

function validateModeBundle(scores, bundle, {
  pokemonCount,
  regionKeys,
  typeSet,
  labelPrefix = '',
}) {
  requireArray(bundle.bosses, `${labelPrefix}bosses`);
  bundle.bosses.forEach((boss, index) => {
    const label = `${labelPrefix}bosses[${index}]`;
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

  requireArray(bundle.biomes, `${labelPrefix}biomes`);
  const biomeIds = new Set();
  bundle.biomes.forEach((biome, index) => {
    const label = `${labelPrefix}biomes[${index}]`;
    requireKeys(biome, BIOME_KEYS, label);
    requireNonEmptyString(biome.id, `${label}.id`);
    if (biomeIds.has(biome.id)) throw new Error(`Duplicate biome id ${biome.id}`);
    biomeIds.add(biome.id);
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

  requireKeys(bundle.tower, TOWER_KEYS, `${labelPrefix}tower`);
  const tower = bundle.tower;
  // Archived dual-board bundles predate the explicit floor.
  if ((scores.full == null || Object.hasOwn(tower, 'floor'))
    && (!Number.isSafeInteger(tower.floor) || tower.floor < 1)) {
    throw new Error(`Invalid ${labelPrefix}tower.floor: expected a positive integer`);
  }
  requireFiniteNumber(tower.opponents, `${labelPrefix}tower.opponents`, { min: 0 });
  requireGradeArray(tower.o, pokemonCount, `${labelPrefix}tower.o`);
  requireGradeArray(tower.d, pokemonCount, `${labelPrefix}tower.d`);
  requireGradeArray(tower.s, pokemonCount, `${labelPrefix}tower.s`);
  requireGradeArray(tower.efficiency, pokemonCount, `${labelPrefix}tower.efficiency`);
  requireDetailArray(tower.costs, pokemonCount, `${labelPrefix}tower.costs`);
  tower.costs.forEach((cost, i) => requireFiniteNumber(cost, `${labelPrefix}tower.costs[${i}]`, { min: 0 }));
  requireMedian(tower.med, ['o', 'd', 's', 'efficiency'], `${labelPrefix}tower.med`);
  requireDetailArray(tower.x, pokemonCount, `${labelPrefix}tower.x`);

  requireArray(bundle.league, `${labelPrefix}league`);
  bundle.league.forEach((trainer, index) => {
    const label = `${labelPrefix}league[${index}]`;
    requireKeys(trainer, LEAGUE_KEYS, label);
    if (!regionKeys.has(trainer.region)) {
      throw new Error(`${label} references unknown region ${String(trainer.region)}`);
    }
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

  return { tower };
}

function validateGraduation(scores) {
  const { pokemon, graduation } = scores;
  const { normalize, rosterMedian } = require('../lib/normalize.cjs');
  const owner = pokemon.findIndex(mon => mon.id === 493);
  const forms = pokemon.flatMap((mon, i) => mon.dex === 493 ? [i] : []);
  const base = pokemon.flatMap((mon, i) => mon.dex !== 493 || i === owner ? [i] : []);
  if (graduation.model !== 'graduation-v1' || graduation.candidates !== base.length || graduation.batches !== 3) {
    throw new Error('Invalid graduation model or candidate count');
  }
  if (forms.length) {
    const links = pokemon[owner]?.forms;
    if (!pokemon[owner]?.ranked || !Array.isArray(links) || links[0] !== owner
      || links.length !== forms.length || !forms.every(i => links.includes(i))) {
      throw new Error('Invalid Arceus plate links');
    }
  }
  for (const [i, mon] of pokemon.entries()) {
    const plate = mon.dex === 493 && i !== owner;
    if (plate ? (mon.owner !== owner || mon.ranked !== false
        || JSON.stringify(mon.taste) !== JSON.stringify(pokemon[owner].taste))
      : mon.owner != null) throw new Error('Invalid plate owner or shared taste for ' + mon.id);
    if (mon.forms && i !== owner) throw new Error('Unexpected plate list for ' + mon.id);
    const { taste, tasteChange } = mon;
    if (!taste?.bestByMode) throw new Error('Missing taste recommendation for ' + mon.id);
    if (tasteChange) {
      validateTastePair(tasteChange, 'tasteChange');
      requireFiniteNumber(tasteChange.gain, 'tasteChange.gain', { min: 0.25 });
      if (tasteChange.up === taste.up && tasteChange.down === taste.down) {
        throw new Error('Unchanged recommendation flagged as a taste change for ' + mon.id);
      }
    }
    const { bosses, biomes, tower } = taste.deltas;
    const weighted = (a,b,c) => (2*a + 2*b + c) / 5;
    const tolerance = detailRoundingError(taste.overall)
      + weighted(...[bosses, biomes, tower].map(detailRoundingError));
    if (Math.abs(taste.overall - weighted(bosses, biomes, tower)) > tolerance + 1e-10) {
      throw new Error('Invalid taste.overall for ' + mon.id);
    }
  }

  // Reconstruct the exported scores independently from the final battle metrics.
  // The form aliases are present in the matrices but cannot vote on a median.
  function verify(entry, label, field, inputs) {
    const metrics = entry.x.map((row, i) => {
      if (!Array.isArray(row) || !isPlainObject(row.at(-1))) throw Error('Missing ' + label + ' metrics at ' + i);
      const value = (key, min = 0, max = 1) => requireFiniteNumber(row.at(-1)[key],
        label + '[' + i + '].' + key, { min, max: max + 1e-10 });
      return inputs(value);
    });
    const grades = entry[field];
    requireGradeArray(grades, pokemon.length, label + '.' + field);
    const match = (actual, expected, key) => {
      if (!Number.isFinite(actual) || Math.abs(actual - expected) > 1e-8) throw Error('Inconsistent ' + label + ' ' + key);
    };
    const components = metrics[0].map((_, j) => {
      const raw = metrics.map(values => values[j]);
      const median = rosterMedian(base.map(i => raw[i]));
      match(entry.graduationMedians?.[j], median, 'median');
      return normalize(raw, median);
    });
    grades.forEach((grade, i) => {
      let expected = components[0][i];
      if (components.length === 2) {
        const detail = entry.x[i].at(-1);
        match(detail.winGrade, expected, 'winGrade');
        match(detail.efficiencyGrade, components[1][i], 'efficiencyGrade');
        expected = 0.7 * expected + 0.3 * components[1][i];
      }
      match(grade, expected, 'grade at ' + i);
      if (pokemon[i].owner != null) match(grade, grades[owner], 'plate grade');
    });
  }
  scores.bosses.forEach((entry, j) => verify(entry, 'bosses[' + j + ']', 'g',
    v => [1 + (v('win') - v('reference')), 1 + v('efficiency', -1)]));
  scores.biomes.forEach((entry, j) => {
    verify(entry, 'biomes[' + j + ']', 'g', v => [v('depth', 0, 401) / v('reference', Number.MIN_VALUE, 401)]);
    if ([...entry.best, ...entry.teams.flat()].some(i => pokemon[i].owner != null)) {
      throw new Error('Unexpected plate in Underground team');
    }
  });
  verify(scores.tower, 'tower', 'efficiency', v => [1 + (v('ko', 0, 3) + v('hp')) / 4]);
  scores.league.forEach((entry, j) => verify(entry, 'league[' + j + ']', 'o',
    v => [v('win') / v('turns', Number.MIN_VALUE, Infinity)]));
}

function validateScores(scores, options = {}) {
  const strict = Boolean(options?.strict);
  const warnings = [];
  if (!isPlainObject(scores)) throw new Error('SCORES must be an object');
  requireKeys(scores, TOP_LEVEL_KEYS, 'SCORES');

  requireKeys(scores.meta, META_KEYS, 'meta');
  validateBuiltDate(scores.meta.built);
  for (const key of ['version', 'clientVersion', 'clientSha']) {
    requireNonEmptyString(scores.meta[key], `meta.${key}`);
  }
  if (!isPlainObject(scores.meta.packs)) {
    throw new Error('meta.packs must be an object');
  }
  for (const code of CLIENT_PACK_LOCALES) {
    requireNonEmptyString(scores.meta.packs[code], `meta.packs.${code}`);
  }

  requireKeys(scores.constants, CONSTANT_KEYS, 'constants');
  for (const key of CONSTANT_KEYS) {
    requireFiniteNumber(scores.constants[key], `constants.${key}`);
  }
  if (Object.hasOwn(scores.constants, 'rankStat')) {
    requireFiniteNumber(scores.constants.rankStat, 'constants.rankStat', { min: 1 });
  }
  if (Object.hasOwn(scores.constants, 'fullShinyBonus')) {
    requireFiniteNumber(scores.constants.fullShinyBonus, 'constants.fullShinyBonus', { min: 0, max: 1 });
  }
  if (Object.hasOwn(scores.constants, 'tasteCap')) {
    requireFiniteNumber(scores.constants.tasteCap, 'constants.tasteCap', { min: Number.MIN_VALUE, max: 1 });
  }
  if (Object.hasOwn(scores.constants, 'tasteDislike')) {
    requireFiniteNumber(scores.constants.tasteDislike, 'constants.tasteDislike', { min: 0, max: 1 });
  }
  if (Object.hasOwn(scores.constants, 'tasteMaxLikes') && ![1, 2].includes(scores.constants.tasteMaxLikes)) {
    throw new Error('Invalid constants.tasteMaxLikes');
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
  const legacyFullTastes = scores.full != null && Object.hasOwn(scores.full, 'tastes');
  const unifiedTastes = scores.full != null && !legacyFullTastes;
  const hasTastes = unifiedTastes || scores.pokemon.some((pokemon) => Object.hasOwn(pokemon ?? {}, 'taste'));
  const hasBestPairs = scores.pokemon.some((pokemon) => Object.hasOwn(pokemon?.taste ?? {}, 'bestByMode'));
  const hasRecommendations = hasBestPairs || scores.pokemon.some((pokemon) => {
    const taste = pokemon?.taste ?? {};
    return Object.hasOwn(taste, 'gaps') || Object.hasOwn(taste, 'overall');
  });
  if (hasRecommendations && legacyFullTastes) {
    throw new Error('Invalid full.tastes: cannot coexist with per-form taste recommendations');
  }
  const tasteModes = ['bosses', 'biomes', 'tower', 'league'].filter((mode) => (
    mode === 'tower' || scores[mode]?.length > 0
  ));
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
    if (hasTastes) {
      validateTaste(pokemon.taste, label + '.taste', tasteModes, {
        unified: unifiedTastes, recommendations: hasRecommendations, hasBestPairs, pokemonCount,
      });
    }
    requireFiniteNumber(pokemon.dex, `${label}.dex`, { min: 0 });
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
    if (Object.hasOwn(pokemon, 'collectionBonus')) {
      requireFiniteNumber(pokemon.collectionBonus, `${label}.collectionBonus`, { min: 0 });
    }
    if (typeof pokemon.mega !== 'boolean') {
      throw new Error(`${label}.mega must be a boolean`);
    }
    if (Object.hasOwn(pokemon, 'ranked') && typeof pokemon.ranked !== 'boolean') {
      throw new Error(`${label}.ranked must be a boolean`);
    }
    if (!regionKeys.has(pokemon.region)) {
      throw new Error(`${label} references unknown region ${String(pokemon.region)}`);
    }
    requireKeys(pokemon.stats, STAT_KEYS, `${label}.stats`);
    for (const stat of STAT_KEYS) {
      requireFiniteNumber(pokemon.stats[stat], `${label}.stats.${stat}`, { min: 0 });
    }
    requireFiniteNumber(pokemon.hp, `${label}.hp`, { min: 0 });
    requireFiniteNumber(pokemon.hp5, `${label}.hp5`, { min: 0 });
    requireArray(pokemon.mv, `${label}.mv`);
    pokemon.mv.forEach((moveIndex, movePosition) => {
      requireIndex(
        moveIndex,
        scores.moves.length,
        `${label} move index mv[${movePosition}]`,
      );
    });
  });

  const { tower } = validateModeBundle(scores, scores, {
    pokemonCount,
    regionKeys,
    typeSet,
  });
  if (scores.graduation) validateGraduation(scores);
  if (scores.forecasts || options?.requireForecasts) require('./forecasts.cjs').validateForecasts(scores);
  if (scores.full != null) {
    if (!isPlainObject(scores.full)) throw new Error('full must be an object');
    requireKeys(scores.full, ['bosses', 'biomes', 'tower', 'league'], 'full');
    if (legacyFullTastes) validateFullTastes(scores.full.tastes, pokemonCount, scores.constants);
    validateModeBundle(scores, scores.full, {
      pokemonCount,
      regionKeys,
      typeSet,
      labelPrefix: 'full.',
    });
  }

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
    const expected = options.biomeIds;
    if (scores.biomes.length < 6 || (expected && (
      scores.biomes.length !== expected.length
      || scores.biomes.some((biome, i) => biome.id !== expected[i])
    ))) {
      throw new Error('Strict validation requires all Underground biomes in client order');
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

function validateLocaleNameList(values, expectedLength, label) {
  requireArray(values, label);
  if (values.length !== expectedLength) {
    throw new Error(
      `Invalid ${label} length: expected ${expectedLength}, got ${values.length}`,
    );
  }
  values.forEach((value, index) => {
    requireNonEmptyString(value, `${label}[${index}]`);
  });
}

function validateLocaleNames(locales, scores) {
  if (!isPlainObject(locales)) throw new Error('Locale names must be an object');
  if (!isPlainObject(scores)) throw new Error('SCORES must be an object');
  const pokemonCount = requireArray(scores.pokemon, 'pokemon').length;
  const movesCount = requireArray(scores.moves, 'moves').length;
  const trainersCount = requireArray(scores.league, 'league').length;

  for (const code of LOCALE_CODES) {
    const locale = locales[code];
    if (!isPlainObject(locale)) {
      throw new Error(`Missing locale names for ${code}`);
    }
    if (locale.code !== code) {
      throw new Error(`Locale names code mismatch: expected ${code}, got ${String(locale.code)}`);
    }
    if (!isPlainObject(locale.names)) {
      throw new Error(`Missing localized name groups for ${code}`);
    }
    validateLocaleNameList(locale.names.pokemon, pokemonCount, `${code}.names.pokemon`);
    validateLocaleNameList(locale.names.moves, movesCount, `${code}.names.moves`);
    validateLocaleNameList(locale.names.trainers, trainersCount, `${code}.names.trainers`);
    if (!isPlainObject(locale.names.biomes)) {
      throw new Error(`Missing localized biome names for ${code}`);
    }
    for (const biome of scores.biomes || []) {
      requireNonEmptyString(
        locale.names.biomes[biome.id],
        `${code}.names.biomes.${biome.id}`,
      );
    }
    if (!isPlainObject(locale.names.regions)) {
      throw new Error(`Missing localized region names for ${code}`);
    }
    for (const region of scores.regions || []) {
      requireNonEmptyString(
        locale.names.regions[region.key],
        `${code}.names.regions.${region.key}`,
      );
    }
  }
  return { warnings: [] };
}

module.exports = { validateScores, validateLocaleNames, validateTastePair };

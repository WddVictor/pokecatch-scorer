const { TASTE_STATS, createRules } = require('../lib/rules.cjs');
const { CLIENT_PACK_LOCALES, LOCALES } = require('../docs/i18n.js');
const pkg = require('../package.json');

const CANONICAL_TYPES = [
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy',
];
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

function formatBuiltDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year
      || check.getUTCMonth() !== month - 1
      || check.getUTCDate() !== day
    ) {
      throw new Error(`Invalid build date: ${value}`);
    }
    return value;
  }

  const date = value == null
    ? new Date()
    : value instanceof Date
      ? value
      : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid build timestamp: ${String(value)}`);
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function sanitizeValue(value, transformNumber, ancestors) {
  if (typeof value === 'number') return transformNumber(value);
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new Error('Cannot serialize cyclic score detail');
    ancestors.add(value);
    const result = value.map((entry) => sanitizeValue(entry, transformNumber, ancestors));
    ancestors.delete(value);
    return result;
  }
  if (isPlainObject(value)) {
    if (ancestors.has(value)) throw new Error('Cannot serialize cyclic score detail');
    ancestors.add(value);
    const result = {};
    for (const [key, entry] of Object.entries(value)) {
      result[key] = sanitizeValue(entry, transformNumber, ancestors);
    }
    ancestors.delete(value);
    return result;
  }
  return value;
}

function sanitizeRaw(value, ancestors = new WeakSet()) {
  return sanitizeValue(
    value,
    (number) => (Number.isFinite(number) ? number : null),
    ancestors,
  );
}

function sanitizeDetail(value, ancestors = new WeakSet()) {
  return sanitizeValue(
    value,
    (number) => {
      if (!Number.isFinite(number)) return null;
      if (Number.isInteger(number)) return number;
      return Number(number.toPrecision(4));
    },
    ancestors,
  );
}

function localizedName(names, code, label) {
  const value = isPlainObject(names) ? names[code] : null;
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Missing localized name for ${label} (${code})`);
  }
  return value;
}

function requireArray(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function gradeArray(values, expectedLength, label) {
  if (!Array.isArray(values)) {
    throw new Error(`Missing final grade array ${label}`);
  }
  if (values.length !== expectedLength) {
    throw new Error(
      `Invalid final grade array ${label} length: expected ${expectedLength}, got ${values.length}`,
    );
  }
  return values.map((value, index) => {
    if (
      typeof value !== 'number'
      || !Number.isFinite(value)
      || value < 0
      || value > 200
    ) {
      throw new Error(
        `Invalid final grade ${label}[${index}]: expected finite 0..200, got ${String(value)}`,
      );
    }
    return Math.round(value * 10) / 10;
  });
}

function buildConstants(gameData) {
  const constants = isPlainObject(gameData.constants) ? gameData.constants : {};
  const bossStatus = isPlainObject(constants.bossStatus) ? constants.bossStatus : {};
  const legendZone = isPlainObject(constants.legendZone) ? constants.legendZone : {};
  const underground = isPlainObject(constants.underground) ? constants.underground : {};
  const teamSize = positiveOr(constants.teamSize, 6);
  const rageHits = positiveOr(legendZone.RAGE, 8);
  const burst = finiteOr(legendZone.BURST, 1);

  return {
    gradeK: Math.log2(3),
    statusChance: finiteOr(constants.statusMoveChance, 0.3),
    bossTick: 1 / positiveOr(bossStatus.HURT, 60),
    teamSize,
    counterMult: finiteOr(legendZone.COUNTER, 0.3),
    rageHits,
    burstMult: (teamSize / rageHits) * burst,
    guardMult: positiveOr(underground.GUARD_MULT, 2),
    fightsPerGuard: positiveOr(underground.GUARD_EVERY, 10),
    paraBlock: finiteOr(bossStatus.PARA_BLOCK, 0.2),
    confusionSelfHit: finiteOr(constants.confusionSelfHit, 0.33),
    rankStat: positiveOr(constants.rankStat, 1.15),
  };
}

function buildMeta(gameData, meta) {
  const source = isPlainObject(gameData.meta) ? gameData.meta : {};
  const supplied = isPlainObject(meta) ? meta : {};
  const sourcePacks = isPlainObject(source.packs) ? source.packs : {};
  const suppliedPacks = isPlainObject(supplied.packs) ? supplied.packs : {};
  const packs = {};
  for (const code of CLIENT_PACK_LOCALES) {
    const value = suppliedPacks[code] ?? sourcePacks[code];
    if (typeof value === 'string' && value.trim()) packs[code] = value;
  }
  return {
    built: formatBuiltDate(supplied.built ?? source.generatedAt),
    version: typeof supplied.version === 'string' && supplied.version
      ? supplied.version
      : pkg.version,
    clientVersion: supplied.clientVersion ?? source.clientVersion ?? null,
    clientSha: supplied.clientSha ?? source.clientSha ?? null,
    packs,
  };
}

function readBosses(scored) {
  if (Array.isArray(scored.bosses)) return scored.bosses;
  if (Array.isArray(scored.bosses?.bosses)) return scored.bosses.bosses;
  throw new Error('Scored data is missing bosses');
}

function readBiomes(scored) {
  if (Array.isArray(scored.underground?.biomes)) return scored.underground.biomes;
  if (Array.isArray(scored.biomes?.biomes)) return scored.biomes.biomes;
  if (Array.isArray(scored.biomes)) return scored.biomes;
  throw new Error('Scored data is missing Underground biomes');
}

function readTower(scored) {
  if (isPlainObject(scored.tower)) return scored.tower;
  throw new Error('Scored data is missing tower scores');
}

function readLeague(scored) {
  if (Array.isArray(scored.league?.trainers)) return scored.league.trainers;
  if (Array.isArray(scored.league)) return scored.league;
  throw new Error('Scored data is missing league scores');
}

function exportModeBundle(scored, { biomeById, pokemonCount, prefix = '' }) {
  const bosses = readBosses(scored).map((boss, index) => ({
    mon: sanitizeRaw(boss.mon),
    region: boss.region,
    hp: sanitizeDetail(boss.hp),
    bhp: sanitizeDetail(boss.bhp),
    counter: boss.counter == null ? -1 : sanitizeRaw(boss.counter),
    burst: boss.burst == null ? -1 : sanitizeRaw(boss.burst),
    o: gradeArray(boss.grades?.o, pokemonCount, `${prefix}bosses[${index}].o`),
    d: gradeArray(boss.grades?.d, pokemonCount, `${prefix}bosses[${index}].d`),
    med: sanitizeDetail({ o: boss.med?.o, d: boss.med?.d }),
    x: sanitizeDetail(boss.x),
  }));

  const biomes = readBiomes(scored).map((biome, index) => {
    const metadata = biomeById.get(biome.id);
    if (!metadata) {
      throw new Error(`Missing GameData biome metadata for ${String(biome.id)}`);
    }
    return {
      id: biome.id,
      types: Array.isArray(metadata.types) ? [...metadata.types] : [],
      guards: Array.isArray(biome.guards) ? sanitizeRaw(biome.guards) : [],
      opponents: sanitizeRaw(biome.opponents),
      o: gradeArray(biome.grades?.o, pokemonCount, `${prefix}biomes[${index}].o`),
      d: gradeArray(biome.grades?.d, pokemonCount, `${prefix}biomes[${index}].d`),
      med: sanitizeDetail({ o: biome.med?.o, d: biome.med?.d }),
      x: sanitizeDetail(biome.x),
      best: Array.isArray(biome.best) ? sanitizeRaw(biome.best) : [],
      teams: Array.isArray(biome.teams)
        ? biome.teams.map((team) => (
          Array.isArray(team) ? sanitizeRaw(team) : []
        ))
        : [],
    };
  });

  const towerInput = readTower(scored);
  const tower = {
    opponents: sanitizeRaw(towerInput.opponents),
    o: gradeArray(towerInput.grades?.o, pokemonCount, `${prefix}tower.o`),
    d: gradeArray(towerInput.grades?.d, pokemonCount, `${prefix}tower.d`),
    s: gradeArray(towerInput.grades?.s, pokemonCount, `${prefix}tower.s`),
    med: sanitizeDetail({
      o: towerInput.med?.o,
      d: towerInput.med?.d,
      s: towerInput.med?.s,
    }),
    x: sanitizeDetail(towerInput.x),
  };

  const league = readLeague(scored).map((trainer, index) => ({
    region: trainer.region,
    type: trainer.type,
    champion: Boolean(trainer.champion),
    team: Array.isArray(trainer.team) ? sanitizeRaw(trainer.team) : [],
    o: gradeArray(trainer.grades?.o, pokemonCount, `${prefix}league[${index}].o`),
    med: sanitizeDetail({ o: trainer.med?.o }),
    x: sanitizeDetail(trainer.x),
  }));

  return { bosses, biomes, tower, league };
}

function exportFullTastes(scored, pokemonCount) {
  const entries = requireArray(scored?.tastes, 'full.tastes');
  if (entries.length !== pokemonCount) {
    throw new Error('Full-build taste count must match the Pokémon roster');
  }
  return entries.map((entry, index) => {
    const label = `full.tastes[${index}]`;
    if (!isPlainObject(entry)) throw new Error(`${label} must be an object`);
    const ups = requireArray(entry.ups, `${label}.ups`);
    if (ups.length === 0) throw new Error(`${label}.ups must not be empty`);
    const seen = new Set();
    for (const stat of ups) {
      if (!TASTE_STATS.includes(stat)) {
        throw new Error(`Invalid ${label}.ups stat ${String(stat)}`);
      }
      if (seen.has(stat)) throw new Error(`Duplicate ${label}.ups stat ${stat}`);
      seen.add(stat);
    }
    if (!TASTE_STATS.includes(entry.down)) {
      throw new Error(`Invalid ${label}.down stat ${String(entry.down)}`);
    }
    if (seen.has(entry.down)) throw new Error(`${label}.down must differ from ups`);
    if (typeof entry.delta !== 'number' || !Number.isFinite(entry.delta)) {
      throw new Error(`Invalid ${label}.delta`);
    }
    return { ups: [...ups], down: entry.down, delta: sanitizeDetail(entry.delta) };
  });
}

function exportScores(gameData, scored, meta, rules) {
  if (!isPlainObject(gameData)) throw new TypeError('gameData must be an object');
  if (!isPlainObject(scored)) throw new TypeError('scored must be an object');

  const effectiveRules = rules || createRules(gameData);
  const pokemonSource = requireArray(gameData.pokemon, 'GameData.pokemon');
  const movesSource = requireArray(gameData.moves, 'GameData.moves');
  const regionsSource = requireArray(gameData.regions, 'GameData.regions');
  const biomesSource = requireArray(gameData.biomes, 'GameData.biomes');
  const chartSource = isPlainObject(gameData.constants?.typeChart)
    ? gameData.constants.typeChart
    : {};

  const types = [...CANONICAL_TYPES];
  for (const type of Object.keys(chartSource)) {
    if (!types.includes(type)) types.push(type);
  }

  const moveIndexById = new Map();
  const moves = movesSource.map((move, index) => {
    if (typeof move?.id !== 'string' || !move.id) {
      throw new Error(`Move at index ${index} is missing an id`);
    }
    if (!moveIndexById.has(move.id)) moveIndexById.set(move.id, index);
    return {
      id: move.id,
      type: move.type,
      category: move.category,
      power: sanitizeRaw(move.power),
      accuracy: sanitizeRaw(move.accuracy),
      status: move.status ?? null,
      statusChance: sanitizeRaw(move.statusChance ?? 0),
    };
  });

  if (scored.tastes != null && requireArray(scored.tastes, 'tastes').length !== pokemonSource.length) {
    throw new Error('Taste recommendation count must match the Pokémon roster');
  }
  const pokemon = pokemonSource.map((mon, index) => {
    const stats = effectiveRules.statsOf(mon, { candidate: false });
    const effectiveHp = effectiveRules.statsOf(mon, { candidate: true }).hp;
    const hp5 = effectiveRules.statsOf(mon, { candidate: true, rank: 5 }).hp;
    const moveIds = requireArray(mon.moves, `Pokemon ${String(mon.id)}.moves`);
    return {
      id: sanitizeRaw(mon.id),
      dex: sanitizeRaw(mon.dex),
      types: Array.isArray(mon.types) ? [...mon.types] : [],
      rarity: mon.rarity,
      shiny: Boolean(mon.shinyEligible),
      mega: Boolean(mon.mega),
      region: mon.region,
      stats: Object.fromEntries(
        STAT_KEYS.map((key) => [key, sanitizeRaw(stats[key])]),
      ),
      hp: sanitizeRaw(effectiveHp),
      hp5: sanitizeRaw(hp5),
      mv: moveIds.map((moveId) => {
        if (!moveIndexById.has(moveId)) {
          throw new Error(
            `Pokemon ${String(mon.id)} references unknown move ${String(moveId)}`,
          );
        }
        return moveIndexById.get(moveId);
      }),
      ...(scored.tastes && { taste: sanitizeDetail(scored.tastes[index]) }),
    };
  });

  const regions = regionsSource.map((region) => ({
    key: region.key,
    dex: sanitizeRaw(region.dex),
  }));

  const biomeById = new Map();
  for (const biome of biomesSource) {
    if (biome?.id != null && !biomeById.has(biome.id)) {
      biomeById.set(biome.id, biome);
    }
  }

  const pokemonCount = pokemon.length;
  const baselineModes = exportModeBundle(scored, {
    biomeById,
    pokemonCount,
    prefix: '',
  });

  const SCORES = {
    meta: buildMeta(gameData, meta),
    constants: buildConstants(gameData),
    types,
    chart: sanitizeRaw(chartSource),
    regions,
    pokemon,
    moves,
    ...baselineModes,
  };
  if (scored.full != null) {
    if (!isPlainObject(scored.full)) throw new Error('Scored data full must be an object');
    const fullModes = exportModeBundle(scored.full, {
      biomeById,
      pokemonCount,
      prefix: 'full.',
    });
    SCORES.full = {
      ...fullModes,
      tastes: exportFullTastes(scored.full, pokemonCount),
    };
  }

  const baselineLeague = readLeague(scored);
  const gameLeague = Array.isArray(gameData.league) ? gameData.league : [];
  const trainerNameMaps = baselineLeague.map((trainer, index) => {
    if (isPlainObject(trainer.names)) return trainer.names;
    if (isPlainObject(trainer.name)) return trainer.name;
    if (isPlainObject(gameLeague[index]?.names)) return gameLeague[index].names;
    throw new Error(`Missing league trainer names at index ${index}`);
  });
  const locales = {};
  for (const locale of LOCALES) {
    const code = locale.code;
    locales[code] = {
      code,
      names: {
        pokemon: pokemonSource.map((mon, index) => (
          localizedName(mon.names, code, `pokemon ${mon.id ?? index}`)
        )),
        moves: movesSource.map((move, index) => (
          localizedName(move.names, code, `move ${move.id ?? index}`)
        )),
        biomes: Object.fromEntries(biomesSource.map((biome) => [
          biome.id,
          localizedName(biome.names, code, `biome ${biome.id}`),
        ])),
        trainers: trainerNameMaps.map((names, index) => (
          localizedName(names, code, `league trainer ${index}`)
        )),
        regions: Object.fromEntries(regionsSource.map((region) => [
          region.key,
          localizedName(region.names, code, `region ${region.key}`),
        ])),
      },
    };
  }

  return {
    SCORES,
    locales,
    jsText: `window.SCORES = ${JSON.stringify(SCORES)};\n`,
  };
}

module.exports = {
  CANONICAL_TYPES,
  buildConstants,
  exportScores,
  formatBuiltDate,
  sanitizeDetail,
  sanitizeRaw,
};

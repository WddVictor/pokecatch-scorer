const { parse, parseExpressionAt } = require('internal/deps/acorn/acorn/dist/acorn');
const { extractNode, readLiteral, bindingsAt } = require('./client-ast.cjs');

const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const EXCLUDED_ENCOUNTERS = /gift|static|npc-trade|pokeflute|squirt-bottle|roaming|honey-tree|pokemon-ranger|feebas-tile/;
const CHASM_ANCHOR = 'Route 11 → Grotte Cyclopéenne';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function unwrapFirstExpression(node) {
  return node?.type === 'SequenceExpression' ? node.expressions[0] : node;
}

function propertyKey(property) {
  if (!property || property.type !== 'Property') return null;
  if (property.key?.type === 'Identifier') return property.key.name;
  if (property.key?.type === 'Literal') return String(property.key.value);
  return null;
}

function findObjectProperty(node, key) {
  if (!node || node.type !== 'ObjectExpression') return null;
  return node.properties.find((property) => propertyKey(property) === key) || null;
}

function readStoryNode(clientSource) {
  const node = unwrapFirstExpression(extractNode(clientSource, 'a.STORY='));
  if (node?.type !== 'ObjectExpression') throw new Error('Missing a.STORY= object literal');
  return node;
}

function readStoryValue(storyNode, clientSource, key, required = true) {
  const property = findObjectProperty(storyNode, key);
  if (!property) {
    if (required) throw new Error(`Missing STORY.${key}`);
    return undefined;
  }
  return readLiteral(property.value, clientSource);
}

function readForcedObject(clientSource, marker) {
  const node = unwrapFirstExpression(extractNode(clientSource, marker));
  if (node?.type !== 'ObjectExpression') throw new Error(`Missing ${marker} object literal`);
  return readLiteral(node, clientSource);
}

function readEncounters(clientSource) {
  const encounters = readForcedObject(clientSource, 'a.ENCOUNTERS=');
  if (!isPlainObject(encounters)) throw new Error('Invalid a.ENCOUNTERS=');
  const pattern = /Object\.assign\(\s*a\.ENCOUNTERS\s*,\s*/g;
  let match;
  while ((match = pattern.exec(clientSource)) !== null) {
    const node = parseExpressionAt(clientSource, match.index + match[0].length, {
      ecmaVersion: 'latest',
    });
    const added = readLiteral(node, clientSource);
    if (!isPlainObject(added)) throw new Error('Invalid Object.assign(a.ENCOUNTERS) data');
    Object.assign(encounters, added);
  }
  return encounters;
}

function readStoryChapters(clientSource, storyNode = readStoryNode(clientSource)) {
  const property = findObjectProperty(storyNode, 'CHAPTERS');
  if (!property || property.value?.type !== 'ArrayExpression') {
    throw new Error('Missing STORY.CHAPTERS');
  }
  const chaptersNode = property.value;
  const ast = parse(clientSource, { ecmaVersion: 'latest' });
  const safeA = {
    UNOWN: { ids: [201] },
    CONFIG: { PENSION: { BERRIES: {} } },
  };
  const visible = bindingsAt(ast, chaptersNode.start, { a: safeA });
  const bindings = new Map(visible);
  bindings.set('a', safeA);

  const entries = [];
  for (const [index, element] of chaptersNode.elements.entries()) {
    if (!element) continue;
    try {
      if (element.type === 'SpreadElement') {
        const expanded = readLiteral(element.argument, clientSource, { bindings });
        if (!Array.isArray(expanded)) throw new Error('chapter spread is not an array');
        for (const chapter of expanded) {
          if (!isPlainObject(chapter)) throw new Error('chapter is not an object');
          entries.push({ index, chapter });
        }
      } else {
        const chapter = readLiteral(element, clientSource, { bindings });
        if (!isPlainObject(chapter)) throw new Error('chapter is not an object');
        entries.push({ index, chapter });
      }
    } catch (error) {
      entries.push({ index, error });
    }
  }
  return entries;
}

function localizeName(raw, zhUi, enUi, label = 'name') {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`Missing ${label}`);
  const pick = (ui) => {
    const value = ui && Object.prototype.hasOwnProperty.call(ui, raw) ? ui[raw] : null;
    return typeof value === 'string' && value ? value : raw;
  };
  return { zh: pick(zhUi), en: pick(enUi) };
}

function slugify(value) {
  const slug = String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'chasm';
}

function statTotal(entry) {
  return STAT_KEYS.reduce((sum, key) => sum + Number(entry?.stats?.[key] || 0), 0);
}

function extractBiomes({ constants, pokemon, zhUi, enUi } = {}) {
  if (!isPlainObject(constants)) throw new TypeError('constants must be an object');
  if (!Array.isArray(pokemon)) throw new TypeError('pokemon must be an array');
  const themes = constants.underground?.THEMES;
  if (!Array.isArray(themes) || themes.length === 0) {
    throw new Error('Missing UNDERGROUND.THEMES');
  }
  const guardPool = Number(constants.underground?.GUARD_POOL);
  if (!Number.isInteger(guardPool) || guardPool <= 0) {
    throw new Error('Missing UNDERGROUND.GUARD_POOL');
  }
  const sinnoh = pokemon.filter((entry) => entry?.region === 'sinnoh' && entry.tower === true);

  return themes.map((theme) => {
    if (!isPlainObject(theme) || typeof theme.key !== 'string' || !theme.key) {
      throw new Error('Invalid UNDERGROUND.THEMES entry');
    }
    if (!Array.isArray(theme.types) || theme.types.length === 0) {
      throw new Error(`Missing UNDERGROUND.THEMES ${theme.key} types`);
    }
    const guardIds = sinnoh
      .filter((entry) => entry.types?.some((type) => theme.types.includes(type)))
      .sort((left, right) => statTotal(right) - statTotal(left) || Number(left.id) - Number(right.id))
      .slice(0, guardPool)
      .map((entry) => Number(entry.id));
    return {
      id: theme.key,
      names: localizeName(theme.name, zhUi, enUi, `biome ${theme.key} name`),
      types: [...theme.types],
      guardIds,
    };
  });
}

function extractTower(constants = {}) {
  const raw = constants?.tower;
  if (!isPlainObject(raw)) throw new Error('Missing TOWER config');
  if (!isPlainObject(raw.RANKS) || !Array.isArray(raw.RANKS.CURVE) || raw.RANKS.CURVE.length === 0) {
    throw new Error('Missing TOWER.RANKS.CURVE');
  }
  const rankCurve = raw.RANKS.CURVE.map((row) => {
    if (!Array.isArray(row) || row.length < 2 || !Number.isFinite(Number(row[0])) || !Number.isFinite(Number(row[1]))) {
      throw new Error('Invalid TOWER.RANKS.CURVE');
    }
    return [Number(row[0]), Number(row[1])];
  });
  const fields = {
    maxDex: raw.MAX_DEX,
    bossEvery: raw.BOSS_EVERY,
    bossTop: raw.BOSS_TOP,
    size: raw.SIZE,
    rankMax: constants.rankMax,
    rankStat: constants.rankStat,
    overPt: raw.RANKS.OVER_PT,
    levelStart: raw.LEVEL_START,
    levelStep: raw.LEVEL_STEP,
    levelMax: raw.LEVEL_MAX,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (!Number.isFinite(Number(value))) throw new Error(`Missing TOWER ${key}`);
  }
  return {
    maxDex: Number(fields.maxDex),
    bossEvery: Number(fields.bossEvery),
    bossTop: Number(fields.bossTop),
    size: Number(fields.size),
    rankMax: Number(fields.rankMax),
    rankStat: Number(fields.rankStat),
    rankCurve,
    overPt: Number(fields.overPt),
    levelStart: Number(fields.levelStart),
    levelStep: Number(fields.levelStep),
    levelMax: Number(fields.levelMax),
  };
}

function extractLeague({ clientSource, pokemon, zhUi, enUi, constants } = {}) {
  if (typeof clientSource !== 'string') throw new TypeError('clientSource must be a string');
  if (!Array.isArray(pokemon)) throw new TypeError('pokemon must be an array');
  const pokemonIds = new Set(pokemon.map((entry) => Number(entry.id)));
  const elitePower = constants?.elite?.LEAGUE?.POWER?.['5']
    ?? constants?.elite?.LEAGUE?.POWER?.[5]
    ?? constants?.elite?.POWER?.['5']
    ?? constants?.elite?.POWER?.[5];
  if (!Number.isFinite(Number(elitePower))) {
    throw new Error('Missing elite tier 5 power');
  }
  const tier5Power = Number(elitePower);
  const storyNode = readStoryNode(clientSource);
  const chapters = readStoryChapters(clientSource, storyNode);
  const league = [];

  for (const entry of chapters) {
    if (entry.error || !entry.chapter?.league) continue;
    const chapter = entry.chapter;
    const region = typeof chapter.reg === 'string' && chapter.reg ? chapter.reg : 'kanto';
    const steps = Array.isArray(chapter.steps) ? chapter.steps : [];
    for (const step of steps) {
      if (!step || step.kind !== 'gym') continue;
      if (typeof step.leader !== 'string' || !step.leader) continue;
      if (typeof step.type !== 'string' || !step.type) continue;
      if (!Array.isArray(step.team) || step.team.length === 0) continue;
      const team = [];
      let readable = true;
      for (const row of step.team) {
        const rawId = Array.isArray(row) ? row[0] : (isPlainObject(row) ? (row.id ?? row.pokemonId) : row);
        const id = Number(rawId);
        if (!Number.isFinite(id) || !pokemonIds.has(id)) {
          readable = false;
          break;
        }
        team.push(id);
      }
      if (!readable || team.length === 0) continue;

      const rawPower = Number(step.power);
      const gymPower = Number.isFinite(rawPower) && rawPower !== 0 ? rawPower : 1;
      league.push({
        region,
        leaderKey: step.leader,
        names: localizeName(step.leader, zhUi, enUi, `league leader ${step.leader}`),
        type: step.type,
        champion: Boolean(step.champion),
        team,
        power: gymPower * tier5Power,
      });
    }
  }
  return league;
}

function extractRegions({ clientSource, zhUi, enUi } = {}) {
  if (typeof clientSource !== 'string') throw new TypeError('clientSource must be a string');
  const storyNode = readStoryNode(clientSource);
  const rawRegions = readStoryValue(storyNode, clientSource, 'REGIONS');
  if (!Array.isArray(rawRegions)) throw new Error('Invalid STORY.REGIONS');
  const regions = [];
  for (const region of rawRegions) {
    if (!isPlainObject(region) || typeof region.key !== 'string' || !region.key) continue;
    if (!Array.isArray(region.dex) || region.dex.length < 2) continue;
    const low = Number(region.dex[0]);
    const high = Number(region.dex[1]);
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
      throw new Error(`Invalid STORY.REGIONS range for ${region.key}`);
    }
    const rawName = typeof region.name === 'string' && region.name ? region.name : region.key;
    regions.push({
      key: region.key,
      names: localizeName(rawName, zhUi, enUi, `region ${region.key} name`),
      dex: [low, high],
    });
  }
  return regions;
}

function readPokedexMap(clientSource) {
  const raw = readLiteral(extractNode(clientSource, 'a.POKEDEX='), clientSource);
  if (!Array.isArray(raw)) throw new Error('Invalid a.POKEDEX=');
  return new Map(raw.filter(isPlainObject).map((entry) => [Number(entry.id), entry]));
}

function readEvolutions(clientSource) {
  const evolutions = readForcedObject(clientSource, 'a.EVOLUTIONS=');
  if (!isPlainObject(evolutions)) throw new Error('Invalid a.EVOLUTIONS=');
  return evolutions;
}

function createSpeciesPredicate(pokemonById, rawPokedexById) {
  return (id) => {
    const mon = pokemonById.get(id);
    if (!mon) return false;
    const raw = rawPokedexById.get(id) || rawPokedexById.get(Number(mon.baseId));
    if (raw && (raw.legendary || raw.mythical || raw.baby || raw.unique)) return false;
    if (mon.rarity === 'legendary') return false;
    return true;
  };
}

function habitatKeyOf(step) {
  if (typeof step.habitat === 'string' && step.habitat) return step.habitat;
  if (Array.isArray(step.areas) && step.areas.length) {
    return `${step.name}|${step.areas.join('+')}`;
  }
  if (Array.isArray(step.species) && step.species.length) {
    return `${step.name}|species`;
  }
  return null;
}

function effectiveConditionWeight(base, overrides, key) {
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, key)) {
    return Number(overrides[key] || 0);
  }
  return Number(base?.[key] || 0);
}

function habitatWeights(habitat, mode, isEligible) {
  const base = isPlainObject(habitat.base) ? habitat.base : {};
  const day = isPlainObject(habitat.day) ? habitat.day : {};
  const night = isPlainObject(habitat.night) ? habitat.night : {};
  const keys = new Set([...Object.keys(base), ...Object.keys(day), ...Object.keys(night)]);
  const output = new Map();
  for (const key of keys) {
    const id = Number(key);
    if (!Number.isFinite(id) || !isEligible(id)) continue;
    const dayWeight = effectiveConditionWeight(base, day, key);
    const nightWeight = effectiveConditionWeight(base, night, key);
    let weight;
    if (mode === 'day') weight = dayWeight;
    else if (mode === 'night') weight = nightWeight;
    else weight = (dayWeight + nightWeight) / 2;
    if (weight > 0) output.set(id, weight);
  }
  return output;
}

function encounterWeights(areas, encounters, mode, isEligible) {
  const output = new Map();
  if (!Array.isArray(areas) || !isPlainObject(encounters)) return output;
  for (const area of areas) {
    const rows = encounters[area];
    if (!Array.isArray(rows)) continue;
    const staticOnly = rows.every((row) => /static/.test(String(row?.[4] || '')));
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const id = Number(row[0]);
      if (!Number.isFinite(id) || !isEligible(id)) continue;
      const maxLevel = Number(row[2]);
      if (Number.isFinite(maxLevel) && maxLevel >= 100) continue;
      const rawWeight = Number(row[3]);
      if (!(rawWeight > 0)) continue;
      const method = String(row[4] || '');
      if (
        EXCLUDED_ENCOUNTERS.test(method)
        && !/walk|surf|rod/.test(method)
        && !(staticOnly && /static/.test(method))
      ) {
        continue;
      }
      const hasWalk = /walk/.test(method);
      const hasSurf = /surf/.test(method);
      const hasRod = /rod/.test(method);
      const time = Array.isArray(row[5]) ? row[5] : null;
      let weight = rawWeight;
      if (time) {
        const dayWeight = Number(time[1] || 0);
        const nightWeight = Number(time[2] || 0);
        if (mode === 'day') weight = dayWeight;
        else if (mode === 'night') weight = nightWeight;
        else weight = (dayWeight + nightWeight) / 2;
      }
      if (hasRod && !hasWalk && !hasSurf) weight *= 0.15;
      else if (hasSurf && !hasWalk) weight *= 0.5;
      else if (/headbutt|rock-smash/.test(method) && !hasWalk) weight *= 0.25;

      if (weight > 0) output.set(id, (output.get(id) || 0) + weight);
    }
  }
  return output;
}

function addScaled(target, source, scale) {
  if (!(scale > 0)) return;
  for (const [id, weight] of source) {
    if (weight > 0) target.set(id, (target.get(id) || 0) + weight * scale);
  }
}

function extractChasm({ clientSource, pokemon, constants, zhUi, enUi } = {}) {
  if (typeof clientSource !== 'string') throw new TypeError('clientSource must be a string');
  if (!Array.isArray(pokemon)) throw new TypeError('pokemon must be an array');
  if (!isPlainObject(constants)) throw new TypeError('constants must be an object');

  const storyNode = readStoryNode(clientSource);
  const chapterEntries = readStoryChapters(clientSource, storyNode);
  let lastUnova = null;
  let lastUnovaIndex = -1;
  for (const entry of chapterEntries) {
    if (entry.error) continue;
    if ((entry.chapter.reg || 'kanto') === 'unova') {
      lastUnova = entry.chapter;
      lastUnovaIndex = entry.index;
    }
  }
  if (!lastUnova) {
    throw new Error(`Missing final Unova chapter ${CHASM_ANCHOR}`);
  }
  const trailingUnreadable = chapterEntries.some((entry) => entry.error && entry.index > lastUnovaIndex);
  if (trailingUnreadable) {
    throw new Error(`Unable to read final Unova chapter ${CHASM_ANCHOR}`);
  }
  const regionLabel = typeof lastUnova.region === 'string' ? lastUnova.region : '';
  if (regionLabel !== CHASM_ANCHOR) {
    throw new Error(`Missing final Unova chapter ${CHASM_ANCHOR} (found ${regionLabel || lastUnova.name || 'unknown'})`);
  }

  const steps = Array.isArray(lastUnova.steps) ? lastUnova.steps : [];
  const gym = steps.filter((step) => step && step.kind === 'gym').at(-1);
  if (!gym) throw new Error('Missing final chasm gym');
  if (typeof gym.leader !== 'string' || !gym.leader) throw new Error('Missing final chasm gym leader');
  if (!Array.isArray(gym.team) || gym.team.length === 0) throw new Error('Missing final chasm boss team');

  const pokemonById = new Map(pokemon.map((entry) => [Number(entry.id), entry]));
  const rawPokedexById = readPokedexMap(clientSource);
  const isEligible = createSpeciesPredicate(pokemonById, rawPokedexById);
  const bossTeam = gym.team.map((row) => {
    const rawId = Array.isArray(row) ? row[0] : (isPlainObject(row) ? (row.pokemonId ?? row.id) : row);
    const rawLevel = Array.isArray(row) ? row[1] : (isPlainObject(row) ? row.level : null);
    const pokemonId = Number(rawId);
    const level = Number(rawLevel);
    if (!Number.isFinite(pokemonId) || !pokemonById.has(pokemonId)) {
      throw new Error(`Unknown chasm boss Pokémon ${pokemonId}`);
    }
    if (!Number.isFinite(level) || level <= 0) {
      throw new Error(`Missing level for chasm boss Pokémon ${pokemonId}`);
    }
    return { pokemonId, level };
  });

  const regions = readStoryValue(storyNode, clientSource, 'REGIONS', false) || [];
  const unovaRegion = Array.isArray(regions)
    ? regions.find((entry) => entry?.key === 'unova' && Array.isArray(entry.dex))
    : null;
  const regionMaxDex = Number(unovaRegion?.dex?.[1] ?? constants.maxDex ?? 721);
  const stageOddsRaw = constants.stageOdds;
  if (
    !Array.isArray(stageOddsRaw)
    || stageOddsRaw.length < 3
    || stageOddsRaw.slice(0, 3).some((value) => !Number.isFinite(Number(value)))
  ) {
    throw new Error('Missing STAGE_ODDS');
  }
  const stageOdds = stageOddsRaw.slice(0, 3).map(Number);
  const chapterLevels = Array.isArray(lastUnova.lv) ? lastUnova.lv.map(Number) : [];
  const maxLevel = Math.max(
    Number(constants.maxLevel) || 0,
    Number(lastUnova.ace) || 0,
    ...chapterLevels.filter(Number.isFinite),
  );
  const trainerItemEvoLevel = Number(constants.trainerItemEvoLevel ?? 40);
  const evolutions = readEvolutions(clientSource);

  const evolutionLine = (id, trainer) => {
    const start = pokemonById.get(id);
    if (!start || Number(start.baseId) !== Number(start.id)) return [id];
    const line = [id];
    const seen = new Set(line);
    let current = id;
    while (line.length < 3) {
      const rows = Array.isArray(evolutions[current]) ? evolutions[current] : [];
      const row = rows.find((candidate) => {
        const to = Number(candidate?.to);
        if (!Number.isFinite(to) || seen.has(to)) return false;
        const target = pokemonById.get(to);
        if (!target || !isEligible(to) || Number(target.dex) > regionMaxDex) return false;
        if (candidate?.level) return Number(candidate.level) <= maxLevel;
        return trainer && maxLevel >= trainerItemEvoLevel;
      });
      if (!row) break;
      const next = Number(row.to);
      line.push(next);
      seen.add(next);
      current = next;
    }
    return line;
  };

  const stageDistribution = (line, trainer) => {
    const odds = stageOdds.slice(0, line.length);
    const weights = trainer ? [...odds].reverse() : odds;
    const total = weights.reduce((sum, value) => sum + value, 0);
    return line.map((pokemonId, index) => ({
      pokemonId,
      weight: total > 0 ? weights[index] / total : 0,
    })).filter((entry) => entry.weight > 0);
  };

  const expandBasePool = (basePool, trainer) => {
    const total = [...basePool.values()].reduce((sum, weight) => sum + weight, 0);
    const output = new Map();
    if (!(total > 0)) return output;
    for (const [id, rawWeight] of basePool) {
      const baseProbability = rawWeight / total;
      const line = evolutionLine(id, trainer);
      for (const stage of stageDistribution(line, trainer)) {
        output.set(
          stage.pokemonId,
          (output.get(stage.pokemonId) || 0) + baseProbability * stage.weight,
        );
      }
    }
    return output;
  };

  const classTypes = readStoryValue(storyNode, clientSource, 'CLASS_TYPES');
  if (!isPlainObject(classTypes)) throw new Error('Invalid STORY.CLASS_TYPES');
  const biomeClasses = readStoryValue(storyNode, clientSource, 'BIOME_CLASSES', false) || {};
  const habitats = readForcedObject(clientSource, 'a.HABITATS=');
  const encounters = readEncounters(clientSource);
  const chapterAreas = steps.flatMap((step) => (Array.isArray(step?.areas) ? step.areas : []));

  const localBasePool = (step, mode) => {
    const key = habitatKeyOf(step);
    if (key && isPlainObject(habitats[key])) return habitatWeights(habitats[key], mode, isEligible);
    if (Array.isArray(step.species) && step.species.length > 0) {
      const pool = new Map();
      for (const rawId of step.species) {
        const id = Number(rawId);
        if (Number.isFinite(id) && isEligible(id)) pool.set(id, (pool.get(id) || 0) + 1);
      }
      return pool;
    }
    if (Array.isArray(step.areas) && step.areas.length > 0) {
      return encounterWeights(step.areas, encounters, mode, isEligible);
    }
    if (Array.isArray(step.pool) && step.pool.length > 0) {
      const pool = new Map();
      for (const row of step.pool) {
        const id = Number(Array.isArray(row) ? row[0] : row?.id);
        const weight = Number(Array.isArray(row) ? row[1] : row?.w);
        if (Number.isFinite(id) && isEligible(id) && weight > 0) {
          pool.set(id, (pool.get(id) || 0) + weight);
        }
      }
      if (pool.size > 0) return pool;
    }
    return new Map();
  };

  const chapterEncounterPool = (mode) => {
    const direct = encounterWeights(chapterAreas, encounters, mode, isEligible);
    if (direct.size > 0) return direct;
    const combined = new Map();
    for (const step of steps) {
      if (!step || step.kind !== 'route') continue;
      for (const [id, weight] of localBasePool(step, null)) {
        combined.set(id, (combined.get(id) || 0) + weight);
      }
    }
    return combined;
  };

  const stepBasePool = (step, mode) => {
    const local = localBasePool(step, mode);
    if (local.size > 0) return local;
    return chapterEncounterPool(mode);
  };

  const trainerDistribution = (basePool, step) => {
    if (basePool.size === 0) return new Map();
    let classes = [];
    if (Array.isArray(step.classes) && step.classes.length > 0) {
      classes = step.classes.filter((value) => typeof value === 'string' && value);
    } else if (typeof step.bg === 'string' && Array.isArray(biomeClasses[step.bg])) {
      classes = biomeClasses[step.bg].filter((value) => typeof value === 'string' && value);
    }
    classes = [...new Set(classes)];

    const filteredPools = [];
    for (const cls of classes) {
      const wantedTypes = classTypes[cls];
      if (!Array.isArray(wantedTypes) || wantedTypes.length === 0) {
        filteredPools.push(basePool);
        continue;
      }
      const filtered = new Map();
      for (const [id, weight] of basePool) {
        const mon = pokemonById.get(id);
        if (mon?.types?.some((type) => wantedTypes.includes(type))) filtered.set(id, weight);
      }
      if (filtered.size > 0) filteredPools.push(filtered);
    }
    const pools = filteredPools.length > 0 ? filteredPools : [basePool];
    const output = new Map();
    for (const pool of pools) {
      addScaled(output, expandBasePool(pool, true), 1 / pools.length);
    }
    return output;
  };

  const segments = [];
  const segmentCounts = [];
  let currentSteps = [];
  const flush = () => {
    if (currentSteps.length === 0) return;
    const combined = new Map();
    let rawCount = 0;
    for (const step of currentSteps) {
      const mode = step.day ? 'day' : step.night ? 'night' : null;
      const dayNightFactor = step.day || step.night ? 0.5 : 1;
      const basePool = stepBasePool(step, mode);
      if (basePool.size === 0) continue;
      const wildCount = Number(step.wild) || 0;
      const trainerCount = Number(step.trainers) || 0;
      if (wildCount > 0) {
        rawCount += wildCount * dayNightFactor;
        addScaled(combined, expandBasePool(basePool, false), wildCount * dayNightFactor);
      }
      if (trainerCount > 0) {
        rawCount += trainerCount * dayNightFactor;
        addScaled(combined, trainerDistribution(basePool, step), trainerCount * dayNightFactor);
      }
    }
    currentSteps = [];
    const total = [...combined.values()].reduce((sum, weight) => sum + weight, 0);
    if (!(total > 0)) return;
    segmentCounts.push(rawCount);
    segments.push([...combined.entries()]
      .filter(([, weight]) => Number.isFinite(weight) && weight > 0)
      .map(([pokemonId, weight]) => ({ pokemonId, weight: weight / total }))
      .sort((left, right) => left.pokemonId - right.pokemonId));
  };

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    if (step.kind === 'heal') {
      flush();
      continue;
    }
    if (step.kind === 'route') currentSteps.push(step);
  }
  flush();
  if (segments.length === 0) throw new Error('Chasm chapter has no encounter segments');

  const firstRoute = steps.find((step) => (
    step && step.kind === 'route' && typeof step.name === 'string' && step.name
  ));
  const firstRaw = firstRoute?.name || regionLabel.split('→')[0].trim() || lastUnova.name;
  const rawPower = Number(gym.power);
  const power = Number.isFinite(rawPower) && rawPower !== 0 ? rawPower : 1;

  return {
    region: 'unova',
    key: slugify(lastUnova.name || firstRaw),
    names: localizeName(lastUnova.name, zhUi, enUi, 'chasm chapter name'),
    leaderNames: localizeName(gym.leader, zhUi, enUi, 'chasm leader name'),
    firstNames: localizeName(firstRaw, zhUi, enUi, 'chasm first route name'),
    power,
    segments,
    segmentCounts,
    bossTeam,
  };
}

module.exports = {
  extractBiomes,
  extractChasm,
  extractLeague,
  extractRegions,
  extractTower,
};

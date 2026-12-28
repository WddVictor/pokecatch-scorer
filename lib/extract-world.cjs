const { parse } = require('internal/deps/acorn/acorn/dist/acorn');
const { extractClientExport, clientDataOwner, readLiteral, bindingsAt } = require('./client-ast.cjs');
const { LOCALE_CODES } = require('../docs/i18n.js');

const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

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
  const { node, owner } = extractClientExport(clientSource, 'STORY');
  const story = unwrapFirstExpression(node);
  if (story?.type !== 'ObjectExpression') throw new Error('Missing STORY object literal');
  return { story, owner };
}

function readStoryValue(storyNode, clientSource, key, required = true) {
  const property = findObjectProperty(storyNode, key);
  if (!property) {
    if (required) throw new Error(`Missing STORY.${key}`);
    return undefined;
  }
  return readLiteral(property.value, clientSource);
}

function readStoryChapters(clientSource, { story, owner }) {
  const property = findObjectProperty(story, 'CHAPTERS');
  if (!property || property.value?.type !== 'ArrayExpression') {
    throw new Error('Missing STORY.CHAPTERS');
  }
  const chaptersNode = property.value;
  const ast = parse(clientSource, { ecmaVersion: 'latest' });
  const safeData = {
    UNOWN: { ids: [201] },
    CONFIG: { PENSION: { BERRIES: {} } },
  };
  const bindings = bindingsAt(ast, chaptersNode.start);
  bindings.set(owner, safeData);
  bindings.set(clientDataOwner(clientSource, owner), safeData);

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

function normalizeLocaleUi(localeUi, zhUi, enUi) {
  const map = {};
  if (localeUi && typeof localeUi === 'object') {
    for (const [code, ui] of Object.entries(localeUi)) {
      if (ui && typeof ui === 'object') map[code] = ui;
    }
  }
  if (zhUi && typeof zhUi === 'object') map['zh-Hans'] = zhUi;
  if (enUi && typeof enUi === 'object') map.en = enUi;
  return map;
}

function localizeName(raw, uiMap, label = 'name') {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`Missing ${label}`);
  const names = {};
  for (const code of LOCALE_CODES) {
    const ui = uiMap[code];
    const value = ui && Object.prototype.hasOwnProperty.call(ui, raw) ? ui[raw] : null;
    names[code] = typeof value === 'string' && value ? value : raw;
  }
  return names;
}

function statTotal(entry) {
  return STAT_KEYS.reduce((sum, key) => sum + Number(entry?.stats?.[key] || 0), 0);
}

function extractBiomes({ constants, pokemon, localeUi, zhUi, enUi } = {}) {
  if (!isPlainObject(constants)) throw new TypeError('constants must be an object');
  if (!Array.isArray(pokemon)) throw new TypeError('pokemon must be an array');
  const uiMap = normalizeLocaleUi(localeUi, zhUi, enUi);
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
      names: localizeName(theme.name, uiMap, `biome ${theme.key} name`),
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

function extractLeague({ clientSource, pokemon, localeUi, zhUi, enUi, constants } = {}) {
  if (typeof clientSource !== 'string') throw new TypeError('clientSource must be a string');
  if (!Array.isArray(pokemon)) throw new TypeError('pokemon must be an array');
  const uiMap = normalizeLocaleUi(localeUi, zhUi, enUi);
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
        names: localizeName(step.leader, uiMap, `league leader ${step.leader}`),
        type: step.type,
        champion: Boolean(step.champion),
        team,
        power: gymPower * tier5Power,
      });
    }
  }
  return league;
}

function extractRegions({ clientSource, localeUi, zhUi, enUi } = {}) {
  if (typeof clientSource !== 'string') throw new TypeError('clientSource must be a string');
  const uiMap = normalizeLocaleUi(localeUi, zhUi, enUi);
  const { story } = readStoryNode(clientSource);
  const rawRegions = readStoryValue(story, clientSource, 'REGIONS');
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
      names: localizeName(rawName, uiMap, `region ${region.key} name`),
      dex: [low, high],
    });
  }
  return regions;
}

module.exports = {
  extractBiomes,
  extractLeague,
  extractRegions,
  extractTower,
};

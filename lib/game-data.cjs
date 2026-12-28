const { extractClientExport, readLiteral, sha256 } = require('./client-ast.cjs');
const { extractBosses } = require('./extract-bosses.cjs');
const { extractPokemon } = require('./extract-pokemon.cjs');
const { CLIENT_PACK_LOCALES, normalizeLocale } = require('../docs/i18n.js');
const {
  extractBiomes,
  extractLeague,
  extractRegions,
  extractTower,
} = require('./extract-world.cjs');

const MOVE_CATEGORIES = {
  phys: 'physical',
  spec: 'special',
  status: 'status',
  physical: 'physical',
  special: 'special',
};

function unwrapFirstExpression(node) {
  return node?.type === 'SequenceExpression' ? node.expressions[0] : node;
}

function readClientVersion(clientSource) {
  const changelogNode = unwrapFirstExpression(extractClientExport(clientSource, 'CHANGELOG').node);
  if (changelogNode?.type !== 'ArrayExpression' || changelogNode.elements.length === 0) {
    throw new Error('Missing CHANGELOG version entry');
  }
  const firstEntry = readLiteral(changelogNode.elements[0], clientSource, {
    ignoreKeys: ['md', 'en', 'es'],
  });
  const title = firstEntry?.title;
  const match = typeof title === 'string' ? /v(\d+(?:\.\d+)+)/.exec(title) : null;
  if (!match) throw new Error('Missing client version in CHANGELOG');
  return match[1];
}

function normalizeMoveCategory(category, moveId) {
  const normalized = MOVE_CATEGORIES[category];
  if (!normalized) {
    throw new Error(`Unknown move category ${String(category)} for move ${moveId}`);
  }
  return normalized;
}

function normalizeMoves(moves) {
  if (!Array.isArray(moves)) throw new TypeError('moves must be an array');
  return moves.map((move) => ({
    ...move,
    category: normalizeMoveCategory(move?.category, move?.id),
  }));
}

function toIsoTimestamp(value) {
  if (value == null) return new Date().toISOString();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid now timestamp: ${String(value)}`);
  }
  return date.toISOString();
}

function normalizeLocaleSources({ localeSources, zhSource, enSource } = {}) {
  const sources = {};
  if (localeSources && typeof localeSources === 'object') {
    for (const [rawCode, source] of Object.entries(localeSources)) {
      if (source == null) continue;
      const code = normalizeLocale(rawCode);
      if (!code || !CLIENT_PACK_LOCALES.includes(code)) {
        throw new Error(`Unsupported language pack locale: ${rawCode}`);
      }
      if (typeof source !== 'string') {
        throw new TypeError(`Language pack ${code} must be a string`);
      }
      sources[code] = source;
    }
  }
  if (zhSource != null) {
    if (typeof zhSource !== 'string') throw new TypeError('zhSource must be a string');
    sources['zh-Hans'] = zhSource;
  }
  if (enSource != null) {
    if (typeof enSource !== 'string') throw new TypeError('enSource must be a string');
    sources.en = enSource;
  }
  return sources;
}

function createGameData({ clientSource, localeSources, zhSource, enSource, now } = {}) {
  if (typeof clientSource !== 'string') {
    throw new TypeError('clientSource must be a string');
  }
  const sources = normalizeLocaleSources({ localeSources, zhSource, enSource });
  const missing = CLIENT_PACK_LOCALES.filter((code) => typeof sources[code] !== 'string');
  if (missing.length > 0) {
    throw new Error(`Missing language pack sources: ${missing.join(', ')}`);
  }

  const extracted = extractPokemon({ clientSource, localeSources: sources });
  const constants = {
    ...extracted.constants,
    typeChart: extracted.typeChart,
  };
  const moves = normalizeMoves(extracted.moves);
  const bosses = extractBosses({
    clientSource,
    pokemon: extracted.pokemon,
    moves,
    constants,
  });
  const biomes = extractBiomes({
    constants,
    pokemon: extracted.pokemon,
    localeUi: extracted.localeUi,
  });
  const tower = extractTower(constants);
  const league = extractLeague({
    clientSource,
    pokemon: extracted.pokemon,
    localeUi: extracted.localeUi,
    constants,
  });
  const regions = extractRegions({
    clientSource,
    localeUi: extracted.localeUi,
  });

  return {
    meta: {
      clientVersion: readClientVersion(clientSource),
      clientSha: sha256(clientSource),
      packs: Object.fromEntries(
        CLIENT_PACK_LOCALES.map((code) => [code, sha256(sources[code])]),
      ),
      generatedAt: toIsoTimestamp(now),
    },
    constants,
    pokemon: extracted.pokemon,
    moves,
    bosses,
    biomes,
    tower,
    league,
    regions,
  };
}

module.exports = { createGameData };

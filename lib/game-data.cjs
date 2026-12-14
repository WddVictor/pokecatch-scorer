const { extractNode, readLiteral, sha256 } = require('./client-ast.cjs');
const { extractBosses } = require('./extract-bosses.cjs');
const { extractPokemon } = require('./extract-pokemon.cjs');
const {
  extractBiomes,
  extractChasm,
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
  const changelogNode = unwrapFirstExpression(extractNode(clientSource, 'a.CHANGELOG='));
  if (changelogNode?.type !== 'ArrayExpression' || changelogNode.elements.length === 0) {
    throw new Error('Missing a.CHANGELOG= version entry');
  }
  const firstEntry = readLiteral(changelogNode.elements[0], clientSource, {
    ignoreKeys: ['md', 'en', 'es'],
  });
  const title = firstEntry?.title;
  const match = typeof title === 'string' ? /v(\d+(?:\.\d+)+)/.exec(title) : null;
  if (!match) throw new Error('Missing client version in a.CHANGELOG=');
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

function createGameData({ clientSource, zhSource, enSource, now } = {}) {
  if (typeof clientSource !== 'string' || typeof zhSource !== 'string' || typeof enSource !== 'string') {
    throw new TypeError('clientSource, zhSource, and enSource must be strings');
  }

  const extracted = extractPokemon({ clientSource, zhSource, enSource });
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
    zhUi: extracted.zhUi,
    enUi: extracted.enUi,
  });
  const tower = extractTower(constants);
  const league = extractLeague({
    clientSource,
    pokemon: extracted.pokemon,
    zhUi: extracted.zhUi,
    enUi: extracted.enUi,
    constants,
  });
  const chasm = extractChasm({
    clientSource,
    pokemon: extracted.pokemon,
    constants,
    zhUi: extracted.zhUi,
    enUi: extracted.enUi,
  });
  const regions = extractRegions({
    clientSource,
    zhUi: extracted.zhUi,
    enUi: extracted.enUi,
  });

  return {
    meta: {
      clientVersion: readClientVersion(clientSource),
      clientSha: sha256(clientSource),
      zhSha: sha256(zhSource),
      enSha: sha256(enSource),
      generatedAt: toIsoTimestamp(now),
    },
    constants,
    pokemon: extracted.pokemon,
    moves,
    bosses,
    biomes,
    tower,
    league,
    chasm,
    regions,
  };
}

module.exports = { createGameData };

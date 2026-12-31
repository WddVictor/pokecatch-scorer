const { createRules, maxBuildCandidate } = require('../lib/rules.cjs');
const { scoreBosses } = require('../lib/score-bosses.cjs');
const { scoreUnderground } = require('../lib/score-underground.cjs');
const { scoreTower } = require('../lib/score-tower.cjs');
const { scoreLeague } = require('../lib/score-league.cjs');
const { scoreTastes } = require('../lib/score-tastes.cjs');
const pkg = require('../package.json');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function createMeta(gameData = {}, options = {}) {
  const input = isPlainObject(options) ? options : {};
  const source = isPlainObject(gameData.meta) ? gameData.meta : {};
  const now = input.now ?? source.generatedAt;
  return {
    built: formatBuiltDate(now),
    version: typeof input.version === 'string' && input.version ? input.version : pkg.version,
    clientVersion: source.clientVersion ?? '',
    clientSha: source.clientSha ?? '',
    packs: isPlainObject(source.packs) ? { ...source.packs } : {},
  };
}

function buildScored(gameData = {}, options = {}) {
  const input = isPlainObject(options) ? options : {};
  const rules = createRules(gameData);
  const undergroundOptions = {
    ...input,
    ...(isPlainObject(input.underground) ? input.underground : {}),
  };
  const towerOptions = {
    ...input,
    ...(isPlainObject(input.tower) ? input.tower : {}),
  };

  const modeOptions = { underground: undergroundOptions, tower: towerOptions };
  // Archived clients without the battle constants still support the old export.
  if (gameData.constants?.teamSize != null) {
    const { calculate, attach } = require('../lib/graduation/index.cjs');
    const { diagnostics } = require('../lib/graduation/diagnostics.cjs');
    const history = input.publishedTastes ?? require('../lib/published-tastes.json').pairs;
    const model = calculate(gameData, history);
    const scores = diagnostics(gameData, rules, model, modeOptions);
    return { scores: attach(scores, model), meta: createMeta(gameData, input) };
  }
  const tastes = scoreTastes(gameData, rules, {
    ...modeOptions, parallel: input.parallelTastes, publishedTastes: input.publishedTastes,
  });

  return {
    scores: { ...buildFullScores(gameData, rules, tastes, modeOptions), tastes },
    meta: createMeta(gameData, input),
  };
}

function buildFullScores(gameData, rules, tastes, { underground, tower }) {
  const candidates = gameData.pokemon.map((mon, index) => {
    const { up, down } = tastes[index];
    return maxBuildCandidate(mon, { up, down });
  });
  return {
    bosses: scoreBosses(gameData, rules, { candidates }),
    underground: scoreUnderground(gameData, rules, { ...underground, candidates }),
    tower: scoreTower(gameData, rules, { ...tower, candidates }),
    league: scoreLeague(gameData, rules, { candidates }),
  };
}

module.exports = {
  buildScored,
  createMeta,
  formatBuiltDate,
};

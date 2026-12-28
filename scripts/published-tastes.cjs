const { isDeepStrictEqual } = require('node:util');
const { validateTastePair } = require('./validate.cjs');

const PUBLISHED_SCORES = 'https://wddvictor.github.io/pokecatch-scorer/scores.js';

async function fetchPublishedScores() {
  const response = await fetch(PUBLISHED_SCORES, { cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Published scores returned HTTP ' + response.status);
  return response.text();
}

function compareVersions(a, b) {
  for (const version of [a, b]) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid site version ' + version);
  }
  return a.localeCompare(b, 'en', { numeric: true });
}

function validateHistory({ version, forVersion, pairs }, target = forVersion) {
  if (target !== forVersion) {
    throw new Error('Missing taste history for ' + target + ', run npm run update');
  }
  if (compareVersions(version, forVersion) >= 0) {
    throw new Error('Published scores must precede the release being built');
  }
  if (!pairs || !Object.keys(pairs).length) throw new Error('Empty published taste history');
  for (const [id, pair] of Object.entries(pairs)) {
    if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid published form ID ' + id);
    validateTastePair(pair, 'published taste for ' + id);
  }
}

// Pin once per site release. Local previews and repeated builds are never a source.
async function releaseHistory(current, target, load = fetchPublishedScores) {
  if (current.forVersion === target) {
    validateHistory(current);
    return current;
  }
  // The deployed manifest is data. Never evaluate a downloaded script.
  const text = (await load()).trim();
  const prefix = 'window.SCORES = ';
  if (!text.startsWith(prefix) || !text.endsWith(';')) throw new Error('Invalid published score manifest');
  const { meta, pokemon, tower } = JSON.parse(text.slice(prefix.length, -1));
  // Tower has one grade per form, even for forms hidden from the public board.
  if (!Array.isArray(pokemon) || !Array.isArray(tower?.o) || tower.o.length !== pokemon.length) {
    throw new Error('Published roster does not match the score count');
  }
  // A previous build may have failed to deploy. Only a live version is a lower bound.
  if (compareVersions(meta.version, current.version) < 0) {
    throw new Error('Published scores are older than the last live history');
  }
  const pairs = {};
  for (const { id, taste } of pokemon) {
    if (!Number.isSafeInteger(id) || id <= 0 || Object.hasOwn(pairs, id)) {
      throw new Error('Invalid or duplicate published form ID ' + id);
    }
    pairs[id] = { up: taste?.up, down: taste?.down };
  }
  const next = { version: meta.version, forVersion: target, pairs };
  validateHistory(next);
  if (next.version === current.version && !isDeepStrictEqual(pairs, current.pairs)) {
    throw new Error('Published taste history changed without a version bump');
  }
  return next;
}

function serializeHistory({ version, forVersion, pairs }) {
  const lines = Object.entries(pairs).map(([id, pair]) => '    "' + id + '": ' + JSON.stringify(pair));
  return '{\n  "version": "' + version + '",\n  "forVersion": "' + forVersion
    + '",\n  "pairs": {\n' + lines.join(',\n') + '\n  }\n}\n';
}

module.exports = { releaseHistory, serializeHistory, validateHistory };

const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { MODES } = require('../docs/state.js');
const { LOCALE_CODES } = require('../docs/i18n.js');
const { validateLocaleNames } = require('./validate.cjs');

const REGISTRY = 'PokeCatchScorerMatchups';
const LOCALE_REGISTRY = 'PokeCatchScorerLocaleNames';
const REVISION = /^[a-f0-9]{24}$/;

function revisionOf(json) {
  return createHash('sha256').update(json).digest('hex').slice(0, 24);
}

function asEntities(group) {
  return Array.isArray(group) ? group : [group];
}

function splitModeAssets(core, source, mode, idPrefix, files) {
  const entities = asEntities(source[mode]);
  const json = JSON.stringify(entities.map((entity) => entity.x));
  const revision = revisionOf(json);
  const id = idPrefix + mode + '-' + revision;
  const headers = entities.map(({ x, ...header }) => header);
  core[mode] = Array.isArray(source[mode]) ? headers : headers[0];
  files.set('matchups/' + id + '.js',
    'window.' + REGISTRY + ' = window.' + REGISTRY + ' || {};\n'
    + 'window.' + REGISTRY + '[' + JSON.stringify(id) + '] = ' + json + ';\n');
  return revision;
}

function localeAssetText(locale) {
  return '(function (root, factory) {\n'
    + "  if (typeof module === 'object' && module.exports) {\n"
    + '    module.exports = factory();\n'
    + '  } else {\n'
    + `    root.${LOCALE_REGISTRY} = root.${LOCALE_REGISTRY} || {};\n`
    + `    root.${LOCALE_REGISTRY}[${JSON.stringify(locale.code)}] = factory();\n`
    + '  }\n'
    + "})(typeof window !== 'undefined' ? window : globalThis, function () {\n"
    + "  'use strict';\n"
    + `  return ${JSON.stringify(locale)};\n`
    + '});\n';
}

function createScoreAssets(scores, locales) {
  const core = { ...scores, matchups: {} };
  const files = new Map();
  for (const mode of MODES) {
    core.matchups[mode] = splitModeAssets(core, scores, mode, '', files);
  }
  if (scores.full) {
    const full = { ...scores.full, matchups: {} };
    for (const mode of MODES) {
      if (scores.full[mode] == null) {
        throw new Error('Missing full-build mode ' + mode);
      }
      full.matchups[mode] = splitModeAssets(full, scores.full, mode, 'full-', files);
    }
    core.full = full;
  }
  if (locales != null) {
    if (!locales || typeof locales !== 'object' || Array.isArray(locales)) {
      throw new Error('Locale names must be an object');
    }
    for (const code of LOCALE_CODES) {
      const locale = locales[code];
      if (!locale || typeof locale !== 'object') {
        throw new Error('Missing locale names for ' + code);
      }
      files.set('locales/' + code + '.names.js', localeAssetText(locale));
    }
  }
  return { jsText: 'window.SCORES = ' + JSON.stringify(core) + ';\n', files };
}

function writeAtomic(outputPath, text) {
  const outputDir = path.dirname(outputPath);
  fs.mkdirSync(outputDir, { recursive: true });
  const temporaryName = '.' + path.basename(outputPath) + '.' + process.pid + '.'
    + randomBytes(6).toString('hex') + '.tmp';
  const temporaryPath = path.join(outputDir, temporaryName);
  try {
    fs.writeFileSync(temporaryPath, text, 'utf8');
    fs.renameSync(temporaryPath, outputPath);
  } catch (error) {
    try {
      fs.unlinkSync(temporaryPath);
    } catch {
      // Preserve the write error if cleanup also fails.
    }
    throw error;
  }
}

function writeScoreAssets(outputPath, assets) {
  for (const [file, text] of assets.files) writeAtomic(path.join(path.dirname(outputPath), file), text);
  // Publish the manifest only once every referenced immutable file exists.
  writeAtomic(outputPath, assets.jsText);
}

function readScoreBundle(outputPath) {
  const window = {};
  const read = (file) => vm.runInNewContext(fs.readFileSync(file, 'utf8'), { window }, { filename: file });
  read(outputPath);
  const scores = window.SCORES;
  if (!scores || typeof scores !== 'object') throw new Error('Missing window.SCORES in ' + outputPath);
  const files = [];
  if (scores.matchups) {
    for (const mode of MODES) {
      const revision = scores.matchups[mode];
      if (!REVISION.test(revision)) throw new Error('Invalid matchup revision for ' + mode);
      const id = mode + '-' + revision;
      const file = path.join(path.dirname(outputPath), 'matchups', id + '.js');
      read(file);
      const rows = window[REGISTRY]?.[id];
      const entities = asEntities(scores[mode]);
      if (!Array.isArray(rows) || rows.length !== entities.length || revisionOf(JSON.stringify(rows)) !== revision) {
        throw new Error('Invalid matchup data in ' + file);
      }
      entities.forEach((entity, index) => { entity.x = rows[index]; });
      files.push(file);
    }
    delete scores.matchups;
  }
  if (scores.full && scores.full.matchups) {
    const full = scores.full;
    for (const mode of MODES) {
      const revision = full.matchups[mode];
      if (!REVISION.test(revision)) {
        throw new Error('Invalid full matchup revision for ' + mode);
      }
      const id = 'full-' + mode + '-' + revision;
      const file = path.join(path.dirname(outputPath), 'matchups', id + '.js');
      read(file);
      const rows = window[REGISTRY]?.[id];
      const entities = asEntities(full[mode]);
      if (
        !Array.isArray(rows)
        || rows.length !== entities.length
        || revisionOf(JSON.stringify(rows)) !== revision
      ) {
        throw new Error('Invalid full matchup data in ' + file);
      }
      entities.forEach((entity, index) => { entity.x = rows[index]; });
      files.push(file);
    }
    delete full.matchups;
  }
  const locales = {};
  for (const code of LOCALE_CODES) {
    const file = path.join(path.dirname(outputPath), 'locales', code + '.names.js');
    if (!fs.existsSync(file)) throw new Error('Missing locale names file: ' + file);
    const context = { window: {} };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
    const value = context.window[LOCALE_REGISTRY]?.[code];
    if (!value || typeof value !== 'object') {
      throw new Error('Missing locale names payload in ' + file);
    }
    locales[code] = value;
    files.push(file);
  }
  validateLocaleNames(locales, scores);
  return {
    scores: JSON.parse(JSON.stringify(scores)),
    locales: JSON.parse(JSON.stringify(locales)),
    files,
  };
}

module.exports = {
  createScoreAssets,
  localeAssetText,
  writeScoreAssets,
  readScoreBundle,
};

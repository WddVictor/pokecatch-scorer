const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { MODES, meanGrades, totalCostRatio } = require('../docs/state.js');
const { LOCALE_CODES } = require('../docs/i18n.js');
const { validateLocaleNames } = require('./validate.cjs');

const REGISTRY = 'PokeCatchScorerMatchups';
const SCORE_REGISTRY = 'PokeCatchScorerScoreAssets';
const LOCALE_REGISTRY = 'PokeCatchScorerLocaleNames';
const REVISION = /^[a-f0-9]{24}$/;
const MATRIX_MODES = MODES.filter((mode) => mode !== 'tower');

function revisionOf(json) {
  return createHash('sha256').update(json).digest('hex').slice(0, 24);
}

function asEntities(group) {
  return Array.isArray(group) ? group : [group];
}

function addAsset(files, directory, registry, key, value) {
  const json = JSON.stringify(value);
  const revision = revisionOf(json);
  const id = key + '-' + revision;
  files.set(directory + '/' + id + '.js',
    'window.' + registry + ' = window.' + registry + ' || {};\n'
    + 'window.' + registry + '[' + JSON.stringify(id) + '] = ' + json + ';\n');
  return revision;
}

function splitModeAssets(core, source, mode, idPrefix, files, assets) {
  const entities = asEntities(source[mode]);
  const headers = entities.map(({ x, ...header }) => header);
  core[mode] = Array.isArray(source[mode]) ? headers : headers[0];
  const key = idPrefix + mode;
  core.matchups[mode] = addAsset(files, 'matchups', REGISTRY, key, entities.map((entry) => entry.x));
  if (mode === 'tower') return;

  core.aggregates[mode] = meanGrades(headers);
  const matrices = headers.map(({ o, d, s, ...header }, index) => {
    headers[index] = header;
    const entity = entities[index];
    const costs = mode === 'league' ? entity.x.map((_, candidate) => totalCostRatio(entity, candidate)) : null;
    return { o, ...(d && { d }), ...(s && { s }), ...(costs && { costs }) };
  });
  assets[key] = addAsset(files, 'scores', SCORE_REGISTRY, key, matrices);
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
  const { moves, full: fullSource, ...metadata } = scores;
  const details = [];
  const pokemon = scores.pokemon.map(({ stats, mv, ...summary }) => {
    details.push({ stats, mv });
    return summary;
  });
  const core = { ...metadata, pokemon, matchups: {}, aggregates: {}, assets: {} };
  const files = new Map();
  core.assets.moves = addAsset(files, 'scores', SCORE_REGISTRY, 'moves', moves);
  core.assets['pokemon-details'] = addAsset(files, 'scores', SCORE_REGISTRY, 'pokemon-details', details);
  for (const mode of MODES) {
    splitModeAssets(core, scores, mode, '', files, core.assets);
  }
  if (fullSource) {
    const full = { ...fullSource, matchups: {}, aggregates: {} };
    for (const mode of MODES) {
      if (fullSource[mode] == null) {
        throw new Error('Missing full-build mode ' + mode);
      }
      splitModeAssets(full, fullSource, mode, 'full-', files, core.assets);
    }
    core.assets.full = addAsset(files, 'scores', SCORE_REGISTRY, 'full', full);
    core.fullMatchups = full.matchups;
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
  if (scores.assets) {
    const load = (key) => {
      const revision = scores.assets[key];
      if (!REVISION.test(revision)) throw new Error('Invalid score asset revision for ' + key);
      const id = key + '-' + revision;
      const file = path.join(path.dirname(outputPath), 'scores', id + '.js');
      read(file);
      const value = window[SCORE_REGISTRY]?.[id];
      if (value == null || revisionOf(JSON.stringify(value)) !== revision) {
        throw new Error('Invalid score asset in ' + file);
      }
      delete window[SCORE_REGISTRY][id];
      files.push(file);
      return value;
    };
    const restoreMatrices = (view, prefix) => {
      for (const mode of MATRIX_MODES) {
        const matrices = load(prefix + mode);
        if (!Array.isArray(matrices) || matrices.length !== view[mode]?.length) {
          throw new Error('Invalid score matrix for ' + prefix + mode);
        }
        view[mode].forEach((entity, index) => {
          const { costs, ...grades } = matrices[index];
          Object.assign(entity, grades);
        });
        if (JSON.stringify(view.aggregates?.[mode]) !== JSON.stringify(meanGrades(view[mode]))) {
          throw new Error('Invalid aggregate scores for ' + prefix + mode);
        }
      }
      delete view.aggregates;
    };
    scores.moves = load('moves');
    if (Object.hasOwn(scores.assets, 'pokemon-details')) {
      const details = load('pokemon-details');
      if (!Array.isArray(details) || details.length !== scores.pokemon.length) {
        throw new Error('Invalid Pokémon details in ' + outputPath);
      }
      scores.pokemon.forEach((pokemon, index) => Object.assign(pokemon, details[index]));
    }
    restoreMatrices(scores, '');
    if (Object.hasOwn(scores.assets, 'full')) {
      scores.full = load('full');
      if (scores.fullMatchups && MODES.some((mode) => scores.fullMatchups[mode] !== scores.full.matchups?.[mode])) {
        throw new Error('Invalid full matchup index in ' + outputPath);
      }
      restoreMatrices(scores.full, 'full-');
    }
    delete scores.fullMatchups;
    delete scores.assets;
  }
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

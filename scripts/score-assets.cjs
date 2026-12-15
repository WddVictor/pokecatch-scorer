const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { MODES } = require('../docs/state.js');

const REGISTRY = 'PokeCatchScorerMatchups';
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

function createScoreAssets(scores) {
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
  return { scores: JSON.parse(JSON.stringify(scores)), files };
}

module.exports = { createScoreAssets, writeScoreAssets, readScoreBundle };

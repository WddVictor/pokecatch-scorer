'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const v8 = require('node:v8');
const { createRules, maxBuildCandidate } = require('../rules.cjs');
const { rankingIndices } = require('./roster.cjs');
const { scoreBosses } = require('../score-bosses.cjs');
const { evaluateBiomeScoring } = require('../score-underground.cjs');

// Team selection is a fixed, taste-neutral screen. The actual grades are estimated
// only from the held-out battles, never from these approximate attack/defence scores.
function prepare(data) {
  const rules = createRules(data);
  const slots = rankingIndices(data);
  const options = { candidates: slots.map((i) => maxBuildCandidate(data.pokemon[i])), gradesOnly: true };
  const grades = ({ o, d }) => {
    const result = Array(data.pokemon.length).fill(null);
    slots.forEach((i, j) => {
      result[i] = (o[j] + d[j]) / 2;
    });
    return result;
  };
  const bosses = scoreBosses(data, rules, options).bosses;
  return {
    ...data,
    bosses: data.bosses.map((b, i) => ({ ...b, seedGrades: grades(bosses[i].grades) })),
    biomes: data.biomes.map((b) => ({
      ...b,
      seedGrades: grades(evaluateBiomeScoring(data, rules, b, options).normalized),
    })),
  };
}

function cacheDir(data, kind, files) {
  const { meta, ...inputs } = data;
  const hash = createHash('sha256').update(JSON.stringify([meta.clientSha, inputs, process.versions.v8]));
  for (const file of ['roster.cjs', '../rules.cjs', '../teams.cjs', ...files])
    hash.update(fs.readFileSync(path.resolve(__dirname, file)));
  const dir = path.resolve(
    __dirname,
    '../../dev/local/graduation-cache',
    kind + '-' + hash.digest('hex').slice(0, 24),
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function cached(file, build) {
  if (fs.existsSync(file)) {
    const buffer = fs.readFileSync(file);
    if (createHash('sha256').update(buffer.subarray(32)).digest().equals(buffer.subarray(0, 32))) {
      return v8.deserialize(buffer.subarray(32));
    }
  }
  const data = build(),
    bytes = v8.serialize(data);
  const tmp = file + '.' + process.pid + '.' + require('node:worker_threads').threadId + '.tmp';
  fs.writeFileSync(tmp, createHash('sha256').update(bytes).digest());
  fs.appendFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
  return data;
}
module.exports = { prepare, cacheDir, cached };

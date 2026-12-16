const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { deserialize, serialize } = require('node:v8');
const { isMainThread, parentPort, Worker, workerData } = require('node:worker_threads');

function evaluateInWorkers(gameData, context, tastes, workerCount) {
  const input = serialize({ gameData, context, tastes, workerCount });
  const output = execFileSync(process.execPath, [__filename], { input, maxBuffer: 32 * 1024 * 1024 });
  return deserialize(output);
}

async function collectScores({ gameData, context, tastes, workerCount }) {
  const batches = Array.from({ length: workerCount }, () => []);
  tastes.forEach((taste, index) => batches[index % workerCount].push({ taste, index }));
  const results = await Promise.all(batches.map((batch) => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { gameData, context, batch } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error('Taste worker exited before sending scores (' + code + ')')));
  })));
  const scores = new Array(tastes.length);
  for (const { index, grades } of results.flat()) scores[index] = grades;
  return scores;
}

if (require.main === module && !isMainThread) {
  const { createRules } = require('./rules.cjs');
  const { evaluateTaste } = require('./score-tastes.cjs');
  const { gameData, context, batch } = workerData;
  const rules = createRules(gameData);
  parentPort.postMessage(batch.map(({ taste, index }) => ({
    index, grades: evaluateTaste(gameData, rules, context, taste),
  })));
} else if (require.main === module) {
  collectScores(deserialize(fs.readFileSync(0))).then((scores) => {
    process.stdout.write(serialize(scores));
  }).catch((error) => {
    process.stderr.write(String(error.stack ?? error));
    process.exitCode = 1;
  });
}

module.exports = { evaluateInWorkers };

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const v8 = require('node:v8');
const { createHash } = require('node:crypto');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { roster, configure } = require('./roster.cjs');
const { cacheDir, cached } = require('./samples.cjs');
const { seed } = require('./scores.cjs');

function runJob(e, job) {
  const { mode, index, batch, part = 0, parts = 1 } = job;
  const randomSeed = seed(mode, index, batch);
  if (mode === 'ug') return require('./underground.cjs').run(e, index, randomSeed);
  if (mode === 'boss') return require('./boss.cjs').run(e, index, randomSeed);
  const ids = e.active.filter((_, i) => i % parts === part);
  return require('./solo.cjs').run(e, mode === 'tower' ? 0 : 1, randomSeed, 6, 2, 36, ids);
}

function folder(e, mode) {
  const files =
    mode === 'ug'
      ? ['underground.cjs', '../score-underground.cjs']
      : mode === 'boss'
        ? ['battle.cjs', 'boss.cjs']
        : ['battle.cjs', 'solo.cjs', '../score-tower.cjs', '../score-underground.cjs'];
  const inputs = createHash('sha256')
    .update(JSON.stringify([e.active, e.final]))
    .update(seed.toString())
    .update(runJob.toString())
    .digest('hex')
    .slice(0, 20);
  return cacheDir(e.data, mode + '-' + inputs, files);
}

function filename(dir, job) {
  return path.join(dir, [job.batch, job.index, job.part || 0, job.parts || 1].join('-') + '.bin');
}

async function processJobs(input, jobs, count) {
  const start = Date.now();
  let done = 0;
  const pending = jobs.slice();
  await Promise.all(
    Array.from(
      { length: Math.min(count, jobs.length) },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(__filename, { workerData: input });
          const send = () => worker.postMessage(pending.shift() || null);
          worker.on('message', (result) => {
            if (process.env.SCORER_PROGRESS) {
              console.error(++done, jobs.length, Math.round((Date.now() - start) / 1000), result);
            }
            send();
          });
          worker.once('error', reject);
          worker.once('exit', (code) => (code ? reject(Error('Worker exited ' + code)) : resolve()));
          send();
        }),
    ),
  );
}

if (!isMainThread && workerData?.scoring) {
  const { data, choices, final } = workerData;
  const e = configure(roster(data), choices, final);
  const folders = new Map();
  parentPort.on('message', (job) => {
    if (!job) {
      parentPort.close();
      return;
    }
    if (!folders.has(job.mode)) folders.set(job.mode, folder(e, job.mode));
    const file = filename(folders.get(job.mode), job);
    const result = cached(file, () => runJob(e, job));
    parentPort.postMessage([job.mode, job.batch, job.index, job.part || 0, result.calls].join(' '));
  });
} else if (require.main === module) {
  const { input, jobs, count } = v8.deserialize(fs.readFileSync(0));
  processJobs(input, jobs, count).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
module.exports = { processJobs, filename, folder, runJob };

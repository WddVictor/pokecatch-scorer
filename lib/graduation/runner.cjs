'use strict';
const fs = require('node:fs');
const os = require('node:os');
const v8 = require('node:v8');
const { execFileSync } = require('node:child_process');
const { cached } = require('./samples.cjs');
const { filename, folder, runJob } = require('./worker.cjs');
const { seed } = require('./scores.cjs');

// Shards divide the candidates, never the pool of enemies or the random streams.
// The same partitioning works on a single core and on a parallel builder.
function jobsFor(data, batches) {
  const jobs = [];
  for (const [mode, count] of Object.entries({
    boss: data.bosses.length,
    ug: data.biomes.length,
    tower: 1,
    league: 1,
  })) {
    const parts = mode === 'tower' || mode === 'league' ? 12 : 1;
    for (let index = 0; index < count; index++) {
      for (const batch of batches) {
        for (let part = 0; part < parts; part++) jobs.push({ mode, index, batch, part, parts });
      }
    }
  }
  return jobs;
}

function merge(parts) {
  const first = parts[0];
  if (parts.some((p) => p.seed !== first.seed || p.mode !== first.mode || p.index !== first.index)) {
    throw Error('Inconsistent sample seed or opponent across shards');
  }
  if (parts.length === 1) return first;
  return { ...first, calls: parts.reduce((s, p) => s + p.calls, 0), rows: parts.flatMap((p) => p.rows) };
}

function run(e, choices, batches) {
  const jobs = jobsFor(e.data, batches);
  const files = new Map(),
    dirs = new Map();
  const key = ({ mode, index, batch }) => [mode, index, batch].join('/');
  const pending = [];
  for (const job of jobs) {
    if (!dirs.has(job.mode)) dirs.set(job.mode, folder(e, job.mode));
    const file = filename(dirs.get(job.mode), job);
    if (!files.has(key(job))) files.set(key(job), []);
    files.get(key(job)).push({ job, file });
    if (!fs.existsSync(file)) pending.push(job);
  }
  if (pending.length) {
    const count = Math.max(1, Math.min(10, os.availableParallelism() - 1));
    const input = { scoring: true, data: e.data, choices, final: e.final };
    // Keep buildScored synchronous for the update/check scripts. Only simulations
    // run off-thread. The main process combines all rows in fixed roster order.
    execFileSync(process.execPath, [require.resolve('./worker.cjs')], {
      input: v8.serialize({ input, jobs: pending, count }),
      stdio: ['pipe', 'ignore', 'inherit'],
    });
  }
  return (mode, index, batch) => {
    const id = key({ mode, index, batch });
    const parts = files.get(id).map(({ job, file }) => cached(file, () => runJob(e, job)));
    const result = merge(parts);
    if (result.seed !== seed(mode, index, batch) || result.rows.length !== e.active.length) {
      throw Error('Inconsistent sample for ' + id);
    }
    return result;
  };
}

module.exports = { jobsFor, merge, run };

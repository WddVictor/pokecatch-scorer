// Offline only. See boss-study.md for the sampling design and limits.
const assert = require('node:assert/strict');
const { availableParallelism } = require('node:os');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { extractLiteral } = require('../../lib/client-ast.cjs');
const { createRules } = require('../../lib/rules.cjs');
const { createTeamLegality } = require('../../lib/teams.cjs');
const { normalizeScores } = require('../../lib/normalize.cjs');
const { meanGrades, scoreFromGrades } = require('../../docs/state.js');
const { readInputs, roster } = require('./replay.cjs');
const { spearman } = require('./duel.cjs');
const { prepareBattle } = require('./boss-battle.cjs');

const scenarios = ['mixed', 'advantage'];
const mainSeeds = [3191, 5023, 7993];
const holdoutSeeds = [17657, 20117, 23203];
const runs = 24;

function withoutSleep(mon, moves) {
  const sleep = new Set(moves.filter(m => m.status === 'sleep' && !m.power).map(m => m.id));
  return { ...mon, moves: mon.moves.filter(id => !sleep.has(id)) };
}

function battleInputs() {
  const { clientSource, data, scores, names } = readInputs();
  for (const [key, marker] of Object.entries({ critChance: 'CRIT_CHANCE', critMult: 'CRIT_MULT', stallRounds: 'STALL_ROUNDS' })) {
    data.constants[key] = extractLiteral(clientSource, marker + ':');
  }
  return { data, scores, names, mons: roster(data, scores) };
}

function shuffle(values, random) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

// Keep the Mega and legendary slots available to all candidates. Use a shared
// randomized priority list so a conflict replaces only the affected member.
function sampleGroup(mons, legal, rules, types, scenario, random) {
  const pool = mons.flatMap((m, i) => m.ranked && !m.mega && m.rarity !== 'legendary' ? [i] : []);
  const priority = shuffle(pool.filter(i => scenario === 'mixed'
    || mons[i].types.some(t => rules.typeMultiplier(t, types) > 1)), random);
  const controls = shuffle(pool, random);
  return (index, slot) => {
    const core = [];
    for (const i of priority) {
      if (legal.conflicts(index, i) || core.some(j => legal.conflicts(i, j))) continue;
      core.push(i);
      if (core.length === 5) break;
    }
    const substitute = controls.find(i => i !== index && !core.some(j => legal.conflicts(i, j)));
    assert.ok(core.length === 5 && substitute != null, 'Insufficient compatible teammates');
    const team = core.slice();
    team.splice(slot, 0, index);
    core.splice(slot, 0, substitute);
    return { team, reference: core };
  };
}

const totals = () => ({ battles: 0, rounds: 0, dealt: 0, taken: 0, share: 0, ko: 0,
  wins: 0, refWins: 0, winRounds: 0, stall: 0, timeout: 0, physical: 0, special: 0,
  dot: 0, normal: 0, counter: 0, burst: 0, hpRemoved: 0, hpLost: 0 });

function accumulate(sum, result, slot, refWin) {
  const member = result.rows[slot];
  sum.battles++;
  sum.ko += Number(member.ko);
  sum.refWins += Number(refWin);
  if (result.outcome === 'win') {
    sum.wins++;
    sum.winRounds += result.rounds;
  } else if (result.outcome !== 'loss') sum[result.outcome]++;
  for (const key of ['rounds', 'dealt', 'taken', 'physical', 'special', 'dot', 'normal', 'counter', 'burst', 'hpRemoved', 'hpLost']) {
    sum[key] += member[key];
  }
  const total = result.rows.reduce((n, r) => n + r.hpRemoved, 0);
  if (total) sum.share += member.hpRemoved / total;
}

function runBoss(data, mons, bossIndex, repeats, seeds) {
  const rules = createRules(data);
  const entry = data.bosses[bossIndex];
  const types = data.pokemon.find(p => p.id === entry.pokemonId).types;
  const legal = createTeamLegality(data, 6, mons);
  const fight = prepareBattle(data, rules, mons, entry);
  const samples = [];
  for (const scenario of scenarios) {
    for (const seed of seeds) {
      const random = rules.rng((Math.imul(entry.id, 73856093) ^ Math.imul(seed, 19349663)) >>> 0);
      const sums = mons.map(totals);
      let bossHp, controls = 0, sample;
      for (let run = 0; run < repeats; run++) {
        const group = sampleGroup(mons, legal, rules, types, scenario, random);
        const slot = run % 6;
        const roll = 1 + Math.floor(random() * 2147483645);
        const references = new Map();
        for (let i = 0; i < mons.length; i++) {
          const { team, reference } = group(i, slot);
          const key = reference.join(',');
          if (!references.has(key)) {
            references.set(key, fight(reference, rules.rng(roll)).outcome === 'win');
            controls++;
          }
          const trace = mons[i].id === 3 && entry.pokemonId === 145 && !run && seed === seeds[0] ? [] : null;
          const result = fight(team, rules.rng(roll), trace);
          if (trace) sample = { seed, roll, bossId: entry.pokemonId, slot, ...result, events: trace };
          bossHp = result.bossHp;
          accumulate(sums[i], result, slot, references.get(key));
        }
      }
      samples.push({ scenario, seed, bossIndex, bossHp, sums, controls, sample });
    }
  }
  return samples;
}

function grade(sums, effectiveHp, bossHp) {
  return normalizeScores(sums.map((sum, i) => ({
    offense: sum.dealt / (sum.rounds * bossHp),
    defense: sum.taken ? effectiveHp[i] * sum.rounds / sum.taken : Infinity,
  })));
}

const avg = (rows, metric) => rows.reduce((n, r) => n + metric(r), 0) / rows.length;
const quantile = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1];
const overlap = (rows, n) => rows.filter(r => r.currentRank <= n && r.simRank <= n).length;
const rank = (rows, field, rankKey) => [...rows].sort((a, b) => b[field] - a[field]
  || a.dex - b.dex || String(a.id).localeCompare(String(b.id))).forEach((r, i) => { r[rankKey] = i + 1; });

function compare(rows) {
  rank(rows, 'current', 'currentRank');
  rank(rows, 'simulated', 'simRank');
  for (const r of rows) r.delta = r.simulated - r.current;
  const errors = rows.map(r => Math.abs(r.delta)).sort((a, b) => a - b);
  const shifts = rows.map(r => Math.abs(r.simRank - r.currentRank)).sort((a, b) => a - b);
  return {
    rho: spearman(rows.map(r => r.current), rows.map(r => r.simulated)),
    mae: avg(rows, r => Math.abs(r.delta)), bias: avg(rows, r => r.delta),
    median: quantile(errors, 0.5), p90: quantile(errors, 0.9), max: errors.at(-1),
    shiftMedian: quantile(shifts, 0.5), shiftP90: quantile(shifts, 0.9),
    shift50: shifts.filter(d => d >= 50).length, top20: overlap(rows, 20), top50: overlap(rows, 50),
  };
}

function add(target, entry) {
  for (const k of Object.keys(entry)) target[k] += entry[k];
}

function evaluate(results, mons, effectiveHp, published) {
  const sum = mons.map(totals);
  const simulated = meanGrades(results.map(({ bossHp, sums }) => {
    sums.forEach((s, i) => add(sum[i], s));
    return grade(sums, effectiveHp, bossHp);
  }));
  const current = meanGrades(published);
  const rows = mons.flatMap(({ id, dex, ranked }, i) => {
    if (!ranked) return [];
    const s = sum[i];
    return [{ id, dex, current: scoreFromGrades(current, i), simulated: scoreFromGrades(simulated, i),
      offense: current.o[i], simOffense: simulated.o[i], defense: current.d[i], simDefense: simulated.d[i],
      battles: s.battles, win: s.wins / s.battles, winDelta: (s.wins - s.refWins) / s.battles,
      winningRounds: s.wins ? s.winRounds / s.wins : null, ko: s.ko / s.battles,
      share: s.share / s.battles, damage: s.dealt / s.rounds, taken: s.taken / s.rounds,
      hpRemoved: s.hpRemoved / s.rounds, hpLost: s.hpLost / s.rounds,
      dotShare: s.dealt ? s.dot / s.dealt : 0 }];
  });
  const summary = compare(rows);
  const correlation = (a, b) => spearman(rows.map(r => r[a]), rows.map(r => r[b]));
  Object.assign(summary, {
    battles: sum.reduce((n, s) => n + s.battles, 0),
    stalls: sum.reduce((n, s) => n + s.stall, 0), timeouts: sum.reduce((n, s) => n + s.timeout, 0),
    offenseMae: avg(rows, r => Math.abs(r.offense - r.simOffense)),
    defenseMae: avg(rows, r => Math.abs(r.defense - r.simDefense)),
    offenseRho: correlation('offense', 'simOffense'), defenseRho: correlation('defense', 'simDefense'),
    win: avg(rows, r => r.win), winRho: correlation('current', 'winDelta'),
    top20Win: avg(rows.filter(r => r.currentRank <= 20), r => r.win),
    top20WinDelta: avg(rows.filter(r => r.currentRank <= 20), r => r.winDelta),
    top20SimWin: avg(rows.filter(r => r.simRank <= 20), r => r.win),
  });
  return { summary, rows };
}

// Pool raw totals across seeds before grading. Every Boss still has equal weight.
function merge(samples) {
  const [{ bossHp, sums }] = samples;
  const pooled = sums.map(totals);
  for (const s of samples) s.sums.forEach((v, i) => add(pooled[i], v));
  return { bossHp, sums: pooled };
}

async function study({ repeats = runs, parallelism = Math.min(6, availableParallelism()), holdout = false } = {}) {
  const seeds = holdout ? holdoutSeeds : mainSeeds;
  const { data, scores, names, mons } = battleInputs();
  const rules = createRules(data);
  const hp = mons.map(mon => rules.statsOf(mon).hp);
  const bosses = data.bosses.map((boss, i) => {
    assert.equal(boss.pokemonId, mons[scores.bosses[i].mon].id);
    return i;
  });
  const all = Array(bosses.length);
  const jobs = Array.from({ length: parallelism }, (_, i) => new Promise((resolve, reject) => {
    const indices = bosses.filter(j => j % parallelism === i);
    const worker = new Worker(__filename, { workerData: { data, mons, indices, repeats, seeds } });
    worker.on('message', batch => { all[batch[0].bossIndex] = batch; });
    worker.on('error', reject);
    worker.on('exit', code => code ? reject(new Error('Worker exit ' + code)) : resolve());
  }));
  await Promise.all(jobs);
  const report = { meta: scores.meta, repeats, seeds, names, candidates: mons.length, bosses: bosses.length,
    controls: all.flat().reduce((n, batch) => n + batch.controls, 0) };
  for (const scenario of scenarios) {
    const batches = all.map(batch => batch.filter(s => s.scenario === scenario));
    const pooled = batches.map(merge);
    const result = evaluate(pooled, mons, hp, scores.bosses);
    result.bySeed = batches[0].map((sample, i) => ({ seed: sample.seed,
      ...evaluate(batches.map(batch => batch[i]), mons, hp, scores.bosses).summary }));
    result.sample = batches.flat().find(s => s.sample)?.sample;
    result.bosses = pooled.map((r, i) => {
      const { summary, rows } = evaluate([r], mons, hp, [scores.bosses[i]]);
      return { id: data.bosses[i].pokemonId, summary, rows };
    });
    report[scenario] = result;
  }
  return report;
}

if (!isMainThread) {
  const { data, mons, indices, repeats, seeds } = workerData;
  for (const i of indices) parentPort.postMessage(runBoss(data, mons, i, repeats, seeds));
} else if (require.main === module) {
  study({ holdout: process.argv.includes('--holdout') }).then(result => process.stdout.write(JSON.stringify(result) + '\n'));
}
module.exports = { battleInputs, sampleGroup, grade, compare, evaluate, study, withoutSleep };

'use strict';
const { prepareBattle, bossHp } = require('./battle.cjs');
const { pair, faces, swap, teams } = require('./roster.cjs');

// A failed side has zero rounds. Keep failures in the efficiency denominator.
function delta(a, b) {
  let win = 0,
    speed = 0,
    ref = 0,
    both = 0;
  for (let j = 0; j < a.length; j++) {
    if (a[j]) win++;
    if (b[j]) ref++;
    if (a[j] && b[j]) {
      speed += pair(a[j], b[j])[1];
      both++;
    }
  }
  return [(win - ref) / a.length, speed / a.length, win, ref, both];
}

// Every variant starts at draw zero of the same deterministic random stream.
// Store just the longest prefix seen, extending it only when a battle needs it.
function stream(rng) {
  const draws = [];
  let cursor = 0;
  function next() {
    if (cursor === draws.length) draws.push(rng());
    return draws[cursor++];
  }
  next.reset = () => {
    cursor = 0;
    return next;
  };
  return next;
}
function run(e, index, seed, num = 8, tune = 4, n = 12) {
  const { data, rules, roster } = e;
  const entry = data.bosses[index],
    foe = { ...data.pokemon.find((p) => p.id === entry.pokemonId), rank: entry.rank };
  const hp = bossHp(data.constants, rules.statsOf(foe, { candidate: false }), entry);
  const choices = faces(e, foe, true, false, hp);
  const face = (i) => choices.get(i)?.[0] ?? i;
  const fight = prepareBattle(data, rules, roster, entry, true);
  const groups = teams(e, entry.seedGrades, 6, seed, num),
    raw = roster.map(() => [0, 0, 0, 0, 0]);
  const rng = rules.rng(seed + 930001);
  let calls = 0;
  const rows = [],
    sample = [];
  for (const g of groups) {
    const streams = Array.from({ length: tune + n }, () =>
      stream(rules.rng(Math.floor(rng() * 2147483646) + 1)),
    );
    function play(team, train) {
      const a = [],
        from = train ? 0 : tune,
        to = train ? tune : tune + n;
      for (let j = from; j < to; j++) {
        a.push(fight(team, streams[j].reset()));
        calls++;
      }
      return a;
    }
    const cache = new Map();
    const lineup = (t) => t.map((i) => face(e.selected[i]));
    function ref(t) {
      if (!cache.has(t)) {
        const team = lineup(t);
        cache.set(t, [play(team, true), play(team, false)]);
      }
      return cache.get(t);
    }
    const hold = ref(g.team)[1];
    sample.push({ team: g.team, w: hold.filter(Boolean).length });
    for (const i of e.base) {
      const t = g.for(i),
        [a, b] = ref(t),
        opts = swap(t, i, (u) => e.valid(u, 6), g.backup);
      let best = -Infinity,
        u;
      for (const opt of opts) {
        if (opts.length === 1) {
          u = opt;
          break;
        }
        const [w, s] = delta(play(lineup(opt), true), a);
        const score = 0.7 * w + 0.3 * s;
        if (score > best) {
          best = score;
          u = opt;
        }
      }
      const loc = u.indexOf(i),
        team = lineup(u);
      for (const x of e.cases[i]) {
        team[loc] = face(x);
        const d = delta(play(team, false), b),
          r = raw[x];
        for (let k = 0; k < 5; k++) r[k] += d[k];
      }
    }
  }
  for (const i of e.active) {
    const r = raw[i];
    rows.push([i, r[0] / num, r[1] / num, r[2], r[3], r[4]]);
  }
  return { mode: 'boss', index, seed, num, tune, n, calls, sample, rows };
}
module.exports = { run, delta, stream };

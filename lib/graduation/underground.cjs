'use strict';
const path = require('node:path');
const { teams, faces, swap } = require('./roster.cjs');
const { buildRunPlan, bandMidpoint, floorOpponentMultiplier } = require('../teams.cjs');
const { prepareBiomeContext, scalePokemon, MEAN_ROLL, encounterCost } = require('../score-underground.cjs');
const { cacheDir, cached } = require('./samples.cjs');
const size = 50,
  startFloor = 100,
  endFloor = 500;

// Group variants by only the stats that can affect an intermediate value. Confusion
// is also a function of the candidate's attack and cannot use the defence-only group.
function build(e, ctx) {
  const { rules: r, c, roster, width } = e;
  const bands = [],
    next = [],
    dyn = new Map();
  for (const [id, set] of e.dyn) {
    dyn.set(id, { pos: next.length, set });
    next.push([]);
  }
  const own = roster.map((x) => ({ ...r.statsOf(x), hp: r.battleHp(x) }));
  const groups = Array.from({ length: width }, (_, i) => {
    const group = (keys) => {
      const slots = new Map();
      return Array.from({ length: roster.length / width }, (_, v) => {
        const j = i + v * width,
          signature = keys.map((k) => own[j][k]).join(',');
        if (!slots.has(signature)) slots.set(signature, j);
        return slots.get(signature);
      });
    };
    return {
      attack: group(['atk', 'spa']),
      defence: group(['def', 'spd']),
      confused: group(['def', 'spd', 'atk']),
    };
  });
  for (let b = 0; b <= Math.floor((endFloor - startFloor) / size); b++) {
    const floor = bandMidpoint(b, startFloor, endFloor, size),
      scale = floorOpponentMultiplier(floor, c.underground);
    const table = roster.map(() => new Float64Array(ctx.opponents.length));
    bands.push(table);
    for (const { pos, set } of dyn.values())
      next[pos][b] = set.map(() => new Uint8Array(ctx.opponents.length));
    ctx.opponents.forEach(({ mon }, j) => {
      const foe = scalePokemon(mon, scale),
        hp = r.battleHp(foe, { candidate: false }),
        spe = r.statsOf(foe, { candidate: false }).spe;
      for (const [id, arr] of faces(e, foe)) {
        const { pos, set } = dyn.get(id);
        for (let k = 0; k < arr.length; k++) next[pos][b][k][j] = set.indexOf(arr[k]);
      }
      const confusion = foe.moves.some((id) => e.cat.get(id).status === 'confusion');
      const attacks = [],
        hits = [];
      for (let i = 0; i < width; i++) {
        const group = groups[i],
          defence = confusion ? group.confused : group.defence;
        const roundsByDamage = new Map();
        for (let v = 0; v < group.attack.length; v++) {
          const x = i + v * width,
            atk = group.attack[v],
            def = defence[v];
          if (atk === x) {
            const best = r.bestAttack(roster[x], foe, {
              attackerCandidate: true,
              defenderCandidate: false,
            });
            const key = best.move?.id + '-' + best.dealt;
            if (!roundsByDamage.has(key)) {
              const rates = r.statusRates(roster[x], foe, best);
              const raw = r.roundsToKo((MEAN_ROLL * best.dealt) / hp, rates);
              roundsByDamage.set(
                key,
                Math.max(1, Math.min(Number.isFinite(raw) ? raw : c.maxRounds, c.maxRounds)),
              );
            }
            attacks[x] = roundsByDamage.get(key);
          }
          if (def === x) hits[x] = r.statusTaken(foe, roster[x]);
          const t = hits[def];
          const cost = encounterCost({
            rounds: attacks[atk],
            lost: t.lost,
            first: own[x].spe === spe ? 0.5 : own[x].spe > spe ? 1 : 0,
            hit: t.hit,
            status: t.status,
            battleHp: own[x].hp,
            foeDamage: ctx.settings.foeDamage,
          });
          if (!Number.isFinite(cost) || cost < 0) throw Error('Invalid underground cost');
          table[x][j] = cost;
        }
      }
    });
  }
  return { bands, next, dyn };
}
function prepare(e, index) {
  const ctx = prepareBiomeContext(e.data, e.data.biomes[index]);
  const folder = cacheDir(e.data, 'biome', ['underground.cjs', '../score-underground.cjs']);
  return { ctx, model: cached(path.join(folder, index + '.bin'), () => build(e, ctx)) };
}
function walk(model, team, plan, from, n) {
  const { bands, next, dyn } = model,
    { wilds, guards, camps, extraWildOffsets: offs, extraWilds: extra, floorCount: len, bandSize } = plan;
  const slot = team.findIndex((x) => dyn.has(x)),
    d = dyn.get(team[slot]);
  const result = [],
    hp = [1, 1, 1],
    rows = bands.map((b) => team.map((i) => b[i]));
  let band = 0,
    form = 0;
  function fight(j) {
    const table = rows[band];
    if (d && hp[slot] > 0) {
      form = next[d.pos][band][form][j];
      table[slot] = bands[band][d.set[form]];
    }
    let left = 1;
    while (left > 0) {
      let min = Infinity,
        k = -1;
      for (let i = 0; i < 3; i++)
        if (hp[i] > 0 && table[i][j] < min) {
          min = table[i][j];
          k = i;
        }
      if (k === -1) return false;
      const need = left * min;
      if (hp[k] > need) {
        hp[k] -= need;
        return true;
      }
      left -= hp[k] / min;
      hp[k] = 0;
      if (left <= 1e-15) return true;
    }
    return true;
  }
  for (let run = from; run < from + n; run++) {
    hp.fill(1);
    form = 0;
    let f = 0;
    floors: for (; f < len; f++) {
      band = Math.floor(f / bandSize);
      const j = run * len + f;
      if (!fight(wilds[j])) break;
      if (offs) for (let k = offs[j]; k < offs[j + 1]; k++) if (!fight(extra[k])) break floors;
      if (guards[j] >= 0) {
        hp.fill(1);
        if (!fight(guards[j])) break;
      } else if (camps[j]) hp.fill(1);
    }
    result.push(f);
  }
  return result;
}
const sum = (a) => a.reduce((s, x) => s + x, 0);
function run(e, index, seed, num = 8, tune = 12, n = 32) {
  const { data, c, rules, roster } = e;
  const entry = data.biomes[index],
    { ctx, model } = prepare(e, index);
  const groups = teams(e, entry.seedGrades, 3, seed, num);
  const raw = new Float64Array(roster.length),
    refs = new Float64Array(roster.length);
  const rows = [],
    sample = [],
    rng = rules.rng(seed + 98373);
  let calls = 0;
  for (const g of groups) {
    const plan = buildRunPlan({
      rules,
      runs: tune + n,
      seed: Math.floor(rng() * 2147483646) + 1,
      startFloor,
      endFloor,
      wildCount: ctx.wild.length,
      guardCount: ctx.guards.length,
      guardEvery: ctx.settings.guardEvery,
      camp: c.underground.CAMP,
      extraFights: c.underground.EXTRA_FIGHTS,
      bandSize: size,
    });
    const cache = new Map();
    function ref(t) {
      if (!cache.has(t)) {
        cache.set(
          t,
          sum(
            walk(
              model,
              t.map((i) => e.selected[i]),
              plan,
              tune,
              n,
            ),
          ),
        );
        calls += n;
      }
      return cache.get(t);
    }
    sample.push({ team: g.team, depth: ref(g.team) / n });
    for (const i of e.base) {
      const t = g.for(i),
        r = ref(t),
        opts = swap(t, i, (u) => e.valid(u, 3), g.backup);
      let best = -Infinity,
        u;
      for (const opt of opts) {
        if (opts.length === 1) {
          u = opt;
          break;
        }
        const score = sum(
          walk(
            model,
            opt.map((id) => e.selected[id]),
            plan,
            0,
            tune,
          ),
        );
        calls += tune;
        if (score > best) {
          best = score;
          u = opt;
        }
      }
      const loc = u.indexOf(i);
      u = u.map((id) => e.selected[id]);
      function calc(x) {
        const play = walk(model, u.with(loc, x), plan, tune, n);
        calls += n;
        raw[x] += sum(play);
        refs[x] += r;
      }
      e.cases[i].forEach(calc);
    }
  }
  for (const i of e.active) rows.push([i, raw[i] / (num * n), refs[i] / (num * n)]);
  return { mode: 'ug', index, seed, num, tune, n, calls, sample, rows };
}
module.exports = { build, prepare, run, walk };

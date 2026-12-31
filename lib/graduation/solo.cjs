'use strict';
const {
  unit,
  attacks,
  selectMove,
  skipReason,
  rollDamage,
  applyStatus,
  release,
  lasting,
} = require('./battle.cjs');
const { plate, faces, shuffle } = require('./roster.cjs'),
  { scalePokemon } = require('../score-underground.cjs');
const { towerStatMult } = require('../score-tower.cjs');
const assert = require('node:assert/strict');
function tower(e, seed, normal, bossCount) {
  const types = Object.keys(e.c.typeChart),
    themes = (types.length * (types.length - 1)) / 2,
    list = e.data.pokemon.filter((x) => x.tower),
    g = e.c.tower;
  const mult = towerStatMult(200, e.data.tower);
  const ranked = (mon) => Object.values(mon.stats).reduce((a, b) => a + b, 0);
  const out = [],
    random = e.rules.rng(seed);
  for (let a = 0; a < types.length; a++)
    for (let b = 0; b < a; b++) {
      const pool = list.filter((m) => m.types.includes(types[a]) || m.types.includes(types[b]));
      const top = pool
        .slice()
        .sort((x, y) => ranked(y) - ranked(x))
        .slice(0, g.BOSS_TOP);
      for (let j = 0; j < normal + bossCount; j++) {
        const boss = j >= normal;
        const scale = boss ? e.c.rankStat ** 5 * (1 + (4 + g.RANKS.BOSS) * g.RANKS.OVER_PT) : mult;
        const foes = shuffle(boss ? top : pool, random)
          .slice(0, g.SIZE)
          .map((x) => scalePokemon(x, scale));
        out.push({
          tower: true,
          boss,
          foes,
          scale,
          hpMult: 1,
          dmg: e.c.enemyDamage.trainer,
          weight: (boss ? 0.1 / bossCount : 0.9 / normal) / themes,
        });
      }
    }
  return out;
}
function league(e) {
  const { data, c } = e;
  return data.league.map((t) => ({
    tower: false,
    foes: t.team.map((id) => ({ ...data.pokemon.find((x) => x.id === id), rank: 5 })),
    hpMult: c.gymHpMult * t.power * Math.max(1, c.teamSize / t.team.length) ** c.gymTeamExp,
    dmg: c.gymDamage * t.power,
    scale: 1,
  }));
}
function opponentHp({ rules, c }, foe, hpMult) {
  return Math.floor(rules.statsOf(foe, { candidate: false }).hp * c.hpLevelMax * c.hpBoost * hpMult);
}
function chain(e, getAlly, sc, random, memo = null) {
  const { rules, c } = e;
  let k = 0,
    turns = 0,
    quiet = 0,
    a;
  function end(win = false) {
    return { win, k, turns, hp: Math.max(a.hp, 0) / a.profile.maxHp };
  }
  for (let j = 0; j < sc.foes.length; j++) {
    const foe = sc.foes[j],
      player = getAlly(foe, j);
    const key = foe.id + (sc.boss ? 1e6 : 0) + (sc.leagueKey || 0) * 1e6;
    let entry = memo?.get(player)?.get(key);
    if (!entry) {
      const ally = { mon: player, stats: rules.statsOf(player), maxHp: rules.battleHp(player) };
      const target = {
        mon: foe,
        stats: rules.statsOf(foe, { candidate: false }),
        maxHp: opponentHp(e, foe, sc.hpMult),
      };
      ally.choices = attacks(ally, target, e.cat, rules, c, 1);
      target.choices = attacks(target, ally, e.cat, rules, c, sc.dmg);
      entry = { ally, target };
      if (memo) {
        if (!memo.has(player)) memo.set(player, new Map());
        memo.get(player).set(key, entry);
      }
    }
    if (!a) a = unit(entry.ally);
    else {
      if (a.profile.mon.id !== entry.ally.mon.id) {
        a.hp = Math.max(1, Math.round((entry.ally.maxHp * a.hp) / a.profile.maxHp));
        a.missed = false;
      }
      a.profile = entry.ally;
    }
    const b = unit(entry.target);
    const turn = (x, y, scale) => {
      const skipped = skipReason(x, c, random);
      if (skipped === 'confusion') {
        const s = x.profile.stats;
        x.hp -= Math.max(1, Math.floor((42 * 40 * s.atk) / s.def / 50 + 2));
        quiet = 0;
      } else if (!skipped) {
        const choice = selectMove(x.profile.choices(x.status, y.status, x, y), y, c, random);
        const dmg = choice.hits ? rollDamage(x, y, choice, scale, c, random) : 0;
        y.hp -= dmg;
        if (dmg) {
          quiet = 0;
          if (
            (y.status === 'freeze' && choice.move.type === 'fire') ||
            (c.powerIf?.[choice.move.id]?.cure && c.powerIf?.[choice.move.id].foe.includes(y.status))
          )
            release(y, c);
        }
        const m = choice.move;
        if (y.hp > 0 && m.status && (!choice.hits || dmg)) {
          const eff = !sc.tower && x === a ? { ...m, statusChance: m.statusChance * c.elite.RESIST[5] } : m;
          if (applyStatus(y, eff, x, c, random)) quiet = 0;
        }
      }
      if (x.hp > 0 && y.hp > 0) {
        if (lasting(x.status)) {
          x.hp -= Math.max(1, Math.floor(x.profile.maxHp / 8));
          if (!--x.left) release(x, c);
          quiet = 0;
        } else if (x.status === 'paralysis' && !--x.left) release(x, c);
      }
    };
    while (a.hp > 0 && b.hp > 0) {
      if (turns >= c.maxRounds || quiet >= c.stallRounds) return end();
      turns++;
      quiet++;
      const diff =
        a.profile.stats.spe * (a.status === 'paralysis' ? 0.25 : 1) -
        b.profile.stats.spe * (b.status === 'paralysis' ? 0.25 : 1);
      const first = diff > 0 || (diff === 0 && random() < 0.5);
      if (first) turn(a, b, 1);
      else turn(b, a, sc.dmg);
      if (a.hp > 0 && b.hp > 0) {
        if (first) turn(b, a, sc.dmg);
        else turn(a, b, 1);
      }
    }
    if (a.hp <= 0) return end();
    k++;
  }
  return end(true);
}
function run(e, index, seed, normal = 6, bossCount = 2, repeat = 32, ids = e.base) {
  const isTower = index === 0,
    scenarios = isTower ? tower(e, seed, normal, bossCount) : league(e),
    choices = new Map();
  // Restrict shape evaluation to the Arceus variants actually present in this job.
  const local = { ...e, dyn: new Map(ids.filter((i) => e.dyn.has(i)).map((i) => [i, e.dyn.get(i)])) };
  const rng = e.rules.rng(seed + 491321);
  for (const [j, sc] of scenarios.entries()) {
    sc.seeds = Array.from({ length: isTower ? 1 : repeat }, () => Math.floor(rng() * 2147483646) + 1);
    if (!isTower) sc.leagueKey = j + 1;
    sc.faces = sc.foes.map((foe) => {
      if (!local.dyn.size) return null;
      // The same species can have different HP against different trainers.
      const key = foe.id + (sc.boss ? 1e6 : 0) + (sc.leagueKey || 0) * 1e6;
      if (!choices.has(key))
        choices.set(key, faces(local, foe, false, isTower, opponentHp(e, foe, sc.hpMult)));
      return choices.get(key);
    });
  }
  const rows = [];
  let calls = 0;
  for (const i of ids) {
    const set = e.dyn.get(i),
      memo = new Map(),
      initial = e.roster[i];
    let score = 0,
      success = 0,
      hp = 0,
      turns = 0,
      eff = 0,
      switches = 0;
    const f = set?.map((id) => (isTower ? plate(initial, e.roster[id]) : e.roster[id]));
    const byTrainer = [];
    for (const sc of scenarios) {
      let w = 0,
        t = 0,
        k = 0,
        h = 0;
      for (const stream of sc.seeds) {
        let cur = 0;
        const pick = (_, j) => {
          if (!set) return initial;
          const a = sc.faces[j].get(i)[cur],
            prev = cur;
          cur = set.indexOf(a);
          if (cur !== prev) switches++;
          return f[cur];
        };
        const r = chain(e, pick, sc, e.rules.rng(stream), memo);
        calls++;
        assert.ok(r.turns > 0 && r.hp >= 0 && r.hp <= 1);
        w += Number(r.win);
        t += r.turns;
        k += r.k;
        h += r.hp;
      }
      const weight = isTower ? sc.weight : 1 / scenarios.length;
      success += (weight * w) / sc.seeds.length;
      turns += (weight * t) / sc.seeds.length;
      hp += (weight * h) / sc.seeds.length;
      score += (weight * k) / sc.seeds.length;
      eff += (weight * w) / t;
      if (!isTower) byTrainer.push([w, t, k]);
    }
    rows.push([i, score, success, hp, turns, eff, switches, byTrainer]);
  }
  return { mode: 'solo', index, seed, normal, bossCount, repeat, calls, rows };
}
module.exports = { run, chain, tower, league, opponentHp };

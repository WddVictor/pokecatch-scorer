'use strict';
const { createRules, maxBuildCandidate, TASTE_STATS } = require('../rules.cjs');
const { createTeamLegality } = require('../teams.cjs');
const assert = require('node:assert/strict');
function pick(forms, current, values, tower = false) {
  let win = current,
    best = values[current] + 0.05;
  for (let i = 0; i < forms.length; i++)
    if ((tower || forms[i].shiny === forms[current].shiny) && values[i] > best) {
      best = values[i];
      win = i;
    }
  return win;
}
function plate(a, b) {
  return { ...a, id: b.id, types: b.types, moves: b.moves, key: b.key };
}
function swap(team, x, valid, backup) {
  const options = [];
  for (let j = 0; j < team.length; j++) {
    const t = team.with(j, x);
    if (valid(t)) options.push(t);
  }
  if (!options.length)
    for (let j = 0; j < team.length; j++)
      for (let k = 0; k < team.length; k++) {
        if (k === j) continue;
        for (const b of backup) {
          if (b === x || team.includes(b)) continue;
          const t = team.with(j, x).with(k, b);
          if (valid(t)) {
            options.push(t);
            break;
          }
        }
      }
  assert.ok(options.length, 'no legal replacement for ' + x + ' in ' + team);
  return options;
}
function pair(x, y) {
  return [Number(x > 0) - Number(y > 0), x && y ? (y - x) / Math.max(x, y) : 0];
}
function rageAdd(n, on, size = 6) {
  return on ? size / n : 1;
}
function power(c, id, base, own, other, user, foe, ai = false) {
  const hp = c.powerHP?.[id];
  if (hp) {
    if (hp.low) {
      const rank = Math.floor(48 * user);
      return hp.low.find((l) => rank <= l[0])[1] / base;
    }
    return Math.max(1 / base, hp.foe ? foe : user);
  }
  const p = c.powerIf?.[id];
  if (!p || (ai && p.cure)) return 1;
  if (!(p.foe ? p.foe.includes(other) : p.self ? p.self.includes(own) : foe <= 0.5)) return 1;
  const m = c.statusFx.STAT[own];
  return p.fullAtk && m?.[0] === 'atk' ? 2 / m[1] : 2;
}
// Keep the original indices for portraits, learnsets, opponents and historical links.
// A variant uses the same offset for every species. Only the base indices vote on medians.
const pairs = [
  null,
  ...TASTE_STATS.flatMap((up) => TASTE_STATS.filter((down) => up !== down).map((down) => ({ up, down }))),
];
function rankingIndices(data) {
  return data.pokemon.flatMap((m, i) => (m.dex !== 493 || m.id === 493 ? [i] : []));
}
function roster(data) {
  const c = data.constants,
    rules = createRules(data),
    width = data.pokemon.length;
  const roster = pairs.flatMap((taste) => data.pokemon.map((mon) => maxBuildCandidate(mon, taste)));
  const arc = data.pokemon.findIndex((m) => m.id === 493);
  const forms = data.pokemon
    .flatMap((m, i) => (m.dex === 493 ? [i] : []))
    .sort((i, j) => roster[i].id - roster[j].id);
  if (forms.length && forms[0] !== arc) throw Error('Missing base Arceus');
  const base = rankingIndices(data);
  const dyn = new Map();
  if (forms.length)
    for (let v = 0; v < pairs.length; v++)
      dyn.set(
        arc + width * v,
        forms.map((i) => i + width * v),
      );
  const cat = new Map(data.moves.map((m) => [m.id, m]));
  const legal = createTeamLegality(data, null, data.pokemon);
  const legend = (i) => roster[i].rarity === 'legendary';
  function valid(t, n) {
    const ids = t.map((i) => i % width);
    return legal.legalTeam(ids, n) && (n !== 6 || ids.filter(legend).length <= c.elite.LEGENDS);
  }
  const all = base.map((i) => pairs.map((_, v) => i + v * width));
  return {
    data,
    c,
    rules,
    roster,
    base,
    arc,
    forms,
    dyn,
    cat,
    valid,
    legend,
    width,
    all,
    active: all.flat(),
  };
}
function configure(e, choices, final = false) {
  const cases = {},
    active = [],
    selected = [];
  e.base.forEach((i, j) => {
    const ids = choices ? choices[j] : e.all[j];
    cases[i] = ids;
    active.push(...ids);
    selected[i] = final ? ids[0] : i;
  });
  return { ...e, cases, active, selected, final };
}
function matchValue(e, a, b, zone = false, foeHp) {
  const { rules, c, cat } = e;
  const sa = rules.statsOf(a),
    sb = rules.statsOf(b, { candidate: false });
  function turns(x, y, s, t, hp) {
    let best = 0,
      hit = 0;
    for (const id of x.moves) {
      const m = cat.get(id);
      if (!m.power) continue;
      const phys = m.category === 'physical',
        p = m.power * power(c, id, m.power, '', '', 1, 1, true);
      const dmg =
        ((42 * p * (phys ? s.atk : s.spa)) / (phys ? t.def : t.spd) / 50 + 2) *
        rules.typeMultiplier(m.type, y.types) *
        (x.types.includes(m.type) ? 1.5 : 1);
      if (dmg * m.accuracy > best) {
        best = dmg * m.accuracy;
        hit = Math.max(1, Math.floor(dmg * 0.925)) * m.accuracy;
      }
    }
    if (!best) {
      const m = cat.get('struggle');
      hit = Math.max(1, Math.floor(((42 * m.power * s.atk) / t.def / 50 + 2) * 0.925)) * m.accuracy;
    }
    return hit ? Math.max(1, hp / hit) : 1e3;
  }
  return Math.log2(
    turns(b, a, sb, sa, rules.battleHp(a, { zone })) /
      turns(a, b, sa, sb, foeHp ?? rules.battleHp(b, { zone, candidate: false })),
  );
}
function faces(e, foe, zone = false, tower = false, foeHp) {
  const table = new Map();
  for (const [who, set] of e.dyn) {
    const forms = set.map((i) => (tower ? plate(e.roster[who], e.roster[i]) : e.roster[i]));
    const values = forms.map((a) => matchValue(e, a, foe, zone, foeHp));
    table.set(
      who,
      set.map((i, index) => set[pick(forms, index, values, tower)]),
    );
  }
  return table;
}
function shuffle(a, r) {
  a = a.slice();
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
}
function teams(e, grades, n, seed, num) {
  const rng = e.rules.rng(seed),
    top = e.base.filter((i) => e.roster[i].ranked).sort((a, b) => grades[b] - grades[a]);
  const cat = (i) => Number(e.roster[i].mega) + 2 * Number(e.legend(i));
  const pools = [60, 15, 20, 8].map((size, j) => top.filter((i) => cat(i) === j).slice(0, size));
  const patterns =
    n === 6
      ? [
          [0, 0],
          [1, 0],
          [2, 0],
          [1, 2],
          [3, 0],
          [1, 2],
          [2, 0],
          [1, 0],
        ]
      : [
          [1, 2],
          [2, 2],
          [1, 0],
          [2, 0],
          [3, 2],
          [1, 2],
          [0, 0],
          [2, 2],
        ];
  return Array.from({ length: num }, (_, s) => {
    const slots = shuffle([...patterns[s % patterns.length], ...Array(n - 2).fill(0)], rng);
    const queues = slots.map((g) => shuffle(pools[g], rng)),
      backup = shuffle(pools[0], rng);
    function build(omit) {
      const t = [];
      for (const q of queues) {
        const x = q.find((i) => i !== omit && e.valid([...t, i], null));
        assert.ok(x !== undefined);
        t.push(x);
      }
      assert.ok(e.valid(t, n));
      return t;
    }
    const team = build(-1),
      alt = new Map(team.map((i) => [i, build(i)]));
    return {
      team,
      backup,
      for(i) {
        return alt.get(i) || team;
      },
    };
  });
}
module.exports = {
  pick,
  plate,
  swap,
  pair,
  rageAdd,
  power,
  roster,
  rankingIndices,
  configure,
  pairs,
  matchValue,
  faces,
  shuffle,
  teams,
};

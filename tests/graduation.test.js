const { test } = require('node:test');
const assert = require('node:assert/strict');

test('underground reference teams prefer sampled depth and keep A and B disjoint', () => {
  const { chooseReferenceTeams } = require('../lib/graduation/diagnostics.cjs');
  const byScore = Array.from({ length: 12 }, (_, i) => i);
  const choices = chooseReferenceTeams([{ id: 'first', byScore }, { id: 'second', byScore }], [
    [{ team: [3, 4, 5], depth: 50 }, { team: [0, 1, 2], depth: 60 }],
    [{ team: [0, 3, 6], depth: 60 }],
  ], (team, size) => (!size || team.length === size) && new Set(team).size === team.length);
  assert.deepEqual(choices, [
    { best: [0, 1, 2], teams: [[0, 1, 2], [6, 7, 8]] },
    { best: [0, 3, 6], teams: [[3, 4, 5], [9, 10, 11]] },
  ]);
});
const rules = () => require('../lib/graduation/roster.cjs');

test('graduation keeps every plate in the simulator and only one in the median', () => {
  const { roster } = rules();
  const pokemon = [493, 49302, 3, 49301, 4].map((id, i) => ({
    id,
    dex: id >= 493 ? 493 : id,
    ranked: true,
    shinyEligible: true,
    types: ['normal'],
    moves: [],
    rarity: 'common',
    stats: { hp: 120 },
    collectionBonus: id >= 493 ? 0.2 : 0,
  }));
  const e = roster({
    pokemon,
    constants: { elite: { LEGENDS: 1 }, shinyDex: { ON: true, MAX: 0.2 } },
    moves: [],
  });
  assert.deepEqual(e.base, [0, 2, 4]);
  assert.equal(e.forms.length, 3);
  assert.equal(e.rules.statsOf(e.roster[0]).hp, 1013);
  assert.equal(e.active.length, 63);
  assert.equal(e.dyn.size, 21);
  for (const [id, set] of e.dyn)
    for (const k of set) assert.deepEqual(e.roster[id].taste, e.roster[k].taste);
});
test('switching uses the current shiny group, a strict threshold and dedicated tower forms', () => {
  const { pick, plate } = rules(),
    f = [{ shiny: true }, { shiny: true }, { shiny: false }];
  assert.equal(pick(f, 0, [1, 1.05, 2]), 0);
  assert.equal(pick(f, 0, [1, 1.051, 2]), 1);
  assert.equal(pick(f, 0, [1, 1.051, 2], true), 2);
  const x = plate(
    { id: 493, shiny: true, stats: { hp: 120 }, taste: { up: 'spa' } },
    { id: 49301, shiny: false, types: ['fire'], moves: ['judgment-fire'] },
  );
  assert.deepEqual(
    [x.id, x.shiny, x.stats.hp, x.taste.up, x.moves],
    [49301, true, 120, 'spa', ['judgment-fire']],
  );
});
test('a Mega legendary can displace two conflicting occupants and fills the vacant slot', () => {
  const { swap } = rules();
  const valid = (t) =>
    t.filter((x) => [1, 3].includes(x)).length <= 1 && t.filter((x) => [2, 3].includes(x)).length <= 1;
  assert.deepEqual(swap([0, 1, 2], 3, valid, [4]), [
    [0, 3, 4],
    [0, 4, 3],
  ]);
  assert.throws(() => swap([0, 1, 2], 3, valid, []), /replacement/);
});
test('battle multipliers depend on HP, status, and surviving teammates', () => {
  const { power, rageAdd } = rules();
  assert.equal(rageAdd(2, true, 6), 3);
  assert.equal(rageAdd(1, false, 6), 1);
  const c = {
    powerHP: {
      f: {
        low: [
          [1, 200],
          [48, 20],
        ],
      },
      e: { user: true },
    },
    powerIf: { b: { half: true }, v: { self: ['burn'], fullAtk: true }, h: { foe: ['sleep'], cure: true } },
    statusFx: { STAT: { burn: ['atk', 0.75] } },
  };
  assert.equal(power(c, 'b', 50, '', '', 1, 0.5), 2);
  assert.equal(power(c, 'e', 150, '', '', 0.25, 1), 0.25);
  assert.equal(power(c, 'f', 20, '', '', 0.03, 1), 10);
  assert.equal(power(c, 'v', 70, 'burn', '', 1, 1), 2 / 0.75);
  assert.equal(power(c, 'h', 70, '', 'sleep', 1, 1, true), 1);
  assert.equal(power(c, 'h', 70, '', 'sleep', 1, 1), 2);
});
test('only shared wins can contribute round savings', () => {
  const { delta } = require('../lib/graduation/boss.cjs');
  assert.deepEqual(delta([0, 10, 7, 5], [6, 0, 7, 10]).slice(0, 4), [0, 0.125, 3, 3]);
});
test('phase-specific matchup inputs retain all opponents and exclude invalid denominators', () => {
  const { input, seed } = require('../lib/graduation/scores.cjs');
  assert.deepEqual(input('boss', [0, -0.1, 0.03]), [0.9, 1.03]);
  assert.deepEqual(input('ug', [0, 240, 200]), [1.2]);
  assert.deepEqual(input('tower', [0, 3, 1, 0.5]), [1.875]);
  assert.deepEqual(input('league', [0, 0, 0, 0, 0, 0, 0, [[6, 48, 1]]], 0), [0.125]);
  assert.throws(() => input('ug', [0, 222, 0]), /denominator/);
  assert.throws(() => input('league', [0, 0, 0, 0, 0, 0, 0, [[0, 0, 0]]], 0), /denominator/);
  const seeds = new Set();
  for (let r = 0; r < 3; r++) for (let j = 0; j < 68; j++) seeds.add(seed('boss', j, r));
  assert.equal(seeds.size, 204);
});
test('the extraction cache provides all simulator constants in a single model', (t) => {
  const fs = require('node:fs');
  if (!fs.existsSync('dev/local/bundle-app.js')) return t.skip('no local client');
  const { createGameData } = require('../lib/game-data.cjs');
  const data = createGameData({
    clientSource: fs.readFileSync('dev/local/bundle-app.js', 'utf8'),
    localeSources: Object.fromEntries(
      ['zh-Hans', 'en', 'zh-Hant'].map((l) => [l, fs.readFileSync('dev/local/lang-' + l + '.js', 'utf8')]),
    ),
  });
  const c = data.constants;
  assert.equal(c.teamSize, 6);
  assert.ok(c.critChance > 0 && c.critMult > 1 && c.stallRounds > 0);
  assert.ok(c.powerHP && c.powerIf);
  if (data.meta.clientVersion === '0.6.401') {
    assert.equal(data.pokemon.find((m) => m.id === 184).stats.atk, 90);
    assert.equal(data.moves.find((m) => m.id === 'geomancy').power, 130);
    const e = rules().roster(data);
    assert.equal(e.base.length, 862);
    const { league, opponentHp } = require('../lib/graduation/solo.cjs');
    const scenario = league(e).find((t) => t.foes.some((f) => f.id === 91));
    const cloyster = scenario.foes.find((foe) => foe.id === 91);
    const type = (hp) => e.roster[rules().faces(e, cloyster, false, false, hp).get(e.arc)[0]].types[0];
    assert.equal(type(), 'electric');
    assert.equal(type(opponentHp(e, cloyster, scenario.hpMult)), 'water');
    assert.equal(e.base.filter((i) => e.roster[i].ranked).length, 506);
  }
});
test('underground teams retain HP, restores happen at camps, and floor count is bounded', () => {
  const { walk } = require('../lib/graduation/underground.cjs');
  const model = { bands: [[[0.8], [0.8], [0.8]]], dyn: new Map() };
  const plan = {
    wilds: new Uint8Array(5),
    guards: new Int32Array(5).fill(-1),
    camps: new Uint8Array(5),
    floorCount: 5,
    bandSize: 50,
  };
  assert.deepEqual(walk(model, [0, 1, 2], plan, 0, 1), [3]);
  plan.camps[2] = 1;
  assert.deepEqual(walk(model, [0, 1, 2], plan, 0, 1), [5]);
});
test('a chained challenger keeps current HP and its round budget on the next foe', () => {
  const { chain } = require('../lib/graduation/solo.cjs');
  const stats = { hp: 900, spe: 60, atk: 55, def: 55, spa: 55, spd: 55 };
  const mon = { types: ['normal'], moves: ['pound'], stats, id: 12 };
  const constants = {
    maxLevel: 100,
    maxRounds: 2,
    stallRounds: 8,
    critChance: 0,
    hpLevelMax: 2.5,
    hpBoost: 1.1,
    statusFx: { STAT: {} },
    multiHit: {},
    statusMoveChance: 0,
  };
  const e = rules().roster({
    pokemon: [mon],
    constants,
    moves: [{ id: 'pound', type: 'normal', category: 'physical', power: 40, accuracy: 1 }],
  });
  const ally = { ...mon, stats: { ...stats, hp: 60, atk: 200, spe: 5 } };
  const foe = { ...mon, stats: { ...stats, hp: 1, atk: 15, def: 1 } };
  const r = chain(
    e,
    () => ally,
    { tower: true, foes: [foe, foe, foe], hpMult: 1, scale: 1, dmg: 1 },
    () => 0.5,
  );
  assert.equal(r.k, 2);
  assert.equal(r.turns, 2);
  assert.equal(r.win, false);
  assert.ok(r.hp < 1 && r.hp > 0);
});
test('neutral safety and the published tie-break ignore League completely', () => {
  const { select, keep, describe } = require('../lib/graduation/tastes.cjs');
  const { pairs } = rules();
  const rows = [
    [100, 100, 100, 100],
    [102, 100, 100, 50],
    [100, 102, 100, 150],
    [135, 99, 156, 199],
  ];
  assert.equal(select(rows, 1), 1);
  assert.equal(select(rows, 2), 2);
  assert.equal(select(rows, -1), 1);
  assert.equal(keep(2, 1, [0.1, 0.2, 0.25]), 2);
  assert.equal(keep(2, 1, [1, 0, 0.5]), 1);
  assert.equal(keep(2, 1, [1, 0.1, 0.24999]), 1);
  assert.equal(keep(2, -1, []), 2);
  const rec = describe(rows, 1);
  assert.equal(rec.up, pairs[1].up);
  assert.equal(rec.overall, 0.8);
  assert.equal(rec.bestByMode.league.up, pairs[3].up);
  assert.equal(rec.bestByMode.league.down, pairs[3].down);
  assert.equal(rec.bestByMode.league.delta, 99);
  assert.equal(rec.gaps.league, -149);
});
test('no universally positive taste chooses the least damaging worst mode before weighted gain', () => {
  const { select } = require('../lib/graduation/tastes.cjs');
  assert.equal(
    select(
      [
        [100, 100, 100, 50],
        [99, 103, 108, 0],
        [98, 130, 129, 100],
      ],
      2,
    ),
    1,
  );
});
test('normalization uses neutral controls only and normalizes before aggregating', () => {
  const { component, pooled } = require('../lib/graduation/scores.cjs');
  const result = component([1, 2, 3, 90, 110], [0, 1, 2]);
  assert.equal(result.median, 2);
  assert.equal(result.values[0], 50);
  assert.equal(result.values[1], 100);
  assert.deepEqual(component([0, 0], [0, 1]).values, [0, 0]);
  assert.throws(() => component([1, NaN], [0]), /Invalid/);
  assert.equal(
    pooled('ug', [
      [0, 2, 1],
      [0, 2, 3],
    ])[1],
    2,
  );
  assert.equal(
    pooled('ug', [
      [0, 2, 1],
      [0, 2, 3],
    ])[2],
    2,
  );
  assert.deepEqual(
    pooled('league', [
      [0, 0, 0, 0, 0, 0, 0, [[1, 40, 1]]],
      [0, 0, 0, 0, 0, 0, 0, [[2, 20, 2]]],
    ])[7][0].slice(0, 2),
    [3, 60],
  );
});
test('graduation jobs cover each opponent once per batch with deterministic solo partitions', () => {
  const { jobsFor, merge } = require('../lib/graduation/runner.cjs');
  const jobs = jobsFor({ bosses: [1, 2], biomes: [1] }, [1, 2]);
  assert.equal(jobs.filter((j) => j.mode === 'boss').length, 4);
  assert.equal(jobs.filter((j) => j.mode === 'ug').length, 2);
  const shards = jobs.filter((j) => j.mode === 'tower' && j.batch === 2);
  assert.equal(shards.length, 12);
  const parts = shards.map((j, k) => ({ mode: 'solo', index: 0, seed: 9, rows: [[k]], calls: 2 }));
  assert.equal(merge(parts).rows.length, 12);
  assert.equal(merge(parts).calls, 24);
  assert.throws(() => merge([...parts, { ...parts[0], seed: 0 }]), /seed/);
});
test('three batch grades retain the original form indices without giving extra votes to plates', () => {
  const { evaluate } = require('../lib/graduation/scores.cjs');
  const e = {
    base: [0, 2],
    active: [3, 5],
    forms: [0, 1],
    arc: 0,
    width: 3,
    selected: [3, , 5],
    data: { bosses: [1], biomes: [1], league: [1] },
  };
  const result = evaluate(
    e,
    (mode, index, b) => ({
      num: 8,
      n: 12,
      repeat: 36,
      rows: e.active.map(
        (i, j) =>
          ({
            boss: [i, 0.25, 0.125, 72, 48],
            ug: [i, 100 + j * 200, 100],
            tower: [i, 3, 1, 0.5],
            league: [i, 0, 0, 0, 0, 0, 0, [[30, 180 + 36 * b, 0]]],
          })[mode],
      ),
    }),
    [0, 1, 2],
    true,
  );
  const { boss, ug, tower, league } = result.matchups;
  assert.deepEqual(boss[0].g, [100, 100, 100]);
  assert.equal(boss[0].metrics[1].win, 0.75);
  assert.deepEqual(ug[0].medians, [2]);
  assert.equal(ug[0].g[0], 50);
  assert.equal(ug[0].g[1], 50);
  assert.equal(tower[0].metrics[0].win, 1);
  assert.equal(league[0].metrics[2].turns, 6);
  assert.equal(league[0].metrics[2].win, 30 / 36);
});
test('auxiliary team search excludes plates and maps guard and team references back to the full dex', () => {
  const { expand } = require('../lib/graduation/diagnostics.cjs');
  const grades = () => ({ o: [3, 4, 5] });
  const score = () => ({ grades: grades(), x: [[1], [2], [3]] });
  const biome = {
    ...score(),
    id: 'ice',
    guards: [2],
    best: [1, 0, 2],
    teams: [[1, 0, 2]],
    x: [0, 1, 2].map(() => [1, 2, [[2, 4, true]], [[1, 4, false]], 0]),
  };
  const scores = {
    bosses: { grades: grades(), bosses: [score()] },
    tower: { ...score(), costs: [1, 2, 3] },
    league: { grades: grades(), trainers: [score()] },
    underground: { grades: grades(), biomes: [biome], teams: { ice: {} } },
  };
  expand(scores, [0, 2, 3], [0, 1]);
  assert.deepEqual(scores.tower.costs, [1, 1, 2, 3]);
  assert.deepEqual(scores.bosses.bosses[0].grades.o, [3, 3, 4, 5]);
  assert.deepEqual(biome.guards, [3]);
  assert.deepEqual(biome.best, [2, 0, 3]);
  assert.deepEqual(biome.teams, [[2, 0, 3]]);
  assert.deepEqual(biome.x[1][2], [[3, 4, true]]);
  assert.deepEqual(biome.x[3][3], [[2, 4, false]]);
});

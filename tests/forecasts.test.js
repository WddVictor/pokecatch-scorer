const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runScenarios, presetBox, validateForecasts, expandScenarios } = require('../scripts/forecasts.cjs');
const { readScoreBundle } = require('../scripts/score-assets.cjs');

const bundle = path.resolve(__dirname, '../dev/local/bundle-app.js');
const scoresFile = path.resolve(__dirname, '../docs/scores.js');
const pool = [589, 72001, 442, 687, 72821, 103, 73021, 242, 437, 435, 55501, 124];

test('unreviewed game code is rejected before parsing or execution', () => {
  assert.throws(() => runScenarios('throw new Error("executed!")', []), /unreviewed.*client/i);
});

test('the two presets keep only ranked forms and use independent stat assumptions', () => {
  const roster = [
    { id: 3, ranked: true, taste: { up: 'spa', down: 'atk', deltas: {} } },
    { id: 4, ranked: false },
    { id: 70031, ranked: true, mega: true, taste: { up: 'atk', down: 'spa' } },
    { id: 150, ranked: true, rarity: 'legendary', taste: { up: 'spe', down: 'atk' } },
  ];
  assert.deepEqual(presetBox(roster, 'regular'), [3]);
  assert.deepEqual(presetBox(roster, 'full').map(m => m.id), [3, 70031, 150]);
  assert.deepEqual(presetBox(roster, 'full')[0].taste, { up: 'spa', down: 'atk' });
  assert.throws(() => presetBox(roster, 'other'), /preset/);
});

test('a batch can reuse one hypothetical roster, override defaults, or provide a separate team', () => {
  const batch = { box: pool, rank: 4, scenarios: [
    { mode: 'boss', zone: 150 },
    { mode: 'boss', zone: 150, rank: 3 },
    { mode: 'depth', theme: 'flooded', box: [589, 445, 373] },
  ] };
  const rows = expandScenarios(batch);
  assert.deepEqual(rows.map(s => s.box), [pool, pool, [589, 445, 373]]);
  assert.deepEqual(rows.map(s => s.rank), [4, 3, 4]);
  assert.deepEqual(expandScenarios(rows), rows);
  assert.throws(() => expandScenarios({ box: pool }), /scenarios/);
  assert.throws(() => expandScenarios([{ mode: 'boss', box: pool, zone: 150, ranks: 3 }]), /ranks/);
});

test('client search matches offline Chrome and fixed teams can be remeasured', {
  skip: !fs.existsSync(bundle),
}, () => {
  const source = fs.readFileSync(bundle, 'utf8');
  const boss = { mode: 'boss', zone: 150, box: pool };
  const [first, lower, again] = runScenarios(source, [boss, { ...boss, rank: 3 }, boss]);
  // The client consumes random draws in the speed-tie sort comparator.
  // V8 versions can make different comparator calls even with identical seeds.
  assert.deepEqual(first.team, [72001, 442, 589, 103, 73021, 437]);
  assert.ok(Math.abs(first.wins - 1998) <= 2);
  assert.equal(lower.wins, 90);
  assert.deepEqual(first, again);
  assert.equal(first.samples, 2000);
  assert.deepEqual(runScenarios(source, [{ ...boss, team: first.team }]), [first]);
  assert.throws(() => runScenarios(source, [{ ...boss, team: [3, ...pool.slice(1, 6)] }]), /team/i);
  assert.throws(() => runScenarios(source, [{ ...boss, rank: 6 }]), /rank/i);
});

test('published predictions cover every target and reject invalid results', () => {
  const { scores } = readScoreBundle(scoresFile);
  const { forecasts } = scores;
  assert.ok(forecasts);
  assert.equal(forecasts.clientSha, scores.meta.clientSha);
  validateForecasts(scores);
  for (const mutate of [
    f => { f.clientSha = 'stale'; },
    f => { f.regular.bosses.pop(); },
    f => { f.regular.bosses[0].team[0] = f.regular.bosses[0].team[1]; },
    f => { f.regular.bosses[0].team[0] = scores.pokemon.findIndex(m => m.mega); },
    f => { f.regular.bosses[0].wins = 2001; },
    f => { f.full.biomes[0].depth = 1001; },
    f => { f.full.biomes[0].team = [643, 64602, 3].map(id => scores.pokemon.findIndex(m => m.id === id)); },
    f => { f.full.biomes[0].team = [646, 64601, 3].map(id => scores.pokemon.findIndex(m => m.id === id)); },
    f => { f.full.league[0].rate = -1; },
    f => { f.full.league.reverse(); },
    f => { f.full.biomes[0].samples = 1; },
  ]) {
    const changed = structuredClone(forecasts);
    mutate(changed);
    assert.throws(() => validateForecasts({ ...scores, forecasts: changed }), /forecast/i);
  }
});

test('the native adapter distinguishes copies and enforces training and party rules', {
  skip: !fs.existsSync(bundle),
}, () => {
  const source = fs.readFileSync(bundle, 'utf8');
  const depth = {
    mode: 'depth', theme: 'flooded', fullDex: true,
    box: [589, { id: 589, shiny: true }, 445, 373],
    team: ['@1', '@2', 445],
  };
  const [fixed, searched] = runScenarios(source, [depth, { ...depth, team: undefined }]);
  assert.deepEqual(fixed.team, depth.team);
  assert.equal(fixed.samples, 200);
  assert.ok(fixed.depth > 100);
  assert.deepEqual(runScenarios(source, [{ ...depth, team: searched.team }]), [searched]);
  assert.throws(() => runScenarios(source, [{ ...depth, team: [589, 445, 373] }]), /ambiguous/i);
  assert.throws(() => runScenarios(source, [{ ...depth, box: [589, 589, 445] }]), /identity/i);
  assert.throws(() => runScenarios(source, [{ ...depth, box: [{ id: 3, level: 1, rank: 2 }, 6, 9] }]), /level/i);
  const plates = { mode: 'depth', theme: 'flooded', allPlates: true, team: [493, 3, 9], box: [493, 3, 9] };
  const [complete, partial] = runScenarios(source, [plates, {
    ...plates, box: [...plates.box, { id: 49301, rank: 0 }],
  }]);
  assert.deepEqual(complete, partial);
});

test('the example file covers all three client search paths and fixed League evaluation', {
  skip: !fs.existsSync(bundle),
}, () => {
  const source = fs.readFileSync(bundle, 'utf8');
  const cases = expandScenarios(require('../examples/scenarios.json'));
  const rows = runScenarios(source, cases);
  const index = cases.findIndex(c => c.mode === 'league');
  const league = rows[index];
  assert.equal(league.samples, 400);
  assert.equal(league.trainers, 5);
  assert.deepEqual(runScenarios(source, [{ ...cases[index], team: league.team }]), [league]);
});

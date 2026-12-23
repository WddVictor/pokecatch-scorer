const test = require('node:test');
const assert = require('node:assert/strict');
const { createRules } = require('../../lib/rules.cjs');
const { createTeamLegality } = require('../../lib/teams.cjs');
const { sampleGroup, grade, compare, evaluate } = require('./boss-study.cjs');

const mons = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, dex: i + 1, ranked: i !== 10,
  mega: i === 8, rarity: i === 9 ? 'legendary' : 'rare', types: [i < 7 ? 'fire' : 'water'] }));
const rules = createRules({ constants: { typeChart: { fire: { grass: 2 } } } });

test('matched teams keep the same five allies and correct a conflicting slot deterministically', () => {
  const legal = createTeamLegality({ pokemon: mons, constants: { teamApart: [[1, [2]]] } }, 6);
  const make = () => sampleGroup(mons, legal, rules, ['grass'], 'advantage', rules.rng(13));
  const group = make();
  for (const [i] of mons.entries()) {
    const { team, reference } = group(i, 2);
    assert.deepEqual(group(i, 2), make()(i, 2));
    assert.ok(legal.legalTeam(team) && legal.legalTeam(reference));
    assert.equal(team[2], i);
    assert.notEqual(reference[2], i);
    for (const [pos, j] of team.entries()) {
      if (pos === 2) continue;
      assert.equal(j, reference[pos]);
      assert.ok(j < 7);
    }
  }
});

test('grades pool exposure before dividing, normalize all forms, and retain zero or immune outcomes', () => {
  const result = grade([
    { rounds: 10, dealt: 100, taken: 200 }, { rounds: 5, dealt: 200, taken: 25 },
    { rounds: 5, dealt: 100, taken: 50 }, { rounds: 1, dealt: 0, taken: 0 },
  ], [100, 100, 100, 100], 1000);
  assert.deepEqual(result.o, [50, 150, 100, 0]);
  assert.deepEqual(result.d, [50, 150, 100, 200]);
});

test('comparison keeps the sign of simulation minus current and measures absolute errors over ranked rows', () => {
  const rows = [1, 2, 3].map((id, i) => ({ id, dex: id, current: 20 * id, simulated: [60, 40, 20][i] }));
  const summary = compare(rows);
  assert.equal(summary.rho, -1);
  assert.equal(summary.mae, 80 / 3);
  assert.equal(rows[0].delta, 40);
  assert.equal(rows[0].currentRank, 3);
  assert.equal(rows[0].simRank, 1);
});

test('report pairs wins with the matched substitute and excludes non-listed forms only after normalization', () => {
  const candidates = mons.slice(0, 3).map((mon, i) => ({ ...mon, ranked: i !== 1 }));
  const sums = [1, 2, 4].map((n, i) => ({ rounds: 1, dealt: n, taken: 4 / n, battles: 1,
    wins: Number(i === 2), refWins: 1, winRounds: i === 2 ? 3 : 0, ko: 0, share: 0.25 }));
  const { rows } = evaluate([{ bossHp: 100, sums }], candidates, [100, 100, 100], [{ o: [60, 80, 90], d: [70, 80, 90] }]);
  assert.deepEqual(rows.map(r => r.id), [1, 3]);
  assert.equal(rows[0].current, 65);
  assert.equal(rows[0].simulated, 50);
  assert.equal(rows[0].winDelta, -1);
  assert.equal(rows[0].winningRounds, null);
  assert.equal(rows[1].winningRounds, 3);
  assert.equal(rows[1].winDelta, 0);
});

test('sleep intervention removes only non-damaging sleep moves for the chosen member', () => {
  const { withoutSleep } = require('./boss-study.cjs');
  const moves = [
    { id: 'spore', status: 'sleep', power: 0 }, { id: 'hypnosis', status: 'sleep', power: 0 },
    { id: 'song', status: 'sleep', power: 75 }, { id: 'powder', status: 'poison', power: 0 },
  ];
  const candidate = { id: 3, moves: ['spore', 'powder', 'song', 'hypnosis'] };
  const original = structuredClone(candidate);
  assert.deepEqual(withoutSleep(candidate, moves), { id: 3, moves: ['powder', 'song'] });
  assert.deepEqual(candidate, original);
});

test('the sleep control keeps the same five allies, slot and initial RNG stream', () => {
  const { pairedBattles } = require('./boss-sleep.cjs');
  const team = [0, 1, 2, 3, 4, 5];
  const pair = pairedBattles(team, 2, 8, 7, rules, (ids, rng) => ({ ids, roll: rng() }));
  assert.deepEqual(pair.on.ids, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(pair.off.ids, [0, 1, 8, 3, 4, 5]);
  assert.equal(pair.on.roll, pair.off.roll);
  assert.equal(team[2], 2);
});

test('offline sleep probes isolate additional lock time, physical attacks and fallback opportunity', () => {
  const { probe } = require('./boss-sensitivity.cjs');
  const settings = { burst: 0.75, defenseFactor: 0.75, cooldownRatio: 3 };
  const current = { share: 0.09, offense: 0.08, defense: 2, lock: 0.25, burst: 100 };
  const alternate = { lock: 0.05, offense: 0.12 };
  const run = (stage, physical, other = alternate) => probe(stage, current, other, 200, physical, settings);
  assert.deepEqual(run(0, true), { offense: 0.08, defense: 2 });
  assert.deepEqual(run(1, true), { offense: 0.08, defense: 200 / 85 });
  assert.equal(run(2, false).offense, 0.08);
  assert.ok(Math.abs(run(2, true).offense - 0.086) < 1e-10);
  assert.ok(Math.abs(run(3, true).offense - 0.110) < 1e-10);
  assert.deepEqual(run(3, true, { ...alternate, lock: 0.3 }), run(0, true));
});

test('paired summary pools wins by battle and damage by exposure across seeds', () => {
  const { summarizePairs } = require('./boss-sleep.cjs');
  const on = { wins: 3, ko: 3, turns: 20, damage: 100, burstsTaken: 60 };
  const off = { wins: 2, ko: 4, turns: 12, damage: 120, burstsTaken: 60 };
  const sample = { on, off, pairs: 4, flippedToWin: 2, flippedToLoss: 1 };
  const results = summarizePairs([sample, { ...sample, on: off, off: on, flippedToWin: 1, flippedToLoss: 2 }]);
  assert.equal(results.pairs, 8);
  assert.equal(results.on.win, 5 / 8);
  assert.equal(results.off.damage, 220 / 32);
  assert.equal(results.winDelta, 0);
  assert.equal(results.on.burst, 120 / 32);
  assert.equal(summarizePairs([sample]).winDelta, 0.25);
});

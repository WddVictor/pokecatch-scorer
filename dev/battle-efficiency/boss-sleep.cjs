// Follow-up with fresh seeds. Counterfactual profiles are never used as teammates.
const assert = require('node:assert/strict');
const { battleInputs, sampleGroup, withoutSleep } = require('./boss-study.cjs');
const { prepareBattle } = require('./boss-battle.cjs');
const { createTeamLegality } = require('../../lib/teams.cjs');
const { createRules } = require('../../lib/rules.cjs');

function pairedBattles(team, slot, alternative, seed, rules, fight) {
  const control = team.slice();
  control[slot] = alternative;
  return { on: fight(team, rules.rng(seed)), off: fight(control, rules.rng(seed)) };
}

function counts() {
  return { wins: 0, ko: 0, turns: 0, damage: 0, dot: 0, taken: 0, teamRounds: 0, burstsTaken: 0 };
}

function record(total, battle, slot) {
  const row = battle.rows[slot];
  total.wins += Number(battle.outcome === 'win');
  total.ko += Number(row.ko);
  total.turns += row.rounds;
  total.damage += row.dealt;
  total.dot += row.dot;
  total.taken += row.taken;
  total.burstsTaken += row.burst;
  total.teamRounds += battle.rounds;
}

function summarizePairs(rows) {
  const pairs = rows.reduce((n, r) => n + r.pairs, 0);
  function summarize(side) {
    const sum = key => rows.reduce((n, row) => n + row[side][key], 0);
    return { win: sum('wins') / pairs, ko: sum('ko') / pairs, damage: sum('damage') / sum('turns'),
      burst: sum('burstsTaken') / sum('turns'), dot: sum('dot') / sum('turns') };
  }
  const on = summarize('on'), off = summarize('off');
  const flips = rows.reduce((n, r) => n + r.flippedToWin - r.flippedToLoss, 0);
  assert.equal(Math.round((on.win - off.win) * pairs), flips);
  return { pairs, on, off, winDelta: flips / pairs, koDelta: on.ko - off.ko,
    burstChange: off.burst ? on.burst / off.burst - 1 : null };
}

function sleepStudy() {
  const { data, mons, names, scores } = battleInputs();
  const rules = createRules(data);
  const legal = createTeamLegality(data, 6, mons);
  const variants = mons.map(mon => withoutSleep(mon, data.moves));
  const indices = mons.flatMap((m, i) => m.ranked && variants[i].moves.length < m.moves.length ? [i] : []);
  const profiles = mons.concat(indices.map(i => variants[i]));
  const seeds = [10627, 13313, 15731];
  const runs = 24;
  const cases = ['mixed', 'advantage'].flatMap(scenario => seeds.map(seed => ({
    scenario, seed, rows: indices.map(i => ({ id: mons[i].id, name: names[mons[i].id],
      on: counts(), off: counts(), pairs: 0, flippedToWin: 0, flippedToLoss: 0 })),
  })));
  for (const entry of data.bosses) {
    const types = data.pokemon.find(p => p.id === entry.pokemonId).types;
    const fight = prepareBattle(data, rules, profiles, entry);
    for (const { scenario, seed, rows } of cases) {
      const random = rules.rng((Math.imul(entry.id, 73856093) ^ Math.imul(seed, 19349663)) >>> 0);
      for (let run = 0; run < runs; run++) {
        const group = sampleGroup(mons, legal, rules, types, scenario, random);
        const slot = run % 6;
        const roll = 1 + Math.floor(random() * 2147483645);
        indices.forEach((index, j) => {
          const { team } = group(index, slot);
          const { on, off } = pairedBattles(team, slot, mons.length + j, roll, rules, fight);
          const row = rows[j];
          row.pairs++;
          record(row.on, on, slot);
          record(row.off, off, slot);
          if (on.outcome === 'win' && off.outcome !== 'win') row.flippedToWin++;
          if (on.outcome !== 'win' && off.outcome === 'win') row.flippedToLoss++;
        });
      }
    }
  }
  const report = { meta: scores.meta, bosses: data.bosses.length, runs, cases };
  for (const scenario of ['mixed', 'advantage']) {
    const batches = cases.filter(batch => batch.scenario === scenario);
    const rows = batches.flatMap(batch => batch.rows);
    report[scenario] = {
      summary: summarizePairs(rows),
      bySeed: batches.map(batch => ({ seed: batch.seed, ...summarizePairs(batch.rows) })),
      rows: indices.map(i => ({ id: mons[i].id, name: names[mons[i].id],
        ...summarizePairs(rows.filter(row => row.id === mons[i].id)) })),
    };
  }
  return report;
}

if (require.main === module) process.stdout.write(JSON.stringify(sleepStudy(), null, 2) + '\n');
module.exports = { pairedBattles, sleepStudy, summarizePairs };

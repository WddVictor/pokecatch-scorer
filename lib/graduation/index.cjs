'use strict';
const { prepare } = require('./samples.cjs');
const { roster, configure } = require('./roster.cjs');
const { run } = require('./runner.cjs');
const { evaluate, seed } = require('./scores.cjs');
const { shortlist, confirm } = require('./tastes.cjs');
const { meanGrades } = require('../normalize.cjs');

function calculate(gameData, history) {
  const all = roster(prepare(gameData));
  const search = configure(all);
  const training = evaluate(search, run(search, undefined, [0]), [0]);
  const short = shortlist(all, training.totals, history);

  const choices = short.map((row) => row.validation);
  const verify = configure(all, choices);
  const read = run(verify, choices, [1, 2]);
  const comparisons = [[1], [2], [1, 2]].map((batches) => evaluate(verify, read, batches).totals);
  const chosen = confirm(all, short, comparisons);

  // Now that tastes are locked, use the actual recommended builds for teammates,
  // position selection and the reference median of every matchup.
  const final = configure(all, chosen.choices, true);
  const batches = [0, 1, 2];
  const readFinal = run(final, chosen.choices, batches);
  const { matchups } = evaluate(final, readFinal, batches, true);
  const undergroundReferences = gameData.biomes.map((_, index) => (
    batches.flatMap(batch => readFinal('ug', index, batch).sample)
  ));
  const samples = {};
  for (const mode of Object.keys(matchups)) {
    const { num, tune, n, normal, bossCount, repeat } = readFinal(mode, 0, 0);
    const seeds = batches.map((batch) => seed(mode, 0, batch));
    if (mode === 'tower') samples[mode] = { seeds, normal, boss: bossCount };
    else if (mode === 'league') samples[mode] = { seeds, repeat };
    else
      samples[mode] = {
        seeds,
        stride: seed(mode, 1, 0) - seeds[0],
        teams: num,
        selection: tune,
        evaluation: n,
      };
  }
  return {
    graduation: { model: 'graduation-v1', candidates: all.base.length, batches: batches.length, samples },
    forms: all.forms,
    base: all.base,
    tastes: chosen.tastes,
    changes: chosen.changes,
    undergroundReferences,
    matchups,
  };
}

function attach(scores, { graduation, forms, changes, tastes, matchups }) {
  function combine(entry, model, field) {
    entry.grades[field] = model.g;
    entry.x = entry.x.map((row, i) => [...row, model.metrics[i]]);
    entry.graduationMedians = model.medians;
  }
  const { bosses, underground, league } = scores;
  bosses.bosses.forEach((entry, i) => combine(entry, matchups.boss[i], 'g'));
  underground.biomes.forEach((entry, i) => combine(entry, matchups.ug[i], 'g'));
  combine(scores.tower, matchups.tower[0], 'efficiency');
  league.trainers.forEach((entry, i) => combine(entry, matchups.league[i], 'o'));
  bosses.grades.g = meanGrades(matchups.boss.map((m) => m.g));
  underground.grades.g = meanGrades(matchups.ug.map((m) => m.g));
  league.grades.o = meanGrades(matchups.league.map((m) => m.g));
  return Object.assign(scores, { graduation, forms, tastes, tasteChanges: changes });
}

module.exports = { calculate, attach };

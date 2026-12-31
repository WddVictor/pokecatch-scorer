'use strict';

function seed(mode, index, batch) {
  return (
    1131843 +
    (batch + 1) * 15188077 +
    (index + 1) * 80317 +
    { boss: 0, ug: 1897, tower: 911, league: 911 + 80317 }[mode]
  );
}

function ratio(a, b) {
  if (!(b > 0)) throw new Error('Invalid matchup denominator');
  return a / b;
}

function input(mode, row, j) {
  if (mode === 'boss') return [1 + row[1], 1 + row[2]];
  if (mode === 'ug') return [ratio(row[1], row[2])];
  if (mode === 'tower') return [1 + (row[1] + row[3]) / 4];
  const [wins, turns] = row[7][j];
  return [ratio(wins, turns)];
}

const { normalize, rosterMedian } = require('../normalize.cjs');
function component(inputs, controls) {
  if (inputs.some((x) => !Number.isFinite(x) || x < 0)) throw Error('Invalid matchup value');
  const median = rosterMedian(controls.map((i) => inputs[i]));
  return { median, values: normalize(inputs, median) };
}
function pooled(mode, group) {
  if (group.length === 1) return group[0];
  const row = group[0].slice();
  if (mode === 'league') {
    row[7] = row[7].map((_, j) => [0, 1, 2].map((k) => group.reduce((s, r) => s + r[7][j][k], 0)));
  } else {
    for (let j = 1; j <= (mode === 'tower' ? 3 : mode === 'boss' ? 4 : 2); j++)
      row[j] = group.reduce((s, r) => s + r[j], 0) / group.length;
  }
  return row;
}

function summarize(mode, stats, grades, index, repeat) {
  switch (mode) {
    case 'boss':
      return {
        win: stats[3] / repeat,
        reference: stats[4] / repeat,
        efficiency: stats[2],
        winGrade: grades[0],
        efficiencyGrade: grades[1],
      };
    case 'ug':
      return { depth: stats[1], reference: stats[2] };
    case 'tower':
      return { ko: stats[1], hp: stats[3], win: stats[2] };
    case 'league':
      return { win: stats[7][index][0] / repeat, turns: stats[7][index][1] / repeat };
  }
}

function evaluate(e, read, batches, details = false) {
  const { active, base, data, selected } = e;
  const positions = new Map(active.map((id, j) => [id, j]));
  const controls = base.map((i) => positions.get(selected[i]));
  if (controls.some((k) => k === undefined) || new Set(controls).size !== base.length)
    throw Error('Incomplete calibration roster');
  const totals = [],
    matchups = { boss: [], ug: [], tower: [], league: [] };
  for (const i of active) totals[i] = [0, 0, 0, 0];

  function score(mode, k, count) {
    for (let j = 0; j < (mode === 'league' ? 1 : count); j++) {
      const sets = batches.map((batch) => read(mode, j, batch));
      const records = sets.map((s) => {
        const byId = new Map(s.rows.map((row) => [row[0], row]));
        if (
          byId.size !== active.length ||
          s.rows.length !== active.length ||
          active.some((id) => !byId.has(id))
        )
          throw Error('Unexpected ' + mode + ' sample size');
        return byId;
      });
      const rows = active.map((i) =>
        pooled(
          mode,
          records.map((t) => t.get(i)),
        ),
      );
      for (let h = 0; h < (mode === 'league' ? count : 1); h++) {
        const index = mode === 'league' ? h : j;
        let components;
        try {
          const values = rows.map((row) => input(mode, row, h));
          components = values[0].map((_, s) =>
            component(
              values.map((v) => v[s]),
              controls,
            ),
          );
        } catch (error) {
          throw Error(mode + ' matchup ' + index + ': ' + error.message, { cause: error });
        }
        const out = details ? { g: [], metrics: [], medians: components.map((c) => c.median) } : null;
        for (let z = 0; z < active.length; z++) {
          const i = active[z],
            grades = components.map((c) => c.values[z]);
          const grade = mode === 'boss' ? 0.7 * grades[0] + 0.3 * grades[1] : grades[0];
          totals[i][k] += grade / count;
          if (details) {
            const mon = i % e.width;
            const repeat =
              mode === 'boss'
                ? sets[0].num * sets[0].n
                : mode === 'league'
                  ? sets[0].repeat * batches.length
                  : 1;
            out.g[mon] = grade;
            out.metrics[mon] = summarize(mode, rows[z], grades, h, repeat);
          }
        }
        if (details) {
          for (const i of e.forms) {
            out.g[i] = out.g[e.arc];
            out.metrics[i] = out.metrics[e.arc];
          }
          matchups[mode].push(out);
        }
      }
    }
  }
  score('boss', 0, data.bosses.length);
  score('ug', 1, data.biomes.length);
  score('tower', 2, 1);
  score('league', 3, data.league.length);
  return { totals, matchups };
}
module.exports = { input, seed, component, pooled, evaluate };

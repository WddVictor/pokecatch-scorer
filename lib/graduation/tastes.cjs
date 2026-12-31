'use strict';
const { pairs } = require('./roster.cjs');
const fields = ['bosses', 'biomes', 'tower', 'league'];
const main = ([boss, underground, tower]) => (2 * boss + 2 * underground + tower) / 5;

function select(rows, previous) {
  let best = 0,
    worst = -Infinity,
    total = -Infinity;
  for (let j = 1; j < rows.length; j++) {
    const d = rows[j].slice(0, 3).map((value, k) => value - rows[0][k]);
    const floor = Math.min(0, ...d),
      gain = main(d);
    if (floor > worst || (floor === worst && (gain > total || (gain === total && j === previous)))) {
      best = j;
      worst = floor;
      total = gain;
    }
  }
  return best;
}
function keep(winner, previous, [first, second, combined]) {
  if (previous < 1 || previous === winner) return winner;
  return first > 0 && second > 0 && combined >= 0.25 ? winner : previous;
}

// Single-mode comparisons use the complete search batch. Validation samples
// are never used to pick a new competitor after seeing the result.
function describe(rows, chosen) {
  const deltas = {},
    gaps = {},
    bestByMode = {};
  for (const [j, field] of fields.entries()) {
    let best = chosen;
    for (let k = 1; k < rows.length; k++) if (rows[k][j] > rows[best][j]) best = k;
    const gain = rows[chosen][j] - rows[0][j],
      delta = rows[best][j] - rows[0][j];
    deltas[field] = gain;
    gaps[field] = gain - delta;
    bestByMode[field] = { ...pairs[best], delta };
  }
  return { ...pairs[chosen], deltas, gaps, bestByMode, overall: main(Object.values(deltas)) };
}
function shortlist(e, training, history) {
  return e.base.map((i, j) => {
    const old = history[e.roster[i].id];
    const previous = pairs.findIndex((t) => t && t.up === old?.up && t.down === old?.down);
    const ids = e.all[j],
      rows = ids.map((v) => training[v]);
    const winner = select(rows, previous);
    // Neutral controls are always present, including unchanged and unranked members.
    const validation = previous > 0 && winner !== previous ? [i, ids[winner], ids[previous]] : [i];
    return { previous, winner, rows, ids, validation };
  });
}
function confirm(e, short, validation) {
  const tastes = [],
    changes = [],
    choices = [];
  short.forEach(({ previous, winner, rows, ids }, j) => {
    const diffs = validation.map((v) => validationGain(v, ids, winner, previous));
    const chosen = keep(winner, previous, diffs);
    const i = e.base[j];
    tastes[i] = describe(rows, chosen);
    changes[i] = previous > 0 && chosen !== previous ? { ...pairs[previous], gain: diffs[2] } : null;
    choices.push([ids[chosen]]);
  });
  for (const i of e.forms) {
    tastes[i] = tastes[e.arc];
    changes[i] = changes[e.arc];
  }
  return { tastes, choices, changes };
}
function validationGain(v, ids, winner, previous) {
  if (previous < 1 || winner === previous) return 0;
  return main(v[ids[winner]]) - main(v[ids[previous]]);
}
module.exports = { main, select, keep, describe, shortlist, confirm };

// Offline audit. Keep all variants on the same neutral R5 reference scale.
const assert = require('node:assert/strict');
const { availableParallelism } = require('node:os');
const { createRules, TASTE_STATS } = require('../../lib/rules.cjs');
const { createTasteContext, pickTaste } = require('../../lib/score-tastes.cjs');
const { evaluateInWorkers } = require('../../lib/taste-workers.cjs');
const publishedTastes = require('../../lib/published-tastes.json');
const { readInputs } = require('./replay.cjs');
const { MODES, DEFAULT_FIELDS, MODE_WEIGHTS } = require('../../docs/state.js');

function gain(choice, fields = DEFAULT_FIELDS) {
  let total = 0, shares = 0;
  for (const mode of fields) {
    if (!Number.isFinite(choice.deltas[mode])) continue;
    total += MODE_WEIGHTS[mode] * choice.deltas[mode];
    shares += MODE_WEIGHTS[mode];
  }
  assert.ok(shares > 0);
  return total / shares;
}

function best(options, modes) {
  return options.reduce((a, b) => gain(b, modes) > gain(a, modes) ? b : a);
}

// Feeding can raise any other flavor. A reroll must change the disliked one.
function byDislike(choices, fields = DEFAULT_FIELDS) {
  const picks = TASTE_STATS.map(down => {
    const available = choices.filter(c => c.down === down);
    assert.ok(available.length, 'Missing dislike ' + down);
    return best(available, fields);
  });
  const highest = gain(best(picks, fields), fields);
  return Object.fromEntries(picks.map(choice => {
    const score = gain(choice, fields);
    const other = picks.filter(c => c.down !== choice.down).map(c => gain(c, fields));
    return [choice.down, {
      choice, gap: highest - score,
      betterChance: other.filter(value => value > score).length / other.length,
      expectedChange: other.reduce((sum, value) => sum + value, 0) / other.length - score,
    }];
  }));
}

function decide(choices, current) {
  const fields = MODES.filter(mode => Number.isFinite(current.deltas[mode]));
  const ordered = [current, ...choices.filter(c => c !== current)];
  const safe = ordered.filter(c => fields.every(m => c.deltas[m] >= 0));
  const dominant = safe.filter(c => fields.every(m => c.deltas[m] >= current.deltas[m]));
  return {
    current,
    unrestricted: best(ordered, DEFAULT_FIELDS),
    default: safe.length ? best(safe, DEFAULT_FIELDS) : current,
    all: safe.length ? best(safe, fields) : current,
    dominant: dominant.length ? best(dominant, DEFAULT_FIELDS) : current,
    legacy: pickTaste(ordered),
    modes: Object.fromEntries(fields.map(m => [m, best(ordered, [m])])),
  };
}

function scan() {
  const { data, scores, names } = readInputs();
  const context = createTasteContext(data, createRules(data), null, {});
  const pairs = TASTE_STATS.flatMap(up => TASTE_STATS.filter(down => up !== down).map(down => ({ up, down })));
  const values = evaluateInWorkers(data, context, pairs, Math.min(8, availableParallelism()));
  const rows = scores.pokemon.map(({ id, ranked }, index) => {
    const choices = pairs.map(({ up, down }, i) => {
      const deltas = {};
      for (const [mode, neutral] of Object.entries(context.neutral)) {
        const delta = values[i][mode][index] - neutral[index];
        assert.ok(Number.isFinite(delta));
        deltas[mode] = delta;
      }
      return { up, down, deltas };
    });
    const published = publishedTastes[id];
    const current = published
      ? choices.find(c => c.up === published.up && c.down === published.down)
      : pickTaste(choices);
    assert.ok(current, 'Invalid published taste for ' + id);
    const locked = byDislike([current, ...choices.filter(c => c !== current)]);
    return { id, name: names[id], visible: ranked !== false, choices, picks: decide(choices, current), locked };
  });
  return { meta: scores.meta, weights: MODE_WEIGHTS, fields: DEFAULT_FIELDS, neutral: context.neutral, rows };
}

if (require.main === module) process.stdout.write(JSON.stringify(scan()) + '\n');
module.exports = { gain, decide, byDislike };

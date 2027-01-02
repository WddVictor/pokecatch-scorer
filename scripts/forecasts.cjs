'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { runScenarios } = require('./client-forecast.cjs');
const { forecastTargets, validForecasts } = require('../docs/state.js');

// Keep roster definitions outside the scenario list for repeated experiments.
// Reject misspelled fields instead of silently evaluating the default build.
function expandScenarios(input) {
  const { scenarios, ...defaults } = Array.isArray(input) ? { scenarios: input } : input ?? {};
  if (!Array.isArray(scenarios) || !scenarios.length) throw Error('Expected a non-empty scenarios array');
  const common = ['case', 'mode', 'box', 'team', 'rank', 'shiny', 'fullDex', 'allPlates'];
  const fields = { boss: ['zone'], depth: ['theme', 'from'], league: ['region'] };
  return scenarios.map((entry, i) => {
    const row = { ...defaults, ...entry };
    if (!Object.hasOwn(fields, row.mode)) throw Error('Invalid mode for scenario ' + (i + 1));
    for (const key of Object.keys(row)) {
      if (!common.includes(key) && !fields[row.mode].includes(key)) {
        throw Error('Unknown field ' + key + ' for scenario ' + (i + 1));
      }
    }
    return row;
  });
}

function presetBox(roster, preset) {
  const ranked = roster.filter(m => m.ranked);
  if (preset === 'regular') return ranked.filter(m => !m.mega && m.rarity !== 'legendary').map(m => m.id);
  if (preset !== 'full') throw Error('Unknown preset ' + preset);
  return ranked.map(({ id, shiny, taste }) => ({ id, shiny, taste: { up: taste.up, down: taste.down } }));
}

function buildForecasts(source, scores, { bosses, constants }) {
  const ids = new Map(scores.pokemon.map((m, i) => [m.id, i]));
  const zones = new Map(bosses.map(b => [b.pokemonId, b.id]));
  const targets = forecastTargets(scores);
  const forecasts = {
    clientSha: scores.meta.clientSha,
    singleForms: constants.singleForms,
    apart: constants.teamApart.flatMap(([id, others]) => others.map(other => [id, other])),
  };
  const scenarios = [];
  const rows = [];
  for (const preset of ['regular', 'full']) {
    const box = presetBox(scores.pokemon, preset);
    const options = preset === 'full' ? { fullDex: true, allPlates: true } : {};
    const group = forecasts[preset] = {};
    for (const [mode, list] of Object.entries(targets)) {
      group[mode] = list.map(target => {
        const scenario = mode === 'bosses' ? { mode: 'boss', zone: zones.get(target) }
          : mode === 'biomes' ? { mode: 'depth', theme: target } : { mode: 'league', region: target };
        scenarios.push({ ...scenario, ...options, box });
        const row = { target };
        rows.push(row);
        return row;
      });
    }
  }
  runScenarios(source, scenarios).forEach(({ team, ...metrics }, i) => {
    Object.assign(rows[i], { team: team.map(id => ids.get(id)), ...metrics });
  });
  return forecasts;
}

function validateForecasts(scores) {
  if (!validForecasts(scores, scores.forecasts)) throw Error('Invalid or missing team forecasts');
}

if (require.main === module) {
  try {
    const file = process.argv[2];
    if (!file) throw Error('Usage: npm run --silent forecast -- scenarios.json');
    const scenarios = expandScenarios(JSON.parse(fs.readFileSync(file, 'utf8')));
    const source = fs.readFileSync(path.resolve(__dirname, '../dev/local/bundle-app.js'), 'utf8');
    const results = runScenarios(source, scenarios);
    console.log(JSON.stringify(results.map((result, i) => {
      const { mode, zone, region, theme } = scenarios[i];
      return { case: scenarios[i].case ?? i + 1, mode, zone, region, theme, ...result };
    }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { runScenarios, expandScenarios, presetBox, buildForecasts, validateForecasts };

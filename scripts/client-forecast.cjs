'use strict';
const { createHash } = require('node:crypto');
const vm = require('node:vm');

// These statement positions and the closure's export name are specific to this
// reviewed bundle. vm is for state isolation, not a way to trust unknown JS.
const CLIENT_SHA = 'f69a4c4cb9f1f9c219c236d05f53e88977d3eb1d6f316399520e4f836f592e47';
const { FORECAST_SAMPLES: SAMPLES } = require('../docs/state.js');

function verifyClient(source) {
  const sha = createHash('sha256').update(source).digest('hex');
  if (sha !== CLIENT_SHA) {
    throw Error('Unreviewed forecast client ' + sha + '. Audit the selected modules and rerun the forecast fixtures before updating scripts/client-forecast.cjs.');
  }
}

function clientModules(source) {
  verifyClient(source);
  const { parse } = require('internal/deps/acorn/acorn/dist/acorn');
  const body = parse(source, { ecmaVersion: 'latest' }).body[0].expression.callee.body.body;
  const parts = body.flatMap(node => node.expression?.type === 'SequenceExpression'
    ? node.expression.expressions : node.expression || node);
  // Only the data, game rules, scenario setup and prediction dependencies.
  // Do not invoke the enclosing app, persistence, UI or online initialization.
  const ranges = [[0, 5], [9, 51], [54, 58], [62, 65], [71, 73], [104, 107]];
  return ranges.flatMap(([from, to]) => parts.slice(from, to + 1)).map(node => {
    const text = source.slice(node.start, node.end);
    return /(?:Statement|Declaration)$/.test(node.type) ? text : '(' + text + ');';
  }).join('\n');
}

// Self-contained adapter evaluated in the client's realm. No host functions,
// timers, storage, network or Node APIs are passed into that realm.
function predict(client, input, samples) {
  const { Game: game, Adventure, STORY, CONFIG, FightSim, FightSearch, DepthSearch, RoadSearch } = client;
  function check(valid, message) {
    if (!valid) throw Error(message);
  }
  const { mode, box, zone, theme, region, from = 100 } = input;
  for (const flag of ['fullDex', 'allPlates']) {
    check(input[flag] == null || typeof input[flag] === 'boolean', 'Invalid ' + flag);
  }
  const size = mode === 'depth' ? 3 : 6;
  check(Object.hasOwn(samples, mode), 'Unknown forecast mode');
  check(Array.isArray(box) && box.length >= size, 'Insufficient Box size');
  const counts = new Map();
  const state = game.freshState();
  state.mons = box.map((item, i) => {
    const m = typeof item === 'number' ? { id: item } : item;
    const { id, level = 100, rank = input.rank ?? 5, shiny = input.shiny ?? false, taste } = m;
    check(Number.isInteger(id) && game.DEX[id] && !game.DEX[id].unique, 'Invalid Pokémon id ' + id);
    counts.set(id, (counts.get(id) || 0) + 1);
    check(Number.isInteger(level) && level >= (rank > 0 ? 5 : 1) && level <= CONFIG.MAX_LEVEL, 'Invalid level for rank');
    check(Number.isInteger(rank) && rank >= 0 && rank <= CONFIG.UNDERGROUND.RANK_MAX, 'Invalid rank');
    check(typeof shiny === 'boolean', 'Invalid shiny flag');
    const mon = { uid: 'virtual-' + i + '-' + id, id, level, xp: 0, rank, shiny };
    if (taste) {
      const stats = ['atk', 'def', 'spa', 'spd', 'spe'];
      check(stats.includes(taste.up) && stats.includes(taste.down), 'Invalid taste');
      mon.taste = { h: taste.down, up: { [taste.up]: CONFIG.TASTES.MAX }, sw: {}, n: 0 };
      check(client.TASTES.valid(mon.taste), 'Invalid taste for ' + id);
    }
    return mon;
  });
  const candidates = state.mons.slice();
  // The other R5 plates confer the collection bonus but are not extra slots.
  if (input.allPlates) {
    const base = candidates.find(m => m.id === 493 && m.rank === 5);
    check(base, 'All plates requires R5 Arceus');
    for (const id of client.FORMS.formsOf(493)) {
      if (!candidates.some(m => m.id === id && m.rank === 5 && m.shiny === base.shiny)) {
        state.mons.push({ ...base, id, uid: 'plate-' + id });
      }
    }
  }
  state.team = candidates.slice(0, 6).map(m => m.uid);
  state.autoSwitch = true;
  state.lastTick = Date.now();
  const collection = input.fullDex ? client.POKEDEX : state.mons.filter(m => m.shiny);
  state.dex = Object.fromEntries(collection.map(m => [m.id, { shiny: true }]));

  return game.sandbox(state, () => {
    game.setClock(state.lastTick);
    game.setDice(game.awayDice('virtual-box-001'));
    try {
      Adventure.ensure();
      state.adv.unlocked = STORY.CHAPTERS.length;
      const mons = candidates.filter(m => !game.godOut(m) && !(mode === 'boss' && game.can(m, 'zone', zone)));
      const elite = { tier: 5, cap: CONFIG.ELITE.LEGENDS, free: false };
      const count = samples[mode];
      // Numeric IDs stay convenient for unique members. A one-based @slot
      // resolves a particular copy without putting any real save UID in JSON.
      function resolveMember(ref) {
        if (typeof ref === 'string' && /^@[1-9][0-9]*$/.test(ref)) return candidates[Number(ref.slice(1)) - 1];
        check(!(counts.get(ref) > 1), 'Ambiguous team id ' + ref + ', use @slot');
        return mons.find(m => m.id === ref);
      }
      function select(search) {
        check(input.team === undefined || Array.isArray(input.team), 'Invalid team');
        const team = input.team === undefined ? FightSearch.run(search()).team
          : input.team.map(resolveMember);
        check(team?.length === size && team.every(m => m && mons.includes(m)), 'Invalid or ineligible team');
        const identity = mode === 'depth' ? game.beingOf : game.speciesOf;
        check(new Set(team.map(m => identity(m))).size === size, 'Duplicate team identity');
        check(!team.some((m, i) => team.slice(i + 1).some(p => game.teamApart(m, p))), 'Conflicting team members');
        check(mode === 'depth' || team.filter(m => game.isLegend(m.id)).length <= elite.cap, 'Too many team legends');
        return team;
      }
      const result = team => ({
        team: team.map(m => counts.get(m.id) > 1 ? '@' + (candidates.indexOf(m) + 1) : m.id),
        samples: count,
      });
      if (mode === 'boss') {
        const target = client.LegendZones.get(zone);
        check(Number.isInteger(zone) && target && !target.noElite && !target.drive && !target.wb, 'Invalid Elite V boss');
        const foe = target.boss ?? zone;
        const arena = () => FightSim.arena({ zone, foe, elite: elite.tier });
        const team = select(() => FightSearch.search({ arena: arena(), mons, size, ...elite, effort: 0.7 }));
        const rate = FightSearch.odds(arena(), team, count, 2000000);
        return { ...result(team), wins: Math.round(rate * count), rate };
      }
      if (mode === 'depth') {
        const biome = CONFIG.UNDERGROUND.THEMES.find(t => t.key === theme);
        check(biome && Number.isInteger(from) && from >= 1 && from <= CONFIG.UNDERGROUND.FLOORS, 'Invalid biome or floor');
        const ground = () => DepthSearch.ground(biome);
        const team = select(() => DepthSearch.search({ ground: ground(), mons, from, guests: [] }));
        return { ...result(team), from, depth: DepthSearch.depth(ground(), team, from, count, 9000) };
      }
      check(STORY.REGIONS.some(r => r.dex && r.key === region), 'Invalid league region');
      const league = () => RoadSearch.league(region, elite.tier);
      const team = select(() => RoadSearch.search({ ground: league(), mons, ...elite, guests: [] }));
      const ground = league();
      return { ...result(team), trainers: ground.K, rate: RoadSearch.tell(ground, team, count) };
    } finally {
      game.setDice(null);
      game.setClock(null);
    }
  });
}

function runScenarios(source, scenarios) {
  const modules = clientModules(source);
  if (!Array.isArray(scenarios) || !scenarios.length) throw Error('Expected an array of scenarios');
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, {
    codeGeneration: { strings: false, wasm: false },
  });
  // A fixed performance clock lets the synchronous generators finish the same
  // search on slow and fast machines. The outer timeout still uses wall time.
  const program = `
    Date.now = () => Date.UTC(2027, 0, 2, 12);
    globalThis.performance = { now: () => 0 };
    globalThis.setTimeout = globalThis.setInterval = globalThis.requestAnimationFrame = () => 0;
    globalThis.document = { documentElement: {}, addEventListener() {} };
    globalThis.addEventListener = () => {};
    globalThis.LANG_PICK = { pref: 'fr', lang: 'fr', LANGS: ['fr'] };
    const client = (() => { ${modules}\nreturn a; })();
    const predict = ${predict};
    const scenarios = JSON.parse(${JSON.stringify(JSON.stringify(scenarios))});
    JSON.stringify(scenarios.map((input, i) => {
      try { return predict(client, input, ${JSON.stringify(SAMPLES)}); }
      catch (error) { throw Error('Forecast #' + (i + 1) + ' ' + input?.mode + ': ' + error.message); }
    }));
  `;
  return JSON.parse(vm.runInContext(program, context, { timeout: 300000, displayErrors: false }));
}

module.exports = { verifyClient, runScenarios };

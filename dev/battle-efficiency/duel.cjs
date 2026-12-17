// Independent round-by-round Tower check. No grades or HP-cost estimates enter a duel.
const { extractLiteral } = require('../../lib/client-ast.cjs');
const { createRules } = require('../../lib/rules.cjs');
const { prepareTowerOpponents } = require('../../lib/score-tower.cjs');
const { readStudy, roster } = require('./replay.cjs');

function side(mon, target, candidate, scale, rules, catalog, config) {
  const stats = rules.statsOf(mon, { candidate });
  const defense = rules.statsOf(target, { candidate: !candidate });
  const hp = rules.battleHp(mon, { candidate });
  const moves = mon.moves.map(id => catalog.get(id));
  const statuses = rules.statusRates(mon, target, null).moves.reverse();
  const attacks = moves.filter(m => m.power > 0 && rules.typeMultiplier(m.type, target.types) > 0);
  const fallback = !attacks.length && catalog.get('struggle');
  if (fallback) attacks.push(fallback);
  const modifiers = config.statusFx.STAT;
  const cache = new Map();

  // A status can change which attack is strongest. Cache only the static damage
  // calculations, then check for a reliable finishing move against the remaining HP.
  function options(own, other) {
    const key = own + '/' + other;
    if (cache.has(key)) return cache.get(key);
    const stat = (values, name, state) => values[name] *
      (modifiers[state]?.[0] === name ? modifiers[state][1] : 1);
    const choices = attacks.map(move => {
      const physical = move.category === 'physical';
      const attack = stat(stats, physical ? 'atk' : 'spa', own);
      const defend = stat(defense, physical ? 'def' : 'spd', other);
      const ratio = 42 * attack / defend / 50;
      const type = fallback ? 1 : rules.typeMultiplier(move.type, target.types)
        * (mon.types.includes(move.type) ? 1.5 : 1);
      const damage = power => (ratio * power + 2) * type;
      const multi = config.multiHit?.[move.id];
      const variable = multi === '2-5';
      const count = variable ? config.multiHitOdds.reduce((n, p, i) => n + (i + 2) * p, 0) : multi || 1;
      const powers = Array.isArray(multi) ? multi : Array(variable ? 5 : count).fill(move.power / count);
      const hits = powers.map(damage);
      const minimum = hits.slice(0, variable ? 2 : hits.length)
        .reduce((sum, d) => sum + scaled(d * 0.85, scale), 0);
      return { move, hits, minimum, variable, expected: damage(move.power) * move.accuracy };
    });
    choices.sort((a, b) => b.expected - a.expected);
    cache.set(key, choices);
    return choices;
  }

  function choose(self, foe, rng) {
    const choices = options(self.major, foe.major);
    let finish;
    for (const choice of choices) {
      if (choice.minimum < foe.hp) continue;
      const m = choice.move;
      if (!finish || m.accuracy > finish.move.accuracy ||
        (m.accuracy === finish.move.accuracy && m.power > finish.move.power)) finish = choice;
    }
    if (finish && !fallback) return finish;
    for (const move of statuses) {
      if (move.status === 'confusion' ? foe.confusion : foe.major) continue;
      if (fallback || rng() < config.statusMoveChance) return { move };
      break;
    }
    return choices[0];
  }
  return {
    hp, speed: stats.spe, scale, choose, types: mon.types,
    selfHit: Math.max(1, Math.floor(42 * 40 * stats.atk / stats.def / 50 + 2)),
  };
}

function scaled(amount, scale) {
  return Math.max(1, Math.round(Math.max(1, Math.floor(amount)) * scale));
}

function inflict(foe, move, c, rng) {
  if (!move.status) return false;
  const status = move.status === 'tri' ? ['burn', 'paralysis', 'freeze'][Math.floor(rng() * 3)] : move.status;
  if (status === 'confusion' ? foe.confusion : foe.major) return false;
  const immune = { burn: ['fire'], poison: ['steel', 'poison'], freeze: ['ice'] }[status];
  if (immune?.some(type => foe.profile.types.includes(type))) return false;
  const resist = c.statusResist;
  const control = resist.ON.includes(status);
  const chance = control ? Math.max(resist.FLOOR, resist.STEP ** foe.controls) : 1;
  if (rng() >= move.statusChance * chance) return false;
  if (control) foe.controls++;
  if (status === 'confusion') {
    foe.confusion = 2 + Math.floor(rng() * 4);
  } else {
    foe.major = status;
    if (status === 'sleep') foe.left = 1 + Math.floor(rng() * 3);
    if (status === 'paralysis') foe.left = c.statusFx.PARA_TURNS;
    if (status === 'poison' || status === 'burn') foe.left = c.statusFx.DOT_TURNS;
  }
  return true;
}

function canAct(self, c, rng) {
  if (self.major === 'sleep') {
    if (self.left-- > 0) return false;
    self.major = '';
  } else if (self.major === 'freeze') {
    if (rng() >= c.thawChance) return false;
    self.major = '';
  } else if (self.major === 'paralysis' && rng() < c.fullParaChance) return false;
  if (self.confusion && --self.confusion && rng() < c.confusionSelfHit) {
    self.hp -= self.profile.selfHit;
    return false;
  }
  return true;
}

function act(self, foe, c, rng) {
  const choice = self.profile.choose(self, foe, rng);
  if (!choice) return false;
  const { move, hits, variable } = choice;
  if (!hits) return inflict(foe, move, c, rng);
  if (!self.missed && rng() >= move.accuracy) {
    self.missed = true;
    return false;
  }
  self.missed = false;
  let count = hits.length;
  if (variable) {
    let draw = rng();
    count = 2;
    while (count < 5 && (draw -= c.multiHitOdds[count - 2]) >= 0) count++;
  }
  for (let i = 0; i < count && foe.hp > 0; i++) {
    const crit = rng() < c.critChance ? c.critMult : 1;
    foe.hp -= scaled(hits[i] * crit * (0.85 + rng() * 0.15), self.profile.scale);
  }
  if (foe.hp > 0) {
    if (foe.major === 'freeze' && move.type === 'fire') foe.major = '';
    inflict(foe, move, c, rng);
  }
  return true;
}

function takeTurn(self, foe, c, rng) {
  const before = self.hp;
  const active = canAct(self, c, rng) && act(self, foe, c, rng);
  if (self.hp > 0 && foe.hp > 0) {
    if (self.major === 'burn' || self.major === 'poison') {
      self.hp -= Math.max(1, Math.floor(self.profile.hp / 8));
      if (--self.left === 0) self.major = '';
    } else if (self.major === 'paralysis' && --self.left === 0) self.major = '';
  }
  return active || before !== self.hp;
}

const fresh = profile => ({ profile, hp: profile.hp, major: '', left: 0, confusion: 0, controls: 0, missed: false });
const speed = unit => unit.profile.speed * (unit.major === 'paralysis' ? 0.25 : 1);

function prepareDuel(data, rules, candidate, opponent, scale, catalog = new Map(data.moves.map(m => [m.id, m]))) {
  const c = data.constants;
  const ally = side(candidate, opponent, true, 1, rules, catalog, c);
  const enemy = side(opponent, candidate, false, scale, rules, catalog, c);
  return rng => {
    const a = fresh(ally), b = fresh(enemy);
    let quiet = 0;
    for (let round = 1; round <= c.maxRounds; round++) {
      const diff = speed(a) - speed(b);
      const first = diff > 0 || (diff === 0 && rng() < 0.5);
      let active = first ? takeTurn(a, b, c, rng) : takeTurn(b, a, c, rng);
      if (a.hp > 0 && b.hp > 0) {
        const reply = first ? takeTurn(b, a, c, rng) : takeTurn(a, b, c, rng);
        active ||= reply;
      }
      if (a.hp <= 0 || b.hp <= 0) return { outcome: a.hp > 0 ? 'win' : 'loss', round };
      quiet = active ? 0 : quiet + 1;
      if (quiet >= c.stallRounds) return { outcome: 'stall', round };
    }
    return { outcome: 'timeout', round: c.maxRounds };
  };
}

function summarize(rows) {
  const sum = key => rows.reduce((n, row) => n + row[key], 0);
  const wins = sum('win');
  return {
    win: wins / rows.length, timeout: sum('timeout') / rows.length, stall: sum('stall') / rows.length,
    winningTurns: wins > 0 ? sum('winRounds') / wins : null,
  };
}

function sample(data, rules, mon, opponents, scale, seeds, runs) {
  const catalog = new Map(data.moves.map(move => [move.id, move]));
  const totals = seeds.map(() => ({ win: 0, timeout: 0, stall: 0, winRounds: 0 }));
  for (const { mon: foe, weight } of opponents) {
    const fight = prepareDuel(data, rules, mon, foe, scale, catalog);
    for (const [i, seed] of seeds.entries()) {
      const stream = (Math.imul(mon.id, 73856093) ^ Math.imul(foe.id, 19349663) ^ Math.imul(seed, 83492791)) >>> 0;
      const rng = rules.rng(stream);
      let wins = 0, timeout = 0, stall = 0, turns = 0;
      for (let run = 0; run < runs; run++) {
        const { outcome, round } = fight(rng);
        if (outcome === 'win') {
          wins++;
          turns += round;
        } else if (outcome === 'timeout') timeout++;
        else if (outcome === 'stall') stall++;
      }
      totals[i].win += weight * wins / runs;
      totals[i].winRounds += weight * turns / runs;
      totals[i].timeout += weight * timeout / runs;
      totals[i].stall += weight * stall / runs;
    }
  }
  return totals;
}

function centeredRanks(values) {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const ranks = new Array(order.length);
  for (let i = 0; i < order.length;) {
    let end = i + 1;
    while (end < order.length && values[order[end]] === values[order[i]]) end++;
    const centered = (i + end - order.length) / 2;
    while (i < end) ranks[order[i++]] = centered;
  }
  return ranks;
}

function spearman(scores, wins) {
  const x = centeredRanks(scores), y = centeredRanks(wins);
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const divisor = Math.sqrt(dot(x, x) * dot(y, y));
  return divisor ? dot(x, y) / divisor : null;
}

function validate(study, board, floor, scale, seeds, runs, all) {
  const { data, scores, previous } = study;
  const rules = createRules(data);
  const opponents = prepareTowerOpponents(data, rules, floor);
  const candidates = roster(data, scores, board === 'full');
  const { summary, rows } = previous[board].tower;
  const results = new Map();
  const methods = {};
  if (all) {
    const individuals = {};
    for (const { id } of rows) {
      const mon = candidates.find(p => p.id === id);
      individuals[id] = summarize(sample(data, rules, mon, opponents, scale, seeds, runs));
    }
    for (const key of Object.keys(summary)) {
      const win = row => individuals[row.id].win;
      const top = rows.filter(row => row[key].rank <= 50);
      methods[key] = {
        correlation: spearman(rows.map(row => row[key].score), rows.map(win)),
        win50: top.reduce((sum, row) => sum + win(row), 0) / top.length,
      };
    }
    return { board, floor, scale, opponents: opponents.length, methods, individuals };
  }
  for (const key of Object.keys(summary)) {
    const ids = rows.filter(row => row[key].rank <= 20).map(row => row.id);
    if (ids.length !== 20) throw new Error('Expected 20 frozen candidates per ranking');
    const members = ids.map(id => {
      if (!results.has(id)) {
        const mon = candidates.find(p => p.id === id);
        results.set(id, sample(data, rules, mon, opponents, scale, seeds, runs));
      }
      return results.get(id);
    });
    methods[key] = {
      ids, ...summarize(members.flat()),
      bySeed: seeds.map((_, i) => summarize(members.map(m => m[i]))),
    };
  }
  return {
    board, floor, scale, opponents: opponents.length, methods,
    individuals: Object.fromEntries([...results].map(([id, samples]) => [id, summarize(samples)])),
  };
}

if (require.main === module) {
  const study = readStudy(process.argv[2]);
  const { constants } = study.data;
  const config = key => extractLiteral(study.clientSource, key + ':');
  constants.critChance = config('CRIT_CHANCE');
  constants.critMult = config('CRIT_MULT');
  constants.stallRounds = config('STALL_ROUNDS');
  const all = process.argv.includes('--roster');
  const seeds = all ? [4523, 5683, 8971] : [383, 727, 1051];
  const runs = all ? 8 : 64;
  const scales = all ? [constants.enemyDamage.trainer] : [constants.enemyDamage.trainer, 1];
  const cases = [];
  for (const board of ['baseline', 'full']) {
    for (const floor of [140, 160]) {
      for (const scale of scales) {
        cases.push(validate(study, board, floor, scale, seeds, runs, all));
      }
    }
  }
  process.stdout.write(JSON.stringify({ meta: study.scores.meta, seeds, runs, cases }, null, 2) + '\n');
}
module.exports = { prepareDuel, summarize, sample, spearman };

// Independent Elite V experiment. No ranking, score or expectation tuple enters a fight.
const { createTeamLegality } = require('../../lib/teams.cjs');

const immune = { burn: ['fire'], poison: ['poison', 'steel'], freeze: ['ice'], paralysis: ['electric'] };
const locked = status => status === 'sleep' || status === 'freeze';
const lasting = status => status === 'poison' || status === 'burn';
const scaled = (damage, scale) => Math.max(1, Math.round(Math.max(1, Math.floor(damage)) * scale));

function canApply(target, status) {
  if (status === 'confusion') return !target.confused;
  return !target.status && !(locked(status) && target.cooldown)
    && !immune[status]?.some(type => target.profile.mon.types.includes(type));
}

function applyStatus(target, move, source, c, random) {
  let status = move.status;
  if (status === 'tri') status = ['burn', 'paralysis', 'freeze'][Math.floor(random() * 3)];
  if (!canApply(target, status)) return;
  const resist = c.statusResist;
  const control = resist.ON.includes(status);
  const factor = control ? Math.max(resist.FLOOR, resist.STEP ** target.controls) : 1;
  if (random() >= move.statusChance * factor * (target.boss ? c.elite.RESIST[5] : 1)) return;
  if (status === 'confusion') {
    target.confused = 2 + Math.floor(random() * 4);
  } else {
    target.status = status;
    if (lasting(status)) {
      target.dotSource = source;
      target.left = target.boss ? c.bossStatus.DOT_TURNS : c.statusFx.DOT_TURNS;
    } else {
      const fade = target.boss && c.bossStatus.FADE[status];
      const cap = fade ? fade[Math.min(target.controls, fade.length - 1)] : c.statusFx.PARA_TURNS;
      target.left = status === 'sleep' ? 1 + Math.floor(random() * (fade ? cap : 3)) : cap;
      if (target.boss && locked(status)) target.left = Math.min(target.left, c.bossStatus.LOCK_MAX);
    }
    if (control) target.controls++;
  }
  return status;
}

function release(unit, c) {
  if (unit.boss && locked(unit.status)) unit.cooldown = c.bossStatus.LOCK_CD + 1;
  unit.status = '';
  unit.left = 0;
}

function skipReason(unit, c, random) {
  if (locked(unit.status)) {
    if ((unit.left > 0 || !unit.boss) && (unit.status === 'sleep'
      ? unit.left > 0 : random() >= c.thawChance)) {
      unit.left--;
      return unit.status;
    }
    release(unit, c);
  } else if (unit.status === 'paralysis' && random() < c.fullParaChance) {
    return 'paralysis';
  }
  if (unit.confused && --unit.confused && random() < c.confusionSelfHit) return 'confusion';
  return '';
}

// Cache move choices by attacker and defender status, never by remaining HP.
function attacks(source, target, catalog, rules, c, scale, entry) {
  const moves = source.mon.moves.map(id => catalog.get(id));
  const statuses = moves.filter(m => m.status && !m.power && rules.typeMultiplier(m.type, target.mon.types)).reverse();
  const pool = moves.filter(m => m.power > 0);
  const cache = new Map();
  const stat = (side, key, condition) => {
    const effect = c.statusFx.STAT[condition];
    return side.stats[key] * (effect?.[0] === key ? effect[1] : 1);
  };
  const effectiveness = m => rules.typeMultiplier(m.type, target.mon.types);
  function choices(own, other) {
    const key = own + '/' + other;
    if (cache.has(key)) return cache.get(key);
    function calculate(move, typeless = false) {
      const phys = move.category === 'physical';
      const ratio = (2 * c.maxLevel / 5 + 2) * stat(source, phys ? 'atk' : 'spa', own)
        / stat(target, phys ? 'def' : 'spd', other) / 50;
      const stab = source.mon.types.includes(move.type);
      const factor = typeless ? 1 : (stab ? 1.5 : 1) * effectiveness(move);
      const base = power => (power * ratio + 2) * factor;
      const multi = c.multiHit[move.id];
      const variable = multi === '2-5';
      const count = variable ? c.multiHitOdds.reduce((n, p, i) => n + p * (2 + i), 0) : multi || 1;
      const hits = Array.isArray(multi) ? multi.map(base) : [base(move.power / count)];
      return { move, stab, hits, variable, count: Array.isArray(multi) ? multi.length : count,
        expected: base(move.power) * move.accuracy, typeless,
        minimum: scaled(base(variable ? 2 * move.power / count : move.power) * 0.85, scale) };
    }
    const all = pool.map(move => calculate(move));
    const direct = all.filter(m => m.expected > 0).sort((a, b) => b.expected - a.expected);
    const best = direct[0] || calculate(catalog.get('struggle'), true);
    const finishers = [...direct].sort((a, b) => b.move.accuracy - a.move.accuracy || b.move.power - a.move.power);
    const maxMin = Math.max(0, ...direct.map(m => m.minimum));
    let counter, burst;
    if (entry) {
      const byPower = (a, b) => a.move.power - b.move.power;
      const scripted = id => id && effectiveness(catalog.get(id)) ? calculate(catalog.get(id)) : null;
      const stab = direct.filter(m => m.stab).sort(byPower);
      const otherMoves = direct.filter(m => m !== best).sort(byPower);
      counter = scripted(entry.counterMoveId) || (!entry.counterMoveId && stab[(stab.length - 1) >> 1])
        || otherMoves.find(m => !m.stab) || otherMoves[0] || best;
      burst = scripted(entry.burstMoveId) || best;
    }
    const options = { all, best, counter, burst, finishers, maxMin, statuses };
    cache.set(key, options);
    return options;
  }
  return choices;
}

function selectMove(options, target, c, random) {
  if (target.hp <= options.maxMin) return options.finishers.find(m => m.minimum >= target.hp);
  for (const move of options.statuses) {
    if (!canApply(target, move.status)) continue;
    if (options.best.typeless || random() < c.statusMoveChance) return { move };
    break;
  }
  return options.best;
}

function rollDamage(source, target, choice, scale, c, random) {
  if (source.missed) source.missed = false;
  else if (random() > choice.move.accuracy) {
    source.missed = true;
    return 0;
  }
  if (!choice.expected) return 0;
  let n = choice.count;
  if (choice.variable) {
    let roll = random();
    n = 2;
    while (n < 5 && (roll -= c.multiHitOdds[n - 2]) > 0) n++;
  }
  let damage = 0;
  for (let i = 0; i < n && damage < target.hp; i++) {
    const crit = random() < c.critChance ? c.critMult : 1;
    damage += scaled((choice.hits[i] ?? choice.hits[0]) * crit * (0.85 + random() * 0.15), scale);
  }
  return damage;
}

// Without a scripted burst, the client chooses one move against the entire surviving team.
function groupMove(choices) {
  let top = 0, index = -1;
  for (let i = 0; i < choices[0].all.length; i++) {
    let sum = 0;
    for (const option of choices) sum += option.all[i].expected;
    if (sum > top) { top = sum; index = i; }
  }
  return index;
}

function unit(profile, boss = false) {
  return { profile, boss, id: profile.mon.id, hp: profile.maxHp, missed: false,
    status: '', cooldown: 0, controls: 0, left: 0, confused: 0, dotSource: null,
    row: { id: profile.mon.id, rounds: 0, physical: 0, special: 0, dot: 0, dealt: 0,
      normal: 0, counter: 0, burst: 0, taken: 0, hpLost: 0, hpRemoved: 0, ko: false } };
}

function prepareBattle(data, rules, roster, entry) {
  const c = data.constants, zone = c.legendZone;
  const catalog = new Map(data.moves.map(m => [m.id, m]));
  const scale = (c.enemyDamage?.static ?? 1) * entry.powerMult;
  const mon = { ...data.pokemon.find(p => p.id === entry.pokemonId), rank: entry.rank };
  const stats = rules.statsOf(mon, { candidate: false });
  // Apply the entire zone multiplier before the client's final HP flooring.
  const maxHp = Math.floor(stats.hp * Math.min(c.hpLevelMax ?? 2.5, 1 + (c.hpLevelScale ?? 1.5) * c.maxLevel / 100)
    * (1 + 5 * c.enemyHpPerAlly) * entry.hpMult);
  const opponent = { mon, stats, maxHp };
  const profiles = roster.map(ally => {
    const p = { mon: ally, stats: rules.statsOf(ally), maxHp: rules.battleHp(ally, { zone: true }) };
    p.attack = attacks(p, opponent, catalog, rules, c, 1);
    p.defend = attacks(opponent, p, catalog, rules, c, scale, entry);
    return p;
  });
  const { legalTeam } = createTeamLegality(data, 6, roster);

  return function fight(team, random, events) {
    if (!legalTeam(team) || team.filter(i => roster[i].rarity === 'legendary').length > c.elite.LEGENDS) {
      throw new Error('Expected six compatible team members');
    }
    const allies = team.map(i => unit(profiles[i]));
    const boss = unit(opponent, true);
    const live = allies.slice();
    let rage = 0, quiet = 0, round = 0;
    const randomTarget = () => live[Math.floor(random() * live.length)];
    function hurt(target, amount) {
      // Keep rolled damage for the meter and cap actual HP loss at remaining HP.
      const loss = Math.min(target.hp, amount);
      target.hp -= loss;
      target.row.hpLost += loss;
      quiet = 0;
      if (!target.hp && !target.boss) {
        target.row.ko = true;
        live.splice(live.indexOf(target), 1);
      }
      return loss;
    }
    function strike(source, target, type, choice, multiplier) {
      const { move } = choice;
      const damage = choice.hits ? rollDamage(source, target, choice, multiplier, c, random) : 0;
      let inflict, hpLost = 0;
      if (damage) {
        hpLost = hurt(target, damage);
        if (source.boss) {
          target.row[type] += damage;
          target.row.taken += damage;
        } else {
          source.row[move.category] += damage;
          source.row.dealt += damage;
          source.row.hpRemoved += hpLost;
        }
        if (target.hp && target.status === 'freeze' && move.type === 'fire' && type !== 'counter' && type !== 'burst') {
          release(target, c);
        }
      }
      if (move.status && (!choice.hits || damage) && target.hp && (type === 'attack' || type === 'normal')) {
        inflict = applyStatus(target, move, source, c, random);
        if (inflict) quiet = 0;
      }
      events?.push({ round, type, source: source.id, target: target.id, move: move.id,
        damage, hpLost, inflict, hp: target.hp, rage });
      return damage;
    }
    function retaliate() {
      if (locked(boss.status) || (boss.status === 'paralysis' && random() < c.bossStatus.PARA_BLOCK)) return;
      if (++rage < zone.RAGE) {
        const target = randomTarget();
        const options = target.profile.defend(boss.status, target.status);
        strike(boss, target, 'counter', options.counter, scale * zone.COUNTER);
      } else {
        const targets = live.slice();
        const options = targets.map(t => t.profile.defend(boss.status, t.status));
        const index = entry.burstMoveId ? -1 : groupMove(options);
        for (let i = 0; i < targets.length; i++) {
          const move = index < 0 ? options[i].burst : options[i].all[index];
          strike(boss, targets[i], 'burst', move, scale * zone.BURST);
        }
        rage = 0;
      }
    }
    function turn(actor) {
      let damage = 0, hpLost = 0;
      const skip = skipReason(actor, c, random);
      if (skip) {
        if (skip === 'confusion') {
          const { atk, def } = actor.profile.stats;
          damage = Math.max(1, Math.floor((2 * c.maxLevel / 5 + 2) * 40 * atk / def / 50 + 2));
          hpLost = hurt(actor, damage);
        }
        events?.push({ round, type: 'skip', source: actor.id, reason: skip, damage, hpLost, hp: actor.hp });
      } else {
        const target = actor.boss ? randomTarget() : boss;
        const options = actor.boss ? target.profile.defend(actor.status, target.status)
          : actor.profile.attack(actor.status, boss.status);
        damage = strike(actor, target, actor.boss ? 'normal' : 'attack',
          selectMove(options, target, c, random), actor.boss ? scale : 1);
      }
      if (!boss.hp || !live.length) return;
      if (actor.hp && lasting(actor.status)) {
        const amount = Math.max(1, Math.floor(actor.profile.maxHp / (actor.boss ? c.elite.HURT[5] : 8)));
        const loss = hurt(actor, amount);
        if (actor.boss) {
          actor.dotSource.row.dot += amount;
          actor.dotSource.row.dealt += amount;
          actor.dotSource.row.hpRemoved += loss;
        }
        events?.push({ round, type: 'dot', source: actor.dotSource.id, target: actor.id,
          status: actor.status, damage: amount, hpLost: loss, hp: actor.hp });
        if (!--actor.left) release(actor, c);
      } else if (actor.status === 'paralysis' && !--actor.left) release(actor, c);
      if (!actor.boss && !skip && damage && live.length && boss.hp) retaliate();
    }
    let outcome = 'timeout';
    while (round < c.maxRounds) {
      if (quiet >= c.stallRounds) { outcome = 'stall'; break; }
      round++;
      quiet++;
      if (boss.cooldown) boss.cooldown--;
      const queue = [...live, boss];
      for (const actor of queue) {
        actor.row.rounds++;
        actor.speed = actor.profile.stats.spe * (actor.status === 'paralysis' ? 0.25 : 1);
        actor.tie = random();
      }
      queue.sort((a, b) => b.speed - a.speed || a.tie - b.tie);
      for (const actor of queue) {
        if (actor.hp) turn(actor);
        if (!boss.hp || !live.length) break;
      }
      if (!boss.hp || !live.length) { outcome = !boss.hp ? 'win' : 'loss'; break; }
    }
    return { outcome, rounds: round, bossHp: maxHp, bossLeft: boss.hp, rows: allies.map(a => a.row) };
  };
}

module.exports = { prepareBattle };

'use strict';
const { createTeamLegality } = require('../teams.cjs');

const { power, rageAdd } = require('./roster.cjs');
const immune = { burn: ['fire'], poison: ['poison', 'steel'], freeze: ['ice'], paralysis: ['electric'] };
const locked = (status) => status === 'sleep' || status === 'freeze';
const lasting = (status) => status === 'poison' || status === 'burn';
const scaled = (damage, scale) => Math.max(1, Math.round(Math.max(1, Math.floor(damage)) * scale));

function canApply(target, status) {
  if (status === 'confusion') return !target.confused;
  return (
    !target.status &&
    !(locked(status) && target.cooldown) &&
    !immune[status]?.some((type) => target.profile.mon.types.includes(type))
  );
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
    if (
      (unit.left > 0 || !unit.boss) &&
      (unit.status === 'sleep' ? unit.left > 0 : random() >= c.thawChance)
    ) {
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

// One isolated choice table per attacker/target pair. Only HP-dependent moves
// need refreshing on successive turns with the same two status conditions.
function attacks(source, target, catalog, rules, c, scale, entry) {
  const moves = source.mon.moves.map((id) => catalog.get(id));
  const statuses = moves
    .filter((m) => m.status && !m.power && rules.typeMultiplier(m.type, target.mon.types))
    .reverse();
  const pool = moves.filter((m) => m.power > 0);
  const cache = new Map();
  function stat(side, key, status) {
    const effect = c.statusFx.STAT[status];
    return side.stats[key] * (effect?.[0] === key ? effect[1] : 1);
  }
  const effectiveness = (m) => rules.typeMultiplier(m.type, target.mon.types);
  function options(own, other) {
    const dynamic = [];
    function calculate(move, typeless = false) {
      const phys = move.category === 'physical';
      const ratio =
        (((2 * c.maxLevel) / 5 + 2) * stat(source, phys ? 'atk' : 'spa', own)) /
        stat(target, phys ? 'def' : 'spd', other) /
        50;
      const stab = source.mon.types.includes(move.type);
      const factor = typeless ? 1 : (stab ? 1.5 : 1) * effectiveness(move);
      const multi = c.multiHit[move.id],
        variable = multi === '2-5';
      const count = variable ? c.multiHitOdds.reduce((n, p, i) => n + p * (2 + i), 0) : multi || 1;
      const out = {
        move,
        stab,
        hits: [],
        variable,
        count: Array.isArray(multi) ? multi.length : count,
        expected: 0,
        typeless,
        minimum: 0,
      };
      function update(hpA, hpB) {
        const k = power(c, move.id, move.power, own, other, hpA, hpB);
        const ai = c.powerIf?.[move.id]?.cure ? 1 : k;
        const base = (p) => (p * k * ratio + 2) * factor;
        if (Array.isArray(multi)) out.hits = multi.map(base);
        else out.hits[0] = base(move.power / count);
        out.expected = (move.power * ai * ratio + 2) * factor * move.accuracy;
        out.minimum = scaled(base(variable ? (2 * move.power) / count : move.power) * 0.85, scale);
      }
      update(1, 1);
      if (c.powerHP?.[move.id] || c.powerIf?.[move.id]?.half) dynamic.push(update);
      return out;
    }
    const all = pool.map((m) => calculate(m));
    const direct = all.filter((x) => x.expected > 0);
    const fallback = direct.length ? null : calculate(catalog.get('struggle'), true);
    const finishers = direct
      .slice()
      .sort(
        (a, b) =>
          b.move.accuracy - a.move.accuracy || b.move.power - a.move.power || b.expected - a.expected,
      );
    const result = { all, best: fallback, finishers, maxMin: 0, statuses, dynamic };
    if (entry) {
      const scripted = (id) => (id && effectiveness(catalog.get(id)) ? calculate(catalog.get(id)) : null);
      result.scriptCounter = scripted(entry.counterMoveId);
      result.scriptBurst = scripted(entry.burstMoveId);
    }
    function choose() {
      if (!direct.length) {
        result.counter = result.scriptCounter || fallback;
        result.burst = result.scriptBurst || fallback;
        return;
      }
      let best = direct[0],
        maxMin = 0;
      for (const option of direct) {
        if (option.expected > best.expected) best = option;
        maxMin = Math.max(maxMin, option.minimum);
      }
      result.best = best;
      result.maxMin = maxMin;
      if (dynamic.length)
        finishers.sort(
          (a, b) =>
            b.move.accuracy - a.move.accuracy ||
            b.move.power - a.move.power ||
            b.expected - a.expected ||
            all.indexOf(a) - all.indexOf(b),
        );
      if (!entry) return;
      result.burst = result.scriptBurst || best;
      if (result.scriptCounter) {
        result.counter = result.scriptCounter;
        return;
      }
      // Client counter fallback keeps learn order for equal base powers.
      const ordered = direct.slice().sort((a, b) => a.move.power - b.move.power);
      const stab = ordered.filter((m) => m.stab);
      result.counter =
        (!entry.counterMoveId && stab[(stab.length - 1) >> 1]) ||
        ordered.find((m) => m !== best && !m.stab) ||
        ordered.find((m) => m !== best) ||
        best;
    }
    choose();
    if (dynamic.length) result.refresh = choose;
    return result;
  }
  let empty;
  return (own, other, actor, victim) => {
    let record;
    if (!own && !other) record = empty ??= options('', '');
    else {
      const key = own + '/' + other;
      record = cache.get(key);
      if (!record) {
        record = options(own, other);
        cache.set(key, record);
      }
    }
    if (record.refresh) {
      for (const update of record.dynamic) update(actor.hp / source.maxHp, victim.hp / target.maxHp);
      record.refresh();
    }
    return record;
  };
}

function selectMove(options, target, c, random) {
  if (target.hp <= options.maxMin) return options.finishers.find((m) => m.minimum >= target.hp);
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
  let top = 0,
    index = -1;
  for (let i = 0; i < choices[0].all.length; i++) {
    let sum = 0;
    for (const option of choices) sum += option.all[i].expected;
    if (sum > top) {
      top = sum;
      index = i;
    }
  }
  return index;
}

function unit(profile, boss = false, detail = false) {
  return {
    profile,
    boss,
    id: profile.mon.id,
    hp: profile.maxHp,
    missed: false,
    status: '',
    cooldown: 0,
    controls: 0,
    left: 0,
    confused: 0,
    dotSource: null,
    row: detail
      ? {
          id: profile.mon.id,
          rounds: 0,
          physical: 0,
          special: 0,
          dot: 0,
          dealt: 0,
          normal: 0,
          counter: 0,
          burst: 0,
          taken: 0,
          hpLost: 0,
          hpRemoved: 0,
          ko: false,
        }
      : null,
  };
}

function bossHp(c, stats, entry) {
  // Apply the entire zone multiplier before the client's final HP flooring.
  return Math.floor(
    stats.hp *
      Math.min(c.hpLevelMax ?? 2.5, 1 + ((c.hpLevelScale ?? 1.5) * c.maxLevel) / 100) *
      (1 + ((c.teamSize ?? 6) - 1) * c.enemyHpPerAlly) *
      entry.hpMult,
  );
}

function prepareBattle(data, rules, roster, entry, prepared = false) {
  const c = data.constants,
    zone = c.legendZone;
  const catalog = new Map(data.moves.map((m) => [m.id, m]));
  const scale = (c.enemyDamage?.static ?? 1) * entry.powerMult;
  const mon = { ...data.pokemon.find((p) => p.id === entry.pokemonId), rank: entry.rank };
  const stats = rules.statsOf(mon, { candidate: false });
  const maxHp = bossHp(c, stats, entry);
  const opponent = { mon, stats, maxHp };
  const profiles = [];
  function profile(i) {
    if (profiles[i]) return profiles[i];
    const ally = roster[i];
    const p = { mon: ally, stats: rules.statsOf(ally), maxHp: rules.battleHp(ally, { zone: true }) };
    p.attack = attacks(p, opponent, catalog, rules, c, 1);
    p.defend = attacks(opponent, p, catalog, rules, c, scale, entry);
    return (profiles[i] = p);
  }
  const { legalTeam } = prepared ? {} : createTeamLegality(data, 6, roster);

  return function fight(team, random, events) {
    if (
      !prepared &&
      (!legalTeam(team) || team.filter((i) => roster[i].rarity === 'legendary').length > c.elite.LEGENDS)
    ) {
      throw new Error('Expected six compatible team members');
    }
    const allies = team.map((i) => unit(profile(i), false, !prepared));
    const boss = unit(opponent, true, !prepared);
    const live = allies.slice();
    let rage = 0,
      quiet = 0,
      round = 0;
    const randomTarget = () => live[Math.floor(random() * live.length)];
    function hurt(target, amount) {
      // Keep rolled damage for the meter and cap actual HP loss at remaining HP.
      const loss = Math.min(target.hp, amount);
      target.hp -= loss;
      if (!prepared) target.row.hpLost += loss;
      quiet = 0;
      if (!target.hp && !target.boss) {
        if (!prepared) target.row.ko = true;
        live.splice(live.indexOf(target), 1);
      }
      return loss;
    }
    function strike(source, target, type, choice, multiplier) {
      const { move } = choice;
      const damage = choice.hits ? rollDamage(source, target, choice, multiplier, c, random) : 0;
      let inflict,
        hpLost = 0;
      if (damage) {
        hpLost = hurt(target, damage);
        if (!prepared && source.boss) {
          target.row[type] += damage;
          target.row.taken += damage;
        } else if (!prepared) {
          source.row[move.category] += damage;
          source.row.dealt += damage;
          source.row.hpRemoved += hpLost;
        }
        if (target.hp && c.powerIf?.[move.id]?.cure && c.powerIf[move.id].foe.includes(target.status))
          release(target, c);
        if (
          target.hp &&
          target.status === 'freeze' &&
          move.type === 'fire' &&
          type !== 'counter' &&
          type !== 'burst'
        ) {
          release(target, c);
        }
      }
      if (
        move.status &&
        (!choice.hits || damage) &&
        target.hp &&
        (type === 'attack' || type === 'normal')
      ) {
        inflict = applyStatus(target, move, source, c, random);
        if (inflict) quiet = 0;
      }
      events?.push({
        round,
        type,
        source: source.id,
        target: target.id,
        move: move.id,
        damage,
        hpLost,
        inflict,
        hp: target.hp,
        rage,
      });
      return damage;
    }
    function retaliate() {
      if (locked(boss.status) || (boss.status === 'paralysis' && random() < c.bossStatus.PARA_BLOCK))
        return;
      rage = Math.min(zone.RAGE, rage + rageAdd(live.length, zone.RAGE_TEAM, c.teamSize));
      if (rage < zone.RAGE - 1e-9) {
        const target = randomTarget();
        const options = target.profile.defend(boss.status, target.status, boss, target);
        strike(boss, target, 'counter', options.counter, scale * zone.COUNTER);
      } else {
        const targets = live.slice();
        const options = targets.map((t) => t.profile.defend(boss.status, t.status, boss, t));
        const index = entry.burstMoveId ? -1 : groupMove(options);
        for (let i = 0; i < targets.length; i++) {
          const move = index < 0 ? options[i].burst : options[i].all[index];
          strike(boss, targets[i], 'burst', move, scale * zone.BURST);
        }
        rage = 0;
      }
    }
    function turn(actor) {
      let damage = 0,
        hpLost = 0;
      const skip = skipReason(actor, c, random);
      if (skip) {
        if (skip === 'confusion') {
          const { atk, def } = actor.profile.stats;
          damage = Math.max(1, Math.floor((((2 * c.maxLevel) / 5 + 2) * 40 * atk) / def / 50 + 2));
          hpLost = hurt(actor, damage);
        }
        events?.push({ round, type: 'skip', source: actor.id, reason: skip, damage, hpLost, hp: actor.hp });
      } else {
        const target = actor.boss ? randomTarget() : boss;
        const options = actor.boss
          ? target.profile.defend(actor.status, target.status, actor, target)
          : actor.profile.attack(actor.status, boss.status, actor, boss);
        damage = strike(
          actor,
          target,
          actor.boss ? 'normal' : 'attack',
          selectMove(options, target, c, random),
          actor.boss ? scale : 1,
        );
      }
      if (!boss.hp || !live.length) return;
      if (actor.hp && lasting(actor.status)) {
        const amount = Math.max(1, Math.floor(actor.profile.maxHp / (actor.boss ? c.elite.HURT[5] : 8)));
        const loss = hurt(actor, amount);
        if (!prepared && actor.boss) {
          actor.dotSource.row.dot += amount;
          actor.dotSource.row.dealt += amount;
          actor.dotSource.row.hpRemoved += loss;
        }
        events?.push({
          round,
          type: 'dot',
          source: actor.dotSource.id,
          target: actor.id,
          status: actor.status,
          damage: amount,
          hpLost: loss,
          hp: actor.hp,
        });
        if (!--actor.left) release(actor, c);
      } else if (actor.status === 'paralysis' && !--actor.left) release(actor, c);
      if (!actor.boss && !skip && damage && live.length && boss.hp) retaliate();
    }
    let outcome = 'timeout';
    while (round < c.maxRounds) {
      if (quiet >= c.stallRounds) {
        outcome = 'stall';
        break;
      }
      round++;
      quiet++;
      if (boss.cooldown) boss.cooldown--;
      const queue = live.slice();
      queue.push(boss);
      for (const actor of queue) {
        if (!prepared) actor.row.rounds++;
        actor.speed = actor.profile.stats.spe * (actor.status === 'paralysis' ? 0.25 : 1);
        actor.tie = random();
      }
      // At most seven actors. Insertion sort also preserves exact ties.
      for (let j = 1; j < queue.length; j++) {
        const actor = queue[j];
        let k = j;
        while (k > 0) {
          const prev = queue[k - 1];
          if (prev.speed > actor.speed || (prev.speed === actor.speed && prev.tie <= actor.tie)) break;
          queue[k--] = prev;
        }
        queue[k] = actor;
      }
      for (const actor of queue) {
        if (actor.hp) turn(actor);
        if (!boss.hp || !live.length) break;
      }
      if (!boss.hp || !live.length) {
        outcome = !boss.hp ? 'win' : 'loss';
        break;
      }
    }
    if (prepared) return outcome === 'win' ? round : 0;
    return { outcome, rounds: round, bossHp: maxHp, bossLeft: boss.hp, rows: allies.map((a) => a.row) };
  };
}

module.exports = {
  prepareBattle,
  bossHp,
  unit,
  attacks,
  selectMove,
  skipReason,
  rollDamage,
  applyStatus,
  release,
  lasting,
};

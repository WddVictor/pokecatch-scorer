const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractPokemon } = require('../lib/extract-pokemon.cjs');
const { CLIENT_PACK_LOCALES, LOCALE_CODES } = require('../docs/i18n.js');
const fixture = require('./fixtures/mini-client.cjs');

const mini = extractPokemon(fixture);
const byId = (id) => mini.pokemon.find((entry) => entry.id === id);
const moveById = (id) => mini.moves.find((entry) => entry.id === id);

test('extracts base, form, and move names for Simplified Chinese, Traditional Chinese, and English', () => {
  assert.deepEqual(byId(1).names, {
    'zh-Hans': '迷你一',
    'zh-Hant': '[繁] Mini 1',
    en: 'Mini One',
  });
  assert.equal(byId(2).names.en, 'Mini Two');
  assert.equal(byId(2).names['zh-Hans'], '迷你二');
  assert.equal(byId(202).names.en, 'Mini Two (Test Form)');
  assert.equal(byId(202).names['zh-Hans'], '迷你二 (测试形态)');
  assert.equal(byId(202).names['zh-Hant'], '[繁] Mini 2 ([繁] Test Form)');
  assert.equal(byId(701).names.en, 'Mega Mini Two');
  assert.equal(byId(701).names['zh-Hans'], '超级迷你二');
  assert.equal(byId(701).names['zh-Hant'], '[繁] Mega [繁] Mini 2');
  assert.equal(moveById('tackle').names.en, 'Tackle');
  assert.equal(moveById('tackle').names['zh-Hans'], '撞击');
  assert.equal(moveById('tackle').names['zh-Hant'], '[繁] tackle');
  assert.equal(mini.zhUi['Forme Test'], '测试形态');
  assert.equal(mini.enUi['Méga-{name}'], 'Mega {name}');
});

test('orders damaging moves before equal-level status moves and applies learnset exclusions', () => {
  const one = byId(1);
  assert.ok(one.moves.includes('tackle'));
  assert.ok(one.moves.includes('thunder-wave'));
  assert.ok(one.moves.indexOf('tackle') < one.moves.indexOf('thunder-wave'));
  assert.ok(!one.moves.includes('self-destruct'));
  assert.ok(!one.moves.includes('hyper-beam'));
  assert.ok(!mini.moves.some((entry) => entry.id === 'self-destruct'));
});

test('adds pre-evolution and form-specific moves', () => {
  assert.ok(byId(2).moves.includes('poison-sting'));
  assert.ok(byId(2).moves.includes('double-kick'));
  assert.ok(byId(202).moves.includes('ember'));
  assert.ok(byId(202).moves.includes('mini-form-move'));
});

test('applies runtime base stat overrides and preserves explicit form stats', () => {
  const clientSource = fixture.clientSource.replace('a.CONFIG={',
    'a.CONFIG={BASE_STATS:{2:{atk:104},3:{spa:118},202:{atk:200}},');
  const { pokemon } = extractPokemon({ ...fixture, clientSource });
  const stats = (id) => pokemon.find((entry) => entry.id === id).stats;
  assert.deepEqual(stats(2), { ...byId(2).stats, atk: 104 });
  assert.equal(stats(202).atk, 85);
  assert.equal(stats(301).spa, 118);
});

test('applies runtime move data before calculating battle power and accuracy', () => {
  const clientSource = fixture.clientSource
    .replace('a.CONFIG={', 'a.CONFIG={MOVE_DATA:{"thunder-wave":{power:100,cat:"spec"},missing:{power:40}},')
    .replace('SIGNATURE_POWER:{', 'SIGNATURE_POWER:{"thunder-wave":130,');
  const { moves } = extractPokemon({ ...fixture, clientSource });
  const move = moves.find((entry) => entry.id === 'thunder-wave');
  assert.equal(move.category, 'spec');
  assert.equal(move.power, 130);
  assert.equal(move.type, 'electric');
  assert.ok(move.accuracy < 1);
  assert.ok(!moves.some((entry) => entry.id === 'missing'));
});

test('reads the new Arceus Shiny eligibility and collection bonus for each form', () => {
  const clientSource = fixture.clientSource
    .replace('a.POKEDEX=[', 'a.POKEDEX=[{id:493,name:"Mini Arceus",types:["normal"],mythical:true,stats:{hp:120,atk:120,spa:120},captureRate:3,learn:[[1,"tackle"],[85,"judgment"]]},')
    .replace('H=[', 'H=[{id:49301,base:493,types:["fire"],plate:"fire",single:true},');
  const updated = clientSource.replace('a.CONFIG={', 'a.CONFIG={ARCEUS_ALL_STAT:.2,')
    + 'a.WorldBoss=function(){return{shinyId:()=>493}}();';
  const before = extractPokemon({ ...fixture, clientSource }).pokemon;
  const after = extractPokemon({ ...fixture, clientSource: updated }).pokemon;
  for (const id of [493, 49301]) {
    assert.equal(before.find(entry => entry.id === id).shinyEligible, false);
    const arceus = after.find(entry => entry.id === id);
    assert.equal(arceus.shinyEligible, true);
    assert.equal(arceus.collectionBonus, 0.2);
  }
  assert.equal(after.find(entry => entry.id === 3).collectionBonus, undefined);
});

test('composes extra form moves onto non-empty form learn tables with deduplication', () => {
  const form = byId(202);
  assert.ok(form.moves.includes('hypnosis'));
  assert.ok(form.moves.includes('ember'));
  assert.ok(form.moves.includes('mini-form-move'));
  assert.ok(!form.moves.includes('flamethrower'));
  assert.equal(form.moves.filter((id) => id === 'ember').length, 1);
});

test('preserves plate move substitutions when composing extra form moves', () => {
  const form = byId(301);
  assert.ok(form.moves.includes('judgment-fire'));
  assert.ok(!form.moves.includes('judgment'));
  assert.ok(form.moves.includes('mini-form-move'));
});

test('reads statically appended evolution links for form learnsets', () => {
  const clientSource = `${fixture.clientSource}\na.EVOLUTIONS[2]=[...a.EVOLUTIONS[2]||[],{to:202,level:30}];`;
  const result = extractPokemon({ ...fixture, clientSource });
  const form = result.pokemon.find((entry) => entry.id === 202);
  assert.ok(form.moves.includes('tackle'));
  assert.ok(form.moves.includes('poison-sting'));
});

test('reads evolution links written to the backing object of the export proxy', () => {
  const clientSource = 'const box = new Proxy({}, {get:function(obj,key){if (own(key)) return storage[key];}});\n'
    + fixture.clientSource.replace(/\ba\.(?=\w+=)/g, 'box.')
    + '\nstorage.EVOLUTIONS[2]=[...storage.EVOLUTIONS[2]||[],{to:202,level:30}];';
  const result = extractPokemon({ ...fixture, clientSource });
  assert.ok(result.pokemon.find((entry) => entry.id === 202).moves.includes('poison-sting'));
});

test('omits the underground record date while keeping scoring fields strict', () => {
  const clientSource = fixture.clientSource.replace('UNDERGROUND:{', 'UNDERGROUND:{RECORD_FROM:Date.UTC(2026,11,8),');
  const { constants } = extractPokemon({ ...fixture, clientSource });
  assert.equal(Object.hasOwn(constants.underground, 'RECORD_FROM'), false);
  assert.equal(constants.underground.GUARD_POOL, 10);
  assert.throws(
    () => extractPokemon({ ...fixture, clientSource: clientSource.replace('GUARD_POOL:10', 'GUARD_POOL:runGame()') }),
    /Unsupported data expression/,
  );
});

function withRuntimeLearnRules(exclusions, overrides) {
  return fixture.clientSource.replace('[1,"ember"],[15,"flamethrower"]', '[1,"ember"],[15,"flamethrower"],[20,"hypnosis"]') + `
    !function(){
      const exclude=${exclusions}, levels=${overrides};
      const getLearn=mon=>{
        const known=mon.learn.filter(row=>!exclude[mon.id]?.includes(row[1])).map(row=>[...row]);
        for(const [move,level] of Object.entries(levels[mon.id]||levels[mon.mega?a.FORMS?.baseOf?.(mon.id):0]||{})){
          const row=known.find(entry=>entry[1]===move);
          row?mon.mega||(row[0]=level):known.push([level,move,mon.id]);
        }
        return known;
      };
      for(const mon of a.POKEDEX){
        let cached;
        Object.defineProperty(mon,"learnAll",{get:()=>cached||=getLearn(mon)});
      }
      throw new Error("Client runtime must stay unexecuted");
    }();
  `;
}

test('applies runtime learnset overrides with Mega fallback and the level cap', () => {
  const clientSource = withRuntimeLearnRules('{2:["hypnosis"]}', '{2:{inferno:49,flamethrower:101}}');
  const result = extractPokemon({ ...fixture, clientSource });
  const pokemon = new Map(result.pokemon.map((entry) => [entry.id, entry]));
  assert.ok(pokemon.get(2).moves.includes('inferno'));
  assert.ok(!pokemon.get(2).moves.includes('flamethrower'));
  assert.ok(!pokemon.get(2).moves.includes('hypnosis'));
  assert.ok(pokemon.get(701).moves.includes('inferno'));
  assert.ok(pokemon.get(701).moves.includes('flamethrower'));
  assert.ok(pokemon.get(202).moves.includes('hypnosis'));
});

test('rejects a call in a runtime learnset table', () => {
  const clientSource = withRuntimeLearnRules('{}', '{2:{inferno:runGame()}}');
  assert.throws(() => extractPokemon({ ...fixture, clientSource }), /Unsupported data expression/);
});

test('derives rarity, shiny eligibility, and mode eligibility', () => {
  const one = byId(1);
  const two = byId(2);
  const three = byId(3);
  const form = byId(202);
  const mega = byId(701);

  assert.equal(one.rarity, 'uncommon');
  assert.equal(two.rarity, 'rare');
  assert.equal(three.rarity, 'legendary');
  assert.equal(form.rarity, 'rare');
  assert.equal(mega.rarity, 'rare');
  assert.equal(three.shinyEligible, true);
  assert.equal(mega.shinyEligible, true);
  assert.equal(one.shinyEligible, true);
  assert.equal(two.shinyEligible, true);
  assert.equal(one.tower, false);
  assert.equal(one.underground, false);
  assert.equal(two.tower, true);
  assert.equal(two.underground, true);
  assert.equal(three.tower, false);
  assert.equal(three.underground, false);
  assert.equal(form.tower, false);
  assert.equal(form.underground, false);
  assert.equal(byId(4), undefined);
  assert.equal(mega.region, 'kalos');
});

test('derives non-baby rarity from client habitat spawn weights', () => {
  assert.equal(byId(504).rarity, 'common');
  assert.equal(byId(506).rarity, 'rare');
  assert.equal(byId(501).rarity, 'common');
  assert.equal(byId(503).rarity, 'uncommon');
});

test('marks Mega forms with a boolean mega flag', () => {
  assert.equal(byId(701).mega, true);
  assert.equal(byId(2).mega, false);
  assert.ok(mini.pokemon.every((entry) => typeof entry.mega === 'boolean'));
});

test('uses the raw evolution graph for Porygon eligibility while family links stay rarity-only', () => {
  const porygon = byId(137);
  const porygon2 = byId(233);
  const porygonZ = byId(474);

  assert.ok(porygon && porygon2 && porygonZ);
  assert.equal(porygon.tower, false);
  assert.equal(porygon.underground, false);
  assert.equal(porygon2.tower, true);
  assert.equal(porygon2.underground, true);
  assert.equal(porygonZ.tower, true);
  assert.equal(porygonZ.underground, true);
});

test('marks final branches and Mega forms for public rankings using the evolution family', () => {
  const clientSource = fixture.clientSource + '\n' + 'a.EVOLUTIONS[1]=[{to:2,level:15},{to:202,level:30}];';
  const result = extractPokemon({ ...fixture, clientSource });
  const pokemon = new Map(result.pokemon.map((entry) => [entry.id, entry]));
  assert.equal(pokemon.get(1).ranked, false);
  assert.equal(pokemon.get(2).ranked, true);
  assert.equal(pokemon.get(202).ranked, true);
  assert.equal(pokemon.get(701).ranked, true);
  assert.equal(pokemon.get(137).ranked, false);
  assert.equal(pokemon.get(233).ranked, false);
  assert.equal(pokemon.get(474).ranked, true);
  assert.equal(pokemon.get(233).tower, true);
});

test('keeps base Unown, omits generated Unown letters, and excludes Ditto', () => {
  const unown = byId(201);
  assert.ok(unown, 'base Unown must remain in the roster');
  assert.deepEqual(unown.types, ['psychic']);
  assert.equal(
    mini.pokemon.some((entry) => entry.id >= 20101 && entry.id <= 20127),
    false,
  );
  assert.equal(byId(132), undefined, 'Ditto must be excluded from the ranked roster');
});

test('exposes scoring constants and single-form groups', () => {
  assert.equal(mini.constants.maxLevel, 100);
  assert.equal(mini.constants.shinyStatBonus, 0.1);
  assert.equal(mini.constants.trainerItemEvoLevel, 40);
  assert.equal(mini.constants.rankMax, 5);
  assert.equal(mini.constants.rankStat, 1.15);
  assert.deepEqual(mini.constants.teamApart, [[3, [2]]]);
  assert.ok(mini.constants.singleForms.includes(2));
  assert.equal(mini.constants.elite.HP['5'], 1.25);
  assert.deepEqual(mini.constants.tastes, {
    MAX: 25,
    CAP: 0.2,
    LIN: 0.4,
    LIKE0: 0.1,
    DIS0: 0.2,
    RAISED: 2,
    FLAVORS: { atk: 'spicy', def: 'sour', spa: 'dry', spd: 'bitter', spe: 'sweet' },
  });
  assert.deepEqual(mini.typeChart, mini.constants.typeChart);
  assert.equal(mini.constants.accCurve[0], 40);
});

test('extracts a non-default trainer item evolution threshold', () => {
  const clientSource = fixture.clientSource.replace(
    'TRAINER_ITEM_EVO_LEVEL:40',
    'TRAINER_ITEM_EVO_LEVEL:150',
  );
  const result = extractPokemon({ ...fixture, clientSource });
  assert.equal(result.constants.trainerItemEvoLevel, 150);
});

test('applies effective power, accuracy curve, and capped status chances', () => {
  assert.equal(moveById('double-kick').power, 60);
  assert.equal(moveById('seismic-toss').power, 60);
  assert.equal(moveById('aeroblast').power, 150);
  assert.ok(Math.abs(moveById('aeroblast').accuracy - 0.8) < 1e-9);
  assert.ok(Math.abs(moveById('double-kick').accuracy - (1 - 0.2 * (20 / 110))) < 1e-9);
  assert.equal(moveById('flamethrower').status, 'burn');
  assert.equal(moveById('flamethrower').statusChance, 0.3);
  assert.equal(moveById('inferno').status, 'burn');
  assert.equal(moveById('inferno').statusChance, 0.75);
  assert.equal(moveById('hypnosis').status, 'sleep');
  assert.equal(moveById('hypnosis').accuracy, 1);
  assert.equal(moveById('hypnosis').statusChance, 0.6);
  assert.equal(moveById('thunder-wave').status, 'paralysis');
  assert.equal(moveById('thunder-wave').accuracy, 1);
  assert.equal(moveById('thunder-wave').statusChance, 0.75);
  assert.equal(moveById('growl').status, null);
  assert.equal(moveById('growl').statusChance, 0);
  assert.equal(moveById('growl').accuracy, 1);
});

test('fails loudly when a required client or language anchor is missing', () => {
  assert.throws(
    () => extractPokemon({
      ...fixture,
      clientSource: fixture.clientSource.replace('a.POKEDEX=', 'a.POKEDXX='),
    }),
    /Missing client export POKEDEX/,
  );
  assert.throws(
    () => extractPokemon({
      ...fixture,
      zhSource: fixture.zhSource.replace('I18N_DATA', 'I18N_BROKEN'),
    }),
    /I18N_DATA/,
  );
});

const localDir = path.join(__dirname, '..', 'dev', 'local');
const bundlePath = path.join(localDir, 'bundle-app.js');

test(
  'real client smoke check yields full roster and move catalog in all three languages',
  {
    skip: !fs.existsSync(bundlePath)
      || !CLIENT_PACK_LOCALES.every((code) => fs.existsSync(path.join(localDir, `lang-${code}.js`))),
  },
  () => {
    const localeSources = Object.fromEntries(
      CLIENT_PACK_LOCALES.map((code) => [
        code,
        fs.readFileSync(path.join(localDir, `lang-${code}.js`), 'utf8'),
      ]),
    );
    const result = extractPokemon({
      clientSource: fs.readFileSync(bundlePath, 'utf8'),
      localeSources,
    });
    assert.ok(result.pokemon.length > 600, `expected >600 Pokémon, got ${result.pokemon.length}`);
    assert.ok(result.moves.length > 300, `expected >300 moves, got ${result.moves.length}`);
    const eligible = (id) => result.pokemon.find((entry) => entry.id === id).shinyEligible;
    assert.equal(eligible(150), true, 'Mewtwo');
    assert.equal(eligible(71501), true, 'Mega Mewtwo');
    assert.equal(eligible(490), true, 'Manaphy can hatch shiny');
    assert.equal(eligible(49301), eligible(493), 'Arceus and its plate forms share Shiny eligibility');
    for (const code of LOCALE_CODES) {
      assert.ok(
        result.pokemon.every((entry) => entry.names[code]),
        `missing Pokémon names for ${code}`,
      );
      assert.ok(
        result.moves.every((entry) => entry.names[code]),
        `missing move names for ${code}`,
      );
    }
  },
);

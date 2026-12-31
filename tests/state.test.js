'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {
  MODES,
  DEFAULT_FIELDS,
  TABS,
  RARITIES,
  TYPES,
  parseHash,
  serializeHash,
  filterIndices,
  escapeHtml,
  meanGrades,
  scoreFromGrades,
  modeScore,
  overallScore,
  detailStatPreview,
} = require('../docs/state.js');

test('ranking filters omit earlier evolutions and still support archived roster data', () => {
  const roster = [
    { dex: 4, ranked: false, mega: false },
    { dex: 6, ranked: true, mega: false },
    { dex: 6, ranked: true, mega: true },
    { dex: 150, mega: false },
  ];
  assert.deepEqual(filterIndices(roster, {}), [1, 2, 3]);
  assert.deepEqual(filterIndices(roster, { mega: false }), [1, 3]);
  assert.deepEqual(filterIndices(roster, { q: '4' }), []);
});

test('the stat preview applies the full shiny bonus before rounding, independently of rank and taste', () => {
  const base = { hp: 322, atk: 225, def: 185, spa: 313, spd: 185, spe: 265 };
  const taste = { up: 'spa', down: 'atk' };
  const full = detailStatPreview(base, taste, 1.15, { r5: true, useTaste: true, shinyBonus: 0.2 });
  assert.deepEqual(full.values, { hp: 777, atk: 434, def: 446, spa: 906, spd: 446, spe: 639 });
  const shiny = detailStatPreview(base, taste, 1.15, { shinyBonus: 0.2 });
  assert.equal(shiny.values.hp, 386);
  assert.equal(shiny.values.spa, 375);
  assert.equal(shiny.max, full.max);
  assert.equal(full.max, 906);
});

test('the stat preview keeps the collection bonus when previewing an unranked form', () => {
  const options = { shinyBonus: 0.2, collectionBonus: 0.2 };
  const base = { hp: 350, atk: 245 };
  assert.equal(detailStatPreview(base, null, 1.15, options).values.hp, 504);
  assert.equal(detailStatPreview(base, null, 1.15, { ...options, r5: true }).values.hp, 1013);
});

test('detail bars keep their scale across all rank and taste combinations', () => {
  const base = { hp: 266, atk: 265, def: 227, spa: 265, spd: 175, spe: 205 };
  const taste = { up: 'atk', down: 'spa', delta: 3.1 };
  const rankScale = 1.15 ** 5;
  const combinations = [[false, false], [true, false], [false, true], [true, true]];
  const results = combinations.map(([r5, useTaste]) => (
    detailStatPreview(base, taste, 1.15, { r5, useTaste })
  ));
  assert.deepEqual(results[0].values, base);
  assert.deepEqual(results[1].values, Object.fromEntries(Object.entries(base).map(([k, v]) => (
    [k, Math.floor(v * rankScale)]
  ))));
  assert.deepEqual(results[2].values, { ...base, atk: 318, spa: 212 });
  assert.deepEqual(results[3].values, {
    ...results[1].values,
    atk: Math.floor(base.atk * rankScale * 1.2),
    spa: Math.floor(base.spa * rankScale * 0.8),
  });
  assert.equal(results[3].values.atk, 639);
  assert.equal(detailStatPreview(base, { up: 'spd', down: 'atk' }, 1.15, {
    r5: true, useTaste: true,
  }).values.spd, 422);
  assert.ok(results.every((result) => result.max === results[0].max));
  assert.ok(results[0].max >= Math.max(...Object.values(results[3].values)));
  assert.deepEqual(detailStatPreview(base, null, undefined, { useTaste: true }).values, base);
  const maxTaste = { boosts: { atk: 0.14112, spe: 0.048128 }, down: 'spa' };
  const maxPreview = detailStatPreview(base, maxTaste, 1.15, { r5: true, useTaste: true });
  assert.deepEqual(maxPreview.values, {
    ...results[1].values,
    atk: Math.floor(base.atk * rankScale * 1.14112),
    spa: Math.floor(base.spa * rankScale * 0.8),
    spe: Math.floor(base.spe * rankScale * 1.048128),
  });
  assert.ok(maxPreview.max >= Math.max(...Object.values(maxPreview.values)));
});

test('detail stats apply the original full boosts to archived v0.5.0 taste lists', () => {
  const stats = { hp: 110, atk: 100, spa: 100, spe: 100 };
  const taste = { ups: ['spa', 'spe'], down: 'atk', delta: 10.29 };
  assert.deepEqual(detailStatPreview(stats, taste, 1.15, { useTaste: true }).values, {
    hp: 110, atk: 80, def: null, spa: 120, spd: null, spe: 120,
  });
});

const REGIONS = [
  { key: 'kanto', names: { zh: '关都', en: 'Kanto' } },
  { key: 'johto', names: { zh: '城都', en: 'Johto' } },
];

const POKEMON = [
  {
    id: 1,
    dex: 1,
    names: { zh: '妙蛙种子', en: 'Bulbasaur' },
    types: ['grass', 'poison'],
    rarity: 'rare',
    region: 'kanto',
  },
  {
    id: 6,
    dex: 6,
    names: { zh: '喷火龙', en: 'Charizard' },
    types: ['fire', 'flying'],
    rarity: 'rare',
    region: 'kanto',
  },
  {
    id: 25,
    dex: 25,
    names: { zh: '皮卡丘', en: 'Pikachu' },
    types: ['electric'],
    rarity: 'uncommon',
    region: 'kanto',
  },
  {
    id: 150,
    dex: 150,
    names: { zh: '超梦', en: 'Mewtwo' },
    types: ['psychic'],
    rarity: 'legendary',
    region: 'kanto',
  },
  {
    id: 250,
    dex: 250,
    names: { zh: '凤王', en: 'Ho-Oh' },
    types: ['fire', 'flying'],
    rarity: 'legendary',
    region: 'johto',
  },
];

function makeState(overrides = {}) {
  return {
    tab: 'overall',
    region: '',
    biomes: [],
    rarity: [],
    types: [],
    q: '',
    fields: ['bosses', 'biomes', 'tower'],
    mega: true,
    ...overrides,
  };
}

test('exports the canonical modes, tabs, rarities, and types', () => {
  assert.deepEqual(MODES, ['bosses', 'biomes', 'tower', 'league']);
  assert.deepEqual(DEFAULT_FIELDS, ['bosses', 'biomes', 'tower']);
  assert.deepEqual(TABS, ['overall', 'bosses', 'biomes', 'tower', 'league']);
  assert.deepEqual(RARITIES, ['common', 'uncommon', 'rare', 'legendary']);
  assert.deepEqual(TYPES, [
    'normal',
    'fire',
    'water',
    'electric',
    'grass',
    'ice',
    'fighting',
    'poison',
    'ground',
    'flying',
    'psychic',
    'bug',
    'rock',
    'ghost',
    'dragon',
    'dark',
    'steel',
    'fairy',
  ]);
});

test('browser build exposes PokeCatchScorerState on window without DOM access', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'docs', 'state.js'), 'utf8');
  const window = {};

  vm.runInNewContext(source, { window });

  assert.equal(typeof window.PokeCatchScorerState, 'object');
  assert.equal(typeof window.PokeCatchScorerState.parseHash, 'function');
  assert.equal(window.PokeCatchScorerState.DEFAULT_FIELDS.join(','), 'bosses,biomes,tower');
  assert.equal(window.PokeCatchScorerState.escapeHtml('<a>'), '&lt;a&gt;');
});

test('parseHash parses the reference Overall share link', () => {
  assert.deepEqual(
    parseHash(
      '#tab=overall&rarity=legendary,rare&types=Ice&fields=bosses,biomes,tower,league',
    ),
    {
      tab: 'overall',
      region: '',
      biomes: [],
      rarity: ['legendary', 'rare'],
      types: ['ice'],
      q: '',
      fields: ['bosses', 'biomes', 'tower', 'league'],
      mega: true,
    },
  );
});

test('parseHash normalizes removed Chasm links back to valid state', () => {
  assert.equal(parseHash('#tab=chasm').tab, 'overall');
  assert.deepEqual(parseHash('#fields=bosses,chasm').fields, ['bosses']);
  assert.deepEqual(parseHash('#fields=chasm').fields, ['bosses', 'biomes', 'tower']);
});

test('parseHash defaults missing values and ignores invalid filter entries', () => {
  assert.deepEqual(parseHash(''), {
    tab: 'overall',
    region: '',
    biomes: [],
    rarity: [],
    types: [],
    q: '',
    fields: ['bosses', 'biomes', 'tower'],
    mega: true,
  });

  assert.deepEqual(
    parseHash(
      'tab=unknown&rarity=mythic,rare,rare,&types=Dragon,ICE,dragon,&q=Bulba&fields=nope,tower,bosses,tower',
    ),
    {
      tab: 'overall',
      region: '',
      biomes: [],
      rarity: ['rare'],
      types: ['dragon', 'ice'],
      q: 'Bulba',
      fields: ['bosses', 'tower'],
      mega: true,
    },
  );

  assert.equal(parseHash('tab=tower&types=Ice').tab, 'tower');
  assert.deepEqual(parseHash('tab=tower&types=Ice').types, ['ice']);
  assert.deepEqual(parseHash('#fields=bogus,').fields, ['bosses', 'biomes', 'tower']);
  assert.deepEqual(parseHash('#fields=').fields, ['bosses', 'biomes', 'tower']);
});

test('parseHash validates region only when a region list is provided', () => {
  assert.equal(parseHash('#tab=bosses&region=johto').region, 'johto');
  assert.equal(parseHash('#tab=bosses&region=johto', ['kanto', 'johto']).region, 'johto');
  assert.equal(parseHash('#tab=bosses&region=johto', REGIONS).region, 'johto');
  assert.equal(parseHash('#tab=bosses&region=kalos', REGIONS).region, '');
  assert.equal(parseHash('#tab=bosses', REGIONS).region, '');
});

test('Underground share links keep the selected biomes in client order', () => {
  const biomes = [{ id: 'flooded' }, { id: 'volcanic' }, { id: 'crystal' }];
  const hash = 'tab=biomes&biome=volcanic&types=water';
  const state = parseHash(hash, REGIONS, biomes);
  assert.deepEqual(state.biomes, ['volcanic']);
  assert.equal(serializeHash(state), hash);
  const combined = parseHash('tab=biomes&biome=volcanic,missing,flooded&biome=volcanic', REGIONS, biomes);
  assert.deepEqual(combined.biomes, ['flooded', 'volcanic']);
  assert.equal(serializeHash(combined), 'tab=biomes&biome=flooded,volcanic');
  assert.deepEqual(parseHash('tab=biomes&biome=missing', REGIONS, biomes).biomes, []);
  assert.deepEqual(parseHash('tab=biomes', REGIONS, biomes).biomes, []);
  assert.deepEqual(parseHash('tab=bosses&biome=volcanic', REGIONS, biomes).biomes, []);
  assert.equal(serializeHash({ ...combined, tab: 'tower' }), 'tab=tower');
});

test('parseHash returns fresh default field arrays', () => {
  const parsed = parseHash('');

  parsed.fields.push('league');

  assert.deepEqual(parseHash('').fields, ['bosses', 'biomes', 'tower']);
});

test('parseHash defaults Mega on and treats only mega=0 as off', () => {
  assert.equal(parseHash('').mega, true);
  assert.equal(parseHash('#mega=0').mega, false);
  assert.equal(parseHash('#mega=1').mega, true);
  assert.equal(parseHash('#mega=invalid').mega, true);
  assert.equal(parseHash('#mega=0&mega=1').mega, false);
});

test('share links ignore retired build parameters on all tabs', () => {
  for (const tab of TABS) {
    for (const value of ['0', '1', 'yes']) {
      const state = parseHash('#tab=' + tab + '&full=' + value);
      assert.deepEqual(state, makeState({ tab }));
      assert.equal(serializeHash(state), 'tab=' + tab);
    }
  }
  assert.equal(serializeHash(makeState({ full: false })), 'tab=overall');
});

test('serializeHash emits exactly tab=overall for the default state', () => {
  assert.equal(serializeHash(makeState()), 'tab=overall');
  assert.equal(serializeHash({}), 'tab=overall');
  assert.equal(serializeHash(), 'tab=overall');
});

test('serializeHash emits mega=0 only when Mega is off and round-trips', () => {
  assert.equal(serializeHash(makeState()), 'tab=overall');
  assert.equal(serializeHash(makeState({ mega: false })), 'tab=overall&mega=0');
  assert.deepEqual(parseHash('#tab=overall&mega=0'), makeState({ mega: false }));
});

test('serializeHash keeps commas unescaped and round-trips Overall filters', () => {
  const state = makeState({
    rarity: ['legendary', 'rare'],
    types: ['ice'],
    q: 'pika 25',
    fields: ['bosses', 'biomes', 'tower', 'league'],
  });
  const hash = serializeHash(state);

  assert.ok(hash.startsWith('tab=overall&'));
  assert.ok(hash.includes('rarity=legendary,rare'));
  assert.ok(!hash.includes('%2C'));
  assert.deepEqual(parseHash(`#${hash}`), state);

  assert.equal(
    serializeHash(makeState({
      rarity: ['legendary', 'rare'],
      types: ['ice'],
      fields: ['bosses', 'biomes', 'tower', 'league'],
    })),
    'tab=overall&rarity=legendary,rare&types=ice&fields=bosses,biomes,tower,league',
  );
});

test('serializeHash includes region only for Bosses and League', () => {
  assert.equal(
    serializeHash(makeState({ tab: 'bosses', region: 'kanto' })),
    'tab=bosses&region=kanto',
  );
  assert.equal(
    serializeHash(makeState({ tab: 'league', region: 'johto' })),
    'tab=league&region=johto',
  );
  assert.equal(
    serializeHash(makeState({ tab: 'bosses', region: '' })),
    'tab=bosses',
  );

  for (const tab of ['overall', 'biomes', 'tower']) {
    assert.equal(serializeHash(makeState({ tab, region: 'kanto' })), `tab=${tab}`);
  }
});

test('serializeHash round-trips a Bosses URL with every applicable filter', () => {
  const state = makeState({
    tab: 'bosses',
    region: 'kanto',
    rarity: ['legendary', 'rare'],
    types: ['ice'],
    q: 'pika',
  });
  const hash = serializeHash(state);

  assert.equal(
    hash,
    'tab=bosses&region=kanto&rarity=legendary,rare&types=ice&q=pika',
  );
  assert.deepEqual(parseHash(`#${hash}`, REGIONS), state);
});

test('serializeHash includes fields only for non-default Overall selections', () => {
  assert.equal(
    serializeHash(makeState({ fields: ['tower', 'bosses', 'biomes'] })),
    'tab=overall',
  );
  assert.equal(
    serializeHash(makeState({ fields: ['bosses', 'league'] })),
    'tab=overall&fields=bosses,league',
  );
  assert.equal(
    serializeHash(makeState({ tab: 'tower', fields: ['bosses', 'league'] })),
    'tab=tower',
  );
  assert.equal(
    serializeHash(makeState({ fields: ['bogus'] })),
    'tab=overall',
  );
});

test('serializeHash normalizes filters without mutating the state', () => {
  const state = makeState({
    tab: 'bosses',
    rarity: ['rare', 'bogus', 'rare', 'legendary'],
    types: ['Ice', 'ICE', 'fire'],
    q: 'x',
    fields: ['league'],
  });
  const snapshot = JSON.parse(JSON.stringify(state));

  assert.equal(
    serializeHash(state),
    'tab=bosses&rarity=rare,legendary&types=ice,fire&q=x',
  );
  assert.deepEqual(state, snapshot);
});

test('filterIndices returns every index for empty filters', () => {
  assert.deepEqual(filterIndices(POKEMON, makeState()), [0, 1, 2, 3, 4]);
});

test('filterIndices hides Mega forms only when mega is false and keeps other filters', () => {
  const roster = [
    { ...POKEMON[0], mega: false },
    { ...POKEMON[1], mega: true },
    { ...POKEMON[2], mega: false },
  ];
  assert.deepEqual(filterIndices(roster, makeState({ mega: false })), [0, 2]);
  assert.deepEqual(filterIndices(roster, makeState({ mega: true })), [0, 1, 2]);
  assert.deepEqual(
    filterIndices(roster, makeState({ mega: false, types: ['fire'] })),
    [],
  );
  assert.deepEqual(
    filterIndices(roster, makeState({ mega: true, types: ['fire'] })),
    [1],
  );
  const state = makeState({ mega: false, types: ['fire'] });
  const rosterSnapshot = JSON.stringify(roster);
  const stateSnapshot = JSON.stringify(state);
  filterIndices(roster, state);
  assert.deepEqual(roster, JSON.parse(rosterSnapshot));
  assert.deepEqual(state, JSON.parse(stateSnapshot));
});

test('filterIndices intersects rarity and type selections', () => {
  assert.deepEqual(
    filterIndices(POKEMON, makeState({ rarity: ['legendary', 'rare'] })),
    [0, 1, 3, 4],
  );
  assert.deepEqual(
    filterIndices(POKEMON, makeState({ types: ['fire'] })),
    [1, 4],
  );
  assert.deepEqual(
    filterIndices(POKEMON, makeState({ rarity: ['legendary'], types: ['fire', 'psychic'] })),
    [3, 4],
  );
  assert.deepEqual(
    filterIndices(POKEMON, makeState({ rarity: ['uncommon'], types: ['fire'] })),
    [],
  );
});

test('filterIndices matches case-insensitive names and dex numbers', () => {
  assert.deepEqual(filterIndices(POKEMON, makeState({ q: '皮卡' })), [2]);
  assert.deepEqual(filterIndices(POKEMON, makeState({ q: 'CHARIZ' })), [1]);
  assert.deepEqual(filterIndices(POKEMON, makeState({ q: 'ho-oh' })), [4]);
  assert.deepEqual(filterIndices(POKEMON, makeState({ q: '150' })), [3]);
});

test('filterIndices can search localized names supplied by a callback', () => {
  const roster = POKEMON.map(({ names, ...entry }) => entry);
  const names = new Map([
    [0, ['フシギダネ', 'Bulbasaur']],
    [1, ['リザードン', 'Charizard']],
    [2, ['ピカチュウ', 'Pikachu']],
  ]);
  const nameFor = (index) => names.get(index) || [];

  assert.deepEqual(
    filterIndices(roster, makeState({ q: 'リザード' }), null, { nameFor }),
    [1],
  );
  assert.deepEqual(
    filterIndices(roster, makeState({ q: 'pika' }), null, { nameFor }),
    [2],
  );
  assert.deepEqual(
    filterIndices(roster, makeState({ q: '150' }), null, { nameFor }),
    [3],
  );
});

test('filterIndices ignores region, handles type case, and does not mutate inputs', () => {
  const state = makeState({ region: 'kanto', rarity: ['legendary'], types: ['FIRE'] });
  const regionData = { grades: { o: [100, 200], d: [50, 60] } };
  const pokemonSnapshot = JSON.parse(JSON.stringify(POKEMON));
  const stateSnapshot = JSON.parse(JSON.stringify(state));
  const regionSnapshot = JSON.parse(JSON.stringify(regionData));

  assert.deepEqual(filterIndices(POKEMON, state, regionData), [4]);
  assert.deepEqual(POKEMON, pokemonSnapshot);
  assert.deepEqual(state, stateSnapshot);
  assert.deepEqual(regionData, regionSnapshot);
});

test('escapeHtml escapes ampersands, brackets, quotes, and apostrophes', () => {
  assert.equal(escapeHtml('<a href="x">&'), '&lt;a href=&quot;x&quot;&gt;&amp;');
  assert.equal(
    escapeHtml('Tom & Jerry\'s <tag attr="x">'),
    'Tom &amp; Jerry&#39;s &lt;tag attr=&quot;x&quot;&gt;',
  );
  assert.equal(escapeHtml("'"), '&#39;');
});

test('meanGrades averages each present component across entries', () => {
  const entries = [
    { o: [100, 50], d: [80, 60], s: [40, 20] },
    { o: [200, 100], d: [40, 80], s: [20, 60] },
  ];

  assert.deepEqual(meanGrades(entries), {
    o: [150, 75],
    d: [60, 70],
    s: [30, 40],
  });
  assert.deepEqual(meanGrades([]), { o: [] });
  assert.deepEqual(meanGrades([{ o: [100] }]), { o: [100] });
  assert.deepEqual(
    meanGrades([{ o: [10, 20], d: [30, 40] }, { o: [30, 40] }]),
    { o: [20, 30], d: [30, 40] },
  );
  assert.deepEqual(
    meanGrades([{ o: [10, 20] }, { o: [30] }]),
    { o: [20, 20] },
  );
});

test('meanGrades keeps undefined for all-missing indices and preserves finite zeros', () => {
  assert.deepEqual(
    meanGrades([
      { o: [undefined, 100, 0], d: [NaN, 50, 20] },
      { o: [undefined, 200, 0], d: [Infinity, 50, 20] },
    ]),
    {
      o: [undefined, 150, 0],
      d: [undefined, 50, 20],
    },
  );
  assert.deepEqual(meanGrades([{ o: [undefined] }]), { o: [undefined] });
  assert.deepEqual(meanGrades([{ o: [NaN, Infinity] }]), { o: [undefined, undefined] });
  assert.deepEqual(meanGrades([{ o: [0] }, { o: [undefined] }]), { o: [0] });
});

test('meanGrades does not mutate its entries', () => {
  const entries = [{ o: [100, 200], d: [50, 60] }, { o: [300, 400] }];
  const snapshot = JSON.parse(JSON.stringify(entries));

  meanGrades(entries);

  assert.deepEqual(entries, snapshot);
});

test('scoreFromGrades averages finite components and returns undefined when none exist', () => {
  assert.equal(scoreFromGrades({ o: [100, 50], d: [80, 0], s: [60, 100] }, 0), 80);
  assert.equal(scoreFromGrades({ o: [100, 50], d: [80, 0], s: [60, 100] }, 1), 50);
  assert.equal(scoreFromGrades({ o: [100], d: [50] }, 0), 75);
  assert.equal(scoreFromGrades({ o: [0], d: [100] }, 0), 50);
  assert.equal(scoreFromGrades({ o: [0] }, 0), 0);
  assert.equal(scoreFromGrades({ o: [100] }, 1), undefined);
  assert.equal(scoreFromGrades({ o: [undefined], d: [NaN], s: [Infinity] }, 0), undefined);
  assert.equal(scoreFromGrades({}, 0), undefined);
  assert.equal(scoreFromGrades(null, 0), undefined);
});

test('scoreFromGrades and overallScore skip all-missing meanGrades slots but keep zeros', () => {
  const allMissing = meanGrades([{ o: [undefined] }, { o: [NaN] }]);
  const mixedZero = meanGrades([{ o: [0] }, { o: [undefined] }]);

  assert.deepEqual(allMissing, { o: [undefined] });
  assert.equal(scoreFromGrades(allMissing, 0), undefined);
  assert.deepEqual(mixedZero, { o: [0] });
  assert.equal(scoreFromGrades(mixedZero, 0), 0);
  assert.equal(
    overallScore({ bosses: allMissing, tower: { o: [100] } }, ['bosses', 'tower'], 0),
    100,
  );
  assert.equal(
    overallScore({ bosses: allMissing, tower: mixedZero }, ['bosses', 'tower'], 0),
    0,
  );
});

test('modeScore averages the available grades for a mode at one index', () => {
  assert.equal(modeScore({ o: [100], d: [50], s: [150] }, 0), 100);
  assert.equal(modeScore({ o: [100] }, 0), 100);
  assert.equal(modeScore({ o: [undefined] }, 0), undefined);
});

test('efficiency alone ranks Tower, even when its diagnostic grades are higher', () => {
  const tower = { efficiency: [0, 160, undefined], o: [150, 150, 150], d: [150, 150, 150] };
  assert.equal(modeScore(tower, 0), 0);
  assert.equal(modeScore(tower, 2), undefined);
  const modes = { bosses: { o: [100, 120] }, biomes: { o: [50, 110] }, tower, league: { o: [0, 90] } };
  assert.equal(overallScore(modes, ['bosses', 'biomes', 'tower'], 1), 124);
  assert.equal(overallScore(modes, ['bosses', 'biomes', 'tower', 'league'], 1), 710 / 6);
  assert.equal(overallScore(modes, ['bosses', 'biomes', 'tower', 'league'], 0), 50);
  assert.equal(overallScore(modes, ['biomes', 'tower'], 1), 380 / 3);
});

test('overallScore weights only selected modes with available scores', () => {
  const modes = {
    bosses: { o: [60] },
    biomes: { o: [100] },
    tower: { o: [80] },
    league: { o: [200] },
  };
  const snapshot = JSON.parse(JSON.stringify(modes));

  assert.equal(overallScore(modes, ['bosses', 'tower'], 0), 200 / 3);
  assert.equal(overallScore(modes, ['bosses', 'biomes', 'tower'], 0), 80);
  assert.equal(overallScore(modes, ['tower', 'bosses', 'tower'], 0), 200 / 3);
  assert.equal(overallScore(modes, ['unknown'], 0), undefined);
  assert.equal(overallScore({}, ['bosses'], 0), undefined);
  assert.deepEqual(modes, snapshot);
});

test('overallScore ignores missing or undefined selected mode scores', () => {
  assert.equal(
    overallScore({ bosses: { o: [100] }, tower: { o: [undefined] } }, ['bosses', 'tower'], 0),
    100,
  );
  assert.equal(
    overallScore({ bosses: { o: [100] }, tower: {} }, ['bosses', 'tower'], 0),
    100,
  );
  assert.equal(
    overallScore(
      { bosses: { o: [undefined] }, tower: { d: [NaN] } },
      ['bosses', 'tower'],
      0,
    ),
    undefined,
  );
  assert.equal(overallScore({ league: { o: [200] } }, ['bosses'], 0), undefined);
});

test('form type and name aliases return the ranking owner once without changing its displayed types', () => {
  const roster = [
    { id: 493, dex: 493, types: ['normal'], forms: [0, 1, 2] },
    { id: 49301, dex: 493, types: ['fire'], ranked: false, owner: 0 },
    { id: 49302, dex: 493, types: ['water'], ranked: false, owner: 0, names: { en: 'Arceus (Water)' } },
  ];
  const options = { nameFor: (index) => ['Arceus', '烈焰石板', '水滴石板'][index] };
  assert.deepEqual(filterIndices(roster, makeState({ types: ['fire', 'water'] })), [0]);
  assert.deepEqual(filterIndices(roster, makeState({ q: '49301' })), [0]);
  assert.deepEqual(filterIndices(roster, makeState({ q: '(Water)' })), [0]);
  assert.deepEqual(filterIndices(roster, makeState({ q: '烈焰石板' }), [], options), [0]);
  assert.deepEqual(filterIndices(roster, makeState({ q: '烈焰石板', types: ['fire'] }), [], options), [0]);
  assert.deepEqual(roster[0].types, ['normal']);
});

test('graduation grades average by matchup and take precedence over diagnostic and efficiency grades', () => {
  const grades = meanGrades([
    { g: [180, null, 0, 90], o: [10, 50, 70, 33], d: [30, 90, 90, 17] },
    { g: [80, null, 20], o: [30, 50, 70], d: [50, 90, 90] },
  ]);
  assert.deepEqual(grades.g, [130, undefined, 10, 90]);
  assert.deepEqual(grades.o, [20, 50, 70, 33]);
  assert.equal(scoreFromGrades(grades, 0), 130);
  assert.equal(scoreFromGrades(grades, 1), undefined);
  assert.equal(scoreFromGrades({ g: [0], efficiency: [99], o: [99] }, 0), 0);
  assert.equal(overallScore({ bosses: grades, tower: { efficiency: [100] } }, ['bosses', 'tower'], 0), 120);
});

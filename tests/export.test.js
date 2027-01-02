const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { createGameData } = require('../lib/game-data.cjs');
const { CLIENT_PACK_LOCALES, LOCALE_CODES } = require('../docs/i18n.js');
const { buildScored } = require('../scripts/score.cjs');
const { exportScores, sanitizeDetail } = require('../scripts/export.cjs');
const { validateLocaleNames, validateScores } = require('../scripts/validate.cjs');
const { runUpdate } = require('../scripts/update.cjs');
const { runCheck } = require('../scripts/check.cjs');
const { createScoreAssets, writeScoreAssets, readScoreBundle } = require('../scripts/score-assets.cjs');
const { TASTE_STATS, createRules } = require('../lib/rules.cjs');
const { scoreFromGrades } = require('../lib/normalize.cjs');
const { scoreBosses } = require('../lib/score-bosses.cjs');
const { scoreTower } = require('../lib/score-tower.cjs');
const { scoreLeague } = require('../lib/score-league.cjs');
const { createTasteContext, evaluateTaste } = require('../lib/score-tastes.cjs');
const { evaluateBiomeScoring } = require('../lib/score-underground.cjs');
const miniFixture = require('./fixtures/mini-client.cjs');
const pkg = require('../package.json');

const NOW = '2026-12-15T12:00:00.000Z';
const BUILT = '2026-12-15';
const CANONICAL_TYPES = [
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
];
const META = {
  built: BUILT,
  version: pkg.version,
  clientVersion: '0.6.233',
  clientSha: 'client-sha',
  packs: Object.fromEntries(
    CLIENT_PACK_LOCALES.map((code) => [code, `${code}-sha`]),
  ),
};

function localizedNames(value) {
  return Object.fromEntries(
    LOCALE_CODES.map((code) => [code, `${value} (${code})`]),
  );
}

function makeLocaleAssets(scores) {
  return Object.fromEntries(LOCALE_CODES.map((code) => [
    code,
    {
      code,
      names: {
        pokemon: scores.pokemon.map((_, index) => `${code}-pokemon-${index}`),
        moves: scores.moves.map((_, index) => `${code}-move-${index}`),
        biomes: Object.fromEntries(
          scores.biomes.map((biome) => [biome.id, `${code}-${biome.id}`]),
        ),
        trainers: scores.league.map((_, index) => `${code}-trainer-${index}`),
        regions: Object.fromEntries(
          scores.regions.map((region) => [region.key, `${code}-${region.key}`]),
        ),
      },
    },
  ]));
}

function makeTypeChart() {
  const chart = Object.fromEntries(CANONICAL_TYPES.map((type) => [type, {}]));
  chart.normal.rock = 0.5;
  chart.normal.ghost = 0;
  chart.fire.grass = 2;
  chart.water.fire = 2;
  chart.electric.water = 2;
  return chart;
}

function makeSyntheticGameData() {
  return {
    meta: {
      clientVersion: META.clientVersion,
      clientSha: META.clientSha,
      packs: META.packs,
      generatedAt: NOW,
    },
    constants: {
      maxLevel: 100,
      shinyStatBonus: 0.1,
      shinyDex: { ON: true, MAX: 0.2, STEPS: 10 },
      hpLevelScale: 1.5,
      hpLevelMax: 2.5,
      hpBoost: 1.1,
      enemyHpPerAlly: 0.7,
      rankMax: 5,
      rankStat: 1.15,
      typeChart: makeTypeChart(),
      statusFx: { DOT_TURNS: 5, PARA_TURNS: 3 },
      bossStatus: { HURT: 60, PARA_BLOCK: 0.2 },
      legendZone: { COUNTER: 0.3, RAGE: 8, BURST: 1 },
      underground: { GUARD_MULT: 2, GUARD_EVERY: 10 },
      statusMoveChance: 0.3,
      confusionSelfHit: 0.33,
    },
    pokemon: [
      {
        id: 25,
        dex: 25,
        key: 'pikachu',
        baseId: 25,
        names: localizedNames('Pikachu'),
        types: ['electric'],
        stats: { hp: 35, atk: 55, def: 40, spa: 50, spd: 50, spe: 90 },
        rarity: 'rare',
        shinyEligible: true,
        underground: false,
        tower: true,
        region: 'kanto',
        moves: ['tackle', 'ember'],
      },
      {
        id: 4,
        dex: 4,
        key: 'charmander',
        baseId: 4,
        names: localizedNames('Charmander'),
        types: ['fire'],
        stats: { hp: 39, atk: 52, def: 43, spa: 60, spd: 50, spe: 65 },
        rarity: 'rare',
        shinyEligible: true,
        underground: false,
        tower: true,
        region: 'kanto',
        moves: ['ember'],
      },
      {
        id: 7,
        dex: 7,
        key: 'squirtle',
        baseId: 7,
        names: localizedNames('Squirtle'),
        types: ['water'],
        stats: { hp: 44, atk: 48, def: 65, spa: 50, spd: 64, spe: 43 },
        rarity: 'common',
        shinyEligible: false,
        underground: true,
        tower: true,
        region: 'kanto',
        moves: ['tackle', 'water-gun'],
      },
    ],
    moves: [
      {
        id: 'tackle',
        names: localizedNames('Tackle'),
        type: 'normal',
        category: 'physical',
        power: 40,
        accuracy: 1,
        status: null,
        statusChance: 0,
      },
      {
        id: 'ember',
        names: localizedNames('Ember'),
        type: 'fire',
        category: 'special',
        power: 40,
        accuracy: 1,
        status: 'burn',
        statusChance: 0.3,
      },
      {
        id: 'water-gun',
        names: localizedNames('Water Gun'),
        type: 'water',
        category: 'special',
        power: 40,
        accuracy: 1,
        status: null,
        statusChance: 0,
      },
    ],
    bosses: [],
    biomes: [
      {
        id: 'flooded',
        names: localizedNames('Flooded'),
        types: ['water', 'grass', 'electric'],
        guardIds: [7],
      },
    ],
    tower: {},
    league: [],
    regions: [
      {
        key: 'kanto',
        names: localizedNames('Kanto'),
        dex: [1, 151],
      },
    ],
  };
}

function makeSyntheticScored() {
  const offense = [100, 150, 50];
  const defense = [200, 100, 0];
  const speed = [75, 125, 175];
  return {
    bosses: {
      bosses: [
        {
          id: 145,
          mon: 0,
          region: 'kanto',
          hp: 500,
          bhp: 3000,
          counter: 0,
          burst: -1,
          grades: { o: [...offense], d: [...defense] },
          med: { o: 10, d: 20 },
          x: [
            [0, Infinity, [1, 2], NaN, { nested: [-Infinity, 3] }],
            [1, 2, [3], 4, { nested: [5, 6] }],
            [2, 3, [4], 5, { nested: [7, 8] }],
          ],
        },
      ],
      grades: { o: [...offense], d: [...defense] },
      med: { o: 10, d: 20 },
    },
    underground: {
      biomes: [
        {
          id: 'flooded',
          opponents: 2,
          guards: [2],
          grades: { o: [...offense], d: [...defense] },
          med: { o: 5, d: 6 },
          x: [
            [Infinity, 1, []],
            [2, 3, []],
            [4, 5, []],
          ],
          best: [0, 1, 2],
          teams: [
            [0, 1, 2],
            [0, 1],
          ],
        },
      ],
      grades: { o: [...offense], d: [...defense] },
      med: { o: 5, d: 6 },
      teams: {
        flooded: {
          best: [0, 1, 2],
          teams: [
            [0, 1, 2],
            [0, 1],
          ],
        },
      },
    },
    tower: {
      floor: 200,
      opponents: 3,
      grades: { o: [...offense], d: [...defense], s: [...speed], efficiency: [200, 100, 50] },
      costs: [0, 1, 2],
      med: { o: 7, d: 8, s: 0.5, efficiency: 1 },
      x: [
        [1, 2, 0.5],
        [2, 3, 0.6],
        [3, 4, 0.7],
      ],
    },
    league: {
      trainers: [
        {
          region: 'kanto',
          leaderKey: 'Olga',
          names: localizedNames('Lorelei'),
          type: 'water',
          champion: false,
          team: [0, 2],
          power: 0.36,
          grades: { o: [...offense] },
          med: { o: 11 },
          x: [
            [10, [0.2, Infinity]],
            [20, [0.1]],
            [30, [0.5]],
          ],
        },
      ],
      grades: { o: [...offense] },
      med: { o: 11 },
    },
  };
}

function loadScores(jsText) {
  const context = { window: {} };
  vm.runInNewContext(jsText, context);
  assert.ok(context.window.SCORES, 'window.SCORES must be defined');
  return {
    raw: context.window.SCORES,
    scores: JSON.parse(JSON.stringify(context.window.SCORES)),
  };
}

function makeTempDir(t, prefix = 'pokecatch-export-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeStrictSources() {
  let clientSource = miniFixture.clientSource;
  const extraPokemon = [];
  for (let index = 0; index < 620; index += 1) {
    extraPokemon.push({
      id: 10000 + index,
      num: 1 + (index % 721),
      name: `Gen ${index}`,
      key: `gen-${index}`,
      types: [CANONICAL_TYPES[index % CANONICAL_TYPES.length]],
      stats: {
        hp: 50 + (index % 40),
        atk: 60 + (index % 30),
        def: 55 + (index % 20),
        spa: 60 + (index % 25),
        spd: 55 + (index % 15),
        spe: 65 + (index % 35),
      },
      captureRate: 45,
      legendary: false,
      mythical: false,
      learn: [[1, 'tackle']],
    });
  }
  const pokemonEnd = clientSource.indexOf('];\na.EVOLUTIONS=');
  assert.ok(pokemonEnd > 0);
  clientSource = `${clientSource.slice(0, pokemonEnd)},${extraPokemon.map((entry) => JSON.stringify(entry)).join(',')}${clientSource.slice(pokemonEnd)}`;

  const extraMoves = [];
  for (let index = 0; index < 310; index += 1) {
    extraMoves.push(
      `genMove${index}:{name:"Gen Move ${index}",type:"${CANONICAL_TYPES[index % CANONICAL_TYPES.length]}",power:40,acc:100,cat:"phys"}`,
    );
  }
  const movesMarker = 'a.MOVES={';
  const movesStart = clientSource.indexOf(movesMarker) + movesMarker.length;
  assert.ok(movesStart > movesMarker.length);
  clientSource = `${clientSource.slice(0, movesStart)}${extraMoves.join(',')},${clientSource.slice(movesStart)}`;

  const zoneSearchFrom = clientSource.indexOf('a.Mini=');
  const zoneStart = clientSource.indexOf('W=[', zoneSearchFrom);
  const zoneEnd = clientSource.indexOf('],le=[]', zoneStart);
  assert.ok(zoneStart > 0 && zoneEnd > zoneStart);
  const zones = [];
  for (let index = 0; index < 45; index += 1) {
    zones.push(
      `{id:${20000 + index},boss:${10000 + index},hp:8,power:.4,region:"kanto",zone:"Gen Zone ${index}",dex:[1,151],level:100,counter:"ember",burst:"aeroblast"}`,
    );
  }
  clientSource = `${clientSource.slice(0, zoneStart)}W=[${zones.join(',')}${clientSource.slice(zoneEnd)}`;

  return {
    clientSource,
    localeSources: miniFixture.localeSources,
  };
}

function writeSources(dir, sources) {
  const localDir = path.join(dir, 'dev', 'local');
  fs.mkdirSync(localDir, { recursive: true });
  const paths = {
    bundle: path.join(localDir, 'bundle-app.js'),
    locales: {},
  };
  fs.writeFileSync(paths.bundle, sources.clientSource);
  for (const code of CLIENT_PACK_LOCALES) {
    const file = path.join(localDir, `lang-${code}.js`);
    fs.writeFileSync(file, sources.localeSources[code]);
    paths.locales[code] = file;
  }
  return paths;
}

function writeStaticSite(docsDir) {
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(path.join(docsDir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(docsDir, 'styles.css'), 'body {}\n');
  fs.writeFileSync(path.join(docsDir, 'state.js'), '// state\n');
  fs.writeFileSync(path.join(docsDir, 'i18n.js'), '// i18n\n');
  fs.writeFileSync(path.join(docsDir, 'app.js'), '// app\n');
  fs.writeFileSync(path.join(docsDir, 'icon.svg'), '<svg></svg>\n');
  fs.writeFileSync(path.join(docsDir, 'scoring.md'), '# Scoring\n');
  for (const code of LOCALE_CODES) {
    fs.writeFileSync(
      path.join(docsDir, 'locales', `${code}.ui.js`),
      `// locale ui ${code}\n`,
    );
  }
  fs.writeFileSync(
    path.join(docsDir, 'index.html'),
    [
      '<link rel="icon" href="icon.svg">',
      '<link rel="stylesheet" href="styles.css">',
      '<script src="scores.js"></script>',
      '<script src="state.js"></script>',
      '<script src="i18n.js"></script>',
      '<script src="app.js"></script>',
    ].join('\n'),
  );
}

function localDateString(value) {
  const date = value instanceof Date ? value : new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function makeStrictScored(gameData, options = {}) {
  const count = gameData.pokemon.length;
  const grade = () => Array.from({ length: count }, () => 100);
  const details = () => Array.from({ length: count }, () => [0]);
  const bosses = gameData.bosses.map((boss, index) => ({
    id: boss.id,
    mon: index % count,
    region: boss.region,
    hp: 1000,
    bhp: 6000,
    counter: 0,
    burst: -1,
    grades: { o: grade(), d: grade() },
    med: { o: 1, d: 1 },
    x: details(),
  }));
  const biomes = gameData.biomes.map((biome) => ({
    id: biome.id,
    opponents: 10,
    guards: [0],
    grades: { o: grade(), d: grade() },
    med: { o: 1, d: 1 },
    x: details(),
    best: [0, 1, 2],
    teams: [
      [0, 1, 2],
      [3, 4, 5],
    ],
  }));
  const trainers = Array.from({ length: 21 }, (_, index) => ({
    region: gameData.regions[index % gameData.regions.length].key,
    leaderKey: `Leader${index}`,
    names: localizedNames(`Trainer ${index}`),
    type: 'normal',
    champion: index === 20,
    team: [index % count, (index + 1) % count],
    power: 1,
    grades: { o: grade() },
    med: { o: 1 },
    x: details(),
  }));
  const built = localDateString(options.now ?? gameData.meta.generatedAt);
  return {
    scores: {
      bosses: {
        bosses,
        grades: { o: grade(), d: grade() },
        med: { o: 1, d: 1 },
      },
      underground: {
        biomes,
        grades: { o: grade(), d: grade() },
        med: { o: 1, d: 1 },
        teams: {},
      },
      tower: {
        floor: 200,
        opponents: 201,
        grades: { o: grade(), d: grade(), s: grade(), efficiency: grade() },
        costs: grade().map(() => 1),
        med: { o: 1, d: 1, s: 0.5, efficiency: 1 },
        x: details(),
      },
      league: {
        trainers,
        grades: { o: grade() },
        med: { o: 1 },
      },
    },
    meta: {
      built,
      version: pkg.version,
      clientVersion: gameData.meta.clientVersion,
      clientSha: gameData.meta.clientSha,
      packs: gameData.meta.packs,
    },
  };
}

function makeScoringGameData() {
  const chart = makeTypeChart();
  const pokemon = Array.from({ length: 6 }, (_, index) => ({
    id: index + 1,
    dex: index + 1,
    key: `mon-${index + 1}`,
    baseId: index + 1,
    names: localizedNames(`Mon ${index + 1}`),
    types: [index % 2 === 0 ? 'normal' : 'fire'],
    stats: {
      hp: 80 + index * 5,
      atk: 85 + index * 4,
      def: 80 + index * 3,
      spa: 85 + index * 2,
      spd: 80 + index,
      spe: 70 + index * 3,
    },
    rarity: 'rare',
    shinyEligible: false,
    underground: true,
    tower: true,
    region: 'kanto',
    moves: ['tackle', 'ember'],
  }));
  return {
    meta: {
      clientVersion: '1.0.0',
      clientSha: 'client-sha',
      packs: META.packs,
      generatedAt: NOW,
    },
    constants: {
      maxLevel: 100,
      shinyStatBonus: 0.1,
      hpLevelScale: 1.5,
      hpLevelMax: 2.5,
      hpBoost: 1.1,
      enemyHpPerAlly: 0.7,
      rankMax: 5,
      rankStat: 1.15,
      tastes: { CAP: 0.2, DIS0: 0.2, LIN: 0.4, MAX: 25, RAISED: 2 },
      rankCurve: [
        [35, 0],
        [65, 3],
        [85, 6],
        [160, 15],
      ],
      typeChart: chart,
      statusFx: { DOT_TURNS: 5, PARA_TURNS: 3 },
      bossStatus: { HURT: 60, PARA_BLOCK: 0.2 },
      legendZone: { COUNTER: 0.3, RAGE: 8, BURST: 1 },
      underground: {
        TEAM: 3,
        LV0: 30,
        STEP: 0.7,
        OVER: 0.007,
        FLOORS: 500,
        CAMP: 0.17,
        GUARD_EVERY: 10,
        GUARD_MULT: 2,
        GUARD_POOL: 10,
        DEEP_FROM: 200,
        DEEP_OVER: 0.002,
      },
      statusMoveChance: 0.3,
      statusResist: { STEP: 0.6, FLOOR: 0.25, EDGE_LANDS: 6 },
      fullParaChance: 0.25,
      thawChance: 0.2,
      confusionSelfHit: 0.33,
      maxRounds: 200,
      enemyDamage: { trainer: 0.9 },
      singleForms: [],
      teamApart: [],
      gymHpMult: 1.3,
      gymDamage: 1.3,
      gymTeamExp: 0.7,
      elite: { RESIST: { 5: 0.6 } },
    },
    pokemon,
    moves: [
      {
        id: 'tackle',
        names: localizedNames('Tackle'),
        type: 'normal',
        category: 'physical',
        power: 40,
        accuracy: 1,
        status: null,
        statusChance: 0,
      },
      {
        id: 'ember',
        names: localizedNames('Ember'),
        type: 'fire',
        category: 'special',
        power: 40,
        accuracy: 1,
        status: 'burn',
        statusChance: 0.3,
      },
    ],
    bosses: [
      {
        id: 1,
        pokemonId: 1,
        region: 'kanto',
        hpMult: 2,
        counterMoveId: null,
        burstMoveId: null,
      },
    ],
    biomes: [
      {
        id: 'flooded',
        names: localizedNames('Flooded'),
        types: ['normal'],
        guardIds: [1],
      },
    ],
    tower: {
      maxDex: 721,
      bossEvery: 10,
      bossTop: 8,
      size: 3,
      rankMax: 5,
      rankStat: 1.15,
      rankCurve: [
        [35, 0],
        [65, 3],
        [85, 6],
        [160, 15],
      ],
      levelStart: 50,
      levelStep: 1.5,
      levelMax: 100,
    },
    league: [
      {
        region: 'kanto',
        leaderKey: 'Olga',
        names: localizedNames('Lorelei'),
        type: 'fire',
        champion: false,
        team: [1, 2],
        power: 0.36,
      },
    ],
    regions: [
      {
        key: 'kanto',
        names: localizedNames('Kanto'),
        dex: [1, 151],
      },
    ],
  };
}

test('exportScores writes the complete deterministic SCORES payload', () => {
  const gameData = makeSyntheticGameData();
  const scored = makeSyntheticScored();
  const result = exportScores(gameData, scored, META);

  assert.match(result.jsText, /^window\.SCORES = /);
  assert.match(result.jsText, /;\n$/);
  const { raw, scores } = loadScores(result.jsText);
  assert.ok(raw.meta);
  assert.equal(result.jsText, `window.SCORES = ${JSON.stringify(scores)};\n`);

  assert.deepEqual(Object.keys(scores), [
    'meta',
    'constants',
    'types',
    'chart',
    'regions',
    'pokemon',
    'moves',
    'bosses',
    'biomes',
    'tower',
    'league',
  ]);
  assert.equal(Object.hasOwn(scores, 'chasm'), false);
  assert.deepEqual(Object.keys(scores.meta), [
    'built',
    'version',
    'clientVersion',
    'clientSha',
    'packs',
  ]);
  assert.deepEqual(scores.meta, META);
  assert.deepEqual(Object.keys(scores.constants), [
    'gradeK',
    'statusChance',
    'bossTick',
    'teamSize',
    'counterMult',
    'rageHits',
    'burstMult',
    'guardMult',
    'fightsPerGuard',
    'paraBlock',
    'confusionSelfHit',
    'rankStat',
    'fullShinyBonus',
    'tasteCap',
    'tasteDislike',
  ]);
  assert.equal(scores.constants.gradeK, Math.log2(3));
  assert.equal(scores.constants.statusChance, 0.3);
  assert.ok(Math.abs(scores.constants.bossTick - 1 / 60) < 1e-15);
  assert.equal(scores.constants.teamSize, 6);
  assert.equal(scores.constants.counterMult, 0.3);
  assert.equal(scores.constants.rageHits, 8);
  assert.equal(scores.constants.burstMult, 0.75);
  assert.equal(scores.constants.guardMult, 2);
  assert.equal(scores.constants.fightsPerGuard, 10);
  assert.equal(scores.constants.paraBlock, 0.2);
  assert.equal(scores.constants.confusionSelfHit, 0.33);
  assert.equal(scores.constants.tasteCap, 0.2);
  assert.equal(scores.constants.fullShinyBonus, 0.2);
  assert.equal(scores.constants.tasteDislike, 0.2);
  assert.deepEqual(scores.types, CANONICAL_TYPES);
  assert.deepEqual(scores.chart, gameData.constants.typeChart);
  assert.deepEqual(scores.regions, [
    { key: 'kanto', dex: [1, 151] },
  ]);

  assert.equal(scores.pokemon.length, 3);
  assert.deepEqual(Object.keys(scores.pokemon[0]), [
    'id',
    'dex',
    'types',
    'rarity',
    'shiny',
    'mega',
    'region',
    'stats',
    'hp',
    'hp5',
    'mv',
  ]);
  assert.equal(scores.pokemon[0].shiny, true);
  assert.deepEqual(scores.pokemon[0].stats, {
    hp: 180,
    atk: 115,
    def: 85,
    spa: 105,
    spd: 105,
    spe: 185,
  });
  assert.equal(scores.pokemon[0].hp, 180, 'baseline HP uses ordinary stats');
  assert.equal(scores.pokemon[2].hp, 198, 'non-shiny effective HP matches neutral HP');
  assert.equal(
    scores.pokemon[0].hp5,
    434,
    'rank-5 effective HP applies the candidate shiny bonus',
  );
  assert.equal(
    scores.pokemon[2].hp5,
    Math.floor(198 * (1.15 ** 5)),
    'rank-5 effective HP matches neutral HP for non-shiny candidates',
  );
  assert.deepEqual(scores.pokemon[0].mv, [0, 1]);
  assert.deepEqual(scores.pokemon[2].mv, [0, 2]);

  assert.equal(scores.moves.length, 3);
  assert.deepEqual(Object.keys(scores.moves[0]), [
    'id',
    'type',
    'category',
    'power',
    'accuracy',
    'status',
    'statusChance',
  ]);

  assert.equal(scores.bosses.length, 1);
  assert.deepEqual(Object.keys(scores.bosses[0]), [
    'mon',
    'region',
    'hp',
    'bhp',
    'counter',
    'burst',
    'o',
    'd',
    'med',
    'x',
  ]);
  assert.equal(scores.bosses[0].mon, 0);
  assert.equal(scores.bosses[0].hp, 500);
  assert.equal(scores.bosses[0].bhp, 3000);
  assert.deepEqual(scores.bosses[0].o, [100, 150, 50]);
  assert.deepEqual(scores.bosses[0].d, [200, 100, 0]);
  assert.deepEqual(scores.bosses[0].x[0], [
    0,
    null,
    [1, 2],
    null,
    { nested: [null, 3] },
  ]);

  assert.equal(scores.biomes.length, 1);
  assert.deepEqual(Object.keys(scores.biomes[0]), [
    'id',
    'types',
    'guards',
    'opponents',
    'o',
    'd',
    'med',
    'x',
    'best',
    'teams',
  ]);
  assert.deepEqual(scores.biomes[0].types, ['water', 'grass', 'electric']);
  assert.deepEqual(scores.biomes[0].guards, [2]);
  assert.equal(scores.biomes[0].opponents, 2);
  assert.deepEqual(scores.biomes[0].best, [0, 1, 2]);
  assert.deepEqual(scores.biomes[0].teams, [
    [0, 1, 2],
    [0, 1],
  ]);

  assert.deepEqual(scores.tower.efficiency, [200, 100, 50]);
  assert.deepEqual(scores.tower.costs, [0, 1, 2]);
  assert.equal(scores.tower.floor, 200);
  assert.equal(scores.tower.opponents, 3);
  assert.deepEqual(scores.tower.s, [75, 125, 175]);

  assert.equal(scores.league.length, 1);
  assert.deepEqual(Object.keys(scores.league[0]), [
    'region',
    'type',
    'champion',
    'team',
    'o',
    'med',
    'x',
  ]);
  assert.deepEqual(scores.league[0].team, [0, 2]);
  assert.deepEqual(scores.league[0].x[0], [10, [0.2, null]]);

  assert.deepEqual(Object.keys(result.locales).sort(), [...LOCALE_CODES].sort());
  for (const code of LOCALE_CODES) {
    assert.equal(result.locales[code].code, code);
    assert.equal(result.locales[code].names.pokemon[0], `Pikachu (${code})`);
    assert.equal(result.locales[code].names.moves[0], `Tackle (${code})`);
    assert.equal(result.locales[code].names.biomes.flooded, `Flooded (${code})`);
    assert.equal(result.locales[code].names.trainers[0], `Lorelei (${code})`);
    assert.equal(result.locales[code].names.regions.kanto, `Kanto (${code})`);
  }

  assert.ok(!result.jsText.includes('NaN'));
  assert.ok(!result.jsText.includes('Infinity'));
  const gradeArrays = [
    ...scores.bosses.flatMap((boss) => [boss.o, boss.d]),
    ...scores.biomes.flatMap((biome) => [biome.o, biome.d]),
    scores.tower.o,
    scores.tower.d,
    scores.tower.s,
    ...scores.league.map((trainer) => trainer.o),
  ];
  for (const grades of gradeArrays) {
    assert.equal(grades.length, 3);
    for (const grade of grades) {
      assert.ok(Number.isFinite(grade) && grade >= 0 && grade <= 200);
    }
  }
});

test('exportScores preserves boolean mega flags', () => {
  const gameData = makeSyntheticGameData();
  gameData.pokemon[0].mega = false;
  gameData.pokemon[1].mega = false;
  gameData.pokemon[2].mega = true;
  const { scores } = loadScores(exportScores(gameData, makeSyntheticScored(), META).jsText);
  assert.deepEqual(scores.pokemon.map((entry) => entry.mega), [false, false, true]);
});

test('exportScores is byte-identical across repeated runs and uses supplied meta', () => {
  const gameData = makeSyntheticGameData();
  const scored = makeSyntheticScored();
  const customMeta = { ...META, built: '2025-01-02', version: '9.8.7' };
  const first = exportScores(gameData, scored, customMeta);
  const second = exportScores(
    structuredClone(gameData),
    structuredClone(scored),
    structuredClone(customMeta),
  );
  assert.equal(first.jsText, second.jsText);
  assert.equal(loadScores(first.jsText).scores.meta.built, '2025-01-02');
  assert.equal(loadScores(first.jsText).scores.meta.version, '9.8.7');
});

test('exportScores rounds final grades to one decimal after validation', () => {
  const gameData = makeSyntheticGameData();
  const scored = makeSyntheticScored();
  scored.bosses.bosses[0].grades.o = [100.04, 150.06, 50.08];
  scored.bosses.bosses[0].grades.d = [199.94, 0.04, 88.88];
  scored.underground.biomes[0].grades.o = [1.26, 2.34, 3.46];
  scored.tower.grades.o = [10.06, 20.16, 30.26];
  scored.league.trainers[0].grades.o = [40.04, 50.06, 60.08];

  const { scores } = loadScores(exportScores(gameData, scored, META).jsText);
  assert.deepEqual(scores.bosses[0].o, [100, 150.1, 50.1]);
  assert.deepEqual(scores.bosses[0].d, [199.9, 0, 88.9]);
  assert.deepEqual(scores.biomes[0].o, [1.3, 2.3, 3.5]);
  assert.deepEqual(scores.tower.o, [10.1, 20.2, 30.3]);
  assert.deepEqual(scores.league[0].o, [40, 50.1, 60.1]);

  const outOfRangeBeforeRounding = makeSyntheticScored();
  outOfRangeBeforeRounding.tower.grades.s[2] = 200.04;
  assert.throws(
    () => exportScores(gameData, outOfRangeBeforeRounding, META),
    /grade|200/i,
  );
});

test('exportScores rounds score details to four significant digits and keeps exact fields', () => {
  const gameData = makeSyntheticGameData();
  gameData.pokemon[0].id = 64901;
  gameData.pokemon[0].dex = 64901;
  gameData.pokemon[0].stats = {
    hp: 12345,
    atk: 6789,
    def: 4321,
    spa: 9876,
    spd: 5555,
    spe: 6490,
  };

  const scored = makeSyntheticScored();
  scored.bosses.bosses[0].mon = 2;
  scored.bosses.bosses[0].counter = 2;
  scored.bosses.bosses[0].burst = 1;
  scored.bosses.bosses[0].hp = 500.123456;
  scored.bosses.bosses[0].bhp = 3000.987654;
  scored.bosses.bosses[0].med = { o: 1234.5678, d: 0.000123456789 };
  scored.bosses.bosses[0].x = [
    [1.23456789, 12345.6789, 99999, 0.000123456789, Infinity, NaN, -Infinity, { nested: 987.654321 }],
    [42],
    [3000],
  ];
  scored.underground.biomes[0].opponents = 12345;
  scored.underground.biomes[0].guards = [2];
  scored.underground.biomes[0].best = [0, 2, 1];
  scored.underground.biomes[0].teams = [
    [0, 1, 2],
    [2, 1],
  ];
  scored.underground.biomes[0].med = { o: 2.345678, d: 3.456789 };
  scored.underground.biomes[0].x = [
    [4.567891, Infinity],
    [5],
    [6],
  ];
  scored.tower.opponents = 23456;
  scored.tower.med = { o: 5.678912, d: 6.789123, s: 0.1234567, efficiency: 1.23456 };
  scored.tower.x = [
    [7.891234, NaN],
    [],
    [],
  ];
  scored.league.trainers[0].team = [2, 0];
  scored.league.trainers[0].med = { o: 8.912345 };
  scored.league.trainers[0].x = [
    [9.123456, [0.987654321]],
    [],
    [],
  ];

  const first = exportScores(gameData, scored, META);
  const second = exportScores(
    structuredClone(gameData),
    structuredClone(scored),
    META,
  );
  assert.equal(first.jsText, second.jsText);
  assert.ok(!first.jsText.includes('NaN'));
  assert.ok(!first.jsText.includes('Infinity'));

  const { scores } = loadScores(first.jsText);
  assert.deepEqual(validateScores(scores), { warnings: [] });
  assert.equal(scores.pokemon[0].id, 64901);
  assert.equal(scores.pokemon[0].dex, 64901);
  assert.deepEqual(scores.pokemon[0].mv, [0, 1]);
  assert.deepEqual(scores.pokemon[0].stats, {
    hp: 24800,
    atk: 13583,
    def: 8647,
    spa: 19757,
    spd: 11115,
    spe: 12985,
  });
  assert.equal(scores.pokemon[0].hp, 24800);

  assert.equal(scores.bosses[0].mon, 2);
  assert.equal(scores.bosses[0].counter, 2);
  assert.equal(scores.bosses[0].burst, 1);
  assert.equal(scores.bosses[0].hp, 500.1);
  assert.equal(scores.bosses[0].bhp, 3001);
  assert.deepEqual(scores.bosses[0].med, { o: 1235, d: 0.0001235 });
  assert.deepEqual(scores.bosses[0].x[0], [
    1.235,
    12350,
    99999,
    0.0001235,
    null,
    null,
    null,
    { nested: 987.7 },
  ]);
  assert.equal(scores.bosses[0].x[1][0], 42);
  assert.equal(scores.bosses[0].x[2][0], 3000);

  assert.equal(scores.biomes[0].opponents, 12345);
  assert.deepEqual(scores.biomes[0].guards, [2]);
  assert.deepEqual(scores.biomes[0].best, [0, 2, 1]);
  assert.deepEqual(scores.biomes[0].teams, [
    [0, 1, 2],
    [2, 1],
  ]);
  assert.deepEqual(scores.biomes[0].med, { o: 2.346, d: 3.457 });
  assert.deepEqual(scores.biomes[0].x[0], [4.568, null]);

  assert.equal(scores.tower.opponents, 23456);
  assert.deepEqual(scores.tower.med, { o: 5.679, d: 6.789, s: 0.1235, efficiency: 1.235 });
  assert.deepEqual(scores.tower.x[0], [7.891, null]);

  assert.deepEqual(scores.league[0].team, [2, 0]);
  assert.deepEqual(scores.league[0].med, { o: 8.912 });
  assert.deepEqual(scores.league[0].x[0], [9.123, [0.9877]]);
});

test('exportScores derives display constants from GameData overrides', () => {
  const gameData = makeSyntheticGameData();
  gameData.constants = {
    ...gameData.constants,
    teamSize: 4,
    statusMoveChance: 0.4,
    bossStatus: { HURT: 30, PARA_BLOCK: 0.1 },
    legendZone: { COUNTER: 0.5, RAGE: 12, BURST: 2 },
    underground: { GUARD_MULT: 3, GUARD_EVERY: 5 },
    confusionSelfHit: 0.25,
  };
  const { scores } = loadScores(exportScores(gameData, makeSyntheticScored(), META).jsText);
  assert.equal(scores.constants.statusChance, 0.4);
  assert.ok(Math.abs(scores.constants.bossTick - 1 / 30) < 1e-15);
  assert.equal(scores.constants.teamSize, 4);
  assert.equal(scores.constants.counterMult, 0.5);
  assert.equal(scores.constants.rageHits, 12);
  assert.ok(Math.abs(scores.constants.burstMult - ((4 / 12) * 2)) < 1e-15);
  assert.equal(scores.constants.guardMult, 3);
  assert.equal(scores.constants.fightsPerGuard, 5);
  assert.equal(scores.constants.paraBlock, 0.1);
  assert.equal(scores.constants.confusionSelfHit, 0.25);
});

test('exportScores rejects non-finite, out-of-range, or wrong-length final grades', () => {
  const gameData = makeSyntheticGameData();
  const badFinite = makeSyntheticScored();
  badFinite.bosses.bosses[0].grades.o[1] = Infinity;
  assert.throws(
    () => exportScores(gameData, badFinite, META),
    /grade.*finite|Invalid final grade/i,
  );

  const badNan = makeSyntheticScored();
  badNan.underground.biomes[0].grades.d[0] = NaN;
  assert.throws(() => exportScores(gameData, badNan, META), /grade/i);

  const badRange = makeSyntheticScored();
  badRange.tower.grades.s[2] = 201;
  assert.throws(() => exportScores(gameData, badRange, META), /grade|200/i);

  const badLength = makeSyntheticScored();
  badLength.league.trainers[0].grades.o = [100, 100];
  assert.throws(() => exportScores(gameData, badLength, META), /length/i);
});

test('buildScored runs every scorer with deterministic meta and underground overrides', () => {
  const gameData = makeScoringGameData();
  const options = {
    now: NOW,
    searchRuns: 1,
    finalRuns: 0,
    poolTop: 6,
    poolSpecialists: 0,
    poolScoreTop: 6,
    assignTop: 1,
    finalCandidates: 1,
    seed: 1,
  };
  const first = buildScored(gameData, options);
  const second = buildScored(structuredClone(gameData), options);

  assert.deepEqual(Object.keys(first), ['scores', 'meta']);
  assert.deepEqual(Object.keys(first.scores), [
    'bosses',
    'underground',
    'tower',
    'league',
    'tastes',
  ]);
  assert.deepEqual(first.meta, {
    built: BUILT,
    version: pkg.version,
    clientVersion: '1.0.0',
    clientSha: 'client-sha',
    packs: META.packs,
  });
  assert.equal(first.scores.bosses.bosses.length, 1);
  assert.equal(first.scores.underground.biomes.length, 1);
  assert.deepEqual(first.scores.underground.biomes[0].teams, [
    [1, 3, 5],
    [0, 2, 4],
  ]);
  assert.equal(first.scores.tower.opponents, 6);
  assert.equal(first.scores.league.trainers.length, 1);
  const { SCORES } = exportScores(gameData, first.scores, first.meta);
  assert.equal(SCORES.constants.rankStat, gameData.constants.rankStat);
  assert.equal(first.scores.tastes.length, gameData.pokemon.length);
  for (const { taste } of SCORES.pokemon) {
    assert.deepEqual(Object.keys(taste), ['up', 'down', 'deltas', 'gaps', 'overall', 'bestByMode']);
    assert.ok(TASTE_STATS.includes(taste.up) && TASTE_STATS.includes(taste.down));
    assert.notEqual(taste.up, taste.down);
    assert.deepEqual(Object.keys(taste.deltas), ['bosses', 'biomes', 'tower', 'league']);
    assert.ok(Object.values(taste.deltas).every(Number.isFinite));
    assert.deepEqual(Object.keys(taste.gaps), Object.keys(taste.deltas));
    assert.ok(Object.values(taste.gaps).every((gap) => Number.isFinite(gap) && gap <= 0));
    assert.deepEqual(Object.keys(taste.bestByMode), Object.keys(taste.deltas));
    assert.ok(Number.isFinite(taste.overall));
  }
  assert.ok(SCORES.pokemon.every(({ hp5 }) => Number.isFinite(hp5) && hp5 >= 0));
  assert.equal(Object.hasOwn(SCORES, 'full'), false);
  assert.deepEqual(validateScores(SCORES), { warnings: [] });
  assert.deepEqual(first, second);
});

test('tastes use shiny R5 medians in all modes, including League', () => {
  const gameData = makeScoringGameData();
  gameData.constants.shinyDex = { ON: true, MAX: 0.2, STEPS: 10 };
  gameData.pokemon[0].shinyEligible = true;
  gameData.pokemon[0].rarity = 'legendary';
  gameData.pokemon[1].shinyEligible = true;
  const options = { searchRuns: 1, finalRuns: 0, poolTop: 6 };
  const { scores } = buildScored(gameData, options);
  const rules = createRules(gameData);
  const candidates = gameData.pokemon.map((pokemon) => ({
    ...pokemon, rank: 5, shiny: pokemon.shinyEligible,
  }));
  const flavored = candidates.map((pokemon, index) => ({ ...pokemon, taste: scores.tastes[index] }));
  const biome = gameData.biomes[0];

  const neutral = { candidates, gradesOnly: true };
  const neutralBoss = scoreBosses(gameData, rules, neutral);
  const neutralTower = scoreTower(gameData, rules, { ...neutral, floor: 200 });
  const neutralBiome = evaluateBiomeScoring(gameData, rules, biome, neutral).normalized;
  const neutralLeague = scoreLeague(gameData, rules, neutral);
  const withTaste = { ...neutral, candidates: flavored };
  const comparisons = {
    bosses: [neutralBoss.grades, scoreBosses(gameData, rules, {
      ...withTaste, referenceMedians: neutralBoss.bosses.map((boss) => boss.med),
    }).grades],
    tower: [neutralTower.grades, scoreTower(gameData, rules, { ...withTaste, floor: 200, referenceMedians: neutralTower.med }).grades],
    biomes: [neutralBiome, evaluateBiomeScoring(gameData, rules, biome, { ...withTaste, referenceMedians: neutralBiome.med }).normalized],
    league: [neutralLeague.grades, scoreLeague(gameData, rules, {
      ...withTaste, referenceMedians: neutralLeague.trainers.map((trainer) => trainer.med),
    }).grades],
  };
  const context = createTasteContext(gameData, rules);
  assert.equal(context.floor, 200);
  assert.deepEqual(context.towerMedian, neutralTower.med);
  const grid = TASTE_STATS.flatMap((up) => TASTE_STATS.filter((down) => down !== up)
    .map((down) => ({ up, down, scores: evaluateTaste(gameData, rules, context, { up, down }) })));
  scores.tastes.forEach(({ deltas, gaps, overall, bestByMode }, index) => {
    for (const [mode, [before, after]] of Object.entries(comparisons)) {
      const gain = scoreFromGrades(after, index) - scoreFromGrades(before, index);
      assert.ok(Math.abs(deltas[mode] - gain) < 1e-10, mode);
      const best = Math.max(...grid.map((pair) => pair.scores[mode][index]));
      const { up, down, delta } = bestByMode[mode];
      const winner = grid.find((pair) => pair.up === up && pair.down === down);
      assert.equal(winner.scores[mode][index], best);
      assert.ok(Math.abs(delta - (best - scoreFromGrades(before, index))) < 1e-10, mode);
      const gap = scoreFromGrades(after, index) - best;
      assert.ok(Math.abs(gaps[mode] - gap) < 1e-10, mode);
    }
    const weighted = (2 * deltas.bosses + 2 * deltas.biomes + deltas.tower + deltas.league) / 6;
    assert.ok(Math.abs(overall - weighted) < 1e-10);
  });
  assert.deepEqual(scores.bosses, scoreBosses(gameData, rules, { candidates: flavored }));
  const { o, d } = evaluateBiomeScoring(gameData, rules, biome, { candidates: flavored }).normalized;
  assert.deepEqual(scores.underground.grades, { o, d });
  assert.deepEqual(scores.tower, scoreTower(gameData, rules, { candidates: flavored, floor: 200 }));
  assert.deepEqual(scores.league, scoreLeague(gameData, rules, { candidates: flavored }));
});

test('universal tastes omit the League gain when there are no League trainers', () => {
  const gameData = makeScoringGameData();
  gameData.league = [];
  const { scores, meta } = buildScored(gameData, { searchRuns: 1, finalRuns: 0, poolTop: 6 });
  const { SCORES } = exportScores(gameData, scores, meta);
  for (const { taste } of SCORES.pokemon) {
    assert.deepEqual(Object.keys(taste.deltas), ['bosses', 'biomes', 'tower']);
    assert.deepEqual(Object.keys(taste.gaps), Object.keys(taste.deltas));
    assert.deepEqual(Object.keys(taste.bestByMode), Object.keys(taste.deltas));
  }
  for (const { deltas, overall } of scores.tastes) {
    assert.ok(Math.abs(overall - (2 * deltas.bosses + 2 * deltas.biomes + deltas.tower) / 5) < 1e-10);
  }
  assert.deepEqual(validateScores(SCORES), { warnings: [] });
});

test('full-build scores are the sole board and split into one set of assets', (t) => {
  const gameData = makeScoringGameData();
  const built = buildScored(gameData, {
    now: NOW,
    searchRuns: 1,
    finalRuns: 0,
    poolTop: 6,
    poolSpecialists: 0,
    poolScoreTop: 6,
    assignTop: 1,
    finalCandidates: 1,
    seed: 1,
  });
  const { SCORES } = exportScores(gameData, built.scores, built.meta);
  assert.equal(Object.hasOwn(SCORES, 'full'), false);
  assert.equal(SCORES.tower.floor, 200);
  assert.equal(SCORES.bosses[0].o.length, SCORES.pokemon.length);
  assert.deepEqual(validateScores(SCORES), { warnings: [] });

  const assets = createScoreAssets(SCORES, makeLocaleAssets(SCORES));
  const core = loadScores(assets.jsText).scores;
  assert.equal(core.full, undefined);
  assert.equal(core.moves, undefined);
  assert.equal(core.bosses[0].o, undefined);
  assert.equal(core.league[0].o, undefined);
  assert.equal(Object.keys(core.assets).some((key) => key.startsWith('full')), false);
  assert.equal(core.fullMatchups, undefined);
  assert.throws(() => createScoreAssets({ ...SCORES, full: SCORES }), /single|one board/i);
  assert.ok(assets.files.has('matchups/bosses-' + core.matchups.bosses + '.js'));
  assert.ok(assets.files.has('scores/bosses-' + core.assets.bosses + '.js'));
  assert.ok(assets.files.has('scores/moves-' + core.assets.moves + '.js'));
  assert.deepEqual(core.aggregates.bosses.o, SCORES.bosses[0].o);

  const dir = makeTempDir(t);
  const out = path.join(dir, 'scores.js');
  writeScoreAssets(out, assets);
  assert.deepEqual(readScoreBundle(out).scores, SCORES);

  const badTaste = structuredClone(SCORES);
  badTaste.pokemon[0].taste.up = badTaste.pokemon[0].taste.down;
  assert.throws(() => validateScores(badTaste), /taste.*distinct/i);

  const missingGain = structuredClone(SCORES);
  delete missingGain.pokemon[0].taste.deltas.league;
  assert.throws(() => validateScores(missingGain), /taste\.deltas\.league/i);

  for (const [mutate, message] of [
    [(taste) => { delete taste.gaps; }, /taste\.gaps/i],
    [(taste) => { delete taste.overall; }, /taste\.overall/i],
    [(taste) => { delete taste.gaps; delete taste.overall; }, /taste\.gaps/i],
    [(taste) => { delete taste.gaps.league; }, /taste\.gaps\.league/i],
    [(taste) => { taste.gaps.other = 0; }, /taste\.gaps/i],
    [(taste) => { taste.gaps.tower = 0.01; }, /taste\.gaps\.tower/i],
    [(taste) => { taste.gaps.tower = -Infinity; }, /taste\.gaps\.tower/i],
    [(taste) => { taste.overall = NaN; }, /taste\.overall/i],
    [(taste) => { delete taste.bestByMode; }, /taste\.bestByMode/i],
    [(taste) => { delete taste.bestByMode.tower; }, /taste\.bestByMode\.tower/i],
    [(taste) => { taste.bestByMode.extra = {}; }, /taste\.bestByMode/i],
    [(taste) => { taste.bestByMode.tower.up = taste.bestByMode.tower.down; }, /tower.*distinct/i],
    [(taste) => { taste.bestByMode.tower.down = 'hp'; }, /tower.*distinct/i],
    [(taste) => { taste.bestByMode.tower.delta = NaN; }, /tower\.delta/i],
    [(taste) => { taste.bestByMode.tower.delta = taste.deltas.tower - 1; }, /tower\.delta/i],
    [(taste) => { taste.strengthRank = 1; }, /taste.*unexpected/i],
  ]) {
    const malformed = structuredClone(SCORES);
    mutate(malformed.pokemon[0].taste);
    assert.throws(() => validateScores(malformed), message);
  }

  const comparison = structuredClone(SCORES);
  const { taste } = comparison.pokemon[0];
  taste.deltas.tower = 2.322;
  taste.gaps.tower = -0.7214;
  taste.bestByMode.tower = { up: taste.down, down: taste.up, delta: 3.043 };
  assert.doesNotThrow(() => validateScores(comparison));
  taste.bestByMode.tower.delta = 5;
  assert.throws(() => validateScores(comparison), /bestByMode\.tower.*inconsistent/i);
  const gain = -4.9505;
  const best = 5.0645;
  [taste.deltas.tower, taste.bestByMode.tower.delta, taste.gaps.tower] = sanitizeDetail([gain, best, gain - best]);
  assert.doesNotThrow(() => validateScores(comparison));

  const legacy = structuredClone(SCORES);
  legacy.pokemon.forEach(({ taste }) => { delete taste.bestByMode; });
  assert.doesNotThrow(() => validateScores(legacy));
  legacy.pokemon.forEach(({ taste }) => {
    delete taste.gaps;
    delete taste.overall;
  });
  legacy.pokemon[0].taste.strengthRank = 1;
  assert.deepEqual(validateScores(legacy), { warnings: [] });
  legacy.pokemon[0].taste.strengthRank = SCORES.pokemon.length + 1;
  assert.throws(() => validateScores(legacy), /taste\.strengthRank/i);
  delete legacy.pokemon[0].taste.strengthRank;
  legacy.full = { bosses: legacy.bosses, biomes: legacy.biomes, tower: legacy.tower, league: legacy.league };
  legacy.full.tastes = legacy.pokemon.map(({ taste }) => ({ boosts: { [taste.up]: 0.2 }, down: taste.down, delta: 1 }));
  legacy.full.tastes[0] = { ups: ['spa', 'spe'], down: 'atk', delta: 10.29 };
  legacy.pokemon.forEach(({ taste }) => {
    delete taste.deltas;
    taste.delta = 1;
  });
  assert.deepEqual(validateScores(legacy), { warnings: [] });
  assert.throws(() => validateScores({ ...SCORES, full: legacy.full }), /full.tastes.*recommendations/i);

  const badGrades = structuredClone(SCORES);
  badGrades.tower.o.pop();
  assert.throws(() => validateScores(badGrades), /tower\.o|length/i);
});

test('validateScores accepts a complete fixture and warns only for an empty roster', () => {
  const { scores } = loadScores(
    exportScores(makeSyntheticGameData(), makeSyntheticScored(), META).jsText,
  );
  assert.deepEqual(validateScores(scores), { warnings: [] });
  assert.throws(
    () => validateScores(scores, { strict: true }),
    /600|roster|Pokemon/i,
  );

  const empty = structuredClone(scores);
  empty.pokemon = [];
  empty.bosses = [];
  empty.biomes = [];
  empty.tower.o = [];
  empty.tower.d = [];
  empty.tower.s = [];
  empty.tower.efficiency = [];
  empty.tower.costs = [];
  empty.tower.x = [];
  empty.league = [];
  assert.deepEqual(validateScores(empty), { warnings: ['Pokemon roster is empty'] });
});

test('validateScores rejects duplicate identifiers in strict mode', () => {
  const { scores } = loadScores(
    exportScores(makeSyntheticGameData(), makeSyntheticScored(), META).jsText,
  );
  const duplicatePokemon = structuredClone(scores);
  duplicatePokemon.pokemon[1].id = duplicatePokemon.pokemon[0].id;
  assert.throws(
    () => validateScores(duplicatePokemon, { strict: true }),
    /Duplicate pokemon id/i,
  );

  const duplicateMove = structuredClone(scores);
  duplicateMove.moves[1].id = duplicateMove.moves[0].id;
  assert.throws(
    () => validateScores(duplicateMove, { strict: true }),
    /Duplicate move id/i,
  );

  const duplicateRegion = structuredClone(scores);
  duplicateRegion.regions.push(structuredClone(duplicateRegion.regions[0]));
  assert.throws(
    () => validateScores(duplicateRegion, { strict: true }),
    /Duplicate region/i,
  );

  const duplicateBiome = structuredClone(scores);
  duplicateBiome.biomes[0].id = 'flooded';
  duplicateBiome.biomes.push({
    ...structuredClone(duplicateBiome.biomes[0]),
    id: 'flooded',
  });
  assert.throws(
    () => validateScores(duplicateBiome, { strict: true }),
    /Duplicate biome id/i,
  );
});

test('validateScores rejects dangling indices and references in strict mode', () => {
  const { scores } = loadScores(
    exportScores(makeSyntheticGameData(), makeSyntheticScored(), META).jsText,
  );
  const mutations = [
    [(value) => { value.pokemon[0].mv[0] = 99; }, /move index|Invalid move/i],
    [(value) => { value.pokemon[0].region = 'missing'; }, /region/i],
    [(value) => { value.bosses[0].mon = 99; }, /boss.*mon|mon index/i],
    [(value) => { value.bosses[0].counter = 99; }, /counter/i],
    [(value) => { value.bosses[0].burst = -2; }, /burst/i],
    [(value) => { value.biomes[0].guards = [99]; }, /biome.*guard|guard.*index/i],
    [(value) => { value.biomes[0].best = [99]; }, /biome.*best|best.*index/i],
    [(value) => { value.biomes[0].teams = [[0, 99, 2]]; }, /biome.*team|team.*index/i],
    [(value) => { value.league[0].team = [99]; }, /league.*team|team.*index/i],
    [(value) => { value.moves[0].type = 'unknown'; }, /type/i],
    [(value) => { value.chart.normal.unknown = 2; }, /type chart/i],
  ];
  for (const [mutate, expected] of mutations) {
    const broken = structuredClone(scores);
    mutate(broken);
    assert.throws(() => validateScores(broken, { strict: true }), expected);
  }
});

test('validateLocaleNames rejects missing or mismatched localized names', () => {
  const { SCORES } = exportScores(makeSyntheticGameData(), makeSyntheticScored(), META);
  const locales = makeLocaleAssets(SCORES);
  assert.deepEqual(validateLocaleNames(locales, SCORES), { warnings: [] });

  const mutations = [
    (value) => { value.en.names.pokemon[0] = ''; },
    (value) => { value['zh-Hant'].names.moves.pop(); },
    (value) => { value['zh-Hans'].names.biomes.flooded = ''; },
    (value) => { value['zh-Hant'].names.trainers[0] = ''; },
    (value) => { value.en.names.regions.kanto = ''; },
    (value) => { delete value.en; },
    (value) => { value['zh-Hans'].code = 'zh-CN'; },
  ];
  for (const mutate of mutations) {
    const broken = structuredClone(locales);
    mutate(broken);
    assert.throws(
      () => validateLocaleNames(broken, SCORES),
      /locale|names|length|Missing|mismatch/i,
    );
  }
});

test('validateScores rejects invalid effective HP in strict mode', () => {
  const { scores } = loadScores(
    exportScores(makeSyntheticGameData(), makeSyntheticScored(), META).jsText,
  );
  for (const invalid of [-1, Number.NaN, '198', null]) {
    const broken = structuredClone(scores);
    broken.pokemon[0].hp = invalid;
    assert.throws(
      () => validateScores(broken, { strict: true }),
      /pokemon.*hp|Invalid pokemon/i,
    );
  }
  const missing = structuredClone(scores);
  delete missing.pokemon[0].hp;
  assert.throws(
    () => validateScores(missing, { strict: true }),
    /Missing pokemon.*hp/i,
  );
});

test('validateScores rejects wrong grade/detail lengths and invalid grade values', () => {
  const { scores } = loadScores(
    exportScores(makeSyntheticGameData(), makeSyntheticScored(), META).jsText,
  );
  const lengthMutations = [
    (value) => { value.bosses[0].o = [100, 100]; },
    (value) => { value.biomes[0].d = [100, 100]; },
    (value) => { value.tower.s = [100, 100]; },
    (value) => { value.tower.efficiency = [100, 100]; },
    (value) => { value.tower.costs = [0, 1]; },
    (value) => { value.league[0].o = [100, 100]; },
    (value) => { value.bosses[0].x = []; },
    (value) => { value.biomes[0].x = []; },
    (value) => { value.tower.x = []; },
    (value) => { value.league[0].x = []; },
  ];
  for (const mutate of lengthMutations) {
    const broken = structuredClone(scores);
    mutate(broken);
    assert.throws(
      () => validateScores(broken, { strict: true }),
      /length|expected 3/i,
    );
  }

  const missingFloor = structuredClone(scores);
  delete missingFloor.tower.floor;
  assert.throws(() => validateScores(missingFloor), /tower\.floor/);
  for (const floor of [-1, 0, 100.5, null]) {
    const invalidFloor = structuredClone(scores);
    invalidFloor.tower.floor = floor;
    assert.throws(() => validateScores(invalidFloor), /tower\.floor/);
  }
  const invalidCost = structuredClone(scores);
  invalidCost.tower.costs[1] = -1;
  assert.throws(() => validateScores(invalidCost), /tower\.costs/);
  for (const invalid of [Number.NaN, Infinity, -1, 201]) {
    const broken = structuredClone(scores);
    broken.tower.o[1] = invalid;
    assert.throws(
      () => validateScores(broken, { strict: true }),
      /grade|finite|0.*200/i,
    );
  }
});

test('validateScores strict accepts a production-scale fixture', () => {
  const gameData = createGameData({ ...makeStrictSources(), now: NOW });
  const scored = makeStrictScored(gameData, { now: NOW });
  const { scores } = loadScores(
    exportScores(gameData, scored.scores, scored.meta).jsText,
  );
  assert.deepEqual(validateScores(scores, { strict: true }), { warnings: [] });
  assert.ok(scores.pokemon.length > 600);
  assert.ok(scores.moves.length > 300);
  assert.ok(scores.bosses.length > 40);
  assert.equal(scores.biomes.length, 6);
  assert.ok(scores.tower.opponents > 200);
  assert.ok(scores.league.length > 20);
});

test('runUpdate writes atomically and check detects drift without overwriting', (t) => {
  const dir = makeTempDir(t);
  const sources = makeStrictSources();
  const paths = writeSources(dir, sources);
  const out = path.join(dir, 'docs', 'scores.js');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const builder = (gameData, options = {}) => makeStrictScored(gameData, options);
  const laterNow = '2027-02-03T04:05:06.000Z';

  const written = runUpdate({
    ...paths,
    out,
    now: NOW,
    buildScored: builder,
  });
  assert.equal(written.wrote, true);
  assert.equal(written.outputPath, path.resolve(out));
  assert.match(written.jsText, /^window\.SCORES = /);
  assert.equal(loadScores(written.jsText).scores.meta.built, BUILT);
  assert.deepEqual(loadScores(written.jsText).scores.market, {
    rushThreshold: 0.9, goldenHours: ['2027-01-01T07'],
  });
  assert.equal(fs.readFileSync(out, 'utf8'), written.jsText);
  assert.deepEqual(fs.readdirSync(path.dirname(out)).sort(), ['locales', 'matchups', 'scores', 'scores.js']);
  const detailPath = new URL(
    'matchups/bosses-' + loadScores(written.jsText).scores.matchups.bosses + '.js',
    require('node:url').pathToFileURL(out),
  );
  const detailText = fs.readFileSync(detailPath, 'utf8');
  fs.writeFileSync(detailPath, detailText + '// drift\n');
  assert.throws(
    () => runUpdate({ ...paths, out, check: true, buildScored: builder }),
    /differ.*bosses-/i,
  );
  fs.writeFileSync(detailPath, detailText);

  const clean = runUpdate({
    ...paths,
    out,
    now: laterNow,
    check: true,
    buildScored: builder,
  });
  assert.equal(clean.wrote, false);
  assert.equal(clean.jsText, written.jsText);
  assert.equal(fs.readFileSync(out, 'utf8'), written.jsText);
  assert.deepEqual(fs.readdirSync(path.dirname(out)).sort(), ['locales', 'matchups', 'scores', 'scores.js']);

  fs.appendFileSync(paths.bundle, '\n');
  assert.throws(
    () => runUpdate({
      ...paths,
      out,
      now: laterNow,
      check: true,
      buildScored: builder,
    }),
    /differ|mismatch|out of date/i,
  );
  assert.equal(fs.readFileSync(out, 'utf8'), written.jsText);
  fs.writeFileSync(paths.bundle, sources.clientSource);

  const changed = written.jsText.replace('"o":[100', '"o":[99');
  assert.notEqual(changed, written.jsText);
  fs.writeFileSync(out, changed);
  assert.throws(
    () => runUpdate({
      ...paths,
      out,
      now: laterNow,
      check: true,
      buildScored: builder,
    }),
    /differ|mismatch|out of date/i,
  );
  assert.equal(fs.readFileSync(out, 'utf8'), changed);
  assert.deepEqual(fs.readdirSync(path.dirname(out)).sort(), ['locales', 'matchups', 'scores', 'scores.js']);
});

test('the split score bundle reconstructs all matchup data and keeps prior versions readable', (t) => {
  const dir = makeTempDir(t);
  const out = path.join(dir, 'scores.js');
  const gameData = makeSyntheticGameData();
  const full = exportScores(gameData, makeSyntheticScored(), META).SCORES;
  const assets = createScoreAssets(full, makeLocaleAssets(full));
  const core = loadScores(assets.jsText).scores;
  assert.deepEqual(core.pokemon, full.pokemon.map(({ stats, mv, ...summary }) => summary));
  assert.ok(assets.files.has('scores/pokemon-details-' + core.assets['pokemon-details'] + '.js'));
  assert.ok(!Object.hasOwn(core.bosses[0], 'x') && !Object.hasOwn(core.tower, 'x'));
  writeScoreAssets(out, assets);
  assert.deepEqual(readScoreBundle(out).scores, full);

  const updated = structuredClone(full);
  updated.bosses[0].x[0][0] = -1;
  const next = createScoreAssets(updated, makeLocaleAssets(updated));
  writeScoreAssets(out, next);
  assert.deepEqual(readScoreBundle(out).scores, updated);
  assert.ok([...assets.files.keys()].every((file) => fs.existsSync(path.join(dir, file))));
  assert.notEqual(loadScores(next.jsText).scores.matchups.bosses, core.matchups.bosses);
  assert.equal(loadScores(next.jsText).scores.assets.bosses, core.assets.bosses);
  const matrix = path.join(dir, 'scores', 'bosses-' + core.assets.bosses + '.js');
  fs.unlinkSync(matrix);
  assert.throws(() => readScoreBundle(out), /bosses-.*\.js/);
});

test('runUpdate check rejects missing or malformed existing output', (t) => {
  const dir = makeTempDir(t);
  const paths = writeSources(dir, miniFixture);
  const out = path.join(dir, 'docs', 'scores.js');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const neverScore = () => {
    throw new Error('builder should not run when existing output is invalid');
  };

  assert.throws(
    () => runUpdate({ ...paths, out, check: true, buildScored: neverScore }),
    /does not exist|missing/i,
  );

  fs.writeFileSync(out, 'not a valid scores script\n');
  assert.throws(
    () => runUpdate({ ...paths, out, check: true, buildScored: neverScore }),
    /Malformed|window\.SCORES/i,
  );

  fs.writeFileSync(out, 'window.SCORES = {"meta":{}};\n');
  assert.throws(
    () => runUpdate({ ...paths, out, check: true, buildScored: neverScore }),
    /meta\.built|missing/i,
  );

  fs.writeFileSync(out, 'window.SCORES = {"meta":{"built":"2026-02-30"}};\n');
  assert.throws(
    () => runUpdate({ ...paths, out, check: true, buildScored: neverScore }),
    /meta\.built|Invalid/i,
  );
});

test('runUpdate leaves existing output untouched when validation or scoring fails', (t) => {
  const dir = makeTempDir(t);
  const out = path.join(dir, 'docs', 'scores.js');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const sentinel = Buffer.from('existing generated output\n');
  fs.writeFileSync(out, sentinel);

  const brokenDir = path.join(dir, 'broken');
  const brokenPaths = writeSources(brokenDir, {
    ...miniFixture,
    clientSource: miniFixture.clientSource.replace('a.LegendZones=', 'a.BrokenZones='),
  });
  assert.throws(
    () => runUpdate({ ...brokenPaths, out, now: NOW }),
    /Missing client export LegendZones/,
  );
  assert.deepEqual(fs.readFileSync(out), sentinel);
  assert.deepEqual(fs.readdirSync(path.dirname(out)), ['scores.js']);

  const scoringDir = path.join(dir, 'scoring');
  const scoringPaths = writeSources(scoringDir, miniFixture);
  assert.throws(
    () => runUpdate({
      ...scoringPaths,
      out,
      now: NOW,
      buildScored: () => {
        throw new Error('injected scoring failure');
      },
    }),
    /injected scoring failure/,
  );
  assert.deepEqual(fs.readFileSync(out), sentinel);
  assert.deepEqual(fs.readdirSync(path.dirname(out)), ['scores.js']);

  assert.throws(
    () => runUpdate({
      ...scoringPaths,
      out,
      now: NOW,
      buildScored: () => ({ scores: makeSyntheticScored(), meta: META }),
    }),
    /length|grade|align/i,
  );
  assert.deepEqual(fs.readFileSync(out), sentinel);
  assert.deepEqual(fs.readdirSync(path.dirname(out)), ['scores.js']);
});

test('runUpdate validateOnly checks inputs without scoring or writing', (t) => {
  const dir = makeTempDir(t);
  const paths = writeSources(dir, miniFixture);
  const out = path.join(dir, 'docs', 'scores.js');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, 'keep me\n');

  const result = runUpdate({
    ...paths,
    out,
    validateOnly: true,
    now: NOW,
    buildScored: () => {
      throw new Error('scoring must not run in validate-only mode');
    },
  });
  assert.equal(result.wrote, false);
  assert.equal(result.jsText, null);
  assert.equal(fs.readFileSync(out, 'utf8'), 'keep me\n');

  const brokenDir = path.join(dir, 'broken');
  const brokenPaths = writeSources(brokenDir, {
    ...miniFixture,
    clientSource: miniFixture.clientSource.replace('a.LegendZones=', 'a.BrokenZones='),
  });
  assert.throws(
    () => runUpdate({ ...brokenPaths, out, validateOnly: true, now: NOW }),
    /Missing client export LegendZones/,
  );
  assert.equal(fs.readFileSync(out, 'utf8'), 'keep me\n');
});

test('runCheck verifies generated scores against local inputs', (t) => {
  const dir = makeTempDir(t);
  const paths = writeSources(dir, makeStrictSources());
  const docsDir = path.join(dir, 'docs');
  writeStaticSite(docsDir);
  const builder = (gameData, options = {}) => makeStrictScored(gameData, options);
  const out = path.join(docsDir, 'scores.js');
  runUpdate({ ...paths, out, now: NOW, buildScored: builder });

  const result = runCheck({
    root: dir,
    now: '2027-02-03T04:05:06.000Z',
    buildScored: builder,
  });
  assert.equal(result.ok, true);
  assert.equal(result.outputPath, path.resolve(out));
  assert.equal(result.checkedFreshness, true);

  const changed = `${fs.readFileSync(out, 'utf8')}// drift\n`;
  fs.writeFileSync(out, changed);
  assert.throws(
    () => runCheck({ root: dir, now: NOW, buildScored: builder }),
    /differ|mismatch|out of date/i,
  );
  assert.equal(fs.readFileSync(out, 'utf8'), changed);
});

test('runCheck validates static files when the site is present', (t) => {
  const dir = makeTempDir(t);
  const docsDir = path.join(dir, 'docs');
  fs.mkdirSync(docsDir, { recursive: true });
  const exported = exportScores(makeSyntheticGameData(), makeSyntheticScored(), META);
  const assets = createScoreAssets(exported.SCORES, exported.locales);
  writeScoreAssets(path.join(docsDir, 'scores.js'), assets);
  fs.writeFileSync(path.join(docsDir, 'icon.svg'), '<svg></svg>\n');
  fs.writeFileSync(path.join(docsDir, 'scoring.md'), '# Scoring\n');
  fs.writeFileSync(
    path.join(docsDir, 'index.html'),
    '<link rel="stylesheet" href="styles.css"><script src="app.js"></script>\n',
  );
  assert.throws(
    () => runCheck({ root: dir }),
    /Missing required static file|styles\.css|app\.js/i,
  );

  for (const file of ['styles.css', 'state.js', 'i18n.js', 'app.js']) {
    fs.writeFileSync(path.join(docsDir, file), 'ok\n');
  }
  fs.mkdirSync(path.join(docsDir, 'locales'), { recursive: true });
  for (const code of LOCALE_CODES) {
    fs.writeFileSync(path.join(docsDir, 'locales', `${code}.ui.js`), 'ok\n');
  }
  fs.writeFileSync(
    path.join(docsDir, 'index.html'),
    [
      '<link rel="icon" href="icon.svg">',
      '<link rel="stylesheet" href="styles.css">',
      '<script src="scores.js"></script>',
      '<script src="state.js"></script>',
      '<script src="i18n.js"></script>',
      '<script src="app.js"></script>',
      '<a href="https://example.com">external</a>',
    ].join('\n'),
  );
  const result = runCheck({ root: dir });
  assert.equal(result.ok, true);
  assert.equal(result.checkedFreshness, false);

  const emptyDir = makeTempDir(t);
  fs.mkdirSync(path.join(emptyDir, 'docs'), { recursive: true });
  assert.throws(
    () => runCheck({ root: emptyDir }),
    /Missing generated scores file|scores\.js/i,
  );
});

test('runCheck rejects a missing docs/index.html entry point', (t) => {
  const dir = makeTempDir(t);
  const docsDir = path.join(dir, 'docs');
  writeStaticSite(docsDir);
  fs.rmSync(path.join(docsDir, 'index.html'));
  const { jsText } = exportScores(makeSyntheticGameData(), makeSyntheticScored(), META);
  fs.writeFileSync(path.join(docsDir, 'scores.js'), jsText);

  assert.throws(
    () => runCheck({ root: dir }),
    /Missing required static file: docs\/index\.html/,
  );
});

test('runCheck rejects a partial local input cache and names missing files', (t) => {
  const dir = makeTempDir(t);
  const docsDir = path.join(dir, 'docs');
  writeStaticSite(docsDir);
  const exported = exportScores(makeSyntheticGameData(), makeSyntheticScored(), META);
  writeScoreAssets(
    path.join(docsDir, 'scores.js'),
    createScoreAssets(exported.SCORES, exported.locales),
  );

  const localDir = path.join(dir, 'dev', 'local');
  fs.mkdirSync(localDir, { recursive: true });
  fs.writeFileSync(path.join(localDir, 'bundle-app.js'), miniFixture.clientSource);

  assert.throws(
    () => runCheck({ root: dir }),
    (error) => {
      assert.match(error.message, /Partial local input cache|missing input file/i);
      assert.match(error.message, /lang-zh-Hans\.js/);
      assert.match(error.message, /lang-zh-Hant\.js/);
      assert.match(error.message, /lang-en\.js/);
      assert.doesNotMatch(error.message, /bundle-app\.js/);
      return true;
    },
  );
});

test('generated scores omit Giant Chasm and expose boolean mega flags', () => {
  const { scores } = readScoreBundle(path.join(__dirname, '..', 'docs', 'scores.js'));
  assert.equal(scores.meta.version, pkg.version);
  assert.equal(Object.hasOwn(scores, 'chasm'), false);
  assert.equal(Object.hasOwn(scores, 'full'), false);
  assert.equal(scores.tower.floor, 200);
  assert.ok(scores.pokemon.every(({ taste }) => Object.keys(taste.deltas).length === 4));
  assert.ok(scores.pokemon.every((entry) => typeof entry.mega === 'boolean'));
  assert.ok(scores.pokemon.every((entry) => Number.isFinite(entry.hp5) && entry.hp5 >= 0));
  assert.equal(scores.pokemon.some((entry) => entry.mega), true);
  assert.equal(scores.pokemon.some((entry) => entry.mega === false), true);
});

test('strict score validation accepts twelve biomes and detects missing or substituted client themes', () => {
  const data = createGameData({ ...makeStrictSources(), now: NOW });
  data.biomes.push(...data.biomes.map((b) => ({ ...b, id: b.id + '-extra' })));
  const scored = makeStrictScored(data, { now: NOW });
  const { SCORES } = exportScores(data, scored.scores, scored.meta);
  const options = { strict: true, biomeIds: data.biomes.map((b) => b.id) };
  assert.deepEqual(validateScores(SCORES, options), { warnings: [] });
  SCORES.biomes[11].id = 'unknown';
  assert.throws(() => validateScores(SCORES, options), /biome/i);
  SCORES.biomes.splice(6);
  assert.throws(() => validateScores(SCORES, options), /biome/i);
});

test('all published Underground teams have three members and no A/B member is reused', () => {
  const { scores } = readScoreBundle(path.join(__dirname, '..', 'docs', 'scores.js'));
  const assigned = new Set();
  for (const biome of scores.biomes) {
    assert.equal(biome.teams.length, 2, biome.id);
    for (const team of [biome.best, ...biome.teams]) {
      assert.equal(team.length, 3, biome.id);
      assert.equal(new Set(team).size, 3, biome.id);
      assert.ok(team.filter((index) => scores.pokemon[index].mega).length <= 1, biome.id);
    }
    for (const index of biome.teams.flat()) {
      assert.ok(!assigned.has(index), 'duplicate team member in ' + biome.id);
      assigned.add(index);
    }
  }
});

test('graduation grades, metrics and linked plates survive a complete lazy asset roundtrip', (t) => {
  const game = makeSyntheticGameData();
  game.pokemon[0] = { ...game.pokemon[0], id: 493, dex: 493, ranked: true };
  game.pokemon[1] = { ...game.pokemon[1], id: 49301, dex: 493, ranked: true };
  const scored = makeSyntheticScored();
  const g = [100.002436, 100.002436, 99.99999];
  const mode = (metrics) => [{ g, metrics: g.map(() => metrics), medians: [1] }];
  const { attach } = require('../lib/graduation/index.cjs');
  const result = {
    graduation: { model: 'graduation-v1', candidates: 2, batches: 3 },
    forms: [0, 1], changes: [{ up: 'def', down: 'atk', gain: .2513 }],
    matchups: {
      boss: mode({ win: .5, reference: .5, efficiency: 0, winGrade: 100, efficiencyGrade: 100 }),
      ug: mode({ depth: 140, reference: 135 }),
      tower: mode({ ko: 2.5, hp: .3, win: .5 }),
      league: mode({ win: .75, turns: 12 }),
    },
  };
  attach(scored, result);
  const { SCORES, locales } = exportScores(game, scored, META);
  assert.equal(SCORES.graduation.model, 'graduation-v1');
  assert.deepEqual(SCORES.pokemon[0].forms, [0, 1]);
  assert.equal(SCORES.pokemon[1].owner, 0);
  assert.equal(SCORES.pokemon[1].ranked, false);
  assert.equal(SCORES.pokemon[0].tasteChange.gain, .2513);
  const out = path.join(makeTempDir(t), 'scores.js');
  const assets = createScoreAssets(SCORES, locales);
  const manifest = loadScores(assets.jsText).scores;
  assert.deepEqual(manifest.aggregates.bosses.g, g);
  assert.equal(manifest.bosses[0].g, undefined);
  writeScoreAssets(out, assets);
  const { scores } = readScoreBundle(out);
  for (const grades of [scores.bosses[0].g, scores.biomes[0].g, scores.tower.efficiency, scores.league[0].o]) {
    assert.deepEqual(Array.from(grades), g);
  }
  assert.equal(scores.bosses[0].x[1].at(-1).win, .5);
  assert.equal(scores.tower.x[2].at(-1).ko, 2.5);
});

test('graduation verification rejects duplicate plates, stale metrics, invalid changes and a League-weighted taste', () => {
  const game = makeSyntheticGameData();
  game.pokemon[0] = { ...game.pokemon[0], id: 493, dex: 493, ranked: true };
  game.pokemon[1] = { ...game.pokemon[1], id: 49301, dex: 493, ranked: true };
  const scored = makeSyntheticScored();
  const mode = (metrics, medians) => [{ g: [100, 100, 100], metrics: game.pokemon.map(() => metrics), medians }];
  const { describe } = require('../lib/graduation/tastes.cjs');
  const taste = describe([[100,100,100,100],[105,105,105,150]], 1);
  scored.underground.biomes[0].teams = [];
  scored.underground.biomes[0].best = [];
  require('../lib/graduation/index.cjs').attach(scored, {
    graduation: { model: 'graduation-v1', candidates: 2, batches: 3 },
    forms: [0, 1], changes: [], tastes: [taste, taste, taste],
    matchups: {
      boss: mode({ win: .5, reference: .5, efficiency: 0, winGrade: 100, efficiencyGrade: 100 }, [1,1]),
      ug: mode({ depth: 140.24322, reference: 135 }, [140.24322/135]),
      tower: mode({ ko: 2.5, hp: .3, win: .5 }, [1.7]),
      league: mode({ win: .75, turns: 12 }, [.75/12]),
    },
  });
  const { SCORES } = exportScores(game, scored, META);
  assert.deepEqual(validateScores(SCORES), { warnings: [] });
  for (const [edit, error] of [
    [s => { s.pokemon[1].ranked = true; }, /plate|owner/i],
    [s => { s.league[0].x[0].at(-1).turns = 0; }, /turns/i],
    [s => { s.biomes[0].x[2].at(-1).reference = 0; }, /reference/i],
    [s => { s.tower.efficiency[2] -= 1; }, /grade|efficiency/i],
    [s => { s.bosses[0].g = undefined; }, /bosses.*g/i],
    [s => { s.pokemon[2].tasteChange = { up: 'spe', down: 'def', gain: .24999 }; }, /gain/i],
    [s => { s.pokemon[2].taste.overall = 12.5; }, /overall/i],
  ]) {
    const invalid = structuredClone(SCORES);
    edit(invalid);
    assert.throws(() => validateScores(invalid), error);
  }
});

test('team forecasts are a separate immutable asset checked by the bundle reader', t => {
  const { SCORES, locales } = exportScores(makeSyntheticGameData(), makeSyntheticScored(), META);
  SCORES.forecasts = { clientSha: 'fixture', regular: { bosses: [] } };
  const assets = createScoreAssets(SCORES, locales);
  const core = loadScores(assets.jsText).scores;
  assert.equal(core.forecasts, undefined);
  assert.match(core.assets.forecasts, /^[0-9a-f]{24}$/);
  const dir = makeTempDir(t);
  const out = path.join(dir, 'scores.js');
  writeScoreAssets(out, assets);
  assert.deepEqual(readScoreBundle(out).scores.forecasts, SCORES.forecasts);
  const file = path.join(dir, 'scores', 'forecasts-' + core.assets.forecasts + '.js');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('fixture', 'stale'));
  assert.throws(() => readScoreBundle(out), /Invalid score asset/);
  fs.unlinkSync(file);
  assert.throws(() => readScoreBundle(out), /forecasts-/);
});

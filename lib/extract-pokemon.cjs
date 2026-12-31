const { extractNode, extractClientExport, clientDataOwner, bindingsAt, readLiteral } = require('./client-ast.cjs');
const { parse, parseExpressionAt } = require('internal/deps/acorn/acorn/dist/acorn');
const {
  CLIENT_PACK_LOCALES,
  LOCALE_CODES,
  normalizeLocale,
} = require('../docs/i18n.js');

const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
// Family-only links mirror the client's runtime PREVO additions. They inform
// family rarity and public rankings, while opponent pools use the raw graph.
const CLIENT_FAMILY_LINKS = { 137: [233], 233: [474] };
// The client appends 27 cosmetic Unown letter forms (20101..20127) at runtime.
// They duplicate base Unown's stats, types, and moves and are intentionally
// excluded from the ranked roster and every opponent pool.
const RUNTIME_UNOWN_FORM_MIN = 20101;
const RUNTIME_UNOWN_FORM_MAX = 20127;
const ARCEUS_ID = 493;
const GALLADE_ID = 475;
const GALLADE_EXCLUDED_MOVES = new Set(['feint', 'fury-cutter', 'false-swipe']);
const DOMINANCE_KEEP = {
  379: new Set(['iron-head']),
  480: new Set(['mystical-power']),
  481: new Set(['mystical-power']),
  482: new Set(['mystical-power']),
  475: new Set(['psycho-cut']),
};
const BASE_LEARN_CORRECTIONS = {
  360: [[1, 'confusion']],
  202: [[1, 'confusion'], [40, 'psychic']],
  235: [[1, 'tackle'], [30, 'body-slam']],
  669: [[36, 'giga-drain'], [54, 'energy-ball']],
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRuntimeUnownForm(id) {
  return id >= RUNTIME_UNOWN_FORM_MIN && id <= RUNTIME_UNOWN_FORM_MAX;
}

function propertyKey(property) {
  if (!property || property.type !== 'Property') return null;
  if (property.key?.type === 'Identifier') return property.key.name;
  if (property.key?.type === 'Literal') return String(property.key.value);
  return null;
}

function findObjectProperty(node, key) {
  if (!node || node.type !== 'ObjectExpression') return null;
  return node.properties.find((property) => propertyKey(property) === key) || null;
}

function requireObjectProperty(node, key, label) {
  const property = findObjectProperty(node, key);
  if (!property) throw new Error(`Missing ${label}.${key}`);
  return property;
}

function topLevelDeclarators(bodyNode) {
  if (!bodyNode || !Array.isArray(bodyNode.body)) return [];
  const declarators = [];
  for (const statement of bodyNode.body) {
    if (statement.type !== 'VariableDeclaration') continue;
    for (const declarator of statement.declarations) declarators.push(declarator);
  }
  return declarators;
}

function unwrapFirstExpression(node) {
  if (node?.type === 'SequenceExpression') return node.expressions[0];
  return node;
}

function functionFromExpression(node, label) {
  let current = unwrapFirstExpression(node);
  if (current?.type === 'CallExpression') current = current.callee;
  if (current?.type !== 'FunctionExpression' && current?.type !== 'FunctionDeclaration') {
    throw new Error(`Missing ${label} function`);
  }
  return current;
}

function hasWorldBossShinyEncounter(clientSource) {
  let node;
  try {
    ({ node } = extractClientExport(clientSource, 'WorldBoss'));
  } catch (error) {
    if (error.message === 'Missing client export WorldBoss') return false;
    throw error;
  }
  const worldBoss = functionFromExpression(node, 'WorldBoss');
  return worldBoss.body.body.some((statement) => statement.type === 'ReturnStatement'
    && findObjectProperty(statement.argument, 'shinyId'));
}

function readLanguageSection(source, root, language) {
  const escaped = language.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const marker = new RegExp(
    `\\(window\\.${root}=window\\.${root}\\|\\|\\{\\}\\)(?:\\["${escaped}"\\]|\\.${escaped})=`,
  );
  const node = extractNode(source, marker);
  const value = readLiteral(node, source);
  if (!isPlainObject(value)) throw new Error(`Invalid ${root} ${language} language pack`);
  return value;
}

function readForcedObject(source, marker) {
  const node = unwrapFirstExpression(extractClientExport(source, marker).node);
  if (node?.type !== 'ObjectExpression') throw new Error(`Missing ${marker} object literal`);
  return readLiteral(node, source);
}

function bindArrowPattern(pattern, value, bindings) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') {
    bindings[pattern.name] = value;
    return;
  }
  if (pattern.type === 'AssignmentPattern') {
    bindArrowPattern(pattern.left, value, bindings);
    return;
  }
  if (pattern.type === 'ArrayPattern') {
    const values = Array.isArray(value) ? value : [];
    pattern.elements.forEach((element, index) => {
      if (element) bindArrowPattern(element, values[index], bindings);
    });
    return;
  }
  if (pattern.type === 'RestElement') {
    bindArrowPattern(pattern.argument, value, bindings);
    return;
  }
  throw new Error(`Unsupported arrow parameter ${pattern.type}`);
}

function isMapCall(node) {
  if (!node || node.type !== 'CallExpression') return false;
  const callee = node.callee;
  if (!callee || callee.type !== 'MemberExpression' || callee.computed || callee.optional) return false;
  if (callee.property?.type !== 'Identifier') return false;
  if (callee.property.name !== 'map' && callee.property.name !== 'flatMap') return false;
  if (node.arguments.length !== 1) return false;
  const callback = node.arguments[0];
  return callback?.type === 'ArrowFunctionExpression'
    && callback.expression
    && !callback.async
    && !callback.generator;
}

function readMappedArray(callNode, source, baseBindings = {}) {
  const method = callNode.callee.property.name;
  const rows = readLiteral(callNode.callee.object, source, { bindings: baseBindings });
  if (!Array.isArray(rows)) throw new Error('Mapped form data is not an array');
  const callback = callNode.arguments[0];
  const output = [];

  rows.forEach((row, index) => {
    const bindings = { ...baseBindings };
    callback.params.forEach((parameter, parameterIndex) => {
      const value = parameterIndex === 0 ? row : parameterIndex === 1 ? index : rows;
      bindArrowPattern(parameter, value, bindings);
    });
    const mapped = readLiteral(callback.body, source, { bindings });
    if (method === 'flatMap' && Array.isArray(mapped)) output.push(...mapped);
    else output.push(mapped);
  });

  return output;
}

function expandArrayEntries(arrayNode, source, baseBindings = {}, skipKalos = false) {
  if (!arrayNode || arrayNode.type !== 'ArrayExpression') {
    throw new Error('Missing form array');
  }
  const output = [];
  for (const element of arrayNode.elements) {
    if (!element) continue;
    if (element.type === 'SpreadElement') {
      const argument = element.argument;
      const text = source.slice(argument.start, argument.end);
      if (skipKalos && text.includes('KALOS')) continue;
      if (argument.type === 'ArrayExpression') {
        output.push(...expandArrayEntries(argument, source, baseBindings, skipKalos));
        continue;
      }
      if (isMapCall(argument)) {
        output.push(...readMappedArray(argument, source, baseBindings));
        continue;
      }
      const value = readLiteral(argument, source, { bindings: baseBindings });
      if (Array.isArray(value)) {
        output.push(...value);
        continue;
      }
      throw new Error(`Unsupported form spread ${text.slice(0, 120)}`);
    }
    output.push(readLiteral(element, source, { bindings: baseBindings }));
  }
  return output;
}

function isLearnTable(value) {
  if (!isPlainObject(value)) return false;
  return Object.entries(value).every(([key, rows]) => (
    /^\d+$/.test(key)
    && Array.isArray(rows)
    && rows.every((row) => (
      Array.isArray(row)
      && row.length >= 2
      && typeof row[0] === 'number'
      && typeof row[1] === 'string'
    ))
  ));
}

function extractForms(clientSource, pokemonList, rawMoves) {
  const { node: formsNode, owner } = extractClientExport(clientSource, 'FORMS');
  const formsFn = functionFromExpression(formsNode, 'FORMS');
  const returnStatement = formsFn.body.body.find((statement) => (
    statement.type === 'ReturnStatement'
    && statement.argument?.type === 'ObjectExpression'
  ));
  if (!returnStatement) throw new Error('Missing FORMS return object');

  const listProperty = requireObjectProperty(returnStatement.argument, 'LIST', 'FORMS');
  if (listProperty.value?.type !== 'Identifier') throw new Error('Missing FORMS LIST binding');
  const declarators = topLevelDeclarators(formsFn.body);
  const listDeclarator = declarators.find((declarator) => (
    declarator.id?.name === listProperty.value.name
    && declarator.init?.type === 'ArrayExpression'
  ));
  if (!listDeclarator) throw new Error('Missing FORMS form list');

  const learnTables = declarators
    .filter((declarator) => (
      declarator.start < listDeclarator.start
      && declarator.init?.type === 'ObjectExpression'
    ))
    .map((declarator) => readLiteral(declarator.init, clientSource))
    .filter(isLearnTable);
  const megaLearn = learnTables[0] || {};
  const formLearn = learnTables[1] || {};

  const data = { POKEDEX: pokemonList, MOVES: rawMoves };
  const bindings = { [owner]: data, [clientDataOwner(clientSource, owner)]: data };
  const forms = expandArrayEntries(listDeclarator.init, clientSource, bindings, true);

  const kalosNode = unwrapFirstExpression(extractClientExport(clientSource, 'KALOS').node);
  if (kalosNode?.type !== 'ObjectExpression') throw new Error('Missing KALOS object literal');
  const kalosForms = readLiteral(
    requireObjectProperty(kalosNode, 'forms', 'KALOS').value,
    clientSource,
  );
  const kalosMegas = readLiteral(
    requireObjectProperty(kalosNode, 'megas', 'KALOS').value,
    clientSource,
  );
  if (!Array.isArray(kalosForms) || !Array.isArray(kalosMegas)) {
    throw new Error('Invalid KALOS forms or megas');
  }

  const baseIds = new Set(pokemonList.map((entry) => entry.id));
  for (const form of kalosForms) {
    if (isPlainObject(form)) forms.push(form);
  }
  for (const mega of kalosMegas) {
    if (!isPlainObject(mega) || !baseIds.has(mega.base)) continue;
    forms.push({ ...mega, mega: true, kalos: true, region: 'kalos' });
  }

  return { forms, megaLearn, formLearn };
}

function extractStatus(clientSource) {
  const statusNode = extractClientExport(clientSource, 'STATUS').node;
  const statusFn = functionFromExpression(statusNode, 'STATUS');
  const declarators = topLevelDeclarators(statusFn.body);
  const returnStatement = statusFn.body.body.find((statement) => (
    statement.type === 'ReturnStatement'
    && statement.argument?.type === 'ObjectExpression'
  ));
  if (!returnStatement) throw new Error('Missing STATUS return object');

  const movesProperty = requireObjectProperty(returnStatement.argument, 'MOVES', 'STATUS');
  if (movesProperty.value?.type !== 'Identifier') throw new Error('Missing STATUS MOVES binding');
  const movesDeclarator = declarators.find((declarator) => (
    declarator.id?.name === movesProperty.value.name
  ));
  if (!movesDeclarator) throw new Error('Missing STATUS MOVES table');
  const moves = readLiteral(movesDeclarator.init, clientSource);
  if (!isPlainObject(moves)) throw new Error('Invalid STATUS MOVES table');

  let caps = null;
  for (const declarator of declarators) {
    if (declarator.init?.type !== 'ObjectExpression') continue;
    let value;
    try {
      value = readLiteral(declarator.init, clientSource);
    } catch {
      continue;
    }
    if (
      isPlainObject(value)
      && typeof value.status === 'number'
      && typeof value.damaging === 'number'
      && typeof value.signature === 'number'
    ) {
      caps = value;
      break;
    }
  }
  if (!caps) throw new Error('Missing STATUS caps');

  let signature = null;
  for (const declarator of declarators) {
    const init = declarator.init;
    if (
      init?.type !== 'NewExpression'
      || init.callee?.type !== 'Identifier'
      || init.callee.name !== 'Set'
      || init.arguments.length !== 1
      || init.arguments[0].type !== 'ArrayExpression'
    ) {
      continue;
    }
    let values;
    try {
      values = readLiteral(init.arguments[0], clientSource);
    } catch {
      continue;
    }
    if (
      Array.isArray(values)
      && values.every((value) => typeof value === 'string')
      && values.some((value) => Object.prototype.hasOwnProperty.call(moves, value))
    ) {
      signature = values;
      break;
    }
  }
  if (!signature) throw new Error('Missing STATUS signature moves');

  return { moves, caps, signatureSet: new Set(signature) };
}

function requireConfigProperty(configNode, source, key, options) {
  const property = findObjectProperty(configNode, key);
  if (!property) throw new Error(`Missing CONFIG.${key}`);
  return readLiteral(property.value, source, options);
}

function readConfig(clientSource) {
  const configNode = unwrapFirstExpression(extractClientExport(clientSource, 'CONFIG').node);
  if (configNode?.type !== 'ObjectExpression') throw new Error('Missing CONFIG object literal');
  const read = (key, options) => requireConfigProperty(configNode, clientSource, key, options);
  const readOptionalObject = (key) => {
    const property = findObjectProperty(configNode, key);
    if (!property) return {};
    const value = readLiteral(property.value, clientSource);
    if (!isPlainObject(value)) throw new Error(`Invalid CONFIG.${key} object`);
    return value;
  };

  const { SHINY_MOOD: moods, SHINY_GOLDEN: goldenHours = [] } = read('WORLD_TRADE');
  // The final mood is forced during golden hours. Its third field is trade speed.
  const rush = moods.at(-1);
  const rushThreshold = moods.slice(0, -1).reduce((sum, [weight]) => sum + weight, 0);
  if (rush?.[2] !== 2.5 || Math.abs(rushThreshold + rush[0] - 1) > 1e-9
      || !Number.isFinite(rushThreshold) || !Array.isArray(goldenHours)) {
    throw new Error('Unexpected WORLD_TRADE market rush rules');
  }

  const underground = read('UNDERGROUND', { ignoreKeys: ['RECORD_FROM'] });
  const tower = read('TOWER');
  const elite = read('ELITE');
  const legendZone = read('LEGEND_ZONE');
  const tierMin = read('TIER_MIN');
  const tiers = read('TIERS');
  const teamApart = read('TEAM_APART');
  const enemyDamage = read('ENEMY_DAMAGE');
  const maxLevel = read('MAX_LEVEL');
  const shinyStatBonus = read('SHINY_STAT_BONUS');
  const shinyDex = read('SHINY_DEX');
  const hpLevelScale = read('HP_LEVEL_SCALE');
  const hpLevelMax = read('HP_LEVEL_MAX');
  const hpBoost = read('HP_BOOST');
  const enemyHpPerAlly = read('ENEMY_HP_PER_ALLY');
  const gymDamage = read('GYM_DAMAGE');
  const gymHpMult = read('GYM_HP_MULT');
  const gymTeamExp = read('GYM_TEAM_EXP');
  const statusFx = read('STATUS_FX');
  const bossStatus = read('BOSS_STATUS');
  const accCurve = read('ACC_CURVE');
  const movePowerOverrides = read('MOVE_POWER_OVERRIDES');
  const signaturePower = read('SIGNATURE_POWER');
  const multiHit = read('MULTI_HIT');
  const multiHitOdds = read('MULTI_HIT_ODDS');
  const moveLevels = read('MOVE_LEVELS');
  const moveFloorFrom = read('MOVE_FLOOR_FROM');
  const moveGapMax = read('MOVE_GAP_MAX');
  const moveStep = read('MOVE_STEP');
  const moveRecharge = read('MOVE_RECHARGE');
  const moveBlacklist = read('MOVE_BLACKLIST');
  const statusMoveChance = read('STATUS_MOVE_CHANCE');
  const statusResist = read('STATUS_RESIST');
  const fullParaChance = read('FULL_PARA_CHANCE');
  const thawChance = read('THAW_CHANCE');
  const confusionSelfHit = read('CONFUSION_SELF_HIT');
  const maxRounds = read('MAX_ROUNDS');
  const statusSure = read('STATUS_SURE');
  const trainerItemEvoLevel = read('TRAINER_ITEM_EVO_LEVEL');
  const tastes = read('TASTES');

  const rankMax = underground?.RANK_MAX ?? read('RANK_MAX');
  const rankStat = underground?.RANK_STAT ?? read('RANK_STAT');
  if (typeof rankMax !== 'number' || typeof rankStat !== 'number') {
    throw new Error('Missing RANK_MAX or RANK_STAT');
  }
  if (
    !tastes
    || typeof tastes !== 'object'
    || Array.isArray(tastes)
    || typeof tastes.CAP !== 'number'
    || typeof tastes.DIS0 !== 'number'
    || !Number.isInteger(tastes.RAISED)
  ) {
    throw new Error('Missing or invalid TASTES');
  }
  if (!Array.isArray(accCurve) || accCurve.length !== 3) {
    throw new Error('Invalid ACC_CURVE');
  }
  if (!Array.isArray(moveStep) || moveStep.length !== 2) {
    throw new Error('Invalid MOVE_STEP');
  }
  const arceusAllStat = findObjectProperty(configNode, 'ARCEUS_ALL_STAT') ? read('ARCEUS_ALL_STAT') : 0;
  if (!Number.isFinite(arceusAllStat) || arceusAllStat < 0) throw new Error('Invalid ARCEUS_ALL_STAT');

  return {
    arceusAllStat,
    // Older fixtures predate the sequential team simulator.
    ...(findObjectProperty(configNode, 'TEAM_SIZE') && findObjectProperty(configNode, 'STALL_ROUNDS') && {
      teamSize: read('TEAM_SIZE'),
      critChance: read('CRIT_CHANCE'),
      critMult: read('CRIT_MULT'),
      stallRounds: read('STALL_ROUNDS'),
      powerIf: readOptionalObject('POWER_IF'),
      powerHP: readOptionalObject('POWER_HP'),
    }),
    baseStats: readOptionalObject('BASE_STATS'),
    moveData: readOptionalObject('MOVE_DATA'),
    market: { rushThreshold, goldenHours },
    maxLevel,
    shinyStatBonus,
    shinyDex,
    hpLevelScale,
    hpLevelMax,
    hpBoost,
    enemyHpPerAlly,
    accCurve,
    multiHit,
    multiHitOdds,
    moveBlacklist,
    movePowerOverrides,
    signaturePower,
    moveLevels,
    moveFloorFrom,
    moveGapMax,
    moveStep,
    moveRecharge,
    rankMax,
    rankStat,
    teamApart,
    statusFx,
    bossStatus,
    elite,
    legendZone,
    tastes,
    underground,
    tower,
    gymHpMult,
    gymDamage,
    gymTeamExp,
    enemyDamage,
    statusMoveChance,
    statusResist,
    fullParaChance,
    thawChance,
    confusionSelfHit,
    maxRounds,
    statusSure,
    trainerItemEvoLevel,
    tierMin,
    tiers,
  };
}

function readStoryRegions(clientSource) {
  const storyNode = unwrapFirstExpression(extractClientExport(clientSource, 'STORY').node);
  if (storyNode?.type !== 'ObjectExpression') throw new Error('Missing STORY object literal');
  const regions = readLiteral(
    requireObjectProperty(storyNode, 'REGIONS', 'STORY').value,
    clientSource,
  );
  if (!Array.isArray(regions)) throw new Error('Invalid STORY.REGIONS');
  return regions.filter((region) => (
    isPlainObject(region)
    && typeof region.key === 'string'
    && Array.isArray(region.dex)
    && region.dex.length >= 2
  ));
}

function multiHitPower(basePower, multi, odds) {
  if (multi == null) return basePower;
  if (Array.isArray(multi)) return multi.reduce((sum, value) => sum + Number(value || 0), 0);
  if (multi === '2-5') {
    return basePower * odds.reduce((sum, value, index) => sum + Number(value || 0) * (index + 2), 0);
  }
  return basePower * Number(multi || 0);
}

function percentageToFraction(value) {
  return Math.max(0, Math.min(100, Number(value) || 0)) / 100;
}

function translateTemplate(ui, key, variables) {
  const template = ui?.[key] ?? key;
  return String(template).replace(/\{(\w+)\}/g, (match, name) => (
    Object.prototype.hasOwnProperty.call(variables, name) ? String(variables[name]) : match
  ));
}

function alignStats(stats) {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, Number(stats?.[key] || 0)]));
}

function statTotal(stats) {
  return STAT_KEYS.reduce((sum, key) => sum + Number(stats?.[key] || 0), 0);
}

function applyBaseLearnCorrections(entry, moveDefs) {
  let learn = (Array.isArray(entry.learn) ? entry.learn : [])
    .map((row) => [Number(row[0]) || 0, String(row[1])])
    .filter(([, key]) => moveDefs.has(key));

  if (entry.id === 671) {
    learn = learn.filter(([, key]) => key !== 'moonblast');
  }
  const additions = BASE_LEARN_CORRECTIONS[entry.id];
  if (additions) {
    for (const [level, key] of additions) {
      if (moveDefs.has(key)) learn.push([level, key]);
    }
  }
  return learn;
}

function memberObject(node, key) {
  return node?.type === 'MemberExpression' && !node.computed && node.property.name === key
    ? node.object
    : null;
}

function readRuntimeLearnRules(source) {
  // Older clients assign learnAll eagerly. Their Gallade exclusion is modeled here.
  const anchor = /Object\.defineProperty\(\s*[$\w]+\s*,\s*["']learnAll["']\s*,\s*/.exec(source);
  if (!anchor) return { exclusions: { [GALLADE_ID]: GALLADE_EXCLUDED_MOVES }, overrides: {} };

  const descriptor = parseExpressionAt(source, anchor.index + anchor[0].length, { ecmaVersion: 'latest' });
  const load = findObjectProperty(descriptor, 'get')?.value?.body;
  const builderName = load?.operator === '||=' && load.right?.type === 'CallExpression'
    ? load.right.callee.name
    : null;
  const ast = parse(source, { ecmaVersion: 'latest' });
  const builder = bindingsAt(ast, anchor.index).get(builderName);
  if (builder?.type !== 'ArrowFunctionExpression' || builder.body.type !== 'BlockStatement'
      || builder.params[0]?.type !== 'Identifier') {
    throw new Error('Missing client learnAll builder');
  }

  const parameter = builder.params[0].name;
  const tableName = (node) => (
    node?.type === 'MemberExpression' && node.computed && node.object.type === 'Identifier'
      && memberObject(node.property, 'id')?.name === parameter
      ? node.object.name
      : null
  );

  // Find the tables by their uses in the builder. The variable names are minified.
  const exclusionName = topLevelDeclarators(builder.body).map(({ init }) => {
    const filter = memberObject(init?.callee, 'map');
    if (memberObject(memberObject(filter?.callee, 'filter'), 'learn')?.name !== parameter) return null;
    const predicate = filter.arguments[0]?.body;
    if (predicate?.operator !== '!') return null;
    const includes = predicate.argument.expression ?? predicate.argument;
    return tableName(memberObject(includes.callee, 'includes'));
  }).find(Boolean);

  const overrideName = builder.body.body.map((statement) => {
    const entries = statement.type === 'ForOfStatement' ? statement.right : null;
    if (memberObject(entries?.callee, 'entries')?.name !== 'Object') return null;
    const fallback = entries.arguments[0];
    if (fallback?.operator !== '||' || fallback.left?.operator !== '||') return null;
    return tableName(fallback.left.left);
  }).find(Boolean);

  const visible = bindingsAt(ast, builder.body.start);
  const readTable = (name, label, check) => {
    const node = visible.get(name);
    if (node?.type !== 'ObjectExpression') throw new Error('Missing client learnAll ' + label + ' table');
    const rows = Object.entries(readLiteral(node, source));
    if (!rows.every(([id, row]) => /^\d+$/.test(id) && check(row))) {
      throw new Error('Invalid client learnAll ' + label + ' table');
    }
    return rows;
  };

  const exclusions = readTable(exclusionName, 'exclusion', (row) => (
    Array.isArray(row) && row.every((move) => typeof move === 'string')
  ));
  const overrides = readTable(overrideName, 'override', (row) => (
    isPlainObject(row) && Object.values(row).every((level) => Number.isInteger(level) && level >= 0)
  ));
  return {
    exclusions: Object.fromEntries(exclusions.map(([id, moves]) => [id, new Set(moves)])),
    overrides: Object.fromEntries(overrides),
  };
}

function extractPokemon({ clientSource, localeSources, zhSource, enSource } = {}) {
  if (typeof clientSource !== 'string') {
    throw new TypeError('clientSource must be a string');
  }

  const sources = new Map();
  if (localeSources && typeof localeSources === 'object') {
    for (const [rawCode, source] of Object.entries(localeSources)) {
      if (source == null) continue;
      const code = normalizeLocale(rawCode);
      if (!code || !CLIENT_PACK_LOCALES.includes(code)) {
        throw new Error(`Unsupported language pack locale: ${rawCode}`);
      }
      if (typeof source !== 'string') {
        throw new TypeError(`Language pack ${code} must be a string`);
      }
      sources.set(code, source);
    }
  }
  if (zhSource != null) {
    if (typeof zhSource !== 'string') throw new TypeError('zhSource must be a string');
    sources.set('zh-Hans', zhSource);
  }
  if (enSource != null) {
    if (typeof enSource !== 'string') throw new TypeError('enSource must be a string');
    sources.set('en', enSource);
  }
  if (sources.size === 0) {
    throw new TypeError('At least one language pack source is required');
  }

  const localeData = {};
  const localeUi = {};
  for (const [code, source] of sources) {
    localeData[code] = readLanguageSection(source, 'I18N_DATA', code);
    localeUi[code] = readLanguageSection(source, 'I18N', code);
  }

  const dexExport = extractClientExport(clientSource, 'POKEDEX');
  const pokemonList = readLiteral(dexExport.node, clientSource);
  if (!Array.isArray(pokemonList)) throw new Error('Invalid POKEDEX');
  const rawMoves = readForcedObject(clientSource, 'MOVES');
  const typeChart = readForcedObject(clientSource, 'TYPE_CHART');
  const rawEvolutions = readForcedObject(clientSource, 'EVOLUTIONS');
  const rawHabitats = readForcedObject(clientSource, 'HABITATS');
  const config = readConfig(clientSource);
  // Apply the client's initialization overrides before resolving forms and learnsets.
  for (const entry of pokemonList) {
    const override = config.baseStats[entry?.id];
    if (override) entry.stats = { ...entry.stats, ...override };
  }
  for (const [id, override] of Object.entries(config.moveData)) {
    if (Object.hasOwn(rawMoves, id)) rawMoves[id] = { ...rawMoves[id], ...override };
  }
  const regions = readStoryRegions(clientSource);
  const status = extractStatus(clientSource);
  const formsConfig = extractForms(clientSource, pokemonList, rawMoves);
  const runtimeLearn = readRuntimeLearnRules(clientSource);

  const moveDefs = new Map();
  const moveOrder = [];
  for (const [id, raw] of Object.entries(rawMoves)) {
    moveDefs.set(id, { raw: { ...raw }, nameBaseId: id });
    moveOrder.push(id);
  }
  for (const form of formsConfig.forms) {
    if (!isPlainObject(form)) continue;
    if (form.plate && rawMoves.judgment) {
      const id = `judgment-${form.plate}`;
      if (!moveDefs.has(id)) {
        moveDefs.set(id, {
          raw: { ...rawMoves.judgment, type: form.plate },
          nameBaseId: 'judgment',
        });
        moveOrder.push(id);
      }
    }
    if (form.techno && rawMoves['techno-blast']) {
      const id = `techno-blast-${form.techno}`;
      if (!moveDefs.has(id)) {
        moveDefs.set(id, {
          raw: { ...rawMoves['techno-blast'], type: form.techno },
          nameBaseId: 'techno-blast',
        });
        moveOrder.push(id);
      }
    }
  }

  const learnPower = (id) => {
    if (config.movePowerOverrides[id] != null) return Number(config.movePowerOverrides[id]);
    const raw = moveDefs.get(id)?.raw;
    if (!raw) return 0;
    return multiHitPower(Number(raw.power) || 0, config.multiHit[id], config.multiHitOdds);
  };

  const battlePower = (id) => {
    if (config.signaturePower[id] != null) return Number(config.signaturePower[id]);
    return learnPower(id);
  };

  const moveNames = (id, nameBaseId, raw) => {
    const baseName = raw.name || id;
    const names = {};
    for (const code of LOCALE_CODES) {
      const data = localeData[code];
      names[code] = data?.moves?.[nameBaseId]
        || data?.moves?.[id]
        || baseName;
    }
    return names;
  };

  const moves = [];
  const moveById = new Map();
  const blacklist = new Set(config.moveBlacklist || []);
  for (const id of moveOrder) {
    if (blacklist.has(id)) continue;
    const definition = moveDefs.get(id);
    const raw = definition.raw;
    const power = battlePower(id);
    const category = raw.cat || 'status';
    let accuracy;
    if (category === 'status') {
      accuracy = 1;
    } else if (power <= 0) {
      accuracy = percentageToFraction(raw.acc ?? 100);
    } else {
      const [low, high, floor] = config.accCurve;
      const ratio = Math.min(1, Math.max(0, (power - low) / Math.max(1, high - low)));
      accuracy = percentageToFraction(100 - (100 - floor) * ratio);
    }

    const statusEntry = status.moves[id];
    let moveStatus = null;
    let statusChance = 0;
    if (Array.isArray(statusEntry) && statusEntry.length >= 2) {
      moveStatus = String(statusEntry[0]);
      const cap = status.signatureSet.has(id)
        ? status.caps.signature
        : Number(raw.power) > 0
          ? status.caps.damaging
          : status.caps.status;
      const effectChance = Number(statusEntry[1]) || 0;
      if (category === 'status' || power <= 0) {
        const rawChance = Number(raw.acc) || effectChance;
        statusChance = Math.min(Math.max(0, rawChance), cap) / 100;
      } else {
        statusChance = Math.min(Math.max(0, effectChance), cap) / 100;
      }
    }

    const move = {
      id,
      names: moveNames(id, definition.nameBaseId, raw),
      type: raw.type,
      category,
      power,
      accuracy,
      status: moveStatus,
      statusChance,
    };
    moves.push(move);
    moveById.set(id, move);
  }

  const baseEntries = pokemonList
    .filter((entry) => (
      isPlainObject(entry)
      && Number.isFinite(Number(entry.id))
      && !isRuntimeUnownForm(Number(entry.id))
    ))
    .map((entry) => ({
      id: Number(entry.id),
      dex: Number(entry.num ?? entry.id),
      key: entry.key || `dex-${entry.id}`,
      baseId: Number(entry.id),
      name: entry.name || `#${entry.id}`,
      types: Array.isArray(entry.types) ? [...entry.types] : [],
      stats: alignStats(entry.stats),
      captureRate: Number(entry.captureRate) || 0,
      legendary: Boolean(entry.legendary),
      mythical: Boolean(entry.mythical),
      baby: Boolean(entry.baby),
      unique: Boolean(entry.unique),
      learn: applyBaseLearnCorrections(entry, moveDefs),
      isForm: false,
      mega: false,
      single: false,
      form: null,
      regionOverride: null,
    }));

  const baseById = new Map(baseEntries.map((entry) => [entry.id, entry]));
  const forms = [];
  const seenFormIds = new Set();
  for (const form of formsConfig.forms) {
    if (!isPlainObject(form)) continue;
    const id = Number(form.id);
    const baseId = Number(form.base);
    if (
      !Number.isFinite(id)
      || isRuntimeUnownForm(id)
      || seenFormIds.has(id)
      || !baseById.has(baseId)
    ) continue;
    seenFormIds.add(id);
    forms.push(form);
  }

  const singleForms = [...new Set(
    forms.filter((form) => form.single).map((form) => Number(form.base)),
  )].sort((left, right) => left - right);

  const megaBonusByBase = new Map();
  for (const form of forms) {
    if (!form.mega) continue;
    const base = baseById.get(Number(form.base));
    if (!base || base.legendary || base.mythical) continue;
    const rank = statTotal(form.stats || base.stats) >= 600 ? 2 : 1;
    const baseId = Number(form.base);
    megaBonusByBase.set(baseId, Math.max(megaBonusByBase.get(baseId) || 0, rank));
  }

  const formEntries = [];
  for (const form of forms) {
    const base = baseById.get(Number(form.base));
    const baseLearn = base.learn.map((row) => [...row]);
    let learn = baseLearn;
    if (form.plate && rawMoves.judgment) {
      const variant = `judgment-${form.plate}`;
      learn = learn.map(([level, key]) => [level, key === 'judgment' ? variant : key]);
    }
    if (form.techno && rawMoves['techno-blast']) {
      const variant = `techno-blast-${form.techno}`;
      learn = learn.map(([level, key]) => [level, key === 'techno-blast' ? variant : key]);
    }
    if (Array.isArray(formsConfig.formLearn[form.id])) {
      learn = formsConfig.formLearn[form.id]
        .map((row) => [Number(row[0]) || 0, String(row[1])])
        .filter(([, key]) => moveDefs.has(key));
    }
    const extraMoves = [...new Set(
      [form.move, ...(Array.isArray(form.moves) ? form.moves : [])]
        .filter((key) => typeof key === 'string' && moveDefs.has(key)),
    )];
    if (extraMoves.length) {
      const present = new Set(learn.map(([, key]) => key));
      const additions = [];
      for (const key of extraMoves) {
        if (present.has(key)) continue;
        present.add(key);
        additions.push([50, key]);
      }
      if (additions.length) learn = [...learn, ...additions];
    }
    if (form.mega && Array.isArray(formsConfig.megaLearn[form.id])) {
      const megaMoves = formsConfig.megaLearn[form.id]
        .map((row) => [Number(row[0]) || 0, String(row[1])])
        .filter(([, key]) => moveDefs.has(key));
      learn = [...learn, ...megaMoves];
    }

    formEntries.push({
      id: Number(form.id),
      dex: base.dex,
      key: form.slug || form.key || base.key,
      baseId: base.id,
      name: base.name,
      types: Array.isArray(form.types) ? [...form.types] : [...base.types],
      stats: alignStats(form.stats || base.stats),
      captureRate: base.captureRate,
      legendary: base.legendary,
      mythical: base.mythical,
      baby: base.baby,
      unique: false,
      learn,
      isForm: true,
      mega: Boolean(form.mega),
      single: Boolean(form.single),
      form: form.form || form.slug || String(form.id),
      formDef: form,
      regionOverride: form.region || null,
    });
  }

  const internalEntries = [...baseEntries, ...formEntries];
  const internalById = new Map(internalEntries.map((entry) => [entry.id, entry]));

  const evolutions = {};
  for (const [from, rows] of Object.entries(rawEvolutions)) {
    if (Array.isArray(rows)) evolutions[from] = rows.map((row) => ({ ...row }));
  }
  for (const form of forms) {
    if (Array.isArray(form.evo) && form.evo.length) {
      evolutions[form.id] = form.evo.map((row) => ({ ...row }));
    }
  }
  const evolutionOwners = new Set([dexExport.owner, clientDataOwner(clientSource, dexExport.owner)]);
  for (const match of clientSource.matchAll(/(?<![\w$.])([$\w]+)\.EVOLUTIONS\[(\d+)\]\s*=\s*\[/g)) {
    const [, owner, id] = match;
    if (!evolutionOwners.has(owner)) continue;
    const arrayStart = match.index + match[0].length - 1;
    const node = unwrapFirstExpression(parseExpressionAt(clientSource, arrayStart, { ecmaVersion: 'latest' }));
    const merged = readLiteral(node, clientSource, {
      bindings: { [owner]: { EVOLUTIONS: evolutions } },
    });
    if (Array.isArray(merged)) {
      evolutions[id] = merged.map((row) => ({ ...row }));
    }
  }
  // Preserve the raw evolution graph before stripping client family-only links.
  // Opponent eligibility uses this graph; family links below drive rarity only.
  const rawEvolutionGraph = {};
  for (const [from, rows] of Object.entries(evolutions)) {
    rawEvolutionGraph[from] = rows.map((row) => ({ ...row }));
  }
  for (const [from, targets] of Object.entries(CLIENT_FAMILY_LINKS)) {
    if (!evolutions[from]) continue;
    const kept = evolutions[from].filter((row) => !targets.includes(row.to));
    if (kept.length) evolutions[from] = kept;
    else delete evolutions[from];
  }
  const hasLaterFamilyForm = (id) => {
    const targets = [
      ...(rawEvolutionGraph[id] || []).map((row) => row.to),
      ...(CLIENT_FAMILY_LINKS[id] || []),
    ];
    return targets.some((to) => {
      const next = internalById.get(Number(to));
      return next && !next.mega && !next.unique;
    });
  };

  const prevo = {};
  for (const [from, rows] of Object.entries(evolutions)) {
    for (const row of rows) {
      if (prevo[row.to] == null) prevo[row.to] = { from: Number(from), ...row };
    }
  }
  for (const [from, targets] of Object.entries(CLIENT_FAMILY_LINKS)) {
    for (const to of targets) {
      if (prevo[to] == null) prevo[to] = { from: Number(from), family: true };
    }
  }

  const familyParent = (id) => {
    const parent = prevo[id];
    if (!parent) return null;
    const parentEntry = internalById.get(Number(parent.from));
    if (!parentEntry || parentEntry.baby) return null;
    return Number(parent.from);
  };
  const children = new Map();
  for (const id of Object.keys(prevo).map(Number)) {
    const from = familyParent(id);
    if (from == null) continue;
    if (!children.has(from)) children.set(from, []);
    children.get(from).push(id);
  }

  const moveUsers = new Map();
  for (const entry of internalEntries) {
    for (const [, key] of entry.learn) {
      if (!moveDefs.has(key)) continue;
      if (!moveUsers.has(key)) moveUsers.set(key, new Set());
      moveUsers.get(key).add(entry.baseId);
    }
  }

  const firstLevel = (id, visiting = new Set()) => {
    if (visiting.has(id)) return 0;
    const parent = prevo[id];
    if (!parent) return 0;
    if (Number(parent.level) > 1) return Number(parent.level);
    visiting.add(id);
    const value = Math.max(20, firstLevel(Number(parent.from), visiting) + 10);
    visiting.delete(id);
    return value;
  };

  const moveLevel = (id) => {
    const power = learnPower(id);
    if (power < config.moveFloorFrom) return 0;
    const row = config.moveLevels.find(([limit]) => power <= limit);
    return row ? Number(row[1]) || 0 : 0;
  };

  const usableForPrune = (id) => (
    moveDefs.has(id)
    && learnPower(id) > 0
    && config.movePowerOverrides[id] == null
    && !blacklist.has(id)
  );

  const learnAllByEntry = new Map();
  for (const entry of internalEntries) {
    const excludedOwn = runtimeLearn.exclusions[entry.id];
    const learned = entry.learn
      .filter(([, key]) => moveDefs.has(key) && !excludedOwn?.has(key))
      .map(([level, key]) => [Number(level) || 0, key, entry.id]);
    const seen = new Set(entry.learn.map(([, key]) => key));

    let walkId = entry.mega ? entry.baseId : entry.id;
    let parent = prevo[walkId];
    while (parent && internalById.has(parent.from)) {
      const parentEntry = internalById.get(parent.from);
      if (entry.id !== GALLADE_ID) {
        for (const [level, key] of parentEntry.learn) {
          if (!seen.has(key) && moveDefs.has(key)) {
            seen.add(key);
            learned.push([Number(level) || 0, key, parentEntry.id]);
          }
        }
      }
      walkId = parent.from;
      parent = prevo[walkId];
    }

    for (let index = learned.length - 1; index >= 0; index -= 1) {
      const key = learned[index][1];
      if (config.moveRecharge.includes(key) || blacklist.has(key)) learned.splice(index, 1);
    }
    for (const row of learned) {
      if (row[0] > 0) row[0] = Math.max(row[0], moveLevel(row[1]));
    }

    const originalLevel = new Map(learned.map((row) => [row, row[0]]));
    const weight = (key) => (
      learnPower(key) * (moveDefs.get(key)?.raw?.cat === 'phys' ? entry.stats.atk : entry.stats.spa)
    );
    const byType = {};
    for (const row of learned) {
      if (!usableForPrune(row[1])) continue;
      const type = moveDefs.get(row[1]).raw.type;
      (byType[type] ||= []).push(row);
    }

    const excluded = new Set();
    for (const rows of Object.values(byType)) {
      const kept = [];
      let previous = 0;
      const sortedPositive = rows
        .filter((row) => row[0] > 0)
        .sort((left, right) => left[0] - right[0] || weight(left[1]) - weight(right[1]));
      for (const row of sortedPositive) {
        if (weight(row[1]) > previous) {
          previous = weight(row[1]);
          kept.push(row);
        } else if (
          (moveUsers.get(row[1])?.size || 0) > 1
          && !DOMINANCE_KEEP[entry.id]?.has(row[1])
        ) {
          excluded.add(row);
        } else {
          const index = kept.findIndex((item) => weight(item[1]) > weight(row[1]));
          const group = [...kept.slice(index < 0 ? kept.length : index), row];
          const levels = group.map((item) => item[0]).sort((a, b) => a - b);
          const sorted = [...group]
            .sort((a, b) => weight(a[1]) - weight(b[1]))
            .map((item) => [item[1], item[2]]);
          group.forEach((item, position) => {
            item[0] = levels[position];
            [item[1], item[2]] = sorted[position];
          });
          kept.push(row);
        }
      }

      for (const row of rows.filter((item) => item[0] === 0).sort((a, b) => (
        weight(a[1]) - weight(b[1])
      ))) {
        const value = weight(row[1]);
        const index = kept.findIndex((item) => weight(item[1]) > value);
        const previousRow = kept[(index < 0 ? kept.length : index) - 1];
        const nextRow = index < 0 ? null : kept[index];
        row[0] = previousRow && nextRow
          ? Math.round((previousRow[0] + nextRow[0]) / 2)
          : previousRow
            ? Math.min(100, previousRow[0] + 5)
            : nextRow
              ? Math.max(1, nextRow[0] - 5)
              : firstLevel(row[2]);
        kept.splice(index < 0 ? kept.length : index, 0, row);
      }
    }

    for (const row of learned) {
      if (row[0] === 0) row[0] = firstLevel(row[2]);
    }
    for (const row of learned) {
      row[0] = Math.max(row[0], moveLevel(row[1]));
    }

    const allowed = learned.filter((row) => !excluded.has(row));
    const damaging = allowed.filter((row) => learnPower(row[1]) > 0);
    let previousDamaging = 0;
    for (const row of [...damaging].sort((left, right) => (
      left[0] - right[0]
      || (originalLevel.get(left) ?? 0) - (originalLevel.get(right) ?? 0)
      || weight(left[1]) - weight(right[1])
    ))) {
      if (previousDamaging) row[0] = Math.min(row[0], previousDamaging + config.moveGapMax);
      previousDamaging = row[0];
    }
    for (const type of new Set(damaging.map((row) => moveDefs.get(row[1]).raw.type))) {
      const rows = damaging.filter((row) => (
        moveDefs.get(row[1]).raw.type === type && usableForPrune(row[1])
      ));
      const levels = rows.map((row) => row[0]).sort((a, b) => a - b);
      [...rows]
        .sort((a, b) => weight(a[1]) - weight(b[1]) || a[0] - b[0])
        .forEach((row, index) => { row[0] = levels[index]; });
    }

    const ordered = allowed.sort((left, right) => (
      left[0] - right[0]
      || (learnPower(right[1]) > 0) - (learnPower(left[1]) > 0)
      || weight(left[1]) - weight(right[1])
    ));
    const [step, extra] = config.moveStep;
    const seeded = (index) => (
      step + (Math.imul(entry.id * 64 + index, 2654435761) >>> 16) % (extra - step + 1)
    );
    const seedLevels = (next) => {
      let previous = -Infinity;
      return ordered.map((row, index) => {
        const base = Number.isFinite(row[0]) ? row[0] : 0;
        previous = Math.max(base, previous + next(index));
        return previous;
      });
    };
    let levels = [];
    for (const next of [seeded, ...Array.from({ length: step }, (_, index) => () => step - index)]) {
      levels = seedLevels(next);
      if (Math.max(0, ...levels) <= config.maxLevel) break;
    }
    ordered.forEach((row, index) => {
      row[0] = Number.isFinite(levels[index])
        ? levels[index]
        : (Number.isFinite(row[0]) ? row[0] : 0);
    });
    previousDamaging = 0;
    ordered.forEach((row, index) => {
      if (learnPower(row[1]) > 0) {
        if (previousDamaging && row[0] > previousDamaging + config.moveGapMax) {
          const previousRowLevel = index ? ordered[index - 1][0] : 0;
          row[0] = Math.max(
            previousRowLevel + Math.min(step, row[0] - previousRowLevel),
            previousDamaging + config.moveGapMax,
          );
        }
        previousDamaging = row[0];
      }
    });
    // The client applies these after pruning and preserves existing Mega move levels.
    const overrides = runtimeLearn.overrides[entry.id]
      ?? (entry.mega ? runtimeLearn.overrides[entry.baseId] : undefined);
    for (const [key, level] of Object.entries(overrides ?? {})) {
      if (!moveById.has(key)) continue;
      const row = ordered.find(([, move]) => move === key);
      if (!row) ordered.push([level, key, entry.id]);
      else if (!entry.mega) row[0] = level;
    }
    ordered.sort((left, right) => left[0] - right[0]);

    const moveIds = [];
    const seenMoves = new Set();
    for (const [level, key] of ordered) {
      if (level > config.maxLevel || seenMoves.has(key) || !moveDefs.has(key)) continue;
      seenMoves.add(key);
      moveIds.push(key);
    }
    learnAllByEntry.set(entry.id, moveIds);
  }

  const habitatSpawnWeights = new Map();
  for (const habitat of Object.values(rawHabitats)) {
    if (!isPlainObject(habitat)) continue;
    const base = isPlainObject(habitat.base) ? habitat.base : {};
    const variants = [base];
    for (const [key, weights] of Object.entries(habitat)) {
      if (key === 'base' || key === 'lv' || key.startsWith('quest:')) continue;
      if (isPlainObject(weights)) variants.push({ ...base, ...weights });
    }
    for (const weights of variants) {
      let total = 0;
      for (const weight of Object.values(weights)) total += Number(weight) || 0;
      if (total <= 0) continue;
      for (const [speciesId, rawWeight] of Object.entries(weights)) {
        const weight = Number(rawWeight) || 0;
        if (weight <= 0) continue;
        const id = Number(speciesId);
        const baseId = internalById.get(id)?.baseId ?? id;
        const share = (100 * weight) / total;
        habitatSpawnWeights.set(
          baseId,
          Math.max(habitatSpawnWeights.get(baseId) || 0, share),
        );
      }
    }
  }
  const spawnWeightOf = (id) => habitatSpawnWeights.get(id) || 0;

  const rarityCache = new Map();
  const tierOf = (id, visiting = new Set()) => {
    if (rarityCache.has(id)) return rarityCache.get(id);
    if (visiting.has(id)) return 0;
    const entry = internalById.get(id);
    if (!entry) return 0;
    visiting.add(id);

    let tier;
    if (entry.isForm && !entry.mega && internalById.has(entry.baseId)) {
      tier = tierOf(entry.baseId, visiting);
    } else if (entry.unique) {
      tier = 4;
    } else if (entry.mega) {
      const base = internalById.get(entry.baseId);
      tier = base && !base.legendary && !base.mythical
        ? Math.max(statTotal(entry.stats) >= 600 ? 2 : 1, Math.min(3, tierOf(entry.baseId, visiting)))
        : 5;
    } else if (entry.legendary || entry.mythical) {
      tier = 3;
    } else {
      const captureRank = entry.captureRate <= 45 ? 2 : entry.captureRate <= 120 ? 1 : 0;
      tier = captureRank;
      if (entry.baby) {
        const childTiers = (evolutions[entry.id] || [])
          .map((row) => row.to)
          .filter((childId) => internalById.has(childId))
          .map((childId) => tierOf(childId, visiting));
        if (childTiers.length) tier = Math.min(tier, ...childTiers);
      }
      if (!entry.baby) {
        const rootId = (() => {
          let current = entry.id;
          const seen = new Set();
          while (!seen.has(current)) {
            const parent = familyParent(current);
            if (parent == null) break;
            seen.add(current);
            current = parent;
          }
          return current;
        })();
        const familyIds = [];
        const visitFamily = (familyId) => {
          if (familyIds.includes(familyId)) return;
          const node = internalById.get(familyId);
          if (!node || node.legendary || node.mythical || node.mega) return;
          familyIds.push(familyId);
          for (const childId of children.get(familyId) || []) visitFamily(childId);
        };
        visitFamily(rootId);
        const familyBst = familyIds.length
          ? Math.max(...familyIds.map((familyId) => statTotal(internalById.get(familyId).stats)))
          : 0;
        const score = Math.max(statTotal(entry.stats), familyBst - 100);
        const statsRank = score >= 500 ? 2 : score >= 400 ? 1 : 0;
        let maxSpawnShare = spawnWeightOf(entry.id);
        for (
          let parentId = familyParent(entry.id);
          parentId != null;
          parentId = familyParent(parentId)
        ) {
          maxSpawnShare = Math.max(maxSpawnShare, spawnWeightOf(parentId));
        }
        const spawnRank = maxSpawnShare >= 15 ? 0 : maxSpawnShare >= 5 ? 1 : 2;
        const totalRank = spawnRank + statsRank;
        tier = totalRank >= 3 ? 2 : totalRank === 2 ? 1 : 0;
        const parentId = familyParent(entry.id);
        if (parentId != null) {
          tier = Math.max(tier, 1, Math.min(2, tierOf(parentId, visiting)));
        }
        tier = Math.max(
          tier,
          Number(config.tierMin?.[entry.id] || 0),
          megaBonusByBase.get(entry.id) || 0,
        );
      }
    }

    visiting.delete(id);
    rarityCache.set(id, tier);
    return tier;
  };

  const rarityName = (tier) => {
    if (tier >= 3) return 'legendary';
    if (tier === 2) return 'rare';
    if (tier === 1) return 'uncommon';
    return 'common';
  };

  const regionOfDex = (dex) => {
    const region = regions.find(({ dex: range }) => dex >= range[0] && dex <= range[1]);
    return region ? region.key : null;
  };

  const undergroundThemes = config.underground?.THEMES;
  if (!Array.isArray(undergroundThemes)) throw new Error('Missing UNDERGROUND.THEMES');
  const undergroundTypes = new Set(undergroundThemes.flatMap((theme) => theme.types || []));
  const regionMaxDex = regions.reduce((max, region) => Math.max(max, Number(region.dex[1]) || 0), 0);
  const maxDex = Number(config.tower?.MAX_DEX) || regionMaxDex;

  const localizedName = (entry, data, ui) => {
    const base = internalById.get(entry.baseId);
    const baseName = data?.pokemon?.[entry.baseId]?.[0] || base?.name || entry.name;
    if (!entry.isForm) return baseName;

    const form = entry.formDef || {};
    if (entry.mega) {
      const tag = form.tag || '';
      if (tag === 'P') {
        return translateTemplate(ui, 'Primo-{name}', { name: baseName });
      }
      if (tag.length > 1) {
        return translateTemplate(ui, 'Méga-{name} {xy}', { name: baseName, xy: tag[1] });
      }
      return translateTemplate(ui, 'Méga-{name}', { name: baseName });
    }

    const rawLabel = form.form || form.slug || String(form.id || entry.id);
    const label = ui?.[rawLabel] || rawLabel;
    if (form.full) return label || baseName;
    return label ? `${baseName} (${label})` : baseName;
  };

  const arceusShinyEligible = baseById.has(ARCEUS_ID) && hasWorldBossShinyEncounter(clientSource);
  const pokemon = [];
  for (const entry of internalEntries) {
    if (entry.unique) continue;
    const moveIds = learnAllByEntry.get(entry.id) || [];
    const hasDamagingMove = moveIds.some((id) => (moveById.get(id)?.power || 0) > 0);
    // No-damaging-move species (such as Ditto) are excluded from the ranked
    // roster. Every opponent pool is derived from this roster, so they are never
    // Tower, Underground, or League opponents either.
    if (!hasDamagingMove) continue;

    const rarity = rarityName(tierOf(entry.id));
    const region = entry.regionOverride || regionOfDex(entry.dex);
    if (!region) throw new Error(`Missing region for Pokémon ${entry.id}`);

    const fullyEvolved = !(rawEvolutionGraph[entry.id] || [])
      .some((row) => row.to <= maxDex && internalById.has(row.to));
    const baseEligible = entry.id <= maxDex
      && !entry.isForm
      && !entry.legendary
      && !entry.mythical
      && !entry.baby
      && !entry.unique
      && fullyEvolved;
    const underground = baseEligible && entry.types.some((type) => undergroundTypes.has(type));
    const tower = baseEligible;
    const familyFormId = rawEvolutionGraph[entry.id]?.length ? entry.id : entry.baseId;
    const ranked = entry.mega || !hasLaterFamilyForm(familyFormId);

    const arceus = entry.baseId === ARCEUS_ID;
    pokemon.push({
      id: entry.id,
      dex: entry.dex,
      key: entry.key,
      baseId: entry.baseId,
      names: Object.fromEntries(LOCALE_CODES.map((code) => [
        code,
        localizedName(entry, localeData[code] || null, localeUi[code] || null),
      ])),
      types: [...entry.types],
      stats: { ...entry.stats },
      rarity,
      shinyEligible: !arceus || arceusShinyEligible,
      ...(arceus && config.arceusAllStat > 0 && { collectionBonus: config.arceusAllStat }),
      mega: Boolean(entry.mega),
      ranked,
      underground,
      tower,
      region,
      moves: moveIds,
    });
  }

  const constants = {
    market: config.market,
    maxLevel: config.maxLevel,
    shinyStatBonus: config.shinyStatBonus,
    hpLevelScale: config.hpLevelScale,
    hpLevelMax: config.hpLevelMax,
    hpBoost: config.hpBoost,
    enemyHpPerAlly: config.enemyHpPerAlly,
    accCurve: config.accCurve,
    multiHit: config.multiHit,
    multiHitOdds: config.multiHitOdds,
    moveBlacklist: config.moveBlacklist,
    movePowerOverrides: config.movePowerOverrides,
    signaturePower: config.signaturePower,
    moveLevels: config.moveLevels,
    moveFloorFrom: config.moveFloorFrom,
    moveGapMax: config.moveGapMax,
    moveStep: config.moveStep,
    moveRecharge: config.moveRecharge,
    rankMax: config.rankMax,
    rankStat: config.rankStat,
    teamApart: config.teamApart,
    singleForms,
    typeChart,
    statusFx: config.statusFx,
    bossStatus: config.bossStatus,
    elite: config.elite,
    legendZone: config.legendZone,
    tastes: config.tastes,
    underground: config.underground,
    tower: config.tower,
    gymHpMult: config.gymHpMult,
    gymDamage: config.gymDamage,
    gymTeamExp: config.gymTeamExp,
    enemyDamage: config.enemyDamage,
    statusMoveChance: config.statusMoveChance,
    statusResist: config.statusResist,
    fullParaChance: config.fullParaChance,
    thawChance: config.thawChance,
    confusionSelfHit: config.confusionSelfHit,
    maxRounds: config.maxRounds,
    statusSure: config.statusSure,
    trainerItemEvoLevel: config.trainerItemEvoLevel,
    tierMin: config.tierMin,
    tiers: config.tiers,
    shinyDex: config.shinyDex,
    ...(config.teamSize && {
      teamSize: config.teamSize,
      critChance: config.critChance,
      critMult: config.critMult,
      stallRounds: config.stallRounds,
      powerIf: config.powerIf,
      powerHP: config.powerHP,
    }),
    maxDex,
  };

  return {
    constants,
    pokemon,
    moves,
    typeChart,
    localeUi,
    zhUi: localeUi['zh-Hans'],
    enUi: localeUi.en,
  };
}

module.exports = { extractPokemon };

const { parse, parseExpressionAt } = require('internal/deps/acorn/acorn/dist/acorn');
const { extractNode, readLiteral, bindingsAt } = require('./client-ast.cjs');

const ELITE_TIER = 5;
const ZONE_FIELDS = new Set([
  'id',
  'boss',
  'elite',
  'chromaOf',
  'region',
  'counter',
  'burst',
  'noElite',
  'drive',
  'mega',
  'wb',
  'roam',
  'forms',
  'zone',
  'title',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function unwrapFirstExpression(node) {
  if (node?.type === 'SequenceExpression') return node.expressions[0];
  return node;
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

function readFieldValue(node, source, bindings) {
  if (
    node?.type === 'BinaryExpression'
    && (node.operator === '+' || node.operator === '-' || node.operator === '*' || node.operator === '/')
  ) {
    const left = readFieldValue(node.left, source, bindings);
    const right = readFieldValue(node.right, source, bindings);
    if (node.operator === '+') return left + right;
    if (node.operator === '-') return Number(left) - Number(right);
    if (node.operator === '*') return Number(left) * Number(right);
    return Number(left) / Number(right);
  }
  return readLiteral(node, source, { bindings });
}

function readZoneObject(node, source, bindings = {}) {
  const zone = {};
  for (const property of node.properties) {
    if (property.type === 'SpreadElement') {
      if (property.argument?.type === 'ObjectExpression') {
        Object.assign(zone, readZoneObject(property.argument, source, bindings));
      }
      continue;
    }
    const key = propertyKey(property);
    if (!key || !ZONE_FIELDS.has(key) || property.computed || property.kind !== 'init') continue;
    zone[key] = readFieldValue(property.value, source, bindings);
  }
  return zone;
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

function readMappedZoneArray(callNode, source) {
  const method = callNode.callee.property.name;
  const rows = readLiteral(callNode.callee.object, source);
  if (!Array.isArray(rows)) throw new Error('Mapped LegendZones data is not an array');
  const callback = callNode.arguments[0];
  const output = [];

  rows.forEach((row, index) => {
    const bindings = {};
    callback.params.forEach((parameter, parameterIndex) => {
      const value = parameterIndex === 0 ? row : parameterIndex === 1 ? index : rows;
      bindArrowPattern(parameter, value, bindings);
    });
    const body = callback.body;
    if (body.type === 'ObjectExpression') {
      output.push(readZoneObject(body, source, bindings));
      return;
    }
    if (body.type === 'ArrayExpression') {
      const values = body.elements
        .filter(Boolean)
        .map((element) => (
          element.type === 'ObjectExpression'
            ? readZoneObject(element, source, bindings)
            : readFieldValue(element, source, bindings)
        ));
      if (method === 'flatMap') output.push(...values);
      else output.push(values);
      return;
    }
    const value = readFieldValue(body, source, bindings);
    if (method === 'flatMap' && Array.isArray(value)) output.push(...value);
    else output.push(value);
  });

  return output;
}

function expandZoneArray(arrayNode, source) {
  if (!arrayNode || arrayNode.type !== 'ArrayExpression') {
    throw new Error('Missing LegendZones array data');
  }
  const output = [];
  for (const element of arrayNode.elements) {
    if (!element) continue;
    if (element.type === 'ObjectExpression') {
      output.push(readZoneObject(element, source));
      continue;
    }
    if (element.type === 'SpreadElement') {
      const argument = element.argument;
      if (argument.type === 'ArrayExpression') {
        output.push(...expandZoneArray(argument, source));
        continue;
      }
      if (isMapCall(argument)) {
        output.push(...readMappedZoneArray(argument, source));
        continue;
      }
      throw new Error(`Unsupported LegendZones spread ${source.slice(argument.start, argument.end).slice(0, 120)}`);
    }
    throw new Error(`Unsupported LegendZones entry ${element.type}`);
  }
  return output;
}

function collectScopedLegendDeclarations(clientSource, exportNode) {
  const ast = parse(clientSource, { ecmaVersion: 'latest' });
  const visible = bindingsAt(ast, exportNode.start, {});
  const declarations = new Map();
  for (const [name, value] of visible) {
    if (value && typeof value === 'object' && typeof value.type === 'string') {
      declarations.set(name, value);
    }
  }
  return declarations;
}

function collectSiblingLegendDeclarations(clientSource, exportIndex) {
  const marker = 'function(){const t=()=>a.Game,';
  const start = clientSource.lastIndexOf(marker, exportIndex);
  if (start < 0) throw new Error('Missing LegendZones data module');
  let parsed = parseExpressionAt(clientSource, start, { ecmaVersion: 'latest' });
  parsed = unwrapFirstExpression(parsed);
  if (parsed?.type === 'CallExpression') parsed = parsed.callee;
  if (parsed?.type !== 'FunctionExpression') throw new Error('Missing LegendZones data module');

  const declarations = new Map();
  for (const statement of parsed.body.body) {
    if (statement.type !== 'VariableDeclaration') continue;
    for (const declarator of statement.declarations) {
      if (declarator.id?.type === 'Identifier' && declarator.init) {
        declarations.set(declarator.id.name, declarator.init);
      }
    }
  }
  return declarations;
}

function collectLegendDeclarations(clientSource, exportIndex, exportNode) {
  const declarations = collectScopedLegendDeclarations(clientSource, exportNode);
  const zonesProperty = findObjectProperty(exportNode, 'ZONES');
  const zonesValue = zonesProperty?.value;
  if (zonesValue?.type !== 'Identifier' || declarations.has(zonesValue.name)) {
    return declarations;
  }
  return collectSiblingLegendDeclarations(clientSource, exportIndex);
}

function resolveLegendValue(property, declarations) {
  const value = property?.value;
  return value?.type === 'Identifier' ? declarations.get(value.name) : value;
}

function resolveLegendArray(property, declarations, label) {
  const value = resolveLegendValue(property, declarations);
  if (value?.type === 'ArrayExpression') return value;
  throw new Error(`Missing LegendZones.${label} array`);
}

function extractLegendZones(clientSource) {
  const exportIndex = clientSource.indexOf('a.LegendZones=');
  if (exportIndex < 0) throw new Error('Missing a.LegendZones=');
  const exportNode = unwrapFirstExpression(extractNode(clientSource, 'a.LegendZones='));
  if (exportNode?.type !== 'ObjectExpression') throw new Error('Missing a.LegendZones= object literal');
  const declarations = collectLegendDeclarations(clientSource, exportIndex, exportNode);
  const zonesProperty = findObjectProperty(exportNode, 'ZONES');
  const roamProperty = findObjectProperty(exportNode, 'ROAM_ZONES');
  if (!zonesProperty) throw new Error('Missing LegendZones.ZONES');
  if (!roamProperty) throw new Error('Missing LegendZones.ROAM_ZONES');
  const megaProperty = findObjectProperty(exportNode, 'MEGA_ZONES');
  const zones = resolveLegendArray(zonesProperty, declarations, 'ZONES');
  const roam = resolveLegendArray(roamProperty, declarations, 'ROAM_ZONES');
  const mega = megaProperty
    ? resolveLegendArray(megaProperty, declarations, 'MEGA_ZONES')
    : null;
  const adjustmentTable = resolveLegendValue(findObjectProperty(exportNode, 'ELITE_ADJ'), declarations);
  if (adjustmentTable?.type !== 'ObjectExpression') throw new Error('Missing LegendZones.ELITE_ADJ');
  return {
    zones: expandZoneArray(zones, clientSource),
    roamZones: expandZoneArray(roam, clientSource),
    megaZones: mega ? expandZoneArray(mega, clientSource) : [],
    eliteAdjustments: readLiteral(adjustmentTable, clientSource),
  };
}

function normalizeCollection(value) {
  if (Array.isArray(value)) return value;
  if (isPlainObject(value)) return Object.values(value);
  return [];
}

function extractBosses({ clientSource, pokemon, moves, constants } = {}) {
  if (typeof clientSource !== 'string') throw new TypeError('clientSource must be a string');
  const pokemonList = normalizeCollection(pokemon);
  const moveList = normalizeCollection(moves);
  const pokemonIds = new Set(pokemonList.map((entry) => Number(entry.id)));
  const moveIds = new Set(moveList.map((entry) => entry.id));

  const elite = constants?.elite;
  const { zones, roamZones, megaZones, eliteAdjustments } = extractLegendZones(clientSource);

  const resolveMove = (value, kind, zoneId) => {
    if (value == null) return null;
    if (typeof value === 'string') {
      if (moveIds.has(value)) return value;
      throw new Error(`Unknown boss ${kind} move ${value} for zone ${zoneId}`);
    }
    if (typeof value === 'number') {
      const move = moveList[value];
      if (move?.id) return move.id;
      throw new Error(`Unknown boss ${kind} move ${value} for zone ${zoneId}`);
    }
    throw new Error(`Unknown boss ${kind} move ${String(value)} for zone ${zoneId}`);
  };

  const bosses = [];
  const seenIds = new Set();
  // Bosses scores elite-5 fights only. ZONES, ROAM_ZONES, and MEGA_ZONES all
  // use ELITE tier knobs (Mega Raid wraps elite tiers I-V via eliteKnobs).
  // The wb world boss (Arceus) uses a separate shared-raid mechanic without
  // elite-5 knobs, so wb, noElite, and drive zones stay out of this list.
  for (const zone of [...zones, ...roamZones, ...megaZones]) {
    if (!zone || typeof zone !== 'object') continue;
    if (zone.noElite || zone.drive || zone.wb) continue;

    const id = Number(zone.id);
    if (!Number.isFinite(id)) throw new Error('Missing boss zone id');
    if (seenIds.has(id)) continue;

    const pokemonId = Number(zone.boss ?? id);
    if (!pokemonIds.has(pokemonId)) {
      throw new Error(`Unknown boss Pokémon ${pokemonId} for zone ${id}`);
    }
    if (typeof zone.region !== 'string' || !zone.region) {
      throw new Error(`Missing region for boss zone ${id}`);
    }
    // LegendZones.eliteKnobs uses these inputs for non-Chroma Elite fights.
    const override = zone.elite?.[pokemonId]?.[ELITE_TIER] || zone.elite?.[ELITE_TIER];
    const adjustment = eliteAdjustments[pokemonId] || eliteAdjustments[id] || eliteAdjustments[zone.chromaOf];
    const [hpAdj, powerAdj] = adjustment?.[ELITE_TIER - 1] || [1, 1];
    const hpMult = override?.hp ?? elite?.BASE?.hp * hpAdj * elite?.HP?.[ELITE_TIER];
    const powerMult = override?.power ?? elite?.BASE?.power * powerAdj * elite?.POWER?.[ELITE_TIER];
    if (!Number.isFinite(hpMult) || hpMult <= 0 || !Number.isFinite(powerMult) || powerMult < 0) {
      throw new Error(`Invalid Elite V HP or power for boss zone ${id}`);
    }

    const counterMoveId = resolveMove(zone.counter, 'counter', id);
    const burstMoveId = resolveMove(zone.burst, 'burst', id);
    bosses.push({
      id,
      pokemonId,
      region: zone.region,
      rank: ELITE_TIER,
      hpMult,
      powerMult,
      counterMoveId,
      burstMoveId,
    });
    seenIds.add(id);
  }

  return bosses;
}

module.exports = { extractBosses };

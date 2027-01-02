(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PokeCatchScorerState = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MODES = ['bosses', 'biomes', 'tower', 'league'];
  const FORECAST_SAMPLES = Object.freeze({ boss: 2000, depth: 200, league: 400 });
  const DEFAULT_FIELDS = ['bosses', 'biomes', 'tower'];
  const MODE_WEIGHTS = Object.freeze({ bosses: 2, biomes: 2, tower: 1, league: 1 });
  const TABS = ['overall', ...MODES];
  const RARITIES = ['common', 'uncommon', 'rare', 'legendary'];
  const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const TYPES = [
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

  const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  function splitList(value) {
    if (Array.isArray(value)) {
      const parts = [];
      for (const item of value) {
        if (typeof item === 'string') {
          parts.push(...item.split(','));
        } else if (item != null) {
          parts.push(item);
        }
      }
      return parts;
    }
    if (typeof value === 'string') return value.split(',');
    return [];
  }

  function normalizeList(value, allowed, options = {}) {
    const { lowercase = false, canonicalOrder = false, fallback = null } = options;
    const allowedSet = new Set(allowed);
    const seen = new Set();
    const result = [];

    for (const raw of splitList(value)) {
      if (raw == null) continue;
      let item = String(raw).trim();
      if (!item) continue;
      if (lowercase) item = item.toLowerCase();
      if (!allowedSet.has(item) || seen.has(item)) continue;
      seen.add(item);
      result.push(item);
    }

    if (canonicalOrder && result.length > 1) {
      const order = new Map(allowed.map((item, index) => [item, index]));
      result.sort((left, right) => order.get(left) - order.get(right));
    }

    if (result.length === 0 && Array.isArray(fallback)) return fallback.slice();
    return result;
  }

  function selectedValues(value) {
    const result = [];
    for (const raw of splitList(value)) {
      if (raw == null) continue;
      const item = String(raw).trim();
      if (item) result.push(item);
    }
    return result;
  }

  function sameList(left, right) {
    return left.length === right.length
      && left.every((value, index) => value === right[index]);
  }

  function parseHash(hash, regions, biomes) {
    const source = hash == null ? '' : String(hash);
    const params = new URLSearchParams(source.replace(/^[#?]/, ''));
    const rawTab = params.get('tab');
    const tab = TABS.includes(rawTab) ? rawTab : 'overall';
    const requestedBiomes = selectedValues(params.getAll('biome').join(','));
    const biomeIds = Array.isArray(biomes) ? biomes.map((entry) => entry?.id) : requestedBiomes;
    const biomeFilters = tab === 'biomes'
      ? normalizeList(requestedBiomes, biomeIds, { canonicalOrder: true }) : [];

    const rawRegion = params.get('region') ?? '';
    let region = rawRegion;
    if (Array.isArray(regions)) {
      const allowedRegions = new Set();
      for (const entry of regions) {
        if (typeof entry === 'string') {
          allowedRegions.add(entry);
        } else if (entry && typeof entry.key === 'string') {
          allowedRegions.add(entry.key);
        }
      }
      region = allowedRegions.has(rawRegion) ? rawRegion : '';
    }

    const rarity = normalizeList(params.getAll('rarity').join(','), RARITIES);
    const types = normalizeList(params.getAll('types').join(','), TYPES, {
      lowercase: true,
    });
    const fields = normalizeList(params.getAll('fields').join(','), MODES, {
      canonicalOrder: true,
      fallback: DEFAULT_FIELDS,
    });

    return {
      tab,
      region,
      biomes: biomeFilters,
      rarity,
      types,
      q: params.get('q') ?? '',
      fields,
      mega: params.get('mega') !== '0',
    };
  }

  function serializeHash(state) {
    const source = state && typeof state === 'object' ? state : {};
    const tab = TABS.includes(source.tab) ? source.tab : 'overall';
    const biomes = [...new Set(selectedValues(source.biomes))];
    const rarity = normalizeList(source.rarity, RARITIES);
    const types = normalizeList(source.types, TYPES, { lowercase: true });
    const fields = normalizeList(source.fields, MODES, {
      canonicalOrder: true,
      fallback: DEFAULT_FIELDS,
    });
    const region = source.region == null ? '' : String(source.region);
    const q = source.q == null ? '' : String(source.q);
    const params = new URLSearchParams();

    params.set('tab', tab);
    if (source.mega === false) params.set('mega', '0');
    if ((tab === 'bosses' || tab === 'league') && region) {
      params.set('region', region);
    }
    if (tab === 'biomes' && biomes.length > 0) {
      params.set('biome', biomes.join(','));
    }
    if (rarity.length > 0) params.set('rarity', rarity.join(','));
    if (types.length > 0) params.set('types', types.join(','));
    if (q) params.set('q', q);
    if (tab === 'overall' && !sameList(fields, DEFAULT_FIELDS)) {
      params.set('fields', fields.join(','));
    }

    return params.toString().replace(/%2C/gi, ',');
  }

  function formIndices(pokemon, index) {
    const forms = pokemon[index]?.forms;
    const linked = Array.isArray(forms) ? forms.filter((form) => pokemon[form]?.owner === index) : [];
    return [index, ...linked];
  }

  function pokemonSearchNames(entry, localized) {
    const names = Array.isArray(localized) ? localized : [localized];
    return [...names, ...Object.values(entry?.names || {})];
  }

  function normalizeSearch(value) {
    return String(value ?? '').normalize('NFKC').trim().toLowerCase();
  }

  function filterIndices(pokemon, state, regionData, options) {
    if (!Array.isArray(pokemon)) return [];

    const source = state && typeof state === 'object' ? state : {};
    const nameFor = options && typeof options.nameFor === 'function'
      ? options.nameFor
      : null;
    const selectedRarities = new Set(selectedValues(source.rarity));
    const selectedTypes = new Set(
      selectedValues(source.types).map((type) => type.toLowerCase()),
    );
    const includeMega = source.mega !== false;
    const needle = normalizeSearch(source.q);
    const indices = [];

    for (let index = 0; index < pokemon.length; index += 1) {
      const entry = pokemon[index];
      if (entry?.ranked === false) continue;

      if (selectedRarities.size > 0 && !selectedRarities.has(entry?.rarity)) {
        continue;
      }

      if (!includeMega && entry?.mega === true) {
        continue;
      }

      const forms = formIndices(pokemon, index);
      if (selectedTypes.size > 0) {
        const matchesType = forms.some((form) => {
          const types = pokemon[form]?.types;
          return Array.isArray(types) && types.some((type) => selectedTypes.has(normalizeSearch(type)));
        });
        if (!matchesType) continue;
      }

      if (needle) {
        const dex = entry?.dex == null ? '' : String(entry.dex).toLowerCase();
        const matchesAlias = forms.some((form) => {
          const variant = pokemon[form];
          return (form !== index && String(variant.id) === needle)
            || pokemonSearchNames(variant, nameFor?.(form, variant)).some((name) => (
              normalizeSearch(name).includes(needle)
            ));
        });
        if (!matchesAlias && !dex.includes(needle)) continue;
      }

      indices.push(index);
    }

    void regionData;
    return indices;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
  }

  function meanGrades(entries) {
    const result = { o: [] };
    if (!Array.isArray(entries) || entries.length === 0) return result;

    for (const key of ['g', 'o', 'd', 's']) {
      const arrays = [];
      for (const entry of entries) {
        if (entry && Array.isArray(entry[key])) arrays.push(entry[key]);
      }
      if (arrays.length === 0) continue;

      const width = arrays.reduce((max, values) => Math.max(max, values.length), 0);
      const means = new Array(width);
      for (let index = 0; index < width; index += 1) {
        let sum = 0;
        let count = 0;
        for (const values of arrays) {
          const value = values[index];
          if (typeof value === 'number' && Number.isFinite(value)) {
            sum += value;
            count += 1;
          }
        }
        means[index] = count > 0 ? sum / count : undefined;
      }
      result[key] = means;
    }

    return result;
  }

  function scoreFromGrades(grades, index) {
    if (!grades || typeof grades !== 'object' || index == null) return undefined;
    if (Array.isArray(grades.g)) {
      const score = grades.g[index];
      return Number.isFinite(score) ? score : undefined;
    }
    if (Array.isArray(grades.efficiency)) {
      const score = grades.efficiency[index];
      return Number.isFinite(score) ? score : undefined;
    }

    let sum = 0;
    let count = 0;
    for (const key of ['o', 'd', 's']) {
      const values = grades[key];
      if (!Array.isArray(values)) continue;
      const value = values[index];
      if (typeof value === 'number' && Number.isFinite(value)) {
        sum += value;
        count += 1;
      }
    }

    return count > 0 ? sum / count : undefined;
  }

  function modeScore(mode, index) {
    return scoreFromGrades(mode, index);
  }

  function overallBreakdown(modes, fields, index) {
    const selected = normalizeList(fields, MODES, { canonicalOrder: true });
    const parts = [];
    let sum = 0;
    let totalWeight = 0;
    for (const field of selected) {
      const score = modeScore(modes?.[field], index);
      if (score === undefined) continue;
      const weight = MODE_WEIGHTS[field];
      parts.push({ field, weight, score });
      sum += score * weight;
      totalWeight += weight;
    }
    return { parts, totalWeight, score: totalWeight ? sum / totalWeight : undefined };
  }

  function overallScore(modes, fields, index) {
    return overallBreakdown(modes, fields, index).score;
  }

  function forecastTargets(scores) {
    return {
      bosses: scores.bosses.map(b => scores.pokemon[b.mon].id),
      biomes: scores.biomes.map(b => b.id),
      league: [...new Set(scores.league.map(t => t.region))],
    };
  }

  function validForecasts(scores, data) {
    if (!data || data.clientSha !== scores.meta.clientSha
      || !Array.isArray(data.singleForms) || !data.singleForms.every(Number.isInteger)
      || !Array.isArray(data.apart) || !data.apart.every(pair =>
        Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger))) return false;
    const targets = forecastTargets(scores);
    const validRate = rate => Number.isFinite(rate) && rate >= 0 && rate <= 1;
    return ['regular', 'full'].every(preset => Object.entries(targets).every(([mode, ids]) => {
      const rows = data[preset]?.[mode];
      if (!Array.isArray(rows) || rows.length !== ids.length) return false;
      return rows.every((row, i) => {
        if (row?.target !== ids[i] || !Array.isArray(row.team)
          || row.team.length !== (mode === 'biomes' ? 3 : 6)
          || new Set(row.team).size !== row.team.length
          || !row.team.every(index => Number.isInteger(index) && scores.pokemon[index]?.ranked)) return false;
        const team = row.team.map(index => scores.pokemon[index]);
        const singles = team.filter(m => data.singleForms.includes(m.dex)).map(m => m.dex);
        if (new Set(singles).size !== singles.length || data.apart.some(pair =>
          pair.every(id => team.some(m => m.id === id)))) return false;
        const mega = team.filter(m => m.mega).length;
        const legends = team.filter(m => m.rarity === 'legendary').length;
        if (mega > 1 || (mode !== 'biomes' && legends > 1) || (preset === 'regular' && (mega || legends))) return false;
        if (mode === 'biomes') return row.samples === FORECAST_SAMPLES.depth && row.from === 100
          && Number.isFinite(row.depth) && row.depth >= row.from - 1 && row.depth <= 1000;
        if (!validRate(row.rate)) return false;
        if (mode === 'bosses') return row.samples === FORECAST_SAMPLES.boss
          && Number.isInteger(row.wins) && row.wins / row.samples === row.rate;
        return row.samples === FORECAST_SAMPLES.league
          && row.trainers === scores.league.filter(t => t.region === row.target).length;
      });
    }));
  }

  function tasteBoosts(taste, cap = 0.2) {
    if (taste?.boosts) return taste.boosts;
    const likes = Array.isArray(taste?.ups) ? taste.ups : (taste?.up ? [taste.up] : []);
    return Object.fromEntries(likes.map((stat) => [stat, cap]));
  }

  function totalCostRatio(entity, index) {
    if (Array.isArray(entity?.costs)) return entity.costs[index] ?? null;
    const row = entity?.x?.[index];
    const costs = Array.isArray(row) && Array.isArray(row[1]) ? row[1] : [];
    let sum = 0;
    let count = 0;
    for (const cost of costs) {
      if (cost != null && Number.isFinite(Number(cost))) {
        sum += Number(cost);
        count += 1;
      }
    }
    return count > 0 ? sum : null;
  }

  function detailStatPreview(stats, taste, rankStat = 1.15, {
    r5 = false, useTaste = false, tasteCap = 0.2, tasteDislike = 0.2, shinyBonus = 0,
    collectionBonus = 0,
  } = {}) {
    const fullRankScale = rankStat ** 5;
    const baseScale = (1 + shinyBonus) * (1 + collectionBonus);
    const statScale = baseScale * (r5 ? fullRankScale : 1);
    const maxScale = baseScale * Math.max(1, fullRankScale);
    const boosts = tasteBoosts(taste, tasteCap);
    const values = {};
    let max = 1;
    for (const key of STAT_KEYS) {
      const base = stats?.[key];
      if (!Number.isFinite(base)) {
        values[key] = null;
        continue;
      }
      const boost = key === 'hp' ? 0 : (boosts[key] ?? 0);
      const penalty = key !== 'hp' && taste?.down === key ? tasteDislike : 0;
      const tasteScale = useTaste ? 1 + boost - penalty : 1;
      values[key] = Math.floor(base * statScale * tasteScale);
      max = Math.max(max, Math.floor(base * maxScale * (1 + boost)));
    }
    return { values, max };
  }

  return {
    MODES,
    FORECAST_SAMPLES,
    forecastTargets,
    validForecasts,
    DEFAULT_FIELDS,
    MODE_WEIGHTS,
    TABS,
    RARITIES,
    TYPES,
    parseHash,
    serializeHash,
    filterIndices,
    formIndices,
    pokemonSearchNames,
    normalizeSearch,
    escapeHtml,
    meanGrades,
    scoreFromGrades,
    modeScore,
    overallBreakdown,
    overallScore,
    totalCostRatio,
    tasteBoosts,
    detailStatPreview,
  };
});

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.PokeCatchScorerApp = factory(root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const SPRITE_BASE = 'https://pokecatch-online.app/assets/pokemon/art/still/';
  const INITIAL_TOP = {
    overall: 50,
    bosses: 20,
    biomes: 20,
    tower: 50,
    league: 20,
  };
  const TOP_STEP = 10;
  const COLUMN_ROW_INITIAL = 5;
  const COLUMN_ROW_STEP = 5;
  const COLUMN_PAGE_INITIAL = 10;
  const COLUMN_PAGE_STEP = 10;
  const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const SPRITE_SIZES = ['xs', 'sm', 'md', 'lg', 'xl'];
  const MATRIX_MODES = ['bosses', 'biomes', 'league'];
  const BIOME_ICONS = new Map([
    ['flooded', '🌊'], ['volcanic', '🌋'], ['crystal', '💎'], ['dark', '🌘'],
    ['ancient', '🗿'], ['galleries', '⛏️'], ['lush', '🌿'], ['industrial', '⚙️'],
    ['frozen', '❄️'], ['ossuary', '🦴'], ['hideout', '🕳️'], ['meteor', '☄️'],
  ]);
  const ASSET_REVISION = /^[a-f0-9]{24}$/;

  function formatNumber(value, digits) {
    const places = digits == null ? 2 : digits;
    const number = Number(value);
    if (value == null || !Number.isFinite(number)) return '—';
    if (Number.isInteger(number)) return String(number);
    return number.toFixed(places).replace(/\.?0+$/, '');
  }

  function formatScore(value) {
    const number = Number(value);
    if (value == null || !Number.isFinite(number)) return '—';
    const fixed = number.toFixed(1);
    return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
  }

  function formatPercent(value, digits) {
    const places = digits == null ? 1 : digits;
    const number = Number(value);
    if (value == null || !Number.isFinite(number)) return '—';
    return `${(number * 100).toFixed(places).replace(/\.?0+$/, '')}%`;
  }

  function formatCostPercent(value) {
    return formatPercent(value, 1);
  }

  function formatMultiplier(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '×?';
    if (Number.isInteger(number)) return `×${number}`;
    return `×${Number(number.toFixed(2))}`;
  }

  function scoreBand(value) {
    const number = Number(value);
    if (value == null || !Number.isFinite(number)) return 'none';
    if (number >= 125) return 'high';
    if (number >= 75) return 'mid';
    return 'low';
  }

  function usesGraduation(scores) {
    return scores?.graduation?.model === 'graduation-v1';
  }

  function usesCombinedGrade(mode) {
    return mode === 'bosses' || mode === 'biomes';
  }

  function combinedGrades(grades) {
    return Array.isArray(grades.g) ? grades : { ...grades, g: [] };
  }

  function aggregateForMode(scores, mode) {
    const aggregate = scores.aggregates?.[mode];
    return usesGraduation(scores) && usesCombinedGrade(mode) && !Array.isArray(aggregate?.g)
      ? null : aggregate;
  }

  function buildModeGrades(scores, State) {
    const source = scores || {};
    const grades = {
      bosses: aggregateForMode(source, 'bosses') || State.meanGrades(source.bosses || []),
      biomes: aggregateForMode(source, 'biomes') || State.meanGrades(source.biomes || []),
      tower: source.tower || { o: [], d: [], s: [] },
      league: source.aggregates?.league || State.meanGrades(source.league || []),
    };
    if (usesGraduation(source)) {
      grades.bosses = combinedGrades(grades.bosses);
      grades.biomes = combinedGrades(grades.biomes);
    }
    return grades;
  }

  function scoreForTab(modeGrades, State, state, index) {
    const current = state || {};
    if ((current.tab || 'overall') === 'overall') {
      return State.overallScore(modeGrades, current.fields, index);
    }
    return State.scoreFromGrades(modeGrades[current.tab], index);
  }

  function filterCandidates(scores, State, state, nameFor) {
    return State.filterIndices(scores.pokemon || [], state, scores.regions, {
      nameFor,
    });
  }

  function modeEntityCounts(scores, state) {
    const region = state && state.region ? state.region : '';
    const bosses = (scores && Array.isArray(scores.bosses) ? scores.bosses : [])
      .filter((entry) => !region || entry.region === region)
      .length;
    const trainers = (scores && Array.isArray(scores.league) ? scores.league : [])
      .filter((entry) => !region || entry.region === region)
      .length;
    return { bosses, trainers };
  }

  function comparePokemon(scores, leftIndex, rightIndex) {
    const left = (scores.pokemon || [])[leftIndex] || {};
    const right = (scores.pokemon || [])[rightIndex] || {};
    const leftDex = Number(left.dex);
    const rightDex = Number(right.dex);
    if (
      Number.isFinite(leftDex)
      && Number.isFinite(rightDex)
      && leftDex !== rightDex
    ) {
      return leftDex - rightDex;
    }
    const leftId = String(left.id == null ? '' : left.id);
    const rightId = String(right.id == null ? '' : right.id);
    if (leftId !== rightId) return leftId < rightId ? -1 : 1;
    return leftIndex - rightIndex;
  }

  function rankIndices(scores, State, modeGrades, state, nameFor) {
    const candidates = filterCandidates(scores, State, state, nameFor);
    const rows = [];
    for (const index of candidates) {
      const score = scoreForTab(modeGrades, State, state, index);
      if (typeof score === 'number' && Number.isFinite(score)) {
        rows.push({ index, score });
      }
    }
    rows.sort((left, right) => (
      right.score - left.score
      || comparePokemon(scores, left.index, right.index)
    ));
    return rows;
  }

  function rankEntity(scores, State, entity, candidateIndices) {
    const rows = [];
    for (const index of candidateIndices || []) {
      const score = State.scoreFromGrades(entity, index);
      if (typeof score === 'number' && Number.isFinite(score)) {
        rows.push({ index, score });
      }
    }
    rows.sort((left, right) => (
      right.score - left.score
      || comparePokemon(scores, left.index, right.index)
    ));
    return rows;
  }

  function typeEffectiveness(chart, attackType, defendTypes) {
    if (!chart || !Array.isArray(defendTypes)) return 1;
    const row = chart[attackType];
    if (!row || typeof row !== 'object') return 1;
    let multiplier = 1;
    for (const defendType of defendTypes) {
      const value = row[defendType];
      if (typeof value === 'number' && Number.isFinite(value)) multiplier *= value;
    }
    return multiplier;
  }

  function classifyMultipliers(scores, compute) {
    const profile = { weak: [], resist: [], immune: [], neutral: [] };
    for (const type of (scores && scores.types) || []) {
      const multiplier = compute(type);
      const entry = { type, mult: multiplier };
      if (multiplier === 0) profile.immune.push(entry);
      else if (multiplier > 1) profile.weak.push(entry);
      else if (multiplier < 1) profile.resist.push(entry);
      else profile.neutral.push(entry);
    }
    return profile;
  }

  function defensiveProfile(scores, defendTypes) {
    return classifyMultipliers(scores, (attackType) => (
      typeEffectiveness(scores && scores.chart, attackType, defendTypes)
    ));
  }

  function offensiveProfile(scores, attackTypes) {
    const attackers = (Array.isArray(attackTypes) ? attackTypes : [attackTypes])
      .filter(Boolean);
    return classifyMultipliers(scores, (defendType) => {
      if (attackers.length === 0) return 1;
      let best = null;
      for (const attackType of attackers) {
        const row = scores && scores.chart ? scores.chart[attackType] : null;
        const value = row ? row[defendType] : undefined;
        const multiplier = typeof value === 'number' && Number.isFinite(value) ? value : 1;
        if (best == null || multiplier > best) best = multiplier;
      }
      return best == null ? 1 : best;
    });
  }

  function spriteHtml(spriteId, alt, escapeFn, size, fallbackLabel, dex, shiny = false) {
    const esc = typeof escapeFn === 'function'
      ? escapeFn
      : (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const rawSpriteId = spriteId == null ? '' : String(spriteId);
    const rawDex = dex == null ? rawSpriteId : String(dex);
    const safeAlt = esc(alt == null ? '' : alt);
    const safeFallback = esc(fallbackLabel == null ? '' : fallbackLabel);
    const sizeClass = SPRITE_SIZES.includes(size) ? ` sprite-${size}` : '';
    const base = shiny ? 'https://pokecatch-online.app/assets/pokemon/shiny/' : SPRITE_BASE;
    const url = `${base}${encodeURIComponent(rawSpriteId)}.png`;
    return (
      `<span class="sprite${sizeClass}">`
      + `<span class="sprite-fallback" role="img" aria-label="${safeFallback}">`
      + '<span class="sprite-fallback-ball" aria-hidden="true"></span>'
      + `<span class="sprite-fallback-dex" aria-hidden="true">#${esc(rawDex)}</span>`
      + '</span>'
      + `<img src="${esc(url)}" alt="${safeAlt}" loading="lazy" decoding="async" `
      + 'onload="this.closest(\'.sprite\').classList.add(\'is-loaded\')" '
      + 'onerror="this.closest(\'.sprite\').classList.add(\'is-missing\');this.remove()">'
      + '</span>'
    );
  }

  function effectivePokemonHp(pokemon) {
    if (!pokemon || typeof pokemon !== 'object') return NaN;
    if (pokemon.hp != null && Number.isFinite(Number(pokemon.hp))) {
      return Number(pokemon.hp);
    }
    if (
      pokemon.stats
      && pokemon.stats.hp != null
      && Number.isFinite(Number(pokemon.stats.hp))
    ) {
      return Number(pokemon.stats.hp);
    }
    return NaN;
  }

  function bossDotContribution(dotWeight, bossTick) {
    if (dotWeight == null || bossTick == null) return null;
    const weight = Number(dotWeight);
    const tick = Number(bossTick);
    if (!Number.isFinite(weight) || !Number.isFinite(tick)) return null;
    return weight * tick;
  }

  function loadErrorMessage(I18n, lang) {
    const fallback = 'Unable to load score data. Please refresh and try again.';
    if (!I18n || typeof I18n !== 'object') return fallback;
    if (I18n.ui && typeof I18n.ui === 'object') {
      return I18n.ui['empty.loadError'] || fallback;
    }
    const dictionary = I18n[lang]
      || (lang === 'zh-Hans' || lang === 'zh' ? I18n.zh : null)
      || (lang === 'zh-Hant' ? I18n.zh : null)
      || I18n.en
      || I18n.zh;
    return (dictionary && dictionary['empty.loadError']) || fallback;
  }

  function isReservedInPageHash(hash) {
    return String(hash || '') === '#main';
  }

  function createMatchupLoader(doc, win, scores, onChange) {
    const states = new Map();
    const status = (mode) => !mode || !scores.matchups ? 'ready' : states.get(mode) || 'idle';

    function load(mode, retry = false) {
      const current = status(mode);
      if (current !== 'idle' && !(retry && current === 'error')) return;
      const revision = scores.matchups[mode];
      if (!ASSET_REVISION.test(revision)) {
        states.set(mode, 'error');
        return;
      }

      const id = mode + '-' + revision;
      const entities = Array.isArray(scores[mode]) ? scores[mode] : [scores[mode]];
      const script = doc.createElement('script');
      let settled = false;
      states.set(mode, 'loading');

      function finish(result) {
        if (settled) return;
        settled = true;
        win.clearTimeout(timeout);
        script.remove();
        states.set(mode, result);
        onChange(mode);
      }

      script.src = 'matchups/' + id + '.js';
      script.onload = () => {
        if (settled) return;
        const rows = win.PokeCatchScorerMatchups?.[id];
        if (Array.isArray(rows) && rows.length === entities.length
          && rows.every((details) => Array.isArray(details) && details.length === scores.pokemon.length)) {
          entities.forEach((entity, index) => { entity.x = rows[index]; });
          delete win.PokeCatchScorerMatchups[id];
          finish('ready');
        } else {
          finish('error');
        }
      };
      script.onerror = () => finish('error');
      // The graduation Boss file includes detailed team and solo matchup data.
      // Give its larger transfer more time on slow connections.
      const waitMs = mode === 'bosses' && usesGraduation(scores) ? 90_000 : 30_000;
      const timeout = win.setTimeout(script.onerror, waitMs);
      doc.head.appendChild(script);
    }

    return { status, load };
  }

  function createLocaleLoader(doc, win, I18n, options) {
    const opts = options || {};
    const basePath = typeof opts.basePath === 'string' ? opts.basePath : 'locales/';
    const version = typeof opts.version === 'string' ? opts.version : '';
    const protocol = win && win.location && typeof win.location.protocol === 'string'
      ? win.location.protocol
      : '';
    const assetVersion = protocol !== 'file:' ? version : '';
    const loaded = new Map();
    const pending = new Map();

    function loadAsset(code, suffix, registryName) {
      return new Promise((resolve, reject) => {
        const script = doc.createElement('script');
        let settled = false;

        function finish(error, value) {
          if (settled) return;
          settled = true;
          if (timeout != null && typeof win.clearTimeout === 'function') {
            win.clearTimeout(timeout);
          }
          if (typeof script.remove === 'function') script.remove();
          if (error) reject(error);
          else resolve(value);
        }

        script.src = I18n.localeAssetUrl(code, suffix, assetVersion, basePath);
        script.onload = () => {
          const registry = win[registryName];
          const value = registry && registry[code];
          if (registry) delete registry[code];
          if (!value || typeof value !== 'object') {
            finish(new Error(`Invalid locale asset: ${code}.${suffix}`));
            return;
          }
          finish(null, value);
        };
        script.onerror = () => finish(new Error(`Unable to load locale asset: ${code}.${suffix}`));
        const timeout = typeof win.setTimeout === 'function'
          ? win.setTimeout(
            () => finish(new Error(`Timed out loading locale asset: ${code}.${suffix}`)),
            30000,
          )
          : null;
        doc.head.appendChild(script);
      });
    }

    function load(code) {
      const normalized = (I18n && I18n.normalizeLocale(code)) || (I18n && I18n.DEFAULT_LOCALE) || 'en';
      if (loaded.has(normalized)) return Promise.resolve(loaded.get(normalized));
      if (pending.has(normalized)) return pending.get(normalized);
      const promise = Promise.all([
        loadAsset(normalized, 'ui', 'PokeCatchScorerLocaleUi'),
        loadAsset(normalized, 'names', 'PokeCatchScorerLocaleNames'),
      ]).then(([ui, namesAsset]) => {
        if (
          !ui
          || typeof ui !== 'object'
          || !namesAsset
          || typeof namesAsset !== 'object'
          || !namesAsset.names
          || typeof namesAsset.names !== 'object'
        ) {
          throw new Error(`Invalid locale pack: ${normalized}`);
        }
        const pack = { code: normalized, ui, names: namesAsset.names };
        loaded.set(normalized, pack);
        pending.delete(normalized);
        return pack;
      }).catch((error) => {
        pending.delete(normalized);
        throw error;
      });
      pending.set(normalized, promise);
      return promise;
    }

    return {
      load,
      get: (code) => loaded.get((I18n && I18n.normalizeLocale(code)) || '') || null,
    };
  }

  function createScoreLoader(doc, win, assets, onChange, validate = () => true) {
    const states = new Map();
    const values = new Map();

    function status(key) {
      return key && assets && Object.hasOwn(assets, key) ? states.get(key) || 'idle' : 'ready';
    }

    function load(key, retry = false) {
      const current = status(key);
      if (current !== 'idle' && !(retry && current === 'error')) return;
      const revision = assets[key];
      if (typeof revision !== 'string' || !ASSET_REVISION.test(revision)) {
        states.set(key, 'error');
        return;
      }

      const id = key + '-' + revision;
      const script = doc.createElement('script');
      let settled = false;
      states.set(key, 'loading');

      function finish(ready) {
        if (settled) return;
        settled = true;
        win.clearTimeout(timeout);
        script.remove();
        states.set(key, ready ? 'ready' : 'error');
        onChange(key);
      }

      script.src = 'scores/' + id + '.js';
      script.onload = () => {
        if (settled) return;
        const registry = win.PokeCatchScorerScoreAssets;
        const value = registry?.[id];
        if (registry) delete registry[id];
        const ready = value != null && validate(key, value);
        if (ready) values.set(key, value);
        finish(ready);
      };
      script.onerror = () => finish(false);
      const timeout = win.setTimeout(script.onerror, 30000);
      doc.head.appendChild(script);
    }

    return { status, load, get: (key) => values.get(key) };
  }

  function prefetchScoreAssets(doc, win, scores, scoreStatus) {
    const connection = win.navigator?.connection;
    if (!scores.assets || !['http:', 'https:'].includes(win.location?.protocol)
      || connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType)
      || typeof win.requestAnimationFrame !== 'function') return;
    if (!doc.createElement('link').relList?.supports?.('prefetch')) return;

    const queue = [];

    for (const key of MATRIX_MODES) {
      const revision = scores.assets[key];
      if (typeof revision === 'string' && ASSET_REVISION.test(revision)) {
        queue.push({ url: 'scores/' + key + '-' + revision + '.js', status: () => scoreStatus(key) });
      }
    }

    function scheduleNext() {
      if (!queue.length) return;
      if (typeof win.requestIdleCallback === 'function') {
        win.requestIdleCallback(prefetchNext, { timeout: 1000 });
      } else {
        win.setTimeout(prefetchNext, 0);
      }
    }

    function prefetchNext() {
      let asset = queue.shift();
      while (asset && asset.status() !== 'idle') asset = queue.shift();
      if (!asset) return;
      const link = doc.createElement('link');
      link.rel = 'prefetch';
      link.href = asset.url;
      link.fetchPriority = 'low';
      const finish = () => {
        link.onload = null;
        link.onerror = null;
        win.clearTimeout(timeout);
        link.remove();
        scheduleNext();
      };
      link.onload = finish;
      link.onerror = finish;
      const timeout = win.setTimeout(finish, 30000);
      doc.head.appendChild(link);
    }

    win.requestAnimationFrame(() => win.requestAnimationFrame(scheduleNext));
  }

  async function init(options) {
    const opts = options || {};
    const win = opts.window || root;
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    if (!doc) return null;
    const byId = (id) => doc.getElementById(id);

    function readStorage(key) {
      try {
        return win.localStorage ? win.localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    }

    function writeStorage(key, value) {
      try {
        if (win.localStorage) win.localStorage.setItem(key, value);
      } catch {
        // Storage can be disabled on restricted origins.
      }
    }

    function showLoadError(errorLang) {
      const target = byId('top') || byId('app');
      if (!target) return;
      const notice = doc.createElement('div');
      notice.className = 'data-status';
      const message = doc.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = loadErrorMessage(null, errorLang);
      const retry = doc.createElement('button');
      retry.className = 'button';
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => win.location.reload());
      notice.append(message, retry);
      target.replaceChildren(notice);
    }

    const State = win.PokeCatchScorerState || root.PokeCatchScorerState;
    const I18n = win.PokeCatchScorerI18n || root.PokeCatchScorerI18n;
    const scores = win.SCORES
      || (typeof window !== 'undefined' && window.SCORES)
      || root.SCORES
      || null;
    if (!State || !I18n || !scores) {
      const errorLang = I18n && typeof I18n.detectLocale === 'function'
        ? I18n.detectLocale(win.navigator, readStorage('lang'))
        : (readStorage('lang') || 'en');
      showLoadError(errorLang);
      return null;
    }

    const escapeHtml = State.escapeHtml;
    const graduation = usesGraduation(scores);
    const els = {
      html: doc.documentElement,
      app: byId('app'),
      main: byId('main'),
      tabs: byId('tabs'),
      search: byId('search'),
      searchLabel: byId('search-label'),
      searchClear: byId('search-clear'),
      types: byId('types'),
      rarity: byId('rarity'),
      megaToggle: byId('mega-toggle'),
      region: byId('region'),
      regionWrap: byId('region-wrap'),
      regionLabel: byId('region-label'),
      biomeChips: byId('biome-chips'),
      biomeAll: byId('biome-all'),
      biomeWrap: byId('biome-wrap'),
      biomeLabel: byId('biome-label'),
      fields: byId('fields'),
      fieldsWrap: byId('fields-wrap'),
      fieldsLabel: byId('fields-label'),
      typesLabel: byId('types-label'),
      rarityLabel: byId('rarity-label'),
      reset: byId('reset'),
      filterToggle: byId('filter-toggle'),
      filterToggleLabel: byId('filter-toggle-label'),
      filterCount: byId('filter-count'),
      filterOptions: byId('filter-options'),
      lang: byId('lang'),
      theme: byId('theme'),
      themeLabel: byId('theme-label'),
      help: byId('help'),
      helpLabel: byId('help-label'),
      helpPanel: byId('help-panel'),
      helpTitle: byId('help-title'),
      helpScale: byId('help-scale'),
      helpMedian: byId('help-median'),
      helpFilters: byId('help-filters'),
      helpFull: byId('help-full'),
      helpOffline: byId('help-offline'),
      helpRegionNote: byId('help-region-note'),
      helpLink: byId('help-link'),
      build: byId('build'),
      title: byId('overall-title'),
      sub: byId('overall-sub'),
      filterSummary: byId('filter-summary'),
      forecasts: byId('forecasts'),
      forecastTitle: byId('forecast-title'),
      forecastHint: byId('forecast-hint'),
      forecastTarget: byId('forecast-target'),
      forecastResults: byId('forecast-results'),
      top: byId('top'),
      boardsJump: byId('boards-jump'),
      boards: byId('boards'),
      status: byId('status'),
      resultsPanel: byId('results-panel'),
      dialog: byId('dialog'),
      dialogTitle: byId('dialog-title'),
      dialogSprite: byId('dialog-sprite'),
      dialogTags: byId('dialog-tags'),
      dialogScore: byId('dialog-score'),
      dialogEyebrow: byId('dialog-eyebrow'),
      dialogNav: byId('detail-nav'),
      dialogBody: byId('dialog-body'),
      dialogClose: byId('dialog-close'),
      headerActions: doc.querySelector('.header-actions'),
      filtersSection: doc.querySelector('.filters'),
      skipLink: doc.querySelector('.skip-link'),
      descriptionMeta: doc.querySelector('meta[name="description"]'),
    };

    const localeLoader = createLocaleLoader(doc, win, I18n, {
      version: I18n.localeAssetVersion(doc),
    });
    const loadedLocales = new Map();
    let lang = I18n.preferredLocale(win);
    let dictionary = {};
    let names = null;

    async function activateLocale(value) {
      const code = I18n.normalizeLocale(value) || I18n.DEFAULT_LOCALE;
      const pack = await localeLoader.load(code);
      if (
        !pack
        || !pack.ui
        || typeof pack.ui !== 'object'
        || !pack.names
        || typeof pack.names !== 'object'
      ) {
        throw new Error(`Invalid locale pack: ${code}`);
      }
      if (
        !Array.isArray(pack.names.pokemon)
        || pack.names.pokemon.length !== (scores.pokemon || []).length
      ) {
        throw new Error(`Invalid localized Pokémon names: ${code}`);
      }
      if (
        !Array.isArray(pack.names.moves)
        || (scores.moves && pack.names.moves.length !== scores.moves.length)
      ) {
        throw new Error(`Invalid localized move names: ${code}`);
      }
      if (
        !Array.isArray(pack.names.trainers)
        || pack.names.trainers.length !== (scores.league || []).length
      ) {
        throw new Error(`Invalid localized trainer names: ${code}`);
      }
      if (!pack.names.biomes || typeof pack.names.biomes !== 'object') {
        throw new Error(`Invalid localized biome names: ${code}`);
      }
      if (!pack.names.regions || typeof pack.names.regions !== 'object') {
        throw new Error(`Invalid localized region names: ${code}`);
      }
      loadedLocales.set(code, pack);
      lang = code;
      dictionary = pack.ui;
      names = pack.names;
      return pack;
    }

    function detectTheme() {
      return readStorage('theme') === 'dark' ? 'dark' : 'light';
    }

    let theme = detectTheme();
    const biomes = scores.biomes || [];
    const biomeIds = biomes.map((biome) => biome.id);

    function parseViewState(hash) {
      const next = State.parseHash(hash, scores.regions, biomes);
      if (next.tab !== 'bosses' && next.tab !== 'league') next.region = '';
      const fieldSet = new Set(Array.isArray(next.fields) ? next.fields : []);
      next.fields = State.MODES.filter((mode) => fieldSet.has(mode));
      if (next.fields.length === 0) next.fields = State.DEFAULT_FIELDS.slice();
      const typeSet = new Set(Array.isArray(next.types) ? next.types : []);
      next.types = State.TYPES.filter((type) => typeSet.has(type));
      const raritySet = new Set(Array.isArray(next.rarity) ? next.rarity : []);
      next.rarity = State.RARITIES.filter((rarity) => raritySet.has(rarity));
      next.q = next.q == null ? '' : String(next.q);
      next.mega = next.mega !== false;
      return next;
    }

    let state = parseViewState(win.location?.hash);
    const boost = formatPercent(scores.constants?.tasteCap ?? 0.2, 2);
    const penalty = formatPercent(scores.constants?.tasteDislike ?? 0.2, 2);
    const fullShinyBonus = scores.constants?.fullShinyBonus ?? 0;
    const buildEffects = {
      shiny: '+' + formatPercent(fullShinyBonus, 2),
      up: '+' + boost,
      down: '−' + penalty,
    };
    const pokemonIndexByRef = new WeakMap();
    (scores.pokemon || []).forEach((entry, index) => pokemonIndexByRef.set(entry, index));
    const moveIndexByRef = new WeakMap();
    (scores.moves || []).forEach((entry, index) => moveIndexByRef.set(entry, index));
    const trainerIndexByRef = new WeakMap();
    (scores.league || []).forEach((entry, index) => trainerIndexByRef.set(entry, index));
    let globalGrades = buildModeGrades(scores, State);
    let modeGrades = globalGrades;
    let initialRenderReady = false;
    let prefetchScheduled = false;
    const scoreLoader = createScoreLoader(doc, win, scores.assets, refreshScoreViews, validateScoreAsset);

    const ui = {
      forecastIndex: {},
      forecastPreset: 'regular',
      topLimits: { ...INITIAL_TOP },
      columnRowLimits: {},
      columnPageLimits: {
        bosses: COLUMN_PAGE_INITIAL,
        league: COLUMN_PAGE_INITIAL,
      },
    };
    let dialogState = null;
    let tastePopover = null;
    const matchupLoader = createMatchupLoader(doc, win, scores, refreshMatchupViews);

    function matrixKey(mode) {
      return MATRIX_MODES.includes(mode) ? mode : null;
    }

    function selectedBiomes() {
      return biomes.filter((biome) => state.biomes.includes(biome.id));
    }

    function biomeScoreLabel() {
      if (state.biomes.length === 0) return t('tabs.biomes');
      if (state.biomes.length === 1) return localizedBiomeName(biomes.find((biome) => biome.id === state.biomes[0]));
      return t('score.biomesCombined');
    }

    function scopedMode() {
      if (state.tab === 'biomes' && state.biomes.length) return 'biomes';
      return state.region && (state.tab === 'bosses' || state.tab === 'league') ? state.tab : null;
    }

    function scopedGrades() {
      const mode = scopedMode();
      if (!mode) return globalGrades;
      const opponents = mode === 'biomes' ? selectedBiomes()
        : scores[mode].filter((entry) => entry.region === state.region);
      const grades = State.meanGrades(opponents);
      return { ...globalGrades, [mode]: graduation && usesCombinedGrade(mode) ? combinedGrades(grades) : grades };
    }

    function validateScoreAsset(key, value) {
      if (key === 'forecasts') return State.validForecasts(scores, value);
      if (key === 'moves') return Array.isArray(value) && value.length === names?.moves?.length;
      if (key === 'pokemon-details') return Array.isArray(value) && value.length === scores.pokemon.length
        && value.every((row) => STAT_KEYS.every((stat) => Number.isFinite(row?.stats?.[stat]))
          && Array.isArray(row.mv) && row.mv.every((index) => Number.isInteger(index)
            && index >= 0 && index < names?.moves?.length));
      const mode = key;
      if (!MATRIX_MODES.includes(mode) || !Array.isArray(value) || value.length !== scores[mode].length) {
        return false;
      }
      const fields = mode === 'league' ? ['o'] : ['o', 'd'];
      if (graduation && usesCombinedGrade(mode)) fields.push('g');
      return value.every((row) => fields.every((field) => (
        Array.isArray(row?.[field]) && row[field].length === scores.pokemon.length
      )) && (row.costs == null || (mode === 'league' && Array.isArray(row.costs)
        && row.costs.length === scores.pokemon.length
        && row.costs.every((cost) => cost === null || Number.isFinite(cost))))
        && (!graduation || !usesCombinedGrade(mode)
          || row.g.every((grade) => grade === null || Number.isFinite(grade))));
    }

    function requestViewScores() {
      scoreLoader.load(matrixKey(state.tab));
    }

    function refreshScoreViews(key) {
      if (key === 'forecasts') {
        if (initialRenderReady) renderForecasts();
        return;
      }
      const asset = scoreLoader.get(key);
      if (asset) {
        if (key === 'moves') {
          scores.moves = asset;
          asset.forEach((entry, index) => moveIndexByRef.set(entry, index));
        } else if (key === 'pokemon-details') {
          scores.pokemon.forEach((pokemon, index) => Object.assign(pokemon, asset[index]));
        } else {
          scores[key].forEach((entry, index) => Object.assign(entry, asset[index]));
          if (graduation && !aggregateForMode(scores, key)) {
            globalGrades = buildModeGrades(scores, State);
            modeGrades = scopedGrades();
            if (initialRenderReady) {
              renderResults();
              renderDetail({ scoresOnly: true });
              return;
            }
          }
        }
      }
      if (!initialRenderReady) return;
      if (key === scopedMode()) {
        render();
        renderDetail({ scoresOnly: true });
        return;
      }
      if (state.tab === 'league' && key === matrixKey('league')) renderResults();
      else if (key === matrixKey(state.tab) && els.boards) {
        els.boards.innerHTML = renderBoards(filterCandidates(scores, State, state, searchNamesForPokemon));
      }
      if (!dialogState) return;
      for (const section of ['stats', 'moves', 'formula', 'matchups']) {
        if (detailScoreKeys(section).includes(key)) refreshDetailSection(section, key);
      }
    }

    let typeTooltipCache = { lang: null, map: null };

    function t(key, vars) {
      const active = dictionary[key];
      const fallbackDictionary = loadedLocales.get(I18n.DEFAULT_LOCALE)?.ui || {};
      const fallback = fallbackDictionary[key] != null ? fallbackDictionary[key] : key;
      let text = active != null ? active : fallback;
      if (vars && typeof vars === 'object') {
        text = String(text).replace(/\{(\w+)\}/g, (match, name) => (
          Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
        ));
      }
      return String(text);
    }

    function localizedName(nameMap, fallback) {
      if (!nameMap || typeof nameMap !== 'object') {
        return fallback == null ? '' : String(fallback);
      }
      const legacyZh = lang === 'zh-Hans' || lang === 'zh-Hant' ? nameMap.zh : null;
      const value = nameMap[lang] != null
        ? nameMap[lang]
        : (legacyZh != null
          ? legacyZh
          : (nameMap.en != null ? nameMap.en : nameMap.zh));
      if (value == null) return fallback == null ? '' : String(fallback);
      return String(value);
    }

    function pokemonName(pokemon) {
      if (!pokemon) return '';
      const index = pokemonIndexByRef.get(pokemon);
      const localized = index == null ? null : names?.pokemon?.[index];
      if (localized != null) return String(localized);
      return localizedName(
        pokemon.names,
        pokemon.dex == null ? '' : `#${pokemon.dex}`,
      );
    }

    function moveName(move) {
      if (!move) return t('detail.noMove');
      const index = moveIndexByRef.get(move);
      const localized = index == null ? null : names?.moves?.[index];
      if (localized != null) return String(localized);
      return localizedName(move.names, move.id);
    }

    function localizedBiomeName(biome) {
      if (!biome) return '';
      const key = biome.id;
      const localized = key == null ? null : names?.biomes?.[key];
      if (localized != null) return String(localized);
      return localizedName(biome.names, key == null ? '' : String(key));
    }

    function localizedTrainerName(trainer) {
      if (!trainer) return t('entity.trainer');
      const index = trainerIndexByRef.get(trainer);
      const localized = index == null ? null : names?.trainers?.[index];
      if (localized != null) return String(localized);
      return localizedName(trainer.name, t('entity.trainer'));
    }

    function alternateName(kind, index, activeName) {
      if (index == null || index < 0) return '';
      const priority = I18n.LOCALE_CODES.includes('en')
        ? ['en', ...I18n.LOCALE_CODES.filter((code) => code !== 'en')]
        : I18n.LOCALE_CODES.slice();
      for (const code of priority) {
        if (code === lang) continue;
        const pack = loadedLocales.get(code);
        const candidate = pack?.names?.[kind]?.[index];
        if (typeof candidate === 'string' && candidate && candidate !== activeName) {
          return candidate;
        }
      }
      return '';
    }

    function searchNamesForPokemon(index, entry) {
      const values = [];
      for (const pack of loadedLocales.values()) {
        const value = pack.names?.pokemon?.[index];
        if (typeof value === 'string' && value) values.push(value);
      }
      if (graduation && Number.isInteger(entry?.owner)) {
        const type = entry.types?.[0];
        if (type) values.push(typeLabel(type), `Arceus (${type})`);
        if (type === 'rock') values.push('Arceus (Boulder)');
      }
      return values;
    }

    function activeTaste(index) {
      return scores.pokemon[index]?.taste ?? null;
    }

    function activePokemonHp(index) {
      const pokemon = scores.pokemon[index];
      if (!pokemon) return NaN;
      if (Number.isFinite(pokemon.hp5)) return pokemon.hp5;
      return effectivePokemonHp(pokemon);
    }

    function regionName(key) {
      if (!key) return t('filters.regionAll');
      const localized = names?.regions?.[key];
      if (localized != null) return String(localized);
      const region = (scores.regions || []).find((entry) => entry.key === key);
      return region ? localizedName(region.names, key) : String(key);
    }

    function typeLabel(type) {
      return t(`type.${type}`);
    }

    function categoryLabel(category) {
      return t(`category.${category}`);
    }

    function statusLabel(status) {
      return status ? t(`status.${status}`) : t('status.none');
    }

    function modeLabel(mode) {
      return t(`mode.${mode}`);
    }

    function modeShortLabel(mode) {
      return t(`mode.short.${mode}`);
    }

    function moveDisplay(moveIndex) {
      const move = Number.isInteger(moveIndex) && moveIndex >= 0
        ? scores.moves?.[moveIndex]
        : null;
      if (!move) return t('detail.noMove');
      return `${moveName(move)} · ${typeLabel(move.type)}`;
    }

    function selectedModes() {
      const selected = new Set(Array.isArray(state.fields) ? state.fields : []);
      return State.MODES.filter((mode) => selected.has(mode));
    }

    function selectedWeights() {
      const modes = selectedModes();
      const total = modes.reduce((sum, mode) => sum + State.MODE_WEIGHTS[mode], 0);
      return modes.map(mode => ({ mode, share: formatPercent(State.MODE_WEIGHTS[mode] / total) }));
    }

    function bossPool() {
      return (scores.bosses || [])
        .map((boss, index) => ({ boss, index }))
        .filter(({ boss }) => !state.region || boss.region === state.region);
    }

    function leaguePool() {
      return (scores.league || [])
        .map((trainer, index) => ({ trainer, index }))
        .filter(({ trainer }) => !state.region || trainer.region === state.region);
    }

    function leagueAvgCost(index) {
      let sum = 0;
      let count = 0;
      for (const trainer of scores.league || []) {
        if (state.region && trainer.region !== state.region) continue;
        const total = State.totalCostRatio(trainer, index);
        if (total != null) {
          sum += total;
          count += 1;
        }
      }
      return count > 0 ? sum / count : null;
    }

    function resetUiLimits() {
      ui.topLimits = { ...INITIAL_TOP };
      ui.columnRowLimits = {};
      ui.columnPageLimits = {
        bosses: COLUMN_PAGE_INITIAL,
        league: COLUMN_PAGE_INITIAL,
      };
    }

    function persistHash() {
      const nextHash = `#${State.serializeHash(state)}`;
      try {
        if (win.history && typeof win.history.replaceState === 'function') {
          win.history.replaceState(null, '', nextHash);
        } else if (win.location) {
          win.location.hash = nextHash;
        }
      } catch {
        if (win.location) win.location.hash = nextHash;
      }
    }

    function setText(node, text) {
      if (node) node.textContent = text;
    }

    function setAttr(node, name, value) {
      if (node) node.setAttribute(name, value);
    }

    function typeTooltips() {
      if (typeTooltipCache.lang === lang && typeTooltipCache.map) {
        return typeTooltipCache.map;
      }
      const map = {};
      const separator = t('common.listSeparator');
      for (const type of scores.types || State.TYPES) {
        const profile = defensiveProfile(scores, [type]);
        const weak = profile.weak.map((entry) => typeLabel(entry.type)).join(separator) || '—';
        const resist = profile.resist.map((entry) => typeLabel(entry.type)).join(separator) || '—';
        const immune = profile.immune.map((entry) => typeLabel(entry.type)).join(separator) || '—';
        map[type] = t('type.tooltipDefense', {
          type: typeLabel(type),
          weak,
          resist,
          immune,
        });
      }
      typeTooltipCache = { lang, map };
      return map;
    }

    function typeBadgeHtml(type, title) {
      const label = typeLabel(type);
      const safeType = escapeHtml(type);
      const safeLabel = escapeHtml(label);
      const safeTitle = escapeHtml(title || label);
      return `<span class="type-badge type-${safeType}" title="${safeTitle}">${safeLabel}</span>`;
    }

    function typeBadgesForTypes(types, withTooltip) {
      const list = Array.isArray(types) ? types : [];
      if (!withTooltip) {
        return list.map((type) => typeBadgeHtml(type)).join('');
      }
      const tips = typeTooltips();
      return list.map((type) => typeBadgeHtml(type, tips[type] || typeLabel(type))).join('');
    }

    function gaugeHtml(label, value, colorClass) {
      const finite = value != null && Number.isFinite(Number(value));
      const pct = finite ? Math.max(0, Math.min(100, (Number(value) / 200) * 100)) : 0;
      return `<span class="gauge">`
        + `<span class="gauge-label">${escapeHtml(label)}</span>`
        + `<span class="gauge-track" aria-hidden="true"><span class="gauge-fill ${escapeHtml(colorClass || '')}" style="width:${pct.toFixed(1)}%"></span></span>`
        + `<span class="gauge-value">${escapeHtml(finite ? formatScore(value) : '—')}</span>`
        + '</span>';
    }

    function applyTheme() {
      if (els.html) {
        els.html.dataset.theme = theme;
        els.html.style.colorScheme = theme;
      }
      const meta = doc.querySelector('meta[name="color-scheme"]');
      if (meta) {
        meta.setAttribute('content', theme === 'light' ? 'light dark' : 'dark light');
      }
    }

    function syncLanguageOptions() {
      if (!els.lang) return;
      const active = I18n.localeByCode(lang);
      const tagName = String(els.lang.tagName || '').toLowerCase();
      if (tagName !== 'select') {
        setText(els.lang, active ? active.label : lang);
        return;
      }
      if (!els.lang.options || els.lang.options.length !== I18n.LOCALES.length) {
        els.lang.textContent = '';
        for (const locale of I18n.LOCALES) {
          const option = doc.createElement('option');
          option.value = locale.code;
          option.textContent = locale.label;
          els.lang.appendChild(option);
        }
      }
      els.lang.value = lang;
    }

    function applyStaticLabels() {
      doc.title = `${t('site.title')} · ${t(`tabs.${state.tab}`)}`;
      const activeLocale = I18n.localeByCode(lang);
      setAttr(els.html, 'lang', activeLocale ? activeLocale.htmlLang : lang);
      setText(els.skipLink, t('skipToContent'));
      setAttr(els.headerActions, 'aria-label', t('header.actions'));
      setAttr(els.filtersSection, 'aria-label', t('filters.ariaLabel'));
      setAttr(els.tabs, 'aria-label', t('tabs.ariaLabel'));
      if (els.descriptionMeta) {
        els.descriptionMeta.setAttribute('content', t('site.description'));
      }
      const meta = scores.meta || {};
      const fullClientSha = meta.clientSha != null ? String(meta.clientSha) : '—';
      const shortClientSha = fullClientSha.length > 8
        ? fullClientSha.slice(0, 8)
        : fullClientSha;
      const stamp = doc.querySelector('meta[name="site-commit"]')?.getAttribute('content') ?? '';
      const commit = /^[0-9a-f]{40}$/.test(stamp) ? stamp : '';
      const buildLabel = t('header.build', {
        version: meta.version != null ? meta.version : '—',
        built: meta.built != null ? meta.built : '—',
        clientVersion: meta.clientVersion != null ? meta.clientVersion : '—',
        clientSha: shortClientSha,
      });
      const suffix = commit ? ' · ' + t('header.commit', { sha: commit.slice(0, 8) }) : '';
      setText(els.build, buildLabel + suffix);
      if (els.build) {
        els.build.title = (commit ? [fullClientSha, t('header.commit', { sha: commit })] : [fullClientSha]).join('\n');
      }
      syncLanguageOptions();
      setAttr(els.lang, 'aria-label', t('header.switchLang'));
      if (els.lang) els.lang.title = t('header.switchLang');

      const themeLabel = theme === 'dark' ? t('header.themeLight') : t('header.themeDark');
      const themeAction = theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark');
      setText(els.themeLabel, themeLabel);
      setAttr(els.theme, 'aria-label', themeAction);
      if (els.theme) els.theme.title = themeAction;

      setText(els.helpLabel, t('header.help'));
      setAttr(els.help, 'aria-label', t('header.help'));
      if (els.help) els.help.title = t('header.help');
      if (els.helpPanel && els.help) {
        els.help.setAttribute('aria-expanded', els.helpPanel.hidden ? 'false' : 'true');
      }
      setText(els.helpTitle, t('help.title'));
      setText(els.helpScale, t(graduation ? 'graduation.scale' : 'help.scale'));
      setText(els.helpMedian, t('help.median'));
      setText(els.helpFilters, t('help.filters'));
      setText(els.helpFull, t(graduation ? 'graduation.build' : 'help.full', buildEffects));
      setText(els.helpOffline, t('help.offline'));
      setText(els.helpRegionNote, t('help.regionNote'));
      setText(els.helpLink, t('help.link'));
      if (els.helpLink) els.helpLink.hidden = graduation;

      setText(els.searchLabel, t('filters.searchLabel'));
      setText(els.typesLabel, t('filters.typesLabel'));
      setText(els.rarityLabel, t('filters.rarityLabel'));
      setText(els.megaToggle, t('filters.mega'));
      setAttr(els.megaToggle, 'aria-label', t('filters.megaLabel'));
      if (els.megaToggle) els.megaToggle.title = t('filters.megaHint');
      setText(els.regionLabel, t('filters.regionLabel'));
      setText(els.biomeLabel, t('filters.biomeLabel'));
      setText(els.fieldsLabel, t('filters.fieldsLabel'));
      setText(els.reset, t('filters.reset'));
      setText(els.filterToggleLabel, t('filters.toggle'));
      setAttr(els.search, 'aria-label', t('filters.searchLabel'));
      if (els.search) els.search.placeholder = t('filters.searchPlaceholder');
      setAttr(els.region, 'aria-label', t('filters.regionLabel'));
      setAttr(els.searchClear, 'aria-label', t('filters.searchClear'));
      if (els.searchClear) els.searchClear.title = t('filters.searchClear');
      setAttr(els.top, 'aria-label', t('results.ranking'));
      setAttr(els.boards, 'aria-label', t('results.boardsAria'));
      setAttr(els.resultsPanel, 'aria-labelledby', `tab-${state.tab}`);
      if (els.dialogNav) {
        const labels = {
          overview: t('detail.overview'),
          learnset: t('detail.learnset'),
          matchups: t('detail.matchupsShort'),
          formula: (dialogState?.tab ?? state.tab) === 'bosses' ? t('bossRecap.title') : t('detail.breakdown'),
        };
        setAttr(els.dialogNav, 'aria-label', t('detail.eyebrow'));
        for (const button of els.dialogNav.querySelectorAll('[data-detail-tab]')) {
          setText(button, labels[button.dataset.detailTab]);
        }
      }
      setAttr(els.dialogClose, 'aria-label', t('detail.closeAria'));
      if (els.dialogClose) els.dialogClose.title = t('detail.closeAria');
    }

    function syncRegionOptions() {
      if (!els.region) return;
      const needed = (scores.regions || []).length + 1;
      if (els.region.options.length !== needed) {
        els.region.textContent = '';
        const allOption = doc.createElement('option');
        allOption.value = '';
        els.region.appendChild(allOption);
        for (const region of scores.regions || []) {
          const option = doc.createElement('option');
          option.value = region.key;
          els.region.appendChild(option);
        }
      }
      els.region.options[0].textContent = t('filters.regionAll');
      (scores.regions || []).forEach((region, index) => {
        const option = els.region.options[index + 1];
        if (!option) return;
        option.value = region.key;
        option.textContent = regionName(region.key);
      });
      const valid = (scores.regions || []).some((region) => region.key === state.region);
      els.region.value = valid ? state.region : '';
    }

    function syncBiomeChips() {
      setText(els.biomeAll, t('filters.biomeAll'));
      setAttr(els.biomeAll, 'aria-pressed', String(state.biomes.length === 0));
      if (!els.biomeChips) return;
      for (const [index, button] of Array.from(els.biomeChips.children).entries()) {
        const biome = biomes[index];
        const icon = BIOME_ICONS.get(biome.id) || '◆';
        button.setAttribute('aria-pressed', String(state.biomes.includes(biome.id)));
        button.innerHTML = `<span class="biome-chip-name"><span aria-hidden="true">${icon}</span>${escapeHtml(localizedBiomeName(biome))}</span>`
          + `<span class="type-row">${typeBadgesForTypes(biome.types, false)}</span>`;
      }
    }

    function syncControls() {
      applyTheme();
      applyStaticLabels();
      if (els.tabs) {
        for (const button of els.tabs.querySelectorAll('[data-tab]')) {
          const tab = button.dataset.tab;
          setText(button.querySelector('.tab-label'), t(`tabs.${tab}`));
          const selected = tab === state.tab;
          button.setAttribute('aria-selected', selected ? 'true' : 'false');
          button.tabIndex = selected ? 0 : -1;
        }
      }
      const tips = typeTooltips();
      if (els.types) {
        for (const button of els.types.querySelectorAll('[data-type]')) {
          const type = button.dataset.type;
          button.textContent = typeLabel(type);
          button.setAttribute('aria-pressed', state.types.includes(type) ? 'true' : 'false');
          button.title = tips[type] || typeLabel(type);
        }
      }
      if (els.rarity) {
        for (const button of els.rarity.querySelectorAll('[data-rarity]')) {
          const rarity = button.dataset.rarity;
          button.textContent = t(`rarity.${rarity}`);
          button.setAttribute('aria-pressed', state.rarity.includes(rarity) ? 'true' : 'false');
        }
      }
      if (els.megaToggle) {
        els.megaToggle.setAttribute('aria-pressed', state.mega ? 'true' : 'false');
      }
      if (els.fields) {
        const onlyOne = state.fields.length <= 1;
        const weights = new Map(selectedWeights().map(({ mode, share }) => [mode, share]));
        for (const button of els.fields.querySelectorAll('[data-field]')) {
          const mode = button.dataset.field;
          const pressed = state.fields.includes(mode);
          button.textContent = pressed ? modeLabel(mode) + ' ' + weights.get(mode) : modeLabel(mode);
          button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
          const locked = pressed && onlyOne;
          if (locked) button.setAttribute('aria-disabled', 'true');
          else button.removeAttribute('aria-disabled');
          button.title = locked ? t('filters.fieldsHint') : modeLabel(mode);
        }
      }
      syncRegionOptions();
      if (els.regionWrap) {
        els.regionWrap.hidden = !(state.tab === 'bosses' || state.tab === 'league');
      }
      if (els.biomeWrap) els.biomeWrap.hidden = state.tab !== 'biomes';
      if (state.tab === 'biomes') syncBiomeChips();
      if (els.fieldsWrap) els.fieldsWrap.hidden = state.tab !== 'overall';
      if (els.search && els.search.value !== state.q) els.search.value = state.q;
      if (els.searchClear) els.searchClear.hidden = !state.q;
    }

    function buildTabs() {
      if (!els.tabs) return;
      els.tabs.textContent = '';
      for (const tab of State.TABS) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'tab';
        button.id = `tab-${tab}`;
        button.dataset.tab = tab;
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-controls', 'results-panel');
        const icon = doc.createElement('span');
        icon.className = 'tab-icon';
        icon.setAttribute('aria-hidden', 'true');
        const label = doc.createElement('span');
        label.className = 'tab-label';
        button.append(icon, label);
        button.addEventListener('click', () => selectTab(tab));
        els.tabs.appendChild(button);
      }
      els.tabs.addEventListener('keydown', handleTabKeydown);
    }

    function handleTabKeydown(event) {
      const next = adjacentTab(event, els.tabs, '[data-tab]');
      if (next) selectTab(next.dataset.tab, { focus: true });
    }

    function adjacentTab(event, list, selector) {
      const current = event.target.closest(selector);
      if (!current || !list) return null;
      const tabs = Array.from(list.querySelectorAll(selector));
      const index = tabs.indexOf(current);
      let nextIndex = null;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex == null) return;
      event.preventDefault();
      return tabs[nextIndex];
    }

    function selectTab(tab, options) {
      if (!State.TABS.includes(tab)) return;
      if (state.tab === tab) {
        if (options && options.focus) {
          const button = byId(`tab-${tab}`);
          if (button) button.focus();
        }
        return;
      }
      state.tab = tab;
      if (tab !== 'bosses' && tab !== 'league') state.region = '';
      if (tab !== 'biomes') state.biomes = [];
      resetUiLimits();
      persistHash();
      render();
      if (els.tabs && els.tabs.getBoundingClientRect().bottom < 0) {
        els.tabs.scrollIntoView({ block: 'start' });
      }
      if (options && options.focus) {
        const button = byId(`tab-${tab}`);
        if (button) button.focus();
      }
    }

    function buildChips() {
      if (els.biomeChips) {
        for (const id of biomeIds) {
          const button = doc.createElement('button');
          button.type = 'button';
          button.className = 'chip biome-chip';
          button.id = `biome-${id}`;
          button.dataset.biome = id;
          button.addEventListener('click', () => toggleFilter('biomes', id, biomeIds));
          els.biomeChips.appendChild(button);
        }
      }
      if (els.types) {
        els.types.textContent = '';
        for (const type of State.TYPES) {
          const button = doc.createElement('button');
          button.type = 'button';
          button.className = `chip type-chip type-${type}`;
          button.dataset.type = type;
          button.addEventListener('click', () => toggleFilter('types', type, State.TYPES));
          els.types.appendChild(button);
        }
      }
      if (els.rarity) {
        els.rarity.textContent = '';
        for (const rarity of State.RARITIES) {
          const button = doc.createElement('button');
          button.type = 'button';
          button.className = 'chip rarity-chip';
          button.dataset.rarity = rarity;
          button.addEventListener('click', () => toggleFilter('rarity', rarity, State.RARITIES));
          els.rarity.appendChild(button);
        }
      }
      if (els.fields) {
        els.fields.textContent = '';
        for (const mode of State.MODES) {
          const button = doc.createElement('button');
          button.type = 'button';
          button.className = 'chip mode-chip';
          button.dataset.field = mode;
          button.addEventListener('click', () => (
            toggleFilter('fields', mode, State.MODES, true)
          ));
          els.fields.appendChild(button);
        }
      }
    }

    function toggleFilter(kind, value, allowed, keepOne) {
      const current = Array.isArray(state[kind]) ? state[kind] : [];
      const selected = new Set(current);
      if (selected.has(value)) {
        if (keepOne && selected.size <= 1) return;
        selected.delete(value);
      } else {
        selected.add(value);
      }
      state[kind] = allowed.filter((item) => selected.has(item));
      resetUiLimits();
      persistHash();
      render();
    }

    function resetFilters() {
      const resetHadFocus = doc.activeElement === els.reset
        || doc.activeElement?.dataset.action === 'reset-filters';
      state.q = '';
      state.types = [];
      state.rarity = [];
      state.region = '';
      state.biomes = [];
      state.fields = State.DEFAULT_FIELDS.slice();
      state.mega = true;
      if (els.search) els.search.value = '';
      resetUiLimits();
      persistHash();
      render();
      if (resetHadFocus && els.search) els.search.focus();
    }

    function replaceBiomeSelection(ids) {
      state.biomes = ids;
      resetUiLimits();
      persistHash();
      render();
    }

    function setFiltersOpen(open) {
      if (!els.filterOptions) return;
      els.filterOptions.hidden = !open;
      setAttr(els.filterToggle, 'aria-expanded', String(open));
    }

    function jumpTo(section) {
      if (!section) return;
      section.focus({ preventScroll: true });
      section.scrollIntoView({ block: 'start' });
    }

    function clearSearch(focusSearch) {
      state.q = '';
      if (els.search) {
        els.search.value = '';
        if (focusSearch && typeof els.search.focus === 'function') els.search.focus();
      }
      resetUiLimits();
      persistHash();
      render();
    }

    function closeHelp() {
      if (!els.helpPanel) return;
      els.helpPanel.hidden = true;
      setAttr(els.help, 'aria-expanded', 'false');
    }

    function toggleHelp() {
      if (!els.helpPanel) return;
      const opening = els.helpPanel.hidden;
      els.helpPanel.hidden = !opening;
      setAttr(els.help, 'aria-expanded', opening ? 'true' : 'false');
    }

    function render() {
      modeGrades = scopedGrades();
      requestViewScores();
      syncControls();
      renderForecasts();
      renderResults();
    }

    function subtitleForTab(selected) {
      const tab = state.tab;
      if (tab === 'overall') return '';
      const counts = modeEntityCounts(scores, state);
      if (graduation && tab === 'tower') {
        const types = scores.types.length;
        return t('graduation.towerSubtitle', { floor: scores.tower.floor, count: types * (types - 1) / 2 });
      }
      if (tab === 'bosses') {
        return t('results.sub.bosses', {
          bosses: counts.bosses,
        });
      }
      if (tab === 'biomes') {
        if (selected.length === 1) return t('boards.biomeOpponents', { count: selected[0].opponents });
        if (selected.length > 1) return t('results.sub.biomesSelected', { count: selected.length });
        return t('results.sub.biomes', { biomes: biomes.length });
      }
      if (tab === 'tower') {
        return t('results.sub.tower', {
          floor: scores.tower.floor,
          opponents: scores.tower && scores.tower.opponents != null
            ? scores.tower.opponents
            : 0,
        });
      }
      if (tab === 'league') {
        return t('results.sub.league', {
          trainers: counts.trainers,
        });
      }
      return '';
    }

    function renderResults() {
      closeTastePopover();
      const selected = selectedBiomes();
      if (els.resultsPanel) els.resultsPanel.dataset.mode = state.tab;
      const title = selected.length === 1 ? t('results.title.biome', { name: localizedBiomeName(selected[0]) })
        : t(`results.title.${state.tab}`);
      const subtitle = subtitleForTab(selected);
      setText(els.title, title);
      els.title?.classList?.toggle('sr-only', state.tab !== 'biomes');
      if (els.sub) {
        els.sub.textContent = subtitle;
        els.sub.hidden = !els.sub.textContent;
      }
      const extraFilters = state.types.length
        + state.rarity.length
        + (state.mega === false ? 1 : 0);
      setText(els.filterCount, extraFilters);
      if (els.filterCount) els.filterCount.hidden = extraFilters === 0;
      if (els.reset) {
        const customModes = state.fields.length !== State.DEFAULT_FIELDS.length
          || state.fields.some((mode, index) => mode !== State.DEFAULT_FIELDS[index]);
        els.reset.hidden = !(state.q || extraFilters || state.region || state.biomes.length || customModes);
      }
      const rankingStatus = scoreStatusHtml([scopedMode()]);
      if (rankingStatus) {
        if (els.top) els.top.innerHTML = rankingStatus;
        if (els.boards) els.boards.innerHTML = '';
        if (els.boardsJump) els.boardsJump.hidden = true;
        setText(els.filterSummary, '');
        return;
      }
      const candidates = filterCandidates(scores, State, state, searchNamesForPokemon);
      const ranked = rankIndices(scores, State, modeGrades, state, searchNamesForPokemon);
      const rankingState = graduation && (state.types.length || state.rarity.length || !state.mega)
        ? { ...state, q: '', types: [], rarity: [], mega: true }
        : state.q ? { ...state, q: '' } : state;
      const rankingRows = rankingState === state
        ? ranked
        : rankIndices(scores, State, modeGrades, rankingState, searchNamesForPokemon);
      const rankingRanks = new Map(
        rankingRows.map((row, index) => [row.index, index + 1]),
      );
      const total = (scores.pokemon || []).filter((pokemon) => pokemon.ranked !== false).length;
      const summary = ranked.length === total
        ? t('results.population', { count: total })
        : t('results.matches', { count: ranked.length, total });
      if (els.boardsJump) {
        const labels = {
          bosses: 'boards.jumpBosses',
          biomes: selected.length && !graduation ? 'boards.jumpBiomeTeams' : 'boards.jumpBiomes',
          league: 'boards.jumpLeague',
        };
        const label = labels[state.tab];
        els.boardsJump.hidden = !label;
        if (label) setText(els.boardsJump, t(label));
      }
      setText(els.filterSummary, summary);
      if (els.top) {
        els.top.innerHTML = renderTop(ranked, candidates.length, rankingRanks);
      }
      if (els.boards) els.boards.innerHTML = renderBoards(candidates);
      const statusText = selected.length > 1 ? `${title} · ${subtitle} · ${summary}` : `${title} · ${summary}`;
      if (els.status && els.status.textContent !== statusText) {
        els.status.textContent = statusText;
      }
      if (els.top && !prefetchScheduled) {
        prefetchScheduled = true;
        prefetchScoreAssets(doc, win, scores, scoreLoader.status);
      }
    }

    function renderEmptyState(candidateCount) {
      const hasFilters = Boolean(
        state.q
        || state.types.length
        || state.rarity.length
        || state.mega === false
        || state.biomes.length
        || ((state.tab === 'bosses' || state.tab === 'league') && state.region),
      );
      if (candidateCount === 0) {
        return `<div class="empty-state">`
          + '<span class="empty-mark" aria-hidden="true">?</span>'
          + `<h3>${escapeHtml(t('empty.title'))}</h3>`
          + `<p>${escapeHtml(t('empty.body'))}</p>`
          + `<button type="button" class="button primary" data-action="reset-filters">${escapeHtml(t('empty.action'))}</button>`
          + '</div>';
      }
      return `<div class="empty-state">`
        + '<span class="empty-mark" aria-hidden="true">–</span>'
        + `<h3>${escapeHtml(t('empty.noScores'))}</h3>`
        + `<p>${escapeHtml(t('empty.body'))}</p>`
        + (hasFilters
          ? `<button type="button" class="button primary" data-action="reset-filters">${escapeHtml(t('empty.action'))}</button>`
          : '')
        + '</div>';
    }

    function cardTasteGroups(taste) {
      if (!taste) return [];
      const groups = [
        [Object.keys(State.tasteBoosts(taste, scores.constants?.tasteCap)), 'up', 'card.tasteLikes'],
        [taste.down ? [taste.down] : [], 'down', 'card.tasteDislikes'],
      ];
      return groups.flatMap(([stats, direction, key]) => {
        if (!stats.length) return [];
        const labels = stats.map((stat) => t(`taste.${stat}`));
        const detailed = stats.map((stat, i) => t('card.tasteStat', {
          taste: labels[i],
          stat: t(stat === 'atk' || stat === 'def' ? `stat.short.${stat}` : `stat.${stat}`),
        }));
        return [{ labels, direction, description: t(key, { tastes: detailed.join(' / ') }) }];
      });
    }

    function cardTasteButton(taste, index, name) {
      const groups = cardTasteGroups(taste);
      if (!groups.length) return '';
      const label = [name, t('detail.tasteTitle'), ...groups.map(({ description }) => description)].join(' · ');
      const rows = groups.map(({ labels, direction }) => {
        const entries = labels.map((entry) => `<span>${escapeHtml(entry)}</span>`).join('');
        return `<span class="card-taste-row taste-${direction}" aria-hidden="true">`
          + `<span>${direction === 'up' ? '▲' : '▼'}</span><span class="card-taste-labels">${entries}</span></span>`;
      }).join('');
      return `<button type="button" class="card-tastes" data-card-taste="${index}" aria-expanded="false"`
        + ` aria-label="${escapeHtml(label)}">${rows}</button>`;
    }

    function closeTastePopover() {
      if (!tastePopover) return;
      const { trigger, panel } = tastePopover;
      tastePopover = null;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-controls');
      panel.remove();
    }

    function tastePopoverContains(node) {
      return tastePopover && (tastePopover.trigger.contains(node) || tastePopover.panel.contains(node));
    }

    function positionTastePopover() {
      if (!tastePopover) return;
      const { trigger, panel } = tastePopover;
      const viewport = win.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? win.innerWidth;
      const right = left + width;
      const bottom = top + (viewport?.height ?? win.innerHeight);
      const anchor = trigger.getBoundingClientRect();
      if (anchor.bottom <= top || anchor.top >= bottom || anchor.right <= left || anchor.left >= right) {
        closeTastePopover();
        return;
      }
      const edge = 8;
      panel.style.maxWidth = `${Math.max(0, width - 2 * edge)}px`;
      panel.style.maxHeight = '';
      const size = panel.getBoundingClientRect();
      const upper = Math.min(anchor.top, bottom - edge);
      const lower = Math.max(anchor.bottom, top + edge);
      const above = Math.max(0, upper - top - edge);
      const below = Math.max(0, bottom - edge - lower);
      const flip = size.height > below && above > below;
      const space = flip ? above : below;
      panel.style.maxHeight = `${space}px`;
      panel.style.left = `${Math.max(left + edge, Math.min(anchor.right, right - edge) - size.width)}px`;
      panel.style.top = `${flip ? upper - Math.min(size.height, space) : lower}px`;
      panel.tabIndex = size.height > space ? 0 : -1;
    }

    function openTastePopover(trigger, reason) {
      if (tastePopover?.trigger === trigger) {
        if (reason) tastePopover[reason] = true;
        return;
      }
      closeTastePopover();
      const index = Number(trigger.dataset.cardTaste);
      const taste = activeTaste(index);
      if (!taste) return;
      const panel = doc.createElement('section');
      panel.className = 'card-taste-popover';
      panel.id = `card-taste-popover-${index}`;
      panel.setAttribute('aria-label', t('detail.tasteTitle'));
      const pair = cardTasteGroups(taste)
        .map(({ direction, description }) => `<span class="taste-${direction}">${escapeHtml(description)}</span>`)
        .join('');
      panel.innerHTML = `<p class="card-taste-pair">${pair}${tasteOverallHtml(taste, true)}</p>`
        + tasteComparisonHtml(taste, true);
      if (typeof panel.showPopover === 'function') panel.setAttribute('popover', 'manual');
      trigger.after(panel);
      trigger.setAttribute('aria-controls', panel.id);
      trigger.setAttribute('aria-expanded', 'true');
      tastePopover = { trigger, panel, focused: reason === 'focused', pinned: reason === 'pinned' };
      panel.showPopover?.();
      positionTastePopover();
    }

    function bindTastePopoverEvents() {
      if (!els.app) return;
      els.app.addEventListener('pointerover', (event) => {
        if (event.pointerType !== 'mouse') return;
        const trigger = event.target.closest('[data-card-taste]');
        if (trigger && !trigger.contains(event.relatedTarget)) openTastePopover(trigger);
      });
      els.app.addEventListener('pointerout', (event) => {
        if (event.pointerType !== 'mouse' || !tastePopoverContains(event.target)
          || tastePopoverContains(event.relatedTarget)) return;
        if (!tastePopover.focused && !tastePopover.pinned) closeTastePopover();
      });
      els.app.addEventListener('focusin', (event) => {
        const trigger = event.target.closest('[data-card-taste]');
        if (trigger?.matches(':focus-visible')) openTastePopover(trigger, 'focused');
        else if (tastePopover?.panel === event.target) tastePopover.focused = true;
      });
      els.app.addEventListener('focusout', (event) => {
        if (tastePopoverContains(event.target) && !tastePopoverContains(event.relatedTarget)) closeTastePopover();
      });
      win.addEventListener('resize', positionTastePopover);
      win.addEventListener('scroll', positionTastePopover, { passive: true });
      win.visualViewport?.addEventListener('resize', positionTastePopover);
      win.visualViewport?.addEventListener('scroll', positionTastePopover);
    }

    function renderCard(row, rank) {
      const pokemon = scores.pokemon[row.index];
      const name = pokemonName(pokemon);
      const band = scoreBand(row.score);
      const rankClass = rank <= 3 ? ` rank-${rank}` : '';
      const rarity = t(`rarity.${pokemon.rarity}`);
      const sub = `#${String(pokemon.dex).padStart(3, '0')} · ${rarity} · ${regionName(pokemon.region)}`;
      let gauges = '';
      let metrics = '';
      const auto = graduation && pokemon.forms?.length > 1 ? t('graduation.auto') : '';

      if (state.tab === 'overall') {
        gauges = selectedModes().map((mode) => (
          gaugeHtml(
            modeShortLabel(mode),
            State.modeScore(modeGrades[mode], row.index),
            `mode-${mode}`,
          )
        )).join('');
      } else if (graduation) {
        if (state.tab === 'tower') {
          const stats = graduationMetrics(scores.tower, row.index);
          if (Number.isFinite(stats.ko)) {
            metrics = [
              ['graduation.knockouts', formatNumber(stats.ko)],
              ['graduation.tripleWin', formatPercent(stats.win)],
            ].map(([label, value]) => (
              `<span class="metric-chip">${escapeHtml(t(label))} ${escapeHtml(value)}</span>`
            )).join('');
          }
        }
      } else if (state.tab === 'bosses') {
        gauges = gaugeHtml(t('score.offense'), modeGrades.bosses.o && modeGrades.bosses.o[row.index], 'metric-offense')
          + gaugeHtml(t('score.defense'), modeGrades.bosses.d && modeGrades.bosses.d[row.index], 'metric-defense');
      } else if (state.tab === 'biomes') {
        gauges = gaugeHtml(t('score.offense'), modeGrades.biomes.o && modeGrades.biomes.o[row.index], 'metric-offense')
          + gaugeHtml(t('score.defense'), modeGrades.biomes.d && modeGrades.biomes.d[row.index], 'metric-defense');
      } else if (state.tab === 'tower') {
        const tower = scores.tower || {};
        const cost = tower.costs?.[row.index];
        if (Number.isFinite(cost)) {
          metrics = `<span class="metric-chip">${escapeHtml(t('score.towerCost'))} ${escapeHtml(formatCostPercent(cost))}</span>`;
        }
      } else if (state.tab === 'league') {
        gauges = gaugeHtml(t('score.solo'), row.score, 'mode-league');
        const avgCost = leagueAvgCost(row.index);
        if (avgCost != null) {
          metrics = `<span class="metric-chip">${escapeHtml(t('score.leagueCost'))} ${escapeHtml(formatCostPercent(avgCost))}</span>`;
        }
      }

      const aria = t('card.aria', {
        rank,
        name: auto ? `${name} · ${auto}` : name,
        tab: state.tab === 'biomes' ? biomeScoreLabel() : t(`tabs.${state.tab}`),
        score: formatScore(row.score),
      });
      const taste = cardTasteButton(activeTaste(row.index), row.index, name);
      return `<li class="rank-item">`
        + `<div class="rank-card score-${band}">`
        + `<button type="button" class="rank-card-detail" data-pokemon-index="${row.index}" aria-haspopup="dialog" aria-label="${escapeHtml(aria)}"></button>`
        + '<div class="rank-card-content" aria-hidden="true">'
        + `<span class="rank-badge-wrap"><span class="rank-badge${rankClass}">#${String(rank).padStart(2, '0')}</span></span>`
        + `<span class="card-sprite">${spriteHtml(pokemon.id, name, escapeHtml, 'md', t('sprite.fallback', { name }), pokemon.dex)}</span>`
        + `<span class="card-identity"><span class="card-name">${escapeHtml(name)}</span>`
        + `<span class="card-sub">${escapeHtml(sub)}</span>`
        + `<span class="type-row">${typeBadgesForTypes(pokemon.types, true)}${auto ? `<span class="tag form-auto">${escapeHtml(auto)}</span>` : ''}</span></span>`
        + `<span class="score-pill">${escapeHtml(formatScore(row.score))}</span>`
        + (gauges ? `<span class="card-gauges">${gauges}</span>` : '')
        + (metrics ? `<span class="card-metrics">${metrics}</span>` : '')
        + '</div>' + taste + '</div></li>';
    }

    function renderTop(ranked, candidateCount, rankingRanks) {
      if (ranked.length === 0) return renderEmptyState(candidateCount);
      const tab = state.tab;
      const initial = INITIAL_TOP[tab] || 50;
      const requested = Math.max(initial, ui.topLimits[tab] || initial);
      const limit = Math.min(ranked.length, requested);
      ui.topLimits[tab] = requested;
      const cards = ranked.slice(0, limit)
        .map((row, index) => renderCard(row, rankingRanks?.get(row.index) ?? index + 1))
        .join('');
      let html = `<ol class="top-grid" aria-label="${escapeHtml(t('results.topAria'))}">${cards}</ol>`;
      if (ranked.length > limit) {
        const remaining = Math.min(TOP_STEP, ranked.length - limit);
        html += `<div class="load-more-row">`
          + `<button type="button" class="button primary load-more" data-action="more-top" data-focus-key="more-top" aria-label="${escapeHtml(t('loadMoreAria', { count: remaining }))}">${escapeHtml(t('loadMore', { count: remaining }))}</button>`
          + `<span class="muted small">${escapeHtml(t('showingTop', { shown: limit, total: ranked.length }))}</span>`
          + '</div>';
      }
      return html;
    }

    function boardsHead(title, sub, countText) {
      return `<div class="boards-head">`
        + `<div><h3>${escapeHtml(title)}</h3>${sub ? `<p>${escapeHtml(sub)}</p>` : ''}</div>`
        + (countText ? `<span class="boards-count">${escapeHtml(countText)}</span>` : '')
        + '</div>';
    }

    function columnMoreButton(columnKey, name, count) {
      const safeKey = escapeHtml(columnKey);
      return `<button type="button" class="button load-more column-more" `
        + `data-action="more-column" data-column-key="${safeKey}" data-focus-key="more-${safeKey}" `
        + `aria-label="${escapeHtml(t('columns.moreAria', { count, name }))}">`
        + `${escapeHtml(t('columns.more', { count }))}</button>`;
    }

    function columnRowHtml(row, rank, tab, rowAttrs, title) {
      const pokemon = scores.pokemon[row.index];
      const name = pokemonName(pokemon);
      const aria = t('card.aria', {
        rank,
        name,
        tab: t(`tabs.${tab}`),
        score: formatScore(row.score),
      });
      return `<button type="button" class="column-row" data-pokemon-index="${row.index}" ${rowAttrs} title="${escapeHtml(title)}" aria-label="${escapeHtml(aria)}">`
        + `<span class="column-row-rank">#${rank}</span>`
        + `${spriteHtml(pokemon.id, name, escapeHtml, 'xs', t('sprite.fallback', { name }), pokemon.dex)}`
        + `<span class="column-row-name">${escapeHtml(name)}</span>`
        + `<span class="column-row-score score-text-${scoreBand(row.score)}">${escapeHtml(formatScore(row.score))}</span>`
        + '</button>';
    }

    function renderForecasts() {
      const { forecasts, forecastTarget, forecastResults } = els;
      if (!forecasts) return;
      const mode = state.tab;
      forecasts.hidden = !scores.assets?.forecasts || !matrixKey(mode);
      if (forecasts.hidden) return;

      const choices = [];
      if (mode === 'bosses') {
        for (const { boss, index } of bossPool()) {
          choices.push([index, pokemonName(scores.pokemon[boss.mon])]);
        }
      } else if (mode === 'biomes') {
        biomes.forEach((biome, index) => {
          if (!state.biomes.length || state.biomes.includes(biome.id)) {
            choices.push([index, localizedBiomeName(biome)]);
          }
        });
      } else {
        State.forecastTargets(scores).league.forEach((region, index) => {
          if (!state.region || region === state.region) choices.push([index, regionName(region)]);
        });
      }
      if (!choices.length) {
        forecasts.hidden = true;
        return;
      }
      const index = choices.find(([i]) => i === ui.forecastIndex[mode])?.[0] ?? choices[0][0];
      setText(els.forecastTitle, t('forecast.title'));
      setText(els.forecastHint, t('forecast.hint'));
      forecastTarget.setAttribute('aria-label', t(`forecast.${mode}Target`));
      forecastTarget.innerHTML = choices.map(([i, label]) =>
        `<option value="${i}"${index === i ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
      forecastTarget.disabled = choices.length < 2;

      scoreLoader.load('forecasts');
      const data = scoreLoader.get('forecasts');
      if (!data) {
        forecastResults.innerHTML = scoreStatusHtml(['forecasts']);
        return;
      }
      const attrs = mode === 'bosses' ? `data-boss-index="${index}"`
        : mode === 'biomes' ? `data-biome-index="${index}"` : '';
      const presets = ['regular', 'full'].map(preset => {
        const row = data[preset][mode][index];
        const metric = mode === 'biomes' ? t('forecast.floor', { depth: formatScore(row.depth) })
          : formatPercent(row.rate, 2);
        return { preset, row, metric, label: t(`forecast.${preset}`) };
      });
      const buttons = presets.map(({ preset, label, metric }) =>
        `<button type="button" data-forecast-preset="${preset}" aria-pressed="${ui.forecastPreset === preset}">`
        + `${escapeHtml(label)} <strong>${escapeHtml(metric)}</strong></button>`).join('');
      const cards = presets.map(({ preset, label, row, metric }) => {
        const members = row.team.map(i => teamMemberHtml(i, attrs, preset === 'full' && scores.pokemon[i].shiny)).join('');
        return `<article class="forecast-card" data-preset="${preset}">`
          + `<header><h3>${escapeHtml(label)}</h3><strong>${escapeHtml(metric)}</strong></header>`
          + `<p>${escapeHtml(t(`forecast.${preset}Build`))}</p>`
          + `<div class="forecast-team">${members}</div>`
          + `<p>${escapeHtml(t(`forecast.${mode}`, row))}</p></article>`;
      }).join('');
      forecastResults.innerHTML = `<div class="forecast-presets">${buttons}</div>${cards}`;
    }

    function teamMemberHtml(monIndex, attrs, shiny = false) {
      const pokemon = scores.pokemon[monIndex];
      if (!pokemon) return '';
      const name = pokemonName(pokemon);
      const label = t('boards.teamMemberAria', { name, dex: pokemon.dex });
      return `<button type="button" class="team-member" data-pokemon-index="${monIndex}" ${attrs} aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">`
        + `${spriteHtml(pokemon.id, name, escapeHtml, 'xs', t('sprite.fallback', { name }), pokemon.dex, shiny)}`
        + `<span class="team-name">${escapeHtml(name)}</span>`
        + '</button>';
    }

    function renderBossBoards(candidates) {
      const pool = bossPool();
      const regionText = regionName(state.region);
      const pageLimit = ui.columnPageLimits.bosses || COLUMN_PAGE_INITIAL;
      const visible = pool.slice(0, pageLimit);
      const head = boardsHead(
        t('boards.bosses.title'),
        t(graduation ? 'graduation.bossBoards' : 'boards.bosses.sub', { region: regionText, count: pool.length }),
        pool.length
          ? t('boards.showingColumns', { shown: visible.length, total: pool.length })
          : '',
      );
      if (pool.length === 0) {
        return `${head}<div class="info-banner"><div><p>${escapeHtml(t('empty.noRegionData'))}</p></div></div>`;
      }

      const columns = visible.map(({ boss, index: bossIndex }) => {
        const bossMon = scores.pokemon[boss.mon] || { id: '', dex: '', names: null, types: [] };
        const bossName = pokemonName(bossMon);
        const rows = rankEntity(scores, State, boss, candidates);
        const key = `boss:${bossIndex}`;
        const rowLimit = ui.columnRowLimits[key] || COLUMN_ROW_INITIAL;
        const shownRows = rows.slice(0, rowLimit);
        const rowAttrs = `data-boss-index="${bossIndex}"`;
        const rowsHtml = shownRows.length
          ? shownRows.map((row, offset) => {
            const pokemon = scores.pokemon[row.index];
            const detail = graduation ? graduationMatchupMeta('bosses', boss, row.index) : t('detail.offenseDefense', {
              o: formatScore(boss.o && boss.o[row.index]),
              d: formatScore(boss.d && boss.d[row.index]),
            });
            const title = t('matchup.bossRow', {
              name: pokemonName(pokemon),
              detail,
              score: formatScore(row.score),
            });
            return columnRowHtml(row, offset + 1, 'bosses', rowAttrs, title);
          }).join('')
          : `<p class="muted small">${escapeHtml(t('columns.noRows'))}</p>`;
        const more = rows.length > rowLimit
          ? columnMoreButton(key, bossName, Math.min(COLUMN_ROW_STEP, rows.length - rowLimit))
          : '';
        return `<section class="board-column" role="listitem" aria-label="${escapeHtml(bossName)}">`
          + '<header class="column-head">'
          + `<button type="button" class="column-sprite-button" data-pokemon-index="${boss.mon}" data-boss-index="${bossIndex}" aria-label="${escapeHtml(bossName)}" title="${escapeHtml(bossName)}">`
          + `${spriteHtml(bossMon.id == null ? bossMon.dex : bossMon.id, bossName, escapeHtml, 'sm', t('sprite.fallback', { name: bossName }), bossMon.dex)}`
          + '</button>'
          + '<div class="column-title">'
          + `<h4>${escapeHtml(bossName)}</h4>`
          + `<div class="type-row">${typeBadgesForTypes(bossMon.types, true)}</div>`
          + `<p class="column-meta">${escapeHtml(t('boards.bossHp', {
            hp: formatNumber(boss.bhp, 0),
            base: formatNumber(boss.hp, 0),
          }))}</p>`
          + '</div></header>'
          + `<div class="column-rows">${rowsHtml}</div>`
          + more
          + '</section>';
      }).join('');

      let html = `${head}<div class="board-columns" role="list">${columns}</div>`;
      if (pool.length > visible.length) {
        const remaining = Math.min(COLUMN_PAGE_STEP, pool.length - visible.length);
        html += `<div class="load-more-row"><button type="button" class="button load-more" `
          + `data-action="more-columns" data-column-kind="bosses" data-focus-key="more-columns:bosses" `
          + `aria-label="${escapeHtml(t('boards.moreColumnsAria', { count: remaining }))}">`
          + `${escapeHtml(t('boards.moreColumns', { count: remaining }))}</button></div>`;
      }
      return html;
    }

    function renderBiomeBoards(candidates) {
      const selected = selectedBiomes();
      const allBiomes = selected.length === 0;
      const head = graduation
        ? boardsHead(t('boards.biomes.title', { count: allBiomes ? biomes.length : selected.length }), t('graduation.biomeBoards'), '')
        : allBiomes
        ? boardsHead(t('boards.biomes.title', { count: biomes.length }), t('boards.biomes.sub'), '')
        : boardsHead(selected.length === 1
          ? t('boards.biomes.teamsTitle', { name: localizedBiomeName(selected[0]) })
          : t('boards.biomes.selectedTeams'), '', '');
      const columns = (allBiomes ? biomes : selected).map((biome) => {
        const biomeIndex = biomes.indexOf(biome);
        const biomeName = localizedBiomeName(biome);
        const rowAttrs = `data-biome-index="${biomeIndex}"`;
        const teamRows = [];
        if (Array.isArray(biome.best) && biome.best.length > 0) {
          teamRows.push({ label: t('boards.bestTrio'), members: biome.best });
        }
        if (Array.isArray(biome.teams)) {
          biome.teams.forEach((members, teamIndex) => {
            if (!Array.isArray(members) || members.length === 0) return;
            const label = teamIndex === 0
              ? t('boards.teamA')
              : teamIndex === 1
                ? t('boards.teamB')
                : `${t('boards.teamA')} ${teamIndex + 1}`;
            teamRows.push({ label, members });
          });
        }
        const teamHtml = teamRows.length > 0
          ? `<div class="team-section">${teamRows.map((teamRow) => (
            `<div class="team-row">`
            + `<span class="team-label">${escapeHtml(teamRow.label)}</span>`
            + `<div class="team-strip">${teamRow.members.map((monIndex) => (
              teamMemberHtml(monIndex, rowAttrs)
            )).join('')}</div>`
            + '</div>'
          )).join('')}</div>`
          : '';
        if (!allBiomes && !graduation) {
          const heading = selected.length > 1 ? `<h4>${escapeHtml(biomeName)}</h4>` : '';
          return `<section class="board-column biome-team-board" aria-label="${escapeHtml(biomeName)}">${heading}`
            + (teamHtml || `<p class="muted small">${escapeHtml(t('detail.noData'))}</p>`) + '</section>';
        }
        const rows = rankEntity(scores, State, biome, candidates);
        const key = `biome:${biome.id}`;
        const rowLimit = ui.columnRowLimits[key] || COLUMN_ROW_INITIAL;
        const shownRows = rows.slice(0, rowLimit);
        const rowsHtml = shownRows.length
          ? shownRows.map((row, offset) => {
            const pokemon = scores.pokemon[row.index];
            const detail = graduation ? graduationMatchupMeta('biomes', biome, row.index) : t('detail.offenseDefense', {
              o: formatScore(biome.o && biome.o[row.index]),
              d: formatScore(biome.d && biome.d[row.index]),
            });
            const title = `${biomeName} · ${t('matchup.biomeRow', {
              name: pokemonName(pokemon),
              detail,
              score: formatScore(row.score),
            })}`;
            return columnRowHtml(row, offset + 1, 'biomes', rowAttrs, title);
          }).join('')
          : `<p class="muted small">${escapeHtml(t('columns.noRows'))}</p>`;
        const more = rows.length > rowLimit
          ? columnMoreButton(key, biomeName, Math.min(COLUMN_ROW_STEP, rows.length - rowLimit))
          : '';
        const guardText = t('boards.guardRule', {
          fights: scores.constants && scores.constants.fightsPerGuard != null
            ? scores.constants.fightsPerGuard
            : 10,
          mult: scores.constants && scores.constants.guardMult != null
            ? scores.constants.guardMult
            : 2,
        });
        return `<section class="board-column" role="listitem" aria-label="${escapeHtml(biomeName)}">`
          + '<header class="column-head">'
          + '<div class="column-title">'
          + `<h4>${escapeHtml(biomeName)}</h4>`
          + `<div class="type-row">${typeBadgesForTypes(biome.types, true)}</div>`
          + `<p class="column-meta">${escapeHtml(t('boards.biomeOpponents', { count: biome.opponents }))} · ${escapeHtml(guardText)}</p>`
          + '</div></header>'
          + (allBiomes ? `<button type="button" class="button biome-board-link" data-action="view-biome" data-biome-id="${escapeHtml(biome.id)}">`
            + `${escapeHtml(t('boards.viewBiome', { name: biomeName }))}</button>` : '')
          + (graduation ? '' : teamHtml)
          + `<div class="column-rows">${rowsHtml}</div>`
          + more
          + (graduation && teamHtml ? secondaryDetails('graduation.secondaryTeams', teamHtml) : '')
          + '</section>';
      }).join('');
      if (selected.length === 1) return head + columns;
      if (selected.length > 1) return `${head}<div class="biome-team-boards">${columns}</div>`;
      return `${head}<div class="board-columns" role="list">${columns}</div>`;
    }

    function renderLeagueBoards(candidates) {
      const pool = leaguePool();
      const regionText = regionName(state.region);
      const pageLimit = ui.columnPageLimits.league || COLUMN_PAGE_INITIAL;
      const visible = pool.slice(0, pageLimit);
      const head = boardsHead(
        t('boards.league.title'),
        t(graduation ? 'graduation.leagueBoards' : 'boards.league.sub', { region: regionText, count: pool.length }),
        pool.length
          ? t('boards.showingColumns', { shown: visible.length, total: pool.length })
          : '',
      );
      if (pool.length === 0) {
        return `${head}<div class="info-banner"><div><p>${escapeHtml(t('empty.noRegionData'))}</p></div></div>`;
      }

      const columns = visible.map(({ trainer, index: trainerIndex }) => {
        const trainerName = localizedTrainerName(trainer);
        const rows = rankEntity(scores, State, trainer, candidates);
        const key = `trainer:${trainerIndex}`;
        const rowLimit = ui.columnRowLimits[key] || COLUMN_ROW_INITIAL;
        const shownRows = rows.slice(0, rowLimit);
        const rowAttrs = `data-trainer-index="${trainerIndex}"`;
        const teamHtml = `<div class="team-section"><div class="team-row">`
          + `<span class="team-label">${escapeHtml(t('entity.team'))}</span>`
          + `<div class="team-strip">${(trainer.team || []).map((monIndex) => (
            teamMemberHtml(monIndex, rowAttrs)
          )).join('')}</div>`
          + '</div></div>';
        const rowsHtml = shownRows.length
          ? shownRows.map((row, offset) => {
            const pokemon = scores.pokemon[row.index];
            const name = pokemonName(pokemon);
            const score = formatScore(row.score);
            const cost = graduation ? null : State.totalCostRatio(trainer, row.index);
            const title = graduation ? [name, score, graduationMatchupMeta('league', trainer, row.index)].filter(Boolean).join(' · ')
              : t('matchup.leagueRow', { name, score, cost: cost == null ? t('formula.league.noCost') : formatCostPercent(cost) });
            return columnRowHtml(row, offset + 1, 'league', rowAttrs, title);
          }).join('')
          : `<p class="muted small">${escapeHtml(t('columns.noRows'))}</p>`;
        const more = rows.length > rowLimit
          ? columnMoreButton(key, trainerName, Math.min(COLUMN_ROW_STEP, rows.length - rowLimit))
          : '';
        return `<section class="board-column" role="listitem" aria-label="${escapeHtml(trainerName)}">`
          + '<header class="column-head">'
          + '<div class="column-title">'
          + `<h4>${escapeHtml(trainerName)}${trainer.champion ? ` <span class="champion-tag">${escapeHtml(t('entity.champion'))}</span>` : ''}</h4>`
          + `<div class="type-row">${typeBadgesForTypes([trainer.type], true)}<span class="tag">${escapeHtml(regionName(trainer.region))}</span></div>`
          + '</div></header>'
          + teamHtml
          + `<div class="column-rows">${rowsHtml}</div>`
          + more
          + '</section>';
      }).join('');

      let html = `${head}<p class="note">${escapeHtml(t(graduation ? 'graduation.leagueModel' : 'league.note'))}</p>`
        + `<div class="board-columns" role="list">${columns}</div>`;
      if (pool.length > visible.length) {
        const remaining = Math.min(COLUMN_PAGE_STEP, pool.length - visible.length);
        html += `<div class="load-more-row"><button type="button" class="button load-more" `
          + `data-action="more-columns" data-column-kind="league" data-focus-key="more-columns:league" `
          + `aria-label="${escapeHtml(t('boards.moreColumnsAria', { count: remaining }))}">`
          + `${escapeHtml(t('boards.moreColumns', { count: remaining }))}</button></div>`;
      }
      return html;
    }

    function renderTowerInfo() {
      const tower = scores.tower || {};
      const med = tower.med || {};
      const count = tower.opponents != null ? tower.opponents : 0;
      if (graduation) {
        return '<div class="info-banner"><div>'
          + `<h3>${escapeHtml(t('tower.infoTitle'))}</h3>`
          + `<p>${escapeHtml(t('graduation.towerModel', { floor: tower.floor }))}</p></div></div>`;
      }
      return `<div class="info-banner">`
        + `<div><h3>${escapeHtml(t('tower.infoTitle'))}</h3>`
        + `<p>${escapeHtml(t('tower.infoBody', { count, floor: tower.floor }))}</p></div>`
        + `<div class="info-pills"><span class="pill">${escapeHtml(t('tower.median', {
          efficiency: formatNumber(med.efficiency, 4),
        }))}</span></div>`
        + '</div>';
    }

    function renderOverallInfo() {
      const pills = selectedWeights().map(({ mode, share }) => (
        `<span class="pill">${escapeHtml(modeLabel(mode))} ${share}</span>`
      )).join('');
      return `<div class="info-banner">`
        + `<div><h3>${escapeHtml(t('overall.infoTitle'))}</h3>`
        + `<p>${escapeHtml(t('formula.overall.formula'))}</p>`
        + `<p>${escapeHtml(t('formula.overall.missing'))}</p>`
        + `<p class="note">${escapeHtml(t(graduation ? 'graduation.scale' : 'detail.gradeExplanation'))}</p></div>`
        + `<div class="info-pills">${pills}</div>`
        + '</div>';
    }

    function renderBoards(candidates) {
      const notice = scoreStatusHtml([matrixKey(state.tab)]);
      if (notice) return notice;
      if (state.tab === 'bosses') return renderBossBoards(candidates);
      if (state.tab === 'biomes') return renderBiomeBoards(candidates);
      if (state.tab === 'league') return renderLeagueBoards(candidates);
      if (state.tab === 'tower') return renderTowerInfo();
      return renderOverallInfo();
    }

    function refocus(key) {
      if (!key) return;
      const nodes = doc.querySelectorAll('[data-focus-key]');
      for (const node of nodes) {
        if (node.dataset.focusKey === key) {
          if (typeof node.focus === 'function') node.focus({ preventScroll: true });
          return;
        }
      }
      if (key === 'more-top' && els.top) {
        const cards = els.top.querySelectorAll('.rank-card');
        if (cards.length > 0) cards[cards.length - 1].focus({ preventScroll: true });
      }
    }

    function num(value, digits) {
      return escapeHtml(formatNumber(value, digits == null ? 1 : digits));
    }

    function ratioWithRaw(value, digits) {
      if (value == null || !Number.isFinite(Number(value))) return escapeHtml('—');
      return `${escapeHtml(formatPercent(value, digits == null ? 2 : digits))} `
        + `<span class="raw">(${escapeHtml(formatNumber(value, 5))})</span>`;
    }

    function formulaNotes(...lines) {
      return `<details class="formula-notes"><summary>${escapeHtml(t('detail.calculation'))}</summary>`
        + lines.map(line => `<p class="formula-note">${escapeHtml(line)}</p>`).join('')
        + '</details>';
    }

    function formulaGrid(rows) {
      return `<dl class="formula-grid">${rows.map(([label, value]) => (
        `<div class="formula-row"><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`
      )).join('')}</dl>`;
    }

    function graduationMetrics(entity, index) {
      const tuple = entity?.x?.[index];
      const value = Array.isArray(tuple) ? tuple.at(-1) : null;
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    }

    function signedDifference(value, reference, scale = 1) {
      return Number.isFinite(value) && Number.isFinite(reference)
        ? signedTasteScore((value - reference) * scale) : '—';
    }

    function graduationMatchupMeta(mode, entity, index) {
      const stats = graduationMetrics(entity, index);
      if (mode === 'bosses' && Number.isFinite(stats.win)) {
        return `${t('graduation.bossWin')} ${formatPercent(stats.win)}`;
      }
      if (mode === 'biomes' && Number.isFinite(stats.depth)) {
        return `${t('graduation.biomeDepth')} ${formatNumber(stats.depth, 1)}`;
      }
      if (mode === 'league' && Number.isFinite(stats.win)) {
        return `${t('graduation.leagueWin')} ${formatPercent(stats.win)}`;
      }
      return '';
    }

    function graduationMetricRows(mode, entity, index) {
      const stats = graduationMetrics(entity, index);
      const score = State.scoreFromGrades(entity, index);
      const pct = (value) => formatPercent(value, 2);
      const signedPct = (value) => Number.isFinite(value) ? `${signedTasteScore(value * 100)}%` : '—';
      const rows = {
        bosses: () => [
          ['bossReference', pct(stats.reference)],
          ['bossWin', pct(stats.win)],
          ['bossWinDelta', t('graduation.percentagePoints', { value: signedDifference(stats.win, stats.reference, 100) })],
          ['bossEfficiency', signedPct(stats.efficiency)],
          ['bossWinGrade', formatScore(stats.winGrade)],
          ['bossEfficiencyGrade', formatScore(stats.efficiencyGrade)],
        ],
        biomes: () => [
          ['biomeReference', formatNumber(stats.reference, 2)],
          ['biomeDepth', formatNumber(stats.depth, 2)],
          ['biomeDelta', signedDifference(stats.depth, stats.reference)],
        ],
        tower: () => [
          ['knockouts', formatNumber(stats.ko, 2)],
          ['towerHp', pct(stats.hp)],
          ['tripleWin', pct(stats.win)],
        ],
        league: () => [
          ['leagueWin', pct(stats.win)],
          ['leagueTurns', formatNumber(stats.turns, 2)],
        ],
      }[mode]();
      rows.push([mode === 'tower' ? 'towerGrade' : 'matchupGrade', formatScore(score)]);
      return formulaGrid(rows.map(([key, value]) => [t(`graduation.${key}`), escapeHtml(value)]));
    }

    function secondaryDetails(title, content) {
      return `<details class="formula-notes secondary-details"><summary>${escapeHtml(t(title))}</summary>`
        + `<div>${content}</div></details>`;
    }

    function graduationFormula(mode, entity, secondary, selector = '') {
      const { index } = dialogState;
      const mean = mode !== 'tower' ? State.scoreFromGrades(modeGrades[mode], index) : undefined;
      const scope = mode === 'biomes' ? biomeScoreLabel() : modeLabel(mode);
      const model = t(`graduation.${mode}Model`, { floor: scores.tower?.floor });
      const mechanics = mode === 'bosses' ? [t('graduation.bossMechanics')] : [];
      return '<div class="formula-subcard graduation-formula">' + selector
        + graduationMetricRows(mode, entity, index)
        + (mean === undefined ? '' : `<p class="formula-note">${escapeHtml(t('graduation.modeMean', {
          mode: scope, score: formatScore(mean),
        }))}</p>`)
        + formulaNotes(model, ...mechanics, t('formula.scale'), t('graduation.scale'))
        + secondaryDetails('graduation.secondary', secondary)
        + '</div>';
    }

    function biomeMatchupList(entries, kind) {
      if (!Array.isArray(entries) || entries.length === 0) {
        return `<p class="muted small">${escapeHtml(t('detail.noMatchups'))}</p>`;
      }
      const items = entries.slice(0, 3).map((entry) => {
        const monIndex = Array.isArray(entry) ? entry[0] : null;
        const value = Array.isArray(entry) ? entry[1] : null;
        const isGuard = Boolean(entry && entry[2]);
        const mon = scores.pokemon[monIndex];
        const name = mon ? pokemonName(mon) : `#${monIndex}`;
        const metricText = kind === 'rounds'
          ? t('unit.roundsValue', { value: formatNumber(value, 2) })
          : t('unit.incomingValue', { value: formatNumber(value, 2) });
        return `<li><span class="inline-pokemon">`
          + `${mon ? spriteHtml(mon.id, name, escapeHtml, 'xs', t('sprite.fallback', { name }), mon.dex) : ''}`
          + `<span class="name">${escapeHtml(name)}</span>`
          + `${isGuard ? `<span class="tag guard-tag">${escapeHtml(t('columns.guardTag'))}</span>` : ''}`
          + `</span><span class="metric">${escapeHtml(metricText)}</span></li>`;
      }).join('');
      return `<ol class="matchup-mini-list">${items}</ol>`;
    }

    function towerMatchupList(entries, kind) {
      if (!Array.isArray(entries) || entries.length === 0) {
        return `<p class="muted small">${escapeHtml(t('detail.noMatchups'))}</p>`;
      }
      const items = entries.slice(0, 3).map((entry) => {
        const monIndex = Array.isArray(entry) ? entry[0] : null;
        const value = Array.isArray(entry) ? entry[1] : null;
        const mon = scores.pokemon[monIndex];
        const name = mon ? pokemonName(mon) : `#${monIndex}`;
        const metricText = kind === 'cost'
          ? formatCostPercent(value)
          : t('unit.roundsValue', { value: formatNumber(value, 2) });
        return `<li><span class="inline-pokemon">`
          + `${mon ? spriteHtml(mon.id, name, escapeHtml, 'xs', t('sprite.fallback', { name }), mon.dex) : ''}`
          + `<span class="name">${escapeHtml(name)}</span></span>`
          + `<span class="metric">${escapeHtml(metricText)}</span></li>`;
      }).join('');
      return `<ol class="matchup-mini-list">${items}</ol>`;
    }

    function bossRecapValue(value, percent = true) {
      if (!Number.isFinite(value)) return '—';
      if (value > 0 && value < (percent ? 0.00001 : 0.01)) return percent ? '<0.001%' : '<0.01';
      return percent ? formatPercent(value, 3) : formatNumber(value, 2);
    }

    function bossRecapDamageHtml(kind, title, unit, parts) {
      const total = parts.every(([, , amount]) => Number.isFinite(amount))
        ? parts.reduce((sum, [, , amount]) => sum + amount, 0)
        : null;
      const hasMix = Number.isFinite(total) && total > 0;
      const format = (amount) => escapeHtml(bossRecapValue(amount, kind === 'dealt'));
      const track = hasMix ? parts.filter(([, , amount]) => amount > 0).map(([part, , amount]) => (
        `<span data-recap-part="${part}" style="width:${amount / total * 100}%"></span>`
      )).join('') : '';
      const legend = parts.map(([part, label, amount]) => (
        `<div data-recap-part="${part}"><dt>${escapeHtml(label)}</dt><dd>${format(amount)}`
        + (hasMix ? `<span class="sr-only"> · ${escapeHtml(t('bossRecap.share', {
          value: bossRecapValue(amount / total),
        }))}</span>` : '')
        + (hasMix ? `<span class="boss-recap-share" aria-hidden="true">${amount > 0 && amount / total < 0.001
          ? '&lt;0.1%' : formatPercent(amount / total, 1)}</span>` : '')
        + '</dd></div>'
      )).join('');
      return `<section class="boss-recap-card" aria-labelledby="boss-recap-${kind}">`
        + `<h5 id="boss-recap-${kind}">${escapeHtml(title)}</h5>`
        + `<p class="boss-recap-total"><strong>${format(total)}</strong> <span>${escapeHtml(unit)}</span></p>`
        + `<div class="boss-recap-track" aria-hidden="true">${track}</div>`
        + `<dl class="boss-recap-legend">${legend}</dl></section>`;
    }

    function bossRecapHtml(tuple) {
      const heading = `<h4 id="boss-recap-heading">${escapeHtml(t('bossRecap.title'))}</h4>`;
      const start = '<section class="boss-recap" aria-labelledby="boss-recap-heading">' + heading;
      if (tuple.length === 0) {
        return start + `<p class="boss-recap-note">${escapeHtml(t('bossRecap.unavailable'))}</p></section>`;
      }
      const [moveIndex, hitShare, , statusShare, , , normalHit, , counterHit, , burstHit, , dotWeight, para, lock, confused] = tuple;
      const { teamSize, counterMult, burstMult, paraBlock, confusionSelfHit, bossTick } = scores.constants || {};
      const known = (...values) => values.every(value => Number.isFinite(value) && value >= 0);

      const direct = known(hitShare, statusShare) ? hitShare * (1 - statusShare) : null;
      const dot = known(dotWeight, bossTick) ? bossDotContribution(dotWeight, bossTick) : null;
      const category = Number.isInteger(moveIndex) && moveIndex >= 0 ? scores.moves?.[moveIndex]?.category : null;
      const dealt = direct === 0 || category === 'physical' || category === 'special'
        ? [
          ['physical', t('category.physical'), category === 'physical' ? direct : 0],
          ['special', t('category.special'), category === 'special' ? direct : 0],
        ]
        : [['direct', t('bossRecap.direct'), direct]];
      dealt.push(['dot', t('bossRecap.dot'), dot]);

      // These are the terms of perRoundDamage in lib/score-bosses.cjs.
      // The exported burstMult already includes teamSize / rageHits.
      const normal = known(normalHit, teamSize, lock, confusionSelfHit, confused) && teamSize > 0
        ? ((1 - lock) * (1 - confusionSelfHit * confused) * normalHit) / teamSize : null;
      const counter = known(counterHit, counterMult, lock, paraBlock, para)
        ? Math.max(0, 1 - lock - paraBlock * para) * counterMult * counterHit : null;
      const burst = known(burstHit, burstMult) ? burstMult * burstHit : null;
      const taken = [
        ['normal', t('bossRecap.normal'), normal],
        ['counter', t('bossRecap.counter'), counter],
        ['burst', t('bossRecap.burst'), burst],
      ];
      const effects = [
        [t('bossRecap.statusMoves'), statusShare, t('bossRecap.statusMovesEffect')],
        [t('status.paralysis'), para, t('bossRecap.paralysisEffect')],
        [t('bossRecap.lock'), lock, t('bossRecap.lockEffect')],
        [t('status.confusion'), confused, t('bossRecap.confusionEffect')],
      ];
      const missing = [...dealt, ...taken].some(([, , amount]) => !Number.isFinite(amount))
        || effects.some(([, value]) => !Number.isFinite(value));
      return start
        + `<p class="boss-recap-note">${escapeHtml(t('bossRecap.scope'))}</p>`
        + '<div class="boss-recap-damage">'
        + bossRecapDamageHtml('dealt', t('bossRecap.dealt'), t('bossRecap.dealtUnit'), dealt)
        + bossRecapDamageHtml('taken', t('bossRecap.taken'), t('bossRecap.takenUnit'), taken)
        + '</div>'
        + `<p class="boss-recap-note">${escapeHtml(t('bossRecap.bars'))}</p>`
        + '<section class="boss-recap-status" aria-labelledby="boss-recap-status">'
        + `<h5 id="boss-recap-status">${escapeHtml(t('bossRecap.status'))}</h5>`
        + `<p class="boss-recap-note">${escapeHtml(t('bossRecap.statusScope'))}</p>`
        + `<dl>${effects.map(([label, value, description]) => (
          `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(bossRecapValue(value))}</dd>`
          + `<dd class="boss-recap-note">${escapeHtml(description)}</dd></div>`
        )).join('')}</dl></section>`
        + (missing ? `<p class="boss-recap-note">${escapeHtml(t('bossRecap.missing'))}</p>` : '')
        + '</section>';
    }

    function bossFormulaHtml() {
      const index = dialogState.index;
      const bossList = (scores.bosses || []).map((boss, i) => ({ boss, i }));
      if (bossList.length === 0) return `<p class="muted">${escapeHtml(t('detail.noData'))}</p>`;
      let bossIndex = Number.isInteger(dialogState.focusBoss) && scores.bosses[dialogState.focusBoss]
        ? dialogState.focusBoss
        : 0;
      if (!Number.isInteger(dialogState.focusBoss) && state.region) {
        const preferred = bossList.find(({ boss }) => boss.region === state.region);
        if (preferred) bossIndex = preferred.i;
      }
      const boss = scores.bosses[bossIndex];
      const tuple = Array.isArray(boss.x) && Array.isArray(boss.x[index]) ? boss.x[index] : [];
      const bossTick = scores.constants
        && scores.constants.bossTick != null
        && Number.isFinite(Number(scores.constants.bossTick))
        ? Number(scores.constants.bossTick)
        : 1 / 60;
      const tickText = formatNumber(bossTick, 5);
      const dotContribution = bossDotContribution(tuple[12], bossTick);
      const statusMoves = (Array.isArray(tuple[2]) ? tuple[2] : [])
        .map((moveIndex) => moveDisplay(moveIndex))
        .filter(Boolean)
        .join(' / ') || t('formula.boss.noMove');
      const rows = [
        [t('formula.boss.hp'), `${num(boss.bhp, 0)} / ${num(boss.hp, 0)}`],
        [t('formula.boss.bestMove'), escapeHtml(moveDisplay(tuple[0]))],
        [t('formula.boss.hitShare'), ratioWithRaw(tuple[1], 2)],
        [t('formula.boss.statusMoves'), escapeHtml(statusMoves)],
        [t('formula.boss.statusShare'), ratioWithRaw(tuple[3], 1)],
        [t('formula.boss.dot'), num(tuple[12], 4)],
        [t('formula.boss.dotContribution', { tick: tickText }), ratioWithRaw(dotContribution, 2)],
        [t('formula.boss.offenseRaw'), ratioWithRaw(tuple[4], 2)],
        [t('formula.boss.targetedMove'), escapeHtml(moveDisplay(tuple[5]))],
        [t('formula.boss.targetedDamage'), num(tuple[6], 1)],
        [t('formula.boss.counterMove'), escapeHtml(moveDisplay(tuple[7]))],
        [t('formula.boss.counterDamage'), num(tuple[8], 1)],
        [t('formula.boss.burstMove'), escapeHtml(moveDisplay(tuple[9]))],
        [t('formula.boss.burstDamage'), num(tuple[10], 1)],
        [t('formula.boss.defenseRaw'), escapeHtml(t('unit.rounds', { value: formatNumber(tuple[11], 2) }))],
        [t('formula.boss.para'), ratioWithRaw(tuple[13], 1)],
        [t('formula.boss.lock'), ratioWithRaw(tuple[14], 1)],
        [t('formula.boss.confused'), ratioWithRaw(tuple[15], 1)],
      ];
      const options = bossList.map(({ boss: entry, i }) => (
        `<option value="${i}"${i === bossIndex ? ' selected' : ''}>`
        + `${escapeHtml(pokemonName(scores.pokemon[entry.mon]))} · ${escapeHtml(regionName(entry.region))}`
        + '</option>'
      )).join('');
      const meanO = modeGrades.bosses.o && modeGrades.bosses.o[index];
      const meanD = modeGrades.bosses.d && modeGrades.bosses.d[index];
      const meanScore = State.scoreFromGrades(modeGrades.bosses, index);
      const thisO = boss.o && boss.o[index];
      const thisD = boss.d && boss.d[index];
      const thisScore = State.scoreFromGrades(boss, index);
      const selector = `<div class="formula-select"><label class="detail-select-label">${escapeHtml(t('detail.selectBoss'))}`
        + `<select data-detail-select="boss">${options}</select></label></div>`;
      if (graduation) {
        const secondary = scoreStatusHtml(['moves']) || (bossRecapHtml(tuple) + formulaGrid([
          ...rows, [t('score.offense'), num(thisO)], [t('score.defense'), num(thisD)],
        ]));
        return graduationFormula('bosses', boss, secondary, selector);
      }
      return '<div class="formula-subcard">' + selector
        + bossRecapHtml(tuple)
        + formulaGrid(rows)
        + `<p class="formula-note">${escapeHtml(t('formula.boss.med', {
          o: formatNumber(boss.med && boss.med.o, 4),
          d: formatNumber(boss.med && boss.med.d, 4),
        }))}</p>`
        + `<p class="formula-note">${escapeHtml(t('formula.boss.mean', {
          o: formatScore(meanO),
          d: formatScore(meanD),
        }))} · ${escapeHtml(t('score.score'))} ${escapeHtml(formatScore(meanScore))}</p>`
        + `<p class="formula-note">${escapeHtml(t('formula.boss.thisBoss', {
          o: formatScore(thisO),
          d: formatScore(thisD),
        }))} · ${escapeHtml(t('score.score'))} ${escapeHtml(formatScore(thisScore))}</p>`
        + formulaNotes(t('formula.boss.formula', { tick: tickText }), t('formula.boss.meanFormula'), t('formula.scale'))
        + '</div>';
    }

    function biomeFormulaHtml() {
      const index = dialogState.index;
      const biomes = scores.biomes || [];
      if (biomes.length === 0) return `<p class="muted">${escapeHtml(t('detail.noData'))}</p>`;
      let biomeIndex = Number.isInteger(dialogState.focusBiome) && biomes[dialogState.focusBiome]
        ? dialogState.focusBiome
        : 0;
      const biome = biomes[biomeIndex];
      const biomeName = localizedBiomeName(biome);
      const tuple = Array.isArray(biome.x) && Array.isArray(biome.x[index]) ? biome.x[index] : [];
      const rounds = tuple[0];
      const incoming = tuple[1];
      const slowest = tuple[2];
      const hardest = tuple[3];
      const hp = activePokemonHp(index);
      const offenseRaw = Number.isFinite(Number(rounds)) && Number(rounds) > 0 ? 1 / Number(rounds) : null;
      const defenseRaw = Number.isFinite(Number(incoming)) && Number(incoming) > 0 && Number.isFinite(hp)
        ? hp / Number(incoming)
        : null;
      const rows = [
        [t('formula.biome.rounds'), num(rounds, 2)],
        [t('formula.biome.incoming'), num(incoming, 2)],
        [t('formula.effectiveHp'), num(hp, 0)],
        [t('formula.biome.offenseRaw'), num(offenseRaw, 4)],
        [t('formula.biome.defenseRaw'), num(defenseRaw, 2)],
        [t('score.offense'), num(biome.o && biome.o[index], 1)],
        [t('score.defense'), num(biome.d && biome.d[index], 1)],
      ];
      const options = biomes.map((entry, i) => (
        `<option value="${i}"${i === biomeIndex ? ' selected' : ''}>`
        + `${escapeHtml(localizedBiomeName(entry))}</option>`
      )).join('');
      const meanO = globalGrades.biomes.o && globalGrades.biomes.o[index];
      const meanD = globalGrades.biomes.d && globalGrades.biomes.d[index];
      const meanScore = State.scoreFromGrades(globalGrades.biomes, index);
      const thisScore = State.scoreFromGrades(biome, index);
      const combined = modeGrades.biomes;
      const combinedNote = state.biomes.length > 1
        ? `<p class="formula-note">${escapeHtml(t('score.biomesCombined'))} · ${escapeHtml(t('detail.offenseDefense', {
          o: formatScore(combined.o?.[index]),
          d: formatScore(combined.d?.[index]),
        }))} · ${escapeHtml(t('score.score'))} ${escapeHtml(formatScore(State.scoreFromGrades(combined, index)))}</p>`
        : '';
      const selector = `<div class="formula-select"><label class="detail-select-label">${escapeHtml(t('detail.selectBiome'))}`
        + `<select data-detail-select="biome">${options}</select></label></div>`;
      const matchupLists = '<div class="matchup-columns">'
        + `<div class="matchup-column"><h4>${escapeHtml(t('formula.biome.slowest'))}</h4>${biomeMatchupList(slowest, 'rounds')}</div>`
        + `<div class="matchup-column"><h4>${escapeHtml(t('formula.biome.hardest'))}</h4>${biomeMatchupList(hardest, 'incoming')}</div>`
        + '</div>';
      if (graduation) return graduationFormula('biomes', biome, formulaGrid(rows) + matchupLists, selector);
      return `<div class="formula-subcard">`
        + combinedNote
        + selector
        + formulaGrid(rows)
        + matchupLists
        + `<p class="formula-note">${escapeHtml(t('formula.biome.med', {
          o: formatNumber(biome.med && biome.med.o, 4),
          d: formatNumber(biome.med && biome.med.d, 4),
        }))}</p>`
        + `<p class="formula-note">${escapeHtml(t('detail.meanAll'))}: ${escapeHtml(t('detail.offenseDefense', {
          o: formatScore(meanO),
          d: formatScore(meanD),
        }))} · ${escapeHtml(t('score.score'))} ${escapeHtml(formatScore(meanScore))}</p>`
        + `<p class="formula-note">${escapeHtml(biomeName)}: ${escapeHtml(t('detail.offenseDefense', {
          o: formatScore(biome.o && biome.o[index]),
          d: formatScore(biome.d && biome.d[index]),
        }))} · ${escapeHtml(t('score.score'))} ${escapeHtml(formatScore(thisScore))}</p>`
        + formulaNotes(t('formula.biome.formula'), t('formula.scale'))
        + '</div>';
    }

    function towerFormulaHtml() {
      const index = dialogState.index;
      const tower = scores.tower || {};
      const tuple = Array.isArray(tower.x) && Array.isArray(tower.x[index]) ? tower.x[index] : [];
      const rounds = tuple[0];
      const incoming = tuple[1];
      const speed = tuple[4];
      const cost = tower.costs?.[index];
      const efficiency = cost === 0 ? '∞' : num(cost > 0 ? 1 / cost : null, 4);
      const hp = activePokemonHp(index);
      const offenseRaw = Number.isFinite(Number(rounds)) && Number(rounds) > 0 ? 1 / Number(rounds) : null;
      const defenseRaw = Number.isFinite(Number(incoming)) && Number(incoming) > 0 && Number.isFinite(hp)
        ? hp / Number(incoming)
        : null;
      const rows = [
        [t('score.towerCost'), formatCostPercent(cost)],
        [t('formula.tower.efficiency'), efficiency],
        [t('tower.medianLabel'), num(tower.med?.efficiency, 4)],
        [t('mode.tower'), formatScore(tower.efficiency?.[index])],
      ];
      const diagnostics = [
        [t('formula.tower.rounds'), num(rounds, 2)],
        [t('formula.tower.incoming'), num(incoming, 2)],
        [t('formula.effectiveHp'), num(hp, 0)],
        [t('formula.tower.speed'), ratioWithRaw(speed, 2)],
        [t('formula.tower.offenseRaw'), num(offenseRaw, 4)],
        [t('formula.tower.defenseRaw'), num(defenseRaw, 2)],
        [t('score.offense'), num(tower.o && tower.o[index], 1)],
        [t('score.defense'), num(tower.d && tower.d[index], 1)],
        [t('score.speed'), num(tower.s && tower.s[index], 1)],
      ];
      const med = tower.med || {};
      if (graduation) return graduationFormula('tower', tower, formulaGrid([rows[0], ...diagnostics]));
      return `<div class="formula-subcard">`
        + formulaGrid(rows)
        + `<h4>${escapeHtml(t('formula.tower.diagnostics'))}</h4>`
        + formulaGrid(diagnostics)
        + `<p class="formula-note">${escapeHtml(t('formula.tower.med', {
          o: formatNumber(med.o, 4),
          d: formatNumber(med.d, 4),
          s: formatNumber(med.s, 4),
        }))}</p>`
        + formulaNotes(t('formula.tower.formula'), t('formula.scale'))
        + '</div>';
    }

    function leagueFormulaHtml() {
      const index = dialogState.index;
      const trainers = scores.league || [];
      if (trainers.length === 0) return `<p class="muted">${escapeHtml(t('detail.noData'))}</p>`;
      let trainerIndex = Number.isInteger(dialogState.focusTrainer) && trainers[dialogState.focusTrainer]
        ? dialogState.focusTrainer
        : 0;
      if (!Number.isInteger(dialogState.focusTrainer) && state.region) {
        const preferred = trainers.findIndex((trainer) => trainer.region === state.region);
        if (preferred >= 0) trainerIndex = preferred;
      }
      const trainer = trainers[trainerIndex];
      const trainerName = localizedTrainerName(trainer);
      const tuple = Array.isArray(trainer.x) && Array.isArray(trainer.x[index]) ? trainer.x[index] : [];
      const actions = tuple[0];
      const costs = Array.isArray(tuple[1]) ? tuple[1] : [];
      const totalCost = State.totalCostRatio(trainer, index);
      const thisScore = State.scoreFromGrades(trainer, index);
      const meanScore = modeGrades.league.o && modeGrades.league.o[index];
      const rows = [
        [t('formula.league.actions'), num(actions, 1)],
        [t('formula.league.totalCost'), escapeHtml(totalCost == null
          ? t('formula.league.noCost')
          : formatCostPercent(totalCost))],
        [t('detail.thisTrainer'), num(thisScore, 1)],
      ];
      const options = trainers.map((entry, i) => (
        `<option value="${i}"${i === trainerIndex ? ' selected' : ''}>`
        + `${escapeHtml(localizedTrainerName(entry))} · ${escapeHtml(regionName(entry.region))}`
        + '</option>'
      )).join('');
      const opponentRows = (trainer.team || []).map((monIndex, opponentIndex) => {
        const mon = scores.pokemon[monIndex];
        const name = mon ? pokemonName(mon) : `#${monIndex}`;
        const cost = costs[opponentIndex];
        const costText = cost == null || !Number.isFinite(Number(cost))
          ? t('formula.league.noCost')
          : formatCostPercent(cost);
        const label = `${t('detail.leagueOpponentIndex', { index: opponentIndex + 1 })} · ${name}`;
        return `<div class="opponent-cost-row" title="${escapeHtml(label)}">`
          + `${mon ? spriteHtml(mon.id, name, escapeHtml, 'xs', t('sprite.fallback', { name }), mon.dex) : ''}`
          + `<span class="opponent-cost-name">${escapeHtml(name)}</span>`
          + `<span class="opponent-cost-value">${escapeHtml(costText)}</span>`
          + '</div>';
      }).join('');
      const selector = `<div class="formula-select"><label class="detail-select-label">${escapeHtml(t('detail.selectTrainer'))}`
        + `<select data-detail-select="trainer">${options}</select></label></div>`;
      const opponentList = `<h4>${escapeHtml(t('detail.leaguePerOpponent'))}</h4>`
        + `<div class="opponent-cost-list">${opponentRows}</div>`;
      if (graduation) return graduationFormula('league', trainer, formulaGrid(rows.slice(0, 2)) + opponentList, selector);
      return '<div class="formula-subcard">' + selector
        + `<h4>${escapeHtml(trainerName)}${trainer.champion ? ` <span class="champion-tag">${escapeHtml(t('entity.champion'))}</span>` : ''}</h4>`
        + formulaGrid(rows)
        + `<p class="formula-note">${escapeHtml(t('formula.league.mean', { score: formatScore(meanScore) }))}</p>`
        + `<p class="formula-note">${escapeHtml(t('formula.league.med', {
          o: formatNumber(trainer.med && trainer.med.o, 4),
        }))}</p>`
        + opponentList
        + formulaNotes(t('formula.league.formula'), t('league.note'), t('formula.scale'))
        + '</div>';
    }

    function overallFormulaHtml() {
      const index = dialogState.index;
      const { parts, totalWeight, score } = State.overallBreakdown(modeGrades, state.fields, index);
      if (!parts.length) {
        return `<p class="muted">${escapeHtml(t('detail.noData'))}</p>`;
      }
      const cards = parts.map(({ field: mode, weight, score: value }) => {
        const band = scoreBand(value);
        let detail = '';
        if (graduation) {
          detail = t(`graduation.${mode}Component`);
        } else if (mode === 'bosses' || mode === 'biomes') {
          const grades = modeGrades[mode] || {};
          detail = t('detail.offenseDefense', {
            o: formatScore(grades.o && grades.o[index]),
            d: formatScore(grades.d && grades.d[index]),
          });
        } else if (mode === 'tower') {
          detail = `${t('score.towerCost')} ${formatCostPercent(scores.tower?.costs?.[index])}`;
        } else if (mode === 'league') {
          const avgCost = leagueAvgCost(index);
          detail = `${t('score.leagueCost')} ${avgCost == null ? '—' : formatCostPercent(avgCost)}`;
        }
        const pct = Number.isFinite(Number(value))
          ? Math.max(0, Math.min(100, (Number(value) / 200) * 100))
          : 0;
        return `<div class="component-card">`
          + `<div class="component-head"><span>${escapeHtml(modeLabel(mode))} ${formatPercent(weight / totalWeight)}</span>`
          + `<span class="component-score score-text-${band}">${escapeHtml(formatScore(value))}</span></div>`
          + `<span class="gauge-track" aria-hidden="true"><span class="gauge-fill mode-${escapeHtml(mode)}" style="width:${pct.toFixed(1)}%"></span></span>`
          + `<span class="component-detail">${escapeHtml(detail)}</span>`
          + '</div>';
      }).join('');
      const expression = t('formula.overall.expression', {
        parts: parts.map(part => `${formatScore(part.score)} × ${part.weight}`).join(' + '),
        count: totalWeight,
        total: formatScore(score),
      });
      return `<div class="formula-subcard">`
        + `<h4>${escapeHtml(t('formula.overall.components'))}</h4>`
        + `<div class="component-grid">${cards}</div>`
        + formulaNotes(t('formula.overall.formula'), t('formula.overall.missing'), expression,
          t(graduation ? 'graduation.scale' : 'detail.gradeExplanation'))
        + '</div>';
    }

    function entityMatchups(entities, candidateIndex, nameFor, metaFor) {
      const entries = [];
      (entities || []).forEach((entity, entityIndex) => {
        const score = State.scoreFromGrades(entity, candidateIndex);
        if (!Number.isFinite(score)) return;
        entries.push({
          entity,
          entityIndex,
          score,
          name: nameFor(entity, entityIndex),
          meta: metaFor ? metaFor(entity, entityIndex) : '',
        });
      });
      entries.sort((left, right) => (
        right.score - left.score || left.entityIndex - right.entityIndex
      ));
      return entries;
    }

    function renderEntityMatchupColumn(title, entries, focusKind, iconFor) {
      if (!entries.length) {
        return `<div class="matchup-column"><h4>${escapeHtml(title)}</h4>`
          + `<p class="muted small">${escapeHtml(t('detail.noMatchups'))}</p></div>`;
      }
      const items = entries.map((entry) => {
        const icon = iconFor ? iconFor(entry) : '';
        const aria = `${entry.name} ${t('score.score')} ${formatScore(entry.score)}`;
        return `<li class="matchup-item">`
          + `<button type="button" class="matchup-item-button" data-focus-entity="${escapeHtml(focusKind)}" data-entity-index="${entry.entityIndex}" aria-label="${escapeHtml(aria)}">`
          + icon
          + `<span class="matchup-main">`
          + `<span class="matchup-name">${escapeHtml(entry.name)}</span>`
          + (entry.meta ? `<span class="matchup-meta">${escapeHtml(entry.meta)}</span>` : '')
          + '</span>'
          + `<span class="matchup-score">${escapeHtml(formatScore(entry.score))}</span>`
          + '</button></li>';
      }).join('');
      return `<div class="matchup-column"><h4>${escapeHtml(title)}</h4>`
        + `<ul class="matchup-list">${items}</ul></div>`;
    }

    function renderBossMatchups() {
      const index = dialogState.index;
      const entries = entityMatchups(
        scores.bosses,
        index,
        (boss) => pokemonName(scores.pokemon[boss.mon]),
        (boss) => graduation ? graduationMatchupMeta('bosses', boss, index) : t('detail.offenseDefense', {
          o: formatScore(boss.o && boss.o[index]),
          d: formatScore(boss.d && boss.d[index]),
        }),
      ).filter(({ entity }) => !graduation || !state.region || entity.region === state.region);
      if (entries.length === 0) return `<p class="muted">${escapeHtml(t('detail.noMatchups'))}</p>`;
      const iconFor = (entry) => {
        const mon = scores.pokemon[entry.entity.mon];
        if (!mon) return '';
        return spriteHtml(mon.id, entry.name, escapeHtml, 'xs', t('sprite.fallback', { name: entry.name }), mon.dex);
      };
      const best = entries.slice(0, 3);
      const worst = entries.slice(-3).reverse();
      return `<div class="matchup-columns">`
        + renderEntityMatchupColumn(t('detail.best'), best, 'boss', iconFor)
        + renderEntityMatchupColumn(t('detail.worst'), worst, 'boss', iconFor)
        + '</div>';
    }

    function renderBiomeMatchups() {
      const index = dialogState.index;
      const selected = state.biomes;
      const entries = entityMatchups(
        biomes,
        index,
        (biome) => localizedBiomeName(biome),
        (biome) => graduation ? graduationMatchupMeta('biomes', biome, index) : t('detail.offenseDefense', {
          o: formatScore(biome.o && biome.o[index]),
          d: formatScore(biome.d && biome.d[index]),
        }),
      ).filter(({ entity }) => selected.length === 0 || selected.includes(entity.id));
      if (entries.length === 0) return `<p class="muted">${escapeHtml(t('detail.noMatchups'))}</p>`;
      if (selected.length) {
        return renderEntityMatchupColumn(t('detail.selectedBiomes'), entries, 'biome');
      }
      const best = entries.slice(0, 3);
      const worst = entries.slice(-3).reverse();
      return `<div class="matchup-columns">`
        + renderEntityMatchupColumn(t('detail.best'), best, 'biome')
        + renderEntityMatchupColumn(t('detail.worst'), worst, 'biome')
        + '</div>';
    }

    function renderLeagueMatchups() {
      const index = dialogState.index;
      const entries = entityMatchups(
        scores.league,
        index,
        (trainer) => localizedTrainerName(trainer),
        (trainer) => {
          if (graduation) return graduationMatchupMeta('league', trainer, index);
          const cost = State.totalCostRatio(trainer, index);
          return `${t('score.hpCost')} ${cost == null ? '—' : formatCostPercent(cost)}`;
        },
      ).filter(({ entity }) => !graduation || !state.region || entity.region === state.region);
      if (entries.length === 0) return `<p class="muted">${escapeHtml(t('detail.noMatchups'))}</p>`;
      const best = entries.slice(0, 3);
      const worst = entries.slice(-3).reverse();
      return `<div class="matchup-columns">`
        + renderEntityMatchupColumn(t('detail.best'), best, 'trainer')
        + renderEntityMatchupColumn(t('detail.worst'), worst, 'trainer')
        + '</div>';
    }

    function overallMatchupDependency(mode) {
      if (mode === 'tower') return mode;
      if (graduation) return null;
      if (mode === 'league' && (scores.league || []).some(trainer => !Array.isArray(trainer.costs))) {
        return mode;
      }
      return null;
    }

    function renderOverallMatchupMode(mode) {
      const scoreNotice = scoreStatusHtml([matrixKey(mode)]);
      if (scoreNotice) return scoreNotice;
      const dependency = overallMatchupDependency(mode);
      matchupLoader.load(dependency);
      return matchupStatusHtml(dependency) || renderModeMatchups(mode);
    }

    function renderOverallMatchups() {
      const sections = State.MODES.map((mode) => (
        `<section class="overall-matchup-group" aria-labelledby="overall-matchup-${mode}">`
        + `<h3 id="overall-matchup-${mode}">${escapeHtml(modeLabel(mode))}</h3>`
        + `<div data-overall-matchup-mode="${mode}">${renderOverallMatchupMode(mode)}</div>`
        + '</section>'
      ));
      return `<div class="overall-matchups">${sections.join('')}</div>`;
    }

    function renderModeMatchups(mode) {
      if (mode === 'bosses') return renderBossMatchups();
      if (mode === 'biomes') return renderBiomeMatchups();
      if (mode === 'league') return renderLeagueMatchups();
      if (mode === 'tower') {
        const index = dialogState.index;
        const tower = scores.tower || {};
        const tuple = Array.isArray(tower.x) && Array.isArray(tower.x[index])
          ? tower.x[index]
          : [];
        const diagnostics = `<div class="matchup-columns">`
          + `<div class="matchup-column"><h4>${escapeHtml(t('detail.towerSlowest'))}</h4>${towerMatchupList(tuple[2], 'rounds')}</div>`
          + `<div class="matchup-column"><h4>${escapeHtml(t('detail.towerHardest'))}</h4>${towerMatchupList(tuple[5], 'cost')}</div>`
          + '</div>';
        return graduation ? graduationMetricRows('tower', tower, index)
          + secondaryDetails('graduation.secondary', diagnostics) : diagnostics;
      }
      return `<p class="muted">${escapeHtml(t('detail.noMatchups'))}</p>`;
    }

    function typeChartHtml(pokemon) {
      const types = Array.isArray(pokemon.types) ? pokemon.types : [];
      const defProfile = defensiveProfile(scores, types);
      const separator = t('common.listSeparator');
      const typeList = types.map((type) => typeLabel(type)).join(' / ');

      const chartBadge = (type, multiplier, title) => {
        const cellClass = multiplier === 0
          ? 'mult-zero'
          : multiplier > 1
            ? 'mult-strong'
            : multiplier < 1
              ? 'mult-resist'
              : 'mult-neutral';
        return `<span class="chart-type type-${escapeHtml(type)} ${cellClass}" title="${escapeHtml(title)}">`
          + `<span class="chart-type-name">${escapeHtml(typeLabel(type))}</span>`
          + `<span class="chart-mult">${escapeHtml(formatMultiplier(multiplier))}</span>`
          + '</span>';
      };

      const defGrid = (scores.types || []).map((attackType) => {
        const multiplier = typeEffectiveness(scores.chart, attackType, types);
        return chartBadge(
          attackType,
          multiplier,
          t('detail.typeChartTip', {
            type: typeLabel(attackType),
            mult: formatMultiplier(multiplier),
          }),
        );
      }).join('');

      const summaryLines = (groups) => groups
        .filter(([, entries]) => entries.length > 0)
        .map(([label, entries]) => {
          const body = entries.map((entry) => (
            `${typeLabel(entry.type)} ${formatMultiplier(entry.mult)}`
          )).join(separator);
          return `<p>${escapeHtml(t(label, { types: body }))}</p>`;
        }).join('');

      const defSummary = summaryLines([
        ['detail.typeChartWeak', defProfile.weak],
        ['detail.typeChartResist', defProfile.resist],
        ['detail.typeChartImmune', defProfile.immune],
        ['detail.typeChartNeutral', defProfile.neutral],
      ]);
      const atkSections = types.map((attackType) => {
        const profile = offensiveProfile(scores, attackType);
        const grid = (scores.types || []).map((defendType) => {
          const multiplier = typeEffectiveness(scores.chart, attackType, [defendType]);
          return chartBadge(
            defendType,
            multiplier,
            t('detail.typeChartTip', {
              type: typeLabel(defendType),
              mult: formatMultiplier(multiplier),
            }),
          );
        }).join('');
        const summary = summaryLines([
          ['detail.typeChartStrong', profile.weak],
          ['detail.typeChartResisted', profile.resist],
          ['detail.typeChartNoEffect', profile.immune],
          ['detail.typeChartNeutralAgainst', profile.neutral],
        ]);
        return `<div class="type-chart-attacker">`
          + `<h4>${escapeHtml(t('detail.typeChartAttacker', { types: typeLabel(attackType) }))}</h4>`
          + `<div class="type-chart-grid" aria-hidden="true">${grid}</div>`
          + `<div class="sr-only">${summary}</div>`
          + '</div>';
      }).join('');

      return `<details class="type-chart-popover">`
        + `<summary>${escapeHtml(t('detail.typeChartTitle'))}</summary>`
        + '<div class="type-chart-body">'
        + `<h3 class="sr-only">${escapeHtml(t('detail.typeChartTitle'))}</h3>`
        + `<h4>${escapeHtml(t('detail.typeChartDefender', { types: typeList }))}</h4>`
        + `<div class="type-chart-grid" aria-hidden="true">${defGrid}</div>`
        + `<div class="sr-only">${defSummary}</div>`
        + atkSections
        + '</div></details>';
    }

    function movesTableHtml(pokemon) {
      const moves = (pokemon.mv || [])
        .map((moveIndex) => scores.moves[moveIndex])
        .filter(Boolean);
      if (moves.length === 0) {
        return `<p class="muted">${escapeHtml(t('detail.movesEmpty'))}</p>`;
      }
      const rows = moves.map((move) => {
        const name = moveName(move);
        const moveIndex = moveIndexByRef.get(move);
        const otherName = alternateName('moves', moveIndex, name);
        const titleAttr = otherName
          ? ` title="${escapeHtml(t('detail.otherName', { name: otherName }))}"`
          : '';
        const power = Number(move.power) > 0 ? formatNumber(move.power, 0) : t('move.noPower');
        const accuracy = move.accuracy == null ? '—' : formatPercent(move.accuracy, 1);
        const statusText = move.status ? statusLabel(move.status) : t('status.none');
        const chanceText = move.status && Number(move.statusChance) > 0
          ? ` · ${formatPercent(move.statusChance, 0)}`
          : '';
        return `<tr>`
          + `<td class="move-name"${titleAttr}>${escapeHtml(name)}</td>`
          + `<td>${typeBadgesForTypes([move.type], false)}</td>`
          + `<td><span class="tag">${escapeHtml(categoryLabel(move.category))}</span></td>`
          + `<td class="move-power">${escapeHtml(power)}</td>`
          + `<td class="move-accuracy">${escapeHtml(accuracy)}</td>`
          + `<td>${escapeHtml(`${statusText}${chanceText}`)}</td>`
          + '</tr>';
      }).join('');
      return `<div class="table-wrap"><table class="moves-table">`
        + '<thead><tr>'
        + `<th>${escapeHtml(t('move.name'))}</th>`
        + `<th>${escapeHtml(t('move.type'))}</th>`
        + `<th>${escapeHtml(t('move.category'))}</th>`
        + `<th>${escapeHtml(t('move.power'))}</th>`
        + `<th>${escapeHtml(t('move.accuracy'))}</th>`
        + `<th>${escapeHtml(t('move.status'))}</th>`
        + '</tr></thead>'
        + `<tbody>${rows}</tbody>`
        + '</table></div>';
    }

    function detailFormulaHtml(tab) {
      if (tab === 'bosses') return bossFormulaHtml();
      if (tab === 'biomes') return biomeFormulaHtml();
      if (tab === 'tower') return towerFormulaHtml();
      if (tab === 'league') return leagueFormulaHtml();
      return '';
    }

    function detailMode(section) {
      return section === 'formula' ? dialogState.formulaMode : dialogState.tab;
    }

    function detailDependency(section) {
      const tab = detailMode(section);
      if (tab === 'overall') return null;
      return section === 'formula' || tab === 'tower' || (!graduation && tab === 'league') ? tab : null;
    }

    function scoreStatusHtml(keys) {
      const failed = keys.find((key) => scoreLoader.status(key) === 'error');
      if (!failed && keys.every((key) => scoreLoader.status(key) === 'ready')) return '';
      const message = failed ? t('scores.loadError') : t('scores.loading');
      const retry = failed
        ? '<button type="button" class="button" data-score-retry="' + escapeHtml(failed)
          + '">' + escapeHtml(t('common.retry')) + '</button>'
        : '';
      return '<div class="data-status"><p role="status">' + escapeHtml(message) + '</p>' + retry + '</div>';
    }

    function detailScoreKeys(section) {
      if (section === 'stats') return ['pokemon-details'];
      if (section === 'moves') return ['pokemon-details', 'moves'];
      const tab = detailMode(section);
      if (tab === 'overall') {
        if (section === 'matchups') return MATRIX_MODES;
        return !graduation && state.fields.includes('league') ? ['league'] : [];
      }
      if (tab === 'bosses' && section === 'formula') return [matrixKey(tab), 'moves'];
      return [matrixKey(tab)];
    }

    function matchupStatusHtml(mode) {
      const status = matchupLoader.status(mode);
      if (status === 'ready') return '';
      const message = t(status === 'error' ? 'detail.matchupLoadError' : 'detail.matchupLoading');
      const retry = status === 'error'
        ? `<button type="button" class="button" data-matchup-retry="${escapeHtml(mode)}">${escapeHtml(t('common.retry'))}</button>`
        : '';
      return `<div class="data-status"><p role="status">${escapeHtml(message)}</p>${retry}</div>`;
    }

    function detailMatchupContent(section) {
      const mode = detailMode(section);
      if (mode === 'overall') {
        return section === 'matchups' ? renderOverallMatchups() : overallFormulaHtml();
      }
      const keys = detailScoreKeys(section);
      const notice = scoreStatusHtml(graduation ? keys.filter((key) => key !== 'moves') : keys)
        || matchupStatusHtml(detailDependency(section));
      return notice || (section === 'matchups' ? renderModeMatchups(mode) : detailFormulaHtml(mode));
    }

    function detailFormulaContextHtml() {
      const { tab, formulaMode } = dialogState;
      if (tab !== 'overall' || formulaMode === 'overall') return '';
      return `<h3>${escapeHtml(modeLabel(formulaMode))}</h3>`
        + `<button type="button" class="button" data-overall-breakdown>${escapeHtml(t('detail.backToOverall'))}</button>`;
    }

    function detailMovesTitle(pokemon) {
      return Array.isArray(pokemon.mv)
        ? t('detail.movesTitle', { count: pokemon.mv.length })
        : t('detail.movesShort');
    }

    function detailMovesContent(pokemon) {
      return scoreStatusHtml(detailScoreKeys('moves')) || movesTableHtml(pokemon);
    }

    function refreshDetailSection(section, mode) {
      if (mode && section === 'matchups' && dialogState.tab === 'overall') {
        const group = els.dialogBody?.querySelector(`[data-overall-matchup-mode="${mode}"]`);
        if (group) {
          group.innerHTML = renderOverallMatchupMode(mode);
          return;
        }
      }
      const name = section === 'stats' || section === 'moves'
        ? 'data-detail-' + section : 'data-matchup-content="' + section + '"';
      const content = els.dialogBody?.querySelector('[' + name + ']');
      if (content) {
        const pokemon = scores.pokemon[dialogState.formIndex];
        if (section === 'stats') content.innerHTML = detailStatsContent(pokemon);
        else if (section === 'moves') {
          setText(els.dialogBody.querySelector('#detail-moves'), detailMovesTitle(pokemon));
          content.innerHTML = detailMovesContent(pokemon);
        } else {
          const notesOpen = section === 'formula' && els.dialogBody.querySelector('.formula-notes')?.open;
          const secondaryOpen = graduation && content.querySelector?.('.secondary-details')?.open;
          content.innerHTML = detailMatchupContent(section);
          if (notesOpen) {
            const notes = els.dialogBody.querySelector('.formula-notes');
            if (notes) notes.open = true;
          }
          if (secondaryOpen) {
            const secondary = content.querySelector('.secondary-details');
            if (secondary) secondary.open = true;
          }
        }
      }
    }

    function refreshMatchupViews(mode) {
      if (!dialogState || !els.dialogBody) return;
      for (const section of ['formula', 'matchups']) {
        const dependency = section === 'matchups' && dialogState.tab === 'overall'
          ? overallMatchupDependency(mode) : detailDependency(section);
        const refreshOverallCosts = !graduation && section === 'formula' && dialogState.formulaMode === 'overall'
          && mode === 'league' && state.fields.includes(mode);
        const refreshMetrics = graduation && section === 'matchups'
          && (dialogState.tab === 'overall' || dialogState.tab === mode);
        if (dependency === mode || refreshOverallCosts || refreshMetrics) refreshDetailSection(section, mode);
      }
      if (graduation && mode === 'tower' && state.tab === 'tower') renderResults();
    }

    function retryScoreAssets(event) {
      const retry = event.target.closest('[data-score-retry]');
      if (!retry) return false;
      const key = retry.dataset.scoreRetry;
      scoreLoader.load(key, true);
      if (key === 'forecasts') renderForecasts();
      if (key === matrixKey(state.tab)) renderResults();
      if (dialogState) {
        for (const section of ['stats', 'moves', 'formula', 'matchups']) {
          if (detailScoreKeys(section).includes(key)) refreshDetailSection(section, key);
        }
      }
      return true;
    }

    function retryMatchups(event) {
      const retry = event.target.closest('[data-matchup-retry]');
      if (!retry) return false;
      const mode = retry.dataset.matchupRetry;
      if (State.MODES.includes(mode)) {
        matchupLoader.load(mode, true);
        refreshMatchupViews(mode);
      }
      return true;
    }

    function signedTasteScore(value) {
      const magnitude = Math.abs(value);
      const rounded = formatNumber(magnitude, 2);
      if (graduation && rounded === '0') return rounded;
      const digits = rounded === '0' && value !== 0 ? String(magnitude) : rounded;
      const sign = value === 0 ? '' : value < 0 ? '−' : '+';
      return sign + digits;
    }

    function tasteOverallHtml(taste, compact = false) {
      const isOverall = Number.isFinite(taste.overall);
      const value = isOverall || graduation ? taste.overall : taste.delta;
      if (!Number.isFinite(value)) return '';
      const delta = signedTasteScore(value);
      let key = 'detail.tasteNet';
      if (graduation && isOverall) {
        key = compact ? 'graduation.tasteCompact' : 'graduation.tasteOverall';
      } else if (isOverall && compact) {
        key = 'card.tasteOverall';
      } else if (isOverall) {
        const allModes = State.MODES.every((mode) => Number.isFinite(taste.deltas?.[mode]));
        key = allModes ? 'detail.tasteOverallFour' : 'detail.tasteOverall';
      }
      const tag = compact ? 'span' : 'p';
      return `<${tag} class="note taste-overall">${escapeHtml(t(key, { delta }))}</${tag}>`;
    }

    function tasteComparisonHtml(taste, compact = false) {
      const modes = State.MODES.filter((mode) => Number.isFinite(taste.deltas?.[mode]));
      if (!modes.length) return '';
      const hasBestPair = (pair) => pair?.up && pair.down && Number.isFinite(pair.delta);
      const hasBest = modes.some((mode) => hasBestPair(taste.bestByMode?.[mode]));
      const points = (value) => {
        const delta = signedTasteScore(value);
        const label = escapeHtml(t('detail.tasteDelta', { delta }));
        return compact
          ? `<span class="sr-only">${label}</span><span aria-hidden="true">${escapeHtml(delta)}</span>`
          : label;
      };
      const flavor = (stat, direction) => {
        const name = t(`taste.${stat}`);
        const label = direction === 'up' ? 'card.tasteLikes' : 'card.tasteDislikes';
        return `<span><span class="sr-only">${escapeHtml(t(label, { tastes: name }))}</span>`
          + `<span class="taste-${direction}" aria-hidden="true">${escapeHtml(name)}</span></span>`;
      };
      const rows = modes.map((mode) => {
        const best = taste.bestByMode?.[mode];
        let pair = '—';
        if (hasBestPair(best)) {
          const matchesRecommendation = best.up === taste.up && best.down === taste.down;
          const gain = graduation ? best.delta - taste.deltas[mode] : best.delta;
          pair = matchesRecommendation
            ? escapeHtml(t('card.tasteAlreadyOptimal'))
            : `${flavor(best.up, 'up')} ${flavor(best.down, 'down')}`
              + ` <span>· ${points(gain)}</span>`;
        }
        return `<tr><th scope="row">${escapeHtml(t(`tabs.${mode}`))}</th><td>${points(taste.deltas[mode])}</td>`
          + (hasBest ? `<td>${pair}</td>` : '') + '</tr>';
      }).join('');
      const caption = graduation ? 'graduation.tasteComparison' : compact ? 'card.tasteImpact' : 'detail.tasteImpact';
      return '<table class="taste-comparison">'
        + `<caption>${escapeHtml(t(caption))}</caption>`
        + `<thead><tr><th scope="col">${escapeHtml(t('detail.tasteMode'))}</th>`
        + `<th scope="col">${escapeHtml(t(graduation ? 'graduation.tasteGain' : 'card.tastePairGain'))}</th>`
        + (hasBest ? `<th scope="col">${escapeHtml(t(graduation ? 'graduation.bestPair' : 'card.tasteBestPair'))}</th>` : '')
        + `</tr></thead><tbody>${rows}</tbody></table>`;
    }

    function detailTasteHtml(taste) {
      if (!taste) return '';
      const boosts = Object.entries(State.tasteBoosts(taste, scores.constants?.tasteCap));
      const card = (stat, direction, rate) => (
        `<div class="taste-card taste-${direction}">`
        + '<div>'
        + `<span class="taste-role">${escapeHtml(t(direction === 'up' ? 'detail.tasteUp' : 'detail.tasteDown'))}</span>`
        + `<strong class="taste-name">${escapeHtml(t(`taste.${stat}`))}</strong>`
        + '</div><div class="taste-effect">'
        + `<span>${escapeHtml(t(`stat.${stat}`))}</span><strong>${rate}</strong>`
        + '</div></div>'
      );
      const cards = boosts
        .map(([stat, rate]) => card(stat, 'up', '+' + formatPercent(rate, 2)))
        .join('')
        + (taste.down
          ? card(taste.down, 'down', buildEffects.down)
          : '');
      const change = graduation ? scores.pokemon[dialogState.index]?.tasteChange : null;
      const comparison = change?.up && change?.down && Number.isFinite(change.gain)
        ? `<p class="note taste-change">${escapeHtml(t('graduation.tasteChange', {
          up: t(`taste.${change.up}`), down: t(`taste.${change.down}`), gain: signedTasteScore(change.gain),
        }))}</p>` : '';
      return '<section class="detail-section detail-taste" aria-labelledby="detail-taste-heading">'
        + '<div class="detail-section-heading">'
        + `<h3 id="detail-taste-heading">${escapeHtml(t('detail.tasteTitle'))}</h3>`
        + tasteOverallHtml(taste)
        + `</div><div class="taste-pair${boosts.length > 1 ? ' taste-pair-full' : ''}">`
        + cards
        + '</div>' + tasteComparisonHtml(taste) + comparison
        + (graduation ? `<p class="note taste-change">${escapeHtml(t('graduation.tasteMethod'))}</p>` : '')
        + '</section>';
    }

    function activeShinyBonus(pokemon) {
      return pokemon.shiny ? fullShinyBonus : 0;
    }

    function detailStatValuesHtml(pokemon) {
      const selection = dialogState.statPreview;
      const taste = activeTaste(dialogState.index);
      const { rankStat, tasteCap, tasteDislike } = scores.constants ?? {};
      const { values, max } = State.detailStatPreview(pokemon.stats, taste, rankStat, {
        ...selection, tasteCap, tasteDislike, shinyBonus: activeShinyBonus(pokemon),
        collectionBonus: pokemon.collectionBonus,
      });
      const rank = selection.r5 ? 'R5' : 'R0';
      const tasteLabel = selection.useTaste
        ? t('detail.tasteToggle')
        : t('detail.tasteNeutral');
      const rows = STAT_KEYS.map((key) => (
        `<div class="stat-row" data-stat="${key}">`
        + `<dt>${escapeHtml(t(`stat.${key}`))}</dt><dd>`
        + '<span class="stat-track" aria-hidden="true">'
        + `<span class="stat-fill" style="width:${100 * (values[key] ?? 0) / max}%"></span></span>`
        + `<strong class="stat-value">${escapeHtml(formatNumber(values[key], 0))}</strong>`
        + '</dd></div>'
      )).join('');
      return `<p class="sr-only">${escapeHtml(t('detail.statContext', { rank, taste: tasteLabel }))}</p>`
        + `<dl class="stat-list">${rows}</dl>`;
    }

    function detailStatsHtml(pokemon) {
      const taste = activeTaste(dialogState.index);
      const shinyLabel = activeShinyBonus(pokemon) ? t('detail.shiny', buildEffects) : t('detail.ordinary');
      const toggle = (key, label) => (
        '<label class="stat-toggle">'
        + `<input type="checkbox" role="switch" data-detail-stat-toggle="${key}"${dialogState.statPreview[key] ? ' checked' : ''}>`
        + `<span>${escapeHtml(label)}</span></label>`
      );
      return '<section class="detail-section detail-stats" aria-labelledby="detail-stats-heading">'
        + '<div class="detail-section-heading">'
        + `<h3 id="detail-stats-heading">${escapeHtml(t('detail.statsTitle'))} · ${escapeHtml(shinyLabel)}</h3>`
        + '<div class="stat-controls">'
        + toggle('r5', 'R5')
        + (taste
          ? toggle('useTaste', t('detail.tasteToggle'))
          : '')
        + '</div></div>'
        + `<div data-detail-stat-values aria-live="polite">${detailStatValuesHtml(pokemon)}</div>`
        + '</section>';
    }

    function detailStatsContent(pokemon) {
      return scoreStatusHtml(detailScoreKeys('stats')) || detailStatsHtml(pokemon);
    }

    function renderDetailHeader(pokemon, formOnly = false) {
      const { index, formIndex, forms, tab } = dialogState;
      const name = pokemonName(pokemon);
      const otherName = alternateName('pokemon', formIndex, name);
      const rarity = pokemon.rarity || 'common';
      setText(els.dialogTitle, name);
      setText(els.dialogEyebrow, [t('detail.dex', { dex: pokemon.dex }), regionName(pokemon.region)].join(' · '));
      if (els.dialogSprite) {
        els.dialogSprite.innerHTML = spriteHtml(pokemon.id, name, escapeHtml, 'xl', t('sprite.fallback', { name }), pokemon.dex);
      }
      if (els.dialogTags) {
        els.dialogTags.innerHTML = typeBadgesForTypes(pokemon.types, true)
          + `<span class="tag rarity-${escapeHtml(rarity)}">${escapeHtml(t(`rarity.${rarity}`))}</span>`
          + (forms.length > 1 ? `<span class="tag form-auto">${escapeHtml(t('graduation.auto'))}</span>` : '')
          + (otherName && otherName !== name ? `<span class="detail-alt">${escapeHtml(otherName)}</span>` : '');
      }
      if (els.dialogScore && !formOnly) {
        const currentScore = scoreForTab(modeGrades, State, { tab, fields: state.fields }, index);
        const scopeLabel = tab === 'biomes' ? biomeScoreLabel() : t(`tabs.${tab}`);
        const scoreLabel = tab === 'biomes' && state.biomes.length > 1
          ? scopeLabel : t('score.current', { tab: scopeLabel });
        els.dialogScore.innerHTML = `<span class="muted small">${escapeHtml(scoreLabel)}</span>`
          + `<strong class="detail-score score-text-${scoreBand(currentScore)}">${escapeHtml(currentScore == null ? '—' : formatScore(currentScore))}</strong>`;
      }
    }

    function detailFormSelector() {
      const { forms, index, formIndex } = dialogState;
      if (forms.length < 2) return '';
      const options = forms.map((form) => {
        const pokemon = scores.pokemon[form];
        const type = typeLabel(pokemon.types?.[0]);
        const label = form === index ? t('graduation.normalForm', { type }) : type;
        return `<option value="${form}"${form === formIndex ? ' selected' : ''}>${escapeHtml(label)}</option>`;
      }).join('');
      return '<div class="detail-form-picker">'
        + `<label class="detail-select-label">${escapeHtml(t('graduation.form'))}`
        + `<select data-detail-form aria-describedby="detail-form-note">${options}</select></label>`
        + `<p id="detail-form-note" class="note">${escapeHtml(t('graduation.formNote'))}</p></div>`;
    }

    function detailHtml(pokemon) {
      const formulaContext = detailFormulaContextHtml();
      const panel = (key, content) => (
        `<section id="detail-${key}" class="detail-panel" role="tabpanel" aria-labelledby="detail-tab-${key}"`
        + ` tabindex="0"${key === dialogState.panel ? '' : ' hidden'}>${content}</section>`
      );
      const chart = typeChartHtml(pokemon);
      const formChart = dialogState.forms.length > 1 ? `<div data-form-type-chart>${chart}</div>` : chart;
      return detailFormSelector() + panel('overview', detailTasteHtml(activeTaste(dialogState.index))
        + '<div data-detail-stats>' + detailStatsContent(pokemon) + '</div>')
        + panel('learnset', formChart
          + '<section class="detail-section">'
          + `<h3 id="detail-moves">${escapeHtml(detailMovesTitle(pokemon))}</h3>`
          + '<div data-detail-moves>' + detailMovesContent(pokemon) + '</div></section>')
        + panel('matchups', `<h3 class="sr-only">${escapeHtml(t('detail.matchupsShort'))}</h3>`
          + `<div class="detail-matchup-content" data-matchup-content="matchups">${detailMatchupContent('matchups')}</div>`)
        + panel('formula', `<h3 class="sr-only">${escapeHtml(t('detail.breakdown'))}</h3>`
          + `<div class="detail-formula-context" data-formula-context${formulaContext ? '' : ' hidden'}>${formulaContext}</div>`
          + `<div class="detail-matchup-content" data-matchup-content="formula">${detailMatchupContent('formula')}</div>`);
    }

    function selectDetailPanel(key) {
      if (!dialogState || !els.dialogNav) return;
      if (dialogState.panel !== key) els.dialogBody.scrollTop = 0;
      dialogState.panel = key;
      for (const button of els.dialogNav.querySelectorAll('[data-detail-tab]')) {
        const name = button.dataset.detailTab;
        const selected = key === name;
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
        const panel = byId(`detail-${name}`);
        if (panel) panel.hidden = !selected;
      }
    }

    function requestDetailAssets(section) {
      for (const key of detailScoreKeys(section)) scoreLoader.load(key);
      if (section === 'formula' || section === 'matchups') matchupLoader.load(detailDependency(section));
    }

    function renderDetail({ scoresOnly = false } = {}) {
      if (!dialogState || !els.dialogBody) return;
      const pokemon = scores.pokemon[dialogState.formIndex];
      if (!pokemon) return;
      for (const section of ['stats', 'moves', 'formula', 'matchups']) {
        requestDetailAssets(section);
      }
      renderDetailHeader(pokemon);
      if (scoresOnly) {
        refreshDetailSection('formula');
        refreshDetailSection('matchups');
        return;
      }
      const scrollTop = els.dialogBody.scrollTop;
      els.dialogBody.innerHTML = detailHtml(pokemon);
      selectDetailPanel(dialogState.panel);
      els.dialogBody.scrollTop = scrollTop;
    }

    function onDialogClosed() {
      if (!dialogState) return;
      if (els.dialog && els.dialog.open) return;
      // A timed encounter may have disappeared while its details were open.
      const target = dialogState.returnFocus?.isConnected
        ? dialogState.returnFocus
        : dialogState.fallbackFocus;
      dialogState = null;
      doc.body.classList.remove('dialog-open');
      if (target && target.isConnected && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      } else if (els.search && typeof els.search.focus === 'function') {
        els.search.focus({ preventScroll: true });
      }
    }

    function closeDetail() {
      if (!els.dialog || !dialogState) return;
      if (typeof els.dialog.close === 'function' && els.dialog.open) {
        els.dialog.close();
        return;
      }
      els.dialog.removeAttribute('open');
      onDialogClosed();
    }

    function openingForm(index, forms) {
      if (forms.length < 2 || index !== forms[0]) return index;
      const needle = State.normalizeSearch(state.q);
      if (needle) {
        const matching = forms.filter((form) => {
          const pokemon = scores.pokemon[form];
          return String(pokemon.id) === needle || State.pokemonSearchNames(pokemon, searchNamesForPokemon(form, pokemon))
            .some((name) => State.normalizeSearch(name) === needle);
        });
        if (matching.length === 1) return matching[0];
      }
      const matchingTypes = forms.filter((form) => scores.pokemon[form].types?.some((type) => state.types.includes(type)));
      return matchingTypes.length === 1 ? matchingTypes[0] : index;
    }

    function openHashForm(hash) {
      if (!graduation) return;
      const fragment = String(hash ?? '').replace(/^#/, '');
      const params = new URLSearchParams(fragment);
      const alias = params.get('pokemon') ?? params.get('detail') ?? params.get('form') ?? fragment;
      if (!/^\d+$/.test(alias)) return;
      const index = scores.pokemon.findIndex((pokemon) => String(pokemon.id) === alias
        && (Number.isInteger(pokemon.owner) || pokemon.forms?.length > 1));
      if (index !== -1) openDetail(index, { explicitForm: true });
    }

    function openDetail(form, context) {
      if (!Number.isInteger(form) || !scores.pokemon[form]) return;
      closeTastePopover();
      const ctx = context || {};
      const owner = graduation ? scores.pokemon[form].owner : null;
      const index = Number.isInteger(owner) && scores.pokemon[owner] ? owner : form;
      const forms = graduation ? State.formIndices(scores.pokemon, index) : [index];
      const taste = activeTaste(index);
      dialogState = {
        index,
        forms,
        formIndex: ctx.explicitForm ? form : openingForm(form, forms),
        tab: state.tab,
        formulaMode: state.tab,
        panel: 'overview',
        focusBoss: Number.isInteger(ctx.bossIndex) ? ctx.bossIndex : null,
        focusBiome: Number.isInteger(ctx.biomeIndex) ? ctx.biomeIndex
          : biomes.findIndex((biome) => biome.id === state.biomes[0]),
        focusTrainer: Number.isInteger(ctx.trainerIndex) ? ctx.trainerIndex : null,
        statPreview: {
          r5: true,
          useTaste: Boolean(taste),
        },
        returnFocus: doc.activeElement,
        fallbackFocus: ctx.fallbackFocus,
      };
      renderDetail();
      if (els.dialog) {
        if (typeof els.dialog.showModal === 'function') {
          if (!els.dialog.open) els.dialog.showModal();
        } else {
          els.dialog.setAttribute('open', '');
        }
      }
      doc.body.classList.add('dialog-open');
      if (els.dialogClose && typeof els.dialogClose.focus === 'function') {
        els.dialogClose.focus({ preventScroll: true });
      }
      if (els.dialogBody) els.dialogBody.scrollTop = 0;
    }

    function onDetailChange(event) {
      if (!dialogState) return;
      const form = event.target.closest('[data-detail-form]');
      if (form) {
        const index = Number(form.value);
        if (!dialogState.forms.includes(index) || dialogState.formIndex === index) return;
        dialogState.formIndex = index;
        const pokemon = scores.pokemon[index];
        renderDetailHeader(pokemon, true);
        refreshDetailSection('stats');
        refreshDetailSection('moves');
        const chart = els.dialogBody.querySelector('[data-form-type-chart]');
        if (chart) chart.innerHTML = typeChartHtml(pokemon);
        return;
      }
      const toggle = event.target.closest('[data-detail-stat-toggle]');
      if (toggle) {
        const key = toggle.dataset.detailStatToggle;
        if (!Object.hasOwn(dialogState.statPreview, key)) return;
        dialogState.statPreview[key] = toggle.checked;
        const preview = els.dialogBody.querySelector('[data-detail-stat-values]');
        preview.innerHTML = detailStatValuesHtml(scores.pokemon[dialogState.formIndex]);
        return;
      }
      const select = event.target.closest('[data-detail-select]');
      if (!select) return;
      focusDetailEntity(select.dataset.detailSelect, Number(select.value));
    }

    function onDetailClick(event) {
      if (!dialogState) return;
      if (retryScoreAssets(event) || retryMatchups(event)) return;
      if (event.target.closest('[data-overall-breakdown]')) {
        showDetailFormula('overall');
        byId('detail-formula')?.focus({ preventScroll: true });
        return;
      }
      const button = event.target.closest('[data-focus-entity]');
      if (button) focusDetailEntity(button.dataset.focusEntity, Number(button.dataset.entityIndex));
    }

    function focusDetailEntity(kind, value) {
      if (!Number.isInteger(value)) return;
      if (kind === 'boss') dialogState.focusBoss = value;
      else if (kind === 'biome') dialogState.focusBiome = value;
      else if (kind === 'trainer') dialogState.focusTrainer = value;
      else return;
      const mode = { boss: 'bosses', biome: 'biomes', trainer: 'league' }[kind];
      showDetailFormula(mode);
      const select = els.dialogBody.querySelector(`[data-detail-select="${kind}"]`);
      (select || byId('detail-formula'))?.focus({ preventScroll: true });
    }

    function showDetailFormula(mode) {
      if (dialogState.formulaMode !== mode) {
        dialogState.formulaMode = mode;
        const context = els.dialogBody.querySelector('[data-formula-context]');
        if (context) {
          context.innerHTML = detailFormulaContextHtml();
          context.hidden = !context.innerHTML;
        }
      }
      requestDetailAssets('formula');
      selectDetailPanel('formula');
      refreshDetailSection('formula');
    }

    function onAppClick(event) {
      const presetButton = event.target.closest('[data-forecast-preset]');
      if (presetButton) {
        ui.forecastPreset = presetButton.dataset.forecastPreset;
        for (const button of els.forecastResults.querySelectorAll('[data-forecast-preset]')) {
          button.setAttribute('aria-pressed', String(button === presetButton));
        }
        return;
      }
      const tasteTrigger = event.target.closest('[data-card-taste]');
      if (tasteTrigger) {
        if (tastePopover?.trigger === tasteTrigger
          && (tastePopover.pinned || event.detail === 0)) {
          closeTastePopover();
        } else {
          openTastePopover(tasteTrigger, 'pinned');
        }
        return;
      }
      if (retryScoreAssets(event) || retryMatchups(event)) return;
      const actionEl = event.target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.dataset.action;
        if (action === 'reset-filters') {
          resetFilters();
          return;
        }
        if (action === 'view-biome') {
          const id = actionEl.dataset.biomeId;
          if (biomeIds.includes(id)) {
            replaceBiomeSelection([id]);
            jumpTo(byId('biome-' + id));
          }
          return;
        }
        if (action === 'more-top') {
          const tab = state.tab;
          ui.topLimits[tab] = (ui.topLimits[tab] || INITIAL_TOP[tab] || 50) + TOP_STEP;
          renderResults();
          refocus('more-top');
          return;
        }
        if (action === 'more-column') {
          const key = actionEl.dataset.columnKey;
          if (!key) return;
          ui.columnRowLimits[key] = (ui.columnRowLimits[key] || COLUMN_ROW_INITIAL) + COLUMN_ROW_STEP;
          renderResults();
          refocus(`more-${key}`);
          return;
        }
        if (action === 'more-columns') {
          const kind = actionEl.dataset.columnKind;
          if (kind !== 'bosses' && kind !== 'league') return;
          ui.columnPageLimits[kind] = (ui.columnPageLimits[kind] || COLUMN_PAGE_INITIAL) + COLUMN_PAGE_STEP;
          renderResults();
          refocus(`more-columns:${kind}`);
          return;
        }
      }

      const pokemonEl = event.target.closest('[data-pokemon-index]');
      if (!pokemonEl) return;
      const index = Number(pokemonEl.dataset.pokemonIndex);
      const bossRaw = pokemonEl.dataset.bossIndex;
      const biomeRaw = pokemonEl.dataset.biomeIndex;
      const trainerRaw = pokemonEl.dataset.trainerIndex;
      openDetail(index, {
        bossIndex: bossRaw != null && bossRaw !== '' ? Number(bossRaw) : null,
        biomeIndex: biomeRaw != null && biomeRaw !== '' ? Number(biomeRaw) : null,
        trainerIndex: trainerRaw != null && trainerRaw !== '' ? Number(trainerRaw) : null,
      });
    }

    function renderRaidBoss(id, caption, shiny = false) {
      const index = scores.pokemon.findIndex(mon => mon.id === id);
      const mon = scores.pokemon[index];
      const name = mon ? pokemonName(mon) : `#${id}`;
      const sprite = spriteHtml(id, '', escapeHtml, 'sm', t('sprite.fallback', { name }), mon?.dex ?? id, shiny);
      const content = `<span aria-hidden="true">${sprite}</span><strong>${escapeHtml(name)}</strong>`
        + `<span class="raid-region">${escapeHtml(caption)}</span>`;
      return mon
        ? `<button type="button" class="raid-boss" data-raid-index="${index}">${content}</button>`
        : `<div class="raid-boss">${content}</div>`;
    }

    async function switchLanguage(value) {
      const next = I18n.normalizeLocale(value);
      if (!next || next === lang) return;
      const previous = lang;
      if (els.lang) els.lang.disabled = true;
      try {
        await activateLocale(next);
        raids?.localize();
        writeStorage('lang', lang);
        typeTooltipCache = { lang: null, map: null };
        render();
        if (dialogState) renderDetail();
        if (els.status) {
          els.status.textContent = I18n.localeByCode(lang)?.label || lang;
        }
      } catch {
        if (els.lang) {
          if (String(els.lang.tagName || '').toLowerCase() === 'select') {
            els.lang.value = previous;
          } else {
            syncLanguageOptions();
          }
        }
        if (els.status) els.status.textContent = t('empty.loadError');
      } finally {
        if (els.lang) els.lang.disabled = false;
      }
    }

    function bindEvents() {
      if (els.app) els.app.addEventListener('click', onAppClick);
      els.forecastTarget?.addEventListener('change', () => {
        ui.forecastIndex[state.tab] = Number(els.forecastTarget.value);
        renderForecasts();
      });
      bindTastePopoverEvents();
      if (els.skipLink) {
        els.skipLink.addEventListener('click', (event) => {
          if (!els.main) return;
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          if (typeof els.main.focus === 'function') els.main.focus();
        });
      }

      if (els.search) {
        els.search.addEventListener('input', () => {
          state.q = els.search.value;
          if (els.searchClear) els.searchClear.hidden = !state.q;
          resetUiLimits();
          persistHash();
          renderResults();
        });
        els.search.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && !tastePopover && (els.search.value || state.q)) {
            clearSearch(false);
          }
        });
      }
      if (els.searchClear) {
        els.searchClear.addEventListener('click', () => clearSearch(true));
      }
      if (els.region) {
        els.region.addEventListener('change', () => {
          const next = els.region.value;
          state.region = (scores.regions || []).some((region) => region.key === next)
            ? next
            : '';
          resetUiLimits();
          persistHash();
          render();
        });
      }
      if (els.biomeAll) {
        els.biomeAll.addEventListener('click', () => replaceBiomeSelection([]));
      }
      if (els.reset) els.reset.addEventListener('click', resetFilters);
      if (els.filterToggle) {
        els.filterToggle.addEventListener('click', () => setFiltersOpen(Boolean(els.filterOptions?.hidden)));
      }
      if (els.megaToggle) {
        els.megaToggle.addEventListener('click', () => {
          state.mega = !state.mega;
          resetUiLimits();
          persistHash();
          render();
        });
      }
      if (els.boardsJump) {
        els.boardsJump.addEventListener('click', () => jumpTo(els.boards));
      }
      if (els.lang) {
        const tagName = String(els.lang.tagName || '').toLowerCase();
        if (tagName === 'select') {
          els.lang.addEventListener('change', () => switchLanguage(els.lang.value));
        } else {
          els.lang.addEventListener('click', () => {
            const codes = I18n.LOCALE_CODES;
            const index = codes.indexOf(lang);
            switchLanguage(codes[(index + 1) % codes.length]);
          });
        }
      }
      if (els.theme) {
        els.theme.addEventListener('click', () => {
          theme = theme === 'dark' ? 'light' : 'dark';
          writeStorage('theme', theme);
          syncControls();
        });
      }
      if (els.help) els.help.addEventListener('click', toggleHelp);
      doc.addEventListener('click', (event) => {
        if (!tastePopoverContains(event.target)) closeTastePopover();
        if (!els.helpPanel || els.helpPanel.hidden) return;
        if (event.target.closest('#help-panel') || event.target.closest('#help')) return;
        closeHelp();
      });
      doc.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (tastePopover) {
          const { trigger, panel } = tastePopover;
          if (panel.contains(doc.activeElement)) trigger.focus({ preventScroll: true });
          closeTastePopover();
          event.preventDefault?.();
          return;
        }
        if (els.helpPanel && !els.helpPanel.hidden) {
          closeHelp();
          els.help?.focus();
        }
        if (els.filterOptions && !els.filterOptions.hidden
          && (els.filterOptions.contains(event.target) || event.target === els.filterToggle)) {
          setFiltersOpen(false);
          els.filterToggle?.focus();
        }
        if (els.dialog && els.dialog.open && typeof els.dialog.showModal !== 'function') {
          closeDetail();
        }
      });

      if (els.dialog) {
        els.dialog.addEventListener('cancel', (event) => {
          event.preventDefault();
          closeDetail();
        });
        els.dialog.addEventListener('close', onDialogClosed);
        els.dialog.addEventListener('click', (event) => {
          if (event.target === els.dialog) closeDetail();
        });
      }
      if (els.dialogClose) els.dialogClose.addEventListener('click', closeDetail);
      if (els.dialogNav) {
        els.dialogNav.addEventListener('click', (event) => {
          const button = event.target.closest('[data-detail-tab]');
          if (button) selectDetailPanel(button.dataset.detailTab);
        });
        els.dialogNav.addEventListener('keydown', (event) => {
          const next = adjacentTab(event, els.dialogNav, '[data-detail-tab]');
          if (!next) return;
          selectDetailPanel(next.dataset.detailTab);
          next.focus();
        });
      }
      if (els.dialogBody) {
        els.dialogBody.addEventListener('change', onDetailChange);
        els.dialogBody.addEventListener('click', onDetailClick);
      }
      if (win.addEventListener) {
        win.addEventListener('hashchange', () => {
          const currentHash = win.location ? win.location.hash : '';
          if (isReservedInPageHash(currentHash)) return;
          if (dialogState) closeDetail();
          state = parseViewState(currentHash);
          resetUiLimits();
          render();
          openHashForm(currentHash);
        });
      }
    }

    requestViewScores();
    try {
      await activateLocale(lang);
    } catch {
      try {
        await activateLocale(I18n.DEFAULT_LOCALE);
      } catch {
        showLoadError(I18n.DEFAULT_LOCALE);
        return null;
      }
    }

    const currentHash = win.location?.hash;
    if (!isReservedInPageHash(currentHash)) state = parseViewState(currentHash);
    const raids = win.PokeCatchRaids?.mount({
      doc, regions: scores.regions.map(region => region.key),
      market: scores.market,
      storage: { read: readStorage, write: writeStorage },
      t, regionName, renderBoss: renderRaidBoss, openBoss: openDetail, closeHelp,
    });
    buildTabs();
    buildChips();
    bindEvents();
    initialRenderReady = true;
    render();
    openHashForm(currentHash);

    return {
      render,
      getState: () => state,
    };
  }

  const api = {
    init,
    buildModeGrades,
    scoreForTab,
    filterCandidates,
    modeEntityCounts,
    rankIndices,
    rankEntity,
    typeEffectiveness,
    defensiveProfile,
    offensiveProfile,
    spriteHtml,
    formatNumber,
    formatScore,
    formatPercent,
    formatMultiplier,
    scoreBand,
    effectivePokemonHp,
    bossDotContribution,
    loadErrorMessage,
    createLocaleLoader,
    createMatchupLoader,
    createScoreLoader,
    prefetchScoreAssets,
    isReservedInPageHash,
  };

  if (typeof document !== 'undefined' && !root.__POKECATCH_APP_NO_AUTO_INIT__) {
    const reportInitError = (error) => {
      if (typeof console !== 'undefined' && typeof console.error === 'function') {
        console.error(error);
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        init().catch(reportInitError);
      });
    } else {
      init().catch(reportInitError);
    }
  }

  return api;
});

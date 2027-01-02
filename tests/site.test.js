'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { pathToFileURL, fileURLToPath } = require('node:url');

const root = path.resolve(__dirname, '..');
const docsDir = path.join(root, 'docs');

const {
  TYPES,
  RARITIES,
  TABS,
  MODES,
  escapeHtml,
} = require('../docs/state.js');
const { LOCALE_CODES } = require('../docs/i18n.js');

const REQUIRED_IDS = [
  'app',
  'tabs',
  'search',
  'types',
  'rarity',
  'mega-toggle',
  'help-full',
  'region',
  'fields',
  'reset',
  'lang',
  'theme',
  'help',
  'build',
  'raid-trigger',
  'raid-panel',
  'raid-grid',
  'market-title',
  'market-slots',
  'weather-more',
  'weather-popover',
  'weather-forecast',
  'overall-title',
  'overall-sub',
  'top',
  'boards',
  'dialog',
];

function filePath(relativePath) {
  return path.join(root, relativePath);
}

function readFile(relativePath) {
  assert.ok(
    fs.existsSync(filePath(relativePath)),
    `missing file: ${relativePath}`,
  );
  return fs.readFileSync(filePath(relativePath), 'utf8');
}

function extractTags(html, tagName) {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  return [...html.matchAll(pattern)].map((match) => match[0]);
}

function readAttr(tag, name) {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'i',
  );
  const match = tag.match(pattern);
  return match ? (match[1] ?? match[2]) : null;
}

function hasId(html, id) {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bid\\s*=\\s*["']${escaped}["']`, 'i').test(html);
}

function request(port, requestPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method,
        headers: { connection: 'close' },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('daily overview puts hourly forecasts before the raids and omits the countdown and timezone label', () => {
  const html = readFile('docs/index.html');
  const start = html.indexOf('id="raid-panel"');
  const panel = html.slice(start, html.indexOf('</section>', start));
  const sections = ['market-title', 'weather-title', 'raid-title', 'legendary-title'];
  assert.deepEqual(extractTags(panel, 'h2').map(tag => readAttr(tag, 'id')), sections);
  for (const id of ['weather-time', 'raid-reset', 'raid-timer']) assert.equal(hasId(panel, id), false);
  assert.doesNotMatch(panel, /role="timer"/);
});

test('weather more button controls a separate hidden forecast popover', () => {
  const html = readFile('docs/index.html');
  const more = html.match(/<button[^>]*id="weather-more"[^>]*>/);
  assert.ok(more, 'missing weather more button');
  assert.equal(readAttr(more[0], 'aria-controls'), 'weather-popover');
  assert.equal(readAttr(more[0], 'aria-expanded'), 'false');
  const popover = html.match(/<section[^>]*id="weather-popover"[^>]*>/);
  assert.ok(popover, 'missing weather popover');
  assert.match(popover[0], /\bhidden\b/);
});

test('docs/index.html loads local scripts in the required order', () => {
  const html = readFile('docs/index.html');
  const scriptTags = extractTags(html, 'script');
  const scripts = scriptTags
    .map((tag) => readAttr(tag, 'src'))
    .filter(Boolean)
    .map((src) => src.split('?')[0]);

  assert.deepEqual(scripts, [
    'i18n.js',
    'scores.js',
    'state.js',
    'raids.js',
    'app.js',
    'analytics.js',
  ]);

  for (const src of scripts) {
    assert.ok(!/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(src), `external script: ${src}`);
    assert.ok(fs.existsSync(path.join(docsDir, src)), `missing script: ${src}`);
  }
  assert.ok(scriptTags.filter((tag) => readAttr(tag, 'src')).every((tag) => /\bdefer\b/i.test(tag)));
  assert.match(html, /id="score-loading"[^>]*role="status"/);

  const stylesheets = extractTags(html, 'link')
    .filter((tag) => (readAttr(tag, 'rel') || '').toLowerCase().includes('stylesheet'));
  assert.equal(stylesheets.length, 1);
  const cssHref = readAttr(stylesheets[0], 'href')?.split('?')[0];
  assert.equal(cssHref, 'styles.css');
  assert.ok(fs.existsSync(path.join(docsDir, cssHref)));

  const iconTags = extractTags(html, 'link')
    .filter((tag) => (readAttr(tag, 'rel') || '').toLowerCase() === 'icon');
  assert.equal(iconTags.length, 1);
  assert.equal(readAttr(iconTags[0], 'href'), 'icon.svg');
  assert.ok(fs.existsSync(path.join(docsDir, 'icon.svg')));

  const references = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = references.exec(html))) {
    const reference = match[1].trim();
    if (
      !reference
      || reference.startsWith('#')
      || reference.startsWith('?')
      || reference.startsWith('data:')
      || reference.startsWith('mailto:')
    ) {
      continue;
    }
    assert.ok(
      !/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(reference),
      `external asset reference: ${reference}`,
    );
    const clean = decodeURIComponent(reference.split('#')[0].split('?')[0]);
    const resolved = path.resolve(docsDir, clean);
    const relative = path.relative(docsDir, resolved);
    assert.ok(!relative.startsWith('..') && !path.isAbsolute(relative), `reference escapes docs: ${reference}`);
    assert.ok(fs.existsSync(resolved), `missing local reference: ${reference}`);
  }

  assert.match(html, /<title>[^<]+<\/title>/i);
  assert.match(html, /<meta\s+name=["']viewport["']/i);
});

test('the homepage groups weights with the result count', () => {
  const html = readFile('docs/index.html');
  const row = html.slice(html.indexOf('class="filter-row"'), html.indexOf('id="filter-options"'));
  assert.match(row, /id="search"/);
  assert.doesNotMatch(html, /build-view|view-bar|baseline-toggle|full-toggle/);
  const summary = html.slice(html.indexOf('class="ranking-head"'), html.indexOf('id="top"'));
  assert.match(summary, /id="fields-wrap".*id="filter-summary".*id="reset".*id="boards-jump"/s);
  assert.doesNotMatch(html, /id="(?:full-view-state|scale-hint)"|class="results-head"/);
});

test('docs/index.html configures the optional GoatCounter site code via metadata', () => {
  const html = readFile('docs/index.html');
  const metas = extractTags(html, 'meta')
    .filter((tag) => (readAttr(tag, 'name') || '').toLowerCase() === 'goatcounter-site');

  assert.equal(metas.length, 1, 'expected exactly one goatcounter-site meta tag');
  const site = (readAttr(metas[0], 'content') || '').trim();
  assert.ok(
    site === '' || /^[a-z0-9][a-z0-9-]*$/.test(site),
    `invalid GoatCounter site code: ${site}`,
  );
});

test('docs/analytics.js loads GoatCounter only when configured on a public origin', () => {
  readFile('docs/analytics.js');
  const analytics = require('../docs/analytics.js');

  assert.equal(typeof analytics.load, 'function');
  assert.equal(analytics.endpointFor(''), null);
  assert.equal(analytics.endpointFor('Bad Code'), null);
  assert.equal(
    analytics.endpointFor('pokecatch-scorer'),
    'https://pokecatch-scorer.goatcounter.com/count',
  );

  function fakeDocument(siteCode) {
    const appended = [];
    return {
      appended,
      querySelector(selector) {
        assert.equal(selector, 'meta[name="goatcounter-site"]');
        return { getAttribute: () => siteCode };
      },
      createElement(tagName) {
        const attrs = {};
        return {
          tagName: tagName.toUpperCase(),
          async: false,
          src: '',
          setAttribute(name, value) { attrs[name] = value; },
          getAttribute(name) { return attrs[name]; },
        };
      },
      head: {
        appendChild(node) { appended.push(node); },
      },
    };
  }

  const configured = fakeDocument('pokecatch-scorer');
  assert.equal(analytics.load(configured, { protocol: 'file:', hostname: '' }), null);
  assert.equal(analytics.load(configured, { protocol: 'http:', hostname: '127.0.0.1' }), null);
  assert.equal(analytics.load(configured, { protocol: 'http:', hostname: 'localhost' }), null);
  assert.equal(analytics.load(configured, { protocol: 'http:', hostname: '[::1]' }), null);
  assert.equal(configured.appended.length, 0);

  const endpoint = analytics.load(configured, {
    protocol: 'https:',
    hostname: 'wddvictor.github.io',
  });
  assert.equal(endpoint, 'https://pokecatch-scorer.goatcounter.com/count');
  assert.equal(configured.appended.length, 1);
  assert.equal(configured.appended[0].tagName, 'SCRIPT');
  assert.equal(configured.appended[0].src, 'https://gc.zgo.at/count.js');
  assert.equal(configured.appended[0].async, true);
  assert.equal(
    configured.appended[0].getAttribute('data-goatcounter'),
    'https://pokecatch-scorer.goatcounter.com/count',
  );

  const unconfigured = fakeDocument('');
  assert.equal(
    analytics.load(unconfigured, { protocol: 'https:', hostname: 'wddvictor.github.io' }),
    null,
  );
  assert.equal(unconfigured.appended.length, 0);
});

test('docs/index.html exposes every required ID and an accessible dialog', () => {
  const html = readFile('docs/index.html');

  for (const id of REQUIRED_IDS) {
    assert.ok(hasId(html, id), `missing required id: #${id}`);
  }

  const megaTag = extractTags(html, 'button')
    .find((tag) => readAttr(tag, 'id') === 'mega-toggle');
  assert.ok(megaTag, 'missing Mega toggle');
  assert.equal(readAttr(megaTag, 'aria-pressed'), 'true');

  const dialogTags = extractTags(html, 'dialog');
  const dialogTag = dialogTags.find((tag) => readAttr(tag, 'id') === 'dialog');
  assert.ok(dialogTag, 'missing <dialog id="dialog">');
  assert.ok(
    readAttr(dialogTag, 'aria-labelledby') || readAttr(dialogTag, 'aria-label'),
    'dialog needs an accessible label',
  );

  const tabsTag = extractTags(html, 'nav').find((tag) => readAttr(tag, 'id') === 'tabs')
    || extractTags(html, 'div').find((tag) => readAttr(tag, 'id') === 'tabs')
    || '';
  assert.match(tabsTag, /role=["']tablist["']/i);

  const searchTag = extractTags(html, 'input')
    .find((tag) => readAttr(tag, 'id') === 'search');
  assert.ok(searchTag, 'missing search input');
  assert.ok(
    readAttr(searchTag, 'aria-label') || /<label[^>]+for=["']search["']/i.test(html),
    'search input needs a label',
  );

  for (const id of ['types', 'rarity', 'fields']) {
    const tag = extractTags(html, 'div').find((entry) => readAttr(entry, 'id') === id)
      || extractTags(html, 'span').find((entry) => readAttr(entry, 'id') === id)
      || '';
    assert.match(tag, /role=["']group["']/i, `#${id} should be a labeled group`);
  }

  const regionTag = extractTags(html, 'select')
    .find((tag) => readAttr(tag, 'id') === 'region');
  assert.ok(regionTag, 'missing region select');
  assert.ok(
    readAttr(regionTag, 'aria-label') || /<label[^>]+for=["']region["']/i.test(html),
    'region select needs a label',
  );

  for (const id of ['theme', 'help', 'reset']) {
    const tag = extractTags(html, 'button')
      .find((entry) => readAttr(entry, 'id') === id);
    assert.ok(tag, `missing button #${id}`);
  }
  const languageSelect = extractTags(html, 'select')
    .find((tag) => readAttr(tag, 'id') === 'lang');
  assert.ok(languageSelect, 'missing language select');
  assert.ok(readAttr(languageSelect, 'aria-label'), 'language select needs a label');
  for (const code of LOCALE_CODES) {
    assert.match(
      html,
      new RegExp(`<option value=["']${code}["']`),
      `missing language option: ${code}`,
    );
  }

  const mainTag = extractTags(html, 'main')
    .find((tag) => readAttr(tag, 'id') === 'main');
  assert.ok(mainTag, 'missing <main id="main">');
  assert.equal(readAttr(mainTag, 'tabindex'), '-1', 'main must be programmatically focusable');

  const skipLink = extractTags(html, 'a')
    .find((tag) => (readAttr(tag, 'class') || '').split(/\s+/).includes('skip-link'));
  assert.ok(skipLink, 'missing skip link');
  assert.equal(readAttr(skipLink, 'href'), '#main');
});

test('docs/styles.css defines dark/light themes, responsive layout, focus, and sprite fallback', () => {
  const css = readFile('docs/styles.css');

  assert.ok(css.length > 1500, 'styles.css should contain a complete stylesheet');
  assert.match(css, /:root\s*\{/);
  assert.match(css, /\[data-theme=["']light["']\]\s*\{/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media\b/);
  assert.match(css, /dialog/);
  assert.match(css, /\.sprite/);
  assert.match(css, /\.sprite-fallback/);
  assert.match(css, /\.is-missing/);
  assert.match(css, /aria-pressed=["']true["']/);
  assert.match(css, /aria-selected=["']true["']/);
  assert.match(css, /\.rank-badge-wrap\s*\{/);
  assert.doesNotMatch(css, /\.rank-delta\s*\{/);
  assert.match(css, /\.taste-pair-full\s*\{/);
  assert.doesNotMatch(css, /\.card-taste-row\.taste-(?:up|down)::before/);
  assert.doesNotMatch(css, /\.taste-card\s*\{[^}]*color:\s*var\(--stat-color\)/);
  assert.match(
    css,
    /\.tabs\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s,
  );
});

test('ranking-card taste labels use a solid hyperlink underline', () => {
  const css = readFile('docs/styles.css');
  const block = css.match(/\.card-taste-labels\s*\{([^}]*)\}/s);
  assert.ok(block, 'missing .card-taste-labels rule');
  assert.match(block[1], /text-decoration-line:\s*underline/);
  assert.match(block[1], /text-decoration-style:\s*solid/);
  assert.match(block[1], /text-decoration-thickness:\s*1px/);
  assert.match(block[1], /text-underline-offset:\s*2px/);
});

test('locale registry and all three UI dictionaries have complete matching coverage', () => {
  readFile('docs/i18n.js');
  const I18n = require('../docs/i18n.js');
  assert.deepEqual(I18n.LOCALE_CODES, [
    'zh-Hans',
    'zh-Hant',
    'en',
  ]);
  assert.deepEqual(I18n.CLIENT_PACK_LOCALES, [
    'zh-Hans',
    'zh-Hant',
    'en',
  ]);
  assert.equal(I18n.detectLocale({ languages: ['zh-TW'] }, null), 'zh-Hant');
  assert.equal(I18n.detectLocale({ languages: ['zh-CN'] }, null), 'zh-Hans');
  assert.equal(I18n.detectLocale({ languages: ['en-US'] }, null), 'en');
  assert.equal(I18n.detectLocale({ languages: ['es-MX'] }, null), 'en');
  assert.equal(I18n.detectLocale({ languages: ['fr-FR'] }, 'zh'), 'zh-Hans');

  const dictionaries = Object.fromEntries(
    LOCALE_CODES.map((code) => [code, require(`../docs/locales/${code}.ui.js`)]),
  );
  const zh = dictionaries['zh-Hans'];
  const en = dictionaries.en;
  assert.ok(zh && typeof zh === 'object' && !Array.isArray(zh));
  assert.ok(en && typeof en === 'object' && !Array.isArray(en));

  const zhKeys = Object.keys(zh).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(zhKeys, enKeys, 'zh and en must have identical key sets');
  assert.ok(zhKeys.length >= 120, `expected a complete dictionary, got ${zhKeys.length} keys`);

  const placeholders = (value) => (
    [...String(value).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
  );
  for (const code of LOCALE_CODES) {
    const dict = dictionaries[code];
    assert.deepEqual(
      Object.keys(dict).sort(),
      enKeys,
      `${code} must have the same key set as en`,
    );
    for (const key of enKeys) {
      assert.equal(typeof dict[key], 'string', `${code}.${key} must be a string`);
      assert.ok(dict[key].trim().length > 0, `${code}.${key} must not be empty`);
      assert.deepEqual(
        placeholders(dict[key]),
        placeholders(en[key]),
        `${code}.${key} must preserve placeholders`,
      );
    }
  }

  for (const key of zhKeys) {
    assert.equal(typeof zh[key], 'string', `zh.${key} must be a string`);
    assert.equal(typeof en[key], 'string', `en.${key} must be a string`);
    assert.ok(zh[key].trim().length > 0, `zh.${key} must not be empty`);
    assert.ok(en[key].trim().length > 0, `en.${key} must not be empty`);
  }

  const requiredKeys = [
    'site.title',
    'header.langButton',
    'header.switchLang',
    'header.themeToLight',
    'header.themeToDark',
    'header.help',
    'header.build',
    'help.title',
    'help.scale',
    'help.median',
    'help.filters',
    'help.offline',
    'help.link',
    'filters.searchLabel',
    'filters.searchPlaceholder',
    'filters.typesLabel',
    'filters.rarityLabel',
    'filters.mega',
    'filters.megaLabel',
    'filters.megaHint',
    'help.full',
    'filters.regionLabel',
    'filters.regionAll',
    'filters.fieldsLabel',
    'filters.reset',
    'filters.showing',
    'empty.title',
    'empty.body',
    'empty.action',
    'empty.noScores',
    'empty.noRegionData',
    'loadMore',
    'columns.more',
    'boards.moreColumns',
    'detail.close',
    'detail.statsTitle',
    'detail.movesTitle',
    'detail.typeChartTitle',
    'detail.typeChartStrong',
    'detail.typeChartResisted',
    'detail.typeChartNoEffect',
    'detail.typeChartNeutralAgainst',
    'detail.formulaTitle',
    'detail.bestWorstTitle',
    'detail.best',
    'detail.worst',
    'detail.statContext',
    'detail.tasteTitle',
    'detail.tasteUp',
    'detail.tasteDown',
    'detail.tasteNet',
    'detail.tasteImpact',
    'detail.tasteDelta',
    'detail.tasteToggle',
    'detail.tasteNeutral',
    'taste.atk',
    'taste.def',
    'taste.spa',
    'taste.spd',
    'taste.spe',
    'sprite.fallback',
    'formula.scale',
    'formula.effectiveHp',
    'formula.boss.offenseRaw',
    'formula.boss.defenseRaw',
    'formula.boss.dot',
    'formula.boss.dotContribution',
    'formula.boss.hitShare',
    'formula.boss.targetedDamage',
    'formula.boss.counterDamage',
    'formula.boss.burstDamage',
    'formula.biome.rounds',
    'formula.biome.incoming',
    'formula.biome.slowest',
    'formula.biome.hardest',
    'formula.tower.rounds',
    'formula.tower.incoming',
    'formula.tower.speed',
    'formula.tower.slowest',
    'formula.tower.hardest',
    'formula.league.actions',
    'formula.league.cost',
    'formula.league.totalCost',
    'formula.league.formula',
    'formula.overall.formula',
    'formula.overall.components',
    'status.none',
    'status.burn',
    'status.poison',
    'status.paralysis',
    'status.sleep',
    'status.freeze',
    'status.confusion',
    'status.tri',
    'category.physical',
    'category.special',
    'category.status',
    'unit.rounds',
    'unit.hpPercent',
    'unit.opponents',
  ];

  for (const key of requiredKeys) {
    assert.ok(key in zh, `missing zh key: ${key}`);
    assert.ok(key in en, `missing en key: ${key}`);
  }

  for (const tab of TABS) {
    assert.ok(`tabs.${tab}` in zh, `missing tab key for ${tab}`);
    assert.ok(`tabs.${tab}` in en, `missing tab key for ${tab}`);
  }

  for (const mode of MODES) {
    assert.ok(`mode.${mode}` in zh, `missing mode key for ${mode}`);
    assert.ok(`mode.${mode}` in en, `missing mode key for ${mode}`);
    assert.ok(`mode.short.${mode}` in zh, `missing short mode key for ${mode}`);
    assert.ok(`mode.short.${mode}` in en, `missing short mode key for ${mode}`);
  }

  for (const rarity of RARITIES) {
    assert.ok(`rarity.${rarity}` in zh, `missing rarity key for ${rarity}`);
    assert.ok(`rarity.${rarity}` in en, `missing rarity key for ${rarity}`);
  }

  for (const type of TYPES) {
    assert.ok(`type.${type}` in zh, `missing type key for ${type}`);
    assert.ok(`type.${type}` in en, `missing type key for ${type}`);
    assert.notEqual(zh[`type.${type}`], en[`type.${type}`], `type.${type} should be translated`);
  }

  assert.notEqual(zh['filters.reset'], en['filters.reset']);
  assert.notEqual(zh['detail.close'], en['detail.close']);
  assert.match(zh['header.build'], /\{clientSha\}/);
  assert.match(en['header.build'], /\{clientSha\}/);
  assert.equal(zh['header.commit'], '提交 {sha}');
  assert.equal(en['header.commit'], 'commit {sha}');
  assert.match(zh['formula.boss.formula'], /\{tick\}/);
  assert.match(en['formula.boss.formula'], /\{tick\}/);
  assert.match(zh['formula.boss.dotContribution'], /\{tick\}/);
  assert.match(en['formula.boss.dotContribution'], /\{tick\}/);
  assert.notEqual(zh['detail.typeChartStrong'], en['detail.typeChartStrong']);
  assert.notEqual(zh['detail.typeChartResisted'], en['detail.typeChartResisted']);
});

test('every literal t("key") in app.js and raids.js exists in all three language dictionaries', () => {
  const app = [readFile('docs/app.js'), readFile('docs/raids.js')].join('\n');
  const dictionaries = Object.fromEntries(
    LOCALE_CODES.map((code) => [code, require(`../docs/locales/${code}.ui.js`)]),
  );

  const literalKeys = new Set(
    [...app.matchAll(/\bt\(\s*['"]([A-Za-z0-9_.-]+)['"]/g)].map((match) => match[1]),
  );
  assert.ok(literalKeys.size >= 30, 'app.js should translate its UI through t()');

  for (const code of LOCALE_CODES) {
    for (const key of literalKeys) {
      assert.ok(
        key in dictionaries[code],
        `UI uses missing ${code} key: ${key}`,
      );
    }
  }
});

test('matchup scripts load on demand, deduplicate requests, and can retry after failure', () => {
  const { createMatchupLoader } = require('../docs/app.js');
  const scripts = [];
  const updates = [];
  const doc = {
    createElement: (tag) => {
      assert.equal(tag, 'script');
      return { remove() { this.removed = true; } };
    },
    head: { appendChild: (script) => scripts.push(script) },
  };
  const waits = [];
  const win = { setTimeout: (callback, delay) => { waits.push(delay); return callback; }, clearTimeout() {} };
  const revision = 'a'.repeat(24);
  const scores = { pokemon: [{}], bosses: [{}], matchups: { bosses: revision } };
  const loader = createMatchupLoader(doc, win, scores, (mode) => updates.push(loader.status(mode)));
  assert.equal(loader.status(null), 'ready');
  assert.equal(loader.status('bosses'), 'idle');
  assert.equal(scripts.length, 0);
  loader.load('bosses');
  loader.load('bosses');
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'matchups/bosses-' + revision + '.js');
  assert.equal(loader.status('bosses'), 'loading');
  scripts[0].onerror();
  assert.equal(loader.status('bosses'), 'error');
  loader.load('bosses');
  assert.equal(scripts.length, 1);
  loader.load('bosses', true);
  assert.equal(scripts.length, 2);
  const details = [['detail']];
  win.PokeCatchScorerMatchups = { ['bosses-' + revision]: [details] };
  scripts[0].onload();
  scripts[1].onload();
  assert.deepEqual(scores.bosses[0].x, details);
  assert.equal(loader.status('bosses'), 'ready');
  assert.ok(scripts.every((script) => script.removed));
  assert.deepEqual(updates, ['error', 'ready']);
  assert.deepEqual(waits, [30000, 30000]);
  assert.equal(createMatchupLoader(doc, win, {}, () => {}).status('bosses'), 'ready');

  const graduation = createMatchupLoader(doc, win, {
    ...scores, graduation: { model: 'graduation-v1' }, matchups: { bosses: revision, biomes: revision },
    biomes: [{}],
  }, () => {});
  graduation.load('bosses');
  graduation.load('biomes');
  assert.deepEqual(waits.slice(2), [90000, 30000]);
});

test('background prefetch waits for paint, prioritizes score packs, and skips active requests', () => {
  const { prefetchScoreAssets } = require('../docs/app.js');
  const frames = [];
  const idle = [];
  const links = [];
  const doc = {
    createElement: () => ({ relList: { supports: () => true }, remove() {} }),
    head: { appendChild: (link) => links.push(link) },
  };
  const win = {
    location: { protocol: 'https:' },
    navigator: {},
    requestAnimationFrame: (callback) => frames.push(callback),
    requestIdleCallback: (callback) => idle.push(callback),
    setTimeout: () => 1,
    clearTimeout() {},
  };
  const matrix = '2'.repeat(24);
  const otherMatrix = '5'.repeat(24);
  const scores = {
    assets: { bosses: matrix, biomes: '3'.repeat(24), league: otherMatrix, moves: '6'.repeat(24), 'pokemon-details': '7'.repeat(24) },
  };
  let biomeStatus = 'idle';
  const scoreStatus = (key) => key === 'biomes' ? biomeStatus : 'idle';
  prefetchScoreAssets(doc, win, scores, scoreStatus);
  assert.equal(links.length, 0);
  frames.shift()();
  assert.equal(links.length, 0);
  frames.shift()();
  idle.shift()();
  assert.deepEqual(links.map(({ rel, href }) => [rel, href]), [['prefetch', 'scores/bosses-' + matrix + '.js']]);

  biomeStatus = 'loading';
  links[0].onload();
  idle.shift()();
  assert.equal(links[1].href, 'scores/league-' + otherMatrix + '.js');
  links[1].onerror();
  assert.equal(idle.length, 0);
  assert.equal(links.length, 2);
});

test('background prefetch respects data saving, slow links, and local files', () => {
  const { prefetchScoreAssets } = require('../docs/app.js');
  const scores = { assets: { bosses: '1'.repeat(24) } };
  const win = {
    location: { protocol: 'https:' },
    requestAnimationFrame: () => assert.fail('prefetch should be disabled'),
  };
  prefetchScoreAssets({}, { ...win, navigator: { connection: { saveData: true } } }, scores);
  prefetchScoreAssets({}, { ...win, navigator: { connection: { effectiveType: '2g' } } }, scores);
  prefetchScoreAssets({}, { ...win, location: { protocol: 'file:' } }, scores);
});

test('score asset requests share pending data, reuse success, and retry failures', () => {
  const { createScoreLoader } = require('../docs/app.js');
  const scripts = [];
  const doc = {
    createElement: () => ({ remove() {} }),
    head: { appendChild: (script) => scripts.push(script) },
  };
  const win = { setTimeout: (callback) => callback, clearTimeout() {} };
  const revision = 'a'.repeat(24);
  const id = 'moves-' + revision;
  const loader = createScoreLoader(doc, win, { moves: revision }, () => {});
  loader.load('moves');
  loader.load('moves');
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'scores/' + id + '.js');
  scripts[0].onerror();
  assert.equal(loader.status('moves'), 'error');
  loader.load('moves');
  assert.equal(scripts.length, 1);
  loader.load('moves', true);
  win.PokeCatchScorerScoreAssets = { [id]: ['move'] };
  scripts[1].onload();
  assert.equal(loader.status('moves'), 'ready');
  assert.deepEqual(loader.get('moves'), ['move']);
  loader.load('moves', true);
  assert.equal(scripts.length, 2);
});

test('locale loader fetches UI and names on demand, deduplicates, caches, and retries', async () => {
  const { createLocaleLoader } = require('../docs/app.js');
  const I18n = require('../docs/i18n.js');
  const scripts = [];
  const doc = {
    createElement: () => ({ remove() { this.removed = true; } }),
    head: { appendChild: (script) => scripts.push(script) },
  };
  const win = {
    setTimeout: (callback) => callback,
    clearTimeout() {},
    location: { protocol: 'https:' },
  };
  const loader = createLocaleLoader(doc, win, I18n, { version: '0.4.0' });
  const first = loader.load('zh-Hans');
  const second = loader.load('zh');
  assert.equal(second, first, 'concurrent requests for one locale must share a promise');
  assert.equal(scripts.length, 2);
  assert.deepEqual(
    scripts.map((script) => script.src).sort(),
    [
      'locales/zh-Hans.names.js?v=0.4.0',
      'locales/zh-Hans.ui.js?v=0.4.0',
    ],
  );
  win.PokeCatchScorerLocaleUi = {
    'zh-Hans': { 'empty.loadError': '加载失败' },
  };
  win.PokeCatchScorerLocaleNames = {
    'zh-Hans': { code: 'zh-Hans', names: { pokemon: ['妙蛙种子'] } },
  };
  scripts.find((script) => script.src.includes('.ui.js')).onload();
  scripts.find((script) => script.src.includes('.names.js')).onload();
  const pack = await first;
  assert.equal(pack.code, 'zh-Hans');
  assert.equal(pack.ui['empty.loadError'], '加载失败');
  assert.deepEqual(pack.names, { pokemon: ['妙蛙种子'] });
  assert.equal(loader.get('zh'), pack);
  assert.ok(scripts.every((script) => script.removed));
  assert.equal(await loader.load('zh-Hans'), pack);
  assert.equal(scripts.length, 2, 'cached locale must not be fetched again');

  const fileScripts = [];
  const fileDoc = {
    createElement: () => ({ remove() {} }),
    head: { appendChild: (script) => fileScripts.push(script) },
  };
  const fileLoader = createLocaleLoader(fileDoc, {
    ...win,
    location: { protocol: 'file:' },
  }, I18n, { version: '0.4.0' });
  fileLoader.load('zh-Hant');
  assert.ok(fileScripts.every((script) => !script.src.includes('?v=')));

  const retryScripts = [];
  const retryDoc = {
    createElement: () => ({ remove() {} }),
    head: { appendChild: (script) => retryScripts.push(script) },
  };
  const retryLoader = createLocaleLoader(retryDoc, win, I18n);
  const failed = retryLoader.load('en');
  retryScripts.find((script) => script.src.includes('.ui.js')).onerror();
  await assert.rejects(failed, /Unable to load locale asset/);
  retryScripts.find((script) => script.src.includes('.names.js')).onerror();
  retryLoader.load('en');
  assert.equal(retryScripts.length, 4, 'failed locale must be retryable');
});

test('early locale requests preload only the preferred language at the loader URLs', () => {
  const I18n = require('../docs/i18n.js');
  const { createLocaleLoader } = require('../docs/app.js');
  const nodes = [];
  const doc = {
    querySelector: () => ({ content: 'abcdef12' + '0'.repeat(32) }),
    createElement: (tag) => ({ tag }),
    head: { appendChild: (node) => nodes.push(node) },
  };
  const win = {
    localStorage: { getItem: () => 'zh-TW' },
    navigator: { languages: ['en-US'] },
    location: { protocol: 'https:' },
  };
  I18n.preloadLocale(doc, win);
  assert.deepEqual(nodes.map((node) => [node.tag, node.rel, node.as, node.href]), [
    ['link', 'preload', 'script', 'locales/zh-Hant.ui.js?v=abcdef12'],
    ['link', 'preload', 'script', 'locales/zh-Hant.names.js?v=abcdef12'],
  ]);
  const loader = createLocaleLoader(doc, win, I18n, { version: I18n.localeAssetVersion(doc) });
  loader.load('zh-TW');
  assert.deepEqual(nodes.slice(2).map((script) => script.src), nodes.slice(0, 2).map((link) => link.href));
  I18n.preloadLocale(doc, { ...win, location: { protocol: 'file:' } });
  assert.equal(nodes.length, 4);
});

function localSite(hash, language = 'en', createElement = () => ({ remove() {} })) {
  const { init } = require('../docs/app.js');
  const scripts = [];
  const events = new Map();
  const detailSections = new Map(['stats', 'moves'].map((name) => ['[data-detail-' + name + ']', {}]));
  const containers = {
    top: { setAttribute() {} },
    boards: { setAttribute() {} },
    app: { addEventListener: (name, callback) => events.set('app:' + name, callback) },
    'dialog-body': { addEventListener: (name, callback) => events.set('detail:' + name, callback), querySelector: (selector) => detailSections.get(selector) || null },
  };
  const base = pathToFileURL(path.join(docsDir, 'index.html'));
  const doc = {
    getElementById: (id) => containers[id] || null,
    querySelector: () => null,
    createElement,
    addEventListener: (name, callback) => events.set('doc:' + name, callback),
    body: { classList: { add() {} } },
    head: { appendChild: (script) => scripts.push(script) },
  };
  const win = {
    location: { protocol: 'file:', hash },
    innerWidth: 400,
    innerHeight: 600,
    navigator: { languages: [language] },
    PokeCatchScorerState: require('../docs/state.js'),
    PokeCatchScorerI18n: require('../docs/i18n.js'),
    setTimeout: (callback) => callback,
    clearTimeout() {},
    addEventListener: (name, callback) => events.set(name, callback),
  };
  const evaluateFile = (file) => vm.runInNewContext(fs.readFileSync(file, 'utf8'), { window: win });
  const complete = (pattern, prepare) => {
    const script = scripts.find((entry) => pattern.test(entry.src));
    assert.ok(script, String(pattern));
    assert.ok(!script.src.includes('?'));
    evaluateFile(fileURLToPath(new URL(script.src, base)));
    prepare?.();
    script.onload();
  };

  evaluateFile(path.join(docsDir, 'scores.js'));
  return {
    scripts,
    containers,
    detailSections,
    events,
    win,
    init: () => init({ window: win, document: doc }),
    complete,
    openDetail(index) {
      events.get('app:click')({
        target: {
          closest: (selector) => (selector === '[data-pokemon-index]'
            ? { dataset: { pokemonIndex: String(index) } } : null),
        },
      });
      return containers['dialog-body'].innerHTML;
    },
    setHash(value) {
      win.location.hash = value;
      events.get('hashchange')();
    },
  };
}

test('scoring help distinguishes the shiny bonus from both taste effects in every locale', async () => {
  for (const locale of ['zh-Hans', 'zh-Hant', 'en']) {
    const site = localSite('', locale);
    Object.assign(site.win.SCORES.constants, { tasteCap: 0.25, tasteDislike: 0.15, fullShinyBonus: 0.18 });
    const label = site.containers['help-full'] = {};
    const summary = site.containers['filter-summary'] = {};
    const starting = site.init();
    site.complete(new RegExp('^locales/' + locale + '\\.ui\\.js$'));
    site.complete(new RegExp('^locales/' + locale + '\\.names\\.js$'));
    await starting;
    for (const effect of ['R5', '+18%', '+25%', '−15%']) assert.ok(label.textContent.includes(effect));
    assert.doesNotMatch(label.textContent, /基准|基準|baseline/i);
    const build = { 'zh-Hans': '满配', 'zh-Hant': '滿配', en: 'Max build' }[locale];
    assert.ok(summary.textContent.includes(build));
    site.setHash('#tab=tower&q=150');
    assert.ok(summary.textContent.includes(build));
  }
});

test('detail HP always uses R5 and includes the Shiny Dex only for eligible forms', async () => {
  for (const [eligible, hp] of [[true, 777], [false, 647]]) {
    const site = localSite('#q=150&full=0');
    const scores = site.win.SCORES;
    scores.constants.fullShinyBonus = 0.2;
    const index = scores.pokemon.findIndex(mon => mon.id === 150);
    scores.pokemon[index].shiny = eligible;
    const starting = site.init();
    site.complete(/^locales\/en\.ui\.js$/);
    site.complete(/^locales\/en\.names\.js$/);
    await starting;
    site.openDetail(index);
    site.complete(/^scores\/pokemon-details-/);
    const html = site.detailSections.get('[data-detail-stats]').innerHTML;
    assert.equal(html.includes('Shiny +20%'), eligible);
    assert.match(html, new RegExp('data-stat="hp".*?class="stat-value">' + hp + '<'));
  }
});

test('details keep the focused controls when regional scores and stats arrive in either order', async () => {
  for (const statsFirst of [true, false]) {
    const site = localSite('#tab=bosses&region=kanto');
    site.containers['dialog-score'] = {};
    const starting = site.init();
    site.complete(/^locales\/en\.ui\.js$/);
    site.complete(/^locales\/en\.names\.js$/);
    await starting;
    const index = site.win.SCORES.pokemon.findIndex(mon => mon.id === 150);
    site.openDetail(index);
    const stats = () => site.detailSections.get('[data-detail-stats]').innerHTML;
    if (statsFirst) site.complete(/^scores\/pokemon-details-/);
    Object.defineProperty(site.containers['dialog-body'], 'innerHTML', {
      set() { assert.fail('a late score load must preserve the focused controls and open type chart'); },
    });
    site.complete(/^scores\/bosses-/);
    if (!statsFirst) site.complete(/^scores\/pokemon-details-/);
    assert.match(stats(), /Shiny \+20%/);
    assert.match(stats(), /data-stat="hp".*?class="stat-value">777</);
    assert.match(stats(), /data-detail-stat-toggle="useTaste" checked/);
    assert.match(site.containers['dialog-score'].innerHTML, />[0-9.]+<\/strong>/);
    assert.ok(site.scripts.some(({ src }) => src.startsWith('matchups/bosses-')));
  }
});

test('rankings are immediately available with no second board or ranking delta', async () => {
  for (const hash of ['', '#tab=overall&full=0', '#tab=overall&full=1']) {
    const site = localSite(hash);
    const start = site.init();
    site.complete(/^locales\/en\.ui/);
    site.complete(/^locales\/en\.names/);
    const app = await start;
    assert.equal(Object.hasOwn(app.getState(), 'full'), false);
    assert.equal(site.scripts.length, 2);
    assert.match(site.containers.top.innerHTML, /class="rank-card /);
    assert.doesNotMatch(site.containers.top.innerHTML, /class="rank-delta |vs baseline/);
  }
});

test('search results keep their position in the current ranking', async () => {
  const site = localSite('#tab=bosses&q=1');
  const scores = site.win.SCORES;
  scores.pokemon = [1, 2, 3].map((dex) => ({
    id: dex,
    dex,
    names: { en: ['Alpha', 'Beta', 'Gamma'][dex - 1] },
    types: ['normal'],
    rarity: 'common',
    mega: false,
    ranked: true,
    region: 'kanto',
  }));
  scores.bosses = [];
  scores.biomes = [];
  scores.league = [];
  scores.moves = [];
  scores.tower = { opponents: 0, o: [], d: [], s: [] };
  scores.aggregates = {
    bosses: { g: [100, 190, 160], o: [100, 190, 160], d: [100, 190, 160] },
  };

  const starting = site.init();
  const uiScript = site.scripts.find((entry) => /^locales\/en\.ui\.js$/.test(entry.src));
  const namesScript = site.scripts.find((entry) => /^locales\/en\.names\.js$/.test(entry.src));
  const enNames = require('../docs/locales/en.names.js');
  site.win.PokeCatchScorerLocaleUi = { en: require('../docs/locales/en.ui.js') };
  site.win.PokeCatchScorerLocaleNames = {
    en: {
      ...enNames,
      names: {
        ...enNames.names,
        pokemon: ['Alpha', 'Beta', 'Gamma'],
        moves: [],
        trainers: [],
      },
    },
  };
  uiScript.onload();
  namesScript.onload();
  await starting;

  const cards = site.containers.top.innerHTML.split('<li class="rank-item">').slice(1);
  assert.equal(cards.length, 1);
  const badge = cards[0].match(/<span class="rank-badge[^"]*">([^<]+)<\/span>/);
  assert.ok(badge, 'missing rank badge');
  assert.equal(badge[1], '#03');
});

test('a local file can open directly on a full-build board when its matrix arrives first', async () => {
  const { scripts, containers, init, complete } = localSite('#tab=bosses');
  const initializing = init();
  complete(/^scores\/bosses-/);
  complete(/^locales\/en\.ui\.js$/);
  complete(/^locales\/en\.names\.js$/);
  await initializing;
  assert.match(containers.top.innerHTML, /rank-card/);
  assert.match(containers.boards.innerHTML, /column-row/);
  assert.equal(scripts.length, 3);
});

test('a malformed regional scoring matrix triggers retry', async () => {
  const site = localSite('#tab=bosses&region=kanto');
  const starting = site.init();
  site.complete(/^locales\/en\.ui\.js$/);
  site.complete(/^locales\/en\.names\.js$/);
  await starting;
  site.complete(/^scores\/bosses-/, () => {
    const id = 'bosses-' + site.win.SCORES.assets.bosses;
    delete site.win.PokeCatchScorerScoreAssets[id][0].o;
  });
  assert.match(site.containers.top.innerHTML, /data-score-retry="bosses"/);
});

function installDetailNavigation(site) {
  const nav = site.containers['detail-nav'] = {
    addEventListener: (name, fn) => site.events.set('nav:' + name, fn),
    setAttribute() {},
    querySelectorAll: () => tabs,
  };
  const tabs = extractTags(readFile('docs/index.html'), 'button')
    .filter((tag) => readAttr(tag, 'data-detail-tab'))
    .map((tag) => {
      const key = readAttr(tag, 'data-detail-tab');
      assert.equal(readAttr(tag, 'role'), 'tab');
      assert.equal(readAttr(tag, 'aria-controls'), 'detail-' + key);
      assert.equal(readAttr(tag, 'id'), 'detail-tab-' + key);
      site.containers['detail-' + key] = {};
      return {
        dataset: { detailTab: key },
        closest() { return this; },
        focus() { nav.focused = key; },
        setAttribute(name, value) { this[name] = value; },
      };
    });
  assert.deepEqual(tabs.map(tab => tab.dataset.detailTab), ['overview', 'learnset', 'matchups', 'formula']);
  return { tabs, nav };
}

test('detail tabs keep the summary focused and switch panels without touching the board', async () => {
  const site = localSite('#q=445', 'zh-Hans');
  const { tabs, nav } = installDetailNavigation(site);
  for (const name of ['title', 'eyebrow', 'score', 'sprite', 'tags']) site.containers['dialog-' + name] = {};
  const start = site.init();
  site.complete(/^locales\/zh-Hans\.ui/);
  site.complete(/^locales\/zh-Hans\.names/);
  await start;
  const index = site.win.SCORES.pokemon.findIndex(p => p.id === 445);
  const html = site.openDetail(index);
  assert.match(site.containers['dialog-title'].textContent, /烈咬陆鲨/);
  assert.match(site.containers['dialog-eyebrow'].textContent, /#445/);
  assert.match(site.containers['dialog-score'].innerHTML, /总览评分.*detail-score/);
  assert.match(site.containers['dialog-sprite'].innerHTML, /445\.png/);
  assert.match(site.containers['dialog-tags'].innerHTML, /type-dragon/);
  const panels = extractTags(html, 'section').filter(tag => readAttr(tag, 'role') === 'tabpanel');
  assert.equal(panels.length, 4);
  panels.forEach((tag, i) => {
    assert.equal(readAttr(tag, 'aria-labelledby'), 'detail-tab-' + tabs[i].dataset.detailTab);
    assert.equal(/\shidden\b/.test(tag), i !== 0);
  });
  assert.deepEqual(tabs.map(tab => tab.textContent), ['概览', '招式与属性', '对局表现', '评分明细']);
  const overview = html.slice(0, html.indexOf('id="detail-learnset"'));
  assert.match(overview, /推荐口味.*data-detail-stats/s);
  assert.doesNotMatch(overview, /formula-note|moves-table|type-chart-grid|中位数/);
  assert.match(html, /<details class="formula-notes"><summary>计算说明<\/summary>.*中位数/s);
  assert.match(html, /<details class="type-chart-popover"><summary>属性克制<\/summary>/);
  assert.doesNotMatch(html, /悬停查看倍率|class="type-chart-summary"/);
  assert.match(html, /<h3 class="sr-only">对局表现<\/h3>/);
  assert.match(html, /<h3 class="sr-only">评分明细<\/h3>/);
  assert.match(html, /<h3 class="sr-only">属性克制<\/h3>/);

  const assertSelected = (key) => {
    for (const { dataset, tabIndex, 'aria-selected': selected } of tabs) {
      const active = dataset.detailTab === key;
      assert.equal(selected, String(active));
      assert.equal(tabIndex, active ? 0 : -1);
      assert.equal(site.containers['detail-' + dataset.detailTab].hidden, !active);
    }
  };
  assertSelected('overview');
  site.events.get('nav:click')({ target: tabs[1] });
  assertSelected('learnset');
  for (const [startIndex, key, expected] of [[1, 'End', 'formula'], [3, 'ArrowRight', 'overview'],
    [0, 'ArrowLeft', 'formula'], [3, 'Home', 'overview']]) {
    site.events.get('nav:keydown')({ target: tabs[startIndex], key, preventDefault() {} });
    assertSelected(expected);
    assert.equal(nav.focused, expected);
  }
  site.events.get('nav:click')({ target: tabs[2] });
  assertSelected('matchups');
  site.openDetail(index);
  assertSelected('overview');
  assert.equal(site.win.location.hash, '#q=445');
});

test('matchup selections open the corresponding score breakdown and keep the formula collapsed', async () => {
  for (const [mode, kind] of [['bosses', 'boss'], ['biomes', 'biome'], ['league', 'trainer'], ['tower', null]]) {
    const site = localSite('#tab=' + mode + '&q=445');
    const { tabs } = installDetailNavigation(site);
    const start = site.init();
    site.complete(/^locales\/en\.ui/);
    site.complete(/^locales\/en\.names/);
    await start;
    const formula = {
      set innerHTML(html) {
        this.html = html;
        site.detailSections.set('.formula-notes', { open: false });
      },
      get innerHTML() { return this.html; },
    };
    site.detailSections.set('[data-matchup-content="formula"]', formula);
    const index = site.win.SCORES.pokemon.findIndex(p => p.id === 445);
    site.openDetail(index);
    for (const { src } of site.scripts) {
      if (/^(scores|matchups)\//.test(src)) site.complete(new RegExp('^' + src + '$'));
    }
    assert.match(formula.innerHTML, /<details class="formula-notes"><summary>How scoring works<\/summary>/, mode);
    if (!kind) continue;
    site.events.get('nav:click')({ target: tabs[3] });
    site.detailSections.get('.formula-notes').open = true;
    site.events.get('nav:click')({ target: tabs[2] });
    const select = { focus() { this.focused = true; } };
    site.detailSections.set(`[data-detail-select="${kind}"]`, select);
    site.events.get('detail:click')({
      target: { closest: selector => selector === '[data-focus-entity]'
        ? { dataset: { focusEntity: kind, entityIndex: '1' } } : null },
    });
    assert.equal(tabs[3]['aria-selected'], 'true');
    assert.equal(select.focused, true);
    assert.equal(site.detailSections.get('.formula-notes').open, true);
    assert.match(formula.innerHTML, /<option value="1" selected>/);
    site.events.get('detail:change')({
      target: { closest: selector => selector === '[data-detail-select]'
        ? { dataset: { detailSelect: kind }, value: '0' } : null },
    });
    assert.match(formula.innerHTML, /<option value="0" selected>/);
    assert.equal(site.detailSections.get('.formula-notes').open, true);
  }
});

test('Overall reuses all four matchup views and opens their corresponding breakdown', async () => {
  const site = localSite('#tab=overall&q=445&fields=bosses,biomes,tower,league');
  const { tabs } = installDetailNavigation(site);
  site.containers['detail-formula'].focus = () => {};
  const dialogScore = site.containers['dialog-score'] = {};
  const matchups = {};
  const formula = {};
  const context = {};
  site.detailSections.set('[data-matchup-content="matchups"]', matchups);
  site.detailSections.set('[data-matchup-content="formula"]', formula);
  site.detailSections.set('[data-formula-context]', context);
  const starting = site.init();
  site.complete(/^locales\/en\.ui/);
  site.complete(/^locales\/en\.names/);
  await starting;
  const index = site.win.SCORES.pokemon.findIndex(mon => mon.id === 445);
  const detail = site.openDetail(index);
  const overallScore = dialogScore.innerHTML;
  const modes = [...detail.matchAll(/data-overall-matchup-mode="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(modes, ['bosses', 'biomes', 'tower', 'league']);

  site.complete(/^scores\/bosses-/);
  assert.match(matchups.innerHTML, /data-focus-entity="boss"/);
  assert.doesNotMatch(matchups.innerHTML, /data-focus-entity="trainer"/);
  site.complete(/^scores\/biomes-/);
  site.complete(/^matchups\/tower-/);
  site.complete(/^scores\/league-/);
  site.scripts.find(script => /^matchups\/league-/.test(script.src))?.onerror();
  assert.match(matchups.innerHTML, /data-focus-entity="biome"/);
  assert.match(matchups.innerHTML, /data-focus-entity="trainer"/);
  assert.match(matchups.innerHTML, /class="matchup-mini-list"/);

  const boss = extractTags(matchups.innerHTML, 'button').find(tag => readAttr(tag, 'data-focus-entity') === 'boss');
  const entityIndex = readAttr(boss, 'data-entity-index');
  site.events.get('detail:click')({
    target: { closest: selector => selector === '[data-focus-entity]'
      ? { dataset: { focusEntity: 'boss', entityIndex } } : null },
  });
  assert.equal(tabs[3]['aria-selected'], 'true');
  assert.equal(dialogScore.innerHTML, overallScore);
  site.complete(/^scores\/moves-/);
  site.complete(/^matchups\/bosses-/);
  assert.match(context.innerHTML, /data-overall-breakdown/);
  assert.ok(formula.innerHTML.includes('<option value="' + entityIndex + '" selected>'));
  site.events.get('detail:click')({
    target: { closest: selector => selector === '[data-overall-breakdown]' ? {} : null },
  });
  assert.doesNotMatch(formula.innerHTML, /data-detail-select="boss"/);
  assert.match(formula.innerHTML, /class="component-grid"/);
  assert.equal(context.hidden, true);
  assert.ok(site.scripts.every(script => !/^matchups\/league-/.test(script.src)));
});

async function openBossRecap(tuples, locale = 'en', constants = {}) {
  const site = localSite('#tab=bosses&q=445', locale);
  const { win, detailSections, events } = site;
  const scores = win.SCORES;
  const { tabs } = installDetailNavigation(site);
  Object.assign(scores.constants, {
    bossTick: 0.02, teamSize: 4, counterMult: 0.5, rageHits: 10, burstMult: 0.4,
    paraBlock: 0.2, confusionSelfHit: 0.5,
  }, constants);
  const formula = {};
  detailSections.set('[data-matchup-content="formula"]', formula);
  const select = { focus() { this.focused = true; } };
  detailSections.set('[data-detail-select="boss"]', select);
  const start = site.init();
  site.complete(new RegExp('^locales/' + locale + '\\.ui\\.js$'));
  site.complete(new RegExp('^locales/' + locale + '\\.names\\.js$'));
  await start;
  const index = scores.pokemon.findIndex(mon => mon.id === 445);
  site.openDetail(index);
  site.complete(/^scores\/bosses-/);
  site.complete(/^scores\/moves-/);
  site.complete(/^matchups\/bosses-/, () => {
    const rows = win.PokeCatchScorerMatchups['bosses-' + scores.matchups.bosses];
    const physical = scores.moves.findIndex(move => move.category === 'physical');
    const special = scores.moves.findIndex(move => move.category === 'special');
    tuples({ physical, special }).forEach((tuple, i) => { rows[i][index] = tuple; });
  });
  events.get('nav:click')({ target: tabs[3] });
  return {
    tab: tabs[3],
    html: () => formula.innerHTML,
    selectBoss(value) {
      select.focused = false;
      events.get('detail:change')({
        target: { closest: selector => selector === '[data-detail-select]'
          ? { dataset: { detailSelect: 'boss' }, value: String(value) } : null },
      });
      assert.equal(select.focused, true);
      assert.match(formula.innerHTML, new RegExp('<option value="' + value + '" selected>'));
    },
  };
}

function bossRecapPanel(html, key) {
  const panel = html.match(new RegExp('<section[^>]*aria-labelledby="boss-recap-' + key + '"[^>]*>.*?</section>', 's'));
  assert.ok(panel, 'missing Boss recap panel: ' + key);
  return panel[0];
}

test('Boss recap shows round damage with explicit units and accessible breakdowns', async () => {
  const recap = await openBossRecap(({ physical, special }) => [[
    physical, 0.02, [], 0.25, 0.02, special, 120, physical, 40, special, 100, 4, 0.25, 0.5, 0.25, 0.5,
  ]]);
  const html = recap.html();
  const dealt = bossRecapPanel(html, 'dealt');
  assert.ok(html.indexOf('boss-recap-dealt') > html.indexOf('data-detail-select="boss"'));
  assert.match(html, /Model estimates for this Pokémon.*live team battle/s);
  assert.match(dealt, /<strong>2%<\/strong>.*of Boss battle HP per round/s);
  assert.match(dealt, /aria-hidden="true"[^>]*>[^<]*<span[^>]+style="width:75%"/);
  assert.match(dealt, /<dt>Physical<\/dt><dd>1\.5%/);
  assert.match(dealt, /<dt>Special<\/dt><dd>0%/);
  assert.match(dealt, /<dt>Burn \/ poison<\/dt><dd>0\.5%/);
  assert.match(dealt, /<span class="sr-only">[^<]*75% of this total/);
  assert.match(dealt, /<span class="boss-recap-share" aria-hidden="true">75%<\/span>/);
  assert.match(dealt, /<span class="boss-recap-share" aria-hidden="true">25%<\/span>/);

  const taken = bossRecapPanel(html, 'taken');
  assert.match(taken, /<strong>69\.88<\/strong>.*HP lost per round/s);
  assert.match(taken, /<dt>Normal attack<\/dt><dd>16\.88/);
  assert.match(taken, /<dt>Counter<\/dt><dd>13/);
  assert.match(taken, /<dt>Burst<\/dt><dd>40/);

  const status = bossRecapPanel(html, 'status');
  assert.match(status, /Pokémon’s actions.*Boss rounds/s);
  assert.match(status, /<dt>Status moves<\/dt><dd>25%/);
  assert.match(status, /<dt>Paralysis<\/dt><dd>50%/);
  assert.match(status, /<dt>Sleep \/ freeze<\/dt><dd>25%/);
  assert.match(status, /fixed burst frequency/);
  assert.match(status, /<dt>Confusion<\/dt><dd>50%/);
});

test('switching Boss updates the best attack category and handles zero damage', async () => {
  const recap = await openBossRecap(({ physical, special }) => [
    [physical, 0.01, [], 0, 0.01, physical, 60, physical, 20, physical, 90, 3, 0, 0, 0, 0],
    [special, 0.01, [], 0.2, 0.008, -1, 0, -1, 0, -1, 0, null, 0, 0, 0, 0],
    [-1, 0, [], 0, 0, -1, 0, -1, 0, -1, 0, null, 0, 0, 0, 0],
  ]);
  assert.equal(recap.tab.textContent, 'Boss recap');
  assert.equal(recap.tab['aria-selected'], 'true');
  assert.match(bossRecapPanel(recap.html(), 'dealt'), /<dt>Physical<\/dt><dd>1%/);
  recap.selectBoss(1);
  assert.match(bossRecapPanel(recap.html(), 'dealt'), /<dt>Special<\/dt><dd>0\.8%/);
  assert.match(bossRecapPanel(recap.html(), 'taken'), /<strong>0<\/strong>/);
  recap.selectBoss(2);
  const dealt = bossRecapPanel(recap.html(), 'dealt');
  assert.match(dealt, /<strong>0%<\/strong>/);
  assert.doesNotMatch(dealt, /boss-recap-share/);
  assert.match(dealt, /<dt>Physical<\/dt><dd>0%/);
  assert.doesNotMatch(dealt + bossRecapPanel(recap.html(), 'taken'), /NaN|Infinity|style="width:/);
});

test('Boss recap leaves unavailable inputs blank without discarding known damage', async () => {
  const recap = await openBossRecap(() => [
    [99999, 0.02, [], 0, 0.025, -1, null, -1, 0, -1, 5, null, 0.25, 0, 0, 0],
    [],
  ], 'en', { bossTick: null });
  const dealt = bossRecapPanel(recap.html(), 'dealt');
  assert.match(dealt, /<dt>Direct damage<\/dt><dd>2%/);
  assert.match(dealt, /<dt>Burn \/ poison<\/dt><dd>—/);
  assert.match(dealt, /<strong>—<\/strong>/);
  const taken = bossRecapPanel(recap.html(), 'taken');
  assert.match(taken, /<strong>—<\/strong>/);
  assert.match(taken, /<dt>Burst<\/dt><dd>2/);
  assert.doesNotMatch(dealt + taken, /NaN|Infinity|style="width:/);
  recap.selectBoss(1);
  assert.match(recap.html(), /No recap data for this matchup/);
});

test('Boss recap localizes the entry, units, and status effects in both Chinese locales', async () => {
  for (const [locale, label, dealt, taken, status] of [
    ['zh-Hans', 'Boss 复盘', /每回合占 Boss 战斗 HP/, /每回合损失的 HP/, /睡眠 \/ 冰冻/],
    ['zh-Hant', 'Boss 復盤', /每回合占 Boss 戰鬥 HP/, /每回合損失的 HP/, /睡眠 \/ 冰凍/],
  ]) {
    const recap = await openBossRecap(() => [[-1, 0, [], 0, 0, -1, 0, -1, 0, -1, 0, null, 0, 0, 0, 0]], locale);
    assert.equal(recap.tab.textContent, label);
    assert.match(bossRecapPanel(recap.html(), 'dealt'), dealt);
    assert.match(bossRecapPanel(recap.html(), 'taken'), taken);
    assert.match(bossRecapPanel(recap.html(), 'status'), status);
    assert.match(bossRecapPanel(recap.html(), 'status'), /固定[频頻]率/);
    assert.doesNotMatch(recap.html(), /\bbossRecap\.[a-z]/);
  }
});

test('Overall details show the same weighted calculation as the ranking and skip missing scores', async () => {
  const site = localSite('#q=445', 'zh-Hans');
  const scores = site.win.SCORES;
  const index = scores.pokemon.findIndex(p => p.id === 445);
  const bossGrades = scores.pokemon.map(() => 120);
  const biomeGrades = scores.pokemon.map(() => 110);
  scores.aggregates.bosses = { g: bossGrades, o: bossGrades };
  scores.aggregates.biomes = { g: biomeGrades, o: biomeGrades };
  scores.tower.efficiency = scores.pokemon.map(() => 160);
  const starting = site.init();
  site.complete(/^locales\/zh-Hans\.ui\.js$/);
  site.complete(/^locales\/zh-Hans\.names\.js$/);
  await starting;
  assert.match(site.containers.top.innerHTML, /class="score-pill">124<\/span>/);
  assert.match(site.containers.boards.innerHTML, /40%.*40%.*20%/);
  assert.match(site.openDetail(index), /120 × 2 \+ 110 × 2 \+ 160 × 1\) ÷ 5 ≈ 124/);
  scores.tower.efficiency[index] = null;
  assert.match(site.openDetail(index), /120 × 2 \+ 110 × 2\) ÷ 4 ≈ 115/);
});

test('archived Tower scores show smoothed HP cost before loading opponent details', async () => {
  const site = localSite('#tab=tower&q=445', 'zh-Hans');
  const scores = site.win.SCORES;
  delete scores.graduation;
  site.containers['overall-sub'] = {};
  scores.tower.floor = 207;
  scores.tower.costs = scores.pokemon.map(() => 1.25);
  const starting = site.init();
  site.complete(/^locales\/zh-Hans\.ui\.js$/);
  site.complete(/^locales\/zh-Hans\.names\.js$/);
  await starting;
  assert.match(site.containers.top.innerHTML, /平滑耗血 125%/);
  assert.match(site.containers['overall-sub'].textContent, /第 207 层/);
  assert.match(site.containers.boards.innerHTML, /第 207 层/);
  assert.ok(site.scripts.every(({ src }) => !src.startsWith('matchups/')));
});

test('ranking cards and details show one shared taste across modes', async () => {
  const site = localSite('#q=445', 'zh-Hans');
  const scores = site.win.SCORES;
  const index = scores.pokemon.findIndex((pokemon) => pokemon.id === 445);
  scores.pokemon[index].taste = {
    up: 'atk', down: 'spa', overall: 0.8,
    deltas: { bosses: -0.004, biomes: 0, tower: 4, league: -2.5 },
    gaps: { bosses: -1, biomes: 0, tower: 0, league: -2.5 },
  };
  const starting = site.init();
  site.complete(/^locales\/zh-Hans\.ui\.js$/);
  site.complete(/^locales\/zh-Hans\.names\.js$/);
  await starting;

  const card = () => {
    const html = site.containers.top.innerHTML.split('<li class="rank-item">')
      .find((entry) => entry.includes(`data-pokemon-index="${index}"`));
    assert.ok(html, 'the selected Pokémon must have a ranking card');
    return html;
  };
  const checkTastes = () => {
    const html = card();
    assert.match(html, /class="score-pill"[^>]*>[^<]+<\/span>.*data-card-taste=/s);
    const button = html.match(/<button[^>]+data-card-taste=[^>]+>.*?<\/button>/s)[0];
    assert.equal(visibleTasteText(button), '▲ 辣味 ▼ 涩味');
    assert.match(button, /taste-up.*辣味.*taste-down.*涩味/s);
  };
  checkTastes();
  const [detailsButton, tasteButton] = extractTags(card(), 'button');
  assert.equal(readAttr(detailsButton, 'data-pokemon-index'), String(index));
  assert.match(card(), /data-pokemon-index="[^>]+><\/button>/);
  assert.equal(readAttr(tasteButton || '', 'aria-expanded'), 'false');
  assert.match(readAttr(tasteButton, 'aria-label'), /喜欢：辣味（物攻）.*讨厌：涩味（特攻）/);

  site.setHash('#tab=tower&q=445');
  checkTastes();

  const detail = site.openDetail(index);
  assert.match(detail, scores.graduation ? /默认总览相对中性口味 · \+0\.8 分/ : /四项综合收益 \+0\.8 分/);
  assert.match(detail, scores.graduation ? /满配口味比较/ : /相对 R5 中性口味/);
  assert.match(detail, scores.graduation ? /<th scope="row">Boss 战<\/th><td>0 分<\/td>/ : /−0\.004 分/);
  assert.match(detail, /<th scope="row">地下<\/th><td>0 分<\/td><\/tr>/);
  assert.match(detail, /<th scope="row">竞技塔<\/th><td>\+4 分<\/td>/);
  assert.match(detail, /<th scope="row">联盟<\/th><td>−2.5 分<\/td>/);
  assert.match(detail, scores.graduation ? /通用口味 · 相对中性收益/ : /<th scope="col">推荐收益<\/th>/);
  assert.doesNotMatch(detail, /最优组合|距单项最优/);
});

async function recommendedTasteSite(createElement, language = 'en', hasTower = false) {
  const site = localSite('#q=445', language, createElement);
  // This fixture exercises the original pair display on saved older builds.
  delete site.win.SCORES.graduation;
  const index = site.win.SCORES.pokemon.findIndex((pokemon) => pokemon.id === 445);
  site.win.SCORES.pokemon[index].taste = {
    up: 'atk', down: 'spa', overall: 0.17,
    deltas: { bosses: 1.5, biomes: -0.25, tower: hasTower ? 0.17 : null, league: -1.65 },
    gaps: { bosses: 0, biomes: -2.5, tower: hasTower ? 0 : null, league: -0.4 },
    bestByMode: {
      bosses: { up: 'atk', down: 'spa', delta: 1.5 },
      biomes: { up: 'spd', down: 'atk', delta: 2.25 },
      tower: hasTower ? { up: 'atk', down: 'spa', delta: 0.17 } : null,
      league: { up: 'spe', down: 'def', delta: -1.25 },
    },
  };
  const starting = site.init();
  site.complete(new RegExp('^locales/' + language + '\.ui\.js$'));
  site.complete(new RegExp('^locales/' + language + '\.names\.js$'));
  await starting;
  return { ...site, index };
}

function assertTasteComparison(html) {
  assert.match(html, /Combined gain \+0\.17 pts/);
  const table = html.match(/<table class="taste-comparison">.*?<\/table>/s)?.[0];
  assert.ok(table, 'missing the taste comparison table');
  const visible = table.replace(/<span class="sr-only">[^<]*<\/span>/g, '');
  const rows = [...visible.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/gs)]
    .map(([, mode, gain, best]) => [mode, gain, best.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()]);
  assert.deepEqual(rows, [
    ['Bosses', '+1.5 pts', 'Already optimal'],
    ['Underground', '−0.25 pts', 'Bitter Spicy · +2.25 pts'],
    ['League', '−1.65 pts', 'Sweet Sour · −1.25 pts'],
  ]);
  assert.match(table, /class="taste-up"[^>]*>Bitter</);
  assert.match(table, /class="taste-down"[^>]*>Spicy</);
  assert.match(html, /class="taste-card taste-up"[^>]*>.*?class="taste-name">Spicy</s);
  assert.match(html, /class="taste-card taste-down"[^>]*>.*?class="taste-name">Dry</s);
  assert.match(table, /<caption>vs neutral R5<\/caption>/);
  assert.match(table, /<th scope="col">Recommended<\/th>/);
  assert.match(table, /<th scope="col">Best pair<\/th>/);
  assert.match(table, /<span class="sr-only">Likes: Bitter<\/span>/);
  assert.match(table, /<span class="sr-only">Dislikes: Spicy<\/span>/);
}

test('details show alternatives and mark optimal recommendations without repeating the same flavors', async () => {
  const site = await recommendedTasteSite();
  assertTasteComparison(site.openDetail(site.index));
  site.setHash('#q=445&fields=bosses');
  const fullDetail = site.openDetail(site.index);
  assertTasteComparison(fullDetail);
  assert.match(fullDetail, /Likes.*Spicy.*Dislikes.*Dry/s);
});

test('Chinese taste comparisons localize the headers and best flavors', async () => {
  const traditional = await recommendedTasteSite(undefined, 'zh-Hant', true);
  const traditionalDetail = traditional.openDetail(traditional.index);
  assert.match(traditionalDetail, /四項綜合收益 \+0\.17 分/);
  assert.match(traditionalDetail, /<th scope="col">推薦收益<\/th><th scope="col">最優組合<\/th>/);
  assert.match(traditionalDetail, /已最優/);

  const simplified = await recommendedTasteSite(undefined, 'zh-Hans', true);
  const simplifiedDetail = simplified.openDetail(simplified.index);
  assert.match(simplifiedDetail, /四项综合收益 \+0\.17 分/);
  assert.match(simplifiedDetail, /<th scope="col">推荐收益<\/th><th scope="col">最优组合<\/th>/);
  assert.match(simplifiedDetail, /已最优/);
});

async function tastePopoverSite(language = 'en', hasTower = false) {
  let panel;
  const site = await recommendedTasteSite((tag) => {
    if (tag === 'script') return { remove() {} };
    panel = {
      style: {},
      setAttribute() {},
      contains(node) { return node === this; },
      getBoundingClientRect: () => ({ width: 300, height: 180 }),
      remove() { this.removed = true; },
    };
    return panel;
  }, language, hasTower);
  const tag = extractTags(site.containers.top.innerHTML, 'button')
    .find((button) => readAttr(button, 'data-card-taste') === String(site.index));
  assert.ok(tag, 'missing the separate card taste button');
  const attrs = { 'aria-expanded': readAttr(tag, 'aria-expanded') };
  const trigger = {
    dataset: { cardTaste: readAttr(tag, 'data-card-taste') },
    closest(selector) { return selector === '[data-card-taste]' ? this : null; },
    contains(node) { return node === this; },
    setAttribute(name, value) { attrs[name] = value; },
    removeAttribute(name) { delete attrs[name]; },
    getBoundingClientRect: () => ({ left: 340, right: 395, top: 525, bottom: 555 }),
    matches(selector) { return selector === ':focus-visible'; },
    after() {},
  };
  const send = (name, props = {}) => site.events.get(name)?.({ target: trigger, ...props });
  return { site, attrs, send, getPanel: () => panel };
}

function visibleTasteText(html) {
  return html.replace(/<span class="sr-only">[^<]*<\/span>/g, '')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

test('Chinese popovers keep the R5 reference and show each flavor role once', async () => {
  for (const language of ['zh-Hans', 'zh-Hant']) {
    const { send, getPanel } = await tastePopoverSite(language, true);
    send('app:pointerover', { pointerType: 'mouse' });
    const visible = visibleTasteText(getPanel().innerHTML);
    assert.doesNotMatch(visible, /▲|▼|\d 分/);
    assert.match(visible, language === 'zh-Hans'
      ? /喜欢：辣味（物攻） 讨厌：涩味（特攻） 综合 \+0\.17 相对 R5 中性口味的收益（分） 模式 推荐收益 最优组合/
      : /喜歡：辣味（物攻） 討厭：澀味（特攻） 綜合 \+0\.17 相對 R5 中性口味的收益（分） 模式 推薦收益 最優組合/);
    assert.match(visible, /地下 −0\.25 苦味 辣味 · \+2\.25/);
    const optimal = language === 'zh-Hans' ? '已最优' : '已最優';
    assert.equal(visible.split(optimal).length - 1, 2);
    assert.ok(visible.includes(`+0.17 ${optimal}`));
  }
});

test('popover compares both flavors even when different pairs display equal gains', async () => {
  const { site, send, getPanel } = await tastePopoverSite('en', true);
  const { bestByMode } = site.win.SCORES.pokemon[site.index].taste;
  bestByMode.bosses = { up: 'atk', down: 'spe', delta: 1.501 };
  bestByMode.tower = { up: 'def', down: 'spa', delta: 0.171 };
  send('app:pointerover', { pointerType: 'mouse' });
  const visible = visibleTasteText(getPanel().innerHTML);
  assert.doesNotMatch(visible, /Already optimal/);
  assert.match(visible, /Bosses \+1\.5 Spicy Sweet · \+1\.5/);
  assert.match(visible, /Tower \+0\.17 Sour Dry · \+0\.17/);
});

test('a card taste button opens its comparison and dismisses it independently of details', async () => {
  const { site, attrs, send, getPanel } = await tastePopoverSite();
  const outside = { closest: () => null };
  const expanded = () => assert.equal(attrs['aria-expanded'], 'true');
  const collapsed = () => {
    assert.equal(attrs['aria-expanded'], 'false');
    assert.ok(getPanel().removed);
  };

  send('app:pointerover', { pointerType: 'mouse' });
  const panel = getPanel();
  expanded();
  assert.equal(attrs['aria-controls'], panel.id);
  const compact = panel.innerHTML;
  const visible = visibleTasteText(compact);
  assert.doesNotMatch(visible, /▲|▼|\d pts/);
  assert.match(visible, /Likes: Spicy \(Atk\) Dislikes: Dry \(Sp\. Atk\) Combined \+0\.17/);
  assert.match(visible, /Gain vs neutral R5 \(pts\) Mode Recommended Best pair/);
  assert.match(visible, /Bosses \+1\.5 Already optimal Underground/);
  assert.match(visible, /Underground −0\.25 Bitter Spicy · \+2\.25/);
  assert.match(visible, /League −1\.65 Sweet Sour · −1\.25/);
  assert.match(compact, /taste-up[^>]*>[^<]*Bitter/);
  assert.match(compact, /taste-down[^>]*>[^<]*Spicy/);
  assert.match(compact, /<span class="sr-only">Likes: Bitter<\/span>/);
  assert.match(compact, /<span class="sr-only">Dislikes: Spicy<\/span>/);
  assert.ok(Number.parseFloat(panel.style.left) + 300 <= 400, 'panel must fit the right edge');
  assert.ok(Number.parseFloat(panel.style.top) + 180 <= 525, 'panel must flip above the card at the bottom edge');
  send('app:pointerout', { pointerType: 'mouse', relatedTarget: panel });
  expanded();
  send('app:pointerout', { target: panel, pointerType: 'mouse', relatedTarget: outside });
  collapsed();

  send('app:focusin');
  expanded();
  send('doc:keydown', { key: 'Escape' });
  collapsed();
  send('app:click', { detail: 0 });
  expanded();
  send('app:click', { detail: 0 });
  collapsed();
  send('app:click', { detail: 0 });
  expanded();
  send('app:focusout', { relatedTarget: outside });
  collapsed();

  send('app:click', { pointerType: 'touch', detail: 1 });
  send('doc:click');
  expanded();
  send('app:click', { pointerType: 'touch', detail: 1 });
  collapsed();
  send('app:click', { pointerType: 'touch', detail: 1 });
  send('doc:click', { target: outside });
  collapsed();
  assert.equal(site.containers['dialog-body'].innerHTML, undefined);
  assert.ok(site.scripts.every(({ src }) => !src.startsWith('matchups/')));

  send('app:pointerover', { pointerType: 'mouse' });
  expanded();
  site.setHash('#q=445&tab=tower');
  collapsed();
});

test('regional Bosses and League boards rank candidates against the selected region', async () => {
  const State = require('../docs/state.js');
  const { buildModeGrades, rankIndices } = require('../docs/app.js');
  const { readScoreBundle } = require('../scripts/score-assets.cjs');
  const { scores } = readScoreBundle(path.join(docsDir, 'scores.js'));
  for (const mode of ['bosses', 'league']) {
    const site = localSite('#tab=' + mode + '&region=kanto');
    const starting = site.init();
    site.complete(/^locales\/en\.ui\.js$/);
    site.complete(/^locales\/en\.names\.js$/);
    const app = await starting;
    assert.doesNotMatch(site.containers.top.innerHTML, /class="rank-card/);
    site.complete(new RegExp('^scores/' + mode + '-'));

    const scoped = (view) => ({
      ...buildModeGrades(view, State),
      [mode]: State.meanGrades(view[mode].filter((entry) => entry.region === 'kanto')),
    });
    const [leader] = rankIndices(scores, State, scoped(scores), app.getState());
    const html = site.containers.top.innerHTML.split('<li class="rank-item">')[1];
    assert.match(html, new RegExp('data-pokemon-index="' + leader.index + '"'));
    assert.doesNotMatch(html, /class="rank-delta |vs baseline/);
  }
});

test('League ranks without fetching matchup details until a card opens', async () => {
  const site = localSite('#tab=league');
  const starting = site.init();
  site.complete(/^locales\/en\.ui\.js$/);
  site.complete(/^locales\/en\.names\.js$/);
  await starting;
  assert.match(site.containers.top.innerHTML, /class="rank-card/);
  assert.ok(site.scripts.every(({ src }) => !src.startsWith('matchups/')));
  site.complete(/^scores\/league-/);
  if (site.win.SCORES.graduation) {
    assert.doesNotMatch(site.containers.top.innerHTML, /class="metric-chip"/);
  } else {
    assert.match(site.containers.top.innerHTML, /class="metric-chip"[^>]*>[^<]+%/);
  }
  const index = Number(readAttr(extractTags(site.containers.top.innerHTML, 'button')[0], 'data-pokemon-index'));
  assert.ok(Number.isInteger(index));
  site.openDetail(index);
  assert.equal(site.scripts.filter(({ src }) => src.startsWith('matchups/league-')).length, 1);
});

test('a ranking card renders before its stats and learnset load on opening the dialog', async () => {
  const site = localSite('#q=445');
  const starting = site.init();
  site.complete(/^locales\/en\.ui\.js$/);
  site.complete(/^locales\/en\.names\.js$/);
  await starting;
  assert.match(site.containers.top.innerHTML, /class="rank-card/);
  assert.ok(site.scripts.every(({ src }) => !/^scores\/(pokemon-details|moves)-/.test(src)));
  const index = site.win.SCORES.pokemon.findIndex((pokemon) => pokemon.id === 445);
  const detail = site.openDetail(index);
  assert.match(detail, /Loading score data/);
  assert.doesNotMatch(detail, /class="stat-list"/);
  site.complete(/^scores\/moves-/);
  site.complete(/^scores\/pokemon-details-/);
  assert.match(site.detailSections.get('[data-detail-stats]').innerHTML, /class="stat-list"/);
  assert.match(site.detailSections.get('[data-detail-moves]').innerHTML, /class="moves-table"/);
});

test('docs/app.js uses local data, escaping, sprite fallbacks, hash state, and no network fetch', () => {
  const app = readFile('docs/app.js');

  assert.match(app, /window\.SCORES/);
  assert.doesNotMatch(app, /\bfetch\s*\(/);
  assert.doesNotMatch(app, /XMLHttpRequest/);
  assert.match(app, /PokeCatchScorerState/);
  assert.match(app, /escapeHtml/);
  assert.match(app, /pokecatch-online\.app\/assets\/pokemon\/art\/still\//);
  assert.match(app, /loading="lazy"/);
  assert.match(app, /decoding="async"/);
  assert.match(app, /onerror=/);
  assert.match(app, /is-missing/);
  assert.match(app, /parseHash/);
  assert.match(app, /serializeHash/);
  assert.match(app, /history\.replaceState/);
  assert.match(app, /hashchange/);
  assert.match(app, /isReservedInPageHash\(currentHash\)/);
  assert.doesNotMatch(app, /scores\.full\b|state\.full|full-toggle|rankChanges/);
  assert.match(app, /skipLink\.addEventListener\('click'/);
  assert.match(app, /preventDefault\(\)/);
  assert.match(app, /localStorage/);
  assert.match(app, /showModal/);
  assert.match(app, /clientSha/);
  assert.match(app, /scores\.constants\.bossTick/);
  assert.match(app, /bossDotContribution/);
  assert.match(app, /effectivePokemonHp/);
  assert.match(app, /empty\.loadError/);
  assert.match(app, /detail\.typeChartStrong/);
  assert.match(app, /detail\.typeChartResisted/);
  assert.match(app, /function modeEntityCounts/);
  assert.match(app, /function typeBadgesForTypes[\s\S]{0,300}typeTooltips\(\)/);
  assert.match(app, /searchClear\.hidden\s*=\s*!state\.q/);
});

test('docs/app.js pure helpers compute filtered rankings without mutating grades', () => {
  readFile('docs/app.js');
  const app = require('../docs/app.js');
  const State = require('../docs/state.js');

  for (const name of [
    'buildModeGrades',
    'scoreForTab',
    'modeEntityCounts',
    'rankIndices',
    'rankEntity',
    'typeEffectiveness',
    'defensiveProfile',
    'offensiveProfile',
    'spriteHtml',
    'effectivePokemonHp',
    'bossDotContribution',
    'loadErrorMessage',
    'createLocaleLoader',
    'isReservedInPageHash',
  ]) {
    assert.equal(typeof app[name], 'function', `missing helper: ${name}`);
  }

  const scores = {
    types: ['normal', 'fire', 'water', 'grass', 'ice', 'ghost'],
    chart: {
      normal: { ghost: 0 },
      fire: { grass: 2, water: 0.5, ice: 2, fire: 0.5 },
      water: { fire: 2, grass: 0.5, water: 0.5 },
      grass: { water: 2, fire: 0.5, grass: 0.5 },
      ice: { grass: 2, fire: 0.5, water: 0.5 },
      ghost: { ghost: 2, normal: 0 },
    },
    regions: [
      { key: 'kanto', names: { zh: '关都', en: 'Kanto' }, dex: [1, 151] },
      { key: 'johto', names: { zh: '城都', en: 'Johto' }, dex: [152, 251] },
    ],
    pokemon: [
      {
        id: 1,
        dex: 1,
        names: { zh: '甲', en: 'Alpha' },
        types: ['fire'],
        rarity: 'rare',
        region: 'kanto',
      },
      {
        id: 2,
        dex: 2,
        names: { zh: '乙', en: 'Beta' },
        types: ['water'],
        rarity: 'legendary',
        region: 'kanto',
      },
      {
        id: 3,
        dex: 3,
        names: { zh: '丙', en: 'Gamma' },
        types: ['fire', 'water'],
        rarity: 'common',
        region: 'johto',
      },
    ],
    bosses: [
      {
        mon: 0,
        region: 'kanto',
        o: [100, 200, 50],
        d: [100, 100, 150],
        med: { o: 1, d: 1 },
        x: [],
      },
      {
        mon: 1,
        region: 'johto',
        o: [150, 100, 100],
        d: [50, 200, 100],
        med: { o: 1, d: 1 },
        x: [],
      },
    ],
    biomes: [
      {
        id: 'test',
        names: { zh: '测试', en: 'Test' },
        types: ['fire'],
        guards: [],
        opponents: 10,
        o: [120, 80, 100],
        d: [80, 120, 100],
        med: { o: 1, d: 1 },
        x: [],
        best: [],
        teams: [],
      },
    ],
    tower: {
      opponents: 10,
      o: [100, 150, 50],
      d: [100, 50, 150],
      s: [50, 150, 100],
      med: { o: 1, d: 1, s: 1 },
      x: [],
    },
    league: [
      {
        region: 'kanto',
        name: { zh: '训练家', en: 'Trainer' },
        type: 'fire',
        champion: false,
        team: [0],
        o: [100, 150, 50],
        med: { o: 1 },
        x: [],
      },
    ],
  };

  const modeGrades = app.buildModeGrades(scores, State);
  assert.deepEqual(modeGrades.bosses, { o: [125, 150, 75], d: [75, 150, 125] });
  assert.deepEqual(modeGrades.biomes, { o: [120, 80, 100], d: [80, 120, 100] });
  assert.equal(modeGrades.tower, scores.tower);
  assert.deepEqual(modeGrades.league, { o: [100, 150, 50] });

  const overallState = {
    tab: 'overall',
    region: '',
    rarity: [],
    types: [],
    q: '',
    fields: ['bosses', 'tower'],
  };

  const overallRows = app.rankIndices(scores, State, modeGrades, overallState);
  assert.deepEqual(overallRows.map((row) => row.index), [1, 2, 0]);
  assert.ok(Math.abs(overallRows[0].score - 138.88888888888889) < 1e-9);
  assert.ok(Math.abs(overallRows[1].score - 100) < 1e-9);
  assert.ok(Math.abs(overallRows[2].score - 94.44444444444444) < 1e-9);

  const filteredState = {
    ...overallState,
    rarity: ['legendary'],
  };
  const filteredRows = app.rankIndices(scores, State, modeGrades, filteredState);
  assert.deepEqual(filteredRows.map((row) => row.index), [1]);
  assert.equal(filteredRows[0].score, overallRows[0].score, 'filtering must not change grades');

  const megaScores = structuredClone(scores);
  megaScores.pokemon[0].mega = true;
  assert.deepEqual(
    app.filterCandidates(megaScores, State, { ...overallState, mega: false }),
    [1, 2],
  );
  assert.deepEqual(
    app.filterCandidates(megaScores, State, { ...overallState, mega: true }),
    [0, 1, 2],
  );
  const allRows = app.rankIndices(megaScores, State, modeGrades, {
    ...overallState,
    mega: true,
  });
  const noMegaRows = app.rankIndices(megaScores, State, modeGrades, {
    ...overallState,
    mega: false,
  });
  const scoreByIndex = new Map(allRows.map((row) => [row.index, row.score]));
  for (const row of noMegaRows) {
    assert.equal(row.score, scoreByIndex.get(row.index));
  }

  const missingTower = {
    ...scores.tower,
    o: [100, 150, undefined],
    d: [100, 50, undefined],
    s: [50, 150, undefined],
  };
  const missingGrades = { ...modeGrades, tower: missingTower };
  const towerRows = app.rankIndices(scores, State, missingGrades, {
    ...overallState,
    tab: 'tower',
  });
  assert.deepEqual(towerRows.map((row) => row.index), [1, 0]);

  const bossRows = app.rankEntity(scores, State, scores.bosses[0], [0, 1, 2]);
  assert.deepEqual(bossRows.map((row) => row.index), [1, 0, 2]);
  assert.equal(bossRows[0].score, 150);
  assert.equal(bossRows[1].score, 100);

  assert.equal(app.typeEffectiveness(scores.chart, 'fire', ['grass']), 2);
  assert.equal(app.typeEffectiveness(scores.chart, 'fire', ['grass', 'water']), 1);
  assert.equal(app.typeEffectiveness(scores.chart, 'fire', ['grass', 'ice']), 4);
  assert.equal(app.typeEffectiveness(scores.chart, 'normal', ['ghost']), 0);
  assert.equal(app.typeEffectiveness(scores.chart, 'fire', ['rock']), 1);

  const profile = app.defensiveProfile(
    { types: ['fire', 'water', 'electric', 'ghost'], chart: {
      fire: { fire: 0.5, water: 0.5, electric: 1, ghost: 1 },
      water: { fire: 2, water: 0.5, electric: 1, ghost: 1 },
      electric: { fire: 1, water: 2, electric: 0.5, ghost: 1 },
      ghost: { fire: 1, water: 0, electric: 1, ghost: 2 },
    } },
    ['fire', 'water'],
  );
  assert.deepEqual(profile.weak.map((entry) => entry.type), ['electric']);
  assert.deepEqual(profile.resist.map((entry) => entry.type), ['fire']);
  assert.deepEqual(profile.immune.map((entry) => entry.type), ['ghost']);
  assert.deepEqual(profile.neutral.map((entry) => entry.type), ['water']);

  const dualScores = {
    types: ['fire', 'flying', 'water', 'grass', 'rock'],
    chart: {
      fire: { water: 0.5, grass: 2, rock: 0.5 },
      flying: { grass: 2, rock: 0.5 },
    },
  };
  const dual = app.offensiveProfile(dualScores, ['fire', 'flying']);
  const dualByType = Object.fromEntries(
    ['weak', 'resist', 'immune', 'neutral']
      .flatMap((group) => dual[group].map((entry) => [entry.type, entry.mult])),
  );
  assert.equal(dualByType.water, 1, 'Fire/Flying must not multiply Water to x0.5');
  assert.equal(dualByType.grass, 2, 'Fire/Flying must not multiply Grass to x4');
  assert.equal(dualByType.rock, 0.5);
  assert.equal(Object.values(dualByType).includes(4), false);

  assert.deepEqual(app.modeEntityCounts(scores, { region: '' }), { bosses: 2, trainers: 1 });
  assert.deepEqual(app.modeEntityCounts(scores, { region: 'kanto' }), { bosses: 1, trainers: 1 });
  assert.deepEqual(app.modeEntityCounts(scores, { region: 'johto' }), { bosses: 1, trainers: 0 });

  const sprite = app.spriteHtml(25, '<Pika "x">', escapeHtml, 'sm', 'fallback');
  assert.match(sprite, /https:\/\/pokecatch-online\.app\/assets\/pokemon\/art\/still\/25\.png/);
  assert.match(sprite, /alt="&lt;Pika &quot;x&quot;&gt;"/);
  assert.match(sprite, /loading="lazy"/);
  assert.match(sprite, /decoding="async"/);
  assert.match(sprite, /onerror=/);
  assert.match(sprite, /is-missing/);
  assert.doesNotMatch(sprite, /<Pika/);

  const formSprite = app.spriteHtml(
    70061,
    'Mega Charizard X',
    escapeHtml,
    'md',
    'fallback',
    6,
  );
  assert.match(formSprite, /\/assets\/pokemon\/art\/still\/70061\.png/);
  assert.match(formSprite, /sprite-fallback-dex[^>]*>#6<\/span>/);
  assert.doesNotMatch(formSprite, /sprite-fallback-dex[^>]*>#70061<\/span>/);

  assert.equal(app.isReservedInPageHash('#main'), true);
  assert.equal(app.isReservedInPageHash('#tab=bosses'), false);
  assert.equal(app.isReservedInPageHash('#main?tab=bosses'), false);

  assert.equal(app.effectivePokemonHp({ hp: 220, stats: { hp: 200 } }), 220);
  assert.equal(app.effectivePokemonHp({ stats: { hp: 200 } }), 200);
  assert.ok(Number.isNaN(app.effectivePokemonHp({})));

  const tick = 1 / 60;
  const dotContribution = app.bossDotContribution(0.2293, tick);
  assert.ok(Math.abs(dotContribution - 0.2293 / 60) < 1e-12);
  const reconciled = 0.003902 * (1 - 0.1501) + dotContribution;
  assert.ok(Math.abs(reconciled - 0.007138) < 1e-6, 'DoT tick contribution reconciles with offenseRaw');
  assert.equal(app.bossDotContribution(undefined, tick), null);

  const enUi = require('../docs/locales/en.ui.js');
  const zhUi = require('../docs/locales/zh-Hans.ui.js');
  assert.equal(app.loadErrorMessage({ ui: zhUi }, 'zh-Hans'), zhUi['empty.loadError']);
  assert.equal(app.loadErrorMessage({ ui: enUi }, 'en'), enUi['empty.loadError']);
  assert.equal(app.loadErrorMessage({ zh: zhUi, en: enUi }, 'zh'), zhUi['empty.loadError']);
  assert.equal(app.loadErrorMessage({ zh: zhUi, en: enUi }, 'en'), enUi['empty.loadError']);
  assert.equal(
    app.loadErrorMessage(null, 'zh'),
    'Unable to load score data. Please refresh and try again.',
  );
});

test('scripts/serve.cjs serves docs files with correct MIME types and blocks traversal', async () => {
  readFile('scripts/serve.cjs');
  const serve = require('../scripts/serve.cjs');

  assert.equal(typeof serve.createServer, 'function');
  assert.equal(typeof serve.startServer, 'function');

  const started = await serve.startServer({ port: 0, root: docsDir });
  const { port } = started;
  assert.equal(started.host, '127.0.0.1');
  assert.ok(port > 0);
  assert.ok(started.url.startsWith('http://127.0.0.1:'));

  try {
    const expectations = [
      ['/', /^text\/html\b/i, /id=["']app["']/],
      ['/scores.js', /^text\/javascript\b/i, /^window\.SCORES\s*=/],
      ['/state.js', /^text\/javascript\b/i, /PokeCatchScorerState/],
      ['/i18n.js', /^text\/javascript\b/i, /PokeCatchScorerI18n/],
      ['/locales/en.ui.js', /^text\/javascript\b/i, /PokeCatchScorerLocaleUi/],
      ['/locales/en.names.js', /^text\/javascript\b/i, /PokeCatchScorerLocaleNames/],
      ['/app.js', /^text\/javascript\b/i, /PokeCatchScorerState/],
      ['/styles.css', /^text\/css\b/i, /data-theme/],
      ['/icon.svg', /^image\/svg\+xml\b/i, /<svg\b/],
      ['/scoring.md', /^text\/markdown\b/i, /0–200/],
    ];

    for (const [requestPath, contentType, bodyPattern] of expectations) {
      const response = await request(port, requestPath);
      assert.equal(response.status, 200, `${requestPath} should return 200`);
      assert.match(
        String(response.headers['content-type'] || ''),
        contentType,
        `${requestPath} content type`,
      );
      const bodyText = response.body.toString('utf8');
      assert.match(bodyText, bodyPattern, `${requestPath} body`);
    }

    const missing = await request(port, '/does-not-exist.js');
    assert.equal(missing.status, 404);
    assert.doesNotMatch(missing.body.toString('utf8'), /Cannot GET/i);

    for (const traversalPath of [
      '/..%2fpackage.json',
      '/%2e%2e/package.json',
      '/%2e%2e%2fpackage.json',
      '/..%5cpackage.json',
    ]) {
      const response = await request(port, traversalPath);
      assert.ok(
        response.status === 403 || response.status === 400,
        `traversal ${traversalPath} should be rejected, got ${response.status}`,
      );
      assert.doesNotMatch(response.body.toString('utf8'), /pokecatch-scorer/);
    }
  } finally {
    if (typeof started.close === 'function') await started.close();
    else await new Promise((resolve) => started.server.close(resolve));
  }
});

test('the Underground heading counts the biomes loaded with the current rankings', async () => {
  const site = localSite('#tab=biomes');
  const initializing = site.init();
  site.complete(/^scores\/biomes-/);
  site.complete(/^locales\/en\.ui\.js$/);
  site.complete(/^locales\/en\.names\.js$/);
  await initializing;
  const count = site.win.SCORES.biomes.length;
  const html = site.containers.boards.innerHTML;
  assert.ok(html.includes('<h3>' + count + ' biomes</h3>'));
  assert.equal((html.match(/class="board-column"/g) || []).length, count);
});

test('Underground uses the latest ranking link after loading its language', async () => {
  for (const [hash, expected] of [['#tab=biomes&biome=flooded', 'flooded'], ['#main', 'volcanic']]) {
    const site = localSite('#tab=biomes&biome=volcanic');
    const starting = site.init();
    site.win.location.hash = hash;
    site.complete(/^locales\/en\.ui\.js$/);
    site.complete(/^locales\/en\.names\.js$/);
    const app = await starting;
    assert.deepEqual(app.getState().biomes, [expected]);
  }
});

test('a biome link scopes Underground cards, search, team recommendations and details', async () => {
  const { rankEntity } = require('../docs/app.js');
  const site = localSite('#tab=biomes&biome=volcanic');
  const heading = site.containers['overall-title'] = {};
  const dialogScore = site.containers['dialog-score'] = {};
  const filterCount = site.containers['filter-count'] = { hidden: true };
  const reset = site.containers.reset = { hidden: true, addEventListener() {} };
  const formula = {};
  site.detailSections.set('[data-matchup-content="formula"]', formula);
  const starting = site.init();
  site.complete(/^locales\/en\.ui\.js$/);
  site.complete(/^locales\/en\.names\.js$/);
  const app = await starting;
  assert.doesNotMatch(site.containers.top.innerHTML, /class="rank-card /);
  site.setHash('#tab=biomes&biome=volcanic&types=fire&mega=0');
  assert.equal(reset.hidden, false);
  assert.equal(filterCount.hidden, false);
  assert.equal(String(filterCount.textContent), '2');
  site.setHash('#tab=biomes&biome=volcanic');
  site.complete(/^scores\/biomes-/);

  const scores = site.win.SCORES;
  const State = site.win.PokeCatchScorerState;
  const biomeIndex = scores.biomes.findIndex(({ id }) => id === 'volcanic');
  const biome = scores.biomes[biomeIndex];
  const candidates = State.filterIndices(scores.pokemon, app.getState(), scores.regions);
  const rows = rankEntity(scores, State, biome, candidates);
  const targetRank = 4;
  const { index, score } = rows[targetRank - 1];
  const name = require('../docs/locales/en.names.js').names.pokemon[index];
  const nameOfBiome = require('../docs/locales/en.names.js').names.biomes.volcanic;
  assert.ok(heading.textContent.includes(nameOfBiome));
  assert.equal(readAttr(extractTags(site.containers.top.innerHTML, 'button')[0], 'data-pokemon-index'), String(rows[0].index));
  assert.match(site.containers.boards.innerHTML, /data-biome-index="\d+"/);
  if (scores.graduation) {
    assert.match(site.containers.boards.innerHTML, /class="column-row"/);
    assert.match(site.containers.boards.innerHTML, /Reference teams/);
  } else {
    assert.doesNotMatch(site.containers.boards.innerHTML, /class="column-row"/);
  }

  site.setHash('#tab=biomes&biome=volcanic&q=' + encodeURIComponent(name));
  const card = site.containers.top.innerHTML.split('<li class="rank-item">')
    .find((html) => html.includes('data-pokemon-index="' + index + '"'));
  assert.match(card, /class="rank-badge">#04</);
  site.openDetail(index);
  const displayScore = score.toFixed(1).replace(/\.0$/, '');
  assert.ok(dialogScore.innerHTML.includes(nameOfBiome));
  assert.ok(dialogScore.innerHTML.includes('>' + displayScore + '</strong>'));
  site.complete(/^matchups\/biomes-/);
  assert.ok(formula.innerHTML.includes('<option value="' + biomeIndex + '" selected>'));
});

test('Underground combines selected biomes with equal weight for rankings and details', async () => {
  const ids = ['flooded', 'volcanic'];
  const site = localSite('#tab=biomes&biome=' + ids.join(','));
  const dialogScore = site.containers['dialog-score'] = {};
  const starting = site.init();
  site.complete(/^locales\/en\.ui\.js$/);
  site.complete(/^locales\/en\.names\.js$/);
  await starting;
  assert.ok(!site.containers.top.innerHTML.includes('class="rank-card '));
  site.complete(/^scores\/biomes-/);

  const scores = site.win.SCORES;
  const biomes = scores.biomes.filter(({ id }) => ids.includes(id));
  const expectedScore = candidate => {
    const [flooded, volcanic] = biomes;
    if (scores.graduation) return (flooded.g[candidate] + volcanic.g[candidate]) / 2;
    return (flooded.o[candidate] + volcanic.o[candidate] + flooded.d[candidate] + volcanic.d[candidate]) / 4;
  };
  const bestScore = Math.max(...scores.pokemon.flatMap((mon, index) => mon.ranked === false ? [] : [expectedScore(index)]));
  const firstCard = extractTags(site.containers.top.innerHTML, 'button')[0];
  const index = Number(readAttr(firstCard, 'data-pokemon-index'));
  assert.ok(Math.abs(expectedScore(index) - bestScore) < 1e-8);
  const detail = site.openDetail(index);
  assert.ok(dialogScore.innerHTML.includes('>' + bestScore.toFixed(1).replace(/\.0$/, '') + '</strong>'));
  assert.equal((site.containers.boards.innerHTML.match(/class="team-section"/g) || []).length, 2);
  const matchupIndices = extractTags(detail, 'button')
    .filter(button => readAttr(button, 'data-focus-entity') === 'biome')
    .map(button => Number(readAttr(button, 'data-entity-index')))
    .sort((a, b) => a - b);
  assert.deepEqual(matchupIndices, ids.map(id => scores.biomes.findIndex(biome => biome.id === id)));
});

function graduationSite(hash, locale = 'en', lazy = false, createElement) {
  const site = localSite(hash, locale, createElement);
  const pokemon = [
    { id: 25, dex: 25, types: ['electric'] },
    { id: 493, dex: 493, types: ['normal'], forms: [1, 2], tasteChange: { up: 'spe', down: 'def', gain: 0.5 },
      taste: { up: 'atk', down: 'spa', overall: 1.25, deltas: { bosses: 1, biomes: 2, tower: 0, league: -3 },
        gaps: { bosses: 0, biomes: 0, tower: 0, league: -6.5 },
        bestByMode: { league: { up: 'spe', down: 'def', delta: 3.5 } } } },
    { id: 49301, dex: 493, types: ['fire'], owner: 1, ranked: false, stats: { hp: 150 } },
  ].map((entry) => ({ rarity: 'legendary', region: 'kanto', stats: { hp: 100 }, mv: [], ...entry }));
  const boss = (region, g, stats) => ({
    mon: 0, region, hp: 200, bhp: 1000, o: [10, 180, 190], d: [10, 180, 190], g,
    x: [null, [null, 0.1, [], 0.2, 0.3, null, 21, null, 22, null, 23, 3, 0.01, 0.1, 0.05, 0.04, stats], null],
  });
  const bosses = [
    boss('kanto', [160, 80, null], { win: 0.7, reference: 0.5, efficiency: -0.05, winGrade: 90, efficiencyGrade: 56.7 }),
    boss('johto', [120, 140, null], { win: 0.6, reference: 0.5, efficiency: 0.1, winGrade: 140, efficiencyGrade: 140 }),
  ];
  Object.assign(site.win.SCORES, {
    graduation: { model: 'graduation-v1' },
    pokemon, moves: [], bosses,
    biomes: [{ id: 'lush', opponents: 10, o: [20, 190, 199], d: [20, 190, 199], g: [100, 120, null],
      x: [null, [4, 3, [], [], { depth: 42.5, reference: 40 }], null] }],
    tower: { floor: 200, opponents: 153, efficiency: [100, 140, null], o: [20, 190, 199],
      costs: [0.9, 1.1, null], x: [null, [4, 3, [], [], 0.5, [], { ko: 2.4, hp: 0.25, win: 0.6 }], null] },
    league: [{ region: 'kanto', o: [100, 150, null], costs: [0.4, 0.6, null], team: [0],
      x: [null, [8, [0.6], { win: 0.45, turns: 12 }], null] }],
    aggregates: { bosses: { g: [160, 110, null], o: [10, 180, 190] }, biomes: { g: [100, 120, null] } },
    assets: lazy ? { bosses: 'a'.repeat(24) } : null,
    matchups: null,
  });
  if (lazy) {
    site.win.SCORES.bosses = bosses.map(({ o, d, g, ...metadata }) => metadata);
    site.finishBossMatrix = (includeGrades) => {
      const key = 'bosses-' + 'a'.repeat(24);
      site.win.PokeCatchScorerScoreAssets = { [key]: bosses.map(({ o, d, g }) => ({ o, d, ...(includeGrades && { g }) })) };
      site.scripts.filter((script) => script.src === 'scores/' + key + '.js').at(-1).onload();
    };
  }
  site.start = async () => {
    for (const id of ['dialog-title', 'dialog-tags', 'dialog-score', 'help-scale', 'help-link']) site.containers[id] = {};
    const starting = site.init();
    site.win.PokeCatchScorerLocaleUi = { [locale]: require('../docs/locales/' + locale + '.ui.js') };
    site.win.PokeCatchScorerLocaleNames = { [locale]: { code: locale, names: {
      ...require('../docs/locales/' + locale + '.names.js').names,
      pokemon: { en: ['Pikachu', 'Arceus', 'Arceus (Fire)'], 'zh-Hans': ['皮卡丘', '阿尔宙斯', '阿尔宙斯（火）'],
        'zh-Hant': ['皮卡丘', '阿爾宙斯', '阿爾宙斯（火）'] }[locale],
      moves: [], trainers: ['Test trainer'],
    } } };
    site.scripts.find(({ src }) => src === 'locales/' + locale + '.ui.js').onload();
    site.scripts.find(({ src }) => src === 'locales/' + locale + '.names.js').onload();
    return starting;
  };
  return site;
}

test('graduation filters and plate links keep one Arceus rank and one shared taste', async () => {
  const site = graduationSite('#types=fire&q=Arceus+(Fire)');
  await site.start();
  const top = () => site.containers.top.innerHTML;
  assert.equal((top().match(/class="rank-item"/g) || []).length, 1);
  assert.match(top(), /data-pokemon-index="1".*#02.*Arceus.*Auto-switch.*120/s);
  assert.match(top(), /type-normal/);
  assert.doesNotMatch(top(), /type-fire/);
  const detail = site.openDetail(1);
  assert.match(detail, /data-detail-form.*<option value="2" selected>/s);
  assert.match(detail, /\+1\.25.*League.*−3 pts.*\+6\.5 pts/s);
  assert.match(detail, /Previous published pair.*Sweet.*Sour.*\+0\.5/s);
  assert.equal(site.containers['dialog-title'].textContent, 'Arceus (Fire)');
  const score = site.containers['dialog-score'].innerHTML;
  assert.match(detail, /data-stat="hp".*?class="stat-value">301</);
  site.events.get('detail:change')({ target: { closest: (selector) => (
    selector === '[data-detail-form]' ? { value: '1' } : null
  ) } });
  assert.equal(site.containers['dialog-title'].textContent, 'Arceus');
  assert.match(site.detailSections.get('[data-detail-stats]').innerHTML, /data-stat="hp".*?class="stat-value">201</);
  assert.equal(site.containers['dialog-score'].innerHTML, score);
  assert.match(top(), /#02.*120/s);
  site.setHash('#tab=tower&pokemon=49301');
  assert.equal(site.containers['dialog-title'].textContent, 'Arceus (Fire)');
  assert.match(site.containers['dialog-score'].innerHTML, />140<\/strong>/);
});

test('an archived plate URL opens directly on initial load and uses the owner grade', async () => {
  const site = graduationSite('#tab=league&detail=49301');
  await site.start();
  assert.equal(site.containers['dialog-title'].textContent, 'Arceus (Fire)');
  assert.match(site.containers['dialog-score'].innerHTML, />150<\/strong>/);
});

test('graduation taste popover shows the extra gain from specialization over the recommended pair', async () => {
  const panel = { style: {}, setAttribute() {}, getBoundingClientRect: () => ({ width: 300, height: 180 }) };
  const site = graduationSite('#q=493', 'en', false, tag => tag === 'script' ? { remove() {} } : panel);
  await site.start();
  const trigger = {
    dataset: { cardTaste: '1' },
    closest(selector) { return selector === '[data-card-taste]' ? this : null; },
    contains(node) { return node === this; },
    setAttribute() {},
    getBoundingClientRect: () => ({ left: 30, right: 50, top: 20, bottom: 50 }),
    after() {},
  };
  site.events.get('app:pointerover')({ pointerType: 'mouse', target: trigger });
  assert.match(visibleTasteText(panel.innerHTML), /League −3 Sweet Sour · \+6\.5/);
});

test('graduation matrices require official grades and use them for regional cards and boards after retry', async () => {
  const site = graduationSite('#tab=bosses&region=kanto', 'en', true);
  await site.start();
  site.finishBossMatrix(false);
  assert.match(site.containers.top.innerHTML, /data-score-retry="bosses"/);
  site.events.get('app:click')({ target: { closest: (selector) => (
    selector === '[data-score-retry]' ? { dataset: { scoreRetry: 'bosses' } } : null
  ) } });
  site.finishBossMatrix(true);
  assert.match(site.containers.top.innerHTML, /Pikachu.*>160<\/span>.*Arceus.*>80<\/span>/s);
  assert.match(site.containers.boards.innerHTML, /column-row-name">Pikachu.*>160<\/span>.*column-row-name">Arceus.*>80<\/span>/s);
  assert.doesNotMatch(site.containers.boards.innerHTML, /mean offense\/defense/);
  site.setHash('#tab=bosses&region=johto&q=49301');
  assert.match(site.containers.top.innerHTML, /Arceus.*>140<\/span>/s);
});

test('a loaded graduation matrix supplies the aggregate when no official aggregate is preloaded', async () => {
  const site = graduationSite('#tab=bosses&q=49301', 'en', true);
  site.win.SCORES.aggregates.bosses = { o: [10, 180, 190] };
  await site.start();
  site.finishBossMatrix(true);
  assert.match(site.containers.top.innerHTML, /Arceus.*>110<\/span>/s);
});

test('graduation details show the gameplay metrics and separate old estimates from official grades', async () => {
  const site = graduationSite('#tab=bosses');
  await site.start();
  const boss = site.openDetail(1);
  assert.match(boss, /Reference team win rate.*50%.*Win rate with substitution.*70%.*\+20 pp.*−5%/s);
  assert.match(boss, /Win-rate grade.*>90<.*Efficiency grade.*>56.7<.*Matchup grade.*>80</s);
  assert.match(boss, /How scoring works.*70%.*30%.*Secondary estimates/s);
  assert.match(boss, /200 × xᵏ/);
  assert.doesNotMatch(boss, /mean offense\/defense/);
  site.setHash('#tab=biomes&biome=lush');
  assert.match(site.openDetail(1), /Reference floors passed.*>40<.*Floors passed with substitution.*>42.5<.*>\+2\.5<.*Matchup grade.*>120</s);
  site.setHash('#tab=tower');
  assert.doesNotMatch(site.containers.top.innerHTML, /Smoothed HP cost/);
  assert.match(site.openDetail(1), /Average knockouts.*>2.4<.*Average HP remaining.*>25%<.*Three-win rate.*>60%<.*>140<.*\(knockouts \+ remaining HP fraction\) ÷ 4/s);
  site.setHash('#tab=league');
  assert.doesNotMatch(site.containers.boards.innerHTML, /HP cost/);
  assert.match(site.openDetail(1), /Clear rate.*>45%<.*Average turns.*>12<.*Matchup grade.*>150</s);
  site.setHash('#fields=bosses,biomes,tower,league');
  assert.match(site.openDetail(1), /110 × 2 \+ 120 × 2 \+ 140 × 1 \+ 150 × 1\) ÷ 6 ≈ 125/);
  assert.doesNotMatch(site.openDetail(1), /Combined gain \(four modes\)/);
});

test('graduation details localize score meaning and plate selection in both Chinese languages', async () => {
  for (const [locale, form, auto, efficiency] of [
    ['zh-Hans', '石板形态', '自动换形', '平均节省回合比例'],
    ['zh-Hant', '石板形態', '自動換形', '平均節省回合比例'],
  ]) {
    const site = graduationSite('#tab=bosses&q=49301', locale);
    await site.start();
    assert.match(site.containers.top.innerHTML, new RegExp(auto));
    assert.match(site.openDetail(1), new RegExp(form + '.*' + efficiency, 's'));
    assert.match(site.containers['help-scale'].textContent, /200.*100/);
    assert.equal(site.containers['help-link'].hidden, true);
  }
});

test('team forecasts load independently and follow the selected matchup and region', async () => {
  const site = localSite('', 'en');
  const panel = site.containers.forecasts = {};
  const results = site.containers['forecast-results'] = {};
  const target = site.containers['forecast-target'] = {
    setAttribute() {},
    addEventListener: (name, callback) => site.events.set('target:' + name, callback),
  };
  const scores = site.win.SCORES;
  const starting = site.init();
  site.complete(/^locales\/en\.ui/);
  site.complete(/^locales\/en\.names/);
  await starting;
  assert.equal(panel.hidden, true);
  const requests = () => site.scripts.filter(s => s.src.startsWith('scores/forecasts-'));
  assert.equal(requests().length, 0);
  site.setHash('#tab=bosses&region=kanto');
  assert.equal(requests().length, 1);
  const id = 'forecasts-' + scores.assets.forecasts;
  site.win.PokeCatchScorerScoreAssets = { [id]: { clientSha: 'stale' } };
  requests()[0].onload();
  assert.match(results.innerHTML, /data-score-retry="forecasts"/);
  site.events.get('app:click')({ target: { closest: selector => selector === '[data-score-retry]'
    ? { dataset: { scoreRetry: 'forecasts' } } : null } });
  assert.equal(requests().length, 2);
  const context = { window: site.win };
  vm.runInNewContext(readFile('docs/scores/' + id + '.js'), context);
  const data = site.win.PokeCatchScorerScoreAssets[id];
  requests()[1].onload();
  assert.equal(panel.hidden, false);
  assert.equal(extractTags(target.innerHTML, 'option').length, scores.bosses.filter(b => b.region === 'kanto').length);
  const index = scores.bosses.findIndex(b => scores.pokemon[b.mon].id === 150);
  target.value = String(index);
  site.events.get('target:change')();
  const team = () => extractTags(results.innerHTML, 'button')
    .filter(tag => readAttr(tag, 'data-pokemon-index') != null)
    .map(tag => Number(readAttr(tag, 'data-pokemon-index')));
  assert.deepEqual(team(), [...data.regular.bosses[index].team, ...data.full.bosses[index].team]);
  assert.ok(results.innerHTML.includes(data.regular.bosses[index].wins + ' / 2000'));
  assert.match(results.innerHTML, /data-forecast-preset="regular" aria-pressed="true"/);
  assert.match(results.innerHTML, /data-forecast-preset="full" aria-pressed="false"/);
  assert.equal(site.win.location.hash, '#tab=bosses&region=kanto');
  site.setHash('#tab=biomes&biome=flooded');
  assert.equal(extractTags(target.innerHTML, 'option').length, 1);
  assert.equal(team().length, 6);
  assert.match(results.innerHTML, /200 routes/);
  site.setHash('#tab=league&region=johto');
  assert.equal(extractTags(target.innerHTML, 'option').length, 1);
  assert.match(target.innerHTML, /Johto/);
  assert.match(results.innerHTML, /400/);
  assert.equal(team().length, 12);
  assert.equal(requests().length, 2);
  site.setHash('#tab=tower');
  assert.equal(panel.hidden, true);
});

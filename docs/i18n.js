(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PokeCatchScorerI18n = factory();
    if (root.document) root.PokeCatchScorerI18n.preloadLocale(root.document, root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const LOCALES = [
    { code: 'zh-Hans', label: '简体中文', htmlLang: 'zh-Hans', clientPack: 'zh-Hans' },
    { code: 'zh-Hant', label: '繁體中文', htmlLang: 'zh-Hant', clientPack: 'zh-Hant' },
    { code: 'en', label: 'English', htmlLang: 'en', clientPack: 'en' },
  ];
  const LOCALE_CODES = LOCALES.map((locale) => locale.code);
  const CLIENT_PACK_LOCALES = LOCALES
    .filter((locale) => locale.clientPack)
    .map((locale) => locale.code);
  const DEFAULT_LOCALE = 'en';
  const ALIASES = new Map([
    ['zh', 'zh-Hans'],
    ['zh-cn', 'zh-Hans'],
    ['zh-sg', 'zh-Hans'],
    ['zh-tw', 'zh-Hant'],
    ['zh-hk', 'zh-Hant'],
    ['zh-mo', 'zh-Hant'],
  ]);

  function normalizeLocale(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (LOCALE_CODES.includes(trimmed)) return trimmed;
    const lower = trimmed.toLowerCase();
    if (ALIASES.has(lower)) return ALIASES.get(lower);
    const exact = LOCALES.find((locale) => locale.code.toLowerCase() === lower);
    if (exact) return exact.code;
    if (lower.startsWith('zh')) {
      return /hant|(?:^|[-_])(tw|hk|mo)(?:[-_]|$)/i.test(trimmed)
        ? 'zh-Hant'
        : 'zh-Hans';
    }
    const base = lower.split(/[-_]/)[0];
    const matched = LOCALES.find((locale) => locale.code.toLowerCase() === base);
    return matched ? matched.code : null;
  }

  function localeByCode(value) {
    const code = normalizeLocale(value);
    return LOCALES.find((locale) => locale.code === code) || null;
  }

  function detectLocale(nav, stored) {
    const storedCode = normalizeLocale(stored);
    if (storedCode) return storedCode;
    const candidates = [];
    if (nav && Array.isArray(nav.languages)) candidates.push(...nav.languages);
    if (nav && nav.language) candidates.push(nav.language);
    for (const candidate of candidates) {
      const code = normalizeLocale(candidate);
      if (code) return code;
    }
    return DEFAULT_LOCALE;
  }

  function preferredLocale(win) {
    let stored;
    try {
      stored = win.localStorage?.getItem('lang');
    } catch {
      stored = null;
    }
    return detectLocale(win.navigator, stored);
  }

  function localeAssetVersion(doc) {
    const commit = doc.querySelector('meta[name="site-commit"]')?.content || '';
    return /^[a-f0-9]{40}$/.test(commit) ? commit.slice(0, 8) : '';
  }

  function localeAssetUrl(code, kind, version, basePath = 'locales/') {
    const query = version ? '?v=' + encodeURIComponent(version) : '';
    return basePath + encodeURIComponent(code) + '.' + kind + '.js' + query;
  }

  function preloadLocale(doc, win) {
    if (!['http:', 'https:'].includes(win.location?.protocol)) return;
    const code = preferredLocale(win);
    const version = localeAssetVersion(doc);
    for (const kind of ['ui', 'names']) {
      const link = doc.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.href = localeAssetUrl(code, kind, version);
      doc.head.appendChild(link);
    }
  }

  return {
    LOCALES,
    LOCALE_CODES,
    CLIENT_PACK_LOCALES,
    DEFAULT_LOCALE,
    normalizeLocale,
    localeByCode,
    detectLocale,
    preferredLocale,
    localeAssetVersion,
    localeAssetUrl,
    preloadLocale,
  };
});

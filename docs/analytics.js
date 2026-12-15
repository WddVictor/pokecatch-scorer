(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.PokeCatchScorerAnalytics = factory(root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const GOATCOUNTER_SCRIPT = 'https://gc.zgo.at/count.js';
  const SITE_CODE = /^[a-z0-9][a-z0-9-]*$/;
  const LOCAL_HOST = /^(?:localhost|127\.|0\.0\.0\.0$|\[::1\])/i;

  function siteCodeFromDocument(doc) {
    const meta = doc && typeof doc.querySelector === 'function'
      ? doc.querySelector('meta[name="goatcounter-site"]')
      : null;
    const content = meta && typeof meta.getAttribute === 'function'
      ? meta.getAttribute('content')
      : '';
    return String(content == null ? '' : content).trim();
  }

  function endpointFor(siteCode) {
    const code = String(siteCode == null ? '' : siteCode).trim();
    if (!SITE_CODE.test(code)) return null;
    return `https://${code}.goatcounter.com/count`;
  }

  function isPublicOrigin(location) {
    if (!location) return false;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return false;
    const hostname = String(location.hostname || '');
    return Boolean(hostname) && !LOCAL_HOST.test(hostname);
  }

  function load(doc, location) {
    const endpoint = endpointFor(siteCodeFromDocument(doc));
    if (!endpoint || !isPublicOrigin(location)) return null;
    const script = doc.createElement('script');
    script.async = true;
    script.src = GOATCOUNTER_SCRIPT;
    script.setAttribute('data-goatcounter', endpoint);
    doc.head.appendChild(script);
    return endpoint;
  }

  const api = {
    GOATCOUNTER_SCRIPT,
    endpointFor,
    siteCodeFromDocument,
    isPublicOrigin,
    load,
  };

  if (
    typeof document !== 'undefined'
    && typeof root.location !== 'undefined'
    && !root.__POKECATCH_ANALYTICS_NO_AUTO_LOAD__
  ) {
    load(document, root.location);
  }

  return api;
});

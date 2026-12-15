const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { CLIENT_PACK_LOCALES } = require('../docs/i18n.js');
const {
  BOOT_URL,
  fetchGameInputs,
  resolveGameUrls,
} = require('../scripts/fetch-game.cjs');

const ROOT = path.resolve(__dirname, '..');
const PACK_URLS = {
  'zh-Hans': 'https://pokecatch-online.app/bundle/lang-zh-Hans.4444444444.js',
  'zh-Hant': 'https://pokecatch-online.app/bundle/lang-zh-Hant.5555555555.js',
  en: 'https://pokecatch-online.app/bundle/lang-en.1111111111.js',
};
const BUNDLE_URL = 'https://pokecatch-online.app/bundle/app.abcdef1234.js';
const BOOT_SOURCE = [
  'window.LANG_FILES={',
  'fr:[],',
  ...CLIENT_PACK_LOCALES.map((code, index) => (
    `${JSON.stringify(code)}:[${JSON.stringify(PACK_URLS[code])}]${index === CLIENT_PACK_LOCALES.length - 1 ? '' : ','}`
  )),
  '};',
  'var o={css:"https://pokecatch-online.app/bundle/app.abcdef1234.css",',
  'vendor:["https://pokecatch-online.app/bundle/vendor-supabase.8596965fe9.js"],',
  `js:${JSON.stringify(BUNDLE_URL)}};`,
].join('');

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('resolveGameUrls resolves the bundle and every client language pack URL', () => {
  assert.equal(BOOT_URL, 'https://pokecatch-online.pages.dev/boot.js');
  assert.deepEqual(resolveGameUrls(BOOT_SOURCE), {
    bundleUrl: BUNDLE_URL,
    languageUrls: PACK_URLS,
  });
});

test('resolveGameUrls rejects boot source without a bundle or a language pack', () => {
  assert.throws(
    () => resolveGameUrls('window.LANG_FILES={fr:[]};'),
    { message: 'Unsupported boot bundle' },
  );
  const withoutTraditional = BOOT_SOURCE.replace(
    /,?"zh-Hant":\[[^\]]+\]/,
    '',
  );
  assert.throws(
    () => resolveGameUrls(withoutTraditional),
    { message: 'Unsupported boot language pack: zh-Hant' },
  );
});

test('fetchGameInputs downloads boot assets and records SHA-256 hashes', async (t) => {
  const outDir = makeTempDir(t, 'pokecatch-fetch-');
  const bodies = new Map([
    [BOOT_URL, BOOT_SOURCE],
    [BUNDLE_URL, 'bundle-source\n'],
    ...CLIENT_PACK_LOCALES.map((code) => [PACK_URLS[code], `${code}-source\n`]),
  ]);
  const fetchImpl = async (url) => {
    assert.ok(bodies.has(url), `Unexpected URL: ${url}`);
    return new Response(bodies.get(url), { status: 200 });
  };

  const result = await fetchGameInputs({ outDir, fetchImpl });

  assert.equal(result.bundlePath, path.join(outDir, 'bundle-app.js'));
  assert.equal(fs.readFileSync(result.bundlePath, 'utf8'), 'bundle-source\n');
  for (const code of CLIENT_PACK_LOCALES) {
    assert.equal(result.packPaths[code], path.join(outDir, `lang-${code}.js`));
    assert.equal(
      fs.readFileSync(result.packPaths[code], 'utf8'),
      `${code}-source\n`,
    );
  }

  const manifest = JSON.parse(
    fs.readFileSync(path.join(outDir, 'inputs.json'), 'utf8'),
  );
  assert.deepEqual(manifest, result.manifest);
  assert.deepEqual(manifest.bundle, {
    file: 'bundle-app.js',
    url: BUNDLE_URL,
    sha256: sha256('bundle-source\n'),
  });
  for (const code of CLIENT_PACK_LOCALES) {
    assert.deepEqual(manifest.packs[code], {
      file: `lang-${code}.js`,
      url: PACK_URLS[code],
      sha256: sha256(`${code}-source\n`),
    });
  }
  assert.deepEqual(
    fs.readdirSync(outDir).sort(),
    [
      'bundle-app.js',
      'inputs.json',
      ...CLIENT_PACK_LOCALES.map((code) => `lang-${code}.js`),
    ].sort(),
  );
});

test('fetchGameInputs reads existing files without network in offline mode', async (t) => {
  const outDir = makeTempDir(t, 'pokecatch-offline-');
  fs.writeFileSync(path.join(outDir, 'bundle-app.js'), 'offline-bundle\n');
  for (const code of CLIENT_PACK_LOCALES) {
    fs.writeFileSync(path.join(outDir, `lang-${code}.js`), `offline-${code}\n`);
  }

  const result = await fetchGameInputs({
    outDir,
    offline: true,
    fetchImpl: () => {
      throw new Error('network should not be used');
    },
  });

  assert.equal(result.manifest.bootUrl, null);
  assert.equal(result.manifest.bundle.url, null);
  for (const code of CLIENT_PACK_LOCALES) {
    assert.equal(result.manifest.packs[code].url, null);
    assert.equal(
      result.manifest.packs[code].sha256,
      sha256(`offline-${code}\n`),
    );
  }
});

test('CLI accepts all language pack overrides and offline mode', (t) => {
  const root = makeTempDir(t, 'pokecatch-cli-');
  const sources = path.join(root, 'sources');
  const outDir = path.join(root, 'out');
  fs.mkdirSync(sources);
  const bundle = path.join(sources, 'bundle.js');
  fs.writeFileSync(bundle, 'offline-bundle\n');
  const flags = ['--bundle', bundle, '--out', outDir, '--offline'];

  for (const code of CLIENT_PACK_LOCALES) {
    const file = path.join(sources, `${code}.js`);
    fs.writeFileSync(file, `offline-${code}\n`);
    const cliFlag = code === 'zh-Hans'
      ? '--zh'
      : code === 'zh-Hant'
        ? '--zh-hant'
        : `--${code}`;
    flags.push(cliFlag, file);
  }

  const result = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'scripts', 'fetch-game.cjs'),
      ...flags,
    ],
    { encoding: 'utf8' },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    fs.readFileSync(path.join(outDir, 'bundle-app.js'), 'utf8'),
    'offline-bundle\n',
  );
  for (const code of CLIENT_PACK_LOCALES) {
    assert.equal(
      fs.readFileSync(path.join(outDir, `lang-${code}.js`), 'utf8'),
      `offline-${code}\n`,
    );
  }
  assert.ok(fs.existsSync(path.join(outDir, 'inputs.json')));
});

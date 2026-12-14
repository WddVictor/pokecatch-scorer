const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  BOOT_URL,
  fetchGameInputs,
  resolveGameUrls,
} = require('../scripts/fetch-game.cjs');

const ROOT = path.resolve(__dirname, '..');
const BOOT_SOURCE = [
  'window.LANG_FILES={',
  'fr:[],',
  'en:["https://pokecatch-online.app/bundle/lang-en.46350328b9.js"],',
  '"zh-Hans":["https://pokecatch-online.app/bundle/lang-zh-Hans.595c3dbd02.js"]',
  '};',
  'var o={css:"https://pokecatch-online.app/bundle/app.01f3458ae5.css",',
  'vendor:["https://pokecatch-online.app/bundle/vendor-supabase.8596965fe9.js"],',
  'js:"https://pokecatch-online.app/bundle/app.b2c3cb2405.js"};',
].join('');

const EXPECTED_URLS = {
  bundleUrl: 'https://pokecatch-online.app/bundle/app.b2c3cb2405.js',
  zhUrl: 'https://pokecatch-online.app/bundle/lang-zh-Hans.595c3dbd02.js',
  enUrl: 'https://pokecatch-online.app/bundle/lang-en.46350328b9.js',
};

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('resolveGameUrls resolves bundle and language URLs from boot source', () => {
  assert.equal(BOOT_URL, 'https://pokecatch-online.pages.dev/boot.js');
  assert.deepEqual(resolveGameUrls(BOOT_SOURCE), EXPECTED_URLS);
});

test('resolveGameUrls rejects boot source without a bundle URL', () => {
  const bootWithoutBundle = [
    'window.LANG_FILES={',
    'en:["https://pokecatch-online.app/bundle/lang-en.46350328b9.js"],',
    '"zh-Hans":["https://pokecatch-online.app/bundle/lang-zh-Hans.595c3dbd02.js"]',
    '};',
  ].join('');

  assert.throws(
    () => resolveGameUrls(bootWithoutBundle),
    { message: 'Unsupported boot bundle' },
  );
});

test('fetchGameInputs downloads boot assets and records SHA-256 hashes', async (t) => {
  const outDir = makeTempDir(t, 'pokecatch-fetch-');
  const bodies = new Map([
    [BOOT_URL, BOOT_SOURCE],
    [EXPECTED_URLS.bundleUrl, 'bundle-source\n'],
    [EXPECTED_URLS.zhUrl, 'zh-source\n'],
    [EXPECTED_URLS.enUrl, 'en-source\n'],
  ]);
  const fetchImpl = async (url) => {
    assert.ok(bodies.has(url), `Unexpected URL: ${url}`);
    return new Response(bodies.get(url), { status: 200 });
  };

  const result = await fetchGameInputs({ outDir, fetchImpl });

  assert.equal(result.bundlePath, path.join(outDir, 'bundle-app.js'));
  assert.equal(result.zhPath, path.join(outDir, 'lang-zh-Hans.js'));
  assert.equal(result.enPath, path.join(outDir, 'lang-en.js'));
  assert.equal(fs.readFileSync(result.bundlePath, 'utf8'), 'bundle-source\n');
  assert.equal(fs.readFileSync(result.zhPath, 'utf8'), 'zh-source\n');
  assert.equal(fs.readFileSync(result.enPath, 'utf8'), 'en-source\n');

  const manifest = JSON.parse(
    fs.readFileSync(path.join(outDir, 'inputs.json'), 'utf8'),
  );
  assert.deepEqual(manifest, result.manifest);
  assert.deepEqual(manifest, {
    bootUrl: BOOT_URL,
    bundle: {
      file: 'bundle-app.js',
      url: EXPECTED_URLS.bundleUrl,
      sha256: '89b67889bc76bf43731329f92d960741b2617997edda3e11da48da8141e3dc21',
    },
    zh: {
      file: 'lang-zh-Hans.js',
      url: EXPECTED_URLS.zhUrl,
      sha256: '178724e2412ce15b9d7e6ca2f57d411e5ed9b286951791ed7c00eb387090a6d5',
    },
    en: {
      file: 'lang-en.js',
      url: EXPECTED_URLS.enUrl,
      sha256: '36b615524c60925e411454ad1386d100f1c1da208bb934ae1c1ed313ea0deab3',
    },
  });
  assert.deepEqual(
    fs.readdirSync(outDir).sort(),
    ['bundle-app.js', 'inputs.json', 'lang-en.js', 'lang-zh-Hans.js'],
  );
});

test('fetchGameInputs reads existing files without network in offline mode', async (t) => {
  const outDir = makeTempDir(t, 'pokecatch-offline-');
  fs.writeFileSync(path.join(outDir, 'bundle-app.js'), 'offline-bundle\n');
  fs.writeFileSync(path.join(outDir, 'lang-zh-Hans.js'), 'offline-zh\n');
  fs.writeFileSync(path.join(outDir, 'lang-en.js'), 'offline-en\n');

  const result = await fetchGameInputs({
    outDir,
    offline: true,
    fetchImpl: () => {
      throw new Error('network should not be used');
    },
  });

  assert.equal(result.manifest.bootUrl, null);
  assert.equal(result.manifest.bundle.url, null);
  assert.equal(result.manifest.zh.url, null);
  assert.equal(result.manifest.en.url, null);
  assert.equal(
    result.manifest.bundle.sha256,
    'fee00a8c5158e8afb64aeeef24187c27575773884f689f5aebaee217e1a108d3',
  );
  assert.equal(
    result.manifest.zh.sha256,
    'd8c25ed598084723bd564061d4a8e81c946015f789e63490e7d069e9577e93e2',
  );
  assert.equal(
    result.manifest.en.sha256,
    'f6a301fc172b256c1928e697965bd58c287027eb21edc9f9448909de494b8adb',
  );
});

test('CLI supports --out, --bundle, --zh, --en, and --offline', (t) => {
  const root = makeTempDir(t, 'pokecatch-cli-');
  const sources = path.join(root, 'sources');
  const outDir = path.join(root, 'out');
  fs.mkdirSync(sources);
  const bundle = path.join(sources, 'bundle.js');
  const zh = path.join(sources, 'zh.js');
  const en = path.join(sources, 'en.js');
  fs.writeFileSync(bundle, 'offline-bundle\n');
  fs.writeFileSync(zh, 'offline-zh\n');
  fs.writeFileSync(en, 'offline-en\n');

  const result = spawnSync(
    process.execPath,
    [
      '--expose-internals',
      path.join(ROOT, 'scripts', 'fetch-game.cjs'),
      '--out',
      outDir,
      '--bundle',
      bundle,
      '--zh',
      zh,
      '--en',
      en,
      '--offline',
    ],
    { encoding: 'utf8' },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    fs.readFileSync(path.join(outDir, 'bundle-app.js'), 'utf8'),
    'offline-bundle\n',
  );
  assert.equal(
    fs.readFileSync(path.join(outDir, 'lang-zh-Hans.js'), 'utf8'),
    'offline-zh\n',
  );
  assert.equal(
    fs.readFileSync(path.join(outDir, 'lang-en.js'), 'utf8'),
    'offline-en\n',
  );
  assert.ok(fs.existsSync(path.join(outDir, 'inputs.json')));
});

#!/usr/bin/env node

const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { CLIENT_PACK_LOCALES } = require('../docs/i18n.js');

const BOOT_URL = 'https://pokecatch-online.pages.dev/boot.js';
const DEFAULT_OUT_DIR = path.resolve(__dirname, '..', 'dev', 'local');
const PACK_INPUTS = Object.fromEntries(
  CLIENT_PACK_LOCALES.map((code) => [
    code,
    {
      fileName: `lang-${code}.js`,
      bootLabel: code,
    },
  ]),
);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeUrl(value) {
  return new URL(value, BOOT_URL).href;
}

function extractBundleUrl(bootSource) {
  const propertyMatch = bootSource.match(
    /(?:^|[,;\s{])["']?(?:js|bundle|bundleUrl)["']?\s*:\s*["']([^"']+)["']/,
  );
  if (propertyMatch) return normalizeUrl(propertyMatch[1]);

  const appMatch = bootSource.match(
    /["']([^"']*\/?app\.[^"'\s/]+\.js)["']/,
  );
  if (appMatch) return normalizeUrl(appMatch[1]);

  throw new Error('Unsupported boot bundle');
}

function extractLanguageUrl(bootSource, language) {
  const escaped = escapeRegExp(language);
  const pattern = new RegExp(
    `(?:["']${escaped}["']|(?:^|[^\\w-])${escaped}(?![\\w-]))\\s*:\\s*\\[\\s*["']([^"']+)["']`,
  );
  const match = pattern.exec(bootSource);
  if (!match) {
    throw new Error(`Unsupported boot language pack: ${language}`);
  }
  return normalizeUrl(match[1]);
}

function resolveGameUrls(bootSource) {
  if (typeof bootSource !== 'string') {
    throw new TypeError('bootSource must be a string');
  }

  const bundleUrl = extractBundleUrl(bootSource);
  const languageStart = bootSource.search(/\bLANG_FILES\b\s*=/);
  const languageSource = languageStart >= 0
    ? bootSource.slice(languageStart)
    : bootSource;
  const languageUrls = {};
  for (const code of CLIENT_PACK_LOCALES) {
    languageUrls[code] = extractLanguageUrl(languageSource, code);
  }

  return { bundleUrl, languageUrls };
}

function getFetch(fetchImpl) {
  const implementation = fetchImpl || globalThis.fetch;
  if (typeof implementation !== 'function') {
    throw new Error('No fetch implementation available');
  }
  return implementation;
}

async function request(url, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url);
  } catch (error) {
    throw new Error(`Failed to fetch ${url}: ${error.message}`, { cause: error });
  }
  if (!response || typeof response !== 'object') {
    throw new Error(`Failed to fetch ${url}: invalid response`);
  }
  if (response.ok === false) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  return response;
}

async function fetchText(url, fetchImpl) {
  const response = await request(url, fetchImpl);
  if (typeof response.text !== 'function') {
    throw new Error(`Failed to fetch ${url}: response has no text body`);
  }
  return response.text();
}

async function fetchBuffer(url, fetchImpl) {
  const response = await request(url, fetchImpl);
  if (typeof response.arrayBuffer === 'function') {
    return Buffer.from(await response.arrayBuffer());
  }
  if (typeof response.text === 'function') {
    return Buffer.from(await response.text(), 'utf8');
  }
  throw new Error(`Failed to fetch ${url}: response has no body`);
}

async function readFile(filePath, label) {
  try {
    return await fs.readFile(filePath);
  } catch (error) {
    throw new Error(`Unable to read ${label} input ${filePath}: ${error.message}`, {
      cause: error,
    });
  }
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function writeAtomically(outDir, files) {
  await fs.mkdir(outDir, { recursive: true });
  const staged = [];

  try {
    for (const file of files) {
      const tempPath = path.join(
        outDir,
        `.${path.basename(file.filePath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
      );
      await fs.writeFile(tempPath, file.data);
      staged.push({ tempPath, filePath: file.filePath });
    }

    for (const file of staged) {
      await fs.rename(file.tempPath, file.filePath);
    }
  } catch (error) {
    await Promise.all(
      staged.map(({ tempPath }) => fs.rm(tempPath, { force: true }).catch(() => {})),
    );
    throw error;
  }
}

function normalizeOverrides(options = {}) {
  const overrides = {
    bundle: options.bundle ? path.resolve(options.bundle) : null,
  };
  const direct = options.locales && typeof options.locales === 'object'
    ? options.locales
    : {};
  const aliases = {
    zh: 'zh-Hans',
    'zh-hans': 'zh-Hans',
    'zh-hant': 'zh-Hant',
  };
  for (const code of CLIENT_PACK_LOCALES) {
    const alias = Object.entries(aliases).find(([, target]) => target === code)?.[0];
    const value = direct[code]
      ?? options[code]
      ?? (alias ? options[alias] : null);
    overrides[code] = value ? path.resolve(value) : null;
  }
  return overrides;
}

async function fetchGameInputs(options = {}) {
  const outDir = path.resolve(options.outDir || DEFAULT_OUT_DIR);
  const offline = Boolean(options.offline);
  const overrides = normalizeOverrides(options);
  const needsRemote = !offline && (
    !overrides.bundle
    || CLIENT_PACK_LOCALES.some((code) => !overrides[code])
  );
  let resolved = null;

  if (needsRemote) {
    const fetchImpl = getFetch(options.fetchImpl);
    const bootSource = await fetchText(BOOT_URL, fetchImpl);
    resolved = resolveGameUrls(bootSource);
  }

  const contents = {};
  const filenames = { bundle: 'bundle-app.js' };
  for (const code of CLIENT_PACK_LOCALES) {
    filenames[code] = PACK_INPUTS[code].fileName;
  }

  if (overrides.bundle) {
    contents.bundle = await readFile(overrides.bundle, 'bundle');
  } else if (offline) {
    contents.bundle = await readFile(path.join(outDir, filenames.bundle), 'offline bundle');
  } else {
    contents.bundle = await fetchBuffer(resolved.bundleUrl, getFetch(options.fetchImpl));
  }

  for (const code of CLIENT_PACK_LOCALES) {
    const input = PACK_INPUTS[code];
    if (overrides[code]) {
      contents[code] = await readFile(overrides[code], input.bootLabel);
    } else if (offline) {
      contents[code] = await readFile(
        path.join(outDir, input.fileName),
        `offline ${input.bootLabel}`,
      );
    } else {
      contents[code] = await fetchBuffer(
        resolved.languageUrls[code],
        getFetch(options.fetchImpl),
      );
    }
  }

  const manifest = {
    bootUrl: resolved ? BOOT_URL : null,
    bundle: {
      file: filenames.bundle,
      url: resolved ? resolved.bundleUrl : null,
      sha256: sha256(contents.bundle),
    },
    packs: {},
  };
  const writes = [];
  const paths = {};
  for (const [key, filename] of Object.entries(filenames)) {
    const filePath = path.join(outDir, filename);
    paths[key] = filePath;
    writes.push({ filePath, data: contents[key] });
    if (key !== 'bundle') {
      manifest.packs[key] = {
        file: filename,
        url: resolved ? resolved.languageUrls[key] : null,
        sha256: sha256(contents[key]),
      };
    }
  }
  writes.push({
    filePath: path.join(outDir, 'inputs.json'),
    data: `${JSON.stringify(manifest, null, 2)}\n`,
  });

  await writeAtomically(outDir, writes);

  return {
    bundlePath: paths.bundle,
    packPaths: Object.fromEntries(
      CLIENT_PACK_LOCALES.map((code) => [code, paths[code]]),
    ),
    manifest,
  };
}

const HELP = `Usage: node --expose-internals scripts/fetch-game.cjs [options]

Options:
  --out <dir>       Output directory (default: dev/local)
  --bundle <file>   Use an existing local bundle instead of downloading it
  --zh <file>       Use an existing local zh-Hans pack instead of downloading it
  --zh-hant <file>  Use an existing local zh-Hant pack instead of downloading it
  --en <file>       Use an existing local en pack instead of downloading it
  --offline         Do not use the network; read existing files from --out
  -h, --help        Show this help
`;

async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      out: { type: 'string' },
      bundle: { type: 'string' },
      zh: { type: 'string' },
      'zh-hant': { type: 'string' },
      en: { type: 'string' },
      offline: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(HELP);
    return;
  }

  const result = await fetchGameInputs({
    outDir: values.out,
    bundle: values.bundle,
    locales: {
      'zh-Hans': values.zh,
      'zh-Hant': values['zh-hant'],
      en: values.en,
    },
    offline: values.offline,
  });

  process.stdout.write(`Saved game inputs to ${path.dirname(result.bundlePath)}\n`);
  process.stdout.write(`  ${result.manifest.bundle.file} ${result.manifest.bundle.sha256}\n`);
  for (const code of CLIENT_PACK_LOCALES) {
    const entry = result.manifest.packs[code];
    process.stdout.write(`  ${entry.file} ${entry.sha256}\n`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  BOOT_URL,
  CLIENT_PACK_LOCALES,
  fetchGameInputs,
  resolveGameUrls,
};

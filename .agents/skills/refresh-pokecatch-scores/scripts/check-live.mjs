import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const {
  BOOT_URL,
  CLIENT_PACK_LOCALES,
  resolveGameUrls,
} = require('../../../../scripts/fetch-game.cjs');

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '../../../..');
const SCORES_PATH = path.join(ROOT, 'docs', 'scores.js');
const HELP = `Usage: node .agents/skills/refresh-pokecatch-scores/scripts/check-live.mjs [--json]

Compare the live PokeCatch client and language packs with docs/scores.js.
Read-only: never writes dev/local/ or docs/scores.js.

Options:
  --json    Print machine-readable JSON
  -h, --help
`;

function parseArgs(argv) {
  const known = new Set(['--json', '--help', '-h']);
  for (const arg of argv) {
    if (!known.has(arg)) throw new Error(`Unknown option: ${arg}`);
  }
  return {
    json: argv.includes('--json'),
    help: argv.includes('--help') || argv.includes('-h'),
  };
}

function readLocalMeta() {
  if (!fs.existsSync(SCORES_PATH)) {
    return { meta: null, reason: 'missing-output' };
  }
  try {
    const context = { window: {} };
    vm.runInNewContext(fs.readFileSync(SCORES_PATH, 'utf8'), context, {
      filename: SCORES_PATH,
      timeout: 5000,
    });
    const meta = context.window?.SCORES?.meta;
    if (!meta || typeof meta !== 'object') {
      return { meta: null, reason: 'unreadable-output' };
    }
    return { meta, reason: null };
  } catch {
    return { meta: null, reason: 'unreadable-output' };
  }
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function fetchBuffer(url) {
  let response;
  try {
    response = await fetch(url, { redirect: 'follow' });
  } catch (error) {
    throw new Error(`Failed to fetch ${url}: ${error.message}`, { cause: error });
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function localMetaView(meta) {
  if (!meta) return null;
  return {
    built: meta.built ?? null,
    version: meta.version ?? null,
    clientVersion: meta.clientVersion ?? null,
    clientSha: meta.clientSha ?? null,
    packs: meta.packs && typeof meta.packs === 'object' ? meta.packs : {},
  };
}

function changedView(local, live) {
  const packs = {};
  for (const code of CLIENT_PACK_LOCALES) {
    packs[code] = !local || local.packs?.[code] !== live.packs[code];
  }
  if (!local) return { bundle: true, packs };
  return {
    bundle: local.clientSha !== live.clientSha,
    packs,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  const bootSource = (await fetchBuffer(BOOT_URL)).toString('utf8');
  const resolved = resolveGameUrls(bootSource);

  const [bundle, ...packBuffers] = await Promise.all([
    fetchBuffer(resolved.bundleUrl),
    ...CLIENT_PACK_LOCALES.map((code) => fetchBuffer(resolved.languageUrls[code])),
  ]);

  const live = {
    clientSha: sha256(bundle),
    packs: Object.fromEntries(
      CLIENT_PACK_LOCALES.map((code, index) => [code, sha256(packBuffers[index])]),
    ),
  };
  const { meta, reason } = readLocalMeta();
  const local = localMetaView(meta);
  const changed = changedView(local, live);
  const anyPackChanged = Object.values(changed.packs).some(Boolean);

  let status = 'up-to-date';
  if (!local) {
    status = reason || 'unreadable-output';
  } else if (changed.bundle || anyPackChanged) {
    status = 'update-available';
  }

  const result = {
    status,
    bootUrl: BOOT_URL,
    resolved,
    local,
    live,
    changed,
  };

  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  process.stdout.write(`status: ${status}\n`);
  if (local) {
    process.stdout.write(
      `local: version ${local.version}, built ${local.built}, client ${local.clientVersion}\n`,
    );
    process.stdout.write(`  clientSha ${local.clientSha}\n`);
    for (const code of CLIENT_PACK_LOCALES) {
      process.stdout.write(`  ${code.padEnd(8)} ${local.packs?.[code] ?? '—'}\n`);
    }
  }
  process.stdout.write(`live:\n`);
  process.stdout.write(`  clientSha ${live.clientSha}\n`);
  for (const code of CLIENT_PACK_LOCALES) {
    process.stdout.write(`  ${code.padEnd(8)} ${live.packs[code]}\n`);
  }
  process.stdout.write(
    `changed: bundle=${changed.bundle ? 'yes' : 'no'} packs=${
      Object.entries(changed.packs)
        .filter(([, value]) => value)
        .map(([code]) => code)
        .join(',') || 'none'
    }\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});

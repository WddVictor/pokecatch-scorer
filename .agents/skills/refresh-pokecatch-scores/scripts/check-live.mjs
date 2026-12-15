import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { BOOT_URL, resolveGameUrls } = require('../../../../scripts/fetch-game.cjs');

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
  let text = fs.readFileSync(SCORES_PATH, 'utf8');
  let match = text.match(/"meta":\s*(\{[^{}]*\})/);
  if (!match) {
    const prefix = text.slice(0, 8192);
    match = prefix.match(/"meta":\s*(\{[^{}]*\})/);
  }
  if (!match) return { meta: null, reason: 'unreadable-output' };
  try {
    return { meta: JSON.parse(match[1]), reason: null };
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
    zhSha: meta.zhSha ?? null,
    enSha: meta.enSha ?? null,
  };
}

function changedView(local, live) {
  if (!local) return { bundle: true, zh: true, en: true };
  return {
    bundle: local.clientSha !== live.clientSha,
    zh: local.zhSha !== live.zhSha,
    en: local.enSha !== live.enSha,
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

  const [bundle, zh, en] = await Promise.all([
    fetchBuffer(resolved.bundleUrl),
    fetchBuffer(resolved.zhUrl),
    fetchBuffer(resolved.enUrl),
  ]);

  const live = {
    clientSha: sha256(bundle),
    zhSha: sha256(zh),
    enSha: sha256(en),
  };
  const { meta, reason } = readLocalMeta();
  const local = localMetaView(meta);
  const changed = changedView(local, live);

  let status = 'up-to-date';
  if (!local) {
    status = reason || 'unreadable-output';
  } else if (changed.bundle || changed.zh || changed.en) {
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
    process.stdout.write(`  zhSha     ${local.zhSha}\n`);
    process.stdout.write(`  enSha     ${local.enSha}\n`);
  }
  process.stdout.write(`live:\n`);
  process.stdout.write(`  clientSha ${live.clientSha}\n`);
  process.stdout.write(`  zhSha     ${live.zhSha}\n`);
  process.stdout.write(`  enSha     ${live.enSha}\n`);
  process.stdout.write(
    `changed: bundle=${changed.bundle ? 'yes' : 'no'} zh=${changed.zh ? 'yes' : 'no'} en=${changed.en ? 'yes' : 'no'}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});

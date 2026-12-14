const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseArgs } = require('node:util');

const { runUpdate } = require('./update.cjs');
const { validateScores } = require('./validate.cjs');

const ROOT = path.resolve(__dirname, '..');
const SITE_REQUIRED_FILES = [
  'index.html',
  'styles.css',
  'state.js',
  'i18n.js',
  'app.js',
  'icon.svg',
  'scores.js',
];
const OPTIONAL_STATIC_FILES = [
  'index.html',
  'styles.css',
  'state.js',
  'i18n.js',
  'app.js',
  'icon.svg',
  'scoring.md',
];
const HELP = `Usage: node --expose-internals scripts/check.cjs [options]

Options:
  --root <dir>       Repository root (default: current project)
  --out <file>       Generated scores file (default: <root>/docs/scores.js)
  -h, --help         Show this help
`;

function readScoresFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const context = { window: {} };
  vm.runInNewContext(text, context, { filename: filePath });
  if (!context.window || !context.window.SCORES) {
    throw new Error(`Generated scores script does not define window.SCORES: ${filePath}`);
  }
  return JSON.parse(JSON.stringify(context.window.SCORES));
}

function checkStaticFiles(root, checkedFiles) {
  const docsDir = path.join(root, 'docs');
  for (const file of OPTIONAL_STATIC_FILES) {
    const filePath = path.join(docsDir, file);
    if (!fs.existsSync(filePath)) continue;
    checkedFiles.add(filePath);
    if (fs.statSync(filePath).size === 0) {
      throw new Error(`Static file is empty: ${filePath}`);
    }
  }

  const indexPath = path.join(docsDir, 'index.html');
  if (!fs.existsSync(indexPath)) return;

  for (const file of SITE_REQUIRED_FILES) {
    const filePath = path.join(docsDir, file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required static file: docs/${file}`);
    }
    checkedFiles.add(filePath);
  }

  const html = fs.readFileSync(indexPath, 'utf8');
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
      || /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(reference)
    ) {
      continue;
    }
    const clean = reference.split('#')[0].split('?')[0];
    if (!clean) continue;
    const resolved = path.resolve(docsDir, clean);
    const relative = path.relative(docsDir, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Static reference escapes docs directory: ${reference}`);
    }
    if (!fs.existsSync(resolved)) {
      throw new Error(`Missing static file referenced by docs/index.html: ${reference}`);
    }
    checkedFiles.add(resolved);
  }
}

function runCheck(options = {}) {
  const input = options && typeof options === 'object' ? options : {};
  const root = input.root ? path.resolve(input.root) : ROOT;
  const docsDir = path.join(root, 'docs');
  const outputPath = input.outputPath
    ? path.resolve(input.outputPath)
    : path.join(docsDir, 'scores.js');

  const bundlePath = input.bundle
    ? path.resolve(input.bundle)
    : path.join(root, 'dev', 'local', 'bundle-app.js');
  const zhPath = input.zh
    ? path.resolve(input.zh)
    : path.join(root, 'dev', 'local', 'lang-zh-Hans.js');
  const enPath = input.en
    ? path.resolve(input.en)
    : path.join(root, 'dev', 'local', 'lang-en.js');
  const missingInputs = [
    !fs.existsSync(bundlePath) ? bundlePath : null,
    !fs.existsSync(zhPath) ? zhPath : null,
    !fs.existsSync(enPath) ? enPath : null,
  ].filter(Boolean);
  if (missingInputs.length > 0 && missingInputs.length < 3) {
    throw new Error(
      `Partial local input cache; missing input file(s): ${missingInputs.join(', ')}`,
    );
  }
  const hasInputs = missingInputs.length === 0;

  if (!fs.existsSync(outputPath)) {
    throw new Error(`Missing generated scores file: ${outputPath}`);
  }

  const checkedFiles = new Set([outputPath]);
  checkStaticFiles(root, checkedFiles);

  if (hasInputs) {
    runUpdate({
      bundle: bundlePath,
      zh: zhPath,
      en: enPath,
      out: outputPath,
      check: true,
      now: input.now,
      buildScored: input.buildScored,
    });
  } else {
    const scores = readScoresFile(outputPath);
    validateScores(scores);
  }

  return {
    ok: true,
    outputPath,
    checkedFiles: [...checkedFiles],
    checkedFreshness: hasInputs,
  };
}

function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });
  if (values.help) {
    process.stdout.write(HELP);
    return;
  }
  const result = runCheck({ root: values.root, outputPath: values.out });
  if (result.checkedFreshness) {
    process.stdout.write(`${result.outputPath} is current\n`);
  } else {
    process.stdout.write(
      `${result.outputPath} is structurally valid (local inputs unavailable)\n`,
    );
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  runCheck,
  main,
};

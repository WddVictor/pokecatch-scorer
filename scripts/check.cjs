const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const { CLIENT_PACK_LOCALES, LOCALE_CODES } = require('../docs/i18n.js');
const { runUpdate } = require('./update.cjs');
const { validateScores } = require('./validate.cjs');
const { readScoreBundle } = require('./score-assets.cjs');
const { validateHistory } = require('./published-tastes.cjs');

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

  for (const file of SITE_REQUIRED_FILES) {
    const filePath = path.join(docsDir, file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required static file: docs/${file}`);
    }
    checkedFiles.add(filePath);
  }
  for (const code of LOCALE_CODES) {
    const relative = path.join('locales', `${code}.ui.js`);
    const filePath = path.join(docsDir, relative);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required locale UI file: docs/${relative}`);
    }
    checkedFiles.add(filePath);
    if (fs.statSync(filePath).size === 0) {
      throw new Error(`Locale UI file is empty: ${filePath}`);
    }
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
  if (outputPath === path.join(ROOT, 'docs', 'scores.js')) {
    validateHistory(require('../lib/published-tastes.json'), require('../package.json').version);
  }

  const bundlePath = input.bundle
    ? path.resolve(input.bundle)
    : path.join(root, 'dev', 'local', 'bundle-app.js');
  const inputPaths = [
    bundlePath,
    ...CLIENT_PACK_LOCALES.map((code) => (
      path.join(root, 'dev', 'local', `lang-${code}.js`)
    )),
  ];
  const missingInputs = inputPaths.filter((file) => !fs.existsSync(file));
  if (missingInputs.length > 0 && missingInputs.length < inputPaths.length) {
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
    const locales = Object.fromEntries(
      CLIENT_PACK_LOCALES.map((code) => [
        code,
        path.join(root, 'dev', 'local', `lang-${code}.js`),
      ]),
    );
    runUpdate({
      bundle: bundlePath,
      locales,
      out: outputPath,
      check: true,
      now: input.now,
      buildScored: input.buildScored,
    });
  } else {
    const { scores, files } = readScoreBundle(outputPath);
    validateScores(scores, { requireForecasts: Boolean(scores.graduation) });
    files.forEach((file) => checkedFiles.add(file));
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

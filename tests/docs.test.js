const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function sectionBetween(text, heading, nextHeading) {
  const start = text.indexOf(heading);
  assert.notEqual(start, -1, `missing heading: ${heading}`);
  const contentStart = start + heading.length;
  const end = nextHeading ? text.indexOf(nextHeading, contentStart) : text.length;
  if (nextHeading) {
    assert.notEqual(end, -1, `missing heading: ${nextHeading}`);
  }
  return text.slice(contentStart, end);
}

function topLevelBlock(yaml, key) {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trimEnd() === `${key}:`);
  assert.notEqual(start, -1, `missing top-level YAML block: ${key}:`);
  const block = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '') {
      block.push(line);
      continue;
    }
    if (!/^\s/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

function commandPosition(text, pattern, label) {
  const match = pattern.exec(text);
  assert.ok(match, `missing workflow command: ${label}`);
  return match.index;
}

function markdownTargets(markdown) {
  const targets = [];
  const pattern = /\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\)/g;
  let match;
  while ((match = pattern.exec(markdown))) {
    targets.push(match[1]);
  }
  return targets;
}

function isExternalReference(reference) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(reference);
}

function assertNoSaveIntegrationClaim(markdown) {
  const saveTopic = /\b(?:save|saves|save file|box|boxes|backup)\b|存档|盒子/i;
  const negation = /\b(?:no|not|never|without|none|doesn't|does not|don't|do not|cannot|can't|excluded|excludes)\b|不|无|未|没有|非/i;
  for (const line of markdown.split(/\r?\n/)) {
    if (saveTopic.test(line) && !negation.test(line)) {
      assert.fail(`document appears to claim save/box integration: ${line.trim()}`);
    }
  }
}

test('scoring guide has Chinese and English sections covering all five modes', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);

  assert.ok(zh.trim().length > 200, 'Chinese scoring section is too short');
  assert.ok(en.trim().length > 200, 'English scoring section is too short');

  for (const mode of [
    'Overall',
    'Bosses',
    'Underground',
    'Tower',
    'League',
  ]) {
    assert.ok(en.includes(mode), `English section is missing mode: ${mode}`);
  }

  for (const [mode, pattern] of [
    ['Overall', /Overall|总览/],
    ['Bosses', /Bosses|Boss 战/],
    ['Underground', /Underground|地下/],
    ['Tower', /Tower|竞技塔/],
    ['League', /League|联盟/],
  ]) {
    assert.match(zh, pattern, `Chinese section is missing mode: ${mode}`);
  }

  assert.doesNotMatch(scoring, /Giant Chasm|巨人洞窟/);
  assert.doesNotMatch(read('README.md'), /Giant Chasm|巨人洞窟/);
});

test('scoring guide documents normalization, provenance, and limitations in both languages', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);

  for (const [label, section] of [['Chinese', zh], ['English', en]]) {
    assert.match(section, /200\s*\*\s*x\^k\s*\/\s*\(\s*x\^k\s*\+\s*median\^k\s*\)/, `${label}: missing normalization formula`);
    assert.match(section, /k\s*=\s*log(?:2|₂)\s*\(?3\)?/, `${label}: missing k = log2(3)`);
    assert.match(section, /0[–-]200/, `${label}: missing 0–200 scale`);
    assert.match(section, /median|中位数/i, `${label}: missing median`);
  }

  assert.match(zh, /搜索、属性、稀有度和 Mega 开关决定显示哪些候选/);
  assert.match(en, /Search, type, rarity, and Mega toggles select which Pokémon appear/i);
  assert.match(zh, /地区筛选按该地区的已归一化对局分生成榜单/);
  assert.match(en, /rankings aggregate the normalized matchup grades for the selected region/i);

  assert.match(zh, /当前公开游戏客户端/, 'Chinese: missing current-client provenance');
  assert.match(zh, /重新计算|重算/, 'Chinese: missing current-client recomputation');
  assert.match(en, /current public game client/i, 'English: missing current-client provenance');
  assert.match(en, /recomput(?:e|ed|ation)|computed offline/i, 'English: missing current-client recomputation');

  assert.match(zh, /不读取存档/, 'Chinese: missing no-save disclaimer');
  assert.match(en, /does not read saves/i, 'English: missing no-save disclaimer');
  assertNoSaveIntegrationClaim(scoring);

  for (const [label, section] of [['Chinese', zh], ['English', en]]) {
    assert.match(section, /构建日期|build date/i, `${label}: missing build date`);
    assert.match(section, /客户端版本|client version/i, `${label}: missing client version`);
    assert.match(section, /客户端\s*SHA|client SHA/i, `${label}: missing client SHA`);
    assert.match(section, /页头|header/i, `${label}: missing header metadata note`);
    assert.match(section, /期望|expected/i, `${label}: missing expected-value limitation`);
    assert.match(section, /游戏更新|game updates?/i, `${label}: missing game-update limitation`);
  }
});

test('scoring guide and README document the display-only Mega toggle', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);

  assert.match(zh, /Mega/);
  assert.match(en, /Mega/);
  assert.match(read('README.md'), /Mega/);
});

test('scoring guide and README document the shared R5 single-taste recommendation in both languages', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);

  for (const [label, section] of [['Chinese', zh], ['English', en]]) {
    assert.match(section, /R5/, `${label}: missing R5 max-build assumption`);
    assert.match(section, /满配|max-build|max build/i, `${label}: missing max-build board`);
    assert.match(
      section,
      /(?:1|one)[^。.\n]{0,40}(?:喜欢|liked)/i,
      `${label}: missing one-liked-flavor rule`,
    );
    assert.match(
      section,
      /(?:1|one)[^。.\n]{0,40}(?:讨厌|disliked)/i,
      `${label}: missing disliked-flavor rule`,
    );
    assert.match(section, /(?:最差一项|worst mode)/i);
  }

  const readme = read('README.md');
  assert.match(readme, /满配/);
  assert.match(readme, /max-build|max build/i);
});

test('graduation guide describes team contribution and solo endurance scoring in both languages', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);
  for (const [label, text, patterns] of [
    ['Chinese', zh, [
      /Boss[^\n]*\bg\b[^\n]*(?:胜率|回合)/i,
      /地下[^\n]*\bg\b[^\n]*(?:层数|通过)/i,
      /竞技塔[^\n]*(?:效率|efficiency)[^\n]*(?:击倒|剩余)/i,
      /联盟[^\n]*\bo\b[^\n]*(?:通关|回合)/i,
      /(?:单场|单体)[^\n]*(?:估算|估计)[^\n]*(?:诊断|抽样)/,
      /阿尔宙斯[^\n]*(?:石板|形态)[^\n]*(?:详情|可查看)[^\n]*(?:不参与排名|不单独排名)/,
    ]],
    ['English', en, [
      /Boss[^\n]*\bg\b[^\n]*(?:win rate|round)/i,
      /Underground[^\n]*\bg\b[^\n]*(?:floor|depth)/i,
      /Tower[^\n]*efficiency[^\n]*(?:knockout|remaining)/i,
      /League[^\n]*\bo\b[^\n]*(?:clear|round)/i,
      /(?:single-match|solo)[^\n]*estimates?[^\n]*(?:diagnostic|sampling)/i,
      /Arceus[^\n]*(?:plate|form)[^\n]*(?:details|accessible)[^\n]*(?:not ranked|not separately ranked)/i,
    ]],
  ]) {
    for (const pattern of patterns) assert.match(text, pattern, `${label}: missing ${pattern}`);
  }
});

test('graduation taste selection uses neutral medians, independent verification, and final-pair medians', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '### 详情能力与推荐口味', '### Bosses');
  const en = sectionBetween(scoring, '### Detail stats and recommended tastes', '### Bosses');
  for (const [label, text, patterns] of [
    ['Chinese', zh, [
      /第一批[^\n]*20\s*组[^\n]*中性/,
      /中性[^\n]*(?:位置|站位)[^\n]*中位数/,
      /Boss[^\n]*地下[^\n]*竞技塔[^\n]*联盟[^\n]*(?:不参与|退出)/,
      /两批[^\n]*(?:独立|分别)[^\n]*(?:旧配方|上次)[^\n]*中性/,
      /两批[^\n]*(?:各自|分别)[^\n]*提高[^\n]*0\.25/,
      /(?:锁定|确定)[^\n]*(?:最终|推荐)[^\n]*中位数/,
      /第一批[^\n]*(?:单项|各玩法)[^\n]*(?:最优|最佳)[^\n]*中性/,
    ]],
    ['English', en, [
      /first batch[^\n]*20[^\n]*neutral/i,
      /neutral[^\n]*(?:position|slot)[^\n]*medians/i,
      /Boss[^\n]*Underground[^\n]*Tower[^\n]*League[^\n]*(?:excluded|does not)/i,
      /two[^\n]*independent[^\n]*(?:previous|published)[^\n]*neutral/i,
      /(?:each|both)[^\n]*improv[^\n]*0\.25/i,
      /(?:lock|final)[^\n]*(?:pair|taste)[^\n]*medians/i,
      /first batch[^\n]*(?:mode|per-mode)[^\n]*(?:best|optimal)[^\n]*neutral/i,
    ]],
  ]) {
    for (const pattern of patterns) assert.match(text, pattern, `${label}: missing ${pattern}`);
  }
});

test('README summarizes the graduation model and both Arceus bonuses in both languages', () => {
  const readme = read('README.md');
  const zh = sectionBetween(readme, '## 简体中文', '## English');
  const en = sectionBetween(readme, '## English', null);
  assert.match(zh, /阿尔宙斯[^\n]*闪光[^\n]*收集[^\n]*1\.2/);
  assert.match(en, /Arceus[^\n]*Shiny[^\n]*collection[^\n]*1\.2/);
  assert.match(zh, /Boss[^\n]*地下[^\n]*队伍[^\n]*竞技塔[^\n]*联盟/);
  assert.match(en, /Boss[^\n]*Underground[^\n]*team[^\n]*Tower[^\n]*League/i);
  assert.match(zh, /联盟[^\n]*(?:不参与|退出)[^\n]*通用口味/);
  assert.match(en, /League[^\n]*(?:excluded|does not)[^\n]*general taste/i);
});

test('scoring guide distinguishes general paralysis from boss PARA_BLOCK in both languages', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);
  const zhBosses = sectionBetween(zh, '### Bosses', '### Underground');
  const enBosses = sectionBetween(en, '### Bosses', '### Underground');

  for (const [label, section] of [['Chinese', zhBosses], ['English', enBosses]]) {
    assert.match(section, /BOSS_STATUS\.PARA_BLOCK\s*=\s*0\.2/, `${label}: missing current-client boss PARA_BLOCK`);
    assert.match(
      section,
      /(?:20%[^。.\n]{0,80}(?:counter|反击)|(?:counter|反击)[^。.\n]{0,80}20%)/i,
      `${label}: missing 20% boss counter block explanation`,
    );
    assert.match(section, /FULL_PARA_CHANCE(?:\s*=\s*0\.25)?/, `${label}: missing general full-paralysis constant`);
    assert.match(section, /25%/, `${label}: missing general 25% paralysis skip`);
    assert.match(section, /3\s*(?:回合|turns?)/i, `${label}: missing three-turn general paralysis duration`);
    assert.match(section, /STATUS_RESIST/, `${label}: missing repeated-status resistance constant`);
    assert.match(section, /BOSS_STATUS\.FADE/, `${label}: missing boss status fade constant`);
  }

  assert.match(
    zhBosses,
    /(?:重复施加的|重复的)睡眠、冰冻或麻痹[\s\S]{0,80}(?:STATUS_RESIST|BOSS_STATUS\.FADE)/,
    'Chinese: repeat resistance must apply to sleep/freeze/paralysis',
  );
  assert.match(
    enBosses,
    /(?:repeated|repeat)\s+sleep,\s*freeze,\s*(?:or|and)\s*paralysis[\s\S]{0,100}(?:STATUS_RESIST|BOSS_STATUS\.FADE)/i,
    'English: repeat resistance must apply to sleep/freeze/paralysis',
  );
  assert.match(zhBosses, /(?:不使用|不是|而非|不按)\s*25%/, 'Chinese: boss counter block must not use the general 25% chance');
  assert.match(
    enBosses,
    /(?:not|rather than|instead of)\s+(?:a\s+)?25%|does not use 25%/i,
    'English: boss counter block must not use the general 25% chance',
  );
});

test('scoring guide documents Unown, Ditto, and Porygon opponent exclusions in both languages', () => {
  const scoring = read('docs/scoring.md');
  const zh = sectionBetween(scoring, '## 简体中文', '## English');
  const en = sectionBetween(scoring, '## English', null);

  for (const [label, section] of [['Chinese', zh], ['English', en]]) {
    assert.match(section, /20101[–-]20127/, `${label}: missing runtime Unown form range`);
    assert.match(section, /Unown|未知图腾/, `${label}: missing Unown exclusion`);
    assert.match(section, /base Unown|基础未知图腾/i, `${label}: missing retained base Unown`);
    assert.match(section, /Ditto|百变怪/, `${label}: missing Ditto exclusion`);
    assert.match(section, /opponent pools exclude[^.]*Ditto|百变怪[^。]*对手池之外/i, `${label}: missing Ditto opponent exclusion`);
    assert.match(section, /137\s*(?:->|→)\s*233/, `${label}: missing raw Porygon evolution graph`);
    assert.match(section, /Porygon|多边兽/, `${label}: missing Porygon opponent exclusion`);
  }
});

test('update workflow is manual, pinned to Node 22, and gates commits on verification', () => {
  const workflow = read('.github/workflows/update-data.yml');

  const onBlock = topLevelBlock(workflow, 'on');
  const triggers = [...onBlock.matchAll(/^\s{2}([A-Za-z_][\w-]*):/gm)].map((match) => match[1]);
  assert.deepEqual(triggers, ['workflow_dispatch'], 'workflow must only support manual dispatch');
  assert.doesNotMatch(workflow, /^\s*schedule:/m, 'workflow must not run on a schedule');
  assert.doesNotMatch(workflow, /\bcron\s*:/i, 'workflow must not define a cron schedule');

  const permissions = topLevelBlock(workflow, 'permissions');
  assert.match(permissions, /^\s{2}contents:\s*write\s*$/m, 'workflow needs contents: write');

  assert.match(workflow, /uses:\s*actions\/checkout@/, 'missing checkout step');
  assert.match(workflow, /uses:\s*actions\/setup-node@/, 'missing setup-node step');
  assert.match(workflow, /node-version:\s*['"]?22(?:\.x)?['"]?/, 'workflow must use Node 22');

  const order = [
    ['checkout', commandPosition(workflow, /uses:\s*actions\/checkout@/, 'checkout')],
    ['setup-node', commandPosition(workflow, /uses:\s*actions\/setup-node@/, 'setup-node')],
    ['fetch', commandPosition(workflow, /node\s+scripts\/fetch-game\.cjs/, 'fetch')],
    ['update', commandPosition(workflow, /node\s+--expose-internals\s+scripts\/update\.cjs/, 'update')],
    ['test', commandPosition(workflow, /\bnpm test\b/, 'npm test')],
    ['check', commandPosition(workflow, /node\s+--expose-internals\s+scripts\/check\.cjs/, 'check')],
    ['commit', commandPosition(workflow, /\bgit commit\b/, 'commit')],
  ];
  for (let index = 1; index < order.length; index += 1) {
    assert.ok(order[index][1] > order[index - 1][1], `${order[index][0]} must run after ${order[index - 1][0]}`);
  }
});

test('the data update bumps, commits, and publishes only after the inputs change', () => {
  const workflow = read('.github/workflows/update-data.yml');

  const addCommands = [...workflow.matchAll(/^\s*(git add\b[^\n]*)$/gm)].map((match) => match[1].trim());
  assert.deepEqual(addCommands, [
    'git add -- package.json lib/published-tastes.json docs/scores.js docs/scores docs/matchups docs/locales',
  ]);
  assert.doesNotMatch(workflow, /\bgit add\s+(?:-A|--all|\.)\b/, 'workflow must not stage the whole repository');
  assert.match(workflow, /inputs\.bundle\.sha256 !== meta\.clientSha/);
  assert.match(workflow, /Object\.entries\(inputs\.packs \|\| \{\}\)\.some/);
  assert.match(workflow, /meta\.packs/);
  assert.match(workflow, /run: npm version patch --no-git-tag-version/);
  assert.match(workflow, /if: steps\.inputs\.outputs\.changed == 'true'/);
  assert.match(workflow, /uses: \.\/\.github\/workflows\/deploy-pages\.yml/);
  assert.match(workflow, /revision: \$\{\{ needs\.update-data\.outputs\.revision \}\}/);
  assert.match(workflow, /git commit -m ["']data: update from game bundle["']/, 'missing data update commit message');
  assert.match(workflow, /\bgit push\b/, 'workflow must push updated data');
});

test('the Pages artifact identifies the checked-out commit and versions its direct assets', () => {
  const { stampPage } = require('../scripts/stamp-pages.cjs');
  const html = read('docs/index.html');
  const hash = 'abcd1234'.repeat(5);
  const stamped = stampPage(html, hash);
  assert.match(stamped, new RegExp('<meta name="site-commit" content="' + hash + '">'));
  assert.equal(stamped.match(/scores\.js\?v=abcd1234/g)?.length, 2);
  assert.match(stamped, /src="app\.js\?v=abcd1234"/);
  assert.match(stamped, /src="raids\.js\?v=abcd1234"/);
  assert.throws(() => stampPage(html, 'abcd1234'), /full Git commit SHA/);
  assert.throws(() => stampPage(stamped, hash), /empty site-commit meta tag/);
  const workflow = read('.github/workflows/deploy-pages.yml');
  assert.match(workflow, /branches:\s*\[main\]/);
  assert.match(workflow, /stamp-pages\.cjs docs\/index\.html "\$\(git rev-parse HEAD\)"/);
  assert.match(workflow, /actions\/deploy-pages@/);
});

test('README documents commands, live URL, and architecture without save integration claims', () => {
  const readme = read('README.md');

  assert.ok(readme.includes('简体中文'), 'README is missing Chinese section');
  assert.ok(readme.includes('English'), 'README is missing English section');
  assert.match(readme, /https:\/\/wddvictor\.github\.io\/pokecatch-scorer\//);

  for (const command of [
    'node scripts/serve.cjs',
    'npm run update',
    'node --expose-internals scripts/update.cjs',
    '--fetch',
    'npm test',
    'node --expose-internals scripts/check.cjs',
  ]) {
    assert.ok(readme.includes(command), `README is missing command: ${command}`);
  }

  for (const detail of [
    'pokecatch-online.pages.dev/boot.js',
    'dev/local/',
    'main',
    '/docs',
    'zh-Hans',
  ]) {
    assert.ok(readme.includes(detail), `README is missing detail: ${detail}`);
  }

  assert.match(readme, /不读取存档|does not read saves/i, 'README is missing no-save disclaimer');
  assertNoSaveIntegrationClaim(readme);
});

test('README documents optional GoatCounter analytics in both languages', () => {
  const readme = read('README.md');
  const enIndex = readme.indexOf('## English');
  assert.notEqual(enIndex, -1, 'README is missing English section');
  const zh = readme.slice(0, enIndex);
  const en = readme.slice(enIndex);

  for (const [label, section] of [['Chinese', zh], ['English', en]]) {
    assert.match(section, /GoatCounter/, `${label}: missing GoatCounter note`);
    assert.match(section, /analytics\.js/, `${label}: missing analytics loader note`);
    assert.match(section, /goatcounter-site/, `${label}: missing metadata key`);
  }
});

test('documentation points to generated metadata instead of hard-coding build or dataset snapshots', () => {
  for (const doc of ['README.md', 'docs/scoring.md']) {
    const text = read(doc);
    assert.match(text, /window\.SCORES\.meta/, `${doc} must point to window.SCORES.meta`);
    assert.match(text, /header|页头/i, `${doc} must point to the header for build metadata`);
    assert.doesNotMatch(text, /\b[0-9a-f]{8,64}\b/i, `${doc} must not hard-code a client hash`);
    assert.doesNotMatch(text, /\b20\d{2}-\d{2}-\d{2}\b/, `${doc} must not hard-code a build date`);
    assert.doesNotMatch(text, /(?<![.\d])\d+\.\d+\.\d+(?![.\d])/, `${doc} must not hard-code a version`);
    assert.doesNotMatch(text, /\b(?:878|670|68|331|31)\b/, `${doc} must not hard-code dataset snapshot counts`);
  }
});

test('documentation links and referenced static files exist', () => {
  for (const doc of ['README.md', 'docs/scoring.md']) {
    const source = read(doc);
    const base = path.dirname(path.join(root, doc));
    for (const target of markdownTargets(source)) {
      if (isExternalReference(target)) continue;
      const clean = target.split('#')[0].split('?')[0];
      if (!clean) continue;
      assert.ok(
        fs.existsSync(path.resolve(base, clean)),
        `${doc} links to missing file: ${target}`,
      );
    }
  }

  const html = read('docs/index.html');
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const target = match[1].trim();
    if (!target || isExternalReference(target)) continue;
    const clean = target.split('#')[0].split('?')[0];
    if (!clean) continue;
    assert.ok(
      fs.existsSync(path.resolve(root, 'docs', clean)),
      `docs/index.html references missing file: ${target}`,
    );
  }

  for (const file of [
    'docs/index.html',
    'docs/scoring.md',
    'docs/scores.js',
    'scripts/serve.cjs',
    'scripts/fetch-game.cjs',
    'scripts/update.cjs',
    'scripts/check.cjs',
    '.github/workflows/update-data.yml',
  ]) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing referenced file: ${file}`);
  }
});

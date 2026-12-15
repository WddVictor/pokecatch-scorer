const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const skillsRoot = path.join(root, '.agents', 'skills');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  assert.ok(match, 'SKILL.md is missing YAML frontmatter');
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([a-z][a-z0-9-]*):\s*(.+)$/.exec(line);
    if (field) fields[field[1]] = field[2].trim();
  }
  return fields;
}

test('project skills have matching folder names and valid frontmatter', () => {
  const expected = [
    'refresh-pokecatch-scores',
    'update-scoring-rules',
    'maintain-scorer-site',
  ];

  for (const name of expected) {
    const dir = path.join(skillsRoot, name);
    assert.ok(fs.existsSync(dir), `missing skill directory: ${name}`);
    const text = read(path.join('.agents', 'skills', name, 'SKILL.md'));
    const frontmatter = parseFrontmatter(text);
    assert.equal(frontmatter.name, name, `${name}: frontmatter name must match folder`);
    assert.match(frontmatter.description || '', /^Use when\b/, `${name}: description must start with "Use when"`);
    assert.doesNotMatch(text, /\b(?:TODO|TBD)\b/, `${name}: unfinished placeholder found`);
  }
});

test('refresh-pokecatch-scores includes its read-only live check script', () => {
  const scriptPath = '.agents/skills/refresh-pokecatch-scores/scripts/check-live.mjs';
  const source = read(scriptPath);

  assert.match(source, /docs['"],\s*['"]scores\.js/);
  assert.match(source, /boot\.js|BOOT_URL/);
  assert.doesNotMatch(source, /writeFile|writeFileSync|mkdir|rename/);
});

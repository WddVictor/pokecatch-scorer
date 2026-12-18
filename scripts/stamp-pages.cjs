const fs = require('node:fs');

const COMMIT_META = '<meta name="site-commit" content="">';
const SITE_ASSET = /((?:src|href)="(?:styles\.css|scores\.js|state\.js|i18n\.js|raids\.js|app\.js|analytics\.js))(?:\?v=[^"]*)?"/g;

function stampPage(html, commit) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Expected a full Git commit SHA');
  if (html.split(COMMIT_META).length !== 2) throw new Error('Expected one empty site-commit meta tag');
  return html.replace(COMMIT_META, '<meta name="site-commit" content="' + commit + '">')
    .replace(SITE_ASSET, '$1?v=' + commit.slice(0, 8) + '"');
}

if (require.main === module) {
  const [file, commit] = process.argv.slice(2);
  fs.writeFileSync(file, stampPage(fs.readFileSync(file, 'utf8'), commit));
}

module.exports = { stampPage };

# PokeCatch Scorer

**Live site / 在线站点:** <https://wddvictor.github.io/pokecatch-scorer/>

## 简体中文

PokeCatch Scorer 是一个公开的双语 PokeCatch 静态评分站，独立于浏览器扩展。它按玩法、稀有度、属性、地区和搜索条件展示宝可梦榜单，不读取存档、不登录、不依赖后端。

### 架构

- Node.js 22 脚本下载公开游戏客户端与简体中文、英文语言包，只解析声明式字面量，离线计算 0–200 评分并生成 `docs/scores.js`。
- `docs/` 下的纯 HTML/CSS/JS 页面直接读取 `docs/scores.js`，不需要构建步骤或运行时依赖，并通过 GitHub Pages 从 `main` 分支的 `/docs` 目录发布。
- 评分说明见 `docs/scoring.md`。

### 命令

```bash
# 本地预览静态站点（静态界面完成后可用）
node scripts/serve.cjs

# 下载并更新数据，生成 docs/scores.js
npm run update

# 仅下载公开客户端与语言包
npm run fetch

# 运行测试
npm test

# 检查生成数据是否与当前输入一致
npm run check
```

### 数据来源

输入来自 PokeCatch 公开静态资源：`https://pokecatch-online.pages.dev/boot.js` 指向的当前客户端 bundle，以及官方 `zh-Hans` 和 `en` 语言包。原始客户端与语言包只保存在被 gitignore 的 `dev/local/`，仓库仅提交派生后的站点数据。本项目不复用参考站源码或生成数据。

## English

PokeCatch Scorer is a public, bilingual static PokeCatch scoring site, independent of the browser extension. It ranks Pokémon by mode, rarity, type, region, and search filters without reading saves, signing in, or relying on a backend.

### Architecture

- Node.js 22 scripts download the public game client and Simplified Chinese / English language packs, parse declarative literals only, compute scores offline on a 0–200 scale, and emit `docs/scores.js`.
- The dependency-free HTML/CSS/JS site under `docs/` loads `docs/scores.js` directly. No build step is required, and GitHub Pages publishes `main` from `/docs`.
- See `docs/scoring.md` for the scoring overview.

### Commands

```bash
# Preview the static site locally (available once the static UI lands)
node scripts/serve.cjs

# Fetch and regenerate docs/scores.js
npm run update

# Fetch only the public client and language packs
npm run fetch

# Run the test suite
npm test

# Verify generated data matches the current inputs
npm run check
```

### Data provenance

Inputs come from PokeCatch's public static assets: the current client bundle referenced by `https://pokecatch-online.pages.dev/boot.js` and the official `zh-Hans` and `en` language packs. Raw client and language-pack files stay in the gitignored `dev/local/` directory; only derived site data is committed. This project does not reuse reference-site source code or generated data.

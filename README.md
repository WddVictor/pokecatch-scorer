# PokeCatch Scorer

**Live site / 在线站点:** <https://wddvictor.github.io/pokecatch-scorer/>

## 简体中文

PokeCatch Scorer 是一个公开、简体中文/繁体中文/英文三语、纯静态的 PokeCatch 评分站，独立于浏览器扩展。它使用 0–200 相对评分展示五个页签：Overall（总览）、Bosses（Boss 战）、Underground（地下）、Tower（竞技塔）和 League（联盟）。每个页签都提供宝可梦排名与公式拆解，并支持当前语言名称/图鉴编号搜索、18 种属性、4 个稀有度、Mega 形态开关（默认开启）、地区筛选（Bosses/League）、Overall 模式勾选、可分享的 URL hash、深/浅主题和详情弹窗。

站点主体是纯静态的：首屏加载 `docs/scores.js` 中的满配汇总分和榜单数据，同时请求当前语言的界面词典与名称。玩法分栏从 `docs/scores/` 加载，种族值、可用招式和对局明细在打开详情时按需加载。站点不需要构建步骤或运行时依赖，由 GitHub Pages 从 `main` 分支的 `/docs` 目录发布。它不读取存档、不登录、不接账号，评分不依赖后端或游戏 API，也不提供盒子联动或云同步；对局分在离线预计算，页面按当前玩法和地区汇总。站名旁的「今日速览」优先显示市场和天气预告，下方分两列展示六个地区的闪团，末行显示传说 Mega。打开速览时，浏览器按巴黎日期获取并缓存游戏公开的每日数据。传说 Mega 在巴黎时间周二显示当天场次，结束后显示服务器公布的下一期和设备时区下的开场时间。天气 Mega 按客户端规则在本地计算，外层显示下一批，点击或悬停「更多」箭头可查看当前及未来 24 小时内全部批次、地区、章节和具体路线，时间按设备时区显示。同一小时内昼夜切换使阵容变化时，按实际起止时间分段。「市场火爆 2.5×」按设备本地时间列出进行中和未来 24 小时内开始的所有异色交换加速时段，每到整点自动更新。关闭宝可梦详情即可回到速览。天气预告包含自然降雨触发的超级呆壳兽和超级巨牙鲨，以及自然降雪触发的超级冰鬼护。实际遭遇受通关进度和同章游走宝可梦影响。雾莲果可延长章节超级团体战。每日文件加载失败可重试，不影响天气、市场预告或排名。可选接入的 GoatCounter 仅用于统计访问量，详见下方“访问统计”。

### 评分与构建元数据

新版 Boss 战和地下比较队伍换人前后的贡献，竞技塔用单只连续作战的效率，联盟用单只通关次数与回合数。地下按所选生态等权平均，清空选择时使用全部生态。分享链接示例 `#tab=biomes&biome=flooded,volcanic`。

所有榜单统一按满配计算。竞技塔采用第 200 层的对手强度，总览和口味推荐同步使用这一层的分数。每个形态使用 R5 和推荐口味，可获得闪光的形态（含传说宝可梦）另享地区闪光图鉴满进度加成，六项能力各 +20%。阿尔宙斯的闪光图鉴加成和 18 种形态全 R5 的收集加成相乘，倍率为 1.2 × 1.2。所有模拟对手按非闪光计算。

排名卡片用绿色 ▲ 表示喜欢的口味，用红色 ▼ 表示讨厌的口味，对应能力分别提升和降低 20%。新版第一批比较 20 组口味和中性对照，通用推荐兼顾 Boss 战、地下和竞技塔，联盟不参与通用口味的选择。旧配方是否更换还需通过两批独立复核。各玩法专项最优来自第一批，仅供参考。阿尔宙斯只占一个排名，其他石板形态仍可在详情中查看。

打开详情，先在「概览」比较口味收益和能力值。「招式与属性」提供招式表和可展开的属性克制表。在「对局表现」中点选 Boss，可在「Boss 复盘」查看预计输出、承伤和状态作用。点选生态或训练家可查看「评分明细」。展开「计算说明」可查看公式。

从总览打开详情时，「对局表现」按 Boss 战、地下、竞技塔和联盟分组展示。点选 Boss、生态或训练家可直接查看对应评分明细，再用「返回总览明细」查看各玩法的加权计算。

首页会同时请求满配汇总分和当前语言包。首屏绘制后，支持预取的浏览器会在空闲时逐个缓存尚未请求的评分包，不预取详情。开启流量节省或使用 2G 连接时继续按需加载。

- 所有分数都由当前公开游戏客户端离线计算。脚本从 `https://pokecatch-online.pages.dev/boot.js` 解析当前入口，下载公开客户端 bundle 与 `en`、`zh-Hans`、`zh-Hant` 三个语言包，主榜读取声明式字面量。队伍预测另在构建时核对完整 SHA-256，离线运行已审核的客户端模块。网页只加载预测结果。
- 原始客户端与语言包只缓存在被 `.gitignore` 忽略的 `dev/local/`，仓库提交生成的 `docs/scores.js`、`docs/scores/`、`docs/matchups/` 和 `docs/locales/*.names.js`；各语言的界面词典位于 `docs/locales/*.ui.js`。完整评分口径见 [docs/scoring.md](docs/scoring.md)。
- `docs/scores.js` 的 `window.SCORES.meta` 是构建元数据的来源，记录站点版本、构建日期、客户端版本、客户端 bundle 的完整 SHA-256，以及 `packs` 中全部语言包的 SHA-256。页头显示站点版本、构建日期、客户端版本和客户端 SHA 的前 8 位，悬停可查看完整 SHA。实际数值以页头和 `window.SCORES.meta` 为准，本文不复制会随更新变化的日期、版本或哈希；数据规模同样以 `docs/scores.js` 的生成内容和页面副标题为准。

开发研究见 [评分公式与战斗效率试算](dev/battle-efficiency/README.md) 和 [Boss 六人战与睡眠对照实验](dev/battle-efficiency/boss-study.md)。实验结果仅供验证。

### 自定义队伍预测

在 Boss、地下和联盟页选择目标，即可比较两套预设。在本地可以用自己的假设批量试算，不读取存档或实际 Box。先运行 `npm run fetch`，再运行下面的命令。已有匹配的客户端缓存时可以直接离线运行。

```sh
npm run --silent forecast -- examples/scenarios.json
```

复制[示例文件](examples/scenarios.json)，在顶层 `box` 填一次可用形态 ID，再用 `scenarios` 列出想测试的对手和培养条件。每个场景都可以覆盖公共设置，不需要账号信息。同一形态有多个个体时，队伍用 `"@1"`、`"@2"` 等引用它们在候选列表中的位置，从 1 开始。可以用 `{"id":589,"level":100,"rank":4,"shiny":true,"taste":{"up":"atk","down":"spa"}}` 覆盖个体配置。默认 100 级、R5、非闪光、中性口味。`rank`、`shiny` 也可设在场景上。口味从 `atk def spa spd spe` 中选两个不同值，喜欢项拉满。`fullDex` 设为 true 时计入完整闪光图鉴，否则依据输入的闪光个体计算。`allPlates` 为 R5 阿尔宙斯补齐收集加成。

- `boss` 指定精英五阶区域 `zone`，例如超梦为 `150`。
- `depth` 指定生态 `theme`，可用 `from` 改起始层，默认第 100 层。
- `league` 指定精英五阶联盟地区 `region`。
- 省略 `team` 时由客户端搜索队伍。给出按出场顺序排列的形态 ID 可直接复测，地下三只，其他玩法六只。命令只向标准输出写 JSON，不会刷新网站。

首次遇到新客户端，构建会在执行预测模块前停止。核对 `scripts/client-forecast.cjs` 的模块范围、导出名、预测接口和样本，确认后再更新允许的哈希。客户端在同速时使用随机排序，建议用相同 Node.js 引擎复测。

### 本地预览、更新与检查

首次更新会离线模拟完整候选名单、20 组口味和中性对照，并做两批独立复核。计算量较大。可用 `SCORER_PROGRESS=1 npm run update` 查看进度。按客户端输入、评分代码、样本和 Node.js 引擎版本区分的缓存保存在 `dev/local/graduation-cache/`。中断后可重新运行，校验失败的样本会重新计算。删除这个目录可强制重算。

需要 Node.js 22+。项目没有第三方依赖，无需 `npm install`。以下命令均在仓库根目录执行：

```bash
# 本地静态预览，默认 http://127.0.0.1:4173
node scripts/serve.cjs

# 只下载当前公开客户端与 en / zh-Hans / zh-Hant 语言包到 dev/local/
node scripts/fetch-game.cjs
# 等价命令：npm run fetch

# 先下载再重新评分并生成榜单和对局明细
npm run update -- --fetch
node --expose-internals scripts/update.cjs --fetch

# 使用已缓存的 dev/local/ 输入重新生成榜单和对局明细
npm run update
node --expose-internals scripts/update.cjs

# 运行全部测试
npm test

# 检查 docs/scores.js 与当前输入一致；缺少 dev/local/ 时退回结构校验
node --expose-internals scripts/check.cjs
# 等价命令：npm run check
```

`docs/index.html` 也可以直接通过 `file://` 打开；需要刷新生成数据时，请重新运行 update 命令。

### 访问统计

站点可选接入 [GoatCounter](https://www.goatcounter.com/) 记录页面访问量。先在 GoatCounter 注册站点并取得账户名，再把账户名填入 `docs/index.html` 的 `<meta name="goatcounter-site" content="...">`；`docs/analytics.js` 会在公开的 `http(s)` 页面中异步加载 `https://gc.zgo.at/count.js`，向 `https://<账户名>.goatcounter.com/count` 上报页面访问。留空时、通过 `file://` 打开或在本机 `localhost`/`127.0.0.1` 预览时不会加载统计脚本；被广告拦截器或网络问题阻断时也不影响站点。统计只用于访问量记录，不参与评分，也不写入 `docs/scores.js`。

### 仓库结构

```text
docs/                       # 可直接发布的纯静态站点（GitHub Pages: main /docs）
  index.html / styles.css / app.js / state.js / i18n.js / icon.svg
  analytics.js              # 可选 GoatCounter 统计加载器（默认关闭）
  scores.js                 # 满配汇总分、图鉴与分包索引
  scores/                   # 队伍预测、玩法分栏、形态详情与招式表
  locales/                  # 简体中文、繁体中文与英文界面词典（*.ui.js）与生成的名称资源（*.names.js）
  matchups/                 # 按玩法拆分的对局明细
  scoring.md                # 中英文评分说明
scripts/
  fetch-game.cjs            # 下载公开客户端 bundle 与语言包
  forecasts.cjs / client-forecast.cjs  # 虚拟阵容、离线选队和复测
  update.cjs                # 下载（可选）、校验、评分并导出榜单和对局明细
  check.cjs                 # 检查生成数据新鲜度与静态文件完整性
  serve.cjs                 # 本地静态预览服务器
  score.cjs / export.cjs / validate.cjs
lib/                        # 客户端字面量解析、各模式评分、规则与校验
tests/                      # node:test 单元、数据、站点与文档测试
.agents/skills/             # 项目专用 Codex skills
.github/workflows/
  update-data.yml           # 手动触发的数据更新工作流
dev/local/                  # gitignored 原始输入，永不提交
```

### 仓库内 Skills

`.agents/skills/` 提供三个项目专用 skill：

- `refresh-pokecatch-scores`：对比线上客户端与 `docs/scores.js`，重新生成并验证数据。
- `update-scoring-rules`：修改评分公式、归一化、对手池或战斗模拟时的流程与不变量。
- `maintain-scorer-site`：修改静态站点、三语文案、hash 筛选、主题或 Pages 部署时的约束与验证。

### GitHub Pages 与手动更新

- [deploy-pages.yml](.github/workflows/deploy-pages.yml) 在 `main` 的站点变更推送后发布 `docs/`。发布流程把实际提交的短 SHA 放在页头末尾，悬停可查看完整提交 SHA。
- 提升站点版本后，首次运行 `npm run update` 会从线上站点的 `scores.js` 读取上一版口味，按形态 ID 保存到 `lib/published-tastes.json`。请将快照和评分数据一起提交。同版本重建和检查都复用本地快照。离线准备新版本时，可用 `npm run update -- --published-revision <SHA>` 从本地 Git 历史读取上次发布的评分。请使用线上页头悬停显示的完整部署 SHA。
- 数据更新是手动的，不设定时任务。可以在本地运行 `npm run update`、检查 diff 后提交，也可以在 GitHub Actions 中手动触发 [update-data.yml](.github/workflows/update-data.yml)（仅 `workflow_dispatch`）。
- 客户端或语言包有变化时，数据更新工作流先提升补丁版本，再生成、验证并推送数据，最后发布该提交。版本规则见 [AGENTS.md](AGENTS.md)。

### 限制

- 网站不读取存档或实际盒子，也不提供账号、登录、云同步或扩展联动。
- 榜单用当前客户端常量估算战斗表现。满配榜模拟 R5、一个拉满的喜欢口味和一个讨厌口味。性格、好友加成、玩家操作和单场随机结果在模型范围之外。
- 游戏客户端更新后，属性、招式、Boss、生态、竞技塔层或联盟数据可能改变，分数和排名也会随之变化。请用页头的构建日期、客户端版本和客户端 SHA 对齐比较版本。
- 榜单只覆盖当前客户端提供的数据；某个地区在某个模式没有对应数据时，该模式不包含该地区。界面与游戏内名称支持简体中文、繁体中文与英文，并按当前语言按需加载。

## English

PokeCatch Scorer is a public, trilingual (Simplified Chinese, Traditional Chinese, and English), pure-static PokeCatch scoring site, independent of the browser extension. It ranks Pokémon across five tabs — Overall, Bosses, Underground, Tower, and League — with score formula breakdowns on every tab. It supports current-language name and Pokédex number search, 18 types, 4 rarities, an on-by-default Mega form toggle, region filters (Bosses/League), Overall mode toggles, shareable URL hashes, dark/light themes, and a detail dialog.

The static site loads max-build mode averages and ranking data from `docs/scores.js` in parallel with the active language's UI dictionary and names. Per-opponent grades load from `docs/scores/`. Base stats, available moves, and matchup details load on demand when a detail dialog opens. GitHub Pages serves `/docs` from `main` with no build step or runtime dependencies. It does not read saves, sign in, connect an account, require a backend or game API for scoring, or provide box integration or cloud sync; matchup grades are precomputed and the page aggregates them for the selected mode and region. Daily overview next to the site title shows market and weather forecasts first, followed by six shiny raids in two columns and the legendary Mega. Opening it fetches and caches the public daily data for the Paris date. On Tuesdays in Paris it shows that day’s legendary event. Afterward it shows the next announced event and its start time in the device time zone. Weather Mega raids are calculated locally; the overview shows the next group, and the More arrow opens a popover with every group within the next 24 hours in device time, with region, map number and chapter name. Market rush 2.5× lists all active and upcoming hours of faster shiny trades over the next 24 hours in device time. The list updates on the hour. Closing Pokémon details returns to the overview. Natural rain can also trigger Mega Slowbro and Mega Sharpedo, and natural snow can trigger Mega Glalie. Forecasts show the chapter and exact route in the viewer’s time zone. Slots split when a local day or night transition changes the lineup. Story progress and roaming Pokémon in the same chapter affect availability. Rowap Berries can extend chapter Mega raids. A failed request can be retried without affecting the weather or market forecasts or rankings. Optional GoatCounter analytics only records page views; see Analytics below.

### Scoring and build metadata

The redesigned Bosses and Underground scores compare team performance before and after a substitution. Tower uses solo endurance efficiency and League uses solo clears per round. Underground averages the selected biomes equally, with an empty selection using all biomes. A share link can use `#tab=biomes&biome=flooded,volcanic`.

All rankings use max builds with R5 and the recommended tastes. Tower scores use floor 200 for rankings, Overall scores and taste recommendations. Eligible forms, including Legendaries, also receive +20% to all six stats from a complete regional Shiny Dex. Arceus combines the Shiny Dex bonus and the collection bonus for all 18 forms at R5, for a multiplier of 1.2 × 1.2. All simulated opponents use non-Shiny stats.

Ranking cards mark liked flavors with a green ▲ and disliked flavors with a red ▼, raising the liked stat by 20% and lowering the disliked stat by 20%. The redesign evaluates 20 pairs and a neutral control in the first batch. Its general recommendation balances Bosses, Underground and Tower. League is excluded from general taste selection. Replacing a previous pair also requires verification on two independent batches. Each mode's first-batch optimum is informational. Arceus occupies one ranking position, with other plate forms accessible in details.

Details open on Overview with taste gains and stat previews. Moves & types contains the learnset and an expandable type chart. Select a boss under Matchups to see estimated damage dealt, damage taken and status effects in Boss recap. Biome and trainer breakdowns open under Scores. Expand “How scoring works” to see the formulas.

Matchups opened from Overall includes a section for Bosses, Underground, Tower, and League. Select a boss, biome, or trainer to open its score breakdown. Use “Back to Overall breakdown” to see the weighted calculation.

The home page requests the max-build summary alongside the active locale. After the first rankings paint, browsers that support prefetch cache the remaining scoring files one at a time. They do not prefetch detail files. Data Saver and 2G connections keep on-demand loading.

- All scores are computed offline from the current public game client. The scripts read the current entry point from `https://pokecatch-online.pages.dev/boot.js`, download the public client bundle and the `en`, `zh-Hans`, and `zh-Hant` language packs, and parse declarative literals for the rankings. The team forecast builder verifies the complete SHA-256 digest before running reviewed client modules offline. Only derived predictions reach the page.
- Raw client and language-pack inputs stay cached in the gitignored `dev/local/` directory. The repository tracks generated data in `docs/scores.js`, `docs/scores/`, `docs/matchups/`, and `docs/locales/*.names.js`. Hand-authored UI dictionaries live in `docs/locales/*.ui.js`. See [docs/scoring.md](docs/scoring.md) for the complete scoring guide.
- `window.SCORES.meta` in `docs/scores.js` is the source of build metadata: site version, build date, client version, full client bundle SHA-256, and the `packs` map of language-pack SHA-256 values. The header displays the site version, build date, client version, and the first 8 characters of the client SHA (hover for the full value). Read the page header and `window.SCORES.meta` for current values; these docs intentionally avoid copying update-sensitive dates, versions, or hashes. Dataset counts likewise come from the generated `docs/scores.js` payload and the page subtitles.

The [battle efficiency study](dev/battle-efficiency/README.md) and [six-member Boss and sleep experiments](dev/battle-efficiency/boss-study.md) include offline replay instructions in Chinese. Their results are for validation.

### Custom team predictions

Select a target on Bosses, Underground or League to compare both presets. To test hypothetical rosters without reading a save, run `npm run fetch` once and use the matching cached client offline.

```sh
npm run --silent forecast -- examples/scenarios.json
```

Copy the [examples](examples/scenarios.json), list available form IDs once in `box` and put matchups in `scenarios`. Each scenario can override shared defaults without any account data. When a form occurs more than once, use one-based positions such as `"@1"` and `"@2"` in the team to refer to specific members. An entry such as `{"id":589,"level":100,"rank":4,"shiny":true,"taste":{"up":"atk","down":"spa"}}` overrides the level 100, R5, non-shiny, neutral defaults. Set `rank` and `shiny` on a scenario for shared defaults. Choose two distinct stats from `atk def spa spd spe` for the maxed liked and disliked flavors. Set `fullDex` for a complete Shiny Dex, otherwise only the specified shiny members count. Set `allPlates` for R5 Arceus with the collection bonus.

- Use `boss` with an Elite V `zone` such as `150` for Mewtwo.
- Use `depth` with a biome `theme` and optional starting floor `from`, defaulting to 100.
- Use `league` with an Elite V `region`.
- Omit `team` for client team search. Supply ordered form IDs for a fixed team of three Underground or six elsewhere. The command writes JSON to stdout and leaves the website unchanged.

An unknown client stops the build before prediction code runs. Review the module ranges, exports, forecast APIs and sample results in `scripts/client-forecast.cjs` before allowing a new digest. Use the same Node.js engine for reproducibility because the client resolves speed ties with a randomized sort.

### Local preview, updates, and checks

The first update simulates the full roster, 20 taste pairs, a neutral control and two independent validation batches. Use `SCORER_PROGRESS=1 npm run update` for progress. The local cache in `dev/local/graduation-cache/` is keyed by client data, scoring code, samples and the Node.js engine version. Rerun after an interruption to reuse verified samples. Delete this directory for a full recomputation.

Node.js 22+ is required. The project has no third-party dependencies, so no `npm install` is needed. Run commands from the repository root:

```bash
# Preview the static site locally at http://127.0.0.1:4173
node scripts/serve.cjs

# Download only the current public client and the en / zh-Hans / zh-Hant language packs into dev/local/
node scripts/fetch-game.cjs
# Equivalent: npm run fetch

# Download fresh inputs, then recompute rankings and matchup details
npm run update -- --fetch
node --expose-internals scripts/update.cjs --fetch

# Recompute rankings and matchup details from the cached dev/local/ inputs
npm run update
node --expose-internals scripts/update.cjs

# Run the full test suite
npm test

# Verify that docs/scores.js matches the current inputs (falls back to structural validation without dev/local/)
node --expose-internals scripts/check.cjs
# Equivalent: npm run check
```

`docs/index.html` also opens directly over `file://`. Re-run the update command whenever you want to refresh the generated data.

### Analytics

The site can optionally use [GoatCounter](https://www.goatcounter.com/) to record page views. Register a site with GoatCounter, then put its account name in the `<meta name="goatcounter-site" content="...">` tag in `docs/index.html`. On public `http(s)` pages, `docs/analytics.js` asynchronously loads `https://gc.zgo.at/count.js` and sends page views to `https://<account>.goatcounter.com/count`. When the value is empty, when opened via `file://`, or when previewed on `localhost` / `127.0.0.1`, the analytics script is not loaded; blocking it with an ad blocker or losing network access does not affect the site. Analytics is only used for page-view counts and never participates in scoring or writes to `docs/scores.js`.

### Repository structure

```text
docs/                       # Ready-to-publish static site (GitHub Pages: main /docs)
  index.html / styles.css / app.js / state.js / i18n.js / icon.svg
  analytics.js              # optional GoatCounter loader (disabled by default)
  scores.js                 # Max-build averages, Pokédex, and asset index
  scores/                   # Team predictions, per-opponent grades, form details, and moves
  locales/                  # Simplified Chinese, Traditional Chinese, and English UI dictionaries (*.ui.js) and generated name assets (*.names.js)
  matchups/                 # Generated matchup details by mode
  scoring.md                # Chinese/English scoring guide
scripts/
  fetch-game.cjs            # Download the public client bundle and language packs
  forecasts.cjs / client-forecast.cjs  # Offline team search and evaluation
  update.cjs                # Fetch (optional), validate, score, and export rankings and matchup details
  check.cjs                 # Check generated-data freshness and static file integrity
  serve.cjs                 # Local static preview server
  score.cjs / export.cjs / validate.cjs
lib/                        # Safe client-literal parsing, per-mode scoring, rules, and validation
tests/                      # node:test unit, data, site, and documentation tests
.agents/skills/             # Project-specific Codex skills
.github/workflows/
  update-data.yml           # Manual data update workflow
dev/local/                  # Gitignored raw inputs; never commit
```

### Repository skills

`.agents/skills/` provides three project-specific skills:

- `refresh-pokecatch-scores`: compare the live client with `docs/scores.js`, recompute, and verify generated data.
- `update-scoring-rules`: workflow and invariants for changing scoring formulas, normalization, opponent pools, or battle simulation.
- `maintain-scorer-site`: constraints and verification for the static UI, trilingual copy, hash filters, themes, and Pages deployment.

### GitHub Pages and manual updates

- [deploy-pages.yml](.github/workflows/deploy-pages.yml) publishes `docs/` after site changes reach `main`. The header ends with the deployed commit's short SHA. Hover over it for the full SHA.
- After a site version bump, the first `npm run update` reads the live site’s `scores.js` and pins the last published taste pairs by form ID in `lib/published-tastes.json`. Commit the snapshot with the generated scores. Rebuilds and checks for the same version reuse it offline. To prepare a new release offline, use `npm run update -- --published-revision <SHA>` with the full deployment SHA shown on hover in the live header. The commit must be available locally.
- Data updates are manual and unscheduled. Run `npm run update` locally and review the diff before committing, or manually trigger [update-data.yml](.github/workflows/update-data.yml) in GitHub Actions (`workflow_dispatch` only).
- When the client or a language pack changes, the data workflow bumps the patch version, generates and verifies the data, pushes the update, and publishes the resulting commit. See [AGENTS.md](AGENTS.md) for the release rules.

### Limitations

- The site does not read saves or player boxes and offers no account, login, cloud sync, or extension integration.
- Rankings estimate battle performance from current client constants. The max-build board uses R5, one maxed liked flavor, and one disliked flavor. Natures, friendship bonuses, player skill, and individual battle rolls are outside the model.
- Game updates can change types, moves, bosses, biomes, Tower floors, or League data, which changes scores and rankings. Compare builds only after matching the build date, client version, and client SHA shown in the header.
- Coverage depends on data present in the current client; a region without data for a mode is omitted from that mode. The UI and in-game names support Simplified Chinese, Traditional Chinese, and English, loaded on demand for the active language.

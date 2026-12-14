# PokeCatch Scorer Static Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish a public, bilingual, static PokeCatch scoring site at `https://wddvictor.github.io/pokecatch-scorer/`, recomputed from the current game client.

**Architecture:** Node 22 scripts fetch the public bundle and language packs, parse declarative data without executing the game, compute all rankings offline, and emit `docs/scores.js`. A dependency-free HTML/CSS/JS page reads it, keeps state in the URL hash, and deploys from `main` `/docs` via GitHub Pages.

**Tech Stack:** Node 22 (`node:test`, internal Acorn via `--expose-internals`), plain HTML/CSS/JS, GitHub Pages, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-14-pokecatch-scorer-site-design.md`

## Global Constraints

- Public repo `WddVictor/pokecatch-scorer` at `/Users/victor/Development/pokecatch-scorer`, branch `main`, Pages source `main` `/docs`.
- No runtime dependencies, backend, database, save/account/box integration, or game API calls.
- Raw client, language packs, saves, and login state stay in gitignored `dev/local/`; never commit them.
- `docs/scores.js` is a plain script (`window.SCORES = ...`) loaded after `file://` or on Pages.
- Every Node command importing Acorn internals uses `node --expose-internals`; tests run with `TZ=Asia/Shanghai`.
- Hash keys and mode keys match the reference: `tab`, `region`, `rarity`, `types`, `q`, `fields`; modes `bosses`, `biomes` (UI: Underground), `tower`, `league`, `chasm`.
- UI is Simplified Chinese + English; names come from official `zh-Hans`/`en` packs with raw-name fallback.
- Do not copy reference source, CSS, or generated data; implement independently from the game bundle and documented scoring rules.
- Final grades are finite 0–200; median = 100, twice median = 150, half median = 50.

## Review Focus

1. **Bundle drift:** changed client anchors/constants must fail the update and preserve the previous `docs/scores.js`.
2. **Zero/immune matchups:** normalization and pool aggregation must never emit `NaN`, negatives, or invalid round/damage floors.
3. **Empty filters and Overall fields:** filters never change grades; empty results show an empty state; Overall averages only selected modes and never allows zero modes.
4. **Reference-style URLs:** `#tab=overall&rarity=legendary,rare&types=Ice&fields=bosses,biomes,tower,league,chasm` parses case-insensitively, ignores invalid values, and round-trips deterministically.
5. **Untrusted names and broken sprites:** `& < > "` render escaped; missing sprites fall back without breaking layout.

## Shared Contracts

`GameData` passed between extraction and scoring:

```text
meta:{clientVersion,clientSha,zhSha,enSha,generatedAt}
constants:{maxLevel,shinyStatBonus,hpLevelScale,hpLevelMax,hpBoost,enemyHpPerAlly,accCurve,
  multiHit,multiHitOdds,moveBlacklist,movePowerOverrides,signaturePower,rankMax,rankStat,
  teamApart,singleForms,typeChart,statusFx,bossStatus,elite,legendZone,underground,tower,
  stageOdds,gymHpMult,gymDamage,gymTeamExp,enemyDamage}
pokemon:Array<{id,dex,key,baseId,names:{zh,en},types,stats:{hp,atk,def,spa,spd,spe},
  rarity,shinyEligible,underground,tower,region,moves:number[]}>
moves:Array<{id,names:{zh,en},type,category,power,accuracy,status,statusChance}>
bosses:Array<{id,pokemonId,region,hpMult,counterMoveId,burstMoveId}>
biomes:Array<{id,names:{zh,en},types,guardIds:number[]}>
tower:{maxDex,bossEvery,bossTop,size,rankMax,rankStat,rankCurve,levelStart,levelStep,levelMax}
league:Array<{region,leaderKey,names:{zh,en},type,champion,team:number[],power}>
chasm:{region,key,names:{zh,en},leaderNames:{zh,en},firstNames:{zh,en},power,
  segments:Array<Array<{pokemonId,weight}>>,bossTeam:Array<{pokemonId,level}>}
regions:Array<{key,names:{zh,en},dex:[lo,hi]}>
```

`SCORES` exported to `docs/scores.js`: `meta`, `constants`, `types`, `chart`, `regions`, `pokemon`
with level-100 `stats` and `mv` move indices, `moves`, `bosses` with `mon` index and `o`/`d`/`med`/`x`,
`biomes` with `guards` indices plus `o`/`d`/`med`/`x`/`best`/`teams`, `tower` with `o`/`d`/`s`/`med`/`x`,
`league` with `o`/`med`/`x`, and `chasm` with `o`/`med`/`x`.

Detail tuples: Boss `[bestMove,hitShare,statusMoves,statusShare,offenseRaw,targetedMove,
targetedDamage,counterMove,counterDamage,burstMove,burstDamage,defenseRaw,dot,para,lock,confused]`;
pool `[rounds,incoming,slowest,hardest,speed]` (speed 0 outside Tower); league `[actions,hpCosts]`;
chasm `[totalActions,bossActions,slowest,deaths]`; top-3 entries are `[opponentIndex,value,flag]`.

---

### Task 1: Repository Scaffold

**Files:** Create `package.json`, `.gitignore`, `README.md`, `docs/icon.svg`, `docs/scoring.md`; Test `tests/wiring.test.js`.

**Interfaces:** npm scripts `test` (`TZ=Asia/Shanghai node --expose-internals --test tests/*.test.js`), `fetch`, `update` (`node --expose-internals scripts/update.cjs`), `check`.

- [ ] **Step 1: Write failing `tests/wiring.test.js`**

Assert `package.json` scripts (including `--expose-internals`), `.gitignore` line `dev/local/`, README contains `wddvictor.github.io/pokecatch-scorer`, and `docs/icon.svg` + `docs/scoring.md` (mentioning `0–200`) exist.

- [ ] **Step 2: Run it** — `TZ=Asia/Shanghai node --expose-internals --test tests/wiring.test.js`; expect FAIL.
- [ ] **Step 3: Create files** — bilingual README with live URL, architecture, preview/update/test commands and data provenance; original geometric icon; bilingual scoring overview in `docs/scoring.md`.
- [ ] **Step 4: Re-run test** — expect PASS.
- [ ] **Step 5: Commit** — `git add . && git commit -m "chore: scaffold static scorer repository"`.

### Task 2: Safe Client Literal Parser

**Files:** Create `lib/client-ast.cjs`; Test `tests/client-ast.test.js`.

**Interfaces:** `extractNode(source, marker)`, `readLiteral(node, source, {bindings, ignoreKeys}?)`, `extractLiteral(source, marker, options?)`, `bindingsAt(ast, offset, initial?)`, `sha256(text)`.

- [ ] **Step 1: Write failing tests** — assert `extractLiteral("a.X={a:1,b:!0,c:-2,d:\`hi\`};","a.X=")` equals `{a:1,b:true,c:-2,d:"hi"}`; `1/24` evaluates; `[1,3].map(v=>({v}))` evaluates with bindings; a self-invoking function throws `/Unsupported data expression/`; `sha256("abc")` matches the known SHA-256.
- [ ] **Step 2: Run** — `node --expose-internals --test tests/client-ast.test.js`; expect FAIL.
- [ ] **Step 3: Implement** — allow only literals, arrays/objects with spread, unary `!`/`-`, binary `+`/`/`, conditional, `||`, template literals, bound identifiers, member access, and expression-bodied `.map`/`.flatMap`; never execute arbitrary calls.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `git add lib/client-ast.cjs tests/client-ast.test.js && git commit -m "feat: add safe client literal parser"`.

### Task 3: Public Game Input Fetcher

**Files:** Create `scripts/fetch-game.cjs`; Test `tests/fetch-game.test.js`.

**Interfaces:** `BOOT_URL`, `resolveGameUrls(bootSource) -> {bundleUrl,zhUrl,enUrl}`, `fetchGameInputs({outDir,fetchImpl,bundle,zh,en,offline}) -> {bundlePath,zhPath,enPath,manifest}`.

- [ ] **Step 1: Write failing tests** — mocked boot containing bundle + `lang-zh-Hans` + `lang-en` URLs resolves all three; temp-dir fetch writes `bundle-app.js`, `lang-zh-Hans.js`, `lang-en.js`, `inputs.json` with SHA-256; missing bundle URL throws `Unsupported boot bundle`.
- [ ] **Step 2: Run** — `node --expose-internals --test tests/fetch-game.test.js`; expect FAIL.
- [ ] **Step 3: Implement** — fetch `https://pokecatch-online.pages.dev/boot.js`, regex-resolve URLs without executing boot, atomic writes to `dev/local/`, support `--out/--bundle/--zh/--en/--offline`.
- [ ] **Step 4: Run tests + real fetch** — `node scripts/fetch-game.cjs --out dev/local`; expect PASS and three files in ignored `dev/local/`.
- [ ] **Step 5: Commit** — `git add scripts/fetch-game.cjs tests/fetch-game.test.js && git commit -m "feat: fetch current public game inputs"`.

### Task 4: Extract Pokémon, Moves, Forms, Names, Bosses

**Files:** Create `lib/extract-pokemon.cjs`, `lib/extract-bosses.cjs`, `tests/fixtures/mini-client.cjs`; Test `tests/extract-pokemon.test.js`, `tests/extract-bosses.test.js`.

**Interfaces:** `extractPokemon({clientSource,zhSource,enSource}) -> {constants,pokemon,moves,typeChart,zhUi,enUi}`; `extractBosses({clientSource,pokemon,moves,constants}) -> bosses`.

- [ ] **Step 1: Build minimal fixture** — client literal with 3 species (base, evolution, legendary), a form, a status move, a blacklisted move, pre-evolution move, and a boss zone with counter/burst; matching mini zh/en packs.
- [ ] **Step 2: Write failing tests** — assert zh/en base and form names, damaging moves precede status moves in learn order, blacklisted move absent, legendary rarity + `shinyEligible=false`, boss `hpMult = zoneHp * elite.HP["5"]`, explicit counter ID resolved, no-damaging-move species skipped, missing anchor throws.
- [ ] **Step 3: Run** — `node --expose-internals --test tests/extract-pokemon.test.js tests/extract-bosses.test.js`; expect FAIL.
- [ ] **Step 4: Implement** — extract required config/constants; build level-100 own + pre-evolution + form learnsets; apply blacklist/recharge, multi-hit expected power, overrides, signature battle power, power-based accuracy curve; cap damaging status chances at 30% and status/signature at 75%; status moves use accuracy as status chance and accuracy 1; derive rarity from client rules (`TIER_MIN`, BST, capture, family, mythicals=legendary); `shinyEligible = rarity !== "legendary"` with `1 + SHINY_STAT_BONUS`; compute underground/tower eligibility; bilingual names from `I18N_DATA` + `I18N` templates; extract `LegendZones` and skip `noElite`/drive zones.
- [ ] **Step 5: Run tests + real-client check** — assert >600 Pokémon, >300 moves, >40 bosses, both languages populated.
- [ ] **Step 6: Commit** — `git add lib/extract-pokemon.cjs lib/extract-bosses.cjs tests/fixtures/mini-client.cjs tests/extract-pokemon.test.js tests/extract-bosses.test.js && git commit -m "feat: extract pokemon, moves, names, and bosses"`.

### Task 5: Extract Biomes, Tower, League, Chasm, and Build GameData

**Files:** Create `lib/extract-world.cjs`, `lib/game-data.cjs`, `lib/validate.cjs`; Test `tests/extract-world.test.js`, `tests/game-data.test.js`.

**Interfaces:** `extractBiomes({constants,pokemon,zhUi,enUi})`, `extractTower(constants)`,
`extractLeague({clientSource,pokemon,zhUi,enUi,constants})`,
`extractChasm({clientSource,pokemon,constants,zhUi,enUi})`,
`extractRegions({clientSource,zhUi,enUi})`; `createGameData({clientSource,zhSource,enSource,now?}) -> GameData`;
`validateGameData(GameData,{strict?}) -> {warnings}`.

- [ ] **Step 1: Write failing tests** — mini fixture yields 6 biomes with translated names (`水淹`/`Flooded`), guard IDs, tower `bossEvery=10` and `rankCurve[0][0]=35`, league name `科拿`, chasm `segments.length>=2`, boss level 100; `createGameData` has every contract key; validator rejects duplicate IDs, dangling references, missing bilingual names, and empty strict roster.
- [ ] **Step 2: Run** — `node --expose-internals --test tests/extract-world.test.js tests/game-data.test.js`; expect FAIL.
- [ ] **Step 3: Implement** — biomes from `UNDERGROUND.THEMES` with top-10 Sinnoh BST guards matching biome types; tower config from `TOWER`; league from `STORY.CHAPTERS` league gyms with elite-5 power, skipping/recording unreadable or double fights; chasm from the last Unova chapter (currently Route 11 → Grotte Cyclopéenne; fail loudly if missing), heal-delimited segments, habitats/class types, wild 70/25/5 and trainer 5/25/70 stage odds with half day/night weight; regions and metadata with hashes.
- [ ] **Step 4: Run tests + real client** — expect >600 Pokémon, >40 bosses, 6 biomes, >20 trainers, >=4 chasm segments.
- [ ] **Step 5: Commit** — `git add lib/extract-world.cjs lib/game-data.cjs lib/validate.cjs tests/extract-world.test.js tests/game-data.test.js && git commit -m "feat: extract world, league, tower, and chasm data"`.

### Task 6: Battle Rules and Normalization

**Files:** Create `lib/rules.cjs`, `lib/normalize.cjs`; Test `tests/rules.test.js`, `tests/normalize.test.js`.

**Interfaces:** `createRules(gameData)` with `statsOf`, `battleHp`, `typeMultiplier`, `damage`, `bestAttack`, `statusChance`, `statusRates`, `roundsToKo`, `statusTaken`, `hitsToKo`, `chapterTime`, `chapterDeaths`, `rng`; `rosterMedian`, `normalize`, `normalizeScores`, `geomean`, `meanGrades`, `scoreFromGrades`.

- [ ] **Step 1: Write failing tests** — 409.2 damage case (atk 200, def 100, power 80, STAB 1.5, 2×, acc 1); `normalize([0,2,4,8,Infinity])` → `[0,50,100,150,200]`; median positive finite; `geomean([1,4])=2`; `roundsToKo(0.25)=4`, zero damage → Infinity; immune best attack → null; status immunity/Tri Attack, repeated status selection, paralysis/sleep/freeze/confusion, 200-round and 1-damage floors, chasm HP carryover/reset.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** — exact formulas from spec; deterministic 4000-sample/40-hit table seeded fixed; `k=Math.log2(3)`; positive finite median; weighted geometric means with round cap 200 and incoming floor 1.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `git add lib/rules.cjs lib/normalize.cjs tests/rules.test.js tests/normalize.test.js && git commit -m "feat: add battle rules and score normalization"`.

### Task 7: Boss Scoring

**Files:** Create `lib/score-bosses.cjs`; Test `tests/score-bosses.test.js`.

**Interfaces:** `scoreBosses(gameData, rules) -> {bosses, grades, med}`; each boss `{id,mon,region,hp,bhp,counter,burst,grades:{o,d},med:{o,d},x}`.

- [ ] **Step 1: Write failing tests** — zero-damage candidate gets offense 0; immune-to-all boss attacks gets `defenseRaw=Infinity` → grade 200; elite-5 resistance and team HP scaling affect raw values; zone counter/burst override defaults, default counter uses lower-median STAB; `x.length=16`; grade arrays match roster length.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** — offense/defense formulas with mean roll, status fixed point, boss status effects on normal/counter/burst, `HP/perRound`; normalize each boss over full roster; average per-boss arrays for tab grades.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `git add lib/score-bosses.cjs tests/score-bosses.test.js && git commit -m "feat: score elite bosses"`.

### Task 8: Underground and A/B Teams

**Files:** Create `lib/score-underground.cjs`, `lib/teams.cjs`; Test `tests/score-underground.test.js`, `tests/teams.test.js`.

**Interfaces:** `scoreUnderground(gameData, rules, options?) -> {biomes, grades, teams}`; `buildUndergroundTeams(gameData, rules, options?) -> {[biomeId]:{best,teams}}`.

- [ ] **Step 1: Write failing tests** — wild/guard weights 10/11 and 1/11, guard ×2 stats, type filtering, weighted geometric means, `opponents` = wild count, 5-slot pool tuple with `speed=0`; team legality rejects same `single` group and `TEAM_APART`; small fixed-seed search yields disjoint A teams, B disjoint from A, best may repeat; deterministic rerun.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** — biome pools/scoring; band cost tables, fixed 100–500 runs with 17% camps and guards every 10th, HP-carryover auto-switch depth, greedy + single-swap search, disjoint A/B assignment, repeat-allowed best; deterministic seeds and bounded options.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `git add lib/score-underground.cjs lib/teams.cjs tests/score-underground.test.js tests/teams.test.js && git commit -m "feat: score underground biomes and teams"`.

### Task 9: Tower, League, and Giant Chasm

**Files:** Create `lib/score-tower.cjs`, `lib/score-league.cjs`, `lib/score-chasm.cjs`; Test `tests/score-tower.test.js`, `tests/score-league.test.js`, `tests/score-chasm.test.js`.

**Interfaces:** `scoreTower(gameData,rules,{floor=140}?) -> {opponents,grades:{o,d,s},med,x}`; `scoreLeague(gameData,rules) -> {trainers,grades:{o},med}`; `scoreChasm(gameData,rules,{runs=200,seed=0}?) -> {...chasm,grades:{o},med,x}`.

- [ ] **Step 1: Write failing tests** — tower weights sum 1, top-8 boss floor weights increase, rank curve 3 points at floor 65 / 15 at 160, speed tie 0.5; league trainer scaling `1.3*power`, team exponent 0.7, zero-cost solo → 200, wipe finite; chasm 200 runs deterministic, all heal segments used, 15-action death penalty, boss actions include final team, 0–200 finite grades.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** — 153 type-pair tower pool + boss weights + rank multiplier; rank-5 solo league with heals and elite resistance; chasm fixed-run multinomial plan + `chapterTime`/`chapterDeaths` + inverse-action normalization.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `git add lib/score-tower.cjs lib/score-league.cjs lib/score-chasm.cjs tests/score-tower.test.js tests/score-league.test.js tests/score-chasm.test.js && git commit -m "feat: score tower, league, and giant chasm"`.

### Task 10: Score Export and Update Pipeline

**Files:** Create `scripts/score.cjs`, `scripts/export.cjs`, `scripts/validate.cjs`, `scripts/update.cjs`, `scripts/check.cjs`; Test `tests/export.test.js`.

**Interfaces:** `buildScored(gameData, options?) -> {scores, meta}`; `exportScores(gameData, scored, meta) -> {SCORES, jsText}`; `runUpdate(options) -> {jsText, outputPath, wrote}`.

- [ ] **Step 1: Write failing tests** — synthetic 3-Pokémon scored object exports `window.SCORES = {...};\n` parseable in `vm` with all payload keys; grade arrays length 3 and finite 0–200; no `NaN`; non-finite raw details become `null`; update writes only after validation, `--check` detects difference, missing anchor/validation failure throws and preserves old output; repeat export is byte-identical; strict validation rejects duplicate IDs, dangling refs, missing bilingual names, empty roster.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** — `score.cjs` calls all scorers; `export.cjs` maps `bosses`, `biomes`, `tower`, `league.trainers`, `chasm` plus IDs to indices, builds compact payload, sanitizes raw infinities, validates; `update.cjs` orchestrates extract → validate → score → export via temp file with `--bundle/--zh/--en/--out/--check/--validate-only/--fetch`; `check.cjs` verifies freshness/static files.
- [ ] **Step 4: Run tests + real build** — `node --expose-internals scripts/update.cjs --bundle dev/local/bundle-app.js --zh dev/local/lang-zh-Hans.js --en dev/local/lang-en.js`; expect >600 Pokémon, >40 bosses, 6 biomes, >200 tower opponents, >20 trainers, >=4 chasm segments; record build time.
- [ ] **Step 5: Commit** — `git add scripts tests/export.test.js docs/scores.js && git commit -m "feat: generate complete static score dataset"`.

### Task 11: Static Site State and URL Behavior

**Files:** Create `docs/state.js`; Test `tests/state.test.js`.

**Interfaces:** UMD/CommonJS `PokeCatchScorerState`: `MODES`, `DEFAULT_FIELDS`, `TABS`, `RARITIES`, `TYPES`, `parseHash(hash,regions?)`, `serializeHash(state)`, `filterIndices(pokemon,state,regionData?)`, `escapeHtml`, `meanGrades(entries)`, `scoreFromGrades(grades,index)`, `modeScore(mode,index)`, `overallScore(modes,fields,index)`.

- [ ] **Step 1: Write failing tests** — parse reference hash to `{tab:"overall",region:"",rarity:["legendary","rare"],types:["ice"],q:"",fields:["bosses","biomes","tower","league","chasm"]}`; default serialize is `"tab=overall"`; invalid tab/rarity/type/field values ignored; filters don't mutate grades; search matches zh/en names and dex number; `escapeHtml('<a href="x">&')` = `&lt;a href=&quot;x&quot;&gt;&amp;`; `meanGrades` averages arrays; `overallScore` uses only selected modes.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** — `URLSearchParams` with unescaped commas, case-insensitive types, non-empty field fallback, pure filter/score helpers, no DOM.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `git add docs/state.js tests/state.test.js && git commit -m "feat: add shareable site state logic"`.

### Task 12: Static Site UI and Bilingual Detail View

**Files:** Create `docs/index.html`, `docs/styles.css`, `docs/i18n.js`, `docs/app.js`, `scripts/serve.cjs`; Test `tests/site.test.js`.

**Interfaces:** Consumes `window.SCORES`, `PokeCatchScorerState`, `PokeCatchScorerI18n`; required IDs `#app`, `#tabs`, `#search`, `#types`, `#rarity`, `#region`, `#fields`, `#reset`, `#lang`, `#theme`, `#help`, `#build`, `#overall-title`, `#overall-sub`, `#top`, `#boards`, `#dialog`.

- [ ] **Step 1: Write failing tests** — HTML load order `scores.js → state.js → i18n.js → app.js`, all required IDs, `<dialog id="dialog">`, no external scripts; `i18n.js` zh/en key sets identical and cover all tabs/filters/formulas/statuses/empty states; `app.js` uses `PokeCatchScorerState.escapeHtml` and sprite `onerror` fallback; local server returns 200 for `/`, JS/CSS/icon.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement UI** — original dark/light theme; six tabs; search/18 types/4 rarities/region/Overall fields/reset; top 20 or 50 cards + load 10; region-paged Boss/League boards with per-column filtered rows and more control; 6 Underground columns plus best/A/B team strips; formula dialog with stats/moves/type chart/breakdowns; bilingual `i18n.js`; official sprite CDN `https://pokecatch-online.app/assets/pokemon/art/still/{dex}.png` with fallback; update `location.hash = "#" + serializeHash(state)` on change and rerender on `hashchange`; add `scripts/serve.cjs` on `127.0.0.1:4173`.
- [ ] **Step 4: Run tests + browser smoke** — `node --expose-internals --test tests/site.test.js`, `node scripts/serve.cjs`; open the reference hash URL, verify no console errors, filters/tabs/lang/theme/detail, missing-sprite fallback, mobile layout.
- [ ] **Step 5: Commit** — `git add docs/index.html docs/styles.css docs/i18n.js docs/app.js scripts/serve.cjs tests/site.test.js && git commit -m "feat: build bilingual static scoring site"`.

### Task 13: Docs, Update Workflow, GitHub Repo, and Pages

**Files:** Modify `README.md`, `docs/scoring.md`; Create `.github/workflows/update-data.yml`, `tests/docs.test.js`.

- [ ] **Step 1: Write failing `tests/docs.test.js`** — scoring guide has zh + en sections and all six modes, 0–200 normalization, current-client calculation, no save integration; workflow is manual `workflow_dispatch` only, Node 22, runs fetch → update → tests, commits only generated data; README has preview/update/test commands and live URL.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement docs + workflow** — complete bilingual scoring guide and README; add manual `update-data.yml` with `contents: write`, generation via `scripts/update.cjs`, test gate, commit only when `docs/scores.js` changed; no schedule.
- [ ] **Step 4: Full local verification** — `TZ=Asia/Shanghai node --expose-internals --test tests/*.test.js && node --expose-internals scripts/check.cjs`; expect all PASS and generated data current.
- [ ] **Step 5: Commit** — `git add README.md docs/scoring.md .github/workflows/update-data.yml tests/docs.test.js && git commit -m "docs: document scoring and add manual data update workflow"`.
- [ ] **Step 6: Publish repo** — `gh repo create WddVictor/pokecatch-scorer --public --source . --remote origin --push`; create Pages if absent: `gh api -X POST repos/WddVictor/pokecatch-scorer/pages -f 'source[branch]=main' -f 'source[path]=/docs'`.
- [ ] **Step 7: Verify live** — wait for Pages status `built`; `curl -fsS https://wddvictor.github.io/pokecatch-scorer/ | rg "PokeCatch Scorer"`; HEAD `/scores.js` and `/app.js` return 200; open the live reference hash URL and verify filters/tabs/lang/theme/detail.
- [ ] **Step 8: Report** — repo URL, live URL, test counts, dataset counts, build time, known limitations.

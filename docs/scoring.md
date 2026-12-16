# Scoring Guide / 评分说明

## 简体中文

PokeCatch Scorer 在首屏加载 `docs/scores.js` 中离线预计算的基准汇总分，按需加载 `docs/scores/` 中的满配汇总分、玩法分栏和招式表，以及 `docs/matchups/` 中的对局明细。完整榜单由当前公开游戏客户端重新计算，不读取存档、不登录、不接账号，也不调用游戏 API。

### 0–200 归一化

PokeCatch Scorer 使用 **0–200** 相对评分。对每场对局，先在该场战斗的完整未筛选候选名单中计算正向有限原始值的中位数（`median`），再用以下公式归一化：

`200 * x^k / (x^k + median^k)`，其中 `k = log2(3)`（约 1.585）。

- 当 `x` 等于中位数时分数为 100，因此 `median = 100`；两倍中位数为 150，一半中位数为 50。
- `x = 0` 或非正有限值记 0；`x = 无穷大`（例如稳定免疫或无法破防）记 200。
- 每个 Boss、生态、训练家或竞技塔对手池都在完整候选名单上单独归一化。搜索、属性、稀有度和 Mega 开关决定显示哪些候选。Boss 战和联盟的地区筛选按该地区的已归一化对局分生成榜单，满配名次变化也以同一地区的基准榜为参照。
- Bosses、Underground 和 League 分别对所选范围的各个对局分量求平均，再取可用分量的平均。Tower 对归一化进攻、防守、速度三项取等权平均。Overall 对已勾选且有数据的模式分做等权算术平均，默认勾选 Bosses、Underground、Tower，至少保留一个模式。

### 候选假设与公共数值

- 基准榜候选统一按等级 100、排名 0 计算；League 使用排名 5。满配榜候选统一按等级 100、排名 5 计算（League 同为排名 5）。可闪光候选按客户端当前闪光加成（全属性 ×1.1）参与评分；模拟对手从不按闪光计算。
- 基准榜不建模性格、口味、好友加成等个性化属性；满配榜按下方「满配榜」规则模拟满配口味，但仍不建模性格、好友加成、玩家操作等。每个物种、战斗形态和独立形态各占一行，包含进化前形态、传说和幻之宝可梦；没有可用伤害招式的宝可梦（例如只会变身的百变怪）和事件专用 `unique` 副本不进入榜单，因此也不会出现在任何对手池中（百变怪不是对手）。客户端运行时生成的 27 个外观型未知图腾字母形态（ID `20101–20127`）属性、种族值与招式相同，为匹配参考口径而有意不进入榜单和对手池；基础未知图腾（`201`）保留。每个列出的形态只占一行，不按普通与闪光拆成两行。
- 对手池只从榜单中的完全进化基础形态取样：没有伤害招式的百变怪不是对手；多边兽（`137`）因客户端原始进化图含 `137 -> 233` 而不视为完全进化，不进入 Tower 与 Underground 对手池；客户端家族链接只用于稀有度/家族计算。
- 等级 100 的基础数值为 `HP = 2 * baseHP + 110`，其余五项为 `2 * base + 5`，再乘客户端排名倍率 `rankStat` 的排名次方（当前 `rankStat = 1.15`）与候选闪光倍率（如适用）。用于防守比值的有效 HP 取该等级 100 HP 数值；击杀回合、Boss 战斗 HP、Underground / League 的 HP 消耗使用战斗 HP，即有效 HP 再乘 `min(hpLevelMax, 1 + hpLevelScale * L / 100)`（当前 `hpLevelScale = 1.5`、`hpLevelMax = 2.5`），并在 Boss/传说区域外再乘 `hpBoost`（当前 `1.1`）。
- 伤害公式为 `((2L/5 + 2) * power * Atk/Def / 50 + 2) * STAB * 属性克制 * 命中率`；物理/特殊招式按分类取攻防，STAB 为 1.5。命中率使用客户端 `ACC_CURVE` 调整，状态招式使用自身命中率；多段招式的威力按客户端倍率折算期望总威力；被禁用、被覆盖和签名招式的加成以当前客户端配置为准。速度比较中，胜出记 1、同速记 0.5、落后记 0。
- 跨对手的回合数与承伤采用加权几何平均，让 ×2 与 ×0.5 的克制关系对称抵消。免疫或无法破防按游戏 200 回合上限处理；对手完全打不动候选时，单次承伤按最小值 1 处理。

### 满配榜（R5 + 单味拉满）

- 两套榜单都在离线计算。基准榜采用中性口味。满配榜按 Lv.100、R5 和每个形态的固定推荐计分，使用 1 个拉满的喜欢口味（当前 +20%）和 1 个讨厌口味（当前 −20%）。
- 满配分按完整满配候选名单归一化。页面按当前玩法和对局范围排序，Overall 按勾选玩法等权汇总。卡片顶部显示当前筛选列表内相对基准榜的名次变化。

### Overall（总览）

Overall 对当前勾选的模式分数做等权算术平均，不对已归一化的模式分再次归一化。默认勾选 Bosses、Underground、Tower；未勾选的模式不参与，缺失分数的模式不按 0 分计入，且至少保留一个模式。

### 详情能力与推荐口味

- 在基准榜，能力横条默认显示 Lv.100、R0、中性口味。R5 与推荐口味可以分别预览。同一形态共用一套刻度，启用的倍率依次应用，最后向下取整。HP 只随排名变化。
- 每个形态比较 20 种单味组合。Boss 战、地下、竞技塔和联盟各自固定对手池和完整 R5 中性阵容的评分中位数，计算各玩法的预计分差。先选各可用玩法均至少持平、平均收益最高的组合。若每组都有扣分项，先选最差一项扣分最少的，再比平均收益。
- 所有榜单和玩法共用同一份口味推荐。详情展示喜欢和讨厌口味的能力倍率，以及相对 R5 中性口味的逐玩法预计分差。满配榜的能力预览默认应用 R5 和推荐口味。

### Bosses（Boss 战）

- 覆盖当前客户端全部精英 5 阶 Boss。Boss 战按 6 人队处理：Boss 战斗 HP = 战斗 HP × `(1 + enemyHpPerAlly × 5)` × Boss HP 倍率（当前 `enemyHpPerAlly = 0.7`）。Boss 的普通攻击平均每 6 次落到候选一次；候选每次受击触发 ×0.3 的反击，Boss 每 8 次受击触发一次全队爆发。
- AI 每回合以 30% 概率重新选择最后一个当前可施加的状态招式，否则使用期望伤害最高的攻击招式。主要状态（灼伤、中毒、麻痹、睡眠、冰冻）同时只能存在一种，混乱可叠加；属性免疫按客户端规则。一般规则下，麻痹持续 3 回合，每回合有 25% 概率跳过行动（`FULL_PARA_CHANCE = 0.25`）；Boss 评分改用独立的当前客户端常量 `BOSS_STATUS.PARA_BLOCK = 0.2`，即麻痹中的 Boss 有 20% 概率无法反击，不使用 25% 的反击格挡。灼伤/中毒每回合造成 1/8 最大 HP 伤害并持续 5 回合，Boss 为每回合 1/60、持续 4 回合；睡眠持续 1–3 回合；冰冻每回合 20% 解冻；混乱持续 2–5 回合并有 33% 自伤。
- 精英 5 阶 Boss 的所有状态概率再 ×0.6（`ELITE.RESIST`）；Boss 身上重复施加的睡眠、冰冻或麻痹按客户端 `STATUS_RESIST` / `BOSS_STATUS.FADE` 衰减。睡眠/冰冻与混乱折减 Boss 普通攻击，睡眠/冰冻与麻痹按 `BOSS_STATUS.PARA_BLOCK = 0.2` 折减反击；全队爆发按固定频率结算。
- 进攻原始值 = 每回合直接伤害占 Boss 最大 HP 的比例 × `(1 − 状态招式占比)` + 持续伤害权重 × Boss tick（当前 1/60）；防守原始值 = 候选有效 HP / 每回合期望承伤。每个 Boss 在完整候选名单上分别归一化进攻与防守；Bosses 模式分是全部 Boss 的归一化进攻均分与防守均分的平均。

### Underground（地下）

- 当前客户端有六个生态（水淹、火山、晶洞、幽暗、远古、回廊），每个生态有野生池与守卫池。野生池由客户端标记可作地下对手、与生态属性有交集、且非传说、非幼年、已完全进化的基础形态组成，双属性只会记一次；每 10 场普通战后出现一次守卫（占 1/11 权重），守卫全属性 ×2。
- 单个生态的原始值为：进攻 = `1 / 加权几何平均回合数`，防守 = `有效 HP / 加权几何平均承伤`。两项分别按完整候选名单归一化，取平均后再对六个生态汇总；单只生态评分使用生态对手池，不叠加层数缩放。
- 队伍连战模拟从第 100 层开始并模拟到第 500 层（受客户端 `FLOORS` 上限约束），使用 `FOE_RANKS` 做层数缩放：当前客户端从 100 层起每 50 层提升 1 个排名，最高排名 5（每个排名全属性 ×1.15）；超过 350 层后，在 ×1.15⁵ 之上再乘 `1 + 0.01 × (层数 − 350)`。模拟中非守卫楼层有 17% 营地概率回满 HP（`CAMP`），每 10 层遇到一次守卫并在守卫战前回满 HP；HP 跨战斗继承，状态、速度、命中和属性都会影响消耗。
- 每队 3 只，受客户端 `single` 形态互斥与 `teamApart` 约束。六个生态的 A 队先分配以最大化总层数，B 队从剩余宝可梦中选出；每个生态展示最佳三人队与 A/B 队。

### Tower（竞技塔）

- 默认按第 140 层评分。对手池来自 18 个属性的 153 个无序属性组合（18 选 2），每个组合等权；普通池在该主题内均匀抽取。每 10 层一次的主题 Boss 池占 10% 权重，从该主题基础种族值总和前 8 名的宝可梦中抽取。
- 对手属性倍率由客户端排名曲线插值（当前曲线为 `[[35,0],[65,3],[85,6],[160,15]]`），把点数分配给 3 人队后取 `1.15^rank` 的平均：第 140 层对应约排名 4（全属性 ×1.15⁴），第 160 层达到排名 5 封顶；超过封顶后每多 1 点再乘 `1 + OVER_PT`（当前 `OVER_PT = 0.1`）。评分默认忽略客户端 `TOWER.BOSS` 的额外 +2 排名点。
- 单只评分：进攻 = `1 / 加权几何平均回合数`，防守 = `有效 HP / 加权几何平均承伤`，速度 = 对每个对手胜 1、平 0.5、负 0 的加权胜率。三项分别按对手池中位数归一化到 0–200，再取等权平均。

### League（联盟）

- 覆盖当前客户端各地区的四天王与冠军训练家。对手按排名 5（全属性 ×1.15⁵）计算；训练家队伍按客户端缩放：HP × `GYM_HP_MULT`（1.3）× 训练家强度 × `(6 / 队伍人数)^GYM_TEAM_EXP`（0.7），伤害 × `GYM_DAMAGE`（1.3）× 训练家强度。
- 每个训练家独立结算，开战前回血；一只排名 5 的宝可梦单挑整队的 HP 消耗是队伍内各对手 HP 消耗之和，原始值为该总消耗的倒数（没有有效消耗时记为无穷大）。按训练家在完整候选名单上归一化后，对全部训练家取平均；分数越高表示整队 HP 消耗越接近无伤。
- 每队最多一只传说/幻之宝可梦的规则沿用客户端队伍，并在页面中说明。

### 数据、构建与版本

- 每次构建都从 `https://pokecatch-online.pages.dev/boot.js` 解析当前客户端 bundle 与 `en`、`zh-Hans`、`zh-Hant` 三个语言包，只解析声明式字面量，不执行游戏客户端代码。原始输入保存在被 gitignore 的 `dev/local/`，仓库提交派生的 `docs/scores.js`、`docs/matchups/` 和 `docs/locales/*.names.js`；各语言界面词典位于 `docs/locales/*.ui.js`。
- `docs/scores.js` 的 `window.SCORES.meta` 是构建元数据来源，记录站点版本、构建日期、客户端版本、客户端完整 SHA-256 与 `packs` 中全部语言包的 SHA-256；页头显示站点版本、构建日期、客户端版本和客户端 SHA 前 8 位（悬停显示完整值）。当前值请直接查看页头或 `window.SCORES.meta`，本文档不复制会随更新变化的具体日期、版本或哈希；数据规模同样以生成数据和页面副标题为准。
- GitHub Actions 的数据更新由 `workflow_dispatch` 手动触发。下载、生成、测试和新鲜度检查全通过后，工作流提交榜单、对局文件与语言名称资源。对局文件名含内容版本，确保每个榜单快照加载配套的明细；界面与名称资源按当前语言按需加载。

### 限制

- 不读取存档或盒子，不提供按盒子评分、账号、登录、云同步或扩展联动。
- 这是期望值模型。以当前客户端常量、平均命中和伤害浮动估算表现。基准榜使用中性口味，满配榜使用 R5 和固定单味。性格、好友加成、玩家操作和逐场随机波动均在模型范围之外。
- 游戏更新可能改变属性、招式、Boss、生态、竞技塔或联盟数据，从而改变分数和排名；不同构建日期的分数不保证可比，请先对齐页头的构建日期、客户端版本与客户端 SHA。
- 覆盖范围取决于当前客户端：某个地区在某模式没有数据时不会出现在该模式；界面与游戏内名称支持简体中文、繁体中文与英文，并按当前语言按需加载。本项目仅参考公开站点的功能与评分口径，不复用其源码或生成数据。

## English

PokeCatch Scorer loads precomputed baseline averages from `docs/scores.js`. It loads max-build averages, per-opponent grades, and move data from `docs/scores/` and matchup details from `docs/matchups/` as needed. All rankings are recomputed from the current public game client. The site does not read saves, sign in, connect an account, or call game APIs.

### 0–200 normalization

PokeCatch Scorer uses a relative **0–200** scale. For each matchup, the median (`median`) of positive finite raw values is taken over the full, unfiltered candidate roster for that matchup, then normalized with:

`200 * x^k / (x^k + median^k)`, where `k = log2(3)` (about 1.585).

- When `x` equals the median, the grade is 100, so `median = 100`; twice the median maps to 150 and half the median maps to 50.
- `x = 0` or any non-positive finite value maps to 0; `x = infinity` (for example, stable immunity or an unbreakable matchup) maps to 200.
- Every boss, biome, trainer, or Tower opponent pool is normalized separately over the full candidate roster. Search, type, rarity, and Mega toggles select which Pokémon appear. Bosses and League rankings aggregate the normalized matchup grades for the selected region. Max-build rank changes use the baseline ranking for that same region.
- Bosses, Underground, and League average each available component over matchups in scope, then average those components. Tower averages normalized offense, defense, and speed equally. Overall averages the available scores for selected modes equally. Bosses, Underground, and Tower are selected by default, and at least one mode remains selected.

### Candidate assumptions and shared values

- Baseline candidates are evaluated at level 100, rank 0; League uses rank 5. Max-build candidates are evaluated at level 100, rank 5 (League also uses rank 5). Shiny-eligible candidates receive the client's current shiny bonus (×1.1 to all stats), while simulated opponents are never shiny.
- The baseline board does not model natures, tastes, friendship bonuses, or other personalization. The max-build board applies the max tastes described below, but still does not model natures, friendship bonuses, player skill, or other personalization. Every species, battle form, and distinct form is its own row, including pre-evolutions, Legendary, and Mythical Pokémon. Pokémon with no usable damaging move (such as a Ditto that only knows Transform) and event-only `unique` entries are excluded from the rankings and therefore from every opponent pool (Ditto is not an opponent). The 27 runtime-generated cosmetic Unown letter forms (IDs `20101–20127`) have identical stats, types, and moves and are intentionally excluded from the ranked roster and opponent pools to match the reference convention; base Unown (`201`) remains. Each listed form occupies one row and is never split into separate normal and shiny rows.
- Opponent pools draw only from fully evolved base species in the ranked roster: Ditto, which has no damaging move, is not an opponent; Porygon (`137`) is not considered fully evolved because the raw client evolution graph contains `137 -> 233`, so it is excluded from Tower and Underground opponent pools; client family links drive rarity/family calculation only.
- Level-100 base stats are `HP = 2 * baseHP + 110` and `2 * base + 5` for the other five stats, then multiplied by the client rank multiplier `rankStat` raised to the rank (currently `rankStat = 1.15`) and the candidate shiny multiplier where applicable. Defense ratios use effective HP, which is that level-100 HP value. KO rounds, boss battle HP, and Underground / League HP costs use battle HP: effective HP multiplied by `min(hpLevelMax, 1 + hpLevelScale * L / 100)` (currently `hpLevelScale = 1.5`, `hpLevelMax = 2.5`), and outside the boss/legend zone also by `hpBoost` (currently `1.1`).
- Damage uses `((2L/5 + 2) * power * Atk/Def / 50 + 2) * STAB * type effectiveness * accuracy`; physical and special moves use their matching attack and defense stats, and STAB is 1.5. Accuracy is adjusted with the client's `ACC_CURVE`, status moves use their own accuracy, multi-hit power is converted to expected total power with client multipliers, and blacklist, power-override, and signature-move bonuses follow current client configuration. Speed comparisons score 1 for a win, 0.5 for a tie, and 0 for a loss.
- Rounds and incoming damage across opponents use weighted geometric means so ×2 and ×0.5 matchups cancel symmetrically. Immunity or an unbreakable matchup uses the game's 200-round cap; when an opponent cannot damage the candidate at all, the single-hit incoming floor is 1.

### Max-build board (R5 + one maxed flavor)

- Both boards are computed offline. The baseline board uses neutral tastes. The max-build board uses Lv.100, R5, and each form's fixed recommendation of one maxed liked flavor (currently +20%) and one disliked flavor (currently −20%).
- Max-build grades use medians from the full max-build roster. Mode pages rank candidates for the selected mode and opponent scope. Overall averages the selected modes equally. The badge at the top of each card shows its rank change versus baseline within the current filtered list.

### Overall

Overall is the equal-weight arithmetic mean of the currently selected mode scores, with no second normalization of already normalized mode scores. Bosses, Underground, and Tower are selected by default; unselected modes are excluded, missing mode scores are never treated as zero, and at least one mode stays selected.

### Detail stats and recommended tastes

- The baseline stat bars default to Lv.100, R0, and neutral tastes. The preview can apply R5 and the recommended tastes independently. Each form uses one scale across all four states. The preview applies the selected multipliers before rounding down. HP scales with rank alone.
- Each form compares 20 single-boost taste pairs. Bosses, Underground, Tower, and League use fixed opponent pools and medians from the full neutral-taste R5 roster. Among pairs that at least hold the score in every available mode, the recommendation picks the highest mean gain. If every pair has a loss, it picks the smallest loss in the worst mode, then the highest mean gain.
- Both boards and all modes share the same recommendation. Details show the liked and disliked stat changes and the estimated score change in each mode versus neutral tastes at R5. The max-build stat preview applies R5 and the recommended tastes by default.

### Bosses

- Covers every elite tier-5 boss in the current client. Boss fights use a 6-member team: Boss battle HP = battle HP × `(1 + enemyHpPerAlly × 5)` × the boss HP multiplier (currently `enemyHpPerAlly = 0.7`). A boss normal attack reaches the candidate on average once per 6 hits; each hit triggers a ×0.3 counter, and every 8 hits triggers a full-team burst.
- Each turn the AI has a 30% chance to re-pick the last currently applicable status move; otherwise it uses the attack with the highest expected damage. Major statuses (burn, poison, paralysis, sleep, freeze) are mutually exclusive while confusion can stack; type immunities follow client rules. Under the general rules, paralysis lasts 3 turns and has a 25% chance per turn to skip the action (`FULL_PARA_CHANCE = 0.25`); Boss scoring instead uses the separate current-client constant `BOSS_STATUS.PARA_BLOCK = 0.2`, giving a paralysed boss a 20% chance to fail its counter, not a 25% counter block. Burn and poison deal 1/8 max HP per round for 5 rounds, or 1/60 per round for 4 rounds on bosses; sleep lasts 1–3 rounds; freeze has a 20% thaw chance per round; confusion lasts 2–5 rounds with a 33% self-hit chance.
- Elite tier-5 bosses multiply all status chances by 0.6 (`ELITE.RESIST`); repeated sleep, freeze, or paralysis on a boss fades according to client `STATUS_RESIST` / `BOSS_STATUS.FADE`. Sleep/freeze and confusion reduce the boss's normal attacks, sleep/freeze and paralysis (`BOSS_STATUS.PARA_BLOCK = 0.2`) reduce counters, and the full-team burst resolves at a fixed frequency.
- Raw offense = per-round direct damage share of the boss's maximum HP × `(1 − status move share)` + damage-over-time weight × boss tick (currently 1/60). Raw defense = candidate effective HP / expected incoming damage per round. Each boss normalizes offense and defense separately over the full candidate roster; the Bosses mode score averages the all-boss normalized offense mean and defense mean.

### Underground

- The current client has six biomes (Flooded, Volcanic, Crystal, Shadowy, Ancient, Galleries), each with a wild pool and a guard pool. The wild pool contains client-flagged Underground opponents that share a biome type and are non-Legendary, non-baby, fully evolved base species; dual-type species appear once. Every 10 normal fights triggers a guard (1/11 weight), and guards get ×2 to all stats.
- For one biome, raw offense = `1 / weighted geometric mean rounds`, and raw defense = `effective HP / weighted geometric mean incoming`. Both are normalized over the full candidate roster and averaged, then aggregated across the six biomes. Individual biome scores use the biome opponent pool without floor scaling.
- Team endurance simulation starts at floor 100 and runs through floor 500 (bounded by the client `FLOORS` limit), using `FOE_RANKS` floor scaling: starting at floor 100, the current client adds one rank every 50 floors up to rank 5 (×1.15 all stats per rank), and beyond floor 350 multiplies the ×1.15⁵ scale by `1 + 0.01 × (floor − 350)`. Non-guard floors have a 17% camp chance to restore full HP (`CAMP`), and every 10 floors has a guard fight that starts at full HP; HP carries across fights, while status, speed, accuracy, and types all affect cost.
- Teams have 3 members and obey client `single` form exclusivity and `teamApart` restrictions. A teams are assigned across the six biomes first to maximize total depth, then B teams are chosen from remaining Pokémon; each biome displays its best trio plus its A and B teams.

### Tower

- Scored at floor 140 by default. The opponent pool covers the 153 unordered type pairs formed by 18 types (18 choose 2), with equal weight per pair and uniform draws from the ordinary pool for that theme. A themed boss pool every 10 floors carries 10% weight and draws from the top 8 species in the theme by base stat total.
- Opponent stat multipliers interpolate the client rank curve (currently `[[35,0],[65,3],[85,6],[160,15]]`), distribute points across the 3-member team, and average `1.15^rank`: floor 140 is about rank 4 (×1.15⁴), floor 160 reaches the rank-5 cap, and each extra point above the cap multiplies by `1 + OVER_PT` (currently `OVER_PT = 0.1`). Scoring ignores the client `TOWER.BOSS` extra +2 rank points by default.
- Per-Pokémon scoring: offense = `1 / weighted geometric mean rounds`, defense = `effective HP / weighted geometric mean incoming`, and speed = weighted win share (1 win, 0.5 tie, 0 loss). Each term is normalized to 0–200 against its opponent-pool median, then averaged with equal weight.

### League

- Covers each region's Elite Four and Champion trainers in the current client. Opponents use rank 5 (×1.15⁵ all stats). Trainer teams are scaled with client values: HP × `GYM_HP_MULT` (1.3) × trainer power × `(6 / team size)^GYM_TEAM_EXP` (0.7), and damage × `GYM_DAMAGE` (1.3) × trainer power.
- Each trainer is resolved independently and heals before the fight. A rank-5 Pokémon's solo HP cost against the full team is the sum of its HP costs against the team's opponents; the raw score is the inverse of that total cost (infinity when there is no positive cost). Scores are normalized per trainer over the full candidate roster and averaged across trainers; a higher score means solo HP cost is closer to zero.
- The client rule of at most one Legendary/Mythical Pokémon per team is preserved and stated in the UI.

### Data, build, and versioning

- Every build resolves the current client bundle and the `en`, `zh-Hans`, and `zh-Hant` language packs from `https://pokecatch-online.pages.dev/boot.js`, parsing declarative literals only without executing game client code. Raw inputs stay in gitignored `dev/local/`. The repository tracks generated `docs/scores.js`, `docs/matchups/`, and `docs/locales/*.names.js`; hand-authored UI dictionaries live in `docs/locales/*.ui.js`.
- `window.SCORES.meta` in `docs/scores.js` is the source of build metadata: site version, build date, client version, full client SHA-256, and the `packs` map of language-pack SHA-256 values. The header displays the site version, build date, client version, and the first 8 characters of the client SHA (hover for the full value). Read the header or `window.SCORES.meta` for current values; this guide does not copy update-sensitive dates, versions, or hashes. Dataset counts likewise come from the generated `docs/scores.js` payload and the page subtitles.
- The GitHub Actions update runs on `workflow_dispatch` and commits the rankings, matchup files, and localized name assets after fetch, update, tests, and the freshness check all pass. Matchup filenames include content revisions so each ranking snapshot uses the matching details; locale UI and name assets load on demand for the active language.

### Limitations

- It does not read saves or boxes and offers no box-based advice, account, login, cloud sync, or extension integration.
- This expected-value model estimates performance from current client constants and average accuracy and damage rolls. The baseline board uses neutral tastes, and the max-build board applies R5 and the fixed taste pair. Natures, friendship bonuses, player skill, and individual battle rolls are outside the model.
- Game updates can change types, moves, bosses, biomes, Tower floors, or League data, which changes grades and rankings. Scores from different build dates are not guaranteed comparable; match the build date, client version, and client SHA shown in the header first.
- Coverage depends on the current client: a region without data for a mode is omitted from that mode. The UI and in-game names support Simplified Chinese, Traditional Chinese, and English, loaded on demand for the active language. This project references the public site only for feature parity and scoring conventions and does not reuse its source code or generated data.

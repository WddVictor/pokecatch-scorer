# Scoring Guide / 评分说明

## 简体中文

PokeCatch Scorer 在首屏加载 `docs/scores.js` 中离线预计算的满配汇总分，按需加载 `docs/scores/` 中的玩法分栏、形态详情和招式表，以及 `docs/matchups/` 中的对局明细。完整榜单由当前公开游戏客户端重新计算，不读取存档、不登录、不接账号，也不调用游戏 API。站名旁的「今日速览」按需读取游戏公开的每日文件，并按客户端规则在本地计算天气 Mega 和未来 24 小时的市场火爆时段（异色交换速度 2.5×）。周二的传说 Mega 团体战会列出当周全部可选对手。活动数据不参与评分。

### 0–200 归一化

PokeCatch Scorer 使用 **0–200** 相对评分。对每场对局，先在该场战斗的完整未筛选候选名单中计算正向有限原始值的中位数（`median`），再用以下公式归一化：

`200 * x^k / (x^k + median^k)`，其中 `k = log2(3)`（约 1.585）。

- 当 `x` 等于中位数时分数为 100，因此 `median = 100`；两倍中位数为 150，一半中位数为 50。
- `x = 0` 或非正有限值记 0；`x = 无穷大`（例如稳定免疫或无法破防）记 200。
- 每个 Boss、生态、训练家或竞技塔对手池都在完整候选名单上单独归一化。搜索、属性、稀有度和 Mega 开关决定显示哪些候选。Boss 战和联盟的地区筛选按该地区的已归一化对局分生成榜单。
- Boss 战、地下和联盟分别对所选范围内的各个对局分量求平均，再取可用分量的平均。竞技塔先合并整个对手池的耗血，再归一化效率。总览对各玩法的最终分数做加权平均。

### 候选假设与公共数值

- 所有榜单均采用等级 100、排名 5（R5）和推荐口味。所有可获得闪光的形态（包括传说、幻之和 Mega）按所属地区闪光图鉴满进度计算。阿尔宙斯及其石板形态享受闪光加成，另乘 18 种形态均达 R5 时的收集倍率（当前 ×1.2）。模拟对手均为非闪光。
- 目前地区闪光图鉴每完成 10%，该地区的闪光个体六项能力各提升 2%，满进度为 +20%（`SHINY_DEX.MAX`）。Mega 使用原物种的地区。传说、幻之及任务宝可梦不计入收集进度，其闪光个体仍享受加成。站内统一采用上述榜单假设，实际加成取决于玩家的地区收集进度。
- 主榜和各对局分栏展示每条进化分支的最终形态和 Mega，包括原始回归、无进化的物种和独立最终形态。完整候选池用于归一化和模拟。没有可用伤害招式的宝可梦（如百变怪）、事件专用副本和 27 个外观型未知图腾字母形态（ID 20101–20127）均在候选池和对手池之外。基础未知图腾保留。
- 竞技塔与地下按客户端原始进化图，从符合各玩法条件的完全进化基础形态取样。多边兽（ID 137）因原始进化图含 137 → 233 而排除。榜单收录还考虑家族关系，如多边兽２型仍可作为对手。
- 等级 100 的基础数值为 `HP = 2 * baseHP + 110`，其余五项为 `2 * base + 5`，再乘客户端排名倍率 `rankStat` 的排名次方（当前 `rankStat = 1.15`）与候选闪光倍率（如适用）。用于防守比值的有效 HP 取该等级 100 HP 数值；击杀回合、Boss 战斗 HP、地下、竞技塔和联盟的 HP 消耗使用战斗 HP，即有效 HP 再乘 `min(hpLevelMax, 1 + hpLevelScale * L / 100)`（当前 `hpLevelScale = 1.5`、`hpLevelMax = 2.5`），并在 Boss/传说区域外再乘 `hpBoost`（当前 `1.1`）。
- 伤害公式为 `((2L/5 + 2) * power * Atk/Def / 50 + 2) * STAB * 属性克制 * 命中率`；物理/特殊招式按分类取攻防，STAB 为 1.5。命中率使用客户端 `ACC_CURVE` 调整，状态招式使用自身命中率；多段招式的威力按客户端倍率折算期望总威力；被禁用、被覆盖和签名招式的加成以当前客户端配置为准。速度比较中，胜出记 1、同速记 0.5、落后记 0。
- 跨对手的回合数与承伤采用加权几何平均，让 ×2 与 ×0.5 的克制关系对称抵消。竞技塔和地下在零直接伤害时仍结算可生效的灼伤与中毒。无法击倒对手时按游戏的 200 回合上限处理。对手完全打不动候选时，单次承伤按最小值 1 处理。

### 满配榜（R5 + 闪光图鉴满进度 + 单味拉满）

- 每个形态使用固定的推荐口味，1 个喜欢口味拉满（当前 +20%），另有 1 个讨厌口味（当前 −20%）。对局分采用完整满配候选名单的中位数归一化。
- 卡片显示当前筛选范围内的名次。按名称或编号搜索时保留搜索前的名次。

### Overall（总览）

Boss 战、地下、竞技塔、联盟分别占 **2、2、1、1 份**。默认勾选前三项，总分为 `(2 × Boss 战 + 2 × 地下 + 竞技塔) / 5`，权重分别为 40%、40%、20%。全选时再加上联盟分，分母为 6。竞技塔和联盟的分差较大，给这两项较小的权重能让各玩法对总分差异的贡献更接近。

至少勾选一个玩法。只计入已选且有分数的玩法，零分也计入。总分直接取各项分数与份数乘积之和除以有效份数之和，使用展示舍入前的模式均分。例如只选地下和竞技塔，得分分别为 110 和 160 时，总分为 `(2 × 110 + 160) / 3 ≈ 126.7`。

### 详情能力与推荐口味

- 能力横条默认显示满配数值。可分别切换 R5 和推荐口味来预览能力变化，闪光与阿尔宙斯的收集加成保持不变。预览不影响评分和排名。排名、闪光、收集和口味倍率相乘，最后向下取整。口味不影响 HP。例如满配闪光个体喜欢的能力在 R5 基础上乘 1.2 × 1.2，讨厌的能力乘 1.2 × 0.8。
- 口味收益的对照组和试验组都使用满配榜的闪光条件。联盟也重新计算满配闪光条件下的 R5 中性口味对局中位数。
- **一只形态，一套配方。** 离线枚举 20 组不同的喜欢项与讨厌项。每组沿用完整 R5 中性阵容的对局中位数，逐玩法减去同一形态的 R5 中性分。口味综合收益固定按 Boss 战、地下、竞技塔、联盟 2∶2∶1∶1 计算，只计有数据的玩法。切换玩法、地区或筛选条件都不会改变推荐。
- **先选通用配方。** 在各玩法都不低于中性的组合中，选综合收益最高的一组。若每组都有掉分，先把最差一项的损失降到最低，再比综合收益，不再调整强项。综合收益相同优先上次正式发布的配方，再按固定枚举顺序选择。
- **兼顾强项。** 看各玩法 R5 中性分在未筛选的上榜形态中排第几，同分并列。最佳名次唯一时，取该玩法分数最高的合格配方，同分优先综合收益高者。合格要求各项都不低于中性，且相对通用配方综合少不超过 0.25 分、任一玩法少不超过 1 分。强项至少多得 0.25 分才采用这项调整。并列强项和未上榜形态跳过调整。
- **减少重复培养。** 按形态 ID 查找上一次正式发布的推荐。旧配方符合上述条件，且强项比拟选方案落后不足 0.25 分时，优先保留。没有唯一强项时也保留合格的旧配方。新增形态跳过保留步骤。两个损失上限的比较对象是本次通用配方，旧版本的分差可能更大。
- **读懂浮窗和详情。** 两列收益都以该形态的 R5 中性口味为基准。浮窗和详情页「概览」都用绿色表示喜欢、红色表示讨厌。「推荐收益」显示推荐组合在该玩法的预计加减分。推荐组合在 20 组中得分最高或并列最高时，「最优组合」栏只显示「已最优」。其他情况下会列出最优组合及其收益，喜欢在前，讨厌在后。例如两列分别为 +2.32 和 +3.04，专练该玩法预计能再多得 0.72 分。单项最优可能降低其他玩法的分数，满配榜仍采用综合推荐。

### Bosses（Boss 战）

「Boss 复盘」解释选中形态对当前 Boss 的每回合估算。输出按 Boss 战斗 HP 的百分比显示，直伤按最佳招式归为物理或特殊，并扣除状态招式占用的行动。承伤按每回合的 HP 点数显示，已计入普攻分摊、反击倍率和爆发频率。两条色带分别以这只宝可梦的预计总输出和总承伤为 100%。复盘使用已生成的对局明细，不读取玩家战报，切换 Boss 不影响排名。

- 覆盖当前客户端地区与传说 Mega 的精英 5 阶 Boss。Boss 能力按 R5 计算。六人战的 Boss HP 为 R5 单体战斗 HP × (1 + enemyHpPerAlly × 5) × 对应精英 HP 倍率。普攻、反击和爆发共用对应的精英伤害倍率。普攻平均每 6 次落到候选一次，反击倍率为 ×0.3，估算按六名队员均在场计算，每 8 次有效受击触发全队爆发。目标免疫指定爆发招式时，估算会选能打中目标的招式。
- AI 每回合以 30% 概率重新选择最后一个当前可施加的状态招式，否则使用期望伤害最高的攻击招式。主要状态（灼伤、中毒、麻痹、睡眠、冰冻）同时只能存在一种，混乱可叠加；属性免疫按客户端规则。一般规则下，麻痹持续 3 回合，每回合有 25% 概率跳过行动（`FULL_PARA_CHANCE = 0.25`）；Boss 评分改用独立的当前客户端常量 `BOSS_STATUS.PARA_BLOCK = 0.2`，即麻痹中的 Boss 有 20% 概率无法反击，不使用 25% 的反击格挡。灼伤/中毒每回合造成 1/8 最大 HP 伤害并持续 5 回合，Boss 为每回合 1/60、持续 4 回合；睡眠持续 1–3 回合；冰冻每回合 20% 解冻；混乱持续 2–5 回合并有 33% 自伤。
- 精英 5 阶 Boss 的所有状态概率再 ×0.6（`ELITE.RESIST`）；Boss 身上重复施加的睡眠、冰冻或麻痹按客户端 `STATUS_RESIST` / `BOSS_STATUS.FADE` 衰减。睡眠/冰冻与混乱折减 Boss 普通攻击，睡眠/冰冻与麻痹按 `BOSS_STATUS.PARA_BLOCK = 0.2` 折减反击；全队爆发按固定频率结算。
- 进攻原始值 = 每回合直接伤害占 Boss 最大 HP 的比例 × `(1 − 状态招式占比)` + 持续伤害权重 × Boss tick（当前 1/60）；防守原始值 = 候选有效 HP / 每回合期望承伤。每个 Boss 在完整候选名单上分别归一化进攻与防守；Bosses 模式分是全部 Boss 的归一化进攻均分与防守均分的平均。

### Underground（地下）

- 地下主榜对勾选的生态等权取平均。每个生态分为该生态的进攻分和防守分的平均值。清空选择时使用全部生态的均分。名称和图鉴编号搜索保留当前榜单名次。
- 每个生态包含三种属性，每种属性出现在两个生态中。每个生态都有野生池和守卫池。野生池由客户端标记可作地下对手、与生态属性有交集、且非传说、非幼年、已完全进化的基础形态组成，双属性只会记一次；每 10 场普通战后出现一次守卫（占 1/11 权重），守卫全属性 ×2。
- 单个生态的原始值为：进攻 = `1 / 加权几何平均回合数`，防守 = `有效 HP / 加权几何平均承伤`。两项分别按完整候选名单归一化，取平均后再对全部生态汇总；单只生态评分使用生态对手池，不叠加层数缩放。
- 队伍连战模拟从第 100 层开始并模拟到第 500 层，受客户端 FLOORS 上限约束。对手从 100 层起每 50 层提升 1 个排名，最高排名 5。超过 350 层后，在 ×1.15⁵ 之上再乘 1 + 0.01 × (层数 − 350)。按 EXTRA_FIGHTS 在第 250 层后逐步增加野战，400 层起每层增加两场。额外野战先于营地回血和守卫战。非守卫层以 17% 概率出现营地，守卫战前回满 HP。HP 跨战斗继承，状态、速度、命中和属性都会影响消耗。
- 每队 3 只，最多一只 Mega，同时遵守客户端 single 形态互斥和 teamApart 约束。先为全部生态分配 A 队，目标是让总层数尽可能高，再从剩余宝可梦中分配 B 队。所有生态的 A/B 队成员互不重复。每个生态展示最佳三人队与 A/B 队。

### Tower（竞技塔）

- 竞技塔、总览和推荐口味均按第 200 层的对手强度评分。对手池来自 18 个属性的 153 个无序属性组合（18 选 2），每个组合等权；普通池在该主题内均匀抽取。每 10 层一次的主题 Boss 池占 10% 权重，从该主题基础种族值总和前 8 名的宝可梦中抽取。
- 对手强度按客户端曲线 `[[35,0],[65,3],[85,6],[160,15]]` 计算。第 200 层沿最后一段斜率外推，取整后为 19 点。3 名队员各升到 R5 用掉 15 点，多出的 4 点按 `OVER_PT = 0.1` 加成，最终能力倍率为 `1.15^5 × (1 + 4 × 0.1) ≈ 2.816`。评分忽略客户端 `TOWER.BOSS` 的额外 +2 排名点。
- 单场耗血以自身战斗 HP 为单位。击杀所需行动回合限制在 1–200，因状态损失行动的比例最高取 0.95。令 `T = 行动回合 / (1 − 损失比例)`，先手、同速、后手的 `F` 分别取 1、0.5、0。单场耗血 `Cⱼ = ((T − F) × 每次直接承伤 + T × 每回合状态伤害) / 自身战斗 HP`。直接承伤倍率取 1。耗血可以超过一条满血。
- 把各对手的遭遇概率记为 `wⱼ`，总和为 1。平滑耗血 `C = exp(Σ wⱼ ln(1 + Cⱼ)) − 1`。加 1 让零耗血的对局也能参与几何平均，并减小极端高消耗对局的影响。原始效率 `x = 1 / C`，按完整候选池的效率中位数归一化到 0–200。整池耗血为零时得 200 分。
- 排名使用效率分，详情的进攻、防守、速度分用于解释表现。对局页列出击杀所需行动回合最多和单场耗血最高的对手。

### League（联盟）

- 覆盖当前客户端各地区的四天王与冠军训练家。对手按排名 5（全属性 ×1.15⁵）计算；训练家队伍按客户端缩放：HP × `GYM_HP_MULT`（1.3）× 训练家强度 × `(6 / 队伍人数)^GYM_TEAM_EXP`（0.7），伤害 × `GYM_DAMAGE`（1.3）× 训练家强度。
- 每个训练家独立结算，开战前回血。击倒所需命中次数用伤害浮动和暴击的固定种子样本估算，受客户端的 200 回合上限约束。精英状态抗性应用于受招的训练家一方。单挑整队的 HP 消耗是各对手的消耗之和，原始值是总消耗的倒数（零消耗记为无穷大）。按训练家在完整候选名单上归一化，再对全部训练家取平均。
- 每队最多一只传说/幻之宝可梦的规则沿用客户端队伍，并在页面中说明。

### 数据、构建与版本

- 每次构建都从 `https://pokecatch-online.pages.dev/boot.js` 解析当前客户端 bundle 与 `en`、`zh-Hans`、`zh-Hant` 三个语言包，只解析声明式字面量，不执行游戏客户端代码。原始输入保存在被 gitignore 的 `dev/local/`，仓库提交派生的 `docs/scores.js`、`docs/matchups/` 和 `docs/locales/*.names.js`；各语言界面词典位于 `docs/locales/*.ui.js`。
- `docs/scores.js` 的 `window.SCORES.meta` 是构建元数据来源，记录站点版本、构建日期、客户端版本、客户端完整 SHA-256 与 `packs` 中全部语言包的 SHA-256；页头显示站点版本、构建日期、客户端版本和客户端 SHA 前 8 位（悬停显示完整值）。当前值请直接查看页头或 `window.SCORES.meta`，本文档不复制会随更新变化的具体日期、版本或哈希；数据规模同样以生成数据和页面副标题为准。
- GitHub Actions 的数据更新由 `workflow_dispatch` 手动触发。下载、生成、测试和新鲜度检查全通过后，工作流提交榜单、对局文件与语言名称资源。对局文件名含内容版本，确保每个榜单快照加载配套的明细；界面与名称资源按当前语言按需加载。

### 限制

- 不读取存档或盒子，不提供按盒子评分、账号、登录、云同步或扩展联动。
- 这是期望值模型。以当前客户端常量、平均命中和伤害浮动估算表现。性格、好友加成、玩家操作和逐场随机波动均在模型范围之外。
- 招式按固定威力估算。根据异常状态或剩余 HP 变化的威力、队员倒下后的怒气加速，以及阿尔宙斯在战斗中的自动换形态与世界团体战专属机制均在模型范围之外。
- 游戏更新可能改变属性、招式、Boss、生态、竞技塔或联盟数据，从而改变分数和排名；不同构建日期的分数不保证可比，请先对齐页头的构建日期、客户端版本与客户端 SHA。
- 覆盖范围取决于当前客户端：某个地区在某模式没有数据时不会出现在该模式；界面与游戏内名称支持简体中文、繁体中文与英文，并按当前语言按需加载。本项目仅参考公开站点的功能与评分口径，不复用其源码或生成数据。

## English

PokeCatch Scorer loads precomputed max-build averages from `docs/scores.js`. It loads per-opponent grades, form details, and move data from `docs/scores/` and matchup details from `docs/matchups/` as needed. All rankings are recomputed from the current public game client. Rankings do not require saves, sign-in, account access, or game APIs. The Daily overview popover fetches the public daily file on demand and locally calculates weather Mega encounters and market rush hours (2.5× shiny trade speed) for the next 24 hours. The Tuesday Legendary Mega section lists every opponent available that week. This data does not affect scores.

### 0–200 normalization

PokeCatch Scorer uses a relative **0–200** scale. For each matchup, the median (`median`) of positive finite raw values is taken over the full, unfiltered candidate roster for that matchup, then normalized with:

`200 * x^k / (x^k + median^k)`, where `k = log2(3)` (about 1.585).

- When `x` equals the median, the grade is 100, so `median = 100`; twice the median maps to 150 and half the median maps to 50.
- `x = 0` or any non-positive finite value maps to 0; `x = infinity` (for example, stable immunity or an unbreakable matchup) maps to 200.
- Every boss, biome, trainer, or Tower opponent pool is normalized separately over the full candidate roster. Search, type, rarity, and Mega toggles select which Pokémon appear. Bosses and League rankings aggregate the normalized matchup grades for the selected region.
- Bosses, Underground, and League average each available component over matchups in scope, then average those components. Tower pools HP costs across encounters before normalizing efficiency. Overall uses a weighted average of the mode scores.

### Candidate assumptions and shared values

- All rankings use level 100, rank 5 (R5), the recommended tastes and a complete regional Shiny Dex for every available Shiny form, including Legendary, Mythical and Mega Pokémon. Arceus and its plate forms also receive the collection multiplier for all 18 forms at R5 (currently ×1.2). All opponents are non-Shiny.
- Each 10% of regional Shiny Dex completion currently adds 2% to all six stats of that region's Shiny Pokémon, up to +20% (`SHINY_DEX.MAX`). A Mega uses its base species' region. Legendary, Mythical and quest Pokémon are excluded from the completion count, but their Shiny forms receive the bonus. Actual bonuses depend on the player's progress in each region.
- Public leaderboards and matchup columns show the final form of every evolution branch and Mega forms, including Primal forms, standalone species, and distinct final forms. Normalization and simulation use the complete candidate roster. The roster and opponent pools exclude Pokémon without a usable damaging move (such as Ditto), event-only entries, and the 27 cosmetic Unown letter forms (IDs 20101–20127). Base Unown remains.
- Tower and Underground draw from eligible fully evolved base species in the raw client evolution graph. Porygon (ID 137) is excluded from both pools because the graph includes 137 → 233. Public ranking eligibility also considers family links, so Porygon2 remains available as an opponent.
- Level-100 base stats are `HP = 2 * baseHP + 110` and `2 * base + 5` for the other five stats, then multiplied by the client rank multiplier `rankStat` raised to the rank (currently `rankStat = 1.15`) and the candidate shiny multiplier where applicable. Defense ratios use effective HP, which is that level-100 HP value. KO rounds, boss battle HP, and Underground, Tower and League HP costs use battle HP: effective HP multiplied by `min(hpLevelMax, 1 + hpLevelScale * L / 100)` (currently `hpLevelScale = 1.5`, `hpLevelMax = 2.5`), and outside the boss/legend zone also by `hpBoost` (currently `1.1`).
- Damage uses `((2L/5 + 2) * power * Atk/Def / 50 + 2) * STAB * type effectiveness * accuracy`; physical and special moves use their matching attack and defense stats, and STAB is 1.5. Accuracy is adjusted with the client's `ACC_CURVE`, status moves use their own accuracy, multi-hit power is converted to expected total power with client multipliers, and blacklist, power-override, and signature-move bonuses follow current client configuration. Speed comparisons score 1 for a win, 0.5 for a tie, and 0 for a loss.
- Rounds and incoming damage across opponents use weighted geometric means so ×2 and ×0.5 matchups cancel symmetrically. Tower and Underground count applicable burn and poison even when direct damage is zero. An unbreakable matchup uses the game’s 200-round cap. When an opponent cannot damage the candidate at all, the single-hit incoming floor is 1.

### Max-build board (R5 + complete Shiny Dex + one maxed flavor)

- Each form uses one fixed recommendation with one maxed liked flavor (currently +20%) and one disliked flavor (currently −20%). Each matchup uses the median of the full max-build roster.
- Cards show ranks within the current filters. Name and number searches preserve those ranks.

### Overall

Bosses, Underground, Tower and League carry **2, 2, 1 and 1 shares** respectively. The default selection scores `(2 × Bosses + 2 × Underground + Tower) / 5`, giving the three modes weights of 40%, 40% and 20%. Selecting all four adds League to the numerator and brings the divisor to 6. Tower and League scores have a wider spread. Giving each a smaller weight balances their contributions to variation in overall scores.

Select at least one mode. Only selected modes with a score contribute their shares, including true zero scores. Divide the sum of weighted mode scores by their total shares, using mode averages before display rounding. For example, selecting Underground at 110 and Tower at 160 gives `(2 × 110 + 160) / 3 ≈ 126.7`.

### Detail stats and recommended tastes

- Stat bars show the max build by default. Preview R5 and the recommended tastes independently with fixed Shiny and Arceus collection bonuses. Preview settings leave scores and ranks unchanged. Rank, Shiny, collection and taste multipliers apply before rounding down. Tastes leave HP unchanged. For example, at max build a Shiny Pokémon's liked stat gets a multiplier of 1.2 × 1.2 on top of R5, and the disliked stat gets 1.2 × 0.8.
- Both sides of each taste comparison use the max-build Shiny assumptions. League also recomputes its neutral R5 matchup medians with those bonuses.
- **One pair per form.** Evaluate all 20 distinct liked and disliked pairs offline using the full neutral R5 roster's matchup medians. Subtract the same form's neutral R5 grade in each mode. Overall taste gain always weights Bosses, Underground, Tower and League by 2, 2, 1 and 1, using all available modes. Changing modes, regions or filters leaves the pair unchanged.
- **Choose a general pair first.** Maximize overall gain among pairs that hold or improve every mode versus neutral. If every pair loses points somewhere, minimize the loss in the worst mode, then maximize overall gain and skip specialization. Break equal overall gains by preferring the pair from the last published release, then fixed enumeration order.
- **Consider the strongest mode.** Rank each neutral R5 mode score among unfiltered public forms, sharing ranks on ties. For a unique best rank, prefer the highest score in that mode among eligible pairs, breaking ties by overall gain. Eligible pairs hold every mode versus neutral and trail the general pair by at most 0.25 points overall and 1 point in any mode. Specialize only for a gain of at least 0.25 points in the strongest mode. Skip this step for tied best ranks and unranked forms.
- **Limit retraining.** Look up the last published recommendation by form ID. Keep it if eligible and less than 0.25 points behind the proposed pair in the strongest mode, or if eligible with no unique strongest mode. New forms skip this step. The loss limits refer to the current general pair. Differences from a previous release can be larger.
- **Reading the comparison.** The popover and details compare both pairs against the same form's neutral R5 score. When the recommended pair ranks first or ties for first among all 20 pairs in a mode, both views show its gain and “Already optimal”. Otherwise, both show the best pair and its gain, with the liked flavor first in green and the disliked flavor second in red. For example, gains of +2.32 and +3.04 mean specializing could add another 0.72 points in that mode. Other modes may lose points, so the max-build board keeps the overall recommendation.

### Bosses

Boss recap shows the selected form’s expected results per round against one boss. Damage dealt is a percentage of the boss’s battle HP. The best attack determines the physical or special category, with time spent on status moves deducted. Incoming damage is measured in HP per round and accounts for targeting, counter strength and burst frequency. Each bar adds up to 100% of that Pokémon’s own damage dealt or taken. The recap uses precomputed matchup data. It reads no player history, and changing the boss leaves ranks unchanged.

- Covers the client’s Elite tier-5 regional and Legendary Mega bosses. Boss stats use rank 5. In a six-member fight, boss HP is its rank-5 battle HP × (1 + enemyHpPerAlly × 5) × the applicable Elite HP multiplier. The Elite damage multiplier applies to normal attacks, counters, and bursts. A normal attack reaches the candidate on average once per six hits, counters use a ×0.3 multiplier, and every eight eligible hits triggers a full-team burst with all six allies active. When the target is immune to the scripted burst, the estimate uses an attack that can hit it.
- Each turn the AI has a 30% chance to re-pick the last currently applicable status move; otherwise it uses the attack with the highest expected damage. Major statuses (burn, poison, paralysis, sleep, freeze) are mutually exclusive while confusion can stack; type immunities follow client rules. Under the general rules, paralysis lasts 3 turns and has a 25% chance per turn to skip the action (`FULL_PARA_CHANCE = 0.25`); Boss scoring instead uses the separate current-client constant `BOSS_STATUS.PARA_BLOCK = 0.2`, giving a paralysed boss a 20% chance to fail its counter, not a 25% counter block. Burn and poison deal 1/8 max HP per round for 5 rounds, or 1/60 per round for 4 rounds on bosses; sleep lasts 1–3 rounds; freeze has a 20% thaw chance per round; confusion lasts 2–5 rounds with a 33% self-hit chance.
- Elite tier-5 bosses multiply all status chances by 0.6 (`ELITE.RESIST`); repeated sleep, freeze, or paralysis on a boss fades according to client `STATUS_RESIST` / `BOSS_STATUS.FADE`. Sleep/freeze and confusion reduce the boss's normal attacks, sleep/freeze and paralysis (`BOSS_STATUS.PARA_BLOCK = 0.2`) reduce counters, and the full-team burst resolves at a fixed frequency.
- Raw offense = per-round direct damage share of the boss's maximum HP × `(1 − status move share)` + damage-over-time weight × boss tick (currently 1/60). Raw defense = candidate effective HP / expected incoming damage per round. Each boss normalizes offense and defense separately over the full candidate roster; the Bosses mode score averages the all-boss normalized offense mean and defense mean.

### Underground

- The Underground ranking weights each selected biome equally. Each biome score averages its offense and defense grades. Clear the selection to rank by the average across all biomes. Searching by name or Pokédex number preserves positions in the current ranking.
- Each biome covers three types and has a wild pool and a guard pool. Each type appears in two biomes. The wild pool contains client-flagged Underground opponents that share a biome type and are non-Legendary, non-baby, fully evolved base species; dual-type species appear once. Every 10 normal fights triggers a guard (1/11 weight), and guards get ×2 to all stats.
- For one biome, raw offense = `1 / weighted geometric mean rounds`, and raw defense = `effective HP / weighted geometric mean incoming`. Both are normalized over the full candidate roster and averaged, then aggregated across all biomes. Individual biome scores use the biome opponent pool without floor scaling.
- Team endurance runs from floor 100 through floor 500, subject to the client’s FLOORS limit. Opponents gain one rank per 50 floors after floor 100, up to rank 5. Above floor 350, the rank-5 multiplier is further scaled by 1 + 0.01 × (floor − 350). EXTRA_FIGHTS adds more wild encounters after floor 250, reaching two extra fights per floor from floor 400. Extra fights precede camp healing and guard fights. Non-guard floors have a 17% chance of a camp, and guard fights start at full HP. HP carries between encounters, with status, speed, accuracy, and types affecting the cost.
- Teams have 3 members and at most one Mega, subject to the client’s single form exclusivity and teamApart restrictions. Team A is chosen across all biomes with the goal of maximizing total depth. Team B uses the remaining roster. No member repeats across any A or B team. Each biome displays its best trio and its A and B teams.

### Tower

- Tower rankings, Overall scores and taste recommendations all use floor 200 for Tower opponents. The opponent pool covers the 153 unordered type pairs formed by 18 types (18 choose 2), with equal weight per pair and uniform draws from the ordinary pool for that theme. A themed boss pool every 10 floors carries 10% weight and draws from the top 8 species in the theme by base stat total.
- Opponent strength follows the client rank curve `[[35,0],[65,3],[85,6],[160,15]]`. Extending the last segment to floor 200 and rounding down gives 19 points. Three team members use 15 points to reach R5. The four extra points use `OVER_PT = 0.1`, giving a stat multiplier of `1.15^5 × (1 + 4 × 0.1) ≈ 2.816`. Scoring ignores the extra two rank points from `TOWER.BOSS`.
- Each encounter costs a fraction of the candidate’s battle HP. Clamp actions to KO to 1–200 and the fraction of actions lost to status to at most 0.95. Let `T = actions / (1 − lost fraction)` and let `F` be 1 for moving first, 0.5 for a tie and 0 for moving last. The encounter cost is `Cⱼ = ((T − F) × direct damage per hit + T × status damage per turn) / candidate battle HP`. Tower uses a direct damage multiplier of 1. Costs can exceed one full HP bar.
- With encounter weights `wⱼ` summing to 1, smoothed cost is `C = exp(Σ wⱼ ln(1 + Cⱼ)) − 1`. Adding 1 includes zero-cost encounters in the geometric mean and reduces the impact of extreme costs. Normalize efficiency `x = 1 / C` around the full candidate roster’s median efficiency on the 0–200 scale. Zero cost across the entire pool scores 200.
- Efficiency determines the ranking. Offense, defense and speed grades provide context in the details. Matchups show opponents requiring the most actions to defeat and those costing the most HP.

### League

- Covers each region's Elite Four and Champion trainers in the current client. Opponents use rank 5 (×1.15⁵ all stats). Trainer teams are scaled with client values: HP × `GYM_HP_MULT` (1.3) × trainer power × `(6 / team size)^GYM_TEAM_EXP` (0.7), and damage × `GYM_DAMAGE` (1.3) × trainer power.
- Each trainer is resolved independently and heals before the fight. Hits to KO are estimated from seeded damage and critical-hit rolls, subject to the client’s 200-round limit. Elite status resistance applies when the trainer’s Pokémon receives a status effect. A candidate’s solo HP cost is summed across the opposing team. The raw score is the inverse of that total, or infinity at zero cost. Scores are normalized per trainer over the full candidate roster and then averaged.
- The client rule of at most one Legendary/Mythical Pokémon per team is preserved and stated in the UI.

### Data, build, and versioning

- Every build resolves the current client bundle and the `en`, `zh-Hans`, and `zh-Hant` language packs from `https://pokecatch-online.pages.dev/boot.js`, parsing declarative literals only without executing game client code. Raw inputs stay in gitignored `dev/local/`. The repository tracks generated `docs/scores.js`, `docs/matchups/`, and `docs/locales/*.names.js`; hand-authored UI dictionaries live in `docs/locales/*.ui.js`.
- `window.SCORES.meta` in `docs/scores.js` is the source of build metadata: site version, build date, client version, full client SHA-256, and the `packs` map of language-pack SHA-256 values. The header displays the site version, build date, client version, and the first 8 characters of the client SHA (hover for the full value). Read the header or `window.SCORES.meta` for current values; this guide does not copy update-sensitive dates, versions, or hashes. Dataset counts likewise come from the generated `docs/scores.js` payload and the page subtitles.
- The GitHub Actions update runs on `workflow_dispatch` and commits the rankings, matchup files, and localized name assets after fetch, update, tests, and the freshness check all pass. Matchup filenames include content revisions so each ranking snapshot uses the matching details; locale UI and name assets load on demand for the active language.

### Limitations

- It does not read saves or boxes and offers no box-based advice, account, login, cloud sync, or extension integration.
- This expected-value model estimates performance from current client constants and average accuracy and damage rolls. Natures, friendship bonuses, player skill, and individual battle rolls are outside the model.
- Rankings use fixed move power. Power changes based on status or remaining HP, faster rage gain after allies faint, automatic Arceus form switching, and the separate Arceus World Boss mechanics are outside the model.
- Game updates can change types, moves, bosses, biomes, Tower floors, or League data, which changes grades and rankings. Scores from different build dates are not guaranteed comparable; match the build date, client version, and client SHA shown in the header first.
- Coverage depends on the current client: a region without data for a mode is omitted from that mode. The UI and in-game names support Simplified Chinese, Traditional Chinese, and English, loaded on demand for the active language. This project references the public site only for feature parity and scoring conventions and does not reuse its source code or generated data.

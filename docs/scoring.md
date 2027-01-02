# Scoring Guide / 评分说明

## 简体中文

PokeCatch Scorer 在首屏加载 `docs/scores.js` 中离线预计算的满配汇总分，按需加载 `docs/scores/` 中的玩法分栏、形态详情和招式表，以及 `docs/matchups/` 中的对局明细。完整榜单由当前公开游戏客户端重新计算，不读取存档、不登录、不接账号，也不调用游戏 API。站名旁的「今日速览」按需读取游戏公开的每日文件，并按客户端规则在本地计算天气 Mega 和未来 24 小时的市场火爆时段（异色交换速度 2.5×）。活动数据不参与评分。

### 0–200 归一化

PokeCatch Scorer 使用 **0–200** 相对评分。对每场对局，先在该场战斗的完整未筛选候选名单中计算正向有限原始值的中位数（`median`），再用以下公式归一化：

`200 * x^k / (x^k + median^k)`，其中 `k = log2(3)`（约 1.585）。

- 当 `x` 等于原始值中位数时分数为 100；两倍中位数为 150，一半中位数为 50。
- 有效的 `x = 0` 记 0；某个对局没有正值时，所有有效值记 0。缺失或无效输入单独报告，地下原队平均层数为零、联盟消耗回合为零等无效分母会使离线评估报错。
- 每个 Boss、生态、训练家或竞技塔对手池都在完整候选名单上单独归一化。搜索、属性、稀有度和 Mega 开关决定显示哪些候选。Boss 战和联盟的地区筛选按该地区的已归一化对局分生成榜单。
- Boss 战对每个 Boss 的胜率与效率贡献分别归一化后按 70% / 30% 合并。地下按生态、联盟按训练家分别归一化，竞技塔按完整对手池的效率归一化。玩法内对所选对局等权平均，总览对玩法分加权平均，仅展示时舍入。

### 候选假设与公共数值

- 所有榜单均采用等级 100、排名 5（R5）和推荐口味。所有可获得闪光的形态（包括传说、幻之和 Mega）按所属地区闪光图鉴满进度计算。阿尔宙斯的闪光图鉴加成和全形态 R5 收集加成相乘，倍率为 1.2 × 1.2。模拟对手均为非闪光。
- 目前地区闪光图鉴每完成 10%，该地区的闪光个体六项能力各提升 2%，满进度为 +20%（`SHINY_DEX.MAX`）。Mega 使用原物种的地区。传说、幻之及任务宝可梦不计入收集进度，其闪光个体仍享受加成。站内统一采用上述榜单假设，实际加成取决于玩家的地区收集进度。
- 主榜和各对局分栏展示每条进化分支的最终形态和 Mega，包括原始回归、无进化的物种和独立最终形态。完整候选池用于归一化和模拟。没有可用伤害招式的宝可梦（如百变怪）、事件专用副本和 27 个外观型未知图腾字母形态（ID 20101–20127）均在候选池和对手池之外。基础未知图腾保留。
- 竞技塔与地下按客户端原始进化图，从符合各玩法条件的完全进化基础形态取样。多边兽（ID 137）因原始进化图含 137 → 233 而排除。榜单收录还考虑家族关系，如多边兽２型仍可作为对手。
- 等级 100 的基础数值为 `HP = 2 * baseHP + 110`，其余五项为 `2 * base + 5`，再乘客户端排名倍率 `rankStat` 的排名次方（当前 `rankStat = 1.15`）与候选闪光倍率（如适用）。用于防守比值的有效 HP 取该等级 100 HP 数值；击杀回合、Boss 战斗 HP、地下、竞技塔和联盟的 HP 消耗使用战斗 HP，即有效 HP 再乘 `min(hpLevelMax, 1 + hpLevelScale * L / 100)`（当前 `hpLevelScale = 1.5`、`hpLevelMax = 2.5`），并在 Boss/传说区域外再乘 `hpBoost`（当前 `1.1`）。
- 伤害公式为 `((2L/5 + 2) * power * Atk/Def / 50 + 2) * STAB * 属性克制 * 命中率`；物理/特殊招式按分类取攻防，STAB 为 1.5。命中率使用客户端 `ACC_CURVE` 调整，状态招式使用自身命中率；多段招式的威力按客户端倍率折算期望总威力；被禁用、被覆盖和签名招式的加成以当前客户端配置为准。速度比较中，胜出记 1、同速记 0.5、落后记 0。
- 早期单场估算的跨对手回合数与承伤使用加权几何平均，让 ×2 与 ×0.5 的克制关系对称抵消。旧估算保留用于诊断和合资格队友抽样，不作为新版主榜分数。模拟使用客户端的 200 回合上限，并处理可生效的状态伤害。

### 阿尔宙斯

- 阿尔宙斯以一般形态 493 作为唯一排名、归一化、队伍名额和通用口味标识。其他石板形态在详情中可查看，且不单独排名。旧石板详情链接定位到同一成员的对应形态，属性筛选命中任一可用形态时只返回一行。
- 初始为一般形态，遇敌按客户端规则选择可用形态，保留本体能力、口味和跨战生命比例，切换属性、招式及对应制裁光砾，换形不回血。一般场景与竞技塔使用各自的可用形态列表。选择比较双方满血无状态的预计击倒回合比值的 log₂，并给当前形态 0.05 的保留偏好。R5、闪光和收集加成按客户端规则相乘，不设额外排名折扣或分数上限。

### 满配榜（R5 + 闪光图鉴满进度 + 单味拉满）

- 每个形态使用固定的推荐口味，1 个喜欢口味拉满（当前 +20%），另有 1 个讨厌口味（当前 −20%）。对局分采用完整满配候选名单的中位数归一化。
- 卡片显示当前玩法和地区或生态范围内的名次。名称、编号、属性、稀有度和 Mega 筛选保留该名次。

### Overall（总览）

Boss 战、地下、竞技塔、联盟分别占 **2、2、1、1 份**。默认勾选前三项，总分为 `(2 × Boss 战 + 2 × 地下 + 竞技塔) / 5`，权重分别为 40%、40%、20%。全选时再加上联盟分，分母为 6。竞技塔在玩法内按理论上限折算，保留其差异并避免直接用击倒数与余血主导总榜。

至少勾选一个玩法。只计入已选且有分数的玩法，零分也计入。总分直接取各项分数与份数乘积之和除以有效份数之和，使用展示舍入前的模式均分。例如只选地下和竞技塔，得分分别为 110 和 160 时，总分为 `(2 × 110 + 160) / 3 ≈ 126.7`。

### 详情能力与推荐口味

- 能力横条默认显示满配数值。可分别切换 R5 和推荐口味来预览能力变化，闪光加成保持不变。预览不影响评分和排名。排名、闪光和口味倍率相乘，最后向下取整。排名和闪光影响 HP，阿尔宙斯还享有收集加成。例如满配闪光个体喜欢的能力在 R5 基础上乘 1.2 × 1.2，讨厌的能力乘 1.2 × 0.8。
- **第一批。** 枚举五项能力中不同的喜欢项与讨厌项共 20 组，并评估中性对照。参考队伍、对手、路线和随机种子保持一致。中性口味用于选择合法替换位置，也用于确定完整未筛选候选集的各对局中位数。各口味与同一中性基准比较，均采用相同的满配闪光条件。
- **选择通用口味。** Boss 战、地下、竞技塔按 2∶2∶1 计算综合分，联盟不参与通用口味的资格判断和排序。优先选三项均不低于中性的最高综合分。若没有合格组合，先让最差一项的损失最小，再比综合分。同分优先上次正式发布的同一形态配方，再按固定枚举顺序。切换玩法、地区、筛选或能力预览不改变通用口味。
- **独立复核。** 对有旧配方的形态，另用两批独立样本分别比较首批胜出配方、上次正式发布的旧配方和中性对照。每批也用中性口味选择合法位置。两批都要各自提高相对旧配方的综合分，合并两批原始结果重新计分还须至少提高 0.25 分，才更换旧配方。比较使用舍入前分数。没有旧配方时采用第一批胜出配方，未发布的本地结果不会写入发布历史。
- **最终计分。** 锁定最终推荐口味后，按每个对局的完整候选集和各自确定的口味重新计算中位数，再生成全部玩法和对局分。通用口味用于所有玩法。
- **单项比较。** 第一批确定各玩法的单项最优组合，使用该批的中性基准报告推荐收益和单项收益，包括联盟专项。相对中性、相对旧配方和专项比推荐多出的收益是不同的比较。专项口味只供参考，可能降低其他玩法的分数。

### Bosses（Boss 战）

- Boss 战主分 `g` 衡量换入六人队的胜率差和平均节省回合贡献。每个精英五阶 Boss 分别以 `1 + 胜率差` 和 `1 + 平均节省回合比例` 为原始输入，归一化后按 70% / 30% 合并。只有原队和新队都获胜的场次计入 `(原队回合 − 新队回合) / 较大回合数`，其他场次记 0 且计入平均分母。世界首领阿尔宙斯挑战独立于此对手池。
- 在同一参考队伍与随机条件下比较换人前后。队伍遵守客户端限制，包括最多一只 Mega 和精英五阶最多一只传说。双重冲突时换出冲突成员并补入合资格普通队员，无法合法替换时报告数据错误。参考队友从旧单场攻防估算的合资格强者中抽样，包含特殊名额空闲和占用的队伍。选择位置与评估使用独立随机种子。
- 模拟考虑状态、条件威力和 HP 相关招式，每次符合条件的反击按队伍上限 / 当前存活人数累积怒气。Boss 能力按 R5 计算，六人战 HP 为 R5 单体战斗 HP × (1 + enemyHpPerAlly × 5) × 对应精英 HP 倍率。普攻、反击和爆发使用对应精英伤害倍率。
- 一般规则下，麻痹持续 3 回合，每回合有 25% 概率跳过行动（`FULL_PARA_CHANCE = 0.25`）。Boss 的 `BOSS_STATUS.PARA_BLOCK = 0.2` 表示麻痹中的 Boss 有 20% 概率无法反击，不使用 25% 的反击格挡。重复施加的睡眠、冰冻或麻痹按客户端 `STATUS_RESIST` / `BOSS_STATUS.FADE` 衰减，精英五阶的状态概率按 `ELITE.RESIST` 调整。
- 旧单场进攻估算使用每回合直接伤害占 Boss HP 的比例、状态招式占用行动和持续伤害，防守估算使用有效 HP 与预计承伤。招式复盘、旧估算和原有队伍建议保留用于诊断和合资格队友抽样，不决定主分 `g`。
- 「Boss 复盘」按 Boss 战斗 HP 的百分比展示每回合预计输出，承伤以每回合 HP 点数展示，并计入普攻分摊、反击和爆发。旧估算中的普通攻击平均每 6 次落到候选一次，反击倍率为 ×0.3，每 8 次受击触发全队爆发。复盘用于解释招式和状态，不读取玩家战报。
- 客户端主要状态灼伤、中毒、麻痹、睡眠、冰冻互斥，混乱可叠加。一般灼伤和中毒每回合造成最大 HP 的 1/8 并持续 5 回合，Boss 为每回合 1/60、持续 4 回合。睡眠持续 1–3 回合，冰冻每回合 20% 解冻，混乱持续 2–5 回合并有 33% 自伤。

### Underground（地下）

- 地下主分 `g` 以三人队换人后平均通过层数 / 原队平均通过层数为输入，对每个生态单独归一化。详情可解释平均多过几层。所选生态等权平均，清空选择时使用全部生态的均分。名称和图鉴编号搜索保留当前榜单名次。
- 每条路线统计第 100 至 500 层的通过层数，按每 50 层一段估算耗血，保留守卫、营地、额外战斗和余血。分段期望伤害模型无法复现每个状态回合。每队最多一只 Mega，并遵守客户端 single 形态互斥和 teamApart 约束。队伍抽样和合法替换遵循对应玩法的客户端规则。
- 每个生态包含三种属性，每种属性出现在两个生态中。生态有野生池和守卫池。野生池由客户端标记可作地下对手、与生态属性有交集、且非传说、非幼年、已完全进化的基础形态组成，双属性只记一次。每 10 场普通战后出现守卫，守卫全属性 ×2。
- 对手从第 100 层起每 50 层提升 1 个排名，最高 R5。超过 350 层后，在 ×1.15⁵ 之上再乘 `1 + 0.01 × (层数 − 350)`。`EXTRA_FIGHTS` 在第 250 层后逐步增加野战，400 层起每层增加两场。额外野战先于营地回血和守卫战。非守卫层有 17% 概率出现营地，守卫战前回满 HP。
- 早期单场进攻 `1 / 加权几何平均回合数` 和防守 `有效 HP / 加权几何平均承伤`保留用于诊断和合资格队友抽样，不决定主分 `g`。
- 地下参考队优先选三批试算中平均通过层数较高的队伍。按固定生态顺序先分配 A 队，再分配 B 队，所有队员互不重复。如果已模拟的队伍都有成员冲突，就从该生态的单场攻防估算中选出合法队伍。

### Tower（竞技塔）

- 竞技塔的主分使用效率 `1 + (平均击倒数 + 平均剩余 HP 比例) / 4`。单只宝可梦连续挑战三只对手，倒下时剩余 HP 记 0。按完整候选集的效率中位数归一化，详情可同时比较平均击倒数和三连胜率。该效率折算分不能解释为胜率或全队能爬的层数。
- 竞技塔、总览和口味推荐均按第 200 层的对手强度评分。对手池来自 18 个属性的无序双属性组合，组合等权，普通池占 90%，主题 Boss 池占 10%。主题 Boss 从该主题基础种族值总和前 8 名的宝可梦中抽取。
- 对手强度按客户端曲线 `[[35,0],[65,3],[85,6],[160,15]]` 计算。第 200 层沿最后一段斜率外推，取整后为 19 点。三名队员各升到 R5 用掉 15 点，多出的 4 点按 `OVER_PT = 0.1` 加成，最终能力倍率为 `1.15^5 × (1 + 4 × 0.1) ≈ 2.816`。主题 Boss 额外获得 2 个排名点，能力倍率约为 3.218。
- 原有单场耗血、进攻、防守与速度估算可供诊断，不用于新版竞技塔排名。
- 单场耗血诊断令 `T = 行动回合 / (1 − 损失比例)`，先手、同速、后手的 `F` 分别取 1、0.5、0。耗血为 `Cⱼ = ((T − F) × 每次直接承伤 + T × 每回合状态伤害) / 自身战斗 HP`。旧对手池平滑耗血为 `C = exp(Σ wⱼ ln(1 + Cⱼ)) − 1`，其中遭遇权重之和为 1。

### League（联盟）

- 联盟主分 `o` 以单只宝可梦挑战每名训练家整队的通关次数 / 全部消耗回合为输入，按训练家在完整候选名单上归一化，再取平均。换训练家时回满 HP。详情可列通关率和联盟专项口味，总榜需手动勾选联盟才纳入其分数。
- 覆盖当前客户端各地区的四天王与冠军训练家。对手按排名 5（全属性 ×1.15⁵）计算，HP × `GYM_HP_MULT`（1.3）× 训练家强度 × `(6 / 队伍人数)^GYM_TEAM_EXP`（0.7），伤害 × `GYM_DAMAGE`（1.3）× 训练家强度。精英状态抗性应用于受招的训练家一方，每队最多一只传说/幻之宝可梦的规则沿用客户端。

### 队伍预测

- 各玩法页面按需加载独立的队伍预测文件。地区和生态筛选限定可选目标。搜索、属性、稀有度和 Mega 开关只筛选下方榜单。队伍预测不参与单只评分、口味选择或总览。
- 每次预测从全地区解锁的临时状态开始，开启自动换形，不借用好友。两套预设均为 100 级、R5。普通阵容从可排名的非传说、非 Mega 形态中选取，非闪光且口味中性。满配阵容包含全部可排名形态，采用闪光、满闪光图鉴和本次构建推荐的通用口味。阿尔宙斯集齐 R5 石板，仅占一个候选名额。
- 精英五阶 Boss 使用 `FightSearch` 搜索六人队，再通过 `odds` 用另一组种子复测 2,000 场。地下使用 `DepthSearch` 搜索三人队，从第 100 层出发，在 200 条路线中取最后通过楼层的均值，首层失败记为 99。精英五阶联盟使用 `RoadSearch` 搜索六人队，`tell` 将每名训练家各 400 场的胜率相乘来估计整区通关率，搜索与复测的样本可能重叠。
- 结果来自有限样本。即使显示 100% 仍可能失败。离线运行让搜索完成，游戏内按钮有时间限制。不同引擎对同速排序的处理也可能改变抽样结果和队伍。竞技塔继续使用单只耐力指标。

### 数据、构建与版本

- 每次构建都从 `https://pokecatch-online.pages.dev/boot.js` 解析当前客户端 bundle 与 `en`、`zh-Hans`、`zh-Hant` 三个语言包，主榜仅解析声明式字面量。队伍预测在完整 SHA-256 校验通过后，在独立的 JavaScript 环境运行已核对的客户端模块。原始输入保存在被 gitignore 的 `dev/local/`，仓库提交派生的 `docs/scores.js`、`docs/scores/`、`docs/matchups/` 和 `docs/locales/*.names.js`；各语言界面词典位于 `docs/locales/*.ui.js`。
- `docs/scores.js` 的 `window.SCORES.meta` 是构建元数据来源，记录站点版本、构建日期、客户端版本、客户端完整 SHA-256 与 `packs` 中全部语言包的 SHA-256；页头显示站点版本、构建日期、客户端版本和客户端 SHA 前 8 位（悬停显示完整值）。当前值请直接查看页头或 `window.SCORES.meta`，本文档不复制会随更新变化的具体日期、版本或哈希；数据规模同样以生成数据和页面副标题为准。
- GitHub Actions 的数据更新由 `workflow_dispatch` 手动触发。下载、生成、测试和新鲜度检查全通过后，工作流提交榜单、对局文件与语言名称资源。对局文件名含内容版本，确保每个榜单快照加载配套的明细；界面与名称资源按当前语言按需加载。

### 限制

- 不读取存档或盒子，不提供账号、登录、云同步或扩展联动。
- 单场估算使用期望值模型。以当前客户端常量、平均命中和伤害浮动估算表现。性格、好友加成、玩家操作和逐场随机波动均在模型范围之外。
- 游戏更新可能改变属性、招式、Boss、生态、竞技塔或联盟数据，从而改变分数和排名；不同构建日期的分数不保证可比，请先对齐页头的构建日期、客户端版本与客户端 SHA。
- 覆盖范围取决于当前客户端：某个地区在某模式没有数据时不会出现在该模式；界面与游戏内名称支持简体中文、繁体中文与英文，并按当前语言按需加载。本项目仅参考公开站点的功能与评分口径，不复用其源码或生成数据。

## English

PokeCatch Scorer loads precomputed max-build averages from `docs/scores.js`. It loads per-opponent grades, form details, and move data from `docs/scores/` and matchup details from `docs/matchups/` as needed. All rankings are recomputed from the current public game client. Rankings do not require saves, sign-in, account access, or game APIs. The Daily overview popover fetches the public daily file on demand and locally calculates weather Mega encounters and market rush hours (2.5× shiny trade speed) for the next 24 hours. This data does not affect scores.

### 0–200 normalization

PokeCatch Scorer uses a relative **0–200** scale. For each matchup, the median (`median`) of positive finite raw values is taken over the full, unfiltered candidate roster for that matchup, then normalized with:

`200 * x^k / (x^k + median^k)`, where `k = log2(3)` (about 1.585).

- When `x` equals the raw-value median, the grade is 100. Twice the median maps to 150 and half the median maps to 50.
- A valid `x = 0` scores 0. If a matchup has no positive values, all valid values score 0. Missing or invalid inputs are reported separately. Invalid denominators, such as zero average baseline Underground depth or zero League rounds, cause offline evaluation to fail.
- Every boss, biome, trainer, or Tower opponent pool is normalized separately over the full candidate roster. Search, type, rarity, and Mega toggles select which Pokémon appear. Bosses and League rankings aggregate the normalized matchup grades for the selected region.
- Bosses normalizes win-rate and efficiency contribution separately for each boss, then combines them at 70% / 30%. Underground normalizes per biome, League per trainer, and Tower over the complete opponent pool using efficiency. Matchups in scope are equally weighted within each mode. Overall weights the mode scores, and rounding is for display only.

### Candidate assumptions and shared values

- All rankings use level 100, rank 5 (R5), the recommended tastes and a complete regional Shiny Dex for every available Shiny form, including Legendary, Mythical and Mega Pokémon. Arceus combines the Shiny Dex bonus and the collection bonus for all 18 forms at R5, for a multiplier of 1.2 × 1.2. All opponents are non-Shiny.
- Each 10% of regional Shiny Dex completion currently adds 2% to all six stats of that region's Shiny Pokémon, up to +20% (`SHINY_DEX.MAX`). A Mega uses its base species' region. Legendary, Mythical and quest Pokémon are excluded from the completion count, but their Shiny forms receive the bonus. Actual bonuses depend on the player's progress in each region.
- Public leaderboards and matchup columns show the final form of every evolution branch and Mega forms, including Primal forms, standalone species, and distinct final forms. Normalization and simulation use the complete candidate roster. The roster and opponent pools exclude Pokémon without a usable damaging move (such as Ditto), event-only entries, and the 27 cosmetic Unown letter forms (IDs 20101–20127). Base Unown remains.
- Tower and Underground draw from eligible fully evolved base species in the raw client evolution graph. Porygon (ID 137) is excluded from both pools because the graph includes 137 → 233. Public ranking eligibility also considers family links, so Porygon2 remains available as an opponent.
- Level-100 base stats are `HP = 2 * baseHP + 110` and `2 * base + 5` for the other five stats, then multiplied by the client rank multiplier `rankStat` raised to the rank (currently `rankStat = 1.15`) and the candidate shiny multiplier where applicable. Defense ratios use effective HP, which is that level-100 HP value. KO rounds, boss battle HP, and Underground, Tower and League HP costs use battle HP: effective HP multiplied by `min(hpLevelMax, 1 + hpLevelScale * L / 100)` (currently `hpLevelScale = 1.5`, `hpLevelMax = 2.5`), and outside the boss/legend zone also by `hpBoost` (currently `1.1`).
- Damage uses `((2L/5 + 2) * power * Atk/Def / 50 + 2) * STAB * type effectiveness * accuracy`; physical and special moves use their matching attack and defense stats, and STAB is 1.5. Accuracy is adjusted with the client's `ACC_CURVE`, status moves use their own accuracy, multi-hit power is converted to expected total power with client multipliers, and blacklist, power-override, and signature-move bonuses follow current client configuration. Speed comparisons score 1 for a win, 0.5 for a tie, and 0 for a loss.
- Earlier single-match estimates use weighted geometric means for rounds and incoming damage so ×2 and ×0.5 matchups cancel symmetrically. These estimates remain for diagnostics and eligible teammate sampling, while the redesigned ranking uses the models below. Simulations apply the client’s 200-round cap and applicable status damage.

### Arceus

- Arceus uses its default form 493 as the single identity for ranking, normalization, team slots and the general taste. Other plate forms remain accessible in details and are not separately ranked. Old plate detail links resolve to that member's corresponding form, and a type filter matching any available form returns one row.
- It starts in its default form and selects an available form on encountering an opponent under client rules. It retains its base stats, tastes and HP fraction across fights, switching type, moves and the corresponding Judgment. Changing form does not heal it. Ordinary encounters and Tower use their respective available-form lists. Selection compares the log₂ ratio of expected knockout rounds with both sides at full HP and without status, with a 0.05 preference for keeping the current form. R5, Shiny and collection bonuses multiply under client rules, with no extra ranking discount or score cap.

### Max-build board (R5 + complete Shiny Dex + one maxed flavor)

- Each form uses one fixed recommendation with one maxed liked flavor (currently +20%) and one disliked flavor (currently −20%). Each matchup uses the median of the full max-build roster.
- Cards show ranks for the active mode and region or biome selection. Name, number, type, rarity and Mega filters preserve those ranks.

### Overall

Bosses, Underground, Tower and League carry **2, 2, 1 and 1 shares** respectively. The default selection scores `(2 × Bosses + 2 × Underground + Tower) / 5`, giving the three modes weights of 40%, 40% and 20%. Selecting all four adds League to the numerator and brings the divisor to 6. Tower uses its theoretical maximum to scale its raw efficiency within the mode, preserving its differences while preventing raw knockouts and remaining HP from dominating Overall.

Select at least one mode. Only selected modes with a score contribute their shares, including true zero scores. Divide the sum of weighted mode scores by their total shares, using mode averages before display rounding. For example, selecting Underground at 110 and Tower at 160 gives `(2 × 110 + 160) / 3 ≈ 126.7`.

### Detail stats and recommended tastes

- Stat bars show the max build by default. Preview R5 and the recommended tastes independently with a fixed Shiny bonus. Preview settings leave scores and ranks unchanged. Rank, Shiny and taste multipliers apply before rounding down. HP scales with rank and the Shiny bonus. Arceus also receives its collection bonus. For example, a max-build Shiny Pokémon's liked stat gets 1.2 × 1.2 on top of R5 and the disliked stat gets 1.2 × 0.8.
- **First batch.** Evaluate all 20 distinct liked and disliked pairs among the five stats and a neutral control. Reference teams, opponents, routes and random seeds are shared across comparisons. Neutral tastes select the legal replacement position and determine each matchup's medians over the full unfiltered candidate roster. All pairs use the same neutral baseline and max-build Shiny assumptions.
- **Choose the general taste.** Bosses, Underground and Tower use 2:2:1 shares. League is excluded from general taste eligibility and ordering. Select the highest overall score among pairs that do at least as well as neutral in all three modes. If none qualifies, minimize the loss in the worst mode, then maximize overall score. Break ties using the same form's last published pair, then fixed enumeration order. Mode, region, filter and stat-preview changes do not change the general pair.
- **Independent verification.** Use two additional independent batches to compare the first-batch winner, the last published pair and neutral for a form with a previous pair. Each batch also uses neutral tastes to select a legal position. Each batch must improve overall score against the previous pair, and rescoring the two batches' combined raw results must improve it by at least 0.25 points before replacing it. Compare unrounded scores. With no previous pair, use the first-batch winner. Unpublished local results do not enter publication history.
- **Final scoring.** Lock the final recommended pair for each candidate, then recompute the full candidate roster's matchup medians using those chosen pairs before producing every mode and matchup score. The general pair applies to every mode.
- **Mode comparisons.** The first batch determines each mode's best pair, with that batch's neutral baseline for recommended and optimal gains, including the League-specific pair. Gains versus neutral, versus the previous pair, and from specialization over the recommendation describe different comparisons. A mode-specific pair is informational and can lower other mode scores.

### Bosses

- The Boss primary score `g` measures the win rate difference and average rounds saved after substitution into a six-member team. For each elite tier-5 boss, the raw inputs are `1 + win rate difference` and `1 + average rounds saved ratio`. Normalize them separately and combine them at 70% / 30%. Count `(baseline rounds − replacement rounds) / larger round count` only when both teams win. Other trials contribute zero and remain in the denominator. The World Boss Arceus challenge is separate from this pool.
- Compare the original and replacement teams under the same reference team and random conditions. Client restrictions include at most one Mega and at most one Legendary for elite tier-5 fights. Resolve a double conflict by replacing conflicting members and adding an eligible ordinary teammate. Report a data error when no legal replacement exists. Sample eligible strong teammates from the earlier single-match offense and defense estimates, including teams with special slots free and occupied. Position selection and evaluation use independent seeds.
- Simulations account for status, conditional power and HP-dependent moves. Each eligible counter accumulates rage by team capacity / living members. Boss stats use R5, and six-member battle HP is R5 solo battle HP × (1 + enemyHpPerAlly × 5) × the applicable Elite HP multiplier. Normal attacks, counters and bursts use the applicable Elite damage multiplier.
- Under general rules, paralysis lasts 3 turns and has a 25% chance per turn to skip the action (`FULL_PARA_CHANCE = 0.25`). The boss constant `BOSS_STATUS.PARA_BLOCK = 0.2` gives a paralysed boss a 20% chance to fail its counter, not a 25% counter block. Repeated sleep, freeze, or paralysis on a boss fades according to `STATUS_RESIST` / `BOSS_STATUS.FADE`, and elite tier-5 status chances use `ELITE.RESIST`.
- Earlier solo offense estimates use direct damage as a share of boss HP, actions spent on status and damage over time. Defense estimates use effective HP and expected incoming damage. Move recaps, earlier estimates and existing team recommendations remain for diagnostics and eligible teammate sampling. They do not determine primary score `g`.
- Boss recap shows expected damage per round as a percentage of boss battle HP and incoming HP per round, accounting for normal targeting, counters and bursts. In the earlier estimate, normal attacks reached the candidate once per six hits on average, counters used ×0.3, and every eight hits triggered a team burst. The recap explains moves and status without reading player history.
- Client major statuses burn, poison, paralysis, sleep and freeze are mutually exclusive, while confusion can stack. Ordinary burn and poison deal 1/8 of maximum HP per round for 5 rounds, or 1/60 for 4 rounds on bosses. Sleep lasts 1–3 rounds, freeze has a 20% thaw chance per round, and confusion lasts 2–5 rounds with a 33% self-hit chance.

### Underground

- The Underground primary score `g` uses replacement-team average floors cleared / original-team average floors cleared for a three-member team, normalized separately for each biome. Details can explain the average extra floors cleared. Selected biomes have equal weight, and an empty selection uses all biomes. Name and Pokédex number searches preserve current positions.
- Each route counts cleared floors from 100 through 500 and estimates HP loss in segments of 50 floors, retaining guards, camps, extra encounters and remaining HP. This segmented expected-damage model cannot reproduce every status turn. Teams have at most one Mega and follow the client's single-form exclusivity and teamApart restrictions. Sampling and substitutions follow the applicable client rules.
- Each biome covers three types, each of which appears in two biomes. Biomes have wild and guard pools. The wild pool contains client-flagged Underground opponents sharing a biome type that are non-Legendary, non-baby, fully evolved base species. Dual-type species appear once. A guard follows every 10 normal fights and has ×2 to all stats.
- Opponents gain one rank per 50 floors after floor 100, up to R5. Above floor 350, the rank-5 multiplier is further scaled by `1 + 0.01 × (floor − 350)`. `EXTRA_FIGHTS` adds wild encounters after floor 250, reaching two extra fights per floor from floor 400. Extra fights precede camp healing and guard fights. Non-guard floors have a 17% chance of a camp, and guard fights start at full HP.
- Earlier single-match offense `1 / weighted geometric mean rounds` and defense `effective HP / weighted geometric mean incoming` remain for diagnostics and eligible teammate sampling. They do not determine primary score `g`.
- Underground reference teams favor the highest average depth among the sampled teams. A teams are allocated first in a fixed biome order, followed by B teams. Members are unique across all A/B teams. If every sampled team overlaps an earlier allocation, use the biome’s single-match estimates to fill a legal team.

### Tower

- Tower uses efficiency `1 + (average knockouts + average remaining HP fraction) / 4` as its primary score input. One Pokémon fights three opponents in succession, with remaining HP set to zero if it faints. Normalize efficiency around the full candidate roster's median. Details can also show average knockouts and the three-win rate. This scaled efficiency cannot be interpreted as a win rate or a prediction of team climbing depth.
- Tower rankings, Overall scores and taste recommendations use floor 200 opponent strength. The opponent pool uses equally weighted unordered pairs of 18 types, with 90% ordinary opponents and 10% themed bosses. A themed boss is drawn from the top 8 species in the theme by base stat total.
- Opponent strength follows the client rank curve `[[35,0],[65,3],[85,6],[160,15]]`. Extending the last segment to floor 200 and rounding down gives 19 points. Three team members use 15 points to reach R5. The four extra points use `OVER_PT = 0.1`, giving `1.15^5 × (1 + 4 × 0.1) ≈ 2.816`. Themed bosses get two additional rank points, giving a multiplier of about 3.218.
- Earlier single-match HP cost, offense, defense and speed estimates remain available for diagnostics and do not determine the redesigned Tower ranking.
- For the single-match HP-cost diagnostic, let `T = actions / (1 − lost fraction)` and let `F` be 1 for moving first, 0.5 for a tie and 0 for moving last. Cost is `Cⱼ = ((T − F) × direct damage per hit + T × status damage per turn) / candidate battle HP`. The earlier pool's smoothed cost is `C = exp(Σ wⱼ ln(1 + Cⱼ)) − 1`, with encounter weights summing to 1.

### League

- League primary score `o` uses clears / total rounds consumed by one Pokémon challenging each trainer's entire team. Normalize over the full candidate roster per trainer, then average. HP is restored between trainers. Details can show the clear rate and League-specific taste. Overall includes League only when selected.
- Covers each region's Elite Four and Champion trainers in the current client. Opponents use rank 5 (×1.15⁵ all stats), with HP × `GYM_HP_MULT` (1.3) × trainer power × `(6 / team size)^GYM_TEAM_EXP` (0.7), and damage × `GYM_DAMAGE` (1.3) × trainer power. Elite status resistance applies to the trainer's Pokémon receiving a status effect. The client rule of at most one Legendary/Mythical Pokémon per team remains in effect.

### Team predictions

- The site loads a separate team prediction file on demand. Region and biome selections narrow the target list. Search, type, rarity and Mega controls filter only the rankings below. Predictions do not affect individual grades, taste recommendations or Overall.
- Each run starts from a fresh state with all regions unlocked, automatic form switching and no guest members. Both presets use level 100 and R5. The standard roster uses non-shiny ranked forms with neutral tastes and excludes Legendaries and Megas. The max-build roster uses all ranked forms, shiny status, a complete Shiny Dex and the current build’s recommended general tastes. Arceus has all R5 plates and occupies one slot.
- For Elite V Bosses, `FightSearch` selects six members and `odds` retests them on 2,000 separate seeds. Underground uses `DepthSearch` to select three members and averages the last cleared floor across 200 routes from floor 100. Failure on the first floor counts as 99. For Elite V League, `RoadSearch` selects six members and `tell` multiplies the win rates from 400 trials per trainer to estimate the regional clear rate. League search and evaluation samples can overlap.
- A 100% sample still allows losses in play. The offline search runs to completion while the in-game button has a time limit. Engines can resolve speed ties differently, affecting samples and team choices. Tower retains its solo endurance metric.

### Data, build, and versioning

- Every build resolves the current client bundle and the `en`, `zh-Hans`, and `zh-Hant` language packs from `https://pokecatch-online.pages.dev/boot.js`. Rankings use declarative literals. Team predictions run reviewed client modules in a separate JavaScript context after checking the entire bundle against an approved SHA-256 digest. Raw inputs stay in gitignored `dev/local/`. The repository tracks generated `docs/scores.js`, `docs/scores/`, `docs/matchups/`, and `docs/locales/*.names.js`; hand-authored UI dictionaries live in `docs/locales/*.ui.js`.
- `window.SCORES.meta` in `docs/scores.js` is the source of build metadata: site version, build date, client version, full client SHA-256, and the `packs` map of language-pack SHA-256 values. The header displays the site version, build date, client version, and the first 8 characters of the client SHA (hover for the full value). Read the header or `window.SCORES.meta` for current values; this guide does not copy update-sensitive dates, versions, or hashes. Dataset counts likewise come from the generated `docs/scores.js` payload and the page subtitles.
- The GitHub Actions update runs on `workflow_dispatch` and commits the rankings, matchup files, and localized name assets after fetch, update, tests, and the freshness check all pass. Matchup filenames include content revisions so each ranking snapshot uses the matching details; locale UI and name assets load on demand for the active language.

### Limitations

- It does not read saves or boxes and offers no account, login, cloud sync, or extension integration.
- The single-match expected-value model estimates performance from current client constants and average accuracy and damage rolls. Natures, friendship bonuses, player skill, and individual battle rolls are outside the model.
- Game updates can change types, moves, bosses, biomes, Tower floors, or League data, which changes grades and rankings. Scores from different build dates are not guaranteed comparable; match the build date, client version, and client SHA shown in the header first.
- Coverage depends on the current client: a region without data for a mode is omitted from that mode. The UI and in-game names support Simplified Chinese, Traditional Chinese, and English, loaded on demand for the active language. This project references the public site only for feature parity and scoring conventions and does not reuse its source code or generated data.

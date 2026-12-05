# DIYBOT 知识数据库样本

案例是 DS Bot v0.4.7 的「团队默认 Agent 预设」。从日志能找到相关的配置、Bot 配方、Prompt 和验证动作。从配方能反查引用它的 Prompt 以及配置对应的版本更新和证据。

## 打开样本

在本目录执行。附带的 `diybot.sqlite` 可直接查询。`sample.sql` 也可以导入新文件，重复导入同一版本的种子会按稳定 ID 更新样本。

```sh
sqlite3 -bail diybot.sqlite < sample.sql
sqlite3 -readonly -json diybot.sqlite < from-update.sql
sqlite3 -readonly -json diybot.sqlite < from-bot.sql
node --test verify.test.mts
```

两条查询默认分别从 `update.ds-bot.team-agent-preset` 和 `bot.review` 出发。`from-update.sql` 开头的 `observations` 是可替换的示例输入，包含创建方式、选择、版本、引擎和团队默认状态。对真实 Bot 应先确认这些输入。查询只读取数据，并给出要检查的下一步。

## 数据怎么关联

| 表 | 存什么 |
| --- | --- |
| `objects` | 稳定 ID、类型、标题、显示栏目和正文位置。正文写在本页各自的段落。 |
| `relations` | 哪个对象引入、使用、指导或验证哪个对象，以及关联所依据的版本。反向查询读同一条记录。 |
| `evidence` | 指向关系的来源位置及其支持的结论。用户原话、版本实现、上游测试和本地样例各有来源类型。 |

例如，日志「团队默认 Agent 预设」引入一个配置规则。「复核 Bot 配方」使用这个设置作判断，「Agent 预设对照检查」验证它，「交接 Prompt」指导复核 Bot。栏目和标题可以修改，关系一直引用对象 ID。现有阅读目录继续负责顺序。

<a id="release"></a>

## 日志 · v0.4.7 团队默认 Agent 预设

固定发布版本为 `v0.4.7`，提交 `75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104`。上游需求来自一位使用 DS Bot 0.4.5 的用户。他描述了逐个给专用 Bot 选预设的操作，以及主 Bot 创建时采用 Standard 的现象。其诊断记录为 Windows、DSH 0.2.2-rc.5，预设目录默认项为 `standard`、已选默认项为 `adg-ptc`。这条原话和配置用于说明需求的来历，v0.4.7 行为由该版实现和测试核对。 [正式发布](https://github.com/Fei-Craft/DS-Bot/releases/tag/v0.4.7) · [用户原始报告和配置](https://github.com/Fei-Craft/DS-Bot/issues/2946#issue-6751251676)

下一步可查看[配置规则](#setting)，再用[预设对照检查](#verification)确定哪些 Bot 需要读回设置。

<a id="setting"></a>

## 信息 · 团队默认 Agent 预设

在 **Settings → General → New Bots → Agent preset** 查看团队默认值。以下判断适用于 v0.4.7 普通 DSH 模型路径。 [设置源码](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/client/settings.js#L173-L188) · [宿主选择逻辑](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/host/roster.js#L620-L625)

| 情况 | 预期 |
| --- | --- |
| 已有 Bot | 团队默认设置的变化不修改原有个体预设。 |
| 新建，确认未显式选择，且团队预设可用 | 继承创建当时的团队预设。 |
| 新建，显式选择有效的具名预设 | 采用该具名预设。 |
| 新建，显式选择 DS Bot 默认 | 客户端传 `null`，走 DS Bot 默认路径。 |
| 新建，未指定且团队预设未设置或已不可用 | 走 DS Bot 默认路径。预设已不可用时，核对创建警告和已保存的选择。 |
| 输入未查明、版本或引擎超出样本范围 | 先补证据，再应用相应版本和引擎的规则。 |

固定版本的测试实际构造了 `research` 和 `standard` 两个预设作为对照。它们是测试数据。 [客户端输入转换](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/client/bot-draft.js#L20-L35) · [宿主对照测试](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/test/bot-agent-preset.test.js#L1462-L1508) · [失效回落测试](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/test/bot-agent-preset.test.js#L1528-L1545)

隔离环境中的读回记录已关联到这条 v0.4.7 规则。日志查询为本次读取过的四个场景返回 `readback_location`，Bot 反查返回同一份证据。这次读取使用上游测试环境。 [原始读回记录](./readback-v047.json) · [复跑方法](./验收记录.md#readback)

<a id="bot"></a>

## DIY Bot · 复核 Bot 配方

让复核 Bot 核对执行 Bot 的交付、原始出处和会改变决定的缺口。新建前先确认希望沿用团队默认，还是为这个角色明确选一个预设。创建后按对照检查读回实际选择，再试跑一次交接。已有复核 Bot 则先比较修改团队设置前后的个体预设。配方描述的是可复用角色，实际 Bot 的配置和运行结果记录在各自的试跑里。 [现有手册的执行与复核练习](../docs/advanced.mdx)

[相关版本更新](#release) · [配置规则](#setting) · [预设对照检查](#verification) · [交接 Prompt](#prompt)

<a id="prompt"></a>

## Prompt 手册 · 执行和复核的交接 Prompt

> 你负责复核。我会给你执行 Bot 的交付、原始出处、验收标准和我已核对的运行配置。请先列出会改变决定的判断，逐条回原文核对，记录事实、出处、缺口和下一步。遇到证据冲突，指出需要补查的内容并交给我决定。需要核对 Agent 预设时，请告诉我该从设置或创建记录确认哪些值。

<a id="verification"></a>

## 工具 · Agent 预设对照检查

1. 在临时测试团队记录版本、引擎、已有 Bot 的个体预设 A 和团队设置当前值。把团队默认改成与 A 不同的可用预设 B。
2. 读回已有 Bot 的预设，应仍为 A。新建两个测试 Bot，一个沿用团队默认，预期为 B；一个显式选择有效的 A，预期为 A。若需核对 DS Bot 默认选项，再记录一次显式选择该选项的结果。
3. 逐项记录创建前的值、创建时的选择、读回的实际预设及警告。收到消息用于确认连接可用，预设的判定依据是读回的设置。
4. 配置核对后，复制交接 Prompt 试跑一次，记录复核 Bot 能否引用原始出处并指出关键缺口。

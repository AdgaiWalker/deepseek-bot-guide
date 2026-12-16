# DIYBOT 知识数据库样本

DS Bot v0.4.7「团队默认 Agent 预设」的双向查询样本。

[从版本更新查](./from-update.sql) · [从复核 Bot 反查](./from-bot.sql) · [上游测试读回](./readback-v047.json) · [桌面读回](./desktop-readback-v047.json)

<a id="release"></a>

## 日志 · v0.4.7 团队默认 Agent 预设

[正式发布](https://github.com/Fei-Craft/DS-Bot/releases/tag/v0.4.7) · [最初的用户报告](https://github.com/Fei-Craft/DS-Bot/issues/2946#issue-6751251676)

<a id="setting"></a>

## 信息 · 团队默认 Agent 预设

在 **Settings → General → New Bots → Agent preset** 查看设置。 [固定版本的界面源码](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/client/settings.js#L173-L188) · [宿主选择逻辑](https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/host/roster.js#L620-L625)

<a id="bot"></a>

## DIY Bot · 复核 Bot 配方

[工具与验证说明](../docs/tools.md)

<a id="prompt"></a>

## Prompt 手册 · 执行和复核的交接 Prompt

[打开交接 Prompt](../content/review-handoff.md)

<a id="verification"></a>

## 工具 · Agent 预设对照检查

[Agent 预设对照检查](../docs/tools.md#verify-agent-preset) · [重新采集上游读回](./capture-readback.mts)

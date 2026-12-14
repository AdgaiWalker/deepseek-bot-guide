const commit = '75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104';
const source = `https://github.com/Fei-Craft/DS-Bot/blob/${commit}/ds-bot`;
const hostTest = `${source}/test/bot-agent-preset.test.js`;

export const teamPreset = {
  slug: 'ds-bot-v0-4-7-team-preset',
  product: 'DS Bot',
  version: 'v0.4.7',
  engine: 'dsh',
  engineLabel: '普通 DSH 模型',
  commit,
  promptName: 'review-handoff',
  releaseId: 'release-047',
  readbackIds: ['observed-readback-047', 'desktop-readback-047'],
  updateId: 'update.ds-bot.team-agent-preset',
  recipeId: 'bot.review',
  objects: [
    {id: 'update.ds-bot.team-agent-preset', kind: 'update', title: 'v0.4.7 团队默认 Agent 预设', docId: 'log', anchor: 'team-agent-preset'},
    {id: 'setting.team-agent-preset', kind: 'setting', title: '预设配置与适用条件', docId: 'information', anchor: 'team-agent-preset'},
    {id: 'bot.review', kind: 'bot_recipe', title: '复核 Bot 配方', docId: 'review-bot', anchor: ''},
    {id: 'prompt.review-handoff', kind: 'prompt', title: '执行和复核的交接 Prompt', docId: 'advanced', anchor: 'review-handoff'},
    {id: 'tool.verify-agent-preset', kind: 'tool', title: 'Agent 预设对照检查', docId: 'tools', anchor: 'verify-agent-preset'},
  ],
  relations: [
    {id: 'team-preset-release', kind: 'introduces', from: 'update.ds-bot.team-agent-preset', to: 'setting.team-agent-preset'},
    {id: 'review-preset', kind: 'uses', from: 'bot.review', to: 'setting.team-agent-preset'},
    {id: 'review-handoff', kind: 'guides', from: 'prompt.review-handoff', to: 'bot.review'},
    {id: 'preset-check', kind: 'verifies', from: 'tool.verify-agent-preset', to: 'setting.team-agent-preset'},
  ],
  evidence: [
    {id: 'release-047', kind: '发布说明', title: 'DS Bot v0.4.7 发布说明', url: 'https://github.com/Fei-Craft/DS-Bot/releases/tag/v0.4.7', coverage: '说明团队默认预设的发布范围。'},
    {id: 'host-contrast-test', kind: '上游测试', title: '已有 Bot、继承及显式选择对照', url: `${hostTest}#L1462-L1508`, coverage: '固定提交下的已有 Bot、新建继承、显式选择及未配置团队默认。'},
    {id: 'client-input', kind: '客户端源码', title: '创建请求如何表示显式选择', url: `${source}/src/client/bot-draft.js#L20-L35`, coverage: '省略字段与显式选择 DS Bot 默认（null）的区别。'},
    {id: 'host-unavailable-test', kind: '上游测试', title: '预设不可用时的回落检查', url: `${hostTest}#L1528-L1545`, coverage: '新建时遇到不可用的团队预设。'},
    {id: 'host-rule', kind: '宿主源码', title: '新建 Bot 的预设选择条件', url: `${source}/src/host/roster.js#L620-L625`, coverage: '只有确认省略预设字段才能进入团队默认分支。'},
    {id: 'engine-scope', kind: '客户端源码', title: '本地 CLI 的创建路径', url: `${source}/src/client/create-bot.js#L58-L69`, coverage: '本地 CLI 需要按其路径单独核对。'},
    {id: 'observed-readback-047', kind: '配置读回', title: '上游测试环境配置读回', url: 'knowledge/evidence/ds-bot-v0-4-7-team-preset.json', coverage: '仅覆盖隔离 harness 的已有、继承、显式具名和显式产品默认四例。'},
    {id: 'desktop-readback-047', kind: '桌面配置读回', title: 'v0.4.7 macOS 桌面配置读回', url: 'knowledge/evidence/ds-bot-v0-4-7-desktop-preset.json', coverage: '隔离桌面团队的已有、继承、显式具名和显式产品默认四例。证据范围为配置保存与读回，实际模型对话待验证。'},
  ],
  cases: [
    {id: 'existing', condition: '已有 Bot', next: '个体预设保持原选择。对照修改团队设置前后的 Bot 预设。', source: 'host-contrast-test', readback: true},
    {id: 'new-inherits', condition: '新建时未指定预设，且团队默认可用', next: '继承创建当时的团队预设。读回新 Bot 的预设并与团队设置对照。', source: 'host-contrast-test', readback: true},
    {id: 'new-explicit-name', condition: '新建时显式指定有效具名预设', next: '采用指定的预设。读回配置并与创建时选择的名称对照。', source: 'host-contrast-test', readback: true},
    {id: 'new-explicit-null', condition: '新建时显式选择 DS Bot 默认', next: '走 DS Bot 默认路径。核对选择项和读回的预设。', source: 'client-input', readback: true},
    {id: 'new-unavailable', condition: '新建时未指定，保存的团队预设不可用', next: '核对创建警告及实际回落的预设，并检查原团队选择是否保留。', source: 'host-unavailable-test'},
    {id: 'new-unset', condition: '新建时未指定，团队默认未设置', next: '走 DS Bot 默认路径。确认团队设置为空，再读回新 Bot 的预设。', source: 'host-contrast-test'},
    {id: 'unknown-choice', condition: '创建时是否显式选择尚未查明', next: '待核对。先查创建时的选择。', source: 'host-rule'},
    {id: 'unknown-default', condition: '创建时的团队默认是否可用尚未查明', next: '待核对。先查创建时的团队设置和预设状态。', source: 'host-rule'},
    {id: 'outside-version', condition: '版本未知或不在 v0.4.7 范围内', next: '待核对。先找实际版本的发布说明与实现。', source: 'release-047'},
    {id: 'outside-engine', condition: '引擎未知或使用本地 CLI', next: '待核对。先查所用引擎的预设路径。', source: 'engine-scope'},
  ],
} as const;

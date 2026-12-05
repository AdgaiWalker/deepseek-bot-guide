PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;

CREATE TABLE IF NOT EXISTS objects (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('prompt', 'setting', 'tool', 'update', 'bot_recipe')),
  title TEXT NOT NULL,
  section TEXT NOT NULL,
  location TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS relations (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES objects(id),
  target_id TEXT NOT NULL REFERENCES objects(id),
  kind TEXT NOT NULL CHECK (kind IN ('introduces', 'uses', 'guides', 'verifies')),
  version TEXT NOT NULL,
  UNIQUE (source_id, kind, target_id, version),
  CHECK (source_id <> target_id)
) STRICT;

CREATE INDEX IF NOT EXISTS relations_reverse ON relations(target_id, kind, version);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY NOT NULL,
  relation_id TEXT NOT NULL REFERENCES relations(id),
  kind TEXT NOT NULL CHECK (kind IN ('release', 'user_report', 'source_code', 'upstream_test', 'sample')),
  locator TEXT NOT NULL,
  note TEXT NOT NULL
) STRICT;

INSERT INTO objects VALUES
  ('update.ds-bot.team-agent-preset', 'update', 'v0.4.7 团队默认 Agent 预设', '日志', 'README.md#release'),
  ('setting.team-agent-preset', 'setting', '新建 Bot 的团队默认 Agent 预设', '信息', 'README.md#setting'),
  ('bot.review', 'bot_recipe', '复核 Bot 配方', 'DIY Bot', 'README.md#bot'),
  ('prompt.review-handoff', 'prompt', '执行和复核的交接 Prompt', 'Prompt 手册', 'README.md#prompt'),
  ('tool.verify-agent-preset', 'tool', 'Agent 预设对照检查', '工具', 'README.md#verification')
ON CONFLICT(id) DO UPDATE SET
  kind = excluded.kind, title = excluded.title, section = excluded.section, location = excluded.location;

INSERT INTO relations VALUES
  ('team-preset-release', 'update.ds-bot.team-agent-preset', 'setting.team-agent-preset', 'introduces', 'v0.4.7'),
  ('review-preset', 'bot.review', 'setting.team-agent-preset', 'uses', 'v0.4.7'),
  ('review-handoff', 'prompt.review-handoff', 'bot.review', 'guides', 'v0.4.7'),
  ('preset-check', 'tool.verify-agent-preset', 'setting.team-agent-preset', 'verifies', 'v0.4.7')
ON CONFLICT(id) DO UPDATE SET
  source_id = excluded.source_id, target_id = excluded.target_id, kind = excluded.kind, version = excluded.version;

INSERT INTO evidence VALUES
  ('release-047', 'team-preset-release', 'release',
   'https://github.com/Fei-Craft/DS-Bot/releases/tag/v0.4.7',
   '发布说明将团队默认 Agent 预设列为新建 Bot 能力。'),
  ('issue-2946', 'team-preset-release', 'user_report',
   'https://github.com/Fei-Craft/DS-Bot/issues/2946#issue-6751251676',
   '早期版本的用户希望避免逐个为新建 Bot 选预设，也描述了主 Bot 创建时采用 Standard 的现象。'),
  ('host-rule', 'team-preset-release', 'source_code',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/host/roster.js#L620-L625',
   '创建时省略 agentPreset 才查询团队默认；各类显式选择保留各自语义。'),
  ('host-default-validity', 'team-preset-release', 'source_code',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/host/roster.js#L414-L419',
   '可用的团队预设才进入继承流程。'),
  ('client-input', 'team-preset-release', 'source_code',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/client/bot-draft.js#L20-L35',
   '客户端区分省略字段、显式命名预设和选择 DS Bot 默认所发送的 null。'),
  ('settings-control', 'team-preset-release', 'source_code',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/client/settings.js#L173-L188',
   '桌面设置在 General 的 New Bots 分组提供 Agent preset 控件。'),
  ('engine-scope', 'team-preset-release', 'source_code',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/src/client/create-bot.js#L58-L69',
   '本地 CLI 路径单独处理。这里的对照检查只用于普通 DSH 模型。'),
  ('host-contrast-test', 'team-preset-release', 'upstream_test',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/test/bot-agent-preset.test.js#L1462-L1508',
   '测试定义了既有 Bot、默认继承、显式选择及清除团队默认的对照。'),
  ('host-unavailable-test', 'team-preset-release', 'upstream_test',
   'https://github.com/Fei-Craft/DS-Bot/blob/75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104/ds-bot/test/bot-agent-preset.test.js#L1528-L1545',
   '不可用的已保存预设触发回落，保存的团队选择仍保留。'),
  ('observed-readback-047', 'team-preset-release', 'sample', 'readback-v047.json',
   '隔离环境重跑固定版本宿主测试，读回团队默认值及四种配置结果。'),
  ('sample-review', 'review-preset', 'sample', 'README.md#bot',
   '样例配方要求在新建复核 Bot 前核对团队默认以及显式选择。'),
  ('sample-prompt', 'review-handoff', 'sample', 'README.md#prompt',
   '交接 Prompt 规定复核职责和何时停下来找负责人。'),
  ('sample-check', 'preset-check', 'sample', 'README.md#verification',
   '对照检查读回实际预设，以创建方式和团队默认状态复核结果。')
ON CONFLICT(id) DO UPDATE SET
  relation_id = excluded.relation_id, kind = excluded.kind, locator = excluded.locator, note = excluded.note;

-- 从同一设置连接版本更新、使用它的配方，以及对应的 Prompt 和检查。
CREATE VIEW IF NOT EXISTS preset_paths AS
SELECT change.source_id AS update_id,
       change.target_id AS setting_id,
       recipe.source_id AS bot_id,
       prompt.source_id AS prompt_id,
       tool.source_id AS tool_id,
       change.version,
       change.id AS update_relation_id
FROM relations AS change
JOIN relations AS recipe ON recipe.target_id = change.target_id
  AND recipe.kind = 'uses' AND recipe.version = change.version
JOIN relations AS prompt ON prompt.target_id = recipe.source_id
  AND prompt.kind = 'guides' AND prompt.version = change.version
JOIN relations AS tool ON tool.target_id = change.target_id
  AND tool.kind = 'verifies' AND tool.version = change.version
WHERE change.kind = 'introduces';

COMMIT;

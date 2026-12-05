-- 示例输入。omitted 表示已确认省略字段，named 表示已核对的有效具名预设。
WITH observations(case_id, version, engine_path, lifecycle, preset_selection, team_default) AS (
  VALUES
    ('existing',          'v0.4.7', 'dsh',       'existing', 'unknown', 'usable'),
    ('new-inherits',      'v0.4.7', 'dsh',       'new',      'omitted', 'usable'),
    ('new-explicit-name', 'v0.4.7', 'dsh',       'new',      'named',   'usable'),
    ('new-explicit-null', 'v0.4.7', 'dsh',       'new',      'builtin', 'usable'),
    ('new-unavailable',   'v0.4.7', 'dsh',       'new',      'omitted', 'unavailable'),
    ('new-unset',         'v0.4.7', 'dsh',       'new',      'omitted', 'unset'),
    ('unknown-choice',    'v0.4.7', 'dsh',       'new',      'unknown', 'usable'),
    ('unknown-default',   'v0.4.7', 'dsh',       'new',      'omitted', 'unknown'),
    ('outside-version',   'v0.4.6', 'dsh',       'new',      'omitted', 'usable'),
    ('outside-engine',    'v0.4.7', 'local_cli', 'new',      'omitted', 'usable')
),
assessments AS (
  SELECT o.case_id, path.*,
    CASE
      WHEN o.version IS NOT path.version THEN 'version_unverified'
      WHEN o.engine_path IS NOT 'dsh' THEN 'engine_unverified'
      WHEN o.lifecycle = 'existing' THEN 'existing_keeps_preset'
      WHEN o.lifecycle = 'new' AND o.preset_selection = 'named' THEN 'explicit_named'
      WHEN o.lifecycle = 'new' AND o.preset_selection = 'builtin' THEN 'explicit_builtin'
      WHEN o.lifecycle = 'new' AND o.preset_selection = 'omitted' THEN
        CASE o.team_default
          WHEN 'usable' THEN 'inherits'
          WHEN 'unavailable' THEN 'builtin_fallback'
          WHEN 'unset' THEN 'builtin_default'
          ELSE 'needs_evidence'
        END
      ELSE 'needs_evidence'
    END AS result
  FROM preset_paths AS path
  CROSS JOIN observations AS o
  WHERE path.update_id = coalesce(:update_id, 'update.ds-bot.team-agent-preset')
)
SELECT a.case_id, a.result,
  CASE a.result
    WHEN 'existing_keeps_preset' THEN '对照更改团队设置前后该 Bot 的个体预设。'
    WHEN 'explicit_named' THEN '读回该 Bot 的预设并与创建时显式选择的名称对照。'
    WHEN 'explicit_builtin' THEN '核对选择的是 DS Bot 默认，再读回该 Bot 的实际设置。'
    WHEN 'inherits' THEN '读回新 Bot 的预设并与创建当时可用的团队默认对照。'
    WHEN 'builtin_fallback' THEN '检查创建警告，读回回落结果并确认团队选择仍保留。'
    WHEN 'builtin_default' THEN '确认团队预设未设置，读回新 Bot 的实际设置。'
    WHEN 'version_unverified' THEN '用实际版本的发布说明和实现核对该行为。'
    WHEN 'engine_unverified' THEN '先核对所用引擎，再按该引擎的预设规则验证。'
    ELSE '先查创建时的选择和当时团队默认状态，再作判断。'
  END AS next_step,
  u.title AS update_title, a.version AS rule_version,
  b.title AS bot_recipe, s.title AS setting, p.title AS prompt, t.title AS verification,
  b.location AS bot_location, s.location AS setting_location,
  p.location AS prompt_location, t.location AS verification_location,
  e.locator AS evidence_url, captured.locator AS readback_location
FROM assessments AS a
JOIN objects AS u ON u.id = a.update_id
JOIN objects AS b ON b.id = a.bot_id
JOIN objects AS s ON s.id = a.setting_id
JOIN objects AS p ON p.id = a.prompt_id
JOIN objects AS t ON t.id = a.tool_id
JOIN evidence AS e ON e.relation_id = a.update_relation_id
  AND e.id = CASE a.result
    WHEN 'builtin_fallback' THEN 'host-unavailable-test'
    WHEN 'explicit_builtin' THEN 'client-input'
    WHEN 'version_unverified' THEN 'release-047'
    WHEN 'engine_unverified' THEN 'engine-scope'
    WHEN 'needs_evidence' THEN 'host-rule'
    ELSE 'host-contrast-test'
  END
LEFT JOIN evidence AS captured ON captured.relation_id = a.update_relation_id
  AND captured.id = 'observed-readback-047'
  AND a.result IN ('existing_keeps_preset', 'explicit_named', 'explicit_builtin', 'inherits')
ORDER BY a.case_id, a.bot_id;

-- 同一条关系反查，无需为反向入口写入第二条边。
SELECT b.id AS bot_id, b.title AS bot_recipe, b.section AS bot_section, b.location AS bot_location,
       u.id AS update_id, u.title AS update_title, u.location AS update_location,
       path.version AS rule_version, s.title AS setting, s.location AS setting_location,
       p.title AS prompt, p.location AS prompt_location,
       t.title AS verification, t.location AS verification_location,
       e.kind AS evidence_kind, e.locator AS evidence_location, e.note AS evidence_note
FROM preset_paths AS path
JOIN objects AS b ON b.id = path.bot_id
JOIN objects AS u ON u.id = path.update_id
JOIN objects AS s ON s.id = path.setting_id
JOIN objects AS p ON p.id = path.prompt_id
JOIN objects AS t ON t.id = path.tool_id
JOIN evidence AS e ON e.relation_id = path.update_relation_id
WHERE path.bot_id = coalesce(:bot_id, 'bot.review')
ORDER BY path.version, path.update_id, e.kind, e.id;

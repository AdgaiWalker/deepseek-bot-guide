import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test, type TestContext} from 'node:test';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const importSql = read('sample.sql');
const fromUpdate = read('from-update.sql');
const fromBot = read('from-bot.sql');

function loadSample(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(importSql);
  return db;
}

test('重复导入更新同一批样本，引用完整', t => {
  const db = loadSample(t);
  const before = db.prepare(fromBot).all();
  db.exec(importSql);

  assert.deepEqual(db.prepare(fromBot).all(), before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM objects').get()?.n, 5);
  assert.equal(db.prepare('SELECT count(*) AS n FROM relations').get()?.n, 4);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

  assert.throws(() => db.exec(`
    INSERT INTO relations VALUES ('bad', 'missing', 'bot.review', 'guides', 'v0.4.7')
  `), /FOREIGN KEY/);
});

test('从日志区分继承、不受默认设置改写和证据缺口', t => {
  const db = loadSample(t);
  const rows = db.prepare(fromUpdate).all();
  const seenResults = Object.fromEntries(rows.map(row => [row.case_id, row.result]));

  assert.equal(rows.length, 10);
  assert.deepEqual(seenResults, {
    existing: 'existing_keeps_preset',
    'new-explicit-name': 'explicit_named',
    'new-explicit-null': 'explicit_builtin',
    'new-inherits': 'inherits',
    'new-unavailable': 'builtin_fallback',
    'new-unset': 'builtin_default',
    'outside-engine': 'engine_unverified',
    'outside-version': 'version_unverified',
    'unknown-choice': 'needs_evidence',
    'unknown-default': 'needs_evidence',
  });
  assert.deepEqual(rows.filter(row => row.result === 'inherits').map(row => row.case_id), ['new-inherits']);
  assert.ok(rows.every(row => row.next_step && row.prompt_location && row.verification_location));
  assert.match(String(rows.find(row => row.case_id === 'new-unavailable')?.evidence_url), /#L1528-L1545$/);
  assert.deepEqual(db.prepare(fromUpdate).all({update_id: 'update.missing'}), []);
});

test('从 Bot 反查同一条更新和关联原文', t => {
  const db = loadSample(t);
  const rows = db.prepare(fromBot).all();
  const forward = db.prepare(fromUpdate).all();

  assert.deepEqual(new Set(rows.map(row => row.update_id)), new Set(['update.ds-bot.team-agent-preset']));
  assert.ok(rows.some(row => row.evidence_kind === 'user_report'));
  assert.ok(rows.some(row => row.evidence_kind === 'upstream_test'));
  assert.ok(rows.some(row => row.evidence_kind === 'source_code'));
  assert.ok(forward.every(row => row.bot_location === rows[0].bot_location
    && row.prompt_location === rows[0].prompt_location
    && row.setting_location === rows[0].setting_location
    && row.verification_location === rows[0].verification_location));
  assert.deepEqual(db.prepare(fromBot).all({bot_id: 'bot.missing'}), []);
});

test('两条入口均可追到读回记录，记录仅覆盖已跑的场景', t => {
  const db = loadSample(t);
  const rows = db.prepare(fromUpdate).all();
  const covered = rows.filter(row => row.readback_location);
  assert.deepEqual(covered.map(row => row.case_id), [
    'existing', 'new-explicit-name', 'new-explicit-null', 'new-inherits',
  ]);
  const backlink = db.prepare(fromBot).all().find(row => row.evidence_location === 'readback-v047.json');
  assert.ok(backlink);
  assert.ok(covered.every(row => row.readback_location === backlink.evidence_location));
  const readback = JSON.parse(read(String(backlink.evidence_location)));
  assert.equal(readback.version, backlink.rule_version);
  assert.equal(readback.environment, 'upstream_harness');
  assert.deepEqual(readback.observations, {
    teamDefault: 'research',
    existing: {before: {id: 'standard', usable: true}, after: {id: 'standard', usable: true}},
    newInherits: {saved: 'research', session: 'research'},
    newExplicitNamed: {saved: 'standard', session: 'standard'},
    newExplicitBuiltin: {saved: null, session: 'standard'},
  });
});

test('改名和移动栏目后双向查询继续使用同一 ID 和证据', t => {
  const db = loadSample(t);
  const original = db.prepare(fromBot).all();
  db.prepare('UPDATE objects SET title = ?, section = ? WHERE id = ?')
    .run('第二人复核配方', '团队配置', 'bot.review');
  db.prepare('UPDATE objects SET title = ?, section = ? WHERE id = ?')
    .run('新建 Bot 的初始设置', '团队配置', 'setting.team-agent-preset');

  const reverse = db.prepare(fromBot).all({bot_id: 'bot.review'});
  const forward = db.prepare(fromUpdate).all();
  assert.equal(reverse.length, original.length);
  assert.ok(reverse.every(row => row.bot_id === 'bot.review' && row.bot_section === '团队配置'));
  assert.ok(forward.every(row => row.bot_recipe === '第二人复核配方' && row.setting === '新建 Bot 的初始设置'));
  assert.deepEqual(reverse.map(row => row.evidence_location), original.map(row => row.evidence_location));
});

test('样本中的五个正文入口确实存在', t => {
  const db = loadSample(t);
  for (const row of db.prepare('SELECT location FROM objects').all()) {
    const [file, anchor] = String(row.location).split('#');
    assert.ok(anchor && read(file).includes(`<a id="${anchor}"></a>`), String(row.location));
  }
});

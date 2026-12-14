import {test} from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {fixture} from '../tests/support/storage.mts';
import {decodeBackup, decodeRecord, fitsHandbook, maxBackupBytes, type Backup} from '../src/domain/profile.ts';
import {setRemember, getRecord, setRecord, clearRecords, parseBackup, snapshot, importRecords,
  saveSearch, savedSearch, languages} from '../src/knowledge/records.ts';
import {requestResume, takeResume} from '../src/knowledge/reading.ts';

const cases = {seed: 780431, numRuns: 100};
const reading = fc.record({doc: fc.constant('first-task'), anchor: fc.constantFrom('assign', 'tools', 'review'), fraction: fc.integer({min: 0, max: 100}).map(n => n / 100)});
const checks = fc.record({version: fc.constant('0123456789abcdef'), selected: fc.uniqueArray(fc.integer({min: 0, max: 3}))});
const progress = fc.record({reading, checks}).map(value => structuredClone(value));

test('切换保存位置时任一步读写失败，不能吞掉之前保存的进度', () => {
  fc.assert(fc.property(progress, fc.boolean(), (value, on) => {
    for (let fault = 1; fault <= 14; fault++) {
      const db = fixture();
      assert(setRemember(!on));
      assert(setRecord('checks', value.checks) && setRecord('reading', value.reading));
      const before = db.state();
      db.fail(fault);
      const ok = setRemember(on);
      db.fail(-1);
      if (!ok) assert.deepEqual(db.state(), before);
      assert.deepEqual(snapshot(null).records, value);
      assert.equal(!!getRecord('remember'), ok ? on : !on);
    }
  }), cases);
});

test('导入只覆盖备份中已有的类别，单点失败时还原旧值', () => {
  fc.assert(fc.property(progress, progress, fc.integer({min: 1, max: 20}), (before, after, fault) => {
    const db = fixture();
    assert(importRecords({version: 1, theme: null, records: before}));
    db.fail(fault);
    const ok = importRecords({version: 1, theme: null, records: after});
    db.fail(-1);
    assert.deepEqual(snapshot(null).records, ok ? after : before);
  }), cases);
});

test('导出再导入保持有效字段，搜索词和本次时段始终不进入备份', () => {
  fc.assert(fc.property(progress, fc.constantFrom(...languages), fc.string({minLength: 1, maxLength: 64}), (value, lang, query) => {
    const db = fixture();
    assert(importRecords({version: 1, theme: null, records: value}));
    assert(setRecord('sky', 3));
    saveSearch(lang, query);
    assert.equal(savedSearch(lang), query);
    for (const other of languages) if (other !== lang) assert.equal(savedSearch(other), '');
    const backup = snapshot('dark');
    assert.deepEqual(backup.records, value);
    assert.deepEqual(parseBackup(JSON.stringify(backup)), backup);
    assert(clearRecords('all'));
    assert.deepEqual(db.state(), [{unrelated: 'keep'}, {unrelated: 'keep'}]);
    assert(importRecords(backup));
    assert.deepEqual(snapshot('dark'), backup);
  }), cases);
});

test('截断本地查询不能留下半个 Unicode 代理对', () => {
  fc.assert(fc.property(fc.integer({min: 0, max: 31}), n => {
    fixture();
    const input = 'a'.repeat(n * 2 + 1) + '𝓧'.repeat(35);
    saveSearch('en', input);
    const saved = savedSearch('en');
    assert(saved.length <= 64 && input.startsWith(saved));
    assert.doesNotMatch(saved, /\p{Surrogate}/u);
  }), cases);
});

test('清单版本和已选下标必须符合当前手册，空清单不能通过', () => {
  fc.assert(fc.property(checks, fc.nat({max: 8}), (value, count) => {
    const backup = {version: 1 as const, records: {checks: value}, theme: null};
    const book = {outline: {}, checklistVersion: value.version, checklistCount: count};
    assert.equal(fitsHandbook(backup, book), count > 0 && !value.selected.some(n => n >= count));
    assert.equal(fitsHandbook(backup, {...book, checklistVersion: 'previous'}), false);
  }), cases);
});

test('一个存储区拒绝删除时，另一个存储区仍应清除', () => {
  for (const fault of [1,2,3,4]) {
    const db = fixture();
    for (const bucket of [db.local, db.session]) {
      bucket.setItem('goodloop.v1.reading', 'old');
      bucket.setItem('goodloop.v1.checks', 'old');
    }
    db.fail(fault);
    assert.equal(clearRecords('progress'), false);
    const remaining = db.state().flatMap(store => Object.keys(store).filter(k => k.startsWith('goodloop.')));
    assert.equal(remaining.length, 1);
  }
});

test('只有完整的备份才能进入导入确认，缺少主题不能被解释成跟随系统', () => {
  fc.assert(fc.property(progress, fc.constantFrom('light', 'dark', null), (records, theme) => {
    const data = {version: 1, theme, records};
    assert.deepEqual(parseBackup(JSON.stringify(data)), data);
    for (const key of Object.keys(data)) {
      const incomplete = Object.fromEntries(Object.entries(data).filter(([name]) => name !== key));
      assert.equal(parseBackup(JSON.stringify(incomplete)), undefined, key);
    }
  }), cases);
});

test('导出区分空记录与读取故障，任何一类读失败都不能交出残缺备份', () => {
  const db = fixture();
  assert(setRecord('locale', 'ja'));
  assert(setRecord('watch', {baseline: '1.1.0'}));
  const good = snapshot('dark');
  for (let fault = 1; fault <= 10; fault++) {
    db.fail(fault);
    assert.throws(() => snapshot('dark'), /storage failure/);
    db.fail(-1);
    assert.deepEqual(snapshot('dark'), good);
  }
});

test('上限内的备份可以再次导入，超长的前导零不能撑破文件预算', () => {
  const watch = {baseline: '0'.repeat(63900) + '1.2.3'};
  const padded = JSON.stringify({version: 1, theme: null, records: {watch}});
  assert(Buffer.byteLength(padded) < maxBackupBytes);
  assert.equal(parseBackup(padded), undefined);
  const max = 'v' + Array(3).fill(Number.MAX_SAFE_INTEGER).join('.');
  const records = {
    watch: {baseline: max, read: max, ignored: max, checked: 8.64e15 - 1, status: 'changed'},
    reading: {doc: 'a'.repeat(100), anchor: '𠮷'.repeat(128), fraction: 1/3},
    checks: {version: '0123456789abcdef', selected: Array.from({length: 100}, (_, i) => i)},
    garden: Array(12).fill({u: 1/3, v: 2/3, sky: 4, planted: 1_000_000, stage: 2}),
    locale: 'zh-Hant', quiet: false, ambience: false, visit: 1_000_000,
  };
  const data = {version: 1, theme: 'light', records};
  const source = JSON.stringify(data, null, 2);
  assert(Buffer.byteLength(source) < maxBackupBytes);
  assert.deepEqual(parseBackup(source), data);
});

test('完整 8 类可移植记录的备份往返无损，非法数值和越界输入全部拒绝', () => {
  const ver = fc.tuple(fc.nat({max: 999}), fc.nat({max: 999}), fc.nat({max: 999}))
    .map(([a, b, c]) => `v${a}.${b}.${c}`);
  const bloom = fc.record({
    u: fc.integer({min: 0, max: 100}).map(n => n / 100),
    v: fc.integer({min: 50, max: 100}).map(n => n / 100),
    sky: fc.integer({min: 0, max: 4}),
    planted: fc.integer({min: 0, max: 1_000_000}),
    stage: fc.integer({min: 0, max: 2}),
  });
  const watch = fc.record({
    baseline: ver,
    checked: fc.option(fc.integer({min: 0, max: 8.64e15 - 1}), {nil: undefined}),
    read: fc.option(ver, {nil: undefined}),
    ignored: fc.option(ver, {nil: undefined}),
    status: fc.option(fc.constantFrom('same' as const, 'changed' as const, 'unknown' as const, 'failed' as const), {nil: undefined}),
  }).map(w => Object.fromEntries(Object.entries(w).filter(([, val]) => val !== undefined)));
  const fullRecords = fc.record({
    reading: fc.option(reading, {nil: undefined}),
    checks: fc.option(checks, {nil: undefined}),
    garden: fc.option(fc.array(bloom, {maxLength: 12}), {nil: undefined}),
    visit: fc.option(fc.integer({min: 0, max: 1_000_000}), {nil: undefined}),
    quiet: fc.option(fc.boolean(), {nil: undefined}),
    ambience: fc.option(fc.boolean(), {nil: undefined}),
    locale: fc.option(fc.constantFrom(...languages), {nil: undefined}),
    watch: fc.option(watch, {nil: undefined}),
  }).map(rec => structuredClone(Object.fromEntries(Object.entries(rec).filter(([, val]) => val !== undefined))));

  fc.assert(fc.property(
    fullRecords, fc.constantFrom('light' as const, 'dark' as const, null), fc.boolean(),
    (records, theme, remember) => {
      const db = fixture();
      assert(setRemember(remember));
      assert(setRecord('sky', 2));
      assert(setRecord('noSearch', true));
      const backup = {version: 1 as const, theme, records} as Backup;
      const parsed = parseBackup(JSON.stringify(backup));
      assert.deepEqual(parsed, backup);
      assert(importRecords(parsed!));
      assert.deepEqual(snapshot(theme), backup);
      // Non-portable records never leak into export
      assert(!('sky' in snapshot(theme).records));
      assert(!('remember' in snapshot(theme).records));
      assert(!('noSearch' in snapshot(theme).records));
      assert.equal(db.local.data.get('unrelated'), 'keep');
    },
  ), {seed: 780432, numRuns: 100});

  // Non-finite, negative, float-for-int, and out-of-range inputs must be rejected
  fc.assert(fc.property(
    fc.constantFrom(NaN, Infinity, -Infinity, -1, 1.5, -0.01, 1_000_001),
    bad => {
      assert.equal(decodeRecord('reading', {doc: 'first-task', anchor: '', fraction: bad}), undefined);
      assert.equal(decodeRecord('garden', [{u: bad, v: 0.5, sky: 0, planted: 0, stage: 0}]), undefined);
      assert.equal(decodeRecord('garden', [{u: 0.5, v: bad === 1.5 ? 0.49 : bad, sky: 0, planted: 0, stage: 0}]), undefined);
      assert.equal(decodeRecord('visit', bad), undefined);
      assert.equal(decodeRecord('sky', bad), undefined);
      assert.equal(decodeBackup({version: 1, theme: null, records: {visit: bad}}), undefined);
    },
  ), {seed: 780433, numRuns: 30});
});

test('noSearch 关闭搜索词存储，七语种搜索词相互隔离且受 64 单元与代理对约束', () => {
  fc.assert(fc.property(
    fc.constantFrom(...languages), fc.constantFrom(...languages),
    fc.string({minLength: 1, maxLength: 90}),
    (langA, langB, query) => {
      fixture();
      saveSearch(langA, query);
      const savedA = savedSearch(langA);
      assert(savedA.length <= 64 && query.startsWith(savedA));
      if (!/\p{Surrogate}/u.test(query)) assert.doesNotMatch(savedA, /\p{Surrogate}/u);
      if (langA !== langB) assert.equal(savedSearch(langB), '');
      assert(setRecord('noSearch', true));
      assert.equal(savedSearch(langA), '');
      saveSearch(langB, query);
      assert.equal(savedSearch(langB), '');
    },
  ), {seed: 780434, numRuns: 100});
});

test('继续阅读请求只消费一次，切到无关文档或重复读取都会清空待恢复位置', () => {
  const docId = fc.constantFrom('first-task', 'install', 'apprentice', 'advanced', 'review-bot');
  const bookmark = fc.record({
    doc: docId,
    anchor: fc.constantFrom('', 'assign', 'tools', 'review'),
    fraction: fc.integer({min: 0, max: 100}).map(n => n / 100),
  });
  fc.assert(fc.property(bookmark, docId, docId, (pos, firstDoc, secondDoc) => {
    takeResume('cleanup');
    requestResume(pos);
    const first = takeResume(firstDoc);
    assert.deepEqual(first, firstDoc === pos.doc ? pos : undefined);
    assert.equal(takeResume(pos.doc), undefined);
    assert.equal(takeResume(secondDoc), undefined);
  }), {seed: 780435, numRuns: 100});
});

test('原型键与未知嵌套字段无法绕过备份校验，reading.anchor 必须属于当前文档真实章节', () => {
  const protoKey = fc.constantFrom('__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty');
  const extraKey = fc.oneof(protoKey, fc.stringMatching(/^[a-z]{3,10}$/).filter(k =>
    !['version', 'theme', 'records', 'doc', 'anchor', 'fraction', 'selected', 'u', 'v', 'sky', 'planted', 'stage', 'baseline', 'checked', 'read', 'ignored', 'status'].includes(k)));
  const handbook = {
    outline: {'first-task': {'': '首课', assign: '派单', tools: '核对', review: '复盘'}},
    checklistVersion: '0123456789abcdef',
    checklistCount: 4,
  };
  fc.assert(fc.property(extraKey, protoKey, fc.jsonValue(), (key, badAnchor, val) => {
    const encodedVal = JSON.stringify(val);
    assert.equal(parseBackup(`{"version":1,"theme":null,"records":{},"${key}":${encodedVal}}`), undefined);
    assert.equal(parseBackup(`{"version":1,"theme":null,"records":{"${key}":${encodedVal}}}`), undefined);
    assert.equal(parseBackup(`{"version":1,"theme":null,"records":{"reading":{"doc":"first-task","anchor":"","fraction":0,"${key}":${encodedVal}}}}`), undefined);
    assert.equal(parseBackup(`{"version":1,"theme":null,"records":{"checks":{"version":"0123456789abcdef","selected":[0],"${key}":${encodedVal}}}}`), undefined);
    assert.equal(parseBackup(`{"version":1,"theme":null,"records":{"garden":[{"u":0.5,"v":0.5,"sky":0,"planted":1,"stage":0,"${key}":${encodedVal}}]}}`), undefined);
    assert.equal(parseBackup(`{"version":1,"theme":null,"records":{"watch":{"baseline":"v0.4.7","${key}":${encodedVal}}}}`), undefined);
    // Prototype-key or non-existent anchors must be rejected by fitsHandbook
    const badReading = parseBackup(`{"version":1,"theme":null,"records":{"reading":{"doc":"first-task","anchor":"${badAnchor}","fraction":0.5}}}`);
    assert(badReading !== undefined);
    assert.equal(fitsHandbook(badReading, handbook), false);
    const validEmpty = parseBackup('{"version":1,"theme":null,"records":{"reading":{"doc":"first-task","anchor":"","fraction":0.5}}}');
    const validReal = parseBackup('{"version":1,"theme":null,"records":{"reading":{"doc":"first-task","anchor":"tools","fraction":0.5}}}');
    assert.equal(fitsHandbook(validEmpty!, handbook), true);
    assert.equal(fitsHandbook(validReal!, handbook), true);
  }), {seed: 780436, numRuns: 80, examples: [['__proto__', 'toString', {polluted: true}], ['evil', '__proto__', 'https://evil.test']]});
});

test('P1-6 · 回归：decodeBackup 与 decodeRecord 拒绝 Date、Map、Set、RegExp 及非普通对象实例', () => {
  class FakeWatch { baseline = 'v0.4.7'; }
  const nonPlain: unknown[] = [new Date(), new Map(), new Set(), /abc/, [], new Error('e'), new FakeWatch()];
  for (const bad of nonPlain) {
    assert.equal(decodeBackup({version: 1, records: bad, theme: null}), undefined);
    assert.equal(decodeBackup(bad), undefined);
    assert.equal(decodeBackup({version: 1, records: {watch: bad}, theme: null}), undefined);
    assert.equal(decodeRecord('reading', bad), undefined);
    assert.equal(decodeRecord('checks', bad), undefined);
    assert.equal(decodeRecord('watch', bad), undefined);
  }
  const nullProtoRecords = Object.create(null) as Record<string, unknown>;
  const nullProtoBackup = Object.assign(Object.create(null) as Record<string, unknown>, {
    version: 1, records: nullProtoRecords, theme: null,
  });
  assert.deepEqual(decodeBackup(nullProtoBackup), {version: 1, records: {}, theme: null});
  nullProtoRecords.evil = 1;
  assert.equal(decodeBackup(nullProtoBackup), undefined);
});

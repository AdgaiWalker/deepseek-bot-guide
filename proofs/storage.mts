import assert from 'node:assert/strict';
import {clearRecords, getRecord, groups, importRecords, observe, readRecord, setRecord, setRemember, type Category} from '../src/knowledge/records.ts';
import type {Backup} from '../src/domain/profile.ts';
import {compareUpdate} from '../src/knowledge/updates.ts';
import {fixture} from '../tests/support/storage.mts';

// Check the actual migration, including all synchronous reads, writes, removals
// and notifications. Each slot can be absent, identical or different. Other
// tabs, a process crash and a second fault during rollback are outside this model.
const prefix = 'goodloop.v1.';
const remember = prefix + 'remember';
const fields = [prefix + 'reading', prefix + 'checks'];
let checked = 0, rejected = 0;
for (const on of [false, true]) for (let mask = 0; mask < 3 ** 4; mask++) {
  let steps = 0;
  for (let fault = 0; fault <= steps; fault++) {
    const db = fixture();
    if (!on) db.local.data.set(remember, 'true');
    let state = mask;
    for (const [i, store] of [db.local, db.session].entries()) for (const key of fields) {
      const slot = state % 3;
      if (slot) store.data.set(key, slot === 1 ? 'shared' : `${key}@${i}`);
      state = Math.floor(state / 3);
    }
    const before = db.state(), expected = db.state();
    const [source, target] = on ? [1, 0] : [0, 1];
    for (const key of fields) {
      if (key in before[source]) expected[target][key] = before[source][key];
      else delete expected[target][key];
      delete expected[source][key];
    }
    if (on) expected[0][remember] = 'true';
    else delete expected[0][remember];

    const observed: ReturnType<typeof db.state>[] = [];
    const off = observe(['reading', 'checks', 'remember'], () => observed.push(db.state()));
    db.fail(fault);
    const ok = setRemember(on);
    off();
    if (!fault) {
      steps = db.steps();
      assert(steps > 0 && observed.length > 0);
      for (const state of observed) assert.deepEqual(state, expected);
    } else {
      assert.equal(observed.length, 0);
      rejected++;
    }
    assert.equal(ok, fault === 0);
    assert.deepEqual(db.state(), ok ? expected : before, `on=${on}, mask=${mask}, fault=${fault}`);
    checked++;
  }
}
assert.equal(checked - rejected, 162);
assert(rejected > 0);
console.log('保存位置迁移穷举', checked, '组，单点故障', rejected, '组');

// Exhaustive importRecords partial-overlay & single-point-fault rollback check.
const initialPayloads = {
  reading: {doc: 'first-task', anchor: 'assign', fraction: 0.2},
  checks: {version: '0123456789abcdef', selected: [0]},
  watch: {baseline: 'v0.4.6'},
} as const;
const incomingPayloads = {
  reading: {doc: 'install', anchor: 'tools', fraction: 0.7},
  checks: {version: '0123456789abcdef', selected: [1, 2]},
  watch: {baseline: 'v0.4.7'},
} as const;
const overlayKeys = ['reading', 'checks', 'watch'] as const;
let importCases = 0, importFaults = 0;
for (const persist of [false, true]) {
  for (let have = 0; have < 8; have++) {
    for (let send = 0; send < 8; send++) {
      let steps = 0;
      for (let fault = 0; fault <= steps; fault++) {
        const db = fixture();
        if (persist) db.local.data.set(remember, 'true');
        const initial: Backup['records'] = {};
        const incoming: Backup['records'] = {};
        overlayKeys.forEach((k, bit) => {
          if (have & (1 << bit)) (initial as Record<string, unknown>)[k] = initialPayloads[k];
          if (send & (1 << bit)) (incoming as Record<string, unknown>)[k] = incomingPayloads[k];
        });
        assert(importRecords({version: 1, theme: null, records: initial}));
        const before = db.state();
        const observed: ReturnType<typeof db.state>[] = [];
        const off = observe([...overlayKeys], () => observed.push(db.state()));
        db.fail(fault);
        const ok = importRecords({version: 1, theme: null, records: incoming});
        off();
        if (!fault) {
          steps = db.steps();
          assert.equal(ok, true);
          for (const k of overlayKeys) {
            const want = k in incoming ? incomingPayloads[k] : k in initial ? initialPayloads[k] : undefined;
            assert.deepEqual(getRecord(k), want);
          }
          assert.equal(db.local.data.get('unrelated'), 'keep');
          assert.equal(db.session.data.get('unrelated'), 'keep');
        } else {
          assert.equal(ok, false);
          assert.equal(observed.length, 0);
          assert.deepEqual(db.state(), before, `import rollback persist=${persist} have=${have} send=${send} fault=${fault}`);
          importFaults++;
        }
        importCases++;
      }
    }
  }
}
assert.equal(importCases - importFaults, 128);
assert(importFaults > 0);
console.log('导入覆盖与回滚穷举', importCases, '组，单点故障', importFaults, '组');

// Exhaustive clearRecords independent-store fault resilience across all 6 categories.
const categories: Array<Category | 'all'> = [...Object.keys(groups) as Category[], 'all'];
let clearCases = 0, clearFaults = 0;
for (const cat of categories) {
  let steps = 0;
  for (let fault = 0; fault <= steps; fault++) {
    const db = fixture();
    const allKeys = [...Object.values(groups).flat(), 'remember', 'noSearch'];
    for (const k of allKeys) {
      db.local.data.set(prefix + k, 'v');
      db.session.data.set(prefix + k, 'v');
    }
    db.session.data.set('diybot:search-query', 'old');
    db.local.data.set('diybot:search-details', 'old');
    const beforeTotal = db.local.data.size + db.session.data.size;
    db.fail(fault);
    const ok = clearRecords(cat);
    const afterTotal = db.local.data.size + db.session.data.size;
    if (!fault) {
      steps = db.steps();
      assert.equal(ok, true);
      assert(afterTotal < beforeTotal);
    } else {
      assert.equal(ok, false);
      // Exactly 1 remove failed; every other targeted key in both stores was still removed!
      assert.equal(afterTotal, beforeTotal - (steps - 1), `clearRecords(${cat}) fault=${fault}`);
      clearFaults++;
    }
    assert.equal(db.local.data.get('unrelated'), 'keep');
    assert.equal(db.session.data.get('unrelated'), 'keep');
    clearCases++;
  }
}
assert.equal(clearCases - clearFaults, 6);
assert(clearFaults > 0);
console.log('独立存储清除穷举', clearCases, '组，单点故障', clearFaults, '组');

// Exhaustive update-check state machine BFS using real compareUpdate & storage adapter.
const expectedUpdate = {
  topic: 'bot.review', version: 'v0.4.7', scope: '/start/information#team-agent-preset',
  source: 'https://example.test/release', action: '/start/tools#verify-agent-preset',
  evidence: ['https://example.test/harness.json', 'https://example.test/desktop.json'],
};
type UpdateOutcome = 'same' | 'changed' | 'unknown' | 'failed';
type MachineState = {
  watching: boolean;
  baseline: string;
  attempt: number;
  verifiedBase: string;
  verifiedAttempt: number;
  verifiedStatus: UpdateOutcome | '';
  read: boolean;
  ignored: boolean;
  checked: number;
  unsaved: boolean;
};
const encodeState = (s: MachineState) => JSON.stringify(s);
const initStates: MachineState[] = [
  {watching: false, baseline: '', attempt: 0, verifiedBase: '', verifiedAttempt: -1, verifiedStatus: '', read: false, ignored: false, checked: 0, unsaved: false},
  // Cached stale 'changed' in localStorage before network verification completes!
  {watching: true, baseline: 'v0.4.6', attempt: 0, verifiedBase: '', verifiedAttempt: -1, verifiedStatus: '', read: false, ignored: false, checked: 100, unsaved: false},
];
const seen = new Set<string>();
const queue = [...initStates];
let transitions = 0, readFaults = 0, writeFaults = 0, mismatchSkips = 0;
const fetchResults: Array<{payload: unknown; ok: boolean}> = [
  {payload: expectedUpdate, ok: true},
  {payload: {}, ok: true},
  {payload: null, ok: false},
];
while (queue.length) {
  const s = queue.shift()!;
  const key = encodeState(s);
  if (seen.has(key)) continue;
  seen.add(key);

  const pending = s.watching && (s.verifiedBase !== s.baseline || s.verifiedAttempt !== s.attempt);
  const visibleStatus = s.watching && !pending ? (s.verifiedStatus || undefined) : undefined;
  const unread = visibleStatus === 'changed' && !s.read && !s.ignored;
  // Invariant 1: No stale-cache flash while pending or unwatched
  if (!s.watching || pending) assert.equal(unread, false);
  // Invariant 2: Dismissed (read or ignored) never shows unread
  if (s.read || s.ignored) assert.equal(unread, false);

  const push = (next: MachineState) => {
    transitions++;
    if (!seen.has(encodeState(next))) queue.push(next);
  };

  // Action: watch / unwatch
  if (!s.watching) {
    for (const base of ['v0.4.6', 'v0.4.7']) {
      push({watching: true, baseline: base, attempt: 0, verifiedBase: '', verifiedAttempt: -1, verifiedStatus: '', read: false, ignored: false, checked: 0, unsaved: false});
    }
  } else {
    push({watching: false, baseline: '', attempt: 0, verifiedBase: '', verifiedAttempt: -1, verifiedStatus: '', read: false, ignored: false, checked: 0, unsaved: false});
    if (s.attempt < 1) {
      push({...s, attempt: s.attempt + 1});
    }
    // Action: active fetch completes (exercising read fault, write fault, mismatch skip, and clean write against real records.ts)
    if (pending) {
      for (const res of fetchResults) {
        for (const mode of ['none', 'read', 'write', 'unwatched', 'rebased'] as const) {
          const db = fixture();
          const initialWatch = {
            baseline: s.baseline,
            ...(s.checked ? {checked: s.checked} : {}),
            ...(s.read ? {read: expectedUpdate.version} : {}),
            ...(s.ignored ? {ignored: expectedUpdate.version} : {}),
          };
          if (mode === 'rebased') {
            assert(setRecord('watch', {...initialWatch, baseline: s.baseline === 'v0.4.6' ? 'v0.4.7' : 'v0.4.6'}));
          } else if (mode !== 'unwatched') {
            assert(setRecord('watch', initialWatch));
          }
          const before = db.state();
          const status: UpdateOutcome = res.ok
            ? compareUpdate(res.payload, expectedUpdate, {baseline: s.baseline})
            : 'failed';
          const nextChecked = status === 'failed' || status === 'unknown' ? s.checked : 200;

          // Step 1: production UpdateNotice.tsx reads via readRecord('watch')
          let active: ReturnType<typeof readRecord<'watch'>>;
          let readFailed = false;
          db.fail(mode === 'read' ? 1 : -1);
          try {
            active = readRecord('watch');
          } catch {
            readFailed = true;
          }
          const readSteps = db.steps();
          db.fail(-1);
          assert.equal(readSteps, 1);
          assert.equal(readFailed, mode === 'read');
          if (readFailed) {
            readFaults++;
            assert.deepEqual(db.state(), before);
            push({
              ...s,
              verifiedBase: s.baseline,
              verifiedAttempt: s.attempt,
              verifiedStatus: status,
              checked: s.checked,
              unsaved: true,
            });
            continue;
          }

          // Step 2: guard against concurrent unwatch or baseline switch (never resurrects or overwrites; preserves unsaved)
          if (!active || active.baseline !== s.baseline) {
            assert(mode === 'unwatched' || mode === 'rebased');
            mismatchSkips++;
            assert.deepEqual(db.state(), before);
            continue;
          }

          // Step 3: inject write fault AFTER readRecord succeeded so db.fail(1) hits setItem inside setRecord
          db.fail(mode === 'write' ? 1 : -1);
          const saved = setRecord('watch', {
            ...active, status, ...(nextChecked ? {checked: nextChecked} : {}),
          });
          const writeSteps = db.steps();
          db.fail(-1);
          assert.equal(writeSteps, 1);
          assert.equal(saved, mode === 'none');
          if (mode === 'write') {
            writeFaults++;
            assert.deepEqual(db.state(), before);
          } else if (status === 'failed' || status === 'unknown') {
            assert.equal(nextChecked, s.checked);
            assert.equal(readRecord('watch')?.checked ?? 0, s.checked);
          } else {
            assert.equal(readRecord('watch')?.checked, 200);
            assert.equal(readRecord('watch')?.status, status);
          }
          push({
            ...s,
            verifiedBase: s.baseline,
            verifiedAttempt: s.attempt,
            verifiedStatus: status,
            checked: saved ? nextChecked : s.checked,
            unsaved: !saved,
          });
        }
      }
    }
    // Action: dismiss as read or ignored when unread
    if (unread) {
      push({...s, read: true});
      push({...s, ignored: true});
    }
  }
}
assert(seen.size >= 40 && transitions >= 100);
assert(readFaults > 0 && writeFaults > 0 && mismatchSkips > 0);
console.log('更新状态机穷举', seen.size, '个可达态，', transitions, '条迁移，读故障', readFaults, '次，写故障', writeFaults, '次');

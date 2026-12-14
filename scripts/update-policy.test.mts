import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {teamPreset} from '../content/knowledge/team-preset.ts';
import {buildKnowledge} from '../plugins/knowledge/graph.ts';
import {sameVersion, versionParts} from '../src/domain/version.ts';
import {compareUpdate, noticeSources, publicUpdate} from '../src/knowledge/updates.ts';
import {readRecord, setRecord} from '../src/knowledge/records.ts';
import {fixture} from '../tests/support/storage.mts';

const proof = {topic: 'bot.review', version: 'v1.2.3', scope: '/s', action: '/a', source: 'source', evidence: ['harness', 'desktop']};
const options = {seed: 13425, numRuns: 200};

test('更新只能接受和本地验证过的两份证据完全一致的集合，顺序无关', () => {
  fc.assert(fc.property(fc.array(fc.constantFrom('desktop', 'harness', 'other'), {maxLength: 6}), evidence => {
    const valid = evidence.length === 2 && evidence.includes('harness') && evidence.includes('desktop');
    assert.equal(compareUpdate({...proof, evidence}, proof, {baseline: 'v0.1.0'}), valid ? 'changed' : 'unknown');
  }), {...options, examples: [[['desktop', 'harness', 'other']]]});
});

test('版本按完整数值三元组比较，空字段、指数和符号不能冒充有效版本', () => {
  const triple = fc.tuple(...Array.from({length: 3}, () => fc.nat({max: 4000})));
  fc.assert(fc.property(triple, triple, (a, b) => {
    const change = {...proof, version: 'v' + a.join('.')};
    const delta = a.map((x, i) => x - b[i]).find(Boolean) ?? 0;
    assert.equal(compareUpdate(change, change, {baseline: b.join('.')}),
      delta === 0 ? 'same' : delta > 0 ? 'changed' : 'unknown');
    for (const bad of ['1..2', 'v1.1.1e0', '1.-2.3', '0.0. '])
      assert.equal(compareUpdate(change, change, {baseline: bad}), 'unknown');
  }), options);
});

test('任意单字段偏差、非对象输入或超安全整数版本均判定为 unknown，且与公开清单自洽', () => {
  const locations = new Map(teamPreset.objects.map(o => [o.docId, '/start/' + o.docId]));
  const knowledge = buildKnowledge(teamPreset, locations, '/');
  const expected = publicUpdate(knowledge);
  const sources = noticeSources(knowledge);
  assert.equal(expected.source, sources.release.href);
  assert.deepEqual(expected.evidence, sources.observations.map(o => o.href));
  assert.equal(expected.scope, sources.scope.href);
  assert.equal(expected.action, sources.action.href);
  assert.equal(compareUpdate(expected, expected, {baseline: knowledge.version}), 'same');

  const safePart = fc.integer({min: 0, max: Number.MAX_SAFE_INTEGER});
  fc.assert(fc.property(
    fc.tuple(safePart, safePart, safePart),
    fc.tuple(safePart, safePart, safePart),
    fc.boolean(),
    fc.constantFrom('topic', 'version', 'source', 'scope', 'action') as fc.Arbitrary<'topic' | 'version' | 'source' | 'scope' | 'action'>,
    fc.string({minLength: 0, maxLength: 16}),
    (a, b, prefixV, field, noise) => {
      const va = (prefixV ? 'v' : '') + a.join('.');
      const vb = (prefixV ? '' : 'v') + b.join('.');
      assert.deepEqual(versionParts(va), a);
      assert.deepEqual(versionParts(vb), b);
      const entry = {...expected, version: va};
      const radix = 9007199254740992n;
      const enc = (t: [number, number, number]) => (BigInt(t[0]) * radix + BigInt(t[1])) * radix + BigInt(t[2]);
      const want = enc(a) === enc(b) ? 'same' : enc(a) > enc(b) ? 'changed' : 'unknown';
      assert.equal(compareUpdate(entry, entry, {baseline: vb}), want);
      if (noise !== entry[field]) {
        assert.equal(compareUpdate({...entry, [field]: noise}, entry, {baseline: '0.0.0'}), 'unknown');
      }
      assert.equal(compareUpdate(null, entry, {baseline: '0.0.0'}), 'unknown');
      assert.equal(compareUpdate(noise, entry, {baseline: '0.0.0'}), 'unknown');
      // Over-budget or unsafe-integer versions must be rejected
      assert.equal(versionParts('9007199254740992.0.0'), undefined);
      assert.equal(versionParts('0'.repeat(17) + '.0.0'), undefined);
      assert.equal(versionParts('v1.2'), undefined);
      assert.equal(versionParts('v1.2.3.4'), undefined);
    },
  ), {seed: 13426, numRuns: 150});
});

test('sameVersion 满足等价关系且与 compareUpdate 一致，readRecord 区分缺失与读取故障', () => {
  const part = fc.integer({min: 0, max: 9999});
  fc.assert(fc.property(
    fc.tuple(part, part, part), fc.tuple(part, part, part),
    fc.integer({min: 0, max: 3}), fc.boolean(),
    (a, b, pad, hasV) => {
      const format = (t: [number, number, number], zeros: number, v: boolean) =>
        (v ? 'v' : '') + t.map(n => '0'.repeat(zeros) + String(n)).join('.');
      const canonical = 'v' + a.join('.');
      const variant = format(a, pad, hasV);
      const other = format(b, 0, !hasV);
      // Reflexivity, symmetry, and formatting invariance (optional v, leading zeros)
      assert.equal(sameVersion(canonical, canonical), true);
      assert.equal(sameVersion(canonical, variant), true);
      assert.equal(sameVersion(variant, canonical), true);
      const equal = a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
      assert.equal(sameVersion(canonical, other), equal);
      assert.equal(sameVersion(other, canonical), equal);
      assert.equal(sameVersion(variant, other), equal);
      // Consistency with compareUpdate
      const entry = {...proof, version: canonical};
      assert.equal(compareUpdate(entry, entry, {baseline: variant}), 'same');
      assert.equal(sameVersion(canonical, 'bad'), false);
      assert.equal(sameVersion('bad', 'bad'), false);
      assert.equal(sameVersion(undefined, canonical), false);
    },
  ), {seed: 13427, numRuns: 150, examples: [[[0, 4, 7], [0, 4, 7], 0, false], [[0, 4, 7], [0, 4, 7], 2, true]]});

  // readRecord returns undefined when missing, throws on storage failure (distinguishing unwatch vs I/O failure)
  const db = fixture();
  assert.equal(readRecord('watch'), undefined);
  assert(setRecord('watch', {baseline: 'v0.4.6'}));
  assert.deepEqual(readRecord('watch'), {baseline: 'v0.4.6'});
  db.fail(1);
  assert.throws(() => readRecord('watch'), /storage failure/);
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {prepareTasks} from './prepare-content.mts';

const read = (file: string) => readFileSync(new URL(`../content/${file}.md`, import.meta.url), 'utf8');
const inputs = ['first-case', 'compare-sources', 'review-checklist', 'review-handoff'].map(read) as
  Parameters<typeof prepareTasks>;

test('首课材料的任意排列和两种换行格式都保持 A、B、C 的标准顺序', () => {
  const [original, template, checklist, handoff] = inputs;
  const [prefix, ...sources] = original.split(/(?=^## 资料 [ABC]$)/m);
  const expected = prepareTasks(...inputs);
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const shuffled = prefix + order.map(i => sources[i].trimEnd()).join('\n\n') + '\n';
    for (const newline of ['\n', '\r\n']) {
      const tasks = prepareTasks(shuffled.replaceAll('\n', newline), template, checklist, handoff);
      assert.deepEqual(tasks['first-assignment'].replaceAll('\r\n', '\n'), expected['first-assignment']);
      assert.equal(tasks['review-checklist'], checklist);
      assert.equal(tasks['review-handoff'], handoff);
    }
  }
  assert.match(expected['first-assignment'], /预期材料为 A、B、C/);
  assert.doesNotMatch(expected['compare-sources'], /三份资料|A、B、C/);
  for (const name of ['first-assignment', 'compare-sources'] as const) {
    assert.doesNotMatch(expected[name], /\{\{/);
    assert.match(expected[name], /只用公开或脱敏材料。请勿提供、索要或转述明文密码、API 密钥、私钥或验证码。/);
  }
});

test('拒绝缺项、缺链接、重复材料以及任一未解析或重复的占位符', () => {
  const [original, template, ...rest] = inputs;
  for (const field of ['决定', '硬条件', '案例出处']) {
    assert.throws(() => prepareTasks(original.replace(`## ${field}`, '## 缺项'), template, ...rest), /必填字段/);
  }
  for (const label of ['A', 'B', 'C']) {
    const heading = `## 资料 ${label}`;
    const section = new RegExp(`^${heading}\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, 'm');
    assert.throws(() => prepareTasks(original.replace(section, ''), template, ...rest), /三份非空/);
    assert.throws(() => prepareTasks(original + `\n${heading}\n重复\n`, template, ...rest), /重复章节/);
    assert.throws(() => prepareTasks(original.replace(section, `${heading}\n无链接\n\n`), template, ...rest), /缺少原文链接/);
  }
  for (const slot of ['decision', 'constraints', 'sources']) {
    const marker = `{{${slot}}}`;
    assert.throws(() => prepareTasks(original, template.replace(marker, ''), ...rest), /恰好包含/);
    assert.throws(() => prepareTasks(original, template + marker, ...rest), /恰好包含/);
  }
  assert.throws(() => prepareTasks(original, template + '\n{{unknown}}\n', ...rest), /未替换/);
});

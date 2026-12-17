import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import fc from 'fast-check';
import {firstLesson, handbookGroupId, handbookGroup} from '../src/handbook-navigation.ts';
import {resetSidebarExpansion, sidebarRevision, subscribeToSidebarReset} from '../src/sidebar-expansion.ts';

test('README 的相对链接可用', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0');
  const readmes = tracked.filter(file => /(?:^|\/)README\.md$/i.test(file) && existsSync(file));
  assert(readmes.length > 0);
  for (const file of readmes) {
    const markdown = readFileSync(file, 'utf8').replace(/^```[^]*?^```[^\n]*$/gm, '');
    for (const [, href] of markdown.matchAll(/\]\(<?(\.{1,2}\/[^\s>#)]+)>?(?:#[^\s)]+)?\)/g)) {
      assert(existsSync(resolve(file, '..', decodeURI(href))), `${file} 指向缺失的文件 ${href}`);
    }
  }
});

function extractJsxFormOpeningTags(source: string): string[] {
  const tags: string[] = [];
  for (let i = 0; i < source.length; i++) {
    if (!source.startsWith('<form', i)) continue;
    const next = source[i + 5];
    if (next && !/[\s/>]/.test(next)) continue;
    let depth = 0;
    let j = i + 5;
    for (; j < source.length; j++) {
      const ch = source[j];
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === '>' && depth === 0) {
        tags.push(source.slice(i, j + 1));
        break;
      }
    }
    i = j;
  }
  return tags;
}

test('Goodloop Studio 墓碑防回退：无边框画布 (TB-01) 与表单 noValidate (TB-04)', () => {
  const css = readFileSync(new URL('../studio/src/styles.css', import.meta.url), 'utf8');
  for (const selector of ['.studio-login-stage', '.studio-canvas']) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
    assert(match, `styles.css 缺少 ${selector} 规则`);
    const body = match[1]!;
    assert(/\bborder:\s*0\b/.test(body), `${selector} 必须保持 border: 0`);
    assert(/\bbox-shadow:\s*none\b/.test(body), `${selector} 必须保持 box-shadow: none`);
    assert(/\bbackground:\s*transparent\b/.test(body), `${selector} 必须保持 background: transparent`);
  }

  const studioSrc = new URL('../studio/src/', import.meta.url);
  const tsxFiles = readdirSync(studioSrc, {encoding: 'utf8', recursive: true}).filter(f => f.endsWith('.tsx'));
  let studioFormCount = 0;
  for (const file of tsxFiles) {
    const code = readFileSync(new URL(file, studioSrc), 'utf8');
    for (const tag of extractJsxFormOpeningTags(code)) {
      if (!/className\s*=\s*["'][^"']*\bstudio-form\b/.test(tag)) continue;
      studioFormCount++;
      assert(/\bnoValidate\b/.test(tag), `${file} 中的 .studio-form 缺少 noValidate`);
    }
  }
  assert(studioFormCount >= 5, `预期至少 5 处 .studio-form，实际仅扫描到 ${studioFormCount} 处`);
});

test('生成的站点文件和依赖不进入 Git', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0');
  assert.deepEqual(tracked.filter(file => /^(?:build|\.docusaurus|node_modules|src\/generated|static\/tasks)\//.test(file)), []);
});

test('语言和显示名不改变栏目身份', () => {
  assert.equal(handbookGroupId(firstLesson()), 'guide');
  assert.equal(handbookGroupId('handbook'), 'guide');
  assert.equal(handbookGroupId('tools'), undefined);
  assert.equal(handbookGroupId('diagnostics/no-reply', [{
    id: 'diagnostics', title: '入门', kind: 'group', pages: [{doc: 'diagnostics/no-reply'}],
  }]), 'diagnostics');
  const ident = fc.stringMatching(/^[a-z][a-z0-9-]{1,10}$/);
  const doc = fc.oneof(ident, fc.tuple(ident, ident).map(([a, b]) => `${a}/${b}`));
  fc.assert(fc.property(
    fc.uniqueArray(ident, {minLength: 2, maxLength: 5}),
    fc.uniqueArray(doc, {minLength: 3, maxLength: 10}),
    fc.constantFrom('入门', 'Getting Started', '入門', 'Inicio'),
    (groupIds, docs, sharedTitle) => {
      const sections = groupIds.map((id, i) => ({
        id, title: sharedTitle, kind: 'group' as const,
        pages: docs.filter((_, idx) => idx % groupIds.length === i).map(d => ({doc: d})),
      })).filter(g => g.pages.length > 0);
      for (const group of sections) {
        for (const page of group.pages) {
          assert.equal(handbookGroupId(page.doc, sections), group.id);
        }
      }
      assert.equal(handbookGroupId(undefined, sections), undefined);
      assert.equal(handbookGroupId('not-present-doc', sections), undefined);
    },
  ), {seed: 1950487, numRuns: 100});
});

test('顶栏栏目按侧栏的文档身份高亮，支持嵌套文件和子目录', () => {
  assert.equal(handbookGroup('handbook'), '手册说明');
  assert.equal(handbookGroup('tools'), undefined);
  assert.equal(handbookGroup('diagnostics/no-reply', [{
    label: '入门',
    items: [{type: 'category', items: [{type: 'doc', id: 'diagnostics/no-reply'}]}],
  }]), '入门');
  const ident = fc.stringMatching(/^[a-z][a-z0-9-]{1,10}$/);
  const doc = fc.oneof(ident, fc.tuple(ident, ident).map(([a, b]) => `${a}/${b}`));
  fc.assert(fc.property(
    fc.uniqueArray(ident, {minLength: 2, maxLength: 4}),
    fc.uniqueArray(doc, {minLength: 3, maxLength: 9}),
    fc.integer({min: 0, max: 2}),
    (labels, docs, style) => {
      const wrap = (id: string) => style === 0 ? id
        : style === 1 ? {type: 'doc' as const, id}
          : {type: 'category' as const, items: [{type: 'ref' as const, id}]};
      const sidebar = labels.map((label, i) => ({
        label, items: docs.filter((_, idx) => idx % labels.length === i).map(wrap),
      }));
      for (const [i, id] of docs.entries()) {
        assert.equal(handbookGroup(id, sidebar), labels[i % labels.length]);
      }
      assert.equal(handbookGroup(undefined, sidebar), undefined);
      assert.equal(handbookGroup('missing/doc', sidebar), undefined);
    },
  ), {seed: 1950488, numRuns: 100});
});

test('4e8ceb2 · 属性测试：侧栏重展版本号单调递增，退订后不再接收通知', () => {
  fc.assert(fc.property(
    fc.array(fc.constantFrom('reset', 'sub', 'unsub'), {minLength: 1, maxLength: 40}),
    ops => {
      const start = sidebarRevision();
      let resets = 0;
      const active: Array<{off: () => void; hits: number; expected: number}> = [];
      const retired: Array<{hits: number; frozen: number}> = [];
      for (const op of ops) {
        if (op === 'sub') {
          const entry = {off: () => {}, hits: 0, expected: 0};
          entry.off = subscribeToSidebarReset(() => {entry.hits++;});
          active.push(entry);
        } else if (op === 'unsub' && active.length) {
          const entry = active.pop()!;
          entry.off();
          retired.push({hits: entry.hits, frozen: entry.hits});
          // Keep reference check via closure
          const snapshot = entry.hits;
          retired[retired.length - 1] = {get hits() {return entry.hits;}, frozen: snapshot};
        } else if (op === 'reset') {
          resetSidebarExpansion();
          resets++;
          for (const entry of active) entry.expected++;
        }
      }
      assert.equal(sidebarRevision(), start + resets);
      for (const entry of active) {
        assert.equal(entry.hits, entry.expected);
        entry.off();
      }
      for (const entry of retired) assert.equal(entry.hits, entry.frozen);
    },
  ), {seed: 488204, numRuns: 80});
});

const sessionModelAction = /在主\s*Bot\s*的会话中选用|新建会话[，,]\s*选中[^。；\n]{0,24}模型/;
const pinnedSource = /\]\(https:\/\/github\.com\/Fei-Craft\/DS-Bot\/blob\/[0-9a-f]{40}\//i;

function unsourcedSessionModelActions(markdown: string) {
  return markdown.split(/\r?\n/).filter(line => sessionModelAction.test(line) && !pinnedSource.test(line));
}

test('排查教程提到会话内选模型时提供固定版本依据', () => {
  const observed = ['并在主 Bot 的会话中选用它。', '新建会话，选中刚核对的模型。'];
  assert.deepEqual(unsourcedSessionModelActions(observed.join('\n')), observed);
  assert.deepEqual(unsourcedSessionModelActions('回到主 Bot，发送一条短消息。'), []);
  fc.assert(fc.property(fc.stringMatching(/^[a-f0-9]{40}$/), revision => {
    for (const action of observed) {
      const link = `[原文](https://github.com/Fei-Craft/DS-Bot/blob/${revision}/docs/setup.md)`;
      assert.deepEqual(unsourcedSessionModelActions(action + link), []);
      assert.equal(unsourcedSessionModelActions(action + link.replace(revision, 'main')).length, 1);
    }
  }), {seed: 11502, numRuns: 50});
  const folder = new URL('../docs/', import.meta.url);
  const docs = readdirSync(folder, {encoding: 'utf8', recursive: true})
    .filter(file => /\.mdx?$/.test(file) && !file.startsWith('.'));
  assert(docs.length > 0, '没有可核对的手册正文');
  for (const file of docs) {
    assert.deepEqual(unsourcedSessionModelActions(readFileSync(new URL(file, folder), 'utf8')), [], file);
  }
});

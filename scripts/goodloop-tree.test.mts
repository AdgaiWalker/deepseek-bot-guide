import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {
  buildNavbarFromTree,
  buildSidebarsFromTree,
  goodloopTree,
  validateGoodloopTree,
  type GoodloopTree,
} from '../src/goodloop-tree.ts';

const wikiRoot = resolve(import.meta.dirname, '..');
const docsDir = resolve(wikiRoot, 'docs');
const treePath = resolve(wikiRoot, 'content/goodloop-tree.json');

test('goodloop-tree.json 结构合法、doc 不重复且每个 doc 都有对应 docs/<doc>.md|mdx 文件', () => {
  const raw = JSON.parse(readFileSync(treePath, 'utf8'));
  const result = validateGoodloopTree(raw);
  if (!result.ok) {
    assert.fail(result.errors.join('; '));
  }

  assert.equal(raw.id, 'goodloop');
  assert.equal(raw.parentId, null);
  assert.equal(result.docs.length, new Set(result.docs).size);

  for (const doc of result.docs) {
    const mdPath = resolve(docsDir, `${doc}.md`);
    const mdxPath = resolve(docsDir, `${doc}.mdx`);
    const hasMd = existsSync(mdPath);
    const hasMdx = existsSync(mdxPath);
    assert(hasMd || hasMdx, `goodloop-tree.json 引用了缺失文档：docs/${doc}.md|mdx`);
    assert(!(hasMd && hasMdx), `docs/${doc} 同时存在 .md 与 .mdx 冲突文件`);
  }
});

test('validateGoodloopTree 拦截重复 doc、非法 kind 与非 null parentId', () => {
  const badDup: GoodloopTree = {
    id: 'goodloop',
    parentId: null,
    children: [
      {id: 'information', title: '信息', kind: 'section', pages: [{doc: 'information'}]},
      {id: 'tools', title: '工具', kind: 'section', pages: [{doc: 'information'}]},
    ],
  };
  const dupResult = validateGoodloopTree(badDup);
  assert.equal(dupResult.ok, false);
  assert(dupResult.errors.some(msg => msg.includes('重复 doc')));

  const badRoot = validateGoodloopTree({id: 'goodloop', parentId: 'other', children: []});
  assert.equal(badRoot.ok, false);

  const badKind = validateGoodloopTree({
    id: 'goodloop',
    parentId: null,
    children: [{id: 'x', title: 'X', kind: 'unknown'}],
  });
  assert.equal(badKind.ok, false);
});

test('sidebars 与顶栏从 goodloop-tree.json 派生：单页栏目不显示侧栏，多页栏目自动生成侧栏', () => {
  const currentSidebars = buildSidebarsFromTree(goodloopTree);
  assert.deepEqual(
    currentSidebars.guide.map(cat => ({label: cat.label, items: cat.items})),
    [
      {label: '手册说明', items: ['handbook']},
      {label: '入门', items: ['first-task', 'install']},
      {label: '学徒', items: ['apprentice']},
      {label: '高手', items: ['advanced', 'review-bot']},
    ],
  );
  // 现有「信息」「工具」「日志」只有 1 页，不生成侧栏，保持单页外观一致
  assert.equal('information' in currentSidebars, false);
  assert.equal('tools' in currentSidebars, false);
  assert.equal('log' in currentSidebars, false);

  // 模拟向「入门」第 1 篇和「信息」放入第 2 篇，验证侧栏与顶栏动态派生
  const expandedTree: GoodloopTree = structuredClone(goodloopTree);
  const handbook = expandedTree.children.find(n => n.id === 'prompt-handbook');
  if (handbook?.kind === 'section' && handbook.children) {
    const beginner = handbook.children.find(g => g.id === 'beginner');
    beginner?.pages.unshift({doc: 'new-intro', source: 'iwalk:new-intro'});
  }
  const infoSection = expandedTree.children.find(n => n.id === 'information');
  if (infoSection?.kind === 'section' && infoSection.pages) {
    infoSection.pages.push({doc: 'extra-info', source: 'iwalk:extra-info'});
  }

  const expandedSidebars = buildSidebarsFromTree(expandedTree);
  assert.deepEqual(expandedSidebars.guide[1]?.items, ['new-intro', 'first-task', 'install']);
  assert.deepEqual(expandedSidebars.information, ['information', 'extra-info']);

  const expandedNavbar = buildNavbarFromTree(expandedTree);
  assert.equal(expandedNavbar.title, 'DIYBOT 工作手册');
  const dropdown = expandedNavbar.items.find(
    (item): item is {label: string; items: {to: string; label: string}[]} =>
      typeof item === 'object' && item !== null && 'items' in item && item.label === 'Prompt 手册',
  );
  assert(dropdown);
  assert.equal(dropdown.items.find(i => i.label === '入门')?.to, '/start/new-intro');
});

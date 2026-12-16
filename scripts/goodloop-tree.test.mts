import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import fc from 'fast-check';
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
  const handbookSection = goodloopTree.children.find(n => n.id === 'prompt-handbook');
  assert(handbookSection?.kind === 'section' && handbookSection.children);
  assert.deepEqual(
    currentSidebars.guide.map(cat => ({label: cat.label, items: cat.items})),
    handbookSection.children
      .filter(g => g.pages.length > 0)
      .map(g => ({label: g.title, items: g.pages.map(p => p.doc)})),
  );
  // 单页平铺栏目（例如只有 1 页时）不生成侧栏，多页平铺栏目自动生成侧栏
  for (const node of goodloopTree.children) {
    if (node.kind === 'section' && node.pages) {
      assert.equal(node.id in currentSidebars, node.pages.length > 1);
    }
  }

  // 模拟向「入门」第 1 篇和「信息」放入新页，验证侧栏与顶栏动态派生
  const expandedTree: GoodloopTree = structuredClone(goodloopTree);
  const handbook = expandedTree.children.find(n => n.id === 'prompt-handbook');
  assert(handbook?.kind === 'section' && handbook.children);
  const beginner = handbook.children.find(g => g.id === 'beginner');
  assert(beginner);
  const origBeginnerDocs = beginner.pages.map(p => p.doc);
  beginner.pages.unshift({doc: 'new-intro', source: 'iwalk:new-intro'});

  const infoSection = expandedTree.children.find(n => n.id === 'information');
  assert(infoSection?.kind === 'section' && infoSection.pages);
  const origInfoDocs = infoSection.pages.map(p => p.doc);
  infoSection.pages.push({doc: 'extra-info', source: 'iwalk:extra-info'});

  const expandedSidebars = buildSidebarsFromTree(expandedTree);
  assert.deepEqual(expandedSidebars.guide[1]?.items, ['new-intro', ...origBeginnerDocs]);
  assert.deepEqual(expandedSidebars.information, [...origInfoDocs, 'extra-info']);

  const expandedNavbar = buildNavbarFromTree(expandedTree);
  assert.equal(expandedNavbar.title, 'DIYBOT 工作手册');
  const dropdown = expandedNavbar.items.find(
    (item): item is {label: string; items: {to: string; label: string}[]} =>
      typeof item === 'object' && item !== null && 'items' in item && item.label === 'Prompt 手册',
  );
  assert(dropdown);
  assert.equal(dropdown.items.find(i => i.label === '入门')?.to, '/start/new-intro');
});

test('关于在顶栏日志之后，独立页面不混入教学文章和侧栏', () => {
  const nav = buildNavbarFromTree(goodloopTree);
  const targets = nav.items.map(item => typeof item === 'object' && item && 'to' in item ? item.to : undefined);
  const log = targets.indexOf('/start/log');
  assert(log >= 0);
  assert.equal(targets[log + 1], '/about');
  assert.equal(targets.filter(target => target === '/about').length, 1);
  const aboutItem = nav.items.find(item => typeof item === 'object' && item && 'to' in item && item.to === '/about');
  assert.equal(aboutItem && 'className' in aboutItem ? aboutItem.className : undefined, 'navbar-page-link');
  const logItem = nav.items.find(item => typeof item === 'object' && item && 'to' in item && item.to === '/start/log');
  assert.equal(logItem && 'className' in logItem ? logItem.className : undefined, undefined);
  assert.equal(validateGoodloopTree(goodloopTree).docs.includes('about'), false);
  assert(!('about' in buildSidebarsFromTree(goodloopTree)));
  for (const route of ['//redirect.invalid', 'https://example.org', '/']) {
    assert.equal(validateGoodloopTree({id: 'root', parentId: null,
      children: [{id: 'about', kind: 'page', title: '关于', route}]}).ok, false);
  }
});

test('7e1749e/387987a · 属性测试：任意合法导航树满足文档唯一划分、路由不冲突与侧栏派生规则', () => {
  const ident = fc.stringMatching(/^[a-z][a-z0-9-]{1,10}$/).filter(s => s !== 'guide' && s !== 'root' && s !== 'home' && s !== 'handbook');
  const docId = fc.oneof(ident, fc.tuple(ident, ident).map(([a, b]) => `${a}/${b}`));
  fc.assert(fc.property(
    fc.uniqueArray(ident, {minLength: 4, maxLength: 10}),
    fc.uniqueArray(docId, {minLength: 5, maxLength: 14}),
    fc.integer({min: 1, max: 3}),
    fc.integer({min: 1, max: 3}),
    (ids, docs, groupCount, flatCount) => {
      const groupIds = ids.slice(0, groupCount);
      const flatIds = ids.slice(groupCount, groupCount + flatCount);
      const pageId = ids[groupCount + flatCount];
      let cursor = 0;
      const groups = groupIds.map((gid, idx) => {
        const take = idx === 0 ? 2 : 1;
        const slice = docs.slice(cursor, cursor + take);
        cursor += slice.length;
        return {id: gid, title: `G-${gid}`, kind: 'group' as const, pages: slice.map(doc => ({doc}))};
      }).filter(g => g.pages.length > 0);
      const flats = flatIds.map((fid, idx) => {
        const take = idx === 0 ? 2 : 1;
        const slice = docs.slice(cursor, cursor + take);
        cursor += slice.length;
        return {id: fid, title: `S-${fid}`, kind: 'section' as const, pages: slice.map(doc => ({doc}))};
      }).filter(s => s.pages.length > 0);
      if (!groups.length || !flats.length || !pageId) return;
      const tree: GoodloopTree = {
        id: 'root',
        parentId: null,
        children: [
          {id: 'home', title: 'Site Title', kind: 'home', route: '/'},
          {id: 'handbook', title: 'Main Handbook', kind: 'section', children: groups},
          ...flats,
          {id: pageId, title: 'Standalone', kind: 'page', route: `/${pageId}`},
          {id: 'ext-' + pageId, title: 'Docs', kind: 'external', href: `https://example.test/${pageId}`},
        ],
      };
      const check = validateGoodloopTree(tree);
      assert.equal(check.ok, true, check.errors.join('; '));
      const allDocs = [...groups.flatMap(g => g.pages), ...flats.flatMap(s => s.pages)].map(p => p.doc);
      assert.deepEqual(check.docs, allDocs);
      assert.equal(new Set(check.docs).size, allDocs.length);
      const sidebars = buildSidebarsFromTree(tree);
      assert.equal(sidebars.guide.length, groups.length);
      for (const s of flats) {
        if (s.pages.length > 1) assert.deepEqual(sidebars[s.id], s.pages.map(p => p.doc));
        else assert.equal(Object.hasOwn(sidebars, s.id), false);
      }
      assert.equal(Object.hasOwn(sidebars, pageId), false);
      const nav = buildNavbarFromTree(tree);
      assert.equal(nav.title, 'Site Title');
      assert.deepEqual(nav.items[0], {type: 'search', position: 'left'});
      // Negative mutations must all be rejected
      const dupSection = structuredClone(tree);
      dupSection.children.push({id: 'second-hb', title: 'Dup', kind: 'section',
        children: [{id: 'dup-g', title: 'DG', kind: 'group', pages: [{doc: 'unique-extra-doc'}]}]});
      assert.equal(validateGoodloopTree(dupSection).ok, false);
      const badRoute = structuredClone(tree);
      badRoute.children.push({id: 'collide', title: 'C', kind: 'page', route: `/start/${allDocs[0]}`});
      assert.equal(validateGoodloopTree(badRoute).ok, false);
      assert.throws(() => buildNavbarFromTree(badRoute), /重复 route/);
      const badScheme = structuredClone(tree);
      badScheme.children.push({id: 'bad-ext', title: 'Bad', kind: 'external', href: 'javascript:alert(1)'});
      assert.equal(validateGoodloopTree(badScheme).ok, false);
      for (const reserved of ['guide', '__proto__', 'prototype', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
        const badSidebar = structuredClone(tree);
        badSidebar.children.push({id: reserved, title: 'Reserved', kind: 'section', pages: [{doc: 'r-doc-1'}, {doc: 'r-doc-2'}]});
        assert.equal(validateGoodloopTree(badSidebar).ok, false, reserved);
        assert.throws(() => buildSidebarsFromTree(badSidebar));
      }
    },
  ), {seed: 71749, numRuns: 100});
});

test('允许空的草稿分组进入 goodloop-tree.json，公开侧栏与顶栏自动跳过空分组', () => {
  const treeWithEmptyGroup: GoodloopTree = structuredClone(goodloopTree);
  const handbook = treeWithEmptyGroup.children.find(n => n.id === 'prompt-handbook');
  assert(handbook?.kind === 'section' && handbook.children);
  handbook.children.push({id: 'draft-bucket', title: '待收录草稿', kind: 'group', pages: []});

  const check = validateGoodloopTree(treeWithEmptyGroup);
  assert.equal(check.ok, true, check.errors.join('; '));

  const sidebars = buildSidebarsFromTree(treeWithEmptyGroup);
  assert.equal(sidebars.guide.some(cat => cat.label === '待收录草稿'), false);

  const nav = buildNavbarFromTree(treeWithEmptyGroup);
  const hbNav = nav.items.find(i => typeof i === 'object' && i && 'items' in i);
  assert(hbNav && 'items' in hbNav && Array.isArray(hbNav.items));
  assert.equal(hbNav.items.some(i => typeof i === 'object' && i && 'label' in i && i.label === '待收录草稿'), false);

  // 三个内置空框架分组（先用上 / 工具与工作流 / 一起解）存在且合法，空时自动从公开侧栏和顶栏省略
  const liveHandbook = goodloopTree.children.find(n => n.id === 'prompt-handbook');
  assert(liveHandbook?.kind === 'section' && liveHandbook.children);
  for (const [id, title] of [
    ['give-first', '先用上'],
    ['toolkits', '工具与工作流'],
    ['co-create', '一起解'],
  ] as const) {
    const group = liveHandbook.children.find(g => g.id === id);
    assert(group, `goodloop-tree.json 缺少框架分组 ${id}`);
    assert.equal(group.title, title);
    if (group.pages.length === 0) {
      assert.equal(buildSidebarsFromTree(goodloopTree).guide.some(cat => cat.label === title), false);
    }
  }
});

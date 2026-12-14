import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import fc from 'fast-check';
import {buildNavbarFromTree, buildSidebarsFromTree, goodloopTree, validateGoodloopTree} from '../src/goodloop-tree.ts';
import {clipboardMarkdown, documentKey, expandKnowledge} from '../src/knowledge/public.ts';
import {mapMarkdownProse} from '../src/knowledge/markdown-text.ts';
import {resolveArticleLinks, articleMarkdown} from './article-markdown.mts';
import {prepareTasks} from './prepare-content.mts';
import {buildSearchCatalog, projectArticle} from '../plugins/knowledge/search.ts';
import {createSiteSearch, matchParts, matchExcerpt} from '../src/knowledge/site-search.ts';
import {projectReadbacks} from '../plugins/knowledge/readbacks.ts';
import {buildKnowledge} from '../plugins/knowledge/graph.ts';
import {teamPreset} from '../content/knowledge/team-preset.ts';

const run = {seed: 710527, numRuns: 100};
const segment = fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/);
const chars = fc.constantFrom('a', '中', '𠮷', 'e\u0301', ' ', '.', '１', '。', '+');
const prose = fc.array(chars, {minLength: 1, maxLength: 130}).map(s => s.join(''));
const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('b0603e9/fa1b124/1950487 · 子目录、查询参数及锚点随文档迁移，复制只绑定当前原点', () => {
  fc.assert(fc.property(segment, segment, fc.boolean(), fc.boolean(), (folder, label, angle, query) => {
    const origin = `https://${label}.example.test:8443`;
    const suffix = (query ? '?source=nav' : '') + '#details';
    const link = (url: string) => `[示例](${angle ? '<' : ''}${url}${suffix}${angle ? '>' : ''})`;
    const local = link('../ref.mdx');
    const destination = `/${folder}/start/${encodeURIComponent('手册')}/${label}`;
    const foreign = [link('//cdn.example.org/a'), link('https://docs.example.org/a')].join('\n');
    const code = '~~~md\n' + local + '\n' + link('/literal') + '\n~~~';
    const raw = resolveArticleLinks([local, foreign, code].join('\n'), 'docs/sub/item.md', new Map([['docs/ref.mdx', destination]]));
    const copy = clipboardMarkdown(raw, origin);
    assert.equal(copy, [link(origin + destination), foreign, code].join('\n'));
    assert.equal(clipboardMarkdown(copy, origin), copy);
  }), run);
});

test('4e8ceb2 · 围栏中的标题和指令不参与投影，Setext 和重复标题完整保留', async () => {
  await fc.assert(fc.asyncProperty(segment, fc.integer({min: 3, max: 9}), fc.boolean(), async (name, length, ticks) => {
    const fence = (ticks ? '`' : '~').repeat(length);
    const example = [fence + 'md', '# pretend', '<CopyPrompt name="bad" label="demo" />', fence].join('\n');
    const doc = `${example}\n\n# Title\n\n${name}\n---\n\n## ${name}\n`;
    const {markdown, search} = await projectArticle(doc, 'Title', '/t', 'mdx', {}, s => s);
    assert(markdown.includes(example));
    assert.deepEqual(search.map(row => row.href), ['/t', '/t#' + name, '/t#' + name + '-1']);
  }), {...run, numRuns: 35});
});

test('f633e41/2093655 · 派单在首课只填一次，模板恰好留下三处，材料不得干扰 Markdown 围栏', () => {
  const template = read('content/compare-sources.md'), source = read('content/first-case.md');
  fc.assert(fc.property(segment, fc.integer({min: 3, max: 20}), (nonce, depth) => {
    const note = 'note-' + nonce + '\n' + '~'.repeat(depth);
    const tasks = prepareTasks(source.replace('## 资料 B', note + '\n\n## 资料 B'), template, 'review', 'handoff');
    const prompt = tasks['first-assignment'];
    assert.equal(prompt.split(note).length, 2);
    assert(!tasks['compare-sources'].includes(note));
    assert.equal(tasks['compare-sources'].match(/【[^】]+】/g)?.length, 3);
    const article = articleMarkdown('<CopyPrompt name="first-assignment" label="sample" />', 'test', tasks);
    assert(article.includes('~'.repeat(depth + 1) + 'markdown\n' + prompt.trim()));
    assert.match(prompt, /请勿.*明文密码.*API 密钥/);
  }), run);
});

test('7e1749e/387987a · 任意栏目标题和文章序列投影为同一份侧栏与顶栏', () => {
  fc.assert(fc.property(fc.uniqueArray(segment, {minLength: 1, maxLength: 12}), segment, (ids, title) => {
    const copy = structuredClone(goodloopTree);
    const section = copy.children.find(n => n.id === 'prompt-handbook');
    assert(section?.kind === 'section' && section.children?.length);
    const group = section.children[1];
    group.title = title;
    group.pages = ids.map(id => ({doc: 'nested/' + id}));
    const side = buildSidebarsFromTree(copy);
    const menu = buildNavbarFromTree(copy).items.find(item => typeof item === 'object' && item && 'items' in item);
    assert(menu && typeof menu === 'object' && 'items' in menu && Array.isArray(menu.items));
    assert.deepEqual(side.guide[1].items, ids.map(id => 'nested/' + id));
    assert.equal(menu.items[1].to, '/start/' + side.guide[1].items[0]);
    assert.equal(menu.items[1].label, title);
    copy.children.push({kind: 'page', id: 'new-page', title, route: menu.items[1].to});
    assert.throws(() => buildSidebarsFromTree(copy), /重复 route/);
    assert.throws(() => buildNavbarFromTree(copy), /重复 route/);
    copy.children.pop();
    group.pages.push(group.pages[0]);
    assert.equal(validateGoodloopTree(copy).ok, false);
    assert.throws(() => buildNavbarFromTree(copy));
  }), run);
});

test('4e8ceb2 · 摘录与高亮不拆开 Unicode 字符，短语命中必须在片段中', () => {
  fc.assert(fc.property(prose, prose, fc.constantFrom('A+B', '𠮷文', 'v1.2.3', '目录'), (a, b, term) => {
    const excerpt = matchExcerpt(a + term + b, [term]);
    const parts = matchParts(excerpt, [term]);
    assert.equal(parts.map(p => p.text).join(''), excerpt);
    assert(parts.some(p => p.matched && p.text === term));
    assert.doesNotMatch(excerpt, /\p{Surrogate}/u);
  }), run);
});

test('搜索预计算与逐次排序等价，语言、记录顺序、同名标题和 16 条上限不改变结果', () => {
  fc.assert(fc.property(fc.array(prose, {minLength: 1, maxLength: 21}), texts => {
    const records = texts.map((text, i) => ({href: '/doc/' + i, title: '资料', text: text + ' 子目录 交接 Prompt'}));
    const catalog = buildSearchCatalog(records);
    assert(Object.keys(catalog.rankings).length <= 320);
    if (texts.length >= 4) assert(catalog.rankings.prompt?.length);
    const search = createSiteSearch(JSON.parse(JSON.stringify(catalog))), reference = createSiteSearch(records);
    for (const term of ['资料', '子目录', '交接 promt', '𠮷', ' ', '没有这个词', 'A+B', 'PROMPT', 'constructor', '__proto__']) {
      const hits = search(term);
      assert.deepEqual(hits, reference(term));
      assert.equal(new Set(hits.map(h => h.record.href)).size, hits.length);
      assert(hits.length <= 16);
    }
    assert.equal(search('子目录').length, Math.min(16, texts.length));
  }), {...run, numRuns: 35});
});

test('8dc5a33 · 四个配置场景的已核对字段必须非空，额外字段不随读回公开', () => {
  const a = read('knowledge-sample/readback-v047.json'), b = read('knowledge-sample/desktop-readback-v047.json');
  const project = (harness: unknown, doc: unknown) =>
    projectReadbacks(JSON.stringify(harness), JSON.stringify(doc), teamPreset.relations[0].id);
  const baseA = JSON.parse(a), baseB = JSON.parse(b);
  const original = project(baseA, baseB);
  const extraKey = fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9_]{2,12}$/)
    .filter(k => !['version', 'upstreamCommit', 'environment', 'observations', 'product', 'engine', 'sourceCommit', 'relationId', 'configuredModel', 'teamDefaultBefore', 'teamDefaultAfter', 'cases'].includes(k));
  fc.assert(fc.property(extraKey, fc.jsonValue(), fc.constantFrom('', '   ', '\t'), (key, extra, invalid) => {
    const h = structuredClone(baseA), d = structuredClone(baseB);
    h[key] = extra;
    h.observations[key] = extra;
    d[key] = extra;
    d.cases.existing[key] = extra;
    assert.deepEqual(project(h, d), original);
    const badD = structuredClone(baseB);
    badD.teamDefaultAfter = badD.cases['new-inherits'].savedPreset = invalid;
    assert.throws(() => project(baseA, badD));
    const badH = structuredClone(baseA);
    badH.observations.teamDefault = badH.observations.newInherits.session = badH.observations.newInherits.saved = invalid;
    assert.throws(() => project(badH, baseB));
  }), run);
});

test('8d869f7/8dc5a33 · 打乱对象、关系和证据顺序不影响出处，两个读回 ID 不能指向同一份材料', () => {
  const routes = new Map(teamPreset.objects.map(item => [item.docId, '/start/' + item.docId]));
  const original = buildKnowledge(teamPreset, routes);
  const ids = new Set<string>(teamPreset.readbackIds);
  const evidence = [...teamPreset.evidence];
  const objects = [...teamPreset.objects];
  const relations = [...teamPreset.relations];
  fc.assert(fc.property(
    fc.shuffledSubarray(objects, {minLength: objects.length}),
    fc.shuffledSubarray(relations, {minLength: relations.length}),
    fc.shuffledSubarray(evidence, {minLength: evidence.length}),
    segment,
    fc.constantFrom('/', '/en/', '/preview/guide/'),
    (objOrder, relOrder, evOrder, file, base) => {
      const baseRef = buildKnowledge(teamPreset, routes, base);
      const sorted = buildKnowledge({...teamPreset, objects: objOrder, relations: relOrder, evidence: evOrder}, routes, base);
      assert.deepEqual(sorted.entries, baseRef.entries);
      assert.deepEqual(sorted.cases, baseRef.cases);
      assert.deepEqual(sorted.notice, baseRef.notice);
      assert.equal(sorted.entries.log.relationId, sorted.entries.recipe.relationId);
      const duplicate = evOrder.map(item => ids.has(item.id) ? {...item, url: 'evidence/' + file} : item);
      assert.throws(() => buildKnowledge({...teamPreset, evidence: duplicate}, routes), /独立读回/);
    },
  ), run);
});

test('b0603e9/4e8ceb2 · mapMarkdownProse、documentKey 与 expandKnowledge 遵守围栏隔离和幂等性', () => {
  const fenceSpec = fc.record({
    indent: fc.constantFrom('', ' ', '  ', '   '),
    char: fc.constantFrom('`', '~'),
    len: fc.integer({min: 3, max: 8}),
    closed: fc.boolean(),
  });
  const routes = new Map(teamPreset.objects.map(item => [item.docId, '/start/' + item.docId]));
  const data = buildKnowledge(teamPreset, routes);
  fc.assert(fc.property(fenceSpec, segment, fc.boolean(), ({indent, char, len, closed}, slug, slash) => {
    const path = `/${slug}/start/item${slash ? '/' : ''}`;
    assert.equal(documentKey(documentKey(path)), documentKey(path));
    assert(!documentKey(path).endsWith('/'));
    const open = indent + char.repeat(len) + (char === '`' ? 'md' : 'markdown');
    const inner = '<!-- diybot-knowledge:log -->\n[示例](/local)';
    const block = closed ? `${open}\n${inner}\n${indent}${char.repeat(len)}` : `${open}\n${inner}`;
    const doc = `[外](/out)\n\n${block}\n\n${closed ? '<!-- diybot-knowledge:recipe -->' : ''}`;
    assert.equal(mapMarkdownProse(doc, s => s), doc);
    const expanded = expandKnowledge(doc, data, `https://${slug}.example.test`);
    assert(expanded.includes(inner), '围栏内部不应展开或改写');
    if (closed) assert(expanded.includes(`diybot-relation: ${data.entries.recipe.relationId}`));
    const copied = clipboardMarkdown(expanded, `https://${slug}.example.test`);
    assert.equal(clipboardMarkdown(copied, `https://${slug}.example.test`), copied);
  }), run);
});

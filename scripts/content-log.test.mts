import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import fc from 'fast-check';
import {teamPreset} from '../content/knowledge/team-preset.ts';
import knowledgePlugin from '../plugins/knowledge/index.ts';
import {
  buildContentLog,
  extractArticleSummary,
  groupContentLogByDate,
  normalizeLogDate,
  type ContentLogEntry,
} from '../src/domain/content-log.ts';
import {isValidIsoDate, validateGoodloopTree, type GoodloopTree} from '../src/domain/navigation.ts';
import {goodloopTree} from '../src/goodloop-tree.ts';
import {contentLogMarkdown, expandContentLog} from '../src/knowledge/public.ts';
import {articleMarkdown} from './article-markdown.mts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('isValidIsoDate 与 validateGoodloopTree 严格校验 addedAt 格式和合法日历日', () => {
  for (const ok of ['2026-12-16', '2024-02-29', '2026-12-16T21:11:46+08:00', '2026-12-16T13:11:46Z']) {
    assert.equal(isValidIsoDate(ok), true, ok);
    assert.equal(normalizeLogDate(ok), ok);
  }
  for (const bad of ['', '2026-02-29', '2026-13-01', '2026-12-32', '2026-12-16T25:00:00Z', '12/16/2026', 'not-a-date']) {
    assert.equal(isValidIsoDate(bad), false, bad);
    assert.equal(normalizeLogDate(bad), undefined);
  }
  assert.equal(normalizeLogDate(new Date('2026-12-16T08:00:00Z')), '2026-12-16');

  const validTree: GoodloopTree = structuredClone(goodloopTree);
  assert.equal(validateGoodloopTree(validTree).ok, true);

  const badTree: GoodloopTree = structuredClone(goodloopTree);
  const tools = badTree.children.find(n => n.id === 'tools');
  assert(tools?.kind === 'section' && tools.pages);
  tools.pages[0] = {doc: 'tools', addedAt: '2026-02-30'};
  assert.equal(validateGoodloopTree(badTree).ok, false);
});

test('extractArticleSummary 优先采用显式 description，否则跳过标题/署名/围栏提取首段干净摘要', () => {
  assert.equal(extractArticleSummary('# 标题\n\n正文', '手写 **简介**'), '手写 简介');

  const streamDoc = [
    '# 个人 BOT 技术栈',
    '',
    '> 来源：[Walker · Dora](https://www.iwalk.pro/posts/bot)（水流 `iwalk:bot`）',
    '',
    '承接自 [生产关系视角下的人机协作信息生产](https://www.iwalk.pro/posts/2026-11-19)。',
    '',
    '## 1、底座',
  ].join('\n');
  assert.equal(extractArticleSummary(streamDoc), '承接自 生产关系视角下的人机协作信息生产。');

  const fencedDoc = [
    '---',
    'title: 示例',
    '---',
    '',
    '# 示例',
    '',
    '```prompt title="忽略代码块"',
    '代码块里的文字不应作为摘要。',
    '```',
    '',
    '<!-- 忽略注释 -->',
    '',
    '## 解决什么问题',
    '',
    '把 **关键步骤** 讲清楚，直接用 `命令` 验证。',
  ].join('\n');
  assert.equal(extractArticleSummary(fencedDoc), '把 关键步骤 讲清楚，直接用 命令 验证。');

  // 属性测试：任意含代理对字符的超长文本都不会被截断出孤立代理项
  const chunk = fc.constantFrom('你好', '𠮷文', 'world ', '测试。', 'abc ');
  fc.assert(fc.property(fc.array(chunk, {minLength: 1, maxLength: 60}), parts => {
    const out = extractArticleSummary(`# Title\n\n${parts.join('')}`);
    assert.doesNotMatch(out, /\p{Surrogate}/u);
    assert(Array.from(out).length <= 97);
  }), {seed: 20261216, numRuns: 80});
});

test('buildContentLog 按最新上传倒序排列，支持同日时间戳、本地化分组与水流署名，并排除 log/草稿/未列出页面', () => {
  const tree: GoodloopTree = {
    id: 'goodloop',
    parentId: null,
    children: [
      {
        id: 'prompt-handbook',
        title: 'Prompt 手册',
        kind: 'section',
        children: [
          {
            id: 'beginner',
            title: '入门',
            kind: 'group',
            pages: [
              {doc: 'older', addedAt: '2026-12-02'},
              {doc: 'same-day-late', addedAt: '2026-12-16T18:00:00+08:00'},
              {doc: 'bot-post', source: 'iwalk:bot', addedAt: '2026-12-15'},
            ],
          },
          {
            id: 'give-first',
            title: '先用上',
            kind: 'group',
            pages: [
              {doc: 'same-day-early', addedAt: '2026-12-16T09:30:00+08:00'},
              {doc: 'frontmatter-override', addedAt: '2026-12-01'},
              {doc: 'draft-doc', addedAt: '2026-12-20'},
              {doc: 'unlisted-doc', addedAt: '2026-12-21'},
              {doc: 'git-fallback'},
            ],
          },
        ],
      },
      {id: 'log', title: '日志', kind: 'section', pages: [{doc: 'log', addedAt: '2026-12-22'}]},
    ],
  };

  const entries = buildContentLog(
    tree,
    [
      {id: 'older', title: '旧文章', href: '/en/start/older', summary: '旧摘要'},
      {id: 'same-day-late', title: '晚上传', href: '/en/start/same-day-late', summary: '晚摘要'},
      {id: 'bot-post', title: '技术栈', href: '/en/start/bot-post', summary: '流摘要'},
      {id: 'same-day-early', title: '早上传', href: '/en/start/same-day-early', summary: '早摘要'},
      {id: 'frontmatter-override', title: '显式日期', href: '/en/start/frontmatter-override', date: '2026-12-17', summary: '覆盖日期'},
      {id: 'draft-doc', title: '草稿', href: '/en/start/draft-doc', summary: '不应出现', draft: true},
      {id: 'unlisted-doc', title: '未列出', href: '/en/start/unlisted-doc', summary: '不应出现', unlisted: true},
      {id: 'git-fallback', title: 'Git 兜底', href: '/en/start/git-fallback', fallbackDate: '2026-12-10T10:00:00+08:00', summary: '回退日期'},
      {id: 'log', title: '日志', href: '/en/start/log', summary: '不应自列'},
    ],
    {groupTitles: {beginner: 'Getting started', 'give-first': 'Start here'}},
  );

  assert.deepEqual(entries.map(e => e.docId), [
    'frontmatter-override',
    'same-day-late',
    'same-day-early',
    'bot-post',
    'git-fallback',
    'older',
  ]);
  assert.equal(entries[0]?.date, '2026-12-17');
  assert.equal(entries[1]?.groupTitle, 'Getting started');
  assert.equal(entries[3]?.streamName, 'Walker · Dora');
  assert.equal(entries[4]?.date, '2026-12-10');

  const groups = groupContentLogByDate(entries);
  assert.deepEqual(groups.map(g => [g.date, g.entries.map(e => e.docId)]), [
    ['2026-12-17', ['frontmatter-override']],
    ['2026-12-16', ['same-day-late', 'same-day-early']],
    ['2026-12-15', ['bot-post']],
    ['2026-12-10', ['git-fallback']],
    ['2026-12-02', ['older']],
  ]);

  // 属性测试：按日分组保持原有条目总数、顺序和日期一致性
  const dateArb = fc.constantFrom('2026-12-16', '2026-12-15', '2026-12-05', '');
  fc.assert(fc.property(
    fc.array(fc.tuple(dateArb, fc.stringMatching(/^[a-z]{2,8}$/)), {maxLength: 20}),
    pairs => {
      const sample: ContentLogEntry[] = pairs
        .sort((a, b) => (Boolean(b[0]) ? 1 : 0) - (Boolean(a[0]) ? 1 : 0) || b[0].localeCompare(a[0]))
        .map(([date, id], i) => ({
          docId: `${id}-${i}`, title: id, href: `/start/${id}-${i}`,
          date, sortKey: date, groupId: 'g', groupTitle: 'G', summary: '',
        }));
      const grouped = groupContentLogByDate(sample);
      assert.deepEqual(grouped.flatMap(g => g.entries), sample);
      for (let i = 1; i < grouped.length; i += 1) {
        assert.notEqual(grouped[i]!.date, grouped[i - 1]!.date);
      }
    },
  ), {seed: 20261217, numRuns: 80});
});

test('contentLogMarkdown 与 expandContentLog 遵守围栏隔离，且 articleMarkdown 正确替换 ContentLog 与折叠版 KnowledgeLinks', () => {
  const md = articleMarkdown(
    '<ContentLog />\n\n<KnowledgeLinks entry="log" collapsed />\n',
    '日志',
    {},
  );
  assert.ok(md.includes('<!-- diybot-content-log -->'));
  assert.ok(md.includes('<!-- diybot-knowledge:log -->'));

  const entries: ContentLogEntry[] = [
    {
      docId: 'new-article', title: '新上传的文章', href: '/start/new-article',
      date: '2026-12-18', sortKey: '2026-12-18', groupId: 'give-first',
      groupTitle: '先用上', summary: '一句干净的摘要。',
    },
  ];
  const sample = '```md\n<!-- diybot-content-log -->\n```\n\n<!-- diybot-content-log -->\n';
  const expanded = expandContentLog(sample, entries, 'https://goodloop.si');
  assert.ok(expanded.includes('```md\n<!-- diybot-content-log -->\n```'));
  assert.ok(expanded.includes('## 2026-12-18'));
  assert.ok(expanded.includes('- [新上传的文章](https://goodloop.si/start/new-article) · 先用上 — 一句干净的摘要。'));
  assert.equal(expandContentLog(expanded, entries, 'https://goodloop.si'), expanded);
  assert.ok(contentLogMarkdown(entries).includes('[新上传的文章](/start/new-article)'));
});

test('knowledgePlugin 端到端：新增一篇文章自动出现在 content-log.json 与 articles/start/log.md，且不污染 /start/log 搜索', async t => {
  const siteDir = await mkdtemp(join(tmpdir(), 'diybot-content-log-'));
  t.after(() => rm(siteDir, {force: true, recursive: true}));
  const paths = [
    'content/first-case.md', 'content/compare-sources.md', 'content/review-checklist.md',
    'content/review-handoff.md', 'content/llms.txt', 'content/goodloop-tree.json',
    'knowledge-sample/readback-v047.json', 'knowledge-sample/desktop-readback-v047.json',
  ];
  await Promise.all(['docs', 'content', 'knowledge-sample'].map(dir => mkdir(join(siteDir, dir))));
  await Promise.all(paths.map(name => writeFile(join(siteDir, name), read(name))));

  const tree = JSON.parse(read('content/goodloop-tree.json')) as GoodloopTree;
  const handbook = tree.children.find(n => n.id === 'prompt-handbook');
  assert(handbook?.kind === 'section' && handbook.children);
  const guide = handbook.children.find(g => g.id === 'guide');
  assert(guide);
  guide.pages.push({doc: 'brand-new-note', addedAt: '2026-12-25T10:00:00+08:00'});
  await writeFile(join(siteDir, 'content/goodloop-tree.json'), JSON.stringify(tree, null, 2));

  const baseUrl = '/';
  const plugin = knowledgePlugin({
    siteDir,
    baseUrl,
    generatedFilesDir: join(siteDir, '.docusaurus'),
    siteConfig: {markdown: {format: 'detect'}, trailingSlash: false},
  } as Parameters<typeof knowledgePlugin>[0]);

  const uniquePresetDocs = [...new Map(teamPreset.objects.map(node => [node.docId, {id: node.docId, anchor: node.anchor, ext: 'mdx' as const}])).values()];
  const docs = [
    ...uniquePresetDocs,
    {id: 'brand-new-note', anchor: '', ext: 'md' as const},
  ].map(({id, anchor, ext}) => ({
    id,
    path: `docs/${id}.${ext}`,
    source: `@site/docs/${id}.${ext}`,
    title: id === 'brand-new-note' ? '刚上传的新文章' : id,
    anchor,
    permalink: `${baseUrl}start/${id}`,
    draft: false,
    unlisted: false,
  }));

  await writeFile(join(siteDir, 'docs/brand-new-note.md'), '# 刚上传的新文章\n\n独一无二的摘要标记词xyz。\n');
  for (const doc of docs) {
    if (doc.id === 'brand-new-note') continue;
    if (doc.id === 'log') {
      await writeFile(join(siteDir, doc.path), '# 日志\n\n<ContentLog />\n\n<KnowledgeLinks entry="log" collapsed />\n');
    } else {
      await writeFile(join(siteDir, doc.path), `# ${doc.title}\n\n正文 ${doc.id}\n`);
    }
  }

  const generated = new Map<string, unknown>();
  await plugin.allContentLoaded!({
    allContent: {'docusaurus-plugin-content-docs': {default: {loadedVersions: [{docs}]}}},
    actions: {createData: async (key, value) => {generated.set(key, value); return key;}, addRoute() {}, setGlobalData() {}},
  });

  const contentLog = generated.get('content-log.json') as ContentLogEntry[];
  assert.equal(contentLog[0]?.docId, 'brand-new-note');
  assert.equal(contentLog[0]?.date, '2026-12-25');
  assert.equal(contentLog[0]?.summary, '独一无二的摘要标记词xyz。');
  assert.equal(contentLog.some(item => item.docId === 'log'), false);

  const articles = generated.get('articles.json') as Record<string, string>;
  assert.ok(articles['/start/log'].includes('## 2026-12-25'));
  assert.ok(articles['/start/log'].includes('[刚上传的新文章](/start/brand-new-note)'));

  const searchCatalog = JSON.parse(generated.get('search-index.json') as string) as {records: Array<{href: string; text: string}>};
  const logSearchHits = searchCatalog.records.filter(r => r.href === '/start/log' && r.text.includes('独一无二的摘要标记词xyz'));
  assert.equal(logSearchHits.length, 0, '内容日志展开不得污染 /start/log 的站内搜索');
});

test('七个语言版本的 log.mdx 与六个非默认语言包的 contentLog 文案完整', () => {
  const logPaths = [
    'docs/log.mdx',
    ...['zh-Hant', 'en', 'ja', 'ko', 'es', 'pt-BR'].map(loc => `i18n/${loc}/docusaurus-plugin-content-docs/current/log.mdx`),
  ];
  for (const rel of logPaths) {
    const src = read(rel);
    assert.ok(src.includes('hide_table_of_contents: true'), `${rel} 缺少 hide_table_of_contents`);
    assert.ok(src.includes('<ContentLog />'), `${rel} 缺少 <ContentLog />`);
    assert.ok(src.includes('<KnowledgeLinks entry="log" collapsed />'), `${rel} 缺少折叠版 KnowledgeLinks`);
    assert.ok(src.includes('#team-agent-preset'), `${rel} 缺少 #team-agent-preset 锚点`);
  }

  for (const locale of ['zh-Hant', 'en', 'ja', 'ko', 'es', 'pt-BR']) {
    const dict = JSON.parse(read(`i18n/${locale}/code.json`)) as Record<string, {message?: string}>;
    for (const key of ['contentLog.aria', 'contentLog.empty', 'contentLog.undated']) {
      assert(typeof dict[key]?.message === 'string' && dict[key]!.message!.trim().length > 0, `${locale} 缺少 ${key}`);
    }
  }
});

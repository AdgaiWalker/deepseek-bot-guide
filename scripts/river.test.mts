import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import fc from 'fast-check';
import {
  attachStreamAttributionMarkdown,
  buildRiverManifest,
  buildStreamPostUrl,
  findStreamOriginForDoc,
  parseStreamSource,
  REGISTERED_STREAMS,
  STREAM_RIVER_CONTRACT_VERSION,
} from '../src/domain/river.ts';
import {goodloopTree, validateGoodloopTree, type GoodloopTree} from '../src/goodloop-tree.ts';

test('stream-river/v1 契约：解析支流坐标、构建确定性大河清单并支持多支流扩展', () => {
  assert.deepEqual(parseStreamSource('iwalk:ferry-theory'), {streamId: 'iwalk', slug: 'ferry-theory'});
  assert.deepEqual(parseStreamSource('other-blog:2026/note'), {streamId: 'other-blog', slug: '2026/note'});
  for (const invalid of [null, undefined, '', 'iwalk', 'iwalk:', ':slug', 'IWALK:a', 'iwalk:../secret']) {
    assert.equal(parseStreamSource(invalid), null);
  }

  const expanded: GoodloopTree = structuredClone(goodloopTree);
  const handbook = expanded.children.find(n => n.id === 'prompt-handbook');
  assert(handbook?.kind === 'section' && handbook.children);
  const beginner = handbook.children.find(g => g.id === 'beginner');
  assert(beginner);
  beginner.pages.push({doc: 'ferry-theory', source: 'iwalk:ferry-theory'});

  const info = expanded.children.find(n => n.id === 'information');
  assert(info?.kind === 'section' && info.pages);
  info.pages.push({doc: 'tributary-note', source: 'guest-blog:field/note'});

  assert.equal(validateGoodloopTree(expanded).ok, true);

  const titles = new Map([
    ['ferry-theory', '渡论构建'],
    ['tributary-note', '支流笔记'],
  ]);
  const m1 = buildRiverManifest(expanded, titles, 'https://goodloop.si');
  const m2 = buildRiverManifest(expanded, titles, 'https://goodloop.si/');
  assert.deepEqual(m1, m2);
  assert.equal(m1.contract, STREAM_RIVER_CONTRACT_VERSION);
  assert.equal(m1.role, 'river');
  assert.equal(m1.streams[0]?.id, 'iwalk');
  const addedConfluences = m1.confluences.filter(
    entry => entry.doc === 'ferry-theory' || entry.doc === 'tributary-note',
  );
  assert.deepEqual(addedConfluences, [
    {
      doc: 'ferry-theory',
      title: '渡论构建',
      url: 'https://goodloop.si/start/ferry-theory',
      groupId: 'beginner',
      groupTitle: '入门',
      groupPath: ['Prompt 手册', '入门'],
      source: 'iwalk:ferry-theory',
      streamId: 'iwalk',
      slug: 'ferry-theory',
      sourcePublic: true,
      sourceUrl: 'https://www.iwalk.pro/posts/ferry-theory',
    },
    {
      doc: 'tributary-note',
      title: '支流笔记',
      url: 'https://goodloop.si/start/tributary-note',
      groupId: 'information',
      groupTitle: '信息',
      groupPath: ['信息'],
      source: 'guest-blog:field/note',
      streamId: 'guest-blog',
      slug: 'field/note',
      sourcePublic: true,
      sourceUrl: null,
    },
  ]);

  const origin = findStreamOriginForDoc(expanded, 'ferry-theory');
  assert(origin);
  assert.equal(origin.stream.id, 'iwalk');
  assert.equal(origin.sourcePublic, true);
  assert.equal(origin.sourceUrl, 'https://www.iwalk.pro/posts/ferry-theory');
  assert.equal(origin.attributionUrl, 'https://www.iwalk.pro/posts/ferry-theory');
  // 原生页面与未登记支流返回 null，保证零 DOM 干扰
  assert.equal(findStreamOriginForDoc(expanded, 'first-task'), null);
  assert.equal(findStreamOriginForDoc(expanded, 'tributary-note'), null);
});

test('sourcePublic=false 避免 404 死链，且 Markdown 署名注入幂等不改动原生页', () => {
  const expanded: GoodloopTree = structuredClone(goodloopTree);
  const tools = expanded.children.find(n => n.id === 'tools');
  assert(tools?.kind === 'section' && tools.pages);
  tools.pages.push({doc: 'private-guide', source: 'iwalk:private-guide', sourcePublic: false});
  assert.equal(validateGoodloopTree(expanded).ok, true);

  const origin = findStreamOriginForDoc(expanded, 'private-guide');
  assert(origin);
  assert.equal(origin.sourcePublic, false);
  assert.equal(origin.sourceUrl, null);
  assert.equal(origin.attributionUrl, 'https://www.iwalk.pro');

  const manifest = buildRiverManifest(expanded, new Map([['private-guide', '私密指南']]));
  const entry = manifest.confluences.find(c => c.doc === 'private-guide');
  assert(entry);
  assert.equal(entry.sourcePublic, false);
  assert.equal(entry.sourceUrl, null);

  // 原生文档零改动
  const nativeMd = '# 首课\n\n正文内容。\n';
  assert.equal(attachStreamAttributionMarkdown(nativeMd, null), nativeMd);

  // 私密源稿注入站点首页署名且幂等
  const attributed = attachStreamAttributionMarkdown('# 私密指南\n\n正文内容。\n', origin);
  assert.match(attributed, /^# 私密指南\n\n> 来源：\[Walker · Dora\]\(https:\/\/www\.iwalk\.pro\)（非公开源稿，授权汇入本手册）\n\n正文内容。\n$/);
  assert.equal(attachStreamAttributionMarkdown(attributed, origin), attributed);

  // 非布尔 sourcePublic 必须被拦截
  const bad = structuredClone(expanded);
  const badTools = bad.children.find(n => n.id === 'tools');
  assert(badTools?.kind === 'section' && badTools.pages);
  (badTools.pages[0] as Record<string, unknown>).sourcePublic = 'false';
  assert.equal(validateGoodloopTree(bad).ok, false);
});

test('validateGoodloopTree 拒绝格式非法的 page.source 坐标', () => {
  const bad: GoodloopTree = structuredClone(goodloopTree);
  const tools = bad.children.find(n => n.id === 'tools');
  assert(tools?.kind === 'section' && tools.pages);
  tools.pages[0] = {doc: 'tools', source: 'invalid-source'};
  assert.equal(validateGoodloopTree(bad).ok, false);
});

test('static/_headers 与 vercel.json 为 /.well-known/river.json、llms.txt 与 articles 提供 UTF-8 与开放 CORS 头', () => {
  const headers = readFileSync(new URL('../static/_headers', import.meta.url), 'utf8');
  assert.match(headers, /\/\.well-known\/river\.json\s*\n\s*Content-Type:\s*application\/json;\s*charset=utf-8\s*\n\s*Access-Control-Allow-Origin:\s*\*/);
  assert.match(headers, /\/llms\.txt\s*\n\s*Content-Type:\s*text\/plain;\s*charset=utf-8\s*\n\s*Access-Control-Allow-Origin:\s*\*/);
  assert.match(headers, /\/articles\/\*\s*\n\s*Content-Type:\s*text\/markdown;\s*charset=utf-8\s*\n\s*Access-Control-Allow-Origin:\s*\*/);

  const vercel = JSON.parse(
    readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
  ) as {headers: Array<{source: string; headers: Array<{key: string; value: string}>}>};
  const headerOf = (source: string, key: string) =>
    vercel.headers
      .find(rule => rule.source === source)
      ?.headers.find(entry => entry.key.toLowerCase() === key.toLowerCase())?.value;

  assert.equal(headerOf('/.well-known/river.json', 'Content-Type'), 'application/json; charset=utf-8');
  assert.equal(headerOf('/.well-known/river.json', 'Access-Control-Allow-Origin'), '*');
  assert.equal(headerOf('/llms.txt', 'Access-Control-Allow-Origin'), '*');
  assert.equal(headerOf('/articles/:path*', 'Access-Control-Allow-Origin'), '*');
  assert.equal(headerOf('/:locale/llms.txt', 'Access-Control-Allow-Origin'), '*');
  assert.equal(headerOf('/:locale/articles/:path*', 'Access-Control-Allow-Origin'), '*');
});

test('多语言流署名与 6 个非默认语言包的流界面译文完整且幂等', () => {
  const expanded: GoodloopTree = structuredClone(goodloopTree);
  const tools = expanded.children.find(n => n.id === 'tools');
  assert(tools?.kind === 'section' && tools.pages);
  tools.pages.push({doc: 'public-guide', source: 'iwalk:public-guide'});
  tools.pages.push({doc: 'private-guide', source: 'iwalk:private-guide', sourcePublic: false});
  const pubOrigin = findStreamOriginForDoc(expanded, 'public-guide');
  const privOrigin = findStreamOriginForDoc(expanded, 'private-guide');
  assert(pubOrigin && privOrigin);

  const expectedPrefixes: Record<string, string> = {
    'zh-Hans': '> 来源：',
    'zh-Hant': '> 來源：',
    en: '> Source: ',
    ja: '> 出典：',
    ko: '> 출처: ',
    es: '> Fuente: ',
    'pt-BR': '> Fonte: ',
  };
  for (const [locale, prefix] of Object.entries(expectedPrefixes)) {
    const pubOut = attachStreamAttributionMarkdown('# Title\n\nBody.\n', pubOrigin, locale);
    assert(pubOut.includes(prefix), `${locale} public attribution missing ${prefix}`);
    assert.equal(attachStreamAttributionMarkdown(pubOut, pubOrigin, locale), pubOut);
    const privOut = attachStreamAttributionMarkdown('# Title\n\nBody.\n', privOrigin, locale);
    assert(privOut.includes(prefix), `${locale} private attribution missing ${prefix}`);
    assert.equal(attachStreamAttributionMarkdown(privOut, privOrigin, locale), privOut);
  }

  for (const locale of ['zh-Hant', 'en', 'ja', 'ko', 'es', 'pt-BR']) {
    const dict = JSON.parse(
      readFileSync(new URL(`../i18n/${locale}/code.json`, import.meta.url), 'utf8'),
    ) as Record<string, {message?: string}>;
    for (const key of ['about.streams.aria', 'about.streams.label', 'about.streams.protocol', 'streamOrigin.fromStream']) {
      assert(typeof dict[key]?.message === 'string' && dict[key]!.message!.trim().length > 0, `${locale} missing ${key}`);
    }
  }
});

test('属性测试：任意合法 <streamId>:<slug> 坐标在解析、URL 构造与清单投影间保持一致', () => {
  const slugArb = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,20}$/);
  const stream = REGISTERED_STREAMS[0]!;
  fc.assert(fc.property(slugArb, slug => {
    const source = `${stream.id}:${slug}`;
    const parsed = parseStreamSource(source);
    assert.deepEqual(parsed, {streamId: stream.id, slug});
    const url = buildStreamPostUrl(stream, slug);
    assert.equal(url, `${stream.origin}/posts/${slug}`);
  }), {seed: 20261214, numRuns: 100});
});

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {readOutputHTMLFile} from '@docusaurus/utils';
import {createSiteSearch} from '../src/knowledge/site-search.ts';
import {publicUpdate} from '../src/knowledge/updates.ts';

const started = performance.now();
const [address, ...extra] = process.argv.slice(2);
const site = address ? new URL(address) : undefined;
assert(!extra.length && (!site || (/^https?:$/.test(site.protocol) && site.href === `${site.origin}/`)),
  '用法：pnpm verify:site [https://站点域名]');
const base = site ?? new URL('https://local-build.invalid');
const [{locales, localeConfigs}, originalCode] = await Promise.all([
  readFile('.docusaurus/i18n.json', 'utf8').then(JSON.parse),
  readFile('static/img/diybot-wechat.png'),
]);
assert(locales.length, '构建缺少语言配置');
const publicRoutes = [
  '', 'about', 'start/handbook', 'start/apprentice', 'start/advanced', 'start/advanced#review-handoff',
  'start/install#download', 'start/install#configure', 'start/install#verify',
  'start/first-task#assign', 'start/first-task#review', 'start/first-task#tools', 'start/first-task#transfer',
  'start/information', 'start/tools', 'start/log', 'start/review-bot',
];
const hrefs = html => [...html.matchAll(/\bhref="([^"]+)"/g)].map(([, link]) => link.replaceAll('&amp;', '&'));
const mdLinks = (text, from) => [...text.matchAll(/\]\(([^\s)]+)\)/g)].map(([, h]) => new URL(h, from));

await Promise.all(locales.map(verifyLocale));
console.log(`${site?.origin ?? '本地构建'} ${locales.length} 个语言版本验证通过，用时 ${((performance.now() - started) / 1000).toFixed(2)} 秒`);

async function verifyLocale(locale) {
  const {knowledge, search, rankings, index: searchIndex, copy} =
    JSON.parse(await readFile(`.docusaurus/verify/${locale}.json`, 'utf8'));
  const terms = Object.keys(rankings);
  assert(terms.length > 0 && terms.length <= 320, `${locale} 搜索预排序为空或超过容量`);
  const reference = createSiteSearch(search);
  const fast = createSiteSearch({records: search, rankings, index: searchIndex});
  for (const term of terms) {
    assert(rankings[term].length > 0, '空排序条目');
    assert.deepEqual(fast(term), reference(term), `${locale} 的搜索排序与逐次计算不符：${term}`);
  }

  const {entries, cases, caseHref, promptHref, baseUrl, trailingSlash, documentPermalinks} = knowledge;
  const outputDir = join('build', baseUrl);
  const expectedPages = Object.values(documentPermalinks);
  const aboutPage = baseUrl + 'about', personalCode = baseUrl + 'img/diybot-wechat.png', siteIndex = `${baseUrl}llms.txt`;
  assert(expectedPages.length > 0, '手册目录为空');
  assert.match(knowledge.checklistVersion, /^[0-9a-f]{16}$/);
  assert.equal(baseUrl, localeConfigs[locale].baseUrl);
  assert(search.length && Object.keys(copy).length, `${locale} 缺少搜索或复制内容`);
  assert.equal(search.filter(r => r.href === aboutPage && r.section?.includes('DIYBOT')).length, 1, '搜索应能找到当前语言的 DIYBOT 微信群入口');
  assert(!JSON.stringify([search, copy]).includes('diybot-wechat.png'), '个人名片不可嵌入手册复制或搜索内容');

  const localPath = path => {
    assert(path.startsWith(baseUrl), `链接越出部署前缀：${path}`);
    return decodeURI(path.slice(baseUrl.length));
  };
  const targets = [
    ...Object.values(entries).flatMap(e => e.links.map(l => l.href)),
    ...publicRoutes.map(r => baseUrl + r),
    ...search.filter(r => !r.file).map(r => r.href),
  ];
  const documents = [...new Set(targets.map(h => new URL(h, base).pathname))];
  assert.deepEqual(new Set(documents), new Set([baseUrl, aboutPage, ...expectedPages]), '站点页面与目录不匹配');

  const update = JSON.parse(await readFile(join(outputDir, 'knowledge/updates.json'), 'utf8'));
  assert.deepEqual(update, publicUpdate(knowledge), '更新清单和已验证证据必须逐项一致');
  assert(new Set(update.evidence).size === 2 && update.evidence.length === 2, '须有两份独立读回');
  const readbackPaths = knowledge.evidence.map(i => i.href).filter(h => h.startsWith(`${baseUrl}knowledge/evidence/`));
  assert(readbackPaths.length > 0, '构建缺少公开读回文件');
  assert.deepEqual(new Set(cases.flatMap(r => r.readbacks.map(l => l.href))), new Set(readbackPaths), '场景引用的读回文件与公开证据不一致');

  const originals = new Map([
    [baseUrl + 'knowledge/updates.json', 'application/json'], [siteIndex, 'text/plain'],
    [caseHref, 'text/markdown'], [promptHref, 'text/markdown'],
    ...(baseUrl === '/' ? [['/.well-known/river.json', 'application/json']] : []),
    ...readbackPaths.map(h => [h, 'application/json']),
    ...search.filter(r => r.file).map(r => [r.href, 'text/markdown']),
    ...search.filter(r => !r.file && !r.section).map(r => [`${baseUrl}articles/${r.href.slice(baseUrl.length).replace(/\/$/, '')}.md`, 'text/markdown']),
  ]);

  async function readOnline(path, contentType) {
    const url = new URL(path, site);
    assert.equal(url.origin, site.origin, `站内链接越出验证域名：${path}`);
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(15_000)});
    assert.equal(response.status, 200, `${path} 返回 ${response.status}`);
    const media = response.headers.get('content-type')?.toLowerCase();
    assert.equal(media?.split(';')[0].trim(), contentType, `${path} 的 Content-Type 为 ${media}`);
    if (contentType.startsWith('text/')) assert.match(media, /;\s*charset=utf-8\b/, `${path} 缺少 UTF-8 响应编码`);
    return Buffer.from(await response.arrayBuffer());
  }

  const builtCode = await readFile(join(outputDir, localPath(personalCode)));
  assert(builtCode.equals(originalCode) && builtCode.readUInt32BE(0) === 0x89504e47, '微信二维码丢失或构建内容不一致');
  if (site) assert((await readOnline(personalCode, 'image/png')).equals(originalCode));
  const checklistSource = await readFile(join(outputDir, 'tasks/review-checklist.md'), 'utf8');
  const expectedChecks = (checklistSource.match(/^- \[ \]/gm) ?? []).length;

  const pages = new Map(await Promise.all(documents.map(async path => {
    const rel = localPath(path);
    const local = rel ? (await readOutputHTMLFile(rel, outputDir, trailingSlash)).toString('utf8')
      : await readFile(join(outputDir, 'index.html'), 'utf8');
    const req = trailingSlash === false && path !== '/' ? path.replace(/\/$/, '') : path;
    const copies = site ? [local, (await readOnline(req, 'text/html')).toString('utf8')] : [local];
    for (const html of copies) {
      assert(html.includes(`<html lang="${localeConfigs[locale].htmlLang}"`), `${path} 页面语言不匹配`);
      assert(html.includes(`href="${aboutPage}"`), `${path} 缺少关于入口`);
      const hints = html.match(/<script data-scene-files="([^"]+)"/)?.[1].split(' ') ?? [];
      if (path === aboutPage || path === baseUrl) {
        assert(hints.some(h => h.startsWith(baseUrl + 'assets/js/' + (path === aboutPage ? 'goodloop-portrait.' : 'goodloop-world.'))), `${path} 缺少所属场景`);
        for (const hint of hints) assert((await readFile(join(outputDir, localPath(hint)))).length, '预加载文件为空');
      } else assert.equal(hints.length, 0, `${path} 不应加载场景`);
      if (path === aboutPage) {
        assert.equal(html.split(`src="${personalCode}"`).length, 2, '关于页应只显示一个个人微信码');
        assert(html.includes(`href="${personalCode}" download="diybot-wechat.png"`), '缺少本机保存二维码入口');
        assert.match(html, /<figcaption>[\s\S]*dora[\s\S]*DIYBOT[\s\S]*<\/figcaption>/);
      } else if (path === baseUrl) {
        assert.equal((html.match(/id="explore"/g) ?? []).length, 1, `${locale} 探索路牌应恰好一块`);
        assert(html.includes(`href="${documentPermalinks['first-task']}"`), '缺少首课链接');
      } else assert.equal((html.match(/<button[^>]*class="copyPage_/g) ?? []).length, 1, `${path} 缺少整页复制`);
      if (path === documentPermalinks['first-task']) {
        for (const id of ['first-assignment-copy', 'compare-sources-copy'])
          assert.equal(html.split(`id="${id}"`).length, 2, `${path} 缺少唯一复制入口 ${id}`);
        const checklist = [...html.matchAll(/<label><input type="checkbox"><span>([^<]*)<\/span>/g)];
        assert.equal(checklist.length, knowledge.checklistCount);
        assert(checklist.length > 0 && checklist.every(m => m[1].trim()), `${locale} 缺少非空验收项`);
        assert.equal(checklist.length, expectedChecks, '验收项数量与原文不符');
      }
      const switches = new Map([...html.matchAll(/<a href="([^"]+)"[^>]* lang="([^"]+)"/g)].map(([, h, l]) => [l, h]));
      for (const target of locales)
        assert.equal(switches.get(localeConfigs[target].htmlLang), localeConfigs[target].baseUrl + rel, `${path} 切换到 ${target} 未保留页面`);
    }
    return [path, copies];
  })));

  for (const target of new Set(targets)) {
    const {pathname, hash} = new URL(target, base);
    if (!hash) continue;
    const mark = `id="${decodeURIComponent(hash.slice(1))}"`;
    for (const html of pages.get(pathname)) assert(html.includes(mark), `${target} 缺少正文锚点`);
  }
  for (const [route, groups] of [['start/install', [baseUrl + 'start/first-task']], ['start/review-bot', [baseUrl + 'start/advanced']], ['start/information', []]]) {
    for (const html of pages.get(new URL(baseUrl + route, base).pathname)) {
      const active = [...html.matchAll(/<a\b[^>]*class="[^"]*handbook-entry[^"]*dropdown__link--active[^"]*"[^>]*href="([^"]+)"[^>]*>/g)].map(m => m[1]);
      assert.deepEqual(active, groups, `${route} 的顶栏栏目高亮不一致`);
    }
  }
  for (const [entry, peer] of [[entries.log, entries.recipe], [entries.recipe, entries.log]]) {
    const href = peer.links.find(l => l.id === entry.objectId)?.href;
    assert(href, `${entry.objectId} 缺少反查入口`);
    const path = new URL(href, base).pathname;
    const [local, live] = pages.get(path);
    const open = `<section data-knowledge-object="${entry.objectId}" data-knowledge-relation="${entry.relationId}">`;
    const start = local.indexOf(open), end = local.indexOf('</section>', start + open.length);
    assert(start >= 0 && end >= 0, `${path} 缺少知识关联区`);
    const section = local.slice(start, end + '</section>'.length);
    if (live) assert(live.includes(section), `${path} 的知识关联区与本地构建不一致`);
    assert.deepEqual(hrefs(section.split('<h3>')[0]), [...entry.links.map(l => l.href), caseHref], `${path} 的关联链接不一致`);
    const rows = [...section.matchAll(/<div data-knowledge-case="([^"]+)">([\s\S]*?)<\/div>/g)];
    assert.deepEqual(rows.map(([, id]) => id), cases.map(r => r.id), `${path} 的场景不一致`);
    rows.forEach(([, id, html], i) =>
      assert.deepEqual(hrefs(html), [cases[i].evidence.href, ...cases[i].readbacks.map(l => l.href)], `${path} 场景 ${id} 的出处或读回链接不一致`));
  }

  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const output = new Map(await Promise.all([...originals].map(async ([path, type]) => {
    const expected = await readFile(join(outputDir, localPath(path)));
    if (site) assert((await readOnline(path, type)).equals(expected), `${path} 与本地构建的文件内容不一致`);
    return [path, decoder.decode(expected)];
  })));
  for (const [src, expected] of [[siteIndex, [caseHref, promptHref]], [caseHref, [promptHref, ...readbackPaths]]]) {
    const actual = new Set(mdLinks(output.get(src), new URL(src, base)).map(u => u.href));
    for (const href of expected) assert(actual.has(new URL(href, base).href), `${src} 未指向 ${href}`);
  }
  const index = output.get(siteIndex);
  for (const target of mdLinks(index, new URL(siteIndex, base))) {
    if (target.origin !== base.origin) continue;
    const page = pages.get(target.pathname);
    assert(page || output.has(target.pathname), `AI 索引含未公开的链接 ${target.href}`);
    if (page && target.hash) assert(page[0].includes(`id="${decodeURIComponent(target.hash.slice(1))}"`), `AI 索引含缺失的锚点 ${target.href}`);
  }
  for (const path of originals.keys()) {
    if (!path.startsWith(`${baseUrl}articles/`)) continue;
    assert(index.includes(`](./${path.slice(baseUrl.length)})`), `AI 索引缺少文章原文 ${path}`);
    const page = baseUrl + path.slice(baseUrl.length + 'articles/'.length, -'.md'.length);
    assert.equal(output.get(path), copy[page], `${path} 的 AI 原文与复制源不一致`);
  }
  if (baseUrl === '/') {
    const river = JSON.parse(output.get('/.well-known/river.json'));
    assert.equal(river.contract, 'stream-river/v1', '/.well-known/river.json 协议版本不符');
    assert.equal(river.role, 'river', '/.well-known/river.json 角色必须为 river');
    assert.equal(river.river?.id, 'goodloop', '/.well-known/river.json 缺少 goodloop 大河身份');
    assert(Array.isArray(river.streams) && river.streams.some(s => s.id === 'iwalk'), '/.well-known/river.json 缺少 iwalk 水流登记');
    assert(Array.isArray(river.confluences), '/.well-known/river.json 缺少 confluences 列表');
  }
  console.log(`${locale}：${pages.size} 个页面与 ${originals.size} 份公开文件通过`);
}

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readOutputHTMLFile} from '@docusaurus/utils';
import {performance} from 'node:perf_hooks';

const started = performance.now();
const [address, ...otherArgs] = process.argv.slice(2);
const site = address ? new URL(address) : undefined;
assert(!otherArgs.length && (!site || (/^https?:$/.test(site.protocol) && site.href === `${site.origin}/`)),
  '用法：pnpm verify:site [https://站点域名]');
const base = site ?? new URL('https://local-build.invalid');
const globalData = JSON.parse(await readFile('.docusaurus/globalData.json', 'utf8'));
const knowledge = globalData['diybot-knowledge']?.default;
assert(knowledge, '找不到知识构建数据，请先运行 pnpm build');
const dataDir = '.docusaurus/diybot-knowledge/default';
const [search, copy] = await Promise.all(['search-index', 'articles'].map(async file =>
  JSON.parse(await readFile(join(dataDir, `${file}.json`), 'utf8'))));

const {entries, cases, caseHref, promptHref, baseUrl, trailingSlash} = knowledge;
const siteIndex = `${baseUrl}llms.txt`;
const localPath = (path) => {
  assert(path.startsWith(baseUrl), `链接越出部署前缀：${path}`);
  return decodeURI(path.slice(baseUrl.length));
};
const refs = Object.values(entries).flatMap(entry => entry.links);
const publicRoutes = [
  '', 'start/handbook', 'start/apprentice', 'start/advanced', 'start/advanced#review-handoff',
  'start/install#download', 'start/install#configure', 'start/install#verify',
  'start/first-task#assign', 'start/first-task#review', 'start/first-task#tools', 'start/first-task#transfer',
  'start/information', 'start/tools', 'start/log', 'start/review-bot',
];
const targets = [...refs.map(link => link.href), ...publicRoutes.map(route => baseUrl + route),
  ...search.filter(record => !record.file).map(record => record.href)];
const documents = [...new Set(targets.map(href => new URL(href, base).pathname))];
const readbackPaths = knowledge.evidence.map(item => item.href).filter(href => href.startsWith(`${baseUrl}knowledge/evidence/`));
const referencedReadbacks = new Set(cases.flatMap(row => row.readbacks.map(link => link.href)));
assert(readbackPaths.length > 0, '构建缺少公开读回文件');
assert.deepEqual(referencedReadbacks, new Set(readbackPaths), '场景引用的读回文件与公开证据不一致');
const originals = new Map([
  [siteIndex, 'text/plain'], [caseHref, 'text/markdown'], [promptHref, 'text/markdown'],
  ...readbackPaths.map(href => [href, 'application/json']),
  ...search.filter(record => record.file).map(record => [record.href, 'text/markdown']),
  ...search.filter(record => !record.file && !record.section)
    .map(record => [`${baseUrl}articles/${record.href.slice(baseUrl.length).replace(/\/$/, '')}.md`, 'text/markdown']),
]);

async function readOnline(path, contentType) {
  const url = new URL(path, site);
  assert.equal(url.origin, site.origin, `站内链接越出验证域名：${path}`);
  const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(15_000)});
  assert.equal(response.status, 200, `${path} 返回 ${response.status}`);
  const mediaType = response.headers.get('content-type')?.toLowerCase();
  assert.equal(mediaType?.split(';')[0].trim(), contentType, `${path} 的 Content-Type 为 ${mediaType}`);
  if (contentType.startsWith('text/')) {
    assert.match(mediaType, /;\s*charset=utf-8\b/, `${path} 缺少 UTF-8 响应编码`);
  }
  return Buffer.from(await response.arrayBuffer());
}

const pages = new Map(await Promise.all(documents.map(async path => {
  const relativePath = localPath(path);
  const local = relativePath ? (await readOutputHTMLFile(relativePath, 'build', trailingSlash)).toString('utf8')
    : await readFile('build/index.html', 'utf8');
  const live = site ? (await readOnline(path, 'text/html')).toString('utf8') : local;
  return [path, {local, live}];
})));

for (const target of new Set(targets)) {
  const {pathname, hash} = new URL(target, base);
  if (!hash) continue;
  const mark = `id="${decodeURIComponent(hash.slice(1))}"`;
  const {local, live} = pages.get(pathname);
  assert(local.includes(mark) && live.includes(mark), `${target} 缺少正文锚点`);
}

for (const [route, groups] of [['start/install', ['入门']], ['start/review-bot', ['高手']], ['start/information', []]]) {
  const path = new URL(baseUrl + route, base).pathname;
  for (const html of Object.values(pages.get(path))) {
    const activeGroups = [...html.matchAll(/<a\b[^>]*class="[^"]*handbook-entry[^"]*dropdown__link--active[^"]*"[^>]*>([^<]+)<\/a>/g)]
      .map(match => match[1]);
    assert.deepEqual(activeGroups, groups, `${path} 的顶栏栏目高亮不一致`);
  }
}

const hrefs = html => [...html.matchAll(/\bhref="([^"]+)"/g)].map(([, link]) => link.replaceAll('&amp;', '&'));
for (const [entry, peer] of [[entries.log, entries.recipe], [entries.recipe, entries.log]]) {
  const href = peer.links.find(link => link.id === entry.objectId)?.href;
  assert(href, `${entry.objectId} 缺少反查入口`);
  const path = new URL(href, base).pathname;
  const {local, live} = pages.get(path);
  const opening = `<section data-knowledge-object="${entry.objectId}" data-knowledge-relation="${entry.relationId}">`;
  const start = local.indexOf(opening);
  const end = local.indexOf('</section>', start + opening.length);
  assert(start >= 0 && end >= 0, `${path} 缺少知识关联区`);
  const section = local.slice(start, end + '</section>'.length);
  assert(live.includes(section), `${path} 的知识关联区与本地构建不一致`);
  assert.deepEqual(hrefs(section.split('<h3>')[0]), [...entry.links.map(link => link.href), caseHref], `${path} 的关联链接不一致`);
  const rows = [...section.matchAll(/<div data-knowledge-case="([^"]+)">([\s\S]*?)<\/div>/g)];
  assert.deepEqual(rows.map(([, id]) => id), cases.map(row => row.id), `${path} 的场景不一致`);
  for (const [index, [, id, html]] of rows.entries()) {
    const row = cases[index];
    assert.deepEqual(hrefs(html), [row.evidence.href, ...row.readbacks.map(link => link.href)], `${path} 场景 ${id} 的出处或读回链接不一致`);
  }
  console.log(`${path}：${rows.length} 个场景及证据一致`);
}

const output = new Map(await Promise.all([...originals].map(async ([path, contentType]) => {
  const expected = await readFile(join('build', localPath(path)));
  if (site) assert((await readOnline(path, contentType)).equals(expected), `${path} 与本地构建的文件内容不一致`);
  const body = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(expected);
  console.log(`${path}：${site ? 'HTTP 200，内容一致' : '构建产物可读'}`);
  return [path, body];
})));

for (const [source, expected] of [[siteIndex, [caseHref, promptHref]], [caseHref, [promptHref, ...readbackPaths]]]) {
  const actual = [...output.get(source).matchAll(/\]\(([^\s)]+)\)/g)]
    .map(([, href]) => new URL(href, new URL(source, base)).href);
  for (const href of expected) {
    assert(actual.includes(new URL(href, base).href), `${source} 未指向 ${href}`);
  }
}
const index = output.get(siteIndex);
for (const [, href] of index.matchAll(/\]\(([^\s)]+)\)/g)) {
  const target = new URL(href, new URL(siteIndex, base));
  if (target.origin !== base.origin) continue;
  const page = pages.get(target.pathname);
  assert(page || output.has(target.pathname), `AI 索引含未公开的链接 ${href}`);
  if (page && target.hash) {
    assert(page.local.includes(`id="${decodeURIComponent(target.hash.slice(1))}"`), `AI 索引含缺失的锚点 ${href}`);
  }
}
for (const path of originals.keys()) {
  if (!path.startsWith(`${baseUrl}articles/`)) continue;
  assert(index.includes(`](./${path.slice(baseUrl.length)})`), `AI 索引缺少文章原文 ${path}`);
  const page = baseUrl + path.slice(baseUrl.length + 'articles/'.length, -'.md'.length);
  assert.equal(output.get(path), copy[page], `${path} 的 AI 原文与复制源不一致`);
}
console.log(`${site?.origin ?? '本地构建'}验证通过，用时 ${((performance.now() - started) / 1000).toFixed(2)} 秒`);

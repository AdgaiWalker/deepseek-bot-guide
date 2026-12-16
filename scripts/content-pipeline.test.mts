import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {teamPreset} from '../content/knowledge/team-preset.ts';
import {buildKnowledge, projectReadbacks} from '../plugins/knowledge/index.ts';
import {projectArticle} from '../plugins/knowledge/search.ts';
import {createSiteSearch} from '../src/knowledge/site-search.ts';
import {clipboardMarkdown, documentKey, expandKnowledge} from '../src/knowledge/public.ts';
import {prepareTasks} from './prepare-content.mts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const tasks = prepareTasks(read('content/first-case.md'), read('content/compare-sources.md'),
  read('content/review-checklist.md'), read('content/review-handoff.md'));

test('复制和搜索用真实文档路由，移动、改名、中文 slug 和部署前缀不会改变正文引用', async () => {
  for (const prefix of ['/', '/preview/']) {
    const locations = new Map(teamPreset.objects.map(item => [item.docId, `${prefix}start/${item.docId}`]));
    const data = buildKnowledge(teamPreset, locations, prefix);
    for (const route of ['start/advanced', 'start/qa/example', 'start/%E6%BC%94%E7%BB%83/']) {
      for (const origin of ['http://127.0.0.1:4780', 'https://preview.example.test']) {
        const href = prefix + route;
        const source = '# 样例\n\n## Review {/* #review */}\n\nquartzwrite\n\n'
          + `[交接](${data.promptHref})\n\n<CopyPrompt name="review-handoff" label="交接" />\n\n<KnowledgeLinks entry="recipe" />\n`;
        const {markdown, search} = await projectArticle(source, '样例', href, 'mdx', tasks, body => expandKnowledge(body, data));
        assert.equal(createSiteSearch(search)('quartzwrite')[0].record.href, `${href}#review`);
        assert.equal(documentKey(href), href.replace(/\/$/, ''));
        const copy = clipboardMarkdown(markdown, origin);
        assert.equal(copy, clipboardMarkdown(markdown, origin));
        assert.ok(copy.includes(`[交接](${origin}${data.promptHref})`));
        assert.ok(copy.includes(tasks['review-handoff'].trim()));
        assert.ok(copy.includes(`diybot-relation: ${data.entries.log.relationId}`));
        assert.ok(copy.includes(`${origin}${data.evidence.at(-1)!.href}`));
      }
    }
  }
});

test('标题语法、正文锚点和围栏中的示例在组合输入下保持一致', async () => {
  for (const marker of ['~~~', '```', '`````']) {
    for (const example of ['# Demo', '<KnowledgeLinks entry="log" />', 'import example from "sample"', '[示例](/local)']) {
      const fenced = `${marker}markdown\n${example}\n\n\n${marker}`;
      const source = `${fenced}\n\n# This is C#\n\nSection 2\n---------\n\n## **Review**\n\n## Review\n`;
      const {markdown, search} = await projectArticle(source, '样例', '/start/example', 'mdx', tasks, value => value);
      assert.ok(markdown.includes(fenced));
      assert.ok(clipboardMarkdown(markdown, 'https://preview.example.test').includes(fenced));
      assert.deepEqual(search.map(hit => hit.href), ['/start/example', '/start/example#section-2',
        '/start/example#review', '/start/example#review-1']);
    }
  }
  await assert.rejects(projectArticle('# Test\n\n## One {/* #same */}\n\n## Two {/* #same */}', 'T', '/t',
    'mdx', tasks, value => value), /重复的正文锚点/);
});

test('五个对象和四条边的每一组缺失组合只有完整图能生成双入口', () => {
  const locations = new Map(teamPreset.objects.map(item => [item.docId, `/start/${item.docId}`]));
  for (let mask = 0; mask < 2 ** 9; mask++) {
    const objects = teamPreset.objects.filter((_, index) => !(mask & (1 << index)));
    const relations = teamPreset.relations.filter((_, index) => !(mask & (1 << (5 + index))));
    const run = () => buildKnowledge({...teamPreset, objects, relations}, locations);
    if (mask) assert.throws(run, /对象类型有误|双入口/);
    else assert.equal(run().entries.log.relationId, run().entries.recipe.relationId);
  }
  for (const edge of teamPreset.relations) {
    for (const object of teamPreset.objects.filter(object => object.id !== edge.to)) {
      const relations = teamPreset.relations.map(candidate => candidate === edge ? {...edge, to: object.id} : candidate);
      assert.throws(() => buildKnowledge({...teamPreset, relations}, locations), /对象类型有误/);
    }
  }
  for (const id of new Set(teamPreset.cases.map(row => row.source))) {
    const evidence = teamPreset.evidence.filter(item => item.id !== id);
    assert.throws(() => buildKnowledge({...teamPreset, evidence}, locations), /缺少必需证据/);
  }
  const original = buildKnowledge(teamPreset, locations);
  const reversed = buildKnowledge({...teamPreset, objects: [...teamPreset.objects].reverse(),
    relations: [...teamPreset.relations].reverse()}, locations);
  assert.deepEqual(reversed, original);
});

test('读回只公开白名单字段，拒绝范围和路径断言不成立的材料', () => {
  const harness = read('knowledge-sample/readback-v047.json');
  const desktop = read('knowledge-sample/desktop-readback-v047.json');
  const relation = teamPreset.relations[0].id;
  const expected = projectReadbacks(harness, desktop, relation);
  for (const arbitrary of [false, null, {canary: 'expanded'}, ['do not export']]) {
    for (const extra of ['token', 'privateNote', 'unreviewedEvidence']) {
      const withExtras = (raw: string) => JSON.stringify({...JSON.parse(raw), [extra]: arbitrary});
      assert.deepEqual(projectReadbacks(withExtras(harness), withExtras(desktop), relation), expected);
    }
  }
  for (const key of ['version', 'relationId', 'engine', 'environment', 'product', 'sourceCommit']) {
    assert.throws(() => projectReadbacks(harness, JSON.stringify({...JSON.parse(desktop), [key]: 'unverified'}), relation),
      /桌面配置读回/);
  }
  for (const key of ['newInherits', 'newExplicitNamed', 'newExplicitBuiltin']) {
    const invalid = JSON.parse(harness);
    invalid.observations[key].saved = 'fiction';
    assert.throws(() => projectReadbacks(JSON.stringify(invalid), desktop, relation), /缺少已标注的四种场景/);
  }
});

test('复制请求的每种完成顺序和焦点状态都遵守手动复制边界', async () => {
  const {promptFeedback} = await import('../src/knowledge/clipboard-feedback.ts');
  for (const current of [false, true]) {
    for (const connected of [false, true]) {
      for (const copied of [false, true]) {
        for (const canSelect of [false, true]) {
          const feedback = promptFeedback(current, connected, copied, canSelect);
          assert.equal(feedback !== undefined, current && connected);
          assert.equal(feedback === 'select', current && connected && !copied && canSelect);
          assert.equal(feedback === 'manual', current && connected && !copied && !canSelect);
          assert.equal(feedback === 'copied', current && connected && copied);
        }
      }
    }
  }
});

test('公开投影与复制源字节一致，草稿和未列出页面不进入公开索引', async t => {
  const {mkdtemp, mkdir, rm, writeFile, readFile} = await import('node:fs/promises');
  const {join} = await import('node:path');
  const {tmpdir} = await import('node:os');
  const {default: knowledgePlugin} = await import('../plugins/knowledge/index.ts');
  const siteDir = await mkdtemp(join(tmpdir(), 'diybot-projection-'));
  t.after(() => rm(siteDir, {force: true, recursive: true}));
  const paths = ['content/first-case.md', 'content/compare-sources.md', 'content/review-checklist.md',
    'content/review-handoff.md', 'content/llms.txt', 'content/goodloop-tree.json',
    'knowledge-sample/readback-v047.json', 'knowledge-sample/desktop-readback-v047.json'];
  await Promise.all(['docs', 'content', 'knowledge-sample'].map(dir => mkdir(join(siteDir, dir))));
  await Promise.all(paths.map(name => writeFile(join(siteDir, name), read(name))));
  const baseUrl = '/guide/';
  const plugin = knowledgePlugin({siteDir, baseUrl, generatedFilesDir: join(siteDir, '.docusaurus'),
    siteConfig: {markdown: {format: 'mdx'}, trailingSlash: false}} as Parameters<typeof knowledgePlugin>[0]);
  const presetByDoc = new Map<string, {id: string; anchor: string}>();
  for (const node of teamPreset.objects) {
    const prev = presetByDoc.get(node.docId);
    if (!prev || (!prev.anchor && node.anchor)) presetByDoc.set(node.docId, {id: node.docId, anchor: node.anchor});
  }
  const docs = [
    ...presetByDoc.values(),
    {id: 'visible', anchor: ''}, {id: 'unlisted', anchor: ''}, {id: 'draft', anchor: ''},
  ].map(({id, anchor}) => ({
    id, path: `docs/${id}.mdx`, source: `@site/docs/${id}.mdx`, title: id, anchor,
    permalink: `${baseUrl}start/${id}`, draft: id === 'draft', unlisted: id === 'unlisted',
  }));
  const outDir = join(siteDir, 'build');
  await mkdir(join(outDir, 'start'), {recursive: true});
  for (const doc of docs) {
    await writeFile(join(siteDir, doc.path), `# ${doc.title}\n\ninitial-${doc.id}\n`);
    await writeFile(join(outDir, 'start', `${doc.id}.html`), `<h2 id="${doc.anchor}">Heading</h2>`);
  }
  const generated = new Map<string, unknown>();
  const load = () => plugin.allContentLoaded!({
    allContent: {'docusaurus-plugin-content-docs': {default: {loadedVersions: [{docs}]}}},
    actions: {createData: async (key, value) => {generated.set(key, value); return key;}, addRoute() {}, setGlobalData() {}},
  });
  for (const revision of ['initial-visible', 'latest-visible']) {
    await writeFile(join(siteDir, 'docs/visible.mdx'), `# visible\n\n${revision}\n\n[设置](./information.mdx#team-agent-preset)\n`);
    await load();
    await plugin.postBuild!({outDir} as Parameters<NonNullable<typeof plugin.postBuild>>[0]);
    const originals = generated.get('articles.json') as Record<string, string>;
    assert.ok(originals['/guide/start/visible'].includes('[设置](/guide/start/information#team-agent-preset)'));
    assert.equal(await readFile(join(outDir, 'articles/start/visible.md'), 'utf8'), originals['/guide/start/visible']);
    const {records: index} = JSON.parse(generated.get('search-index.json') as string);
    assert.ok(index.some((record: {text: string}) => record.text.includes(revision)));
    const llms = await readFile(join(outDir, 'llms.txt'), 'utf8');
    assert.match(llms, /\.\/articles\/start\/visible\.md/);
    assert.doesNotMatch(llms + JSON.stringify(index), /unlisted|draft/);
    assert.equal(Object.hasOwn(originals, '/guide/start/draft'), false);
    const river = JSON.parse(await readFile(join(outDir, '.well-known/river.json'), 'utf8'));
    assert.equal(river.contract, 'stream-river/v1');
    assert.equal(river.role, 'river');
  }

  await writeFile(join(outDir, 'start/tools.html'), '<h2 id="changed">Heading</h2>');
  await assert.rejects(async () => plugin.postBuild!({outDir} as Parameters<NonNullable<typeof plugin.postBuild>>[0]),
    /缺少正文锚点/);
});

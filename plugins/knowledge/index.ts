import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, join} from 'node:path';
import {readOutputHTMLFile} from '@docusaurus/utils';
import type {LoadedVersion} from '@docusaurus/plugin-content-docs';
import type {LoadContext, Plugin} from '@docusaurus/types';
import {teamPreset} from '../../content/knowledge/team-preset.ts';
import {prepareTasks} from '../../scripts/prepare-content.mts';
import {resolveArticleLinks} from '../../scripts/article-markdown.mts';
import {documentKey, expandKnowledge, knowledgeMarkdown, type KnowledgePluginData, type PublicKnowledge, type SearchRecord} from '../../src/knowledge/public.ts';
import {projectArticle, searchText} from './search.ts';

const docsPlugin = 'docusaurus-plugin-content-docs';
type DocsMetadata = {loadedVersions: Pick<LoadedVersion, 'docs'>[]};
type Preset = typeof teamPreset;
type CachedArticle = {source: string; title: string; href: string; article: Awaited<ReturnType<typeof projectArticle>>};

type KnowledgeSeed = Omit<Preset, 'objects' | 'relations' | 'cases' | 'evidence'> & {
  objects: ReadonlyArray<{id: string; title: string; docId: string; anchor: string; kind: string}>;
  relations: ReadonlyArray<{id: string; kind: keyof typeof allowedKinds; from: string; to: string}>;
  cases: ReadonlyArray<{id: string; condition: string; next: string; source: string; readback?: boolean}>;
  evidence: ReadonlyArray<{id: string; title: string; kind: string; url: string; coverage: string}>;
};

const allowedKinds = {
  introduces: ['update', 'setting'],
  uses: ['bot_recipe', 'setting'],
  guides: ['prompt', 'bot_recipe'],
  verifies: ['tool', 'setting'],
} as const;

export function buildKnowledge(seed: KnowledgeSeed, locations: ReadonlyMap<string, string>, baseUrl = '/'): PublicKnowledge {
  const objects = new Map(seed.objects.map(({id, kind, title, docId, anchor}) => {
    const location = locations.get(docId);
    if (!location) throw new Error(`知识对象 ${id} 缺少文档 ${docId}`);
    return [id, {id, kind, title, href: anchor ? `${location}#${anchor}` : location}] as const;
  }));
  const relationKeys = new Set(seed.relations.map(({kind, from, to}) => JSON.stringify([kind, from, to])));
  if (objects.size !== seed.objects.length || relationKeys.size !== seed.relations.length
    || new Set(seed.relations.map(({id}) => id)).size !== seed.relations.length
    || new Set(seed.evidence.map(({id}) => id)).size !== seed.evidence.length) {
    throw new Error(`知识案例 ${seed.slug} 含重复的对象、关系或证据`);
  }
  for (const edge of seed.relations) {
    const [source, target] = allowedKinds[edge.kind];
    if (objects.get(edge.from)?.kind !== source || objects.get(edge.to)?.kind !== target) {
      throw new Error(`知识关系 ${edge.id} 的对象类型有误`);
    }
  }

  const joined = seed.relations.filter(edge => edge.kind === 'introduces').flatMap(release =>
    seed.relations.filter(edge => edge.kind === 'uses' && edge.to === release.to).flatMap(recipe =>
      seed.relations.filter(edge => edge.kind === 'guides' && edge.to === recipe.from).flatMap(prompt =>
        seed.relations.filter(edge => edge.kind === 'verifies' && edge.to === release.to)
          .map(tool => ({release, recipe, prompt, tool})))));
  const fromUpdate = joined.filter(({release}) => release.from === seed.updateId);
  const fromRecipe = joined.filter(({recipe}) => recipe.from === seed.recipeId);
  if (fromUpdate.length !== 1 || fromRecipe.length !== 1 || fromUpdate[0] !== fromRecipe[0]) {
    throw new Error(`知识案例 ${seed.slug} 的双入口必须指向同一条完整路径`);
  }
  const {release, recipe, prompt, tool} = fromUpdate[0];
  const evidence = seed.evidence.map(({url, ...item}) => ({
    id: item.id, kind: item.kind, title: item.title, href: url.startsWith('https://') ? url : `${baseUrl}${url}`,
    coverage: item.coverage,
  }));
  const byId = new Map(evidence.map(item => [item.id, item]));
  const sourceFor = (id: string, caseId: string) => {
    const source = byId.get(id);
    if (!source) throw new Error(`知识场景 ${caseId} 缺少必需证据 ${id}`);
    return source;
  };
  const cases = seed.cases.map(row => ({
    id: row.id, condition: row.condition, next: row.next, evidence: sourceFor(row.source, row.id),
    readbacks: row.readback ? ['observed-readback-047', 'desktop-readback-047'].map(id => sourceFor(id, row.id)) : [],
  }));
  const links = (first: string) => [first, release.to, tool.from, prompt.from]
    .map(id => {
      const {title, href} = objects.get(id)!;
      return {id, title, href};
    });
  return {
    title: `${seed.product} ${seed.version} 团队默认 Agent 预设`,
    version: seed.version,
    engineLabel: seed.engineLabel,
    caseHref: `${baseUrl}knowledge/${seed.slug}.md`,
    promptHref: `${baseUrl}tasks/${seed.promptName}.md`,
    entries: {
      log: {title: '相关配置与验证', objectId: release.from, relationId: release.id, links: links(recipe.from)},
      recipe: {title: '相关更新与证据', objectId: recipe.from, relationId: release.id, links: links(release.from)},
    },
    cases,
    evidence,
  };
}

export default function knowledgePlugin(context: LoadContext): Plugin {
  let files: Record<string, string> = {};
  let cached = new Map<string, CachedArticle>();
  let dependencies = '';
  let publicData: PublicKnowledge;
  const {siteDir, baseUrl, generatedFilesDir} = context;
  const preview = join(generatedFilesDir, 'diybot-preview');
  const dev = process.env.NODE_ENV === 'development';
  const ready = dev ? rm(preview, {force: true, recursive: true}) : Promise.resolve();
  const readback = join(siteDir, 'knowledge-sample/readback-v047.json');
  const desktopReadback = join(siteDir, 'knowledge-sample/desktop-readback-v047.json');
  return {
    name: 'diybot-knowledge',
    getPathsToWatch() {
      return [join(siteDir, 'content/*.md'), join(siteDir, 'content/knowledge/**/*.ts'), readback, desktopReadback];
    },
    configureWebpack() {
      if (dev) {
        return {plugins: [], devServer: {static: [{directory: preview, publicPath: baseUrl, watch: false}]}};
      }
    },
    async allContentLoaded({allContent, actions}) {
      const docs = allContent[docsPlugin]?.default as DocsMetadata | undefined;
      if (!docs) throw new Error('知识构建缺少 Docusaurus 文档元数据');
      const documents = docs.loadedVersions.flatMap(version => version.docs);
      const sourceRoutes = new Map(documents.map(doc => [doc.source, doc.permalink]));
      const data = buildKnowledge(teamPreset, new Map(documents.map(doc => [doc.id, doc.permalink])), baseUrl);
      const [caseText, template, checklist, handoff, llms, harnessText, desktopText] = await Promise.all(
        ['content/first-case.md', 'content/compare-sources.md', 'content/review-checklist.md',
          'content/review-handoff.md', 'content/llms.txt', readback, desktopReadback]
          .map(path => readFile(isAbsolute(path) ? path : join(siteDir, path), 'utf8')));
      const tasks = prepareTasks(caseText, template, checklist, handoff);
      const [evidenceJson, desktopJson] = projectReadbacks(harnessText, desktopText, data.entries.log.relationId);

      const format = context.siteConfig.markdown.format;
      const nextDependencies = JSON.stringify([tasks, data, format, Array.from(sourceRoutes)]);
      const nextCache = new Map<string, CachedArticle>();
      const articles = await Promise.all(documents
        .filter(doc => !doc.draft && doc.source.startsWith('@site/docs/'))
        .map(async doc => {
          const source = await readFile(join(siteDir, doc.source.slice('@site/'.length)), 'utf8');
          const key = documentKey(doc.permalink);
          const previous = dependencies === nextDependencies ? cached.get(doc.source) : undefined;
          const article = previous?.source === source && previous.title === doc.title && previous.href === doc.permalink
            ? previous.article
            : await projectArticle(source, doc.title, doc.permalink, doc.source.endsWith('.mdx') ? 'mdx' : 'md',
            tasks, body => resolveArticleLinks(expandKnowledge(body, data), doc.source, sourceRoutes), format);
          nextCache.set(doc.source, {source, title: doc.title, href: doc.permalink, article});
          return {
            ...doc, key, ...article,
            href: `articles/${key.slice(baseUrl.length)}.md`,
          };
        }));
      const published = articles.filter(doc => !doc.unlisted);
      const caseMarkdown = [
        `# ${data.title}`, '', knowledgeMarkdown(data, 'log'), '', '## 交接 Prompt', '',
        handoff.trimEnd(), '',
      ].join('\n');
      const searchableFiles = {
        ...Object.fromEntries(Object.entries(tasks).map(([name, body]) => [`${baseUrl}tasks/${name}.md`, body])),
        [data.caseHref]: caseMarkdown,
      };
      const labels: Record<string, string> = {
        [`${baseUrl}tasks/first-assignment.md`]: '首课完整派单',
        [`${baseUrl}tasks/compare-sources.md`]: '空白派单模板',
        [data.promptHref]: '交接 Prompt',
      };
      const search = Object.entries(searchableFiles).map(([href, body]): SearchRecord => ({
        href, title: labels[href] ?? /^# (.+)$/m.exec(body)?.[1] ?? href, text: searchText(body), file: true,
      }));
      const links = published.map(({href, title}) => `- [${title}](./${href})`);
      const nextFiles = {
        'llms.txt': [llms.trimEnd(), '', '## 文章原文', '', ...links, ''].join('\n'),
        ...Object.fromEntries(published.map(({href, markdown}) => [href, markdown])),
        ...Object.fromEntries(Object.entries(searchableFiles).map(([href, body]) => [href.slice(baseUrl.length), body])),
        [`knowledge/evidence/${teamPreset.slug}.json`]: evidenceJson,
        'knowledge/evidence/ds-bot-v0-4-7-desktop-preset.json': desktopJson,
      };
      if (dev) {
        await ready;
        await Promise.all(Object.entries(nextFiles).filter(([file, body]) => files[file] !== body)
          .map(([file, body]) => writeExport(preview, file, body)));
        await Promise.all(Object.keys(files).filter(file => !Object.hasOwn(nextFiles, file))
          .map(file => rm(join(preview, decodeURI(file)), {force: true})));
      }
      await Promise.all([
        actions.createData('articles.json', Object.fromEntries(articles.map(({key, markdown}) => [key, markdown]))),
        actions.createData('tasks.json', tasks),
        actions.createData('search-index.json', JSON.stringify([...published.flatMap(article => article.search), ...search])),
      ]);
      files = nextFiles;
      cached = nextCache;
      dependencies = nextDependencies;
      publicData = data;
      const documentPermalinks = Object.fromEntries(articles.map(({source, permalink}) =>
        [source.slice('@site/docs/'.length).replace(/\.mdx?$/, ''), permalink]));
      actions.setGlobalData({...data, documentPermalinks, baseUrl,
        trailingSlash: context.siteConfig.trailingSlash} satisfies KnowledgePluginData);
    },
    async postBuild({outDir}) {
      const targets = publicData.entries.log.links.concat(publicData.entries.recipe.links);
      for (const {id, href} of targets) {
        const [path, anchor] = href.split('#');
        const route = decodeURI(path.slice(baseUrl.length));
        const html = await readOutputHTMLFile(route, outDir, context.siteConfig.trailingSlash).catch(() => {
          throw new Error(`知识对象 ${id} 缺少构建页面 ${path}`);
        });
        if (anchor && !html.includes(`id="${decodeURIComponent(anchor)}"`)) {
          throw new Error(`知识对象 ${id} 缺少正文锚点 ${href}`);
        }
      }
      await Promise.all(Object.entries(files).map(([file, body]) => writeExport(outDir, file, body)));
    },
  };
}

async function writeExport(dir: string, file: string, text: string) {
  const target = join(dir, decodeURI(file));
  await mkdir(dirname(target), {recursive: true});
  await writeFile(`${target}.tmp`, text);
  await rename(`${target}.tmp`, target);
}

export function projectReadbacks(harnessText: string, desktopText: string, relationId: string) {
  const sourceEvidence = JSON.parse(harnessText);
  if (sourceEvidence.version !== teamPreset.version || sourceEvidence.upstreamCommit !== teamPreset.commit
    || sourceEvidence.environment !== 'upstream_harness') {
    throw new Error('配置读回范围与知识案例不匹配');
  }
  const observations = sourceEvidence.observations;
  const before = observations?.existing?.before?.id;
  const after = observations?.existing?.after?.id;
  const inherited = observations?.newInherits?.session;
  const named = observations?.newExplicitNamed?.session;
  const builtin = observations?.newExplicitBuiltin?.session;
  const teamDefault = observations?.teamDefault;
  if (![before, inherited, named, builtin, teamDefault].every(value => typeof value === 'string' && value.trim())
    || after !== before || observations.newExplicitBuiltin.saved !== null
    || inherited !== teamDefault || observations.newInherits.saved !== inherited
    || observations.newExplicitNamed.saved !== named) {
    throw new Error('配置读回缺少已标注的四种场景');
  }
  const evidenceJson = JSON.stringify({
    version: teamPreset.version,
    upstreamCommit: teamPreset.commit,
    environment: 'upstream_harness',
    observations: {teamDefault, existing: {before, after}, inherited, named, builtin},
  }, null, 2) + '\n';
  const desktop = JSON.parse(desktopText);
  const existing = desktop.cases?.existing;
  const inherits = desktop.cases?.['new-inherits'];
  const explicit = desktop.cases?.['new-explicit-name'];
  const productDefault = desktop.cases?.['new-explicit-null'];
  if (desktop.product !== teamPreset.product || desktop.version !== teamPreset.version
    || desktop.engine !== teamPreset.engine || desktop.environment !== 'isolated_macos_desktop'
    || desktop.sourceCommit !== teamPreset.commit || desktop.relationId !== relationId
    || desktop.configuredModel !== false || desktop.teamDefaultBefore !== null
    || typeof desktop.teamDefaultAfter !== 'string' || typeof existing?.before !== 'string'
    || existing.after !== existing.before || inherits?.selection !== 'omitted'
    || inherits.savedPreset !== desktop.teamDefaultAfter || explicit?.selection !== existing.before
    || explicit.savedPreset !== existing.before || productDefault?.selection !== 'ds-bot-default'
    || productDefault.savedPreset !== null || productDefault.desktopLabel !== 'DS Bot 默认（标准）') {
    throw new Error('桌面配置读回与 v0.4.7 的四个核对场景不匹配');
  }
  const desktopJson = JSON.stringify({
    product: teamPreset.product,
    version: teamPreset.version,
    engine: teamPreset.engine,
    environment: 'isolated_macos_desktop',
    sourceCommit: teamPreset.commit,
    relationId,
    configuredModel: false,
    teamDefaultBefore: null,
    teamDefaultAfter: desktop.teamDefaultAfter,
    cases: {
      existing: {before: existing.before, after: existing.after},
      'new-inherits': {selection: 'omitted', savedPreset: inherits.savedPreset},
      'new-explicit-name': {selection: explicit.selection, savedPreset: explicit.savedPreset},
      'new-explicit-null': {selection: 'ds-bot-default', savedPreset: null, desktopLabel: productDefault.desktopLabel},
    },
  }, null, 2) + '\n';
  return [evidenceJson, desktopJson] as const;
}

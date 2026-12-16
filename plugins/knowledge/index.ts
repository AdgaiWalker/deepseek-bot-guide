import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, join} from 'node:path';
import {promisify} from 'node:util';
import {readOutputHTMLFile} from '@docusaurus/utils';
import type {LoadedVersion} from '@docusaurus/plugin-content-docs';
import type {LoadContext, Plugin} from '@docusaurus/types';
import {teamPreset} from '../../content/knowledge/team-preset.ts';
import {resolveArticleLinks} from '../../scripts/article-markdown.mts';
import {prepareTasks} from '../../scripts/prepare-content.mts';
import {buildContentLog, extractArticleSummary, normalizeLogDate} from '../../src/domain/content-log.ts';
import {validateGoodloopTree, type GoodloopTree} from '../../src/domain/navigation.ts';
import {
  attachStreamAttributionMarkdown,
  buildRiverManifest,
  findStreamOriginForDoc,
  GOODLOOP_RIVER_ORIGIN,
  REGISTERED_STREAMS,
  RIVER_MANIFEST_PATH,
  validateStreamsRegistry,
  type RiverLocaleMeta,
  type StreamIdentity,
} from '../../src/domain/river.ts';
import {checklistItems} from '../../src/knowledge/checklist.ts';
import {
  documentKey,
  expandContentLog,
  expandKnowledge,
  knowledgeMarkdown,
  type KnowledgePluginData,
  type PublicKnowledge,
  type SearchRecord,
} from '../../src/knowledge/public.ts';
import {publicUpdate} from '../../src/knowledge/updates.ts';
import {buildKnowledge} from './graph.ts';
import {projectReadbacks} from './readbacks.ts';
import {buildSearchCatalog, projectArticle, searchText} from './search.ts';

export {buildKnowledge, projectReadbacks};

const execFileAsync = promisify(execFile);

type DocsMetadata = {loadedVersions: Pick<LoadedVersion, 'docs'>[]};
type CachedArticle = {source: string; title: string; href: string; article: Awaited<ReturnType<typeof projectArticle>>};

async function loadLocaleGroupTitles(
  siteDir: string,
  locale: string,
  tree: GoodloopTree,
): Promise<Record<string, string>> {
  const groupTitles: Record<string, string> = {};
  try {
    const currentJson = JSON.parse(
      await readFile(join(siteDir, 'i18n', locale, 'docusaurus-plugin-content-docs/current.json'), 'utf8'),
    ) as Record<string, {message?: string}>;
    for (const node of tree.children) {
      if (node.kind !== 'section' || !node.children) continue;
      for (const g of node.children) {
        const msg = currentJson[`sidebar.guide.category.${g.title}`]?.message;
        if (msg) groupTitles[g.id] = msg;
      }
    }
  } catch {
    // Optional locale docs labels
  }
  try {
    const navbarJson = JSON.parse(
      await readFile(join(siteDir, 'i18n', locale, 'docusaurus-theme-classic/navbar.json'), 'utf8'),
    ) as Record<string, {message?: string}>;
    for (const node of tree.children) {
      if (node.kind !== 'section') continue;
      const msg = navbarJson[`item.label.${node.title}`]?.message;
      if (msg) groupTitles[node.id] = msg;
    }
  } catch {
    // Optional locale navbar labels
  }
  return groupTitles;
}

async function resolveGitAddedDate(siteDir: string, relPaths: readonly string[]): Promise<string | undefined> {
  for (const relPath of relPaths) {
    for (const args of [
      ['log', '--diff-filter=A', '--follow', '--format=%aI', '--', relPath],
      ['log', '-1', '--format=%aI', '--', relPath],
    ]) {
      try {
        const {stdout} = await execFileAsync('git', args, {cwd: siteDir, timeout: 2500});
        const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
        const candidate = lines.at(-1);
        const normalized = normalizeLogDate(candidate);
        if (normalized) return normalized;
      } catch {
        // Not a git repo or path not tracked; fall through cleanly.
      }
    }
  }
  return undefined;
}

function collectTreeAddedAt(tree: GoodloopTree): Map<string, string> {
  const map = new Map<string, string>();
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    const pages = node.children ? node.children.flatMap(g => g.pages) : (node.pages ?? []);
    for (const page of pages) {
      if (page.addedAt) map.set(page.doc, page.addedAt);
    }
  }
  return map;
}

export default function knowledgePlugin(context: LoadContext): Plugin {
  let files: Record<string, string> = {};
  let cached = new Map<string, CachedArticle>();
  let dependencies = '';
  let publicData: PublicKnowledge;
  const {siteDir, baseUrl, generatedFilesDir} = context;
  const t = (text: string) => context.codeTranslations?.[text] ?? text;
  const isDefault = context.i18n?.currentLocale === context.i18n?.defaultLocale;
  const contentDir = isDefault ? join(siteDir, 'content') : join(context.localizationDir, 'content');
  const preview = join(generatedFilesDir, 'diybot-preview');
  const dev = process.env.NODE_ENV === 'development';
  const ready = dev ? rm(preview, {force: true, recursive: true}) : Promise.resolve();
  const readback = join(siteDir, 'knowledge-sample/readback-v047.json');
  const desktopReadback = join(siteDir, 'knowledge-sample/desktop-readback-v047.json');

  return {
    name: 'diybot-knowledge',
    getPathsToWatch() {
      return [
        join(contentDir, '*.md'),
        join(contentDir, 'llms.txt'),
        join(siteDir, 'content/goodloop-tree.json'),
        join(siteDir, 'content/streams.json'),
        join(siteDir, 'content/knowledge/**/*.ts'),
        readback,
        desktopReadback,
      ];
    },
    configureWebpack() {
      if (dev) {
        // Batch MDX and its generated copy/search modules in one hot update.
        return {plugins: [], watchOptions: {aggregateTimeout: 160},
          devServer: {static: [{directory: preview, publicPath: baseUrl, watch: false}]}};
      }
    },
    async allContentLoaded({allContent, actions}) {
      const docs = allContent['docusaurus-plugin-content-docs']?.default as DocsMetadata | undefined;
      if (!docs) throw new Error('知识构建缺少 Docusaurus 文档元数据');
      const documents = docs.loadedVersions.flatMap(v => v.docs);
      const sourceRoutes = new Map(documents.map(d => [d.source, d.permalink]));
      const data = buildKnowledge(teamPreset, new Map(documents.map(d => [d.id, d.permalink])), baseUrl, t);
      const [caseText, template, checklist, handoff, llms, harnessText, desktopText, baseChecklist] = await Promise.all([
        'first-case.md', 'compare-sources.md', 'review-checklist.md', 'review-handoff.md', 'llms.txt',
        readback, desktopReadback, ...(isDefault ? [] : [join(siteDir, 'content/review-checklist.md')]),
      ].map(p => readFile(isAbsolute(p) ? p : join(contentDir, p), 'utf8')));

      const tasks = prepareTasks(caseText, template, checklist, handoff, t);
      const canonical = checklistItems(baseChecklist ?? checklist);
      if (!canonical.length || checklistItems(checklist).length !== canonical.length)
        throw new Error(`${baseUrl} 验收清单缺项、重复或存在空白项`);
      const checklistVersion = createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 16);
      const [evidenceJson, desktopJson] = projectReadbacks(harnessText, desktopText, data.entries.log.relationId);

      const treeRaw = JSON.parse(await readFile(join(siteDir, 'content/goodloop-tree.json'), 'utf8')) as unknown;
      const treeCheck = validateGoodloopTree(treeRaw);
      if (!treeCheck.ok) throw new Error(`goodloop-tree.json 非法：${treeCheck.errors.join('; ')}`);
      const goodloopTreeData = treeRaw as GoodloopTree;

      let registeredStreams: readonly StreamIdentity[] = REGISTERED_STREAMS;
      try {
        const streamsRaw = JSON.parse(await readFile(join(siteDir, 'content/streams.json'), 'utf8')) as unknown;
        const streamsCheck = validateStreamsRegistry(streamsRaw);
        if (!streamsCheck.ok) throw new Error(`streams.json 非法：${streamsCheck.errors.join('; ')}`);
        registeredStreams = streamsCheck.registry.streams;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }

      const format = context.siteConfig.markdown.format;
      const nextDependencies = JSON.stringify([tasks, data, format, Array.from(sourceRoutes), goodloopTreeData, registeredStreams]);
      const nextCache = new Map<string, CachedArticle>();
      const articles = await Promise.all(documents
        .filter(doc => !doc.draft && doc.source.startsWith('@site/'))
        .map(async doc => {
          const source = await readFile(join(siteDir, doc.source.slice('@site/'.length)), 'utf8');
          const key = documentKey(doc.permalink);
          const prev = dependencies === nextDependencies ? cached.get(doc.source) : undefined;
          const article = prev?.source === source && prev.title === doc.title && prev.href === doc.permalink
            ? prev.article
            : await projectArticle(source, doc.title, doc.permalink, doc.source.endsWith('.mdx') ? 'mdx' : 'md',
              tasks, body => resolveArticleLinks(expandKnowledge(body, data), doc.source, sourceRoutes), format);
          nextCache.set(doc.source, {source, title: doc.title, href: doc.permalink, article});
          const streamOrigin = findStreamOriginForDoc(goodloopTreeData, doc.id, registeredStreams);
          const markdown = attachStreamAttributionMarkdown(
            article.markdown,
            streamOrigin,
            context.i18n?.currentLocale ?? 'zh-Hans',
          );
          return {...doc, key, ...article, markdown, href: `articles/${key.slice(baseUrl.length)}.md`};
        }));

      const publishedRaw = articles.filter(doc => !doc.unlisted);
      const treeAddedAt = collectTreeAddedAt(goodloopTreeData);
      const currentLocale = context.i18n?.currentLocale ?? 'zh-Hans';
      const currentGroupTitles = isDefault
        ? {}
        : await loadLocaleGroupTitles(siteDir, currentLocale, goodloopTreeData);
      const logInputs = await Promise.all(
        publishedRaw.map(async doc => {
          const fm = (doc.frontMatter ?? {}) as Record<string, unknown>;
          const explicitDate = normalizeLogDate(fm.date);
          const hasTreeDate = treeAddedAt.has(doc.id);
          const relSource = doc.source.slice('@site/'.length);
          const fallbackDate =
            explicitDate || hasTreeDate || doc.id === 'log'
              ? undefined
              : await resolveGitAddedDate(siteDir, [
                  `docs/${doc.id}.md`,
                  `docs/${doc.id}.mdx`,
                  ...(relSource.startsWith('docs/') ? [relSource] : []),
                ]);
          return {
            id: doc.id,
            title: doc.title,
            href: doc.permalink,
            date: explicitDate,
            fallbackDate,
            summary: extractArticleSummary(doc.markdown, fm.description),
            draft: doc.draft,
            unlisted: doc.unlisted,
          };
        }),
      );
      const contentLog = buildContentLog(goodloopTreeData, logInputs, {
        streams: registeredStreams,
        groupTitles: currentGroupTitles,
      });

      const resolvedArticles = articles.map(doc =>
        doc.markdown.includes('<!-- diybot-content-log -->')
          ? {...doc, markdown: expandContentLog(doc.markdown, contentLog)}
          : doc,
      );
      const published = resolvedArticles.filter(doc => !doc.unlisted);
      const caseMarkdown = `# ${data.title}\n\n${knowledgeMarkdown(data, 'log')}\n\n## ${t('交接 Prompt')}\n\n${handoff.trimEnd()}\n`;
      const searchableFiles: Record<string, string> = {
        ...Object.fromEntries(Object.entries(tasks).map(([name, body]) => [`${baseUrl}tasks/${name}.md`, body])),
        [data.caseHref]: caseMarkdown,
      };
      const labels: Record<string, string> = {
        [`${baseUrl}tasks/first-assignment.md`]: t('首课完整派单'),
        [`${baseUrl}tasks/compare-sources.md`]: t('空白派单模板'),
        [data.promptHref]: t('交接 Prompt'),
      };
      const fileSearch = Object.entries(searchableFiles).map(([href, body]): SearchRecord => ({
        href, title: labels[href] ?? /^# (.+)$/m.exec(body)?.[1] ?? href, text: searchText(body), file: true,
      }));
      const riverManifestFile: Record<string, string> = {};
      if (isDefault) {
        const titlesByDoc = new Map(published.map(doc => [doc.id, doc.title]));
        const riverOrigin = (context.siteConfig.url || GOODLOOP_RIVER_ORIGIN).replace(/\/+$/, '');
        const localesMeta: Record<string, RiverLocaleMeta> = {};
        const nonDefaultLocales = (context.i18n?.locales ?? []).filter(l => l !== context.i18n?.defaultLocale);
        for (const loc of nonDefaultLocales) {
          const groupTitles = await loadLocaleGroupTitles(siteDir, loc, goodloopTreeData);
          localesMeta[loc] = {
            docBaseUrl: `${riverOrigin}/${loc}/start`,
            ...(Object.keys(groupTitles).length ? {groupTitles} : {}),
          };
        }
        const riverManifest = buildRiverManifest(
          goodloopTreeData,
          titlesByDoc,
          riverOrigin,
          registeredStreams,
          {locales: localesMeta},
        );
        riverManifestFile[RIVER_MANIFEST_PATH] = JSON.stringify(riverManifest, null, 2) + '\n';
      }
      const nextFiles: Record<string, string> = {
        'knowledge/updates.json': JSON.stringify(publicUpdate(data), null, 2) + '\n',
        'llms.txt': [llms.trimEnd(), '', `## ${t('文章原文')}`, '', ...published.map(({href, title}) => `- [${title}](./${href})`), ''].join('\n'),
        ...riverManifestFile,
        ...Object.fromEntries(published.map(({href, markdown}) => [href, markdown])),
        ...Object.fromEntries(Object.entries(searchableFiles).map(([href, body]) => [href.slice(baseUrl.length), body])),
        [`knowledge/evidence/${teamPreset.slug}.json`]: evidenceJson,
        'knowledge/evidence/ds-bot-v0-4-7-desktop-preset.json': desktopJson,
      };
      if (dev) {
        await ready;
        await Promise.all([
          ...Object.entries(nextFiles).filter(([f, body]) => files[f] !== body).map(([f, body]) => writeExport(preview, f, body)),
          ...Object.keys(files).filter(f => !Object.hasOwn(nextFiles, f)).map(f => rm(join(preview, decodeURI(f)), {force: true})),
        ]);
      }

      const copy = Object.fromEntries(resolvedArticles.map(({key, markdown}) => [key, markdown]));
      const community: SearchRecord = {
        href: `${baseUrl}about`, title: t('关于 Goodloop'), section: t('加入 DIYBOT 微信群'),
        text: t('扫码加微信，备注「DIYBOT」，我会邀请你加入社群。'),
      };
      const index = [...published.flatMap(a => a.search), ...fileSearch, community];
      // Dev skips offline ranking/indexing to keep live editing instantaneous.
      const catalog = dev ? {records: index, rankings: {}} : buildSearchCatalog(index);
      const knowledge: KnowledgePluginData = {
        ...data,
        documentPermalinks: Object.fromEntries(resolvedArticles.map(({id, permalink}) => [id, permalink])),
        baseUrl, checklistVersion, checklistCount: canonical.length,
        outline: Object.fromEntries(published.map(doc => [doc.id, Object.fromEntries([
          ['', doc.title],
          ...doc.search.filter(r => r.section).map(r => [decodeURIComponent(r.href.split('#')[1]), r.section!]),
        ])])),
        trailingSlash: context.siteConfig.trailingSlash,
      };
      await Promise.all([
        actions.createData('articles.json', copy),
        actions.createData('content-log.json', contentLog),
        actions.createData('tasks.json', tasks),
        actions.createData('search-index.json', JSON.stringify(catalog)),
        ...(!dev && context.i18n ? [writeExport(generatedFilesDir, `verify/${context.i18n.currentLocale}.json`,
          JSON.stringify({knowledge, search: catalog.records, rankings: catalog.rankings, index: catalog.index, copy}))] : []),
      ]);
      files = nextFiles;
      cached = nextCache;
      dependencies = nextDependencies;
      publicData = data;
      actions.setGlobalData(knowledge);
    },
    async postBuild({outDir}) {
      const targets = publicData.entries.log.links.concat(publicData.entries.recipe.links);
      await Promise.all([
        ...targets.map(async ({id, href}) => {
          const [path, anchor] = href.split('#');
          const html = await readOutputHTMLFile(decodeURI(path.slice(baseUrl.length)), outDir, context.siteConfig.trailingSlash)
            .catch(() => {throw new Error(`知识对象 ${id} 缺少构建页面 ${path}`);});
          if (anchor && !html.includes(`id="${decodeURIComponent(anchor)}"`))
            throw new Error(`知识对象 ${id} 缺少正文锚点 ${href}`);
        }),
        ...Object.entries(files).map(([file, body]) => writeExport(outDir, file, body)),
      ]);
    },
  };
}

async function writeExport(dir: string, file: string, text: string) {
  const target = join(dir, decodeURI(file));
  await mkdir(dirname(target), {recursive: true});
  await writeFile(`${target}.tmp`, text);
  await rename(`${target}.tmp`, target);
}

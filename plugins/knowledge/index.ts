import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import type {LoadContext, Plugin} from '@docusaurus/types';
import {teamPreset} from '../../content/knowledge/team-preset';
import {knowledgeMarkdown, type KnowledgePluginData, type PublicKnowledge} from '../../src/knowledge/public';

const docsPlugin = 'docusaurus-plugin-content-docs';
type DocsMetadata = {loadedVersions: Array<{docs: Array<{id: string; source: string; permalink: string}>}>};
type Preset = typeof teamPreset;

const allowedKinds = {
  introduces: ['update', 'setting'],
  uses: ['bot_recipe', 'setting'],
  guides: ['prompt', 'bot_recipe'],
  verifies: ['tool', 'setting'],
} as const;

export function buildKnowledge(seed: Preset, locations: ReadonlyMap<string, string>, baseUrl = '/'): PublicKnowledge {
  // Docusaurus loads local TypeScript plugins with jiti, which strips node: from static imports.
  const {DatabaseSync} = process.getBuiltinModule('node:sqlite')!;
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE objects (id TEXT PRIMARY KEY, title TEXT NOT NULL, href TEXT NOT NULL) STRICT;
      CREATE TABLE relations (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, source TEXT NOT NULL REFERENCES objects(id),
        target TEXT NOT NULL REFERENCES objects(id), version TEXT NOT NULL, engine TEXT NOT NULL,
        UNIQUE (kind, source, target, version, engine), CHECK (source <> target)
      ) STRICT;
      CREATE INDEX reverse ON relations (target, kind, version, engine);
      CREATE TABLE evidence (
        id TEXT PRIMARY KEY, relation_id TEXT NOT NULL REFERENCES relations(id),
        kind TEXT NOT NULL, title TEXT NOT NULL, href TEXT NOT NULL, coverage TEXT NOT NULL
      ) STRICT;
      BEGIN;
    `);
    const object = db.prepare('INSERT INTO objects VALUES (?, ?, ?)');
    for (const node of seed.objects) {
      const location = locations.get(node.docId);
      if (!location) throw new Error(`知识对象 ${node.id} 缺少文档 ${node.docId}`);
      object.run(node.id, node.title, node.anchor ? `${location}#${node.anchor}` : location);
    }

    const byId = new Map<string, Preset['objects'][number]>(seed.objects.map(node => [node.id, node]));
    const relation = db.prepare('INSERT INTO relations VALUES (?, ?, ?, ?, ?, ?)');
    for (const edge of seed.relations) {
      const [source, target] = allowedKinds[edge.kind];
      if (byId.get(edge.from)?.kind !== source || byId.get(edge.to)?.kind !== target) {
        throw new Error(`知识关系 ${edge.id} 的对象类型有误`);
      }
      relation.run(edge.id, edge.kind, edge.from, edge.to, seed.version, seed.engine);
    }
    const introduction = db.prepare("SELECT id FROM relations WHERE kind = 'introduces' AND source = ?").get(seed.updateId);
    if (typeof introduction?.id !== 'string') throw new Error(`更新 ${seed.updateId} 缺少引入关系`);
    const evidenceInsert = db.prepare('INSERT INTO evidence VALUES (?, ?, ?, ?, ?, ?)');
    for (const item of seed.evidence) {
      const href = item.url.startsWith('https://') ? item.url : `${baseUrl}${item.url}`;
      evidenceInsert.run(item.id, introduction.id, item.kind, item.title, href, item.coverage);
    }
    db.exec('COMMIT');

    const paths = `
      SELECT release.id AS relationId, release.source AS updateId, release.target AS settingId,
        recipe.source AS recipeId, prompt.source AS promptId, checkup.source AS toolId
      FROM relations release
      JOIN relations recipe ON recipe.kind = 'uses' AND recipe.target = release.target
        AND recipe.version = release.version AND recipe.engine = release.engine
      JOIN relations prompt ON prompt.kind = 'guides' AND prompt.target = recipe.source
        AND prompt.version = release.version AND prompt.engine = release.engine
      JOIN relations checkup ON checkup.kind = 'verifies' AND checkup.target = release.target
        AND checkup.version = release.version AND checkup.engine = release.engine
      WHERE release.kind = 'introduces'
    `;
    type Path = Record<'relationId' | 'updateId' | 'settingId' | 'recipeId' | 'promptId' | 'toolId', string>;
    const forward = db.prepare(`${paths} AND release.source = ?`).all(seed.updateId) as Path[];
    const reverse = db.prepare(`${paths} AND recipe.source = ?`).all(seed.recipeId) as Path[];
    if (forward.length !== 1 || reverse.length !== 1
      || JSON.stringify(forward[0]) !== JSON.stringify(reverse[0])) {
      throw new Error(`知识案例 ${seed.slug} 的双入口必须指向同一条完整路径`);
    }

    const path = forward[0];
    const evidence = db.prepare(
      'SELECT id, kind, title, href, coverage FROM evidence WHERE relation_id = ? ORDER BY rowid',
    ).all(path.relationId) as PublicKnowledge['evidence'];
    const sourceFor = (id: string, caseId: string) => {
      const source = evidence.find(item => item.id === id);
      if (!source) throw new Error(`知识场景 ${caseId} 缺少必需证据 ${id}`);
      return source;
    };
    const cases = seed.cases.map(row => ({
      id: row.id, condition: row.condition, next: row.next, evidence: sourceFor(row.source, row.id),
      readbacks: 'readback' in row && row.readback
        ? ['observed-readback-047', 'desktop-readback-047'].map(id => sourceFor(id, row.id)) : [],
    }));
    const getLink = db.prepare('SELECT id, title, href FROM objects WHERE id = ?');
    const context = [path.settingId, path.toolId, path.promptId];
    const links = (ids: string[]) => ids.map(id =>
      getLink.get(id) as PublicKnowledge['entries']['log']['links'][number]);
    return {
      title: `${seed.product} ${seed.version} 团队默认 Agent 预设`,
      version: seed.version,
      engineLabel: seed.engineLabel,
      caseHref: `${baseUrl}knowledge/${seed.slug}.md`,
      promptHref: `${baseUrl}tasks/${seed.promptName}.md`,
      entries: {
        log: {title: '相关配置与验证', objectId: path.updateId, relationId: path.relationId, links: links([path.recipeId, ...context])},
        recipe: {title: '相关更新与证据', objectId: path.recipeId, relationId: path.relationId, links: links([path.updateId, ...context])},
      },
      cases,
      evidence,
    };
  } finally {
    db.close();
  }
}

export default function knowledgePlugin(context: LoadContext): Plugin {
  let publicData: PublicKnowledge | undefined;
  let documentPaths: Map<string, string>;
  const readback = join(context.siteDir, 'knowledge-sample/readback-v047.json');
  const desktopReadback = join(context.siteDir, 'knowledge-sample/desktop-readback-v047.json');
  return {
    name: 'diybot-knowledge',
    getPathsToWatch() {
      return [join(context.siteDir, 'content/knowledge/**/*.ts'), readback, desktopReadback];
    },
    allContentLoaded({allContent, actions}) {
      const docs = allContent[docsPlugin]?.default as DocsMetadata | undefined;
      if (!docs) throw new Error('知识构建缺少 Docusaurus 文档元数据');
      const documents = docs.loadedVersions.flatMap(version => version.docs);
      documentPaths = new Map(documents.map(doc => [doc.id, doc.permalink]));
      const documentPermalinks = Object.fromEntries(documents
        .filter(doc => doc.source.startsWith('@site/docs/'))
        .map(doc => [doc.source.slice('@site/docs/'.length).replace(/\.mdx?$/, ''), doc.permalink]));
      publicData = buildKnowledge(teamPreset, documentPaths, context.baseUrl);
      actions.setGlobalData({...publicData, documentPermalinks} satisfies KnowledgePluginData);
    },
    async postBuild({outDir}) {
      if (!publicData) throw new Error('知识构建缺少公开查询结果');
      const data = publicData;
      for (const node of teamPreset.objects) {
        const location = documentPaths.get(node.docId)!;
        const route = location.slice(context.baseUrl.length).replace(/\/$/, '');
        let html: string;
        try {
          html = await readFile(join(outDir, context.siteConfig.trailingSlash ? join(route, 'index.html') : `${route}.html`), 'utf8');
        } catch {
          throw new Error(`知识对象 ${node.id} 缺少构建页面 ${location}`);
        }
        if (node.anchor && !html.includes(`id="${node.anchor}"`)) {
          throw new Error(`知识对象 ${node.id} 缺少正文锚点 ${location}#${node.anchor}`);
        }
      }
      const sourceEvidence = JSON.parse(await readFile(readback, 'utf8'));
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
      if (![before, after, inherited, named, builtin, teamDefault].every(value => typeof value === 'string')
        || observations.newExplicitBuiltin.saved !== null) {
        throw new Error('配置读回缺少已标注的四种场景');
      }
      const evidenceJson = JSON.stringify({
        version: teamPreset.version,
        upstreamCommit: teamPreset.commit,
        environment: 'upstream_harness',
        observations: {teamDefault, existing: {before, after}, inherited, named, builtin},
      }, null, 2) + '\n';
      const desktop = JSON.parse(await readFile(desktopReadback, 'utf8'));
      const existing = desktop.cases?.existing;
      const inherits = desktop.cases?.['new-inherits'];
      const explicit = desktop.cases?.['new-explicit-name'];
      const productDefault = desktop.cases?.['new-explicit-null'];
      if (desktop.product !== teamPreset.product || desktop.version !== teamPreset.version
        || desktop.engine !== teamPreset.engine || desktop.environment !== 'isolated_macos_desktop'
        || desktop.sourceCommit !== teamPreset.commit || desktop.relationId !== data.entries.log.relationId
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
        relationId: data.entries.log.relationId,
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
      const prompt = await readFile(join(outDir, 'tasks', `${teamPreset.promptName}.md`), 'utf8');
      const article = [
        `# ${data.title}`, '',
        knowledgeMarkdown(data, 'log'), '',
        '## 交接 Prompt', '', prompt.trimEnd(), '',
      ].join('\n');
      const casePath = join(outDir, data.caseHref.slice(context.baseUrl.length));
      const evidencePath = join(outDir, 'knowledge/evidence', `${teamPreset.slug}.json`);
      await mkdir(dirname(evidencePath), {recursive: true});
      await Promise.all([
        writeFile(casePath, article),
        writeFile(evidencePath, evidenceJson),
        writeFile(join(dirname(evidencePath), 'ds-bot-v0-4-7-desktop-preset.json'), desktopJson),
      ]);
    },
  };
}

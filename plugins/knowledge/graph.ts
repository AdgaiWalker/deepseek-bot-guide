import type {teamPreset} from '../../content/knowledge/team-preset.ts';
import type {PublicKnowledge} from '../../src/knowledge/public.ts';

type KnowledgeSeed = Omit<typeof teamPreset, 'objects' | 'relations' | 'cases' | 'evidence'> & {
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

const unique = <T>(items: readonly T[], key: (item: T) => string) =>
  new Set(items.map(key)).size === items.length;

export function buildKnowledge(seed: KnowledgeSeed, locations: ReadonlyMap<string, string>, baseUrl = '/',
  t: (text: string) => string = text => text): PublicKnowledge {
  const objects = new Map(seed.objects.map(({id, kind, title, docId, anchor}) => {
    const location = locations.get(docId);
    if (!location) throw new Error(`知识对象 ${id} 缺少文档 ${docId}`);
    return [id, {id, kind, title: t(title), href: anchor ? `${location}#${anchor}` : location}] as const;
  }));
  if (objects.size !== seed.objects.length
    || !unique(seed.relations, ({kind, from, to}) => JSON.stringify([kind, from, to]))
    || !unique(seed.relations, r => r.id)
    || !unique(seed.evidence, e => e.id)) {
    throw new Error(`知识案例 ${seed.slug} 含重复的对象、关系或证据`);
  }
  if (!seed.cases.length || !unique(seed.cases, row => row.id)) throw Error('知识场景为空或 ID 重复');

  const {release, recipe, prompt, tool} = uniquePath(seed, objects);
  const evidence = seed.evidence.map(({id, kind, title, url, coverage}) => ({
    id, kind: t(kind), title: t(title), href: url.startsWith('https://') ? url : baseUrl + url, coverage: t(coverage),
  }));
  const byId = new Map(evidence.map(item => [item.id, item]));
  const sourceFor = (id: string, caseId: string) => {
    const source = byId.get(id);
    if (!source) throw new Error(`知识场景 ${caseId} 缺少必需证据 ${id}`);
    return source;
  };
  sourceFor(seed.releaseId, seed.updateId);
  const readbacks = seed.readbackIds.map(id => sourceFor(id, seed.recipeId));
  if (readbacks.length !== 2 || readbacks[0].href === readbacks[1].href) throw Error('必须有两份独立读回');

  const links = (first: string) => [first, release.to, tool.from, prompt.from].map(id => {
    const {title, href} = objects.get(id)!;
    return {id, title, href};
  });
  return {
    notice: {releaseId: seed.releaseId, readbackIds: seed.readbackIds, scopeId: release.to, actionId: tool.from},
    title: `${seed.product} ${seed.version} ${t('团队默认 Agent 预设')}`,
    labels: {
      scope: t('适用范围'), prompt: t('交接 Prompt 原文'), cases: t('按创建方式核对'),
      evidence: t('证据及覆盖范围'), markdown: t('案例 Markdown'),
    },
    version: seed.version,
    engineLabel: t(seed.engineLabel),
    caseHref: `${baseUrl}knowledge/${seed.slug}.md`,
    promptHref: `${baseUrl}tasks/${seed.promptName}.md`,
    entries: {
      log: {title: t('相关配置与验证'), objectId: release.from, relationId: release.id, links: links(recipe.from)},
      recipe: {title: t('相关更新与证据'), objectId: recipe.from, relationId: release.id, links: links(release.from)},
    },
    cases: seed.cases.map(row => ({
      id: row.id, condition: t(row.condition), next: t(row.next),
      evidence: sourceFor(row.source, row.id), readbacks: row.readback ? readbacks : [],
    })),
    evidence,
  };
}

type Edge = KnowledgeSeed['relations'][number];

// Index each edge once. Only complete paths touching either selected endpoint count.
function uniquePath(seed: KnowledgeSeed, objects: ReadonlyMap<string, {kind: string}>) {
  const incoming = {
    introduces: new Map<string, Edge[]>(), guides: new Map<string, Edge[]>(), verifies: new Map<string, Edge[]>(),
  };
  const targets = new Set<string>();
  for (const edge of seed.relations) {
    const [source, target] = allowedKinds[edge.kind];
    if (objects.get(edge.from)?.kind !== source || objects.get(edge.to)?.kind !== target)
      throw Error(`知识关系 ${edge.id} 的对象类型有误`);
    if (edge.kind === 'uses') continue;
    const list = incoming[edge.kind].get(edge.to) ?? [];
    list.push(edge);
    incoming[edge.kind].set(edge.to, list);
    if (edge.kind === 'introduces' && edge.from === seed.updateId) targets.add(edge.to);
  }
  const message = `知识案例 ${seed.slug} 的双入口必须指向同一条完整路径`;
  let found;
  for (const recipe of seed.relations) {
    if (recipe.kind !== 'uses') continue;
    const selected = recipe.from === seed.recipeId, linked = targets.has(recipe.to);
    if (!selected && !linked) continue;
    const r = incoming.introduces.get(recipe.to), p = incoming.guides.get(recipe.from), t = incoming.verifies.get(recipe.to);
    if (!r || !p || !t) continue;
    if (found || !selected || !linked || r.length !== 1 || p.length !== 1 || t.length !== 1) throw Error(message);
    found = {release: r[0], recipe, prompt: p[0], tool: t[0]};
  }
  if (!found) throw Error(message);
  return found;
}

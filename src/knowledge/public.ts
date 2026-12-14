import {mapMarkdownProse} from './markdown-text.ts';

type Link = {id: string; title: string; href: string};
type Evidence = Link & {kind: string; coverage: string};
export type KnowledgeEntry = 'log' | 'recipe';
export type PublicKnowledge = {
  notice: {releaseId: string; readbackIds: readonly string[]; scopeId: string; actionId: string};
  title: string;
  version: string;
  engineLabel: string;
  labels: Record<'scope' | 'prompt' | 'cases' | 'evidence' | 'markdown', string>;
  caseHref: string;
  promptHref: string;
  entries: Record<KnowledgeEntry, {title: string; objectId: string; relationId: string; links: Link[]}>;
  cases: Array<{id: string; condition: string; next: string; evidence: Evidence; readbacks: Evidence[]}>;
  evidence: Evidence[];
};
export type SearchRecord = {href: string; title: string; section?: string; parents?: string[]; text: string; file?: boolean};
export type KnowledgePluginData = PublicKnowledge & {
  checklistVersion: string;
  checklistCount: number;
  outline: Record<string, Record<string, string>>;
  documentPermalinks: Record<string, string>;
  baseUrl: string;
  trailingSlash: boolean | undefined;
};

export const expandKnowledge = (markdown: string, data: PublicKnowledge, origin?: string) =>
  mapMarkdownProse(markdown, prose => prose.replace(/<!-- diybot-knowledge:(log|recipe) -->/g,
    (_, entry: KnowledgeEntry) => knowledgeMarkdown(data, entry, origin)));

export function knowledgeMarkdown(data: PublicKnowledge, entry: KnowledgeEntry, origin?: string) {
  const view = data.entries[entry];
  const mdLink = (title: string, href: string) => `[${title}](${origin ? new URL(href, origin).href : href})`;
  return [
    `## ${view.title}`, '', `<!-- diybot-relation: ${view.relationId} -->`, '',
    `${data.labels.scope} · DS Bot ${data.version} · ${data.engineLabel}`, '',
    ...view.links.map(l => `- ${mdLink(l.title, l.href)}`),
    `- ${mdLink(data.labels.prompt, data.promptHref)}`, '',
    `### ${data.labels.cases}`, '',
    ...data.cases.map(r => `- **${r.condition}** — ${r.next} ${[r.evidence, ...r.readbacks].map(i => mdLink(i.title, i.href)).join(' · ')}`), '',
    `### ${data.labels.evidence}`, '',
    ...data.evidence.map(i => `- ${mdLink(i.title, i.href)} · ${i.kind} · ${i.coverage}`),
  ].join('\n');
}

export const documentKey = (path: string) => path.replace(/\/$/, '');

export const clipboardMarkdown = (markdown: string, origin: string) =>
  mapMarkdownProse(markdown, prose => prose.replace(/(\]\(<?)\/(?!\/)/g, (_, start) => `${start}${origin}/`));

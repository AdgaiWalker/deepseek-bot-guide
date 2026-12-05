type Link = {id: string; title: string; href: string};
type Evidence = Link & {kind: string; coverage: string};

export type KnowledgeEntry = 'log' | 'recipe';

export type PublicKnowledge = {
  title: string;
  version: string;
  engineLabel: string;
  caseHref: string;
  promptHref: string;
  entries: Record<KnowledgeEntry, {title: string; objectId: string; relationId: string; links: Link[]}>;
  cases: Array<{id: string; condition: string; next: string; evidence: Evidence; readbacks: Evidence[]}>;
  evidence: Evidence[];
};

export type KnowledgePluginData = PublicKnowledge & {documentPermalinks: Record<string, string>};

export function knowledgeMarkdown(data: PublicKnowledge, entry: KnowledgeEntry, origin?: string) {
  const view = data.entries[entry];
  const url = (href: string) => origin ? new URL(href, origin).href : href;
  const outline = view.links.map(link => `- [${link.title}](${url(link.href)})`);
  const cases = data.cases.map(row => {
    const references = [row.evidence, ...row.readbacks]
      .map(item => `[${item.title}](${url(item.href)})`).join(' · ');
    return `- **${row.condition}**：${row.next} ${references}`;
  });
  const evidence = data.evidence.map(item =>
    `- [${item.title}](${url(item.href)}) · ${item.kind}。 ${item.coverage}`);
  return [
    `## ${view.title}`, '', `<!-- diybot-relation: ${view.relationId} -->`, '',
    `适用范围：DS Bot ${data.version}，${data.engineLabel}。`, '',
    ...outline, `- [交接 Prompt 原文](${url(data.promptHref)})`, '',
    '### 按创建方式核对', '', ...cases, '',
    '### 证据及覆盖范围', '', ...evidence,
  ].join('\n');
}

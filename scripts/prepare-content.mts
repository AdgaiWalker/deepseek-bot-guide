const sourceIds = ['A', 'B', 'C'] as const;
const slotNames = ['decision', 'constraints', 'sources'] as const;
type SlotName = (typeof slotNames)[number];

type Localize = (text: string) => string;

function parseCase(text: string, t: Localize): Record<SlotName, string> {
  const sections = new Map<string, string>();
  for (const [, heading, body] of text.matchAll(/^## ([^\r\n]+)\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)) {
    if (sections.has(heading)) throw new Error(`重复章节或来源编号 ${heading}`);
    sections.set(heading, body.trim());
  }
  function requiredSection(name: string): string {
    const body = sections.get(name);
    if (!body) throw new Error(`案例缺少必填字段 ${name}`);
    return body;
  }

  const decision = requiredSection(t('决定'));
  const constraints = requiredSection(t('硬条件'));
  requiredSection(t('案例出处'));

  const sourceLabel = t('资料');
  const sourceSections = [...sections].filter(([name]) => name.startsWith(sourceLabel + ' '));
  if (sourceSections.length !== sourceIds.length || !sourceIds.every(id => sections.get(`${sourceLabel} ${id}`))) {
    throw new Error('首课必须包含三份非空的资料 A、B、C');
  }
  for (const [name, body] of sourceSections) {
    if (!/\]\(https:\/\//.test(body)) throw new Error(`${name} 缺少原文链接`);
  }
  const sources = sourceIds.map(id => `## ${sourceLabel} ${id}\n\n${sections.get(`${sourceLabel} ${id}`)}`);
  return {decision, constraints, sources: [t('预期材料为 A、B、C。'), ...sources].join('\n\n')};
}

export function prepareTasks(caseText: string, template: string, checklist: string, handoff: string, t: Localize = text => text) {
  const slots = parseCase(caseText, t);
  for (const key of slotNames) {
    if (template.split(`{{${key}}}`).length !== 2) throw new Error(`通用模板必须恰好包含一个占位符 ${key}`);
  }
  const example = template.replace(/\{\{(decision|constraints|sources)\}\}/g, (_, name: SlotName) => slots[name]);
  if (/\{\{[\s\S]*?\}\}/.test(example)) throw new Error('首课派单仍含未替换的占位符');
  return {
    'first-assignment': example,
    'compare-sources': template.replace('{{decision}}', t('【填写要做的决定】'))
      .replace('{{constraints}}', t('【填写会改变选择的条件】'))
      .replace('{{sources}}', t('【粘贴资料链接或摘记，并给每份资料编号】')),
    'review-checklist': checklist,
    'review-handoff': handoff,
  };
}

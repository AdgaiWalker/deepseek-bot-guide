const sourceIds = ['A', 'B', 'C'] as const;
const slotNames = ['decision', 'constraints', 'sources'] as const;
type SlotName = (typeof slotNames)[number];

function parseCase(text: string): Record<SlotName, string> {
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

  const decision = requiredSection('决定');
  const constraints = requiredSection('硬条件');
  requiredSection('案例出处');

  const sourceSections = [...sections].filter(([name]) => name.startsWith('资料 '));
  if (sourceSections.length !== sourceIds.length || !sourceIds.every(id => sections.get(`资料 ${id}`))) {
    throw new Error('首课必须包含三份非空的资料 A、B、C');
  }
  for (const [name, body] of sourceSections) {
    if (!/\]\(https:\/\//.test(body)) throw new Error(`${name} 缺少原文链接`);
  }
  const sources = sourceIds.map(id => `## 资料 ${id}\n\n${sections.get(`资料 ${id}`)}`);
  return {decision, constraints, sources: ['预期材料为 A、B、C。', ...sources].join('\n\n')};
}

export function prepareTasks(caseText: string, template: string, checklist: string, handoff: string) {
  const slots = parseCase(caseText);
  for (const key of slotNames) {
    if (template.split(`{{${key}}}`).length !== 2) throw new Error(`通用模板必须恰好包含一个占位符 ${key}`);
  }
  const example = template.replace(/\{\{(decision|constraints|sources)\}\}/g, (_, name: SlotName) => slots[name]);
  if (/\{\{[\s\S]*?\}\}/.test(example)) throw new Error('首课派单仍含未替换的占位符');
  return {
    'first-assignment': example,
    'compare-sources': template.replace('{{decision}}', '【填写要做的决定】')
      .replace('{{constraints}}', '【填写会改变选择的条件】')
      .replace('{{sources}}', '【粘贴资料链接或摘记，并给每份资料编号】'),
    'review-checklist': checklist,
    'review-handoff': handoff,
  };
}

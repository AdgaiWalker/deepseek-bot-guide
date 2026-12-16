export type DocTemplateId = 'prompt' | 'tool' | 'problem' | 'blank';

export const DOC_TEMPLATES: ReadonlyArray<{id: DocTemplateId; label: string}> = [
  {id: 'prompt', label: '可复制提示词页'},
  {id: 'tool', label: '实践资料与工具'},
  {id: 'problem', label: '共创议题'},
  {id: 'blank', label: '空白页面'},
];

export function defaultTemplateForGroup(groupId: string): DocTemplateId {
  if (groupId === 'give-first') return 'prompt';
  if (groupId === 'toolkits' || groupId === 'tools') return 'tool';
  if (groupId === 'co-create') return 'problem';
  return 'prompt';
}

function formatYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (/[:#"'\n\r{}[\],&*?|>!%@`]|^[-?]\s|^\s|\s$/.test(trimmed)) {
    return JSON.stringify(trimmed);
  }
  return trimmed;
}

export function buildDocTemplate(templateId: DocTemplateId, rawTitle: string): string {
  const title = rawTitle.trim() || '未命名页面';
  const yamlTitle = formatYamlScalar(title);

  if (templateId === 'prompt') {
    return [
      '---',
      `title: ${yamlTitle}`,
      'stage: give',
      'kind: prompt',
      'status: draft',
      'tested_on: 任意 AI',
      'cost: 0 元 · 10 分钟',
      '---',
      '',
      `# ${title}`,
      '',
      '## 解决什么问题',
      '',
      '<!-- 一句话说清读者现在卡在哪里，用完这一页能拿到什么结果 -->',
      '',
      '## 先看懂怎么运作',
      '',
      '<!-- 常量（不变的目标与判断标准）和变量（可替换的场景、材料或工具） -->',
      '',
      '## 直接复制给 AI 用',
      '',
      '```prompt title="复制到任意 AI 对话框"',
      '<!-- 在这里写可直接粘贴给任意 AI 工具执行的提示词 -->',
      '```',
      '',
      '## 3 分钟自检',
      '',
      '- [ ] 输出是否直接解决了第一步的卡点',
      '- [ ] 哪些部分可以换成你自己的材料再跑一次',
      '',
      '## 顺手反馈',
      '',
      '<!-- 遇到跑不通的地方，欢迎说明用的工具与卡点 -->',
      '',
    ].join('\n');
  }

  if (templateId === 'tool') {
    return [
      '---',
      `title: ${yamlTitle}`,
      'stage: give',
      'kind: tool',
      'status: draft',
      'tested_on: 任意 AI',
      'cost: 0 元',
      '---',
      '',
      `# ${title}`,
      '',
      '## 解决什么问题',
      '',
      '<!-- 这份资料或工具帮读者省下哪一步精力 -->',
      '',
      '## 最低条件',
      '',
      '<!-- 准备什么材料或环境就能开始，不绑死单一工具 -->',
      '',
      '## 怎么用',
      '',
      '1.',
      '2.',
      '',
      '## 配套提示词（可选）',
      '',
      '```prompt title="配合这份工具使用的提示词"',
      '<!-- 可直接复制给任意 AI 使用的配套提示词 -->',
      '```',
      '',
      '## 适用边界',
      '',
      '<!-- 哪些场景适合，哪些场景现在还做不到 -->',
      '',
    ].join('\n');
  }

  if (templateId === 'problem') {
    return [
      '---',
      `title: ${yamlTitle}`,
      'stage: co-create',
      'kind: problem',
      'status: draft',
      'tested_on: 任意 AI',
      '---',
      '',
      `# ${title}`,
      '',
      '## 我们要验证的问题',
      '',
      '<!-- 写清要验证真伪或寻找解法的真实问题 -->',
      '',
      '## 已经试过的路径',
      '',
      '<!-- 记录真实动手试过的步骤与观察结果 -->',
      '',
      '## 拿走就能复现的提示词',
      '',
      '```prompt title="复现或继续探索的提示词"',
      '<!-- 让后来者能一键接力验证的提示词 -->',
      '```',
      '',
      '## 还没解决的缺口',
      '',
      '<!-- 欢迎带着新试法回来补充 -->',
      '',
    ].join('\n');
  }

  return `---\ntitle: ${yamlTitle}\n---\n\n# ${title}\n\n`;
}

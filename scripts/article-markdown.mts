import {mapMarkdownProse} from '../src/knowledge/markdown-text.ts';

export function articleMarkdown(source: string, title: string, tasks: Record<string, string>) {
  const clean = mapMarkdownProse(source, prose => prose
    .replace(/^(?:import|export) .+\r?$/gm, '')
    .replace(/^<\/?(?:CopyPage|details)\b[^>]*>[ \t]*\r?$/gm, '')
    .replace(/^<summary>(.+)<\/summary>[ \t]*\r?$/gm, '### $1')
    .replace(/[ \t]*\{\/\*\s*#[^\s*]+\s*\*\/\}/g, '')
    .replace(/^<CopyPrompt name="([a-z-]+)" label="([^"]+)" \/>[ \t]*\r?$/gm,
      (_, key: string, label: string) => {
        if (!Object.hasOwn(tasks, key)) throw new Error(`文档 ${title} 引用了不存在的 Prompt ${key}`);
        let fence = '~~~';
        while (tasks[key].includes(fence)) fence += '~';
        return `### ${label}\n\n${fence}markdown\n${tasks[key].trim()}\n${fence}`;
      })
    .replace(/^<KnowledgeLinks entry="(log|recipe)" \/>[ \t]*\r?$/gm, '<!-- diybot-knowledge:$1 -->')
    .replace(/^<ReviewChecklist \/>[ \t]*\r?$/gm, () => tasks['review-checklist'].replace(/^# .+\r?\n/m, '').trim())
    .replace(/\n{3,}/g, '\n\n')).trim();
  const body = /^# |^[^\n]+\r?\n=+\s*(?:\r?\n|$)/.test(clean) ? clean : `# ${title}\n\n${clean}`;
  return `${body.trimEnd()}\n`;
}

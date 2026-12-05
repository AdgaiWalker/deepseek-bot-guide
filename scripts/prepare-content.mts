import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const content = new URL('content/', root);
const caseUrl = process.argv[2] ? new URL(process.argv[2], root) : new URL('first-case.md', content);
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

const slots = parseCase(await readFile(caseUrl, 'utf8'));
const template = await readFile(new URL('compare-sources.md', content), 'utf8');
const checklist = await readFile(new URL('review-checklist.md', content), 'utf8');
for (const key of slotNames) {
  if (template.split(`{{${key}}}`).length !== 2) throw new Error(`通用模板必须恰好包含一个占位符 ${key}`);
}
const example = template.replace(/\{\{(decision|constraints|sources)\}\}/g, (_, name: SlotName) => slots[name]);
if (/\{\{[\s\S]*?\}\}/.test(example)) throw new Error('首课派单仍含未替换的占位符');

const texts = {
  'first-assignment': example,
  'compare-sources': template.replace(/\{\{decision\}\}/g, '【填写要做的决定】')
    .replace(/\{\{constraints\}\}/g, '【填写会改变选择的条件】')
    .replace(/\{\{sources\}\}/g, '【粘贴资料链接或摘记，并给每份资料编号】'),
  'review-checklist': checklist,
  'review-handoff': await readFile(new URL('review-handoff.md', content), 'utf8'),
};
const docsDir = fileURLToPath(new URL('docs/', root));
const docFiles = (await readdir(docsDir, {recursive: true, withFileTypes: true}))
  .filter(file => file.isFile() && /\.mdx?$/.test(file.name))
  .map(file => relative(docsDir, join(file.parentPath, file.name)).split(sep).join('/'))
  .filter(file => file.split('/').every(part => !part.startsWith('_')) && !/\.test\.mdx?$/.test(file))
  .sort();
const docPages = Object.fromEntries(await Promise.all(docFiles.map(async file => {
  const name = file.replace(/\.mdx?$/, '');
  const source = await readFile(join(docsDir, file), 'utf8');
  const start = source.search(/^# /m);
  if (start < 0) throw new Error(`文档 ${name} 缺少文章标题`);

  const markdown = source.slice(start)
    .replace(/^<\/(?:CopyPage|details)>[ \t]*\r?$/gm, '')
    .replace(/^<details>[ \t]*\r?$/gm, '')
    .replace(/^<summary>(.+)<\/summary>[ \t]*\r?$/gm, '### $1')
    .replace(/[ \t]*\{\/\*\s*#[\w-]+\s*\*\/\}/g, '')
    .replace(/\]\(\/(?!\/)/g, '](https://goodloop.si/')
    .replace(/^<CopyPrompt name="([a-z-]+)" label="([^"]+)" \/>[ \t]*\r?$/gm,
      (_, key: string, label: string) => {
        if (!Object.hasOwn(texts, key)) throw new Error(`文档 ${name} 引用了不存在的 Prompt ${key}`);
        return `### ${label}\n\n~~~markdown\n${texts[key as keyof typeof texts].trim()}\n~~~`;
      })
    .replace(/^<KnowledgeLinks entry="(log|recipe)" \/>[ \t]*\r?$/gm, '<!-- diybot-knowledge:$1 -->')
    .replace(/^<ReviewChecklist \/>[ \t]*\r?$/gm, () => checklist.replace(/^# .+\r?\n/m, '').trim())
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  return [name, `${markdown}\n`];
})));

const publicDir = new URL('static/tasks/', root);
const generatedDir = new URL('src/generated/', root);
await Promise.all([mkdir(publicDir, { recursive: true }), mkdir(generatedDir, { recursive: true })]);
await Promise.all([
  ...Object.entries(texts).map(([name, text]) => writeFile(new URL(`${name}.md`, publicDir), text)),
  writeFile(new URL('tasks.json', generatedDir), `${JSON.stringify(texts, null, 2)}\n`),
  writeFile(new URL('doc-pages.json', generatedDir), `${JSON.stringify(docPages, null, 2)}\n`),
]);

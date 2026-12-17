import {forEachNonFencedLine, mapNonFencedLines} from '@stream-river/core';

/**
 * Milkdown Crepe Markdown 往返护栏、Frontmatter 拆分/合并与 MDX 壳层剥离工具：
 * - 复用 @stream-river/core 的 CommonMark 围栏状态机，彻底消除嵌套围栏误判
 * - 保护任务清单 `- [ ]` / `- [x]` 与裸 URL 不被 remark-stringify 误转义
 * - 拆分与回拼 YAML frontmatter，保留未在表单中展示的既有字段
 * - 自动剥离 .mdx 顶部壳层（import + <CopyPage>）与尾部系统区块，让作者只在画布写纯 Markdown
 */

const ESCAPED_TASK_ITEM_RE = /^(\s*[-*+]\s+)\\\[([ xX])\\?\](\s+)/;
const FRONTMATTER_RE = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;
const LEADING_H1_RE = /^#[ \t]+(.+?)[ \t]*(?:\n+|$)/;
const MDX_SIMPLE_SHELL_RE =
  /^((?:[ \t]*import\s+.+?\n)+\s*<CopyPage>\s*\n\s*#[ \t]+.+?[ \t]*\n\s*<\/CopyPage>[ \t]*\n?)/;

export function unescapeTaskListMarker(line: string): string {
  return line.replace(ESCAPED_TASK_ITEM_RE, '$1[$2]$3');
}

function unescapeBareUrlsOutsideInlineCode(line: string): string {
  const parts = line.split(/(`+[^`]*`+)/g);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]!.replace(
      /\bhttps?\\:\/\/[^\s<>)[\]"']+/g,
      (rawUrl: string) => rawUrl.replace(/\\([:._&~?=/-])/g, '$1'),
    );
  }
  return parts.join('');
}

export function normalizeMilkdownMarkdown(raw: string): string {
  return mapNonFencedLines(raw, line => unescapeBareUrlsOutsideInlineCode(unescapeTaskListMarker(line)));
}

export interface SplitFrontmatterResult {
  frontmatterBlock: string;
  frontmatterInner: string;
  body: string;
  fields: Record<string, string>;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return trimmed;
}

export function quoteYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '""';
  if (/[:#[\]{}&*!|>'"%@`]|^\s|\s$|^-/.test(trimmed)) {
    return JSON.stringify(trimmed);
  }
  return trimmed;
}

export function splitFrontmatter(raw: string): SplitFrontmatterResult {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const match = normalized.match(FRONTMATTER_RE);
  if (!match) {
    return {frontmatterBlock: '', frontmatterInner: '', body: normalized, fields: {}};
  }
  const frontmatterInner = match[1] ?? '';
  const frontmatterBlock = `---\n${frontmatterInner}\n---\n`;
  const body = normalized.slice(match[0].length).replace(/^\n+/, '');
  const fields: Record<string, string> = {};
  for (const line of frontmatterInner.split('\n')) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv?.[1]) {
      fields[kv[1]] = unquoteYamlScalar(kv[2] ?? '');
    }
  }
  return {frontmatterBlock, frontmatterInner, body, fields};
}

export function joinFrontmatter(frontmatterBlock: string, body: string): string {
  const cleanBody = body.replace(/\r\n?/g, '\n').replace(/^\n+/, '');
  if (!frontmatterBlock.trim()) {
    return cleanBody.endsWith('\n') || !cleanBody ? cleanBody : `${cleanBody}\n`;
  }
  const header = frontmatterBlock.endsWith('\n') ? frontmatterBlock : `${frontmatterBlock}\n`;
  if (!cleanBody) return header;
  return `${header}\n${cleanBody.endsWith('\n') ? cleanBody : `${cleanBody}\n`}`;
}

export function updateFrontmatterFields(
  raw: string,
  patch: Record<string, string | undefined>,
): string {
  const {frontmatterInner, body} = splitFrontmatter(raw);
  const existingLines = frontmatterInner ? frontmatterInner.split('\n') : [];
  const handled = new Set<string>();
  const nextLines: string[] = [];

  for (const line of existingLines) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv?.[1] || !(kv[1] in patch)) {
      nextLines.push(line);
      continue;
    }
    const key = kv[1];
    handled.add(key);
    const nextVal = patch[key]?.trim() ?? '';
    if (nextVal) {
      nextLines.push(`${key}: ${quoteYamlScalar(nextVal)}`);
    }
  }

  for (const [key, value] of Object.entries(patch)) {
    if (handled.has(key)) continue;
    const nextVal = value?.trim() ?? '';
    if (nextVal) {
      nextLines.push(`${key}: ${quoteYamlScalar(nextVal)}`);
    }
  }

  const nextBlock = nextLines.length > 0 ? `---\n${nextLines.join('\n')}\n---\n` : '';
  return joinFrontmatter(nextBlock, body);
}

function isMdxLine(line: string): boolean {
  return (
    /^\s*(?:import|export)\s+/.test(line) ||
    /<[A-Z][A-Za-z0-9]*(?:\s|\/?>)/.test(line) ||
    /\{\/\*[\s\S]*?\*\/\}/.test(line)
  );
}

function bodyContainsMdxSyntax(body: string): boolean {
  let found = false;
  forEachNonFencedLine(body, line => {
    if (isMdxLine(line)) {
      found = true;
      return false;
    }
  });
  return found;
}

/**
 * 在 .mdx 正文中找到首个非代码块内的系统组件/受保护锚点起始行，
 * 将其及后续内容作为系统托管尾部（suffix）保护起来。
 */
function splitTrailingMdxSystemBlock(body: string): {prose: string; suffix: string} {
  let splitIdx = -1;
  let allLines: string[] = [];
  forEachNonFencedLine(body, (line, idx, lines) => {
    allLines = lines;
    if (isMdxLine(line)) {
      splitIdx = idx;
      return false;
    }
  });
  if (splitIdx < 0) return {prose: body, suffix: ''};
  const prose = allLines.slice(0, splitIdx).join('\n').trimEnd();
  const suffix = allLines.slice(splitIdx).join('\n').replace(/^\n+/, '');
  return {prose, suffix};
}

export interface EditableDocumentParts {
  title: string;
  fields: Record<string, string>;
  hasFrontmatter: boolean;
  /** 可直接交由 Milkdown 所见即所得画布编辑的纯 Markdown 正文 */
  editorBody: string;
  /** 正文前方的系统壳层（frontmatter、顶部 # 标题，或 .mdx 的 import + <CopyPage>） */
  prefix: string;
  /** 正文后方的系统托管区块（如 <ContentLog />、受保护锚点、知识链接组件），保存时自动无损拼回 */
  suffix: string;
  /** 是否允许进入 Milkdown 所见即所得画布 */
  canUseWysiwyg: boolean;
}

export function splitEditableDocument(raw: string, ext: '.md' | '.mdx'): EditableDocumentParts {
  const {frontmatterBlock, body, fields} = splitFrontmatter(raw);
  const hasFrontmatter = Boolean(frontmatterBlock);

  if (ext === '.mdx') {
    const shellMatch = body.match(MDX_SIMPLE_SHELL_RE);
    if (shellMatch?.[1]) {
      const shell = shellMatch[1];
      const restBody = body.slice(shell.length).replace(/^\n+/, '');
      const h1InShell = shell.match(/^#[ \t]+(.+?)[ \t]*$/m)?.[1]?.trim() ?? '';
      const title = fields.title || h1InShell;
      const prefix = frontmatterBlock ? `${frontmatterBlock}\n${shell}` : shell;

      if (!bodyContainsMdxSyntax(restBody)) {
        return {title, fields, hasFrontmatter, editorBody: restBody, prefix, suffix: '', canUseWysiwyg: true};
      }
      const {prose, suffix} = splitTrailingMdxSystemBlock(restBody);
      return {title, fields, hasFrontmatter, editorBody: prose, prefix, suffix, canUseWysiwyg: true};
    }
    const h1 = body.match(/^#[ \t]+(.+?)[ \t]*$/m)?.[1]?.trim() ?? '';
    return {
      title: fields.title || h1,
      fields,
      hasFrontmatter,
      editorBody: body,
      prefix: frontmatterBlock,
      suffix: '',
      canUseWysiwyg: !bodyContainsMdxSyntax(body),
    };
  }

  // .md: 将首行 # H1 映射到顶部大标题输入框，避免画布里重复出现两遍标题
  const h1Match = body.match(LEADING_H1_RE);
  if (h1Match?.[1]) {
    const h1Title = h1Match[1].trim();
    const restBody = body.slice(h1Match[0].length);
    const title = fields.title || h1Title;
    const h1Prefix = `# ${title}\n\n`;
    const prefix = frontmatterBlock ? `${frontmatterBlock}\n${h1Prefix}` : h1Prefix;
    return {title, fields, hasFrontmatter, editorBody: restBody, prefix, suffix: '', canUseWysiwyg: true};
  }

  return {
    title: fields.title || '',
    fields,
    hasFrontmatter,
    editorBody: body,
    prefix: frontmatterBlock ? `${frontmatterBlock}\n` : '',
    suffix: '',
    canUseWysiwyg: true,
  };
}

export function reassembleEditableDocument(parts: EditableDocumentParts, nextEditorBody: string): string {
  const cleanBody = nextEditorBody.replace(/\r\n?/g, '\n').trim();
  const segments: string[] = [];
  if (parts.prefix.trim()) {
    segments.push(parts.prefix.replace(/\n+$/, ''));
  }
  if (cleanBody) {
    segments.push(cleanBody);
  }
  if (parts.suffix.trim()) {
    segments.push(parts.suffix.replace(/^\n+|\n+$/g, ''));
  }
  if (segments.length === 0) return '';
  return `${segments.join('\n\n')}\n`;
}

export function updateDocumentTitle(raw: string, ext: '.md' | '.mdx', nextTitle: string): string {
  const cleanTitle = nextTitle.replace(/[\r\n]+/g, ' ').trim();
  const displayTitle = cleanTitle || '未命名';
  let updated = raw;
  const {frontmatterBlock, body} = splitFrontmatter(raw);

  if (frontmatterBlock) {
    updated = updateFrontmatterFields(updated, {title: displayTitle});
  }

  const splitAfter = splitFrontmatter(updated);
  if (ext === '.mdx') {
    const shellMatch = splitAfter.body.match(MDX_SIMPLE_SHELL_RE);
    if (shellMatch?.[1]) {
      const nextShell = shellMatch[1].replace(/^#[ \t]+.+?[ \t]*$/m, () => `# ${displayTitle}`);
      return joinFrontmatter(splitAfter.frontmatterBlock, nextShell + splitAfter.body.slice(shellMatch[1].length));
    }
  } else if (LEADING_H1_RE.test(body)) {
    const nextBody = splitAfter.body.replace(LEADING_H1_RE, () => `# ${displayTitle}\n\n`);
    return joinFrontmatter(splitAfter.frontmatterBlock, nextBody);
  } else if (!frontmatterBlock) {
    return `# ${displayTitle}\n\n${splitAfter.body}`;
  }

  return updated;
}

/**
 * Milkdown Crepe Markdown 往返护栏与 Frontmatter 拆分/合并工具：
 * - 保护任务清单 `- [ ]` / `- [x]` 不被 remark-stringify 转义为 `- \[ \]`
 * - 保护裸 URL（如 https://goodloop.si）不被转义为 https\://
 * - 豁免围栏代码块（含 ```prompt title="..."）与行内反引号内的原始文本
 * - 拆分与回拼 YAML frontmatter，保留未在表单中展示的既有字段
 */

const FENCE_RE = /^(\s*)(`{3,}|~{3,})/;
const ESCAPED_TASK_ITEM_RE = /^(\s*[-*+]\s+)\\\[([ xX])\\?\](\s+)/;
const FRONTMATTER_RE = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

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

function mapNonFencedLines(raw: string, transform: (line: string) => string): string {
  const lf = raw.replace(/\r\n?/g, '\n');
  const lines = lf.split('\n');
  let activeFence: {char: string; len: number} | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const marker = fenceMatch[2]!;
      const char = marker[0]!;
      if (!activeFence) {
        activeFence = {char, len: marker.length};
      } else if (
        activeFence.char === char &&
        marker.length >= activeFence.len &&
        line.trim() === char.repeat(marker.length)
      ) {
        activeFence = null;
      }
      continue;
    }
    if (!activeFence) {
      lines[i] = transform(line);
    }
  }

  return lines
    .join('\n')
    .replace(/\n+$/, m => (m.length > 0 && lines.some(l => l.length > 0) ? '\n' : ''));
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

import {unified} from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';

/** 与 scripts/verify-site.mjs 强校验对齐的受保护公开锚点表 */
export const PROTECTED_ANCHORS: Readonly<Record<string, readonly string[]>> = {
  'first-task': ['#assign', '#review', '#tools', '#transfer'],
  install: ['#download', '#configure', '#verify'],
  advanced: ['#review-handoff'],
};

const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;

/**
 * 严格遵循 CommonMark 围栏配对律遍历所有非代码块行：
 * 只有同字符（` 或 ~）、长度 ≥ 开启长度且闭合行不含 info string 时才关闭当前围栏。
 */
export function forEachNonFencedLine(
  raw: string,
  visitor: (line: string, index: number, lines: string[]) => boolean | void,
): void {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  let activeFence: {char: string; len: number} | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.trimStart();
    if (!activeFence) {
      const m = line.match(FENCE_OPEN_RE);
      if (m?.[1]) {
        const marker = m[1];
        const char = marker[0]!;
        const rest = trimmed.slice(marker.length);
        // CommonMark: backtick info strings cannot contain backticks
        if (char !== '`' || !rest.includes('`')) {
          activeFence = {char, len: marker.length};
          continue;
        }
      }
      if (visitor(line, i, lines) === false) return;
    } else {
      const closeMatch = trimmed.match(new RegExp(`^(${activeFence.char}{${activeFence.len},})[ \\t]*$`));
      if (closeMatch) {
        activeFence = null;
      }
    }
  }
}

export function mapNonFencedLines(raw: string, transform: (line: string) => string): string {
  const lf = raw.replace(/\r\n?/g, '\n');
  const lines = lf.split('\n');
  forEachNonFencedLine(lf, (line, idx) => {
    lines[idx] = transform(line);
  });
  return lines
    .join('\n')
    .replace(/\n+$/, m => (m.length > 0 && lines.some(l => l.length > 0) ? '\n' : ''));
}

export interface MdxSyntaxError {
  line: number | null;
  column: number | null;
  message: string;
}

function collectMdxImportedIdentifiers(body: string): Set<string> {
  const imported = new Set<string>();
  const importRe = /^\s*import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]\s*;?/gm;
  for (const m of body.matchAll(importRe)) {
    const clause = (m[1] ?? '').trim();
    if (!clause) continue;
    const namedMatch = clause.match(/\{([\s\S]*?)\}/);
    if (namedMatch?.[1]) {
      for (const part of namedMatch[1].split(',')) {
        const cleaned = part.trim().replace(/^type\s+/, '');
        if (!cleaned) continue;
        const asMatch = cleaned.match(/^\w+\s+as\s+(\w+)$/);
        imported.add(asMatch?.[1] ?? cleaned);
      }
    }
    const withoutNamed = clause.replace(/\{[\s\S]*?\}/g, '').trim();
    for (const part of withoutNamed.split(',')) {
      const cleaned = part.trim().replace(/^type\s+/, '');
      if (!cleaned) continue;
      const nsMatch = cleaned.match(/^\*\s+as\s+(\w+)$/);
      if (nsMatch?.[1]) {
        imported.add(nsMatch[1]);
      } else if (/^[A-Za-z_$][\w$]*$/.test(cleaned)) {
        imported.add(cleaned);
      }
    }
  }
  return imported;
}

interface AstLikeNode {
  type?: string;
  name?: string | null;
  children?: AstLikeNode[];
  position?: {start?: {line?: number; column?: number}};
}

function findMissingJsxImports(tree: AstLikeNode, imported: Set<string>): MdxSyntaxError[] {
  const errors: MdxSyntaxError[] = [];
  const reported = new Set<string>();
  const walk = (node: AstLikeNode) => {
    if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && typeof node.name === 'string') {
      const rootName = node.name.split('.')[0] ?? '';
      if (/^[A-Z]/.test(rootName) && !imported.has(rootName) && !reported.has(rootName)) {
        reported.add(rootName);
        errors.push({
          line: typeof node.position?.start?.line === 'number' ? node.position.start.line : null,
          column: typeof node.position?.start?.column === 'number' ? node.position.start.column : null,
          message: `缺少组件导入：${rootName}（请保留顶部的 import ${rootName} 语句）`,
        });
      }
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) walk(child);
    }
  };
  walk(tree);
  return errors;
}

export function validateMdxSyntax(raw: string): {ok: boolean; errors: MdxSyntaxError[]} {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const body = normalized.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');
  try {
    const ast = unified().use(remarkParse).use(remarkMdx).parse(body) as unknown as AstLikeNode;
    const imported = collectMdxImportedIdentifiers(body);
    const missingImports = findMissingJsxImports(ast, imported);
    if (missingImports.length > 0) {
      return {ok: false, errors: missingImports};
    }
    return {ok: true, errors: []};
  } catch (err) {
    const e = err as {line?: number; column?: number; reason?: string; message?: string};
    return {
      ok: false,
      errors: [
        {
          line: typeof e.line === 'number' ? e.line : null,
          column: typeof e.column === 'number' ? e.column : null,
          message: e.reason || e.message || String(err),
        },
      ],
    };
  }
}

function stripFencedCode(markdown: string): string {
  const out: string[] = [];
  forEachNonFencedLine(markdown, line => {
    out.push(line);
  });
  return out.join('\n');
}

export function extractExplicitAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const outside = stripFencedCode(markdown);
  for (const m of outside.matchAll(/\{(?:\/\*\s*)?#([A-Za-z0-9_\-\u4e00-\u9fff]+)(?:\s*\*\/)?\}/g)) {
    if (m[1]) anchors.add(`#${m[1]}`);
  }
  return anchors;
}

export function checkProtectedAnchors(
  docId: string,
  nextMarkdown: string,
  extraRequiredAnchors: readonly string[] = [],
): {ok: boolean; required: string[]; missing: string[]} {
  const requiredSet = new Set<string>([
    ...(PROTECTED_ANCHORS[docId] ?? []),
    ...extraRequiredAnchors.map(a => (a.startsWith('#') ? a : `#${a}`)),
  ]);
  const required = [...requiredSet];
  if (required.length === 0) return {ok: true, required: [], missing: []};
  const present = extractExplicitAnchors(nextMarkdown);
  const missing = required.filter(anchor => !present.has(anchor));
  return {ok: missing.length === 0, required, missing};
}

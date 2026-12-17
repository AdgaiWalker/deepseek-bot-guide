import {unified} from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';

/** 与 scripts/verify-site.mjs 强校验对齐的受保护公开锚点表 */
export const PROTECTED_ANCHORS: Readonly<Record<string, readonly string[]>> = {
  'first-task': ['#assign', '#review', '#tools', '#transfer'],
  install: ['#download', '#configure', '#verify'],
  advanced: ['#review-handoff'],
  log: ['#team-agent-preset'],
  tools: ['#verify-agent-preset'],
};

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
    // Strip named block `{ a, b as c }`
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
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence = '';
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (!fence) {
      const m = trimmed.match(/^(`{3,}|~{3,})/);
      if (m) {
        fence = m[1]!;
        continue;
      }
      out.push(line);
    } else if (new RegExp(`^${fence[0]}{${fence.length},}[ \\t]*$`).test(trimmed)) {
      fence = '';
    }
  }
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

export interface DiffLine {
  type: 'unchanged' | 'added' | 'removed';
  text: string;
}

export interface SimpleLineDiff {
  addedCount: number;
  removedCount: number;
  lines: DiffLine[];
}

export function computeSimpleLineDiff(before: string, after: string): SimpleLineDiff {
  const a = before.replace(/\r\n?/g, '\n').split('\n');
  const b = after.replace(/\r\n?/g, '\n').split('\n');
  const m = a.length;
  const n = b.length;

  // Bounded LCS for normal docs; fallback to line-by-line for huge inputs
  if (m * n > 250_000) {
    const lines: DiffLine[] = [
      ...a.map(text => ({type: 'removed' as const, text})),
      ...b.map(text => ({type: 'added' as const, text})),
    ];
    return {addedCount: b.length, removedCount: a.length, lines};
  }

  const dp: number[][] = Array.from({length: m + 1}, () => Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let addedCount = 0;
  let removedCount = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({type: 'unchanged', text: a[i]!});
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      lines.push({type: 'removed', text: a[i]!});
      removedCount += 1;
      i += 1;
    } else {
      lines.push({type: 'added', text: b[j]!});
      addedCount += 1;
      j += 1;
    }
  }
  while (i < m) {
    lines.push({type: 'removed', text: a[i]!});
    removedCount += 1;
    i += 1;
  }
  while (j < n) {
    lines.push({type: 'added', text: b[j]!});
    addedCount += 1;
    j += 1;
  }
  return {addedCount, removedCount, lines};
}

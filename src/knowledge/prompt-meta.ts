export const DOC_STAGE_KEYS = ['give', 'grow', 'co-create'] as const;
export type DocStage = (typeof DOC_STAGE_KEYS)[number];

export const DOC_KIND_KEYS = ['prompt', 'tool', 'material', 'problem'] as const;
export type DocKind = (typeof DOC_KIND_KEYS)[number];

export const DOC_STATUS_KEYS = ['verified', 'draft', 'testing', 'archived'] as const;
export type DocStatus = (typeof DOC_STATUS_KEYS)[number];

export interface DocMeta {
  stage?: DocStage;
  kind?: DocKind;
  status?: DocStatus;
  testedOn?: string;
  cost?: string;
}

const STAGE_SET = new Set<string>(DOC_STAGE_KEYS);
const KIND_SET = new Set<string>(DOC_KIND_KEYS);
const STATUS_SET = new Set<string>(DOC_STATUS_KEYS);

function readShortString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) return undefined;
  return trimmed;
}

export function extractDocMeta(frontMatter: Record<string, unknown> | undefined | null): DocMeta | null {
  if (!frontMatter || typeof frontMatter !== 'object') return null;

  const meta: DocMeta = {};
  if (typeof frontMatter.stage === 'string' && STAGE_SET.has(frontMatter.stage.trim())) {
    meta.stage = frontMatter.stage.trim() as DocStage;
  }
  if (typeof frontMatter.kind === 'string' && KIND_SET.has(frontMatter.kind.trim())) {
    meta.kind = frontMatter.kind.trim() as DocKind;
  }
  if (typeof frontMatter.status === 'string' && STATUS_SET.has(frontMatter.status.trim())) {
    meta.status = frontMatter.status.trim() as DocStatus;
  }
  const testedOn = readShortString(frontMatter.tested_on);
  if (testedOn) meta.testedOn = testedOn;
  const cost = readShortString(frontMatter.cost);
  if (cost) meta.cost = cost;

  return Object.keys(meta).length > 0 ? meta : null;
}

export function isPromptFenceClassName(className: unknown): boolean {
  return typeof className === 'string' && /\blanguage-prompt\b/.test(className);
}

export function extractPromptTitle(input: {title?: unknown; metastring?: unknown}): string | null {
  if (typeof input.title === 'string' && input.title.trim()) {
    return input.title.trim();
  }
  if (typeof input.metastring === 'string') {
    const match = input.metastring.match(/title=(["'])(.*?)\1/);
    const captured = match?.[2]?.trim();
    if (captured) return captured;
  }
  return null;
}

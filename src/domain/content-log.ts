import {isValidIsoDate, type GoodloopTree} from './navigation.ts';
import {findStreamOriginForDoc, REGISTERED_STREAMS, type StreamIdentity} from './river.ts';

export interface ContentLogEntry {
  docId: string;
  title: string;
  href: string;
  /** YYYY-MM-DD display date (timezone-independent), or empty string if unavailable. */
  date: string;
  /** Full ISO date or timestamp used for deterministic ordering. */
  sortKey: string;
  groupId: string;
  groupTitle: string;
  summary: string;
  streamName?: string;
}

export interface ContentLogGroup {
  date: string;
  entries: ContentLogEntry[];
}

export interface ContentLogDocInput {
  id: string;
  title: string;
  href: string;
  date?: unknown;
  fallbackDate?: unknown;
  summary: string;
  draft?: boolean;
  unlisted?: boolean;
}

export interface BuildContentLogOptions {
  excludeDocIds?: readonly string[];
  streams?: readonly StreamIdentity[];
  groupTitles?: Readonly<Record<string, string>>;
}

export function normalizeLogDate(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return isValidIsoDate(trimmed) ? trimmed : undefined;
}

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/([。！？.!?])\s*(?:\[[^\]]+\]\((?:[^()\s]+|\([^)]*\))*\)(?:\s*·\s*)?)+$/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((?:[^()\s]+|\([^)]*\))*\)/g, '$1')
    .replace(/(`+)([\s\S]*?)\1/g, '$2')
    .replace(/(\*\*|__|~~)([\s\S]*?)\1/g, '$2')
    .replace(/(^|[\s([{"'「（])([*_])([^*\n_]+?)\2(?=[\s)\]},"'.!?;:，。！？；：]|$)/g, '$1$3')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\\[ \t]*$/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateSummary(text: string, maxLength = 96): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  const slice = chars.slice(0, maxLength).join('');
  const cjkEnd = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('！'), slice.lastIndexOf('？'));
  if (cjkEnd >= 18) return slice.slice(0, cjkEnd + 1);
  const latinMatch = /[.!?](?=\s|$)/.exec(slice.slice(24));
  if (latinMatch) {
    const end = 24 + latinMatch.index + 1;
    if (end <= maxLength) return slice.slice(0, end);
  }
  const head = chars.slice(0, maxLength - 1).join('').trimEnd();
  const lastSpace = head.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(head.length * 0.65) ? head.slice(0, lastSpace) : head;
  return `${cut.replace(/[,;:，；：、\-—]+$/, '')}…`;
}

/**
 * Extracts a concise, plain-text lead summary from article Markdown.
 * Prefers explicit frontmatter `description`, otherwise the first prose paragraph.
 */
export function extractArticleSummary(markdown: string, explicitDescription?: unknown): string {
  if (typeof explicitDescription === 'string' && explicitDescription.trim()) {
    return truncateSummary(cleanInlineMarkdown(explicitDescription));
  }
  const normalized = markdown
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');

  const lines = normalized.split('\n');
  let fence: {char: string; len: number} | null = null;
  let inComment = false;
  let paragraph: string[] = [];

  const flush = (): string | null => {
    if (!paragraph.length) return null;
    const cleaned = cleanInlineMarkdown(paragraph.join(' '));
    paragraph = [];
    if (!cleaned || /^https?:\/\/\S+$/.test(cleaned)) return null;
    return truncateSummary(cleaned);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (fence) {
      if (trimmed.startsWith(fence.char.repeat(fence.len)) && new RegExp(`^${fence.char}{${fence.len},}[ \\t]*$`).test(trimmed)) {
        fence = null;
      }
      continue;
    }
    const fenceOpen = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceOpen) {
      const done = flush();
      if (done) return done;
      fence = {char: fenceOpen[1]![0]!, len: fenceOpen[1]!.length};
      continue;
    }

    if (inComment) {
      if (trimmed.includes('-->')) inComment = false;
      continue;
    }
    if (trimmed.startsWith('<!--')) {
      const done = flush();
      if (done) return done;
      if (!trimmed.includes('-->')) inComment = true;
      continue;
    }

    if (!trimmed) {
      const done = flush();
      if (done) return done;
      continue;
    }

    // Skip Setext headings (text line followed by === or ---)
    const nextTrimmed = lines[i + 1]?.trim() ?? '';
    if (!paragraph.length && /^(?:={2,}|-{2,})$/.test(nextTrimmed)) {
      i += 1;
      continue;
    }

    const isBlockSyntax =
      /^#{1,6}(?:\s|$)/.test(trimmed) ||
      trimmed.startsWith('>') ||
      /^[-*+]\s+/.test(trimmed) ||
      /^\d+[.)]\s+/.test(trimmed) ||
      trimmed.startsWith('|') ||
      /^(?:[-*_]\s*){3,}$/.test(trimmed) ||
      /^(?:import|export)\s+/.test(trimmed) ||
      /^<\/?[A-Za-z]/.test(trimmed) ||
      /^!\[[^\]]*\]\([^)]*\)$/.test(trimmed);

    if (isBlockSyntax) {
      const done = flush();
      if (done) return done;
      continue;
    }

    paragraph.push(trimmed.replace(/\\+$/, '').trim());
  }

  return flush() ?? '';
}

interface TreeLogSlot {
  doc: string;
  addedAt?: string;
  groupId: string;
  groupTitle: string;
  slotIndex: number;
}

function collectTreeLogSlots(tree: GoodloopTree): TreeLogSlot[] {
  const slots: TreeLogSlot[] = [];
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const group of node.children) {
        for (const page of group.pages) {
          slots.push({
            doc: page.doc,
            addedAt: page.addedAt,
            groupId: group.id,
            groupTitle: group.title,
            slotIndex: slots.length,
          });
        }
      }
    } else if (node.pages) {
      for (const page of node.pages) {
        slots.push({
          doc: page.doc,
          addedAt: page.addedAt,
          groupId: node.id,
          groupTitle: node.title,
          slotIndex: slots.length,
        });
      }
    }
  }
  return slots;
}

function compareLogRecords(
  a: {entry: ContentLogEntry; slotIndex: number},
  b: {entry: ContentLogEntry; slotIndex: number},
): number {
  const aDated = Boolean(a.entry.date);
  const bDated = Boolean(b.entry.date);
  if (aDated !== bDated) return aDated ? -1 : 1;
  if (a.entry.date !== b.entry.date) return b.entry.date.localeCompare(a.entry.date);
  const aHasTime = a.entry.sortKey.length > 10;
  const bHasTime = b.entry.sortKey.length > 10;
  if (aHasTime && bHasTime) {
    const diff = Date.parse(b.entry.sortKey) - Date.parse(a.entry.sortKey);
    if (diff !== 0) return diff;
  } else if (aHasTime !== bHasTime) {
    return aHasTime ? -1 : 1;
  }
  if (b.slotIndex !== a.slotIndex) return b.slotIndex - a.slotIndex;
  return a.entry.docId.localeCompare(b.entry.docId);
}

/**
 * Projects all published articles in `goodloop-tree.json` (except excluded docs like `log`)
 * into a newest-first automatic content log.
 */
export function buildContentLog(
  tree: GoodloopTree,
  docs: readonly ContentLogDocInput[],
  options?: BuildContentLogOptions,
): ContentLogEntry[] {
  const excluded = new Set(options?.excludeDocIds ?? ['log']);
  const streams = options?.streams ?? REGISTERED_STREAMS;
  const groupTitles = options?.groupTitles ?? {};
  const docsById = new Map<string, ContentLogDocInput>();
  for (const doc of docs) {
    if (doc.draft || doc.unlisted || excluded.has(doc.id)) continue;
    docsById.set(doc.id, doc);
  }

  const ranked: Array<{entry: ContentLogEntry; slotIndex: number}> = [];
  for (const slot of collectTreeLogSlots(tree)) {
    if (excluded.has(slot.doc)) continue;
    const doc = docsById.get(slot.doc);
    if (!doc) continue;
    const sortKey =
      normalizeLogDate(doc.date) ??
      normalizeLogDate(slot.addedAt) ??
      normalizeLogDate(doc.fallbackDate) ??
      '';
    const date = sortKey ? sortKey.slice(0, 10) : '';
    const streamOrigin = findStreamOriginForDoc(tree, doc.id, streams);
    ranked.push({
      slotIndex: slot.slotIndex,
      entry: {
        docId: doc.id,
        title: doc.title,
        href: doc.href,
        date,
        sortKey,
        groupId: slot.groupId,
        groupTitle: groupTitles[slot.groupId] ?? slot.groupTitle,
        summary: doc.summary,
        ...(streamOrigin ? {streamName: streamOrigin.stream.name} : {}),
      },
    });
  }

  ranked.sort(compareLogRecords);
  return ranked.map(item => item.entry);
}

export function groupContentLogByDate(entries: readonly ContentLogEntry[]): ContentLogGroup[] {
  const groups: ContentLogGroup[] = [];
  for (const entry of entries) {
    const last = groups.at(-1);
    if (last && last.date === entry.date) {
      last.entries.push(entry);
    } else {
      groups.push({date: entry.date, entries: [entry]});
    }
  }
  return groups;
}

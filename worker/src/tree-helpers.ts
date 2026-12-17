import {
  extractTreePageSlots,
  type RiverConfluenceRef,
  type StreamContentFormat,
  type StreamManifest,
  type StreamsRegistry,
} from '@stream-river/core';
import type {GoodloopTree} from '../../src/domain/navigation.ts';

export type MutableTreePage = {
  doc: string;
  source?: string;
  sourcePublic?: boolean;
  sourceSha256?: string;
  addedAt?: string;
};

export function locatePageInTree(
  tree: GoodloopTree,
  docId: string,
): {groupId: string; list: MutableTreePage[]; index: number; page: MutableTreePage} | null {
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    if (node.pages) {
      const idx = node.pages.findIndex(p => p.doc === docId);
      if (idx >= 0) return {groupId: node.id, list: node.pages, index: idx, page: node.pages[idx]!};
    } else if (node.children) {
      for (const g of node.children) {
        const idx = g.pages.findIndex(p => p.doc === docId);
        if (idx >= 0) return {groupId: g.id, list: g.pages, index: idx, page: g.pages[idx]!};
      }
    }
  }
  return null;
}

export function appendPageToTreeGroup(tree: GoodloopTree, targetGroupId: string, entry: MutableTreePage): boolean {
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    if (node.id === targetGroupId && node.pages) {
      node.pages.push(entry);
      return true;
    }
    if (node.children) {
      const g = node.children.find(ch => ch.id === targetGroupId);
      if (g) {
        g.pages.push(entry);
        return true;
      }
    }
  }
  return false;
}

export function findPageSourceInTree(
  tree: GoodloopTree,
  docId: string,
): {source?: string; sourcePublic?: boolean} | null {
  const hit = locatePageInTree(tree, docId);
  return hit ? {source: hit.page.source, sourcePublic: hit.page.sourcePublic} : null;
}

export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return `sha256:${Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')}`;
}

export function nowIsoInShanghai(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+08:00`;
}

export async function normalizeStreamManifest(
  parsed: Record<string, unknown>,
  target: {id: string; name: string; manifestUrl: string},
): Promise<StreamManifest> {
  if (
    typeof parsed.version === 'string' &&
    parsed.version.startsWith('https://jsonfeed.org/version/') &&
    Array.isArray(parsed.items)
  ) {
    const origin = new URL(target.manifestUrl).origin;
    const feedItems = parsed.items as Array<Record<string, unknown>>;
    const items = await Promise.all(
      feedItems.map(async (raw, idx) => {
        const url = typeof raw.url === 'string' && raw.url.startsWith('http') ? raw.url : origin;
        const rawId = typeof raw.id === 'string' ? raw.id : url;
        const slugCandidate = rawId.replace(/\/+$/, '').split('/').pop() || `item-${idx + 1}`;
        const slug = slugCandidate.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || `item-${idx + 1}`;
        const contentText = typeof raw.content_text === 'string' ? raw.content_text : '';
        const contentHtml = typeof raw.content_html === 'string' ? raw.content_html : '';
        const body = contentText || contentHtml || (typeof raw.summary === 'string' ? raw.summary : '');
        const sha = await computeSha256Hex(body);
        const date =
          typeof raw.date_modified === 'string'
            ? raw.date_modified
            : typeof raw.date_published === 'string'
              ? raw.date_published
              : new Date().toISOString();
        return {
          slug,
          title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : slug,
          summary: typeof raw.summary === 'string' ? raw.summary : '',
          url,
          rawMdUrl: url,
          contentUrl: url,
          contentFormat: (contentText ? 'gfm' : 'html') as StreamContentFormat,
          contentSha256: sha,
          sha256: sha,
          lang: typeof raw.language === 'string' ? raw.language : 'zh-CN',
          date,
          updated: date,
          tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
          citable: true,
        };
      }),
    );
    return {
      contract: 'stream-river/v1',
      role: 'stream',
      stream: {
        id: target.id,
        name: (typeof parsed.title === 'string' && parsed.title.trim()) || target.name,
        origin,
        manifestUrl: target.manifestUrl,
        postUrlTemplate: `${origin}/posts/{slug}`,
        defaultFormat: 'html',
      },
      items,
    };
  }
  return parsed as unknown as StreamManifest;
}

export function buildConfluenceRefs(tree: GoodloopTree, streams: StreamsRegistry): RiverConfluenceRef[] {
  const byId = new Map(streams.streams.map(s => [s.id, s]));
  const refs: RiverConfluenceRef[] = [];
  for (const slot of extractTreePageSlots(tree)) {
    if (!slot.source || !slot.source.includes(':')) continue;
    const idx = slot.source.indexOf(':');
    const streamId = slot.source.slice(0, idx);
    const slug = slot.source.slice(idx + 1);
    const stream = byId.get(streamId);
    const sourceUrl =
      stream && slot.sourcePublic !== false ? stream.postUrlTemplate.replace('{slug}', slug) : null;
    refs.push({doc: slot.doc, streamId, slug, sourceUrl});
  }
  return refs;
}

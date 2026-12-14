import type {StreamArticleItem, StreamIdentity, StreamManifest} from './types.ts';

export interface TreePageSlot {
  doc: string;
  groupId: string;
  groupTitle: string;
  source?: string;
  sourcePublic?: boolean;
  sourceSha256?: string;
}

export interface StreamDriftUpdatedItem {
  doc: string;
  groupId: string;
  groupTitle: string;
  item: StreamArticleItem;
  previousSha256: string | null;
  remoteSha256: string;
}

export interface StreamDriftWithdrawnItem {
  doc: string;
  groupId: string;
  groupTitle: string;
  source: string;
  slug: string;
}

export interface StreamDriftReport {
  streamId: string;
  streamName: string;
  totalRemoteItems: number;
  newItems: StreamArticleItem[];
  updatedItems: StreamDriftUpdatedItem[];
  withdrawnItems: StreamDriftWithdrawnItem[];
}

export function extractTreePageSlots(tree: {
  children: Array<{
    id: string;
    title: string;
    kind: string;
    children?: Array<{id: string; title: string; pages: Array<{doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string}>}>;
    pages?: Array<{doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string}>;
  }>;
}): TreePageSlot[] {
  const slots: TreePageSlot[] = [];
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const g of node.children) {
        for (const p of g.pages) {
          slots.push({...p, groupId: g.id, groupTitle: g.title});
        }
      }
    } else if (node.pages) {
      for (const p of node.pages) {
        slots.push({...p, groupId: node.id, groupTitle: node.title});
      }
    }
  }
  return slots;
}

/**
 * 比对上游水流清单与大河目录树，输出三类主权事件：新增待审、SHA-256 变更待审 Diff、上游已撤回待移出。
 */
export function analyzeStreamDrift(input: {
  stream: Pick<StreamIdentity, 'id' | 'name'>;
  manifest: StreamManifest;
  slots: readonly TreePageSlot[];
  storedShaByDoc?: ReadonlyMap<string, string>;
}): StreamDriftReport {
  const remoteItems = input.manifest.items ?? [];
  const remoteBySlug = new Map(remoteItems.map(item => [item.slug, item]));
  const prefix = `${input.stream.id}:`;

  const ingestedBySlug = new Map<string, TreePageSlot>();
  const withdrawnItems: StreamDriftWithdrawnItem[] = [];

  for (const slot of input.slots) {
    if (!slot.source?.startsWith(prefix)) continue;
    const slug = slot.source.slice(prefix.length);
    ingestedBySlug.set(slug, slot);
    if (slot.sourcePublic !== false && !remoteBySlug.has(slug)) {
      withdrawnItems.push({
        doc: slot.doc,
        groupId: slot.groupId,
        groupTitle: slot.groupTitle,
        source: slot.source,
        slug,
      });
    }
  }

  const newItems: StreamArticleItem[] = [];
  const updatedItems: StreamDriftUpdatedItem[] = [];

  for (const item of remoteItems) {
    const existing = ingestedBySlug.get(item.slug);
    if (!existing) {
      newItems.push(item);
      continue;
    }
    const remoteSha256 = item.contentSha256 ?? item.sha256;
    const previousSha256 = existing.sourceSha256 ?? input.storedShaByDoc?.get(existing.doc) ?? null;
    if (previousSha256 && previousSha256 !== remoteSha256) {
      updatedItems.push({
        doc: existing.doc,
        groupId: existing.groupId,
        groupTitle: existing.groupTitle,
        item,
        previousSha256,
        remoteSha256,
      });
    }
  }

  return {
    streamId: input.stream.id,
    streamName: input.stream.name,
    totalRemoteItems: remoteItems.length,
    newItems,
    updatedItems,
    withdrawnItems,
  };
}

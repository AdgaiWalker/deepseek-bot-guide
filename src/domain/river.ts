/**
 * Stream–River 生态共同契约（stream-river/v1）：
 * 个人博客是水流（Stream，如 Walker · iwalk.pro 及未来其他支流），Goodloop 是汇聚大河（River）。
 * 纯领域模块：零 IO、零框架依赖，严格遵守 architecture.test.mts 模块边界。
 */
import {docBase, streamSourcePattern, type GoodloopTree} from './navigation.ts';

export const STREAM_RIVER_CONTRACT_VERSION = 'stream-river/v1' as const;
export const RIVER_MANIFEST_PATH = '.well-known/river.json' as const;
export const GOODLOOP_RIVER_ID = 'goodloop' as const;
export const GOODLOOP_RIVER_NAME = 'Goodloop' as const;
export const GOODLOOP_RIVER_ORIGIN = 'https://goodloop.si' as const;

export interface StreamIdentity {
  id: string;
  name: string;
  origin: string;
  manifestUrl: string;
  postUrlTemplate: string;
  feedUrl?: string;
  llmsUrl?: string;
}

export interface RiverIdentity {
  id: string;
  name: string;
  origin: string;
  manifestUrl: string;
  docBase: string;
  llmsUrl: string;
}

export interface RiverConfluence {
  doc: string;
  title: string;
  url: string;
  groupId: string;
  groupTitle: string;
  groupPath: string[];
  source: string;
  streamId: string;
  slug: string;
  sourceUrl: string | null;
}

export interface RiverManifest {
  contract: typeof STREAM_RIVER_CONTRACT_VERSION;
  role: 'river';
  river: RiverIdentity;
  streams: StreamIdentity[];
  confluences: RiverConfluence[];
}

export interface ParsedStreamSource {
  streamId: string;
  slug: string;
}

export interface DocStreamOrigin {
  doc: string;
  source: string;
  streamId: string;
  slug: string;
  stream: StreamIdentity;
  sourceUrl: string;
}

/** 已登记汇入 Goodloop 大河的水流（未来新增其他博客支流只需追加一条）。 */
export const REGISTERED_STREAMS: readonly StreamIdentity[] = [
  {
    id: 'iwalk',
    name: 'Walker · Dora',
    origin: 'https://www.iwalk.pro',
    manifestUrl: 'https://www.iwalk.pro/.well-known/river.json',
    postUrlTemplate: 'https://www.iwalk.pro/posts/{slug}',
    feedUrl: 'https://www.iwalk.pro/feed.json',
    llmsUrl: 'https://www.iwalk.pro/llms.txt',
  },
];

export function parseStreamSource(source?: string | null): ParsedStreamSource | null {
  if (typeof source !== 'string') return null;
  const trimmed = source.trim();
  if (!streamSourcePattern.test(trimmed)) return null;
  const colonIdx = trimmed.indexOf(':');
  return {
    streamId: trimmed.slice(0, colonIdx),
    slug: trimmed.slice(colonIdx + 1),
  };
}

export function buildStreamPostUrl(
  stream: Pick<StreamIdentity, 'origin' | 'postUrlTemplate'>,
  slug: string,
): string {
  const encoded = slug.split('/').map(encodeURIComponent).join('/');
  if (stream.postUrlTemplate.includes('{slug}')) {
    return stream.postUrlTemplate.replace('{slug}', encoded);
  }
  return `${stream.origin.replace(/\/+$/, '')}/posts/${encoded}`;
}

export function findStreamById(
  streamId: string,
  streams: readonly StreamIdentity[] = REGISTERED_STREAMS,
): StreamIdentity | null {
  return streams.find(item => item.id === streamId) ?? null;
}

interface TreeDocSlot {
  doc: string;
  source?: string;
  groupId: string;
  groupTitle: string;
  groupPath: string[];
}

function listTreeDocSlots(tree: GoodloopTree): TreeDocSlot[] {
  const slots: TreeDocSlot[] = [];
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const group of node.children) {
        for (const page of group.pages) {
          slots.push({
            doc: page.doc,
            source: page.source,
            groupId: group.id,
            groupTitle: group.title,
            groupPath: [node.title, group.title],
          });
        }
      }
    } else if (node.pages) {
      for (const page of node.pages) {
        slots.push({
          doc: page.doc,
          source: page.source,
          groupId: node.id,
          groupTitle: node.title,
          groupPath: [node.title],
        });
      }
    }
  }
  return slots;
}

export function findStreamOriginForDoc(
  tree: GoodloopTree,
  docId: string | undefined,
  streams: readonly StreamIdentity[] = REGISTERED_STREAMS,
): DocStreamOrigin | null {
  if (!docId) return null;
  const slot = listTreeDocSlots(tree).find(entry => entry.doc === docId);
  const parsed = parseStreamSource(slot?.source);
  if (!slot?.source || !parsed) return null;
  const stream = findStreamById(parsed.streamId, streams);
  if (!stream) return null;
  return {
    doc: slot.doc,
    source: slot.source,
    streamId: parsed.streamId,
    slug: parsed.slug,
    stream,
    sourceUrl: buildStreamPostUrl(stream, parsed.slug),
  };
}

/** 确定性地由 goodloop-tree.json 与已发布标题投影出大河公开清单（/.well-known/river.json）。 */
export function buildRiverManifest(
  tree: GoodloopTree,
  titlesByDoc: ReadonlyMap<string, string>,
  origin: string = GOODLOOP_RIVER_ORIGIN,
  streams: readonly StreamIdentity[] = REGISTERED_STREAMS,
): RiverManifest {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const confluences: RiverConfluence[] = [];
  for (const slot of listTreeDocSlots(tree)) {
    const parsed = parseStreamSource(slot.source);
    if (!slot.source || !parsed) continue;
    const stream = findStreamById(parsed.streamId, streams);
    const encodedDoc = slot.doc.split('/').map(encodeURIComponent).join('/');
    confluences.push({
      doc: slot.doc,
      title: titlesByDoc.get(slot.doc) ?? slot.doc,
      url: `${cleanOrigin}/${docBase}/${encodedDoc}`,
      groupId: slot.groupId,
      groupTitle: slot.groupTitle,
      groupPath: slot.groupPath,
      source: slot.source,
      streamId: parsed.streamId,
      slug: parsed.slug,
      sourceUrl: stream ? buildStreamPostUrl(stream, parsed.slug) : null,
    });
  }
  return {
    contract: STREAM_RIVER_CONTRACT_VERSION,
    role: 'river',
    river: {
      id: GOODLOOP_RIVER_ID,
      name: GOODLOOP_RIVER_NAME,
      origin: cleanOrigin,
      manifestUrl: `${cleanOrigin}/${RIVER_MANIFEST_PATH}`,
      docBase,
      llmsUrl: `${cleanOrigin}/llms.txt`,
    },
    streams: streams.map(s => ({...s})),
    confluences,
  };
}

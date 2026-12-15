/**
 * Stream–River 生态共同契约（stream-river/v1）：
 * 个人博客是水流（Stream，如 Walker · iwalk.pro 及未来其他支流），Goodloop 是汇聚大河（River）。
 * 纯领域模块：零 IO、零框架依赖，严格遵守 architecture.test.mts 模块边界。
 */
import * as v from 'valibot';
import {docBase, streamSourcePattern, type GoodloopTree} from './navigation.ts';

export const STREAM_RIVER_CONTRACT_VERSION = 'stream-river/v1' as const;
export const RIVER_MANIFEST_PATH = '.well-known/river.json' as const;
export const GOODLOOP_RIVER_ID = 'goodloop' as const;
export const GOODLOOP_RIVER_NAME = 'Goodloop' as const;
export const GOODLOOP_RIVER_ORIGIN = 'https://goodloop.si' as const;
export const GOODLOOP_STUDIO_ORIGIN = 'https://studio.goodloop.si' as const;

export type StreamContentFormat = 'portable-markdown/v1' | 'gfm' | 'html';

export interface StreamIdentity {
  id: string;
  name: string;
  origin: string;
  manifestUrl: string;
  postUrlTemplate: string;
  feedUrl?: string;
  llmsUrl?: string;
  defaultFormat?: StreamContentFormat;
  trustLevel?: 'reviewed' | 'trusted';
  addedAt?: string;
}

export interface StreamsRegistry {
  version: 1;
  streams: StreamIdentity[];
  ignoredSources?: string[];
}

export interface RiverLocaleMeta {
  docBaseUrl: string;
  groupTitles?: Record<string, string>;
}

export interface RiverIdentity {
  id: string;
  name: string;
  origin: string;
  manifestUrl: string;
  docBase: string;
  llmsUrl: string;
  studioUrl?: string;
  embedUrl?: string;
  locales?: Record<string, RiverLocaleMeta>;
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
  sourcePublic: boolean;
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
  sourcePublic: boolean;
  sourceUrl: string | null;
  attributionUrl: string;
}

/** 已登记汇入 Goodloop 大河的默认水流（数据真相源为 content/streams.json，此处为纯领域兜底）。 */
export const REGISTERED_STREAMS: readonly StreamIdentity[] = [
  {
    id: 'iwalk',
    name: 'Walker · Dora',
    origin: 'https://www.iwalk.pro',
    manifestUrl: 'https://www.iwalk.pro/.well-known/river.json',
    postUrlTemplate: 'https://www.iwalk.pro/posts/{slug}',
    feedUrl: 'https://www.iwalk.pro/feed.json',
    llmsUrl: 'https://www.iwalk.pro/llms.txt',
    defaultFormat: 'portable-markdown/v1',
    trustLevel: 'reviewed',
    addedAt: '2026-12-14',
  },
];

const httpsUrlSchema = v.pipe(v.string(), v.url(), v.regex(/^https:\/\//));
const streamIdentitySchema = v.object({
  id: v.pipe(v.string(), v.regex(/^[a-z][a-z0-9-]{1,31}$/)),
  name: v.pipe(v.string(), v.nonEmpty()),
  origin: httpsUrlSchema,
  manifestUrl: httpsUrlSchema,
  postUrlTemplate: httpsUrlSchema,
  feedUrl: v.optional(httpsUrlSchema),
  llmsUrl: v.optional(httpsUrlSchema),
  defaultFormat: v.optional(v.picklist(['portable-markdown/v1', 'gfm', 'html'])),
  trustLevel: v.optional(v.picklist(['reviewed', 'trusted'])),
  addedAt: v.optional(v.pipe(v.string(), v.nonEmpty())),
});
const streamsRegistrySchema = v.object({
  version: v.literal(1),
  streams: v.array(streamIdentitySchema),
  ignoredSources: v.optional(v.array(v.pipe(v.string(), v.regex(streamSourcePattern)))),
});

export function validateStreamsRegistry(
  input: unknown,
): {ok: true; registry: StreamsRegistry; errors: string[]} | {ok: false; registry?: undefined; errors: string[]} {
  const res = v.safeParse(streamsRegistrySchema, input);
  if (!res.success) {
    return {ok: false, errors: res.issues.map(i => `${v.getDotPath(i)}: ${i.message}`)};
  }
  const seen = new Set<string>();
  const errors: string[] = [];
  for (const s of res.output.streams) {
    if (seen.has(s.id)) errors.push(`存在重复水流 id：${s.id}`);
    seen.add(s.id);
  }
  if (errors.length) return {ok: false, errors};
  return {ok: true, registry: res.output, errors: []};
}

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
  sourcePublic?: boolean;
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
            sourcePublic: page.sourcePublic,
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
          sourcePublic: page.sourcePublic,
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
  const sourcePublic = slot.sourcePublic !== false;
  const sourceUrl = sourcePublic ? buildStreamPostUrl(stream, parsed.slug) : null;
  return {
    doc: slot.doc,
    source: slot.source,
    streamId: parsed.streamId,
    slug: parsed.slug,
    stream,
    sourcePublic,
    sourceUrl,
    attributionUrl: sourceUrl ?? stream.origin,
  };
}

type AttributionFormatter = {
  publicNote: (origin: DocStreamOrigin) => string;
  privateNote: (origin: DocStreamOrigin) => string;
};

const ATTRIBUTION_COPY: Record<string, AttributionFormatter> = {
  'zh-Hans': {
    publicNote: o => `> 来源：[${o.stream.name}](${o.sourceUrl})（水流 \`${o.source}\`）`,
    privateNote: o => `> 来源：[${o.stream.name}](${o.stream.origin})（非公开源稿，授权汇入本手册）`,
  },
  'zh-Hant': {
    publicNote: o => `> 來源：[${o.stream.name}](${o.sourceUrl})（水流 \`${o.source}\`）`,
    privateNote: o => `> 來源：[${o.stream.name}](${o.stream.origin})（非公開源稿，授權匯入本手冊）`,
  },
  en: {
    publicNote: o => `> Source: [${o.stream.name}](${o.sourceUrl}) (stream \`${o.source}\`)`,
    privateNote: o => `> Source: [${o.stream.name}](${o.stream.origin}) (unpublished draft shared with this handbook)`,
  },
  ja: {
    publicNote: o => `> 出典：[${o.stream.name}](${o.sourceUrl})（ストリーム \`${o.source}\`）`,
    privateNote: o => `> 出典：[${o.stream.name}](${o.stream.origin})（非公開原稿・本ハンドブック向けに共有）`,
  },
  ko: {
    publicNote: o => `> 출처: [${o.stream.name}](${o.sourceUrl}) (스트림 \`${o.source}\`)`,
    privateNote: o => `> 출처: [${o.stream.name}](${o.stream.origin}) (비공개 초안, 이 핸드북에 공유됨)`,
  },
  es: {
    publicNote: o => `> Fuente: [${o.stream.name}](${o.sourceUrl}) (corriente \`${o.source}\`)`,
    privateNote: o => `> Fuente: [${o.stream.name}](${o.stream.origin}) (borrador no publicado compartido con este manual)`,
  },
  'pt-BR': {
    publicNote: o => `> Fonte: [${o.stream.name}](${o.sourceUrl}) (fonte \`${o.source}\`)`,
    privateNote: o => `> Fonte: [${o.stream.name}](${o.stream.origin}) (rascunho não publicado compartilhado com este manual)`,
  },
};

const EXISTING_ATTRIBUTION_RE = /^> (?:来源：|來源：|Source: |出典：|출처: |Fuente: |Fonte: )/m;

/** 为水流汇入文档的 Markdown 原文注入主权署名（供 CopyPage 与 AI 读取的 articles/*.md 共用，按语言本地化、幂等且不改原生页）。 */
export function attachStreamAttributionMarkdown(
  markdown: string,
  origin: DocStreamOrigin | null,
  locale = 'zh-Hans',
): string {
  if (!origin) return markdown;
  const formatter = ATTRIBUTION_COPY[locale] ?? ATTRIBUTION_COPY.en!;
  const note = origin.sourceUrl ? formatter.publicNote(origin) : formatter.privateNote(origin);
  const normalized = markdown.replace(/\r\n?/g, '\n');
  if (normalized.includes(note) || EXISTING_ATTRIBUTION_RE.test(normalized)) return markdown;
  const h1Match = normalized.match(/^#[ \t]+[^\n]+\n/);
  if (h1Match) {
    const head = h1Match[0];
    const rest = normalized.slice(head.length).replace(/^\n+/, '');
    return rest ? `${head}\n${note}\n\n${rest}` : `${head}\n${note}\n`;
  }
  return `${note}\n\n${normalized}`;
}

/** 确定性地由 goodloop-tree.json 与已发布标题投影出大河公开清单（/.well-known/river.json）。 */
export function buildRiverManifest(
  tree: GoodloopTree,
  titlesByDoc: ReadonlyMap<string, string>,
  origin: string = GOODLOOP_RIVER_ORIGIN,
  streams: readonly StreamIdentity[] = REGISTERED_STREAMS,
  options?: {
    studioUrl?: string;
    embedUrl?: string;
    locales?: Record<string, RiverLocaleMeta>;
  },
): RiverManifest {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const confluences: RiverConfluence[] = [];
  for (const slot of listTreeDocSlots(tree)) {
    const parsed = parseStreamSource(slot.source);
    if (!slot.source || !parsed) continue;
    const stream = findStreamById(parsed.streamId, streams);
    const sourcePublic = slot.sourcePublic !== false;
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
      sourcePublic,
      sourceUrl: stream && sourcePublic ? buildStreamPostUrl(stream, parsed.slug) : null,
    });
  }
  const defaultStudio = cleanOrigin === GOODLOOP_RIVER_ORIGIN ? GOODLOOP_STUDIO_ORIGIN : undefined;
  const studioUrl = options?.studioUrl ?? defaultStudio;
  const embedUrl = options?.embedUrl ?? (studioUrl ? `${studioUrl.replace(/\/+$/, '')}/embed` : undefined);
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
      ...(studioUrl ? {studioUrl} : {}),
      ...(embedUrl ? {embedUrl} : {}),
      ...(options?.locales && Object.keys(options.locales).length ? {locales: options.locales} : {}),
    },
    streams: streams.map(s => ({...s})),
    confluences,
  };
}

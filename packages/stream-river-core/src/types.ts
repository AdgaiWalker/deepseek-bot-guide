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

export interface StreamArticleTranslation {
  locale?: string;
  htmlLang?: string;
  title?: string;
  summary?: string;
  url: string;
  rawMdUrl?: string;
  contentUrl?: string;
  sha256?: string;
  updated?: string;
}

export interface StreamArticleItem {
  slug: string;
  title: string;
  summary: string;
  url: string;
  rawMdUrl: string;
  contentFormat?: StreamContentFormat;
  contentUrl?: string;
  contentSha256?: string;
  sha256: string;
  lang: string;
  date: string;
  updated: string;
  tags: string[];
  citable: boolean;
  translations?: StreamArticleTranslation[] | Record<string, StreamArticleTranslation>;
}

export interface StreamManifest {
  contract: 'stream-river/v1';
  role: 'stream';
  stream: StreamIdentity;
  river?: {
    id: string;
    name: string;
    origin: string;
    manifestUrl: string;
    docBase?: string;
    llmsUrl?: string;
  };
  items?: StreamArticleItem[];
  updatedAt?: string;
}

export interface RiverConfluenceRef {
  doc: string;
  sourceUrl: string | null;
  streamId: string;
  slug: string;
}

export interface CompileStreamInput {
  title: string;
  rawContent: string;
  format?: StreamContentFormat;
  streamOrigin: string;
  docBase?: string;
  riverConfluences?: readonly RiverConfluenceRef[];
}

export interface CompileStreamStats {
  demotedHeadings: number;
  rewrittenCrossRiverLinks: number;
  convertedVideos: number;
  unresolvedLinks: number;
}

export interface CompileStreamResult {
  title: string;
  markdown: string;
  body: string;
  warnings: string[];
  stats: CompileStreamStats;
}

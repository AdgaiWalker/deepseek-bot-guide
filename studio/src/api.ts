import type {StreamArticleItem, StreamsRegistry} from '@stream-river/core';

const SESSION_KEY = 'goodloop_studio_session_jwe';

export function resolveApiBase(): string {
  const fromQuery =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('api')?.trim() : '';
  const fromEnv = (import.meta as {env?: Record<string, string | undefined>}).env?.VITE_STUDIO_API_BASE?.trim();
  const base = fromQuery || fromEnv || '';
  return base.replace(/\/+$/, '');
}

export function getStoredSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) || window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(SESSION_KEY, token);
      window.localStorage.setItem(SESSION_KEY, token);
    } else {
      window.sessionStorage.removeItem(SESSION_KEY);
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export type StudioAccessMode = 'owner_only' | 'collaborators';

export interface StudioUser {
  login: string;
  avatarUrl: string;
  canPush: boolean;
  isOwner?: boolean;
  accessMode?: StudioAccessMode;
  accessUpdatedAt?: string | null;
  repo: string;
  branch: string;
}

export interface StudioTreeNode {
  id: string;
  title: string;
  kind: 'home' | 'page' | 'section' | 'group' | 'external';
  route?: string;
  href?: string;
  children?: Array<{
    id: string;
    title: string;
    kind: 'group';
    pages: Array<{doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string; addedAt?: string}>;
  }>;
  pages?: Array<{doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string; addedAt?: string}>;
}

export interface StudioRepoState {
  headSha: string;
  tree: {id: string; parentId: null; children: StudioTreeNode[]};
  streams: StreamsRegistry;
  docs: Array<{docId: string; ext: '.md' | '.mdx'; title: string; hasMdxComponents: boolean}>;
  protectedAnchors: Record<string, string[]>;
  recentRuns: Array<{
    id: string;
    name: string;
    displayTitle?: string;
    headSha?: string;
    status: string;
    conclusion: string | null;
    htmlUrl: string;
    createdAt: string;
  }>;
}

export interface StudioDocDetail {
  docId: string;
  ext: '.md' | '.mdx';
  raw: string;
  sha: string;
  source: string | null;
  sourcePublic: boolean;
  hasMdxComponents: boolean;
  protectedAnchors: string[];
}

export interface StreamsScanResponse {
  streams: StreamsRegistry['streams'];
  newItems: Array<{streamId: string; streamName: string; item: StreamArticleItem}>;
  updatedItems: Array<{
    streamId: string;
    streamName: string;
    update: {doc: string; groupId: string; groupTitle: string; item: StreamArticleItem; previousSha256: string | null; remoteSha256: string};
  }>;
  withdrawnItems: Array<{
    streamId: string;
    streamName: string;
    withdrawn: {doc: string; groupId: string; groupTitle: string; source: string; slug: string};
  }>;
  errors: Array<{manifestUrl: string; error: string}>;
}

export interface MutateResponse {
  mode: 'commit' | 'pr';
  commitSha?: string;
  prUrl?: string;
  groupId?: string;
  checksUrl: string;
  compiled?: {title: string; warnings: string[]; stats: Record<string, number>};
}

export interface TelemetrySummary {
  days: number;
  totals: {
    page_view: number;
    copy_prompt: number;
    search_zero_hit: number;
    helpful: number;
    broken: number;
  };
  topPages: Array<{key: string; count: number}>;
  topPrompts: Array<{key: string; count: number}>;
  topZeroHits: Array<{key: string; count: number}>;
  pageFeedback: Array<{path: string; helpful: number; broken: number}>;
}

export class StudioApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly headSha?: string;

  constructor(message: string, opts: {status: number; code?: string; headSha?: string}) {
    super(message);
    this.name = 'StudioApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.headSha = opts.headSha;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredSessionToken();
  const base = resolveApiBase();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(init?.body ? {'Content-Type': 'application/json'} : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as {message?: string; code?: string; headSha?: string};
  if (!res.ok) {
    throw new StudioApiError(data.message || data.code || `HTTP ${res.status}`, {
      status: res.status,
      code: data.code,
      headSha: data.headSha,
    });
  }
  return data as T;
}

export const studioApi = {
  me: () => apiFetch<StudioUser>('/api/auth/me'),
  setAccessPolicy: (mode: StudioAccessMode) =>
    apiFetch<{mode: StudioAccessMode; updatedAt: string | null; updatedBy: string | null}>(
      '/api/admin/access-policy',
      {
        method: 'POST',
        body: JSON.stringify({mode}),
      },
    ),
  pollAuthHandshake: (handshake: string) =>
    apiFetch<{status: 'pending' | 'ready' | 'denied'; token?: string; message?: string}>(
      `/api/auth/poll?handshake=${encodeURIComponent(handshake)}`,
    ),
  logout: () => apiFetch<void>('/api/auth/logout', {method: 'POST'}),
  getState: () => apiFetch<StudioRepoState>('/api/repo/state'),
  getDoc: (docId: string, ext?: '.md' | '.mdx') =>
    apiFetch<StudioDocDetail>(
      `/api/repo/doc/${encodeURIComponent(docId)}${ext ? `?ext=${encodeURIComponent(ext)}` : ''}`,
    ),
  scanStreams: (manifestUrls?: string[]) =>
    apiFetch<StreamsScanResponse>('/api/streams/scan', {
      method: 'POST',
      body: JSON.stringify(manifestUrls?.length ? {manifestUrls} : {}),
    }),
  previewStreamContent: (url: string) =>
    apiFetch<{content: string}>('/api/streams/preview', {
      method: 'POST',
      body: JSON.stringify({url}),
    }),
  mutate: (payload: Record<string, unknown>) =>
    apiFetch<MutateResponse>('/api/repo/mutate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadImage: (payload: {filename?: string; mimeType: string; base64: string}) =>
    apiFetch<MutateResponse & {path: string; url: string}>('/api/repo/upload-image', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getTelemetrySummary: (days = 14) =>
    apiFetch<TelemetrySummary>(`/api/telemetry/summary?days=${encodeURIComponent(String(days))}`),
};

const localUploadedImagePreview = new Map<string, string>();

export function registerUploadedImagePreview(publicUrl: string, objectUrl: string): void {
  localUploadedImagePreview.set(publicUrl, objectUrl);
}

export function resolveStudioImagePreviewUrl(url: string): string {
  const cached = localUploadedImagePreview.get(url);
  if (cached) return cached;
  if (url.startsWith('/img/')) {
    return 'https://goodloop.si' + url;
  }
  return url;
}

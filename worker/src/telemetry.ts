import type {AuthHandshakeStore} from './auth-html.ts';

export type TelemetryEventType = 'page_view' | 'copy_prompt' | 'search_zero_hit' | 'doc_feedback';

export interface TelemetryEvent {
  type: TelemetryEventType;
  path: string;
  locale: string;
  label?: string;
  query?: string;
}

export interface DailyTelemetryBucket {
  date: string;
  totals: {
    page_view: number;
    copy_prompt: number;
    search_zero_hit: number;
    helpful: number;
    broken: number;
  };
  pages: Record<string, number>;
  prompts: Record<string, number>;
  zeroHits: Record<string, number>;
  feedback: Record<string, {helpful: number; broken: number}>;
}

export interface TelemetrySummary {
  days: number;
  totals: DailyTelemetryBucket['totals'];
  topPages: Array<{key: string; count: number}>;
  topPrompts: Array<{key: string; count: number}>;
  topZeroHits: Array<{key: string; count: number}>;
  pageFeedback: Array<{path: string; helpful: number; broken: number}>;
}

const VALID_TYPES = new Set<TelemetryEventType>(['page_view', 'copy_prompt', 'search_zero_hit', 'doc_feedback']);
const LOCALE_RE = /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/;
const MAX_ENTRIES = 80;
const BUCKET_TTL_SEC = 90 * 24 * 60 * 60;

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function normalizePath(value: unknown): string {
  const raw = cleanText(value, 140);
  if (!raw) return '/';
  const withoutOrigin = raw.replace(/^https?:\/\/[^/]+/i, '');
  const withoutHashQuery = withoutOrigin.split(/[?#]/, 1)[0] || '/';
  return withoutHashQuery.startsWith('/') ? withoutHashQuery : `/${withoutHashQuery}`;
}

export function validateTelemetryEvent(raw: unknown): TelemetryEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' && VALID_TYPES.has(obj.type as TelemetryEventType)
    ? (obj.type as TelemetryEventType)
    : null;
  if (!type) return null;

  const path = normalizePath(obj.path);
  const rawLocale = cleanText(obj.locale, 12);
  const locale = LOCALE_RE.test(rawLocale) ? rawLocale : 'zh-Hans';

  if (type === 'search_zero_hit') {
    const query = cleanText(obj.query, 64).toLowerCase();
    if (query.length < 2) return null;
    return {type, path, locale, query};
  }

  if (type === 'doc_feedback') {
    const label = obj.label === 'helpful' || obj.label === 'broken' ? obj.label : '';
    if (!label) return null;
    return {type, path, locale, label};
  }

  if (type === 'copy_prompt') {
    const label = cleanText(obj.label, 80) || 'Prompt';
    return {type, path, locale, label};
  }

  return {type, path, locale};
}

function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function emptyBucket(date: string): DailyTelemetryBucket {
  return {
    date,
    totals: {page_view: 0, copy_prompt: 0, search_zero_hit: 0, helpful: 0, broken: 0},
    pages: {},
    prompts: {},
    zeroHits: {},
    feedback: {},
  };
}

function incrementBounded(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
  const keys = Object.keys(map);
  if (keys.length <= MAX_ENTRIES) return;
  keys.sort((a, b) => (map[b] ?? 0) - (map[a] ?? 0));
  for (const drop of keys.slice(MAX_ENTRIES)) {
    delete map[drop];
  }
}

export function applyEventToBucket(bucket: DailyTelemetryBucket, event: TelemetryEvent): DailyTelemetryBucket {
  if (event.type === 'page_view') {
    bucket.totals.page_view += 1;
    incrementBounded(bucket.pages, event.path);
  } else if (event.type === 'copy_prompt') {
    bucket.totals.copy_prompt += 1;
    incrementBounded(bucket.prompts, `${event.path} · ${event.label || 'Prompt'}`);
  } else if (event.type === 'search_zero_hit' && event.query) {
    bucket.totals.search_zero_hit += 1;
    incrementBounded(bucket.zeroHits, event.query);
  } else if (event.type === 'doc_feedback' && (event.label === 'helpful' || event.label === 'broken')) {
    bucket.totals[event.label] += 1;
    const entry = bucket.feedback[event.path] ?? {helpful: 0, broken: 0};
    entry[event.label] += 1;
    bucket.feedback[event.path] = entry;
    const keys = Object.keys(bucket.feedback);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => {
        const fa = bucket.feedback[a]!;
        const fb = bucket.feedback[b]!;
        return fb.broken + fb.helpful - (fa.broken + fa.helpful);
      });
      for (const drop of keys.slice(MAX_ENTRIES)) delete bucket.feedback[drop];
    }
  }
  return bucket;
}

export interface TelemetryStore {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string, ttlSec: number) => Promise<void>;
}

export function createTelemetryStore(
  kv: AuthHandshakeStore | undefined,
  memoryFallback: Map<string, string>,
): TelemetryStore {
  if (kv) {
    return {
      get: key => kv.get(key),
      put: (key, value, ttlSec) => kv.put(key, value, {expirationTtl: ttlSec}),
    };
  }
  return {
    get: async key => memoryFallback.get(key) ?? null,
    put: async (key, value) => {
      memoryFallback.set(key, value);
    },
  };
}

export async function recordTelemetryEvent(
  store: TelemetryStore,
  event: TelemetryEvent,
  now = new Date(),
): Promise<void> {
  const date = utcDateKey(now);
  const key = `telemetry:${date}`;
  let bucket = emptyBucket(date);
  try {
    const raw = await store.get(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyTelemetryBucket>;
      bucket = {
        date,
        totals: {...bucket.totals, ...(parsed.totals ?? {})},
        pages: parsed.pages && typeof parsed.pages === 'object' ? {...parsed.pages} : {},
        prompts: parsed.prompts && typeof parsed.prompts === 'object' ? {...parsed.prompts} : {},
        zeroHits: parsed.zeroHits && typeof parsed.zeroHits === 'object' ? {...parsed.zeroHits} : {},
        feedback: parsed.feedback && typeof parsed.feedback === 'object' ? {...parsed.feedback} : {},
      };
    }
  } catch {
    bucket = emptyBucket(date);
  }
  applyEventToBucket(bucket, event);
  await store.put(key, JSON.stringify(bucket), BUCKET_TTL_SEC);
}

function topEntries(map: Record<string, number>, limit = 12): Array<{key: string; count: number}> {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, count]) => ({key, count}));
}

export async function readTelemetrySummary(
  store: TelemetryStore,
  days = 14,
  now = new Date(),
): Promise<TelemetrySummary> {
  const clampedDays = Math.max(1, Math.min(30, Math.floor(days) || 14));
  const keys: string[] = [];
  for (let i = 0; i < clampedDays; i++) {
    const d = new Date(now.getTime() - i * 86_400_000);
    keys.push(`telemetry:${utcDateKey(d)}`);
  }
  const raws = await Promise.all(keys.map(k => store.get(k).catch(() => null)));
  const totals = emptyBucket('').totals;
  const pages: Record<string, number> = {};
  const prompts: Record<string, number> = {};
  const zeroHits: Record<string, number> = {};
  const feedback: Record<string, {helpful: number; broken: number}> = {};

  for (const raw of raws) {
    if (!raw) continue;
    let parsed: Partial<DailyTelemetryBucket>;
    try {
      parsed = JSON.parse(raw) as Partial<DailyTelemetryBucket>;
    } catch {
      continue;
    }
    if (parsed.totals) {
      totals.page_view += parsed.totals.page_view ?? 0;
      totals.copy_prompt += parsed.totals.copy_prompt ?? 0;
      totals.search_zero_hit += parsed.totals.search_zero_hit ?? 0;
      totals.helpful += parsed.totals.helpful ?? 0;
      totals.broken += parsed.totals.broken ?? 0;
    }
    for (const [k, v] of Object.entries(parsed.pages ?? {})) pages[k] = (pages[k] ?? 0) + v;
    for (const [k, v] of Object.entries(parsed.prompts ?? {})) prompts[k] = (prompts[k] ?? 0) + v;
    for (const [k, v] of Object.entries(parsed.zeroHits ?? {})) zeroHits[k] = (zeroHits[k] ?? 0) + v;
    for (const [k, v] of Object.entries(parsed.feedback ?? {})) {
      const cur = feedback[k] ?? {helpful: 0, broken: 0};
      cur.helpful += v.helpful ?? 0;
      cur.broken += v.broken ?? 0;
      feedback[k] = cur;
    }
  }

  const pageFeedback = Object.entries(feedback)
    .map(([path, counts]) => ({path, helpful: counts.helpful, broken: counts.broken}))
    .sort((a, b) => b.broken - a.broken || b.helpful - a.helpful || a.path.localeCompare(b.path))
    .slice(0, 12);

  return {
    days: clampedDays,
    totals,
    topPages: topEntries(pages),
    topPrompts: topEntries(prompts),
    topZeroHits: topEntries(zeroHits),
    pageFeedback,
  };
}

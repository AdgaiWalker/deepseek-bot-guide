import {languages, type Locale} from '../domain/languages.ts';
import {decodeBackup, decodeRecord, exportKeys, type Backup, type RecordKey, type Records} from '../domain/profile.ts';
export {languages, type Locale};
export type {Bookmark, Watch} from '../domain/profile.ts';
export {maxBlooms, type Bloom} from '../domain/landscape.ts';

type Key = RecordKey | `query.${Locale}`;
const prefix = 'goodloop.v1.';
const eventName = 'goodloop:records';
export const groups = {
  progress: ['reading', 'checks'],
  garden: ['garden', 'visit'],
  search: languages.map(lang => `query.${lang}` as const),
  updates: ['watch'],
  appearance: ['sky', 'quiet', 'locale', 'ambience'],
} as const;
export type Category = keyof typeof groups;

export function observe(keys: readonly Key[], sync: () => void) {
  const change = (e: Event) => {
    const key = e.type === 'storage' ? (e as StorageEvent).key : (e as CustomEvent<string>).detail;
    if (!key || keys.some(name => prefix + name === key)) sync();
  };
  window.addEventListener('storage', change);
  window.addEventListener(eventName, change);
  return () => {
    window.removeEventListener('storage', change);
    window.removeEventListener(eventName, change);
  };
}

const notify = (key: Key) => window.dispatchEvent(new CustomEvent(eventName, {detail: prefix + key}));
const isSession = (key: Key) => key === 'sky' || key.startsWith('query.');
const isProgress = (key: Key) => key === 'checks' || key === 'reading';
const store = (key: Key) => isSession(key) ? sessionStorage
  : isProgress(key) ? (localStorage.getItem(prefix + 'remember') === 'true' ? localStorage : sessionStorage)
  : localStorage;
const put = (db: Storage, key: Key, text: string | null) =>
  text === null ? db.removeItem(prefix + key) : db.setItem(prefix + key, text);

// Multi-key operations run synchronously: snapshot raw values first, roll back in reverse on any error.
type Change = [Storage, Key, string | null];
function commit(plan: () => Change[]) {
  const undo: Change[] = [];
  try {
    const writes = plan();
    const before = writes.map(([db, key]) => db.getItem(prefix + key));
    writes.forEach(([db, key, value], i) => {
      put(db, key, value);
      undo.push([db, key, before[i]]);
    });
  } catch {
    for (const item of undo.reverse()) {
      try {put(...item);} catch { /* Repeated failures are reported to the caller. */ }
    }
    return false;
  }
  new Set(undo.map(([, key]) => key)).forEach(notify);
  return true;
}

// Views may fall back on read failures; exports must be complete.
export function readRecord<K extends RecordKey>(key: K): Records[K] | undefined {
  const raw = store(key).getItem(prefix + key);
  if (raw === null) return;
  const value = decodeRecord(key, JSON.parse(raw));
  if (value === undefined) throw Error('无效的本地记录 ' + key);
  return value;
}

export function getRecord<K extends RecordKey>(key: K) {
  try {return readRecord(key);} catch {return undefined;}
}

export function setRecord<K extends RecordKey>(key: K, value?: Records[K]) {
  const clean = value === undefined ? undefined : decodeRecord(key, value);
  if (value !== undefined && clean === undefined) return false;
  try {put(store(key), key, clean === undefined ? null : JSON.stringify(clean));} catch {return false;}
  notify(key);
  return true;
}

export function setRemember(on: boolean) {
  return commit(() => {
    if (on === (localStorage.getItem(prefix + 'remember') === 'true')) return [];
    const [from, to] = on ? [sessionStorage, localStorage] : [localStorage, sessionStorage];
    return [
      ...groups.progress.map((key): Change => [to, key, from.getItem(prefix + key)]),
      [localStorage, 'remember', on ? 'true' : null],
      ...groups.progress.map((key): Change => [from, key, null]),
    ];
  });
}

const truncate = (text: string) => text.slice(0, 64).replace(/[\uD800-\uDBFF]$/, '');
export function savedSearch(locale: Locale) {
  try {
    if (localStorage.getItem(prefix + 'noSearch') !== 'true')
      return truncate(sessionStorage.getItem(prefix + 'query.' + locale) ?? '');
  } catch { /* Don't fall back to persistent query storage. */ }
  return '';
}

export function saveSearch(locale: Locale, text: string) {
  try {
    if (localStorage.getItem(prefix + 'noSearch') !== 'true')
      put(sessionStorage, `query.${locale}`, truncate(text) || null);
  } catch { /* Search never requires storage. */ }
}

export function clearRecords(category: Category | 'all') {
  const keys: readonly Key[] = category === 'all'
    ? [...Object.values(groups).flat(), 'remember', 'noSearch'] : groups[category];
  let ok = true;
  // Clear both stores independently so one blocked store never prevents removing the other.
  const remove = (local: boolean, key: string) => {
    try {(local ? localStorage : sessionStorage).removeItem(key);} catch {ok = false;}
  };
  for (const key of keys) {
    if (!isSession(key)) remove(true, prefix + key);
    if (isSession(key) || isProgress(key)) remove(false, prefix + key);
  }
  if (category === 'search' || category === 'all') {
    remove(false, 'diybot:search-query');
    remove(true, 'diybot:search-details');
  }
  keys.forEach(notify);
  return ok;
}

export function snapshot(theme: Backup['theme']): Backup {
  return {version: 1, records: Object.fromEntries(exportKeys.flatMap(key => {
    const value = readRecord(key);
    return value === undefined ? [] : [[key, value]];
  })), theme};
}

export function parseBackup(source: string) {
  try {return decodeBackup(JSON.parse(source));} catch {return undefined;}
}

export function importRecords(input: Backup) {
  const data = decodeBackup(input);
  return !!data && commit(() => exportKeys
    .filter(key => data.records[key] !== undefined)
    .map(key => [store(key), key, JSON.stringify(data.records[key])]));
}

import type {SearchRecord} from './public';

// Runtime RegExp avoids Babel expanding Unicode script classes into ~8 KB of ranges.
const wordGroupRe = new RegExp('\\p{Script=Han}+|[^\\p{Script=Han}\\p{Z}\\p{P}\\p{S}\\s]+', 'gu');
const hanStart = new RegExp('^\\p{Script=Han}', 'u');
const hanOnly = new RegExp('^\\p{Script=Han}+$', 'u');
const cjkRe = new RegExp('[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Hangul}]', 'u');

let segmenter: Intl.Segmenter | undefined;

export function wordGroups(text: string) {
  return text.normalize('NFKC').match(wordGroupRe) ?? [];
}

export function wordTokens(word: string) {
  if (!hanStart.test(word)) return [word];
  if (!Intl.Segmenter) return Array.from(word);
  segmenter ??= new Intl.Segmenter('zh', {granularity: 'word'});
  return Array.from(segmenter.segment(word), part => part.segment);
}

const tokenize = (text: string) => wordGroups(text).flatMap(wordTokens);

export type SearchHit = {record: SearchRecord; terms: string[]};
export type SearchIndex = {lens: number[][]; data: string};
export type SearchCatalog = {records: SearchRecord[]; rankings: Record<string, number[]>; index?: SearchIndex};

const limit = 16;
const boosts = [4, 1, 2];

// Pre-tokenize records into a sorted, delta-encoded inverted index.
export function buildSearchIndex(records: SearchRecord[]): SearchIndex {
  const n = records.length;
  const lens = [new Array<number>(n), new Array<number>(n), new Array<number>(n)];
  const map = new Map<string, [Map<number, number>, Map<number, number>, Map<number, number>]>();
  for (let id = 0; id < n; id++) {
    const {title, section, parents = [], text} = records[id];
    const fields = [section ?? title, section ? [title, ...parents].join(' ') : '', text];
    for (let f = 0; f < 3; f++) {
      const tokens = tokenize(fields[f]);
      lens[f][id] = new Set(tokens).size;
      for (const raw of tokens) {
        const term = raw.toLowerCase();
        if (!term) continue;
        let byField = map.get(term);
        if (!byField) map.set(term, byField = [new Map(), new Map(), new Map()]);
        byField[f].set(id, (byField[f].get(id) ?? 0) + 1);
      }
    }
  }
  const encode = (postings: Map<number, number>) => {
    let prev = 0, out = '';
    for (const [id, tf] of postings) {
      out += (out ? ',' : '') + (tf > 1 ? `${id - prev}*${tf}` : `${id - prev}`);
      prev = id;
    }
    return out;
  };
  const lines = Array.from(map.keys()).sort().map(term => {
    const [m0, m1, m2] = map.get(term)!;
    return `${term}\t${!m0.size && !m1.size ? encode(m2) : `${encode(m0)};${encode(m1)};${encode(m2)}`}`;
  });
  return {lens, data: lines.join('\n')};
}

function editDistance(a: string, b: string, max: number) {
  const la = a.length, lb = b.length, cap = max + 1;
  if (Math.abs(la - lb) > max) return cap;
  const prev = new Uint16Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j < cap ? j : cap;
  for (let i = 1; i <= la; i++) {
    let diag = prev[0], min = prev[0] = i < cap ? i : cap;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const up = prev[j];
      const v = ca === b.charCodeAt(j - 1) ? diag : Math.min(cap, 1 + Math.min(diag, up, prev[j - 1]));
      diag = up;
      prev[j] = v;
      if (v < min) min = v;
    }
    if (min > max) return cap;
  }
  return prev[lb];
}

function parseList(raw: string) {
  if (!raw) return null;
  const items = raw.split(','), out = new Int32Array(items.length * 2);
  let id = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i], star = item.indexOf('*');
    id += star < 0 ? +item : +item.slice(0, star);
    out[i * 2] = id;
    out[i * 2 + 1] = star < 0 ? 1 : +item.slice(star + 1);
  }
  return out;
}

function parsePosting(raw: string): (Int32Array | null)[] {
  const sep = raw.indexOf(';');
  if (sep < 0) return [null, null, parseList(raw)];
  const sep2 = raw.indexOf(';', sep + 1);
  return [parseList(raw.slice(0, sep)), parseList(raw.slice(sep + 1, sep2)), parseList(raw.slice(sep2 + 1))];
}

// Binary search a sorted "term\tpostings\n..." string without splitting up front.
function seekLine(data: string, target: string) {
  let lo = 0, hi = data.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const nl = mid === 0 ? -1 : data.indexOf('\n', mid);
    let start = nl < 0 ? data.length : nl + 1;
    if (start >= hi) {
      const prev = data.lastIndexOf('\n', mid - 1);
      start = prev < 0 ? 0 : prev + 1;
      if (start < lo) break;
    }
    const tab = data.indexOf('\t', start);
    if (data.slice(start, tab) < target) {
      const end = data.indexOf('\n', tab);
      lo = end < 0 ? data.length : end + 1;
    } else hi = start;
  }
  return lo;
}

type ScoreEntry = {id: number; score: number; queryTerms: string[]; terms: string[]};

export function createSiteSearch(input: SearchRecord[] | SearchCatalog) {
  const {records, rankings, index: provided} = Array.isArray(input)
    ? {records: input, rankings: null, index: undefined} : input;
  if (new Set(records.map(r => r.href)).size !== records.length) throw new Error('重复搜索地址');
  const n = records.length;
  let index: SearchIndex | undefined;
  let avgLens: number[] = [];
  let fuzzyCalls = 0;
  let buckets: [string, string][][] | undefined;
  const postingCache = new Map<string, (Int32Array | null)[]>();

  function scorePosting(raw: string, weight: number, source: string, derived: string, acc: Map<number, ScoreEntry>) {
    let fields = postingCache.get(derived);
    if (!fields) postingCache.set(derived, fields = parsePosting(raw));
    for (let f = 0; f < 3; f++) {
      const list = fields[f];
      if (!list) continue;
      const df = list.length >> 1;
      const mult = weight * boosts[f] * Math.log(1 + (n - df + 0.5) / (df + 0.5));
      const avg = avgLens[f], fls = index!.lens[f];
      for (let k = 0; k < list.length; k += 2) {
        const id = list[k], tf = list[k + 1];
        let entry = acc.get(id);
        if (!entry) acc.set(id, entry = {id, score: 0, queryTerms: [], terms: []});
        entry.score += mult * (0.5 + tf * 2.2 / (tf + 1.2 * (0.3 + 0.7 * fls[id] / avg)));
        if (!entry.queryTerms.includes(source)) entry.queryTerms.push(source);
        if (!entry.terms.includes(derived)) entry.terms.push(derived);
      }
    }
  }

  function ranked(phrase: string) {
    if (!index) {
      index = provided ?? buildSearchIndex(records);
      avgLens = index.lens.map(arr => arr.reduce((sum, len) => sum + len, 0) / (n || 1));
    }
    const qTerms = tokenize(phrase).map(t => t.toLowerCase()).filter(Boolean);
    const data = index.data, dlen = data.length;
    if (!qTerms.length || !dlen) return [];
    const acc = new Map<number, ScoreEntry>();
    for (const q of qTerms) {
      const startPos = seekLine(data, q);
      let pos = startPos;
      while (pos < dlen) {
        const tab = data.indexOf('\t', pos);
        const term = data.slice(pos, tab);
        if (!term.startsWith(q)) break;
        const nl = data.indexOf('\n', tab + 1);
        const dist = term.length - q.length;
        scorePosting(nl < 0 ? data.slice(tab + 1) : data.slice(tab + 1, nl),
          dist ? 0.375 * term.length / (term.length + 0.3 * dist) : 1, q, term, acc);
        pos = nl < 0 ? dlen : nl + 1;
      }
      const endPos = pos, ql = q.length, maxDist = Math.min(6, Math.round(ql * 0.2));
      if (!maxDist) continue;
      // For maxDist=1 and length >= 3, at least the first or last char must match.
      const q0 = q.charCodeAt(0), qLast = q.charCodeAt(ql - 1);
      const tryFuzzy = (term: string, body: string) => {
        const d = editDistance(term, q, maxDist);
        if (d > 0 && d <= maxDist) scorePosting(body, 0.45 * term.length / (term.length + d), q, term, acc);
      };
      if (fuzzyCalls++) {
        if (!buckets) {
          buckets = [];
          for (const line of data.split('\n')) {
            const tab = line.indexOf('\t'), term = line.slice(0, tab);
            (buckets[term.length] ??= []).push([term, line.slice(tab + 1)]);
          }
        }
        const hi = Math.min(buckets.length - 1, ql + maxDist);
        for (let l = Math.max(1, ql - maxDist); l <= hi; l++) {
          for (const [term, body] of buckets[l] ?? []) {
            if (!term.startsWith(q) && (maxDist > 1 || term.charCodeAt(0) === q0 || term.charCodeAt(l - 1) === qLast))
              tryFuzzy(term, body);
          }
        }
      } else {
        for (let p = 0; p < dlen;) {
          if (p === startPos && endPos > startPos) {p = endPos; continue;}
          const tab = data.indexOf('\t', p), tlen = tab - p, nl = data.indexOf('\n', tab + 1);
          if (Math.abs(tlen - ql) <= maxDist
            && (maxDist > 1 || data.charCodeAt(p) === q0 || data.charCodeAt(tab - 1) === qLast)) {
            tryFuzzy(data.slice(p, tab), nl < 0 ? data.slice(tab + 1) : data.slice(tab + 1, nl));
          }
          p = nl < 0 ? dlen : nl + 1;
        }
      }
    }
    return Array.from(acc.values()).sort((a, b) =>
      b.score * (b.queryTerms.length || 1) - a.score * (a.queryTerms.length || 1));
  }

  return (query: string): SearchHit[] => {
    const phrase = query.trim().toLowerCase();
    if (!phrase) return [];
    if (rankings && Object.hasOwn(rankings, phrase))
      return rankings[phrase].map(i => ({record: records[i], terms: [phrase]}));
    if (hanOnly.test(phrase)) {
      const exact = records.filter(r => r.section?.includes(phrase) || r.title.includes(phrase) || r.text.includes(phrase));
      if (exact.length) {
        if (exact.length > 1) {
          const order = new Map(ranked(phrase).map(({id}, i) => [records[id], i]));
          exact.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
        }
        return exact.slice(0, limit).map(record => ({record, terms: [phrase]}));
      }
    }
    return ranked(phrase).slice(0, limit).map(hit => ({
      record: records[hit.id], terms: Array.from(new Set([...hit.queryTerms, ...hit.terms])),
    }));
  };
}

export type SiteSearch = ReturnType<typeof createSiteSearch>;

function matchPattern(terms: string[]) {
  const escaped = terms.filter(Boolean).sort((a, b) => b.length - a.length)
    .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return escaped.length ? new RegExp(`(${escaped.join('|')})`, 'giu') : undefined;
}

export function matchParts(text: string, terms: string[]) {
  const pattern = matchPattern(terms);
  return (pattern ? text.split(pattern) : [text]).map((part, i) => ({text: part, matched: i % 2 === 1}));
}

export function matchExcerpt(text: string, terms: string[]) {
  const match = matchPattern(terms)?.exec(text);
  const firstMatch = match?.index ?? 0;
  const matchEnd = firstMatch + (match?.[0].length ?? 0);
  const splits = (offset: number) => /[\uDC00-\uDFFF]/.test(text[offset] ?? '');
  const cjk = cjkRe.test(text);
  let start = Math.max(0, firstMatch - (cjk ? 20 : 38));
  const leading = text.slice(start, firstMatch).match(/^[^。？！.!?]*[。？！.!?]\s*/u);
  if (leading) start += leading[0].length;
  if (start > 0 && splits(start)) start--;
  let end = Math.max(matchEnd, Math.min(text.length, start + (cjk ? 88 : 155)));
  const stop = text.slice(matchEnd, end).search(/[。？！]|[.!?]\s/);
  if (stop >= 0) end = matchEnd + stop + 1;
  if (splits(end)) end++;
  return `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

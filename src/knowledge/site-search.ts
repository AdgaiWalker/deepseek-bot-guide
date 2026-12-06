import MiniSearch from 'minisearch';
import type {SearchRecord} from './public';

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', {granularity: 'word'}) : undefined;

function tokenize(text: string) {
  const words = text.normalize('NFKC').match(/\p{Script=Han}+|[^\p{Script=Han}\p{Z}\p{P}\p{S}\s]+/gu) ?? [];
  return words.flatMap(word => /^\p{Script=Han}/u.test(word)
    ? segmenter ? Array.from(segmenter.segment(word), token => token.segment) : Array.from(word)
    : [word]);
}

export type SearchHit = {record: SearchRecord; terms: string[]};

export function createSiteSearch(records: SearchRecord[]) {
  const byHref = new Map(records.map(record => [record.href, record]));
  const index = new MiniSearch<{id: string; title: string; titles: string; text: string}>({
    fields: ['title', 'titles', 'text'],
    tokenize,
    searchOptions: {fuzzy: 0.2, prefix: true, boost: {title: 4, text: 2, titles: 1}},
  });
  index.addAll(records.map(({href, title, section, parents = [], text}) => ({
    id: href,
    title: section ?? title,
    titles: section ? [title, ...parents].join(' ') : '',
    text,
  })));
  return (query: string): SearchHit[] => index.search(query.trim()).slice(0, 16).map(hit => ({
    record: byHref.get(String(hit.id))!,
    terms: Array.from(new Set([...hit.queryTerms, ...hit.terms])),
  }));
}

export type SiteSearch = ReturnType<typeof createSiteSearch>;

function matchPattern(terms: string[]) {
  const escaped = terms.filter(Boolean).sort((left, right) => right.length - left.length)
    .map(term => term.replace(/[.*+?^\$\{\}()|\[\]\\]/g, '\\$&'));
  return escaped.length ? new RegExp(`(${escaped.join('|')})`, 'giu') : undefined;
}

export function matchParts(text: string, terms: string[]) {
  const pattern = matchPattern(terms);
  return (pattern ? text.split(pattern) : [text]).map((part, index) => ({text: part, matched: index % 2 === 1}));
}

export function matchExcerpt(text: string, terms: string[]) {
  const firstMatch = matchPattern(terms)?.exec(text)?.index ?? 0;
  const splitsCharacter = (offset: number) => /[\uDC00-\uDFFF]/.test(text[offset] ?? '');
  let start = Math.max(0, firstMatch - 38);
  if (start > 0 && splitsCharacter(start)) start--;
  let end = Math.min(text.length, start + 155);
  if (splitsCharacter(end)) end++;
  return `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

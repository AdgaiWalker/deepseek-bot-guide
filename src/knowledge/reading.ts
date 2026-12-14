import {setRecord, type Bookmark} from './records.ts';

// One navigation only: an ordinary document link always wins over a saved offset.
let requested: Bookmark | undefined;
export const requestResume = (position: Bookmark) => {requested = position;};
export function takeResume(doc: string) {
  const position = requested;
  requested = undefined;
  return position?.doc === doc ? position : undefined;
}

const inset = () => (document.querySelector('.navbar')?.getBoundingClientRect().height ?? 64) + 18;
const chapters = () => Array.from(document.querySelectorAll<HTMLElement>('.theme-doc-markdown :is(h2,h3)[id]'));
const span = (headings: HTMLElement[], i: number) => [
  headings[i].getBoundingClientRect().top,
  headings[i + 1]?.getBoundingClientRect().top ?? headings[i].closest('article')!.getBoundingClientRect().bottom,
] as const;

export const markSection = (doc: string, anchor: string) => setRecord('reading', {doc, anchor, fraction: 0});

export function readingPoint(doc: string): Bookmark {
  const headings = chapters(), top = inset();
  let i = headings.length - 1;
  while (i >= 0 && headings[i].getBoundingClientRect().top > top + 16) i--;
  if (i < 0) return {doc, anchor: '', fraction: 0};
  const [start, end] = span(headings, i);
  const offset = end <= start ? 0 : Math.min(1, Math.max(0, (top - start) / (end - start)));
  return {doc, anchor: headings[i].id, fraction: Math.round(offset * 100) / 100};
}

export function continueAt({anchor, fraction}: Bookmark) {
  const headings = chapters(), i = headings.findIndex(h => h.id === anchor);
  if (i < 0) return;
  const [start, end] = span(headings, i);
  window.scrollBy({top: start - inset() + Math.max(0, end - start) * fraction, behavior: 'instant'});
}

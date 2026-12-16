import rawTree from '../content/goodloop-tree.json' with {type: 'json'};
import type {GoodloopTree} from './domain/navigation.ts';

export const goodloopTree = rawTree as GoodloopTree;
export {docBase} from './domain/navigation.ts';
export const handbookGroups = (tree = goodloopTree) =>
  tree.children.flatMap(node => node.kind === 'section' ? node.children ?? [] : []);

const groups = handbookGroups();
export function firstLesson() {
  const doc = groups.find(g => g.id === 'beginner')?.pages[0]?.doc ?? groups.find(g => g.pages.length > 0)?.pages[0]?.doc;
  if (!doc) throw Error('手册缺少可读页面');
  return doc;
}

type GuideItem = string | {type: 'doc' | 'ref'; id: string} | {type: 'category'; items: GuideItem[]};
const hasDoc = (items: GuideItem[], docId: string): boolean =>
  items.some(i => typeof i === 'string' ? i === docId : i.type === 'category' ? hasDoc(i.items, docId) : i.id === docId);

export const handbookGroupId = (docId: string | undefined, sections = groups) =>
  docId ? sections.find(g => g.pages.some(p => p.doc === docId))?.id : undefined;

const guide = groups.map(g => ({label: g.title, items: g.pages.map(p => p.doc)}));
export const handbookGroup = (docId: string | undefined, items: {label: string; items: GuideItem[]}[] = guide) =>
  docId ? items.find(g => hasDoc(g.items, docId))?.label : undefined;

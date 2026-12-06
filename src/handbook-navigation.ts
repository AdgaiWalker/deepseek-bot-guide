import sidebars from '../sidebars.ts';

type GuideItem = string | {type: 'doc' | 'ref'; id: string} | {type: 'category'; items: GuideItem[]};

export function handbookGroup(
  docId: string | undefined,
  groups: {label: string; items: GuideItem[]}[] = sidebars.guide,
) {
  function contains(items: GuideItem[]): boolean {
    return items.some(item => {
      if (typeof item === 'string') return item === docId;
      if (item.type === 'category') return contains(item.items);
      return item.id === docId;
    });
  }
  return docId ? groups.find(group => contains(group.items))?.label : undefined;
}

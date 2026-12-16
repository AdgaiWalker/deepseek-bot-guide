import type {StudioRepoState} from './api.ts';

export type StudioTree = StudioRepoState['tree'];

export interface EditableGroup {
  id: string;
  label: string;
  title: string;
  isSubGroup: boolean;
  pages: Array<{doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string; addedAt?: string}>;
}

export interface DocLocation {
  groupId: string;
  index: number;
  totalInGroup: number;
  isSubGroup: boolean;
}

export function listEditableGroups(state: StudioRepoState): EditableGroup[] {
  const out: EditableGroup[] = [];
  for (const node of state.tree.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const g of node.children) {
        out.push({
          id: g.id,
          label: `${node.title} / ${g.title}`,
          title: g.title,
          isSubGroup: true,
          pages: g.pages,
        });
      }
    } else if (node.pages) {
      out.push({
        id: node.id,
        label: node.title,
        title: node.title,
        isSubGroup: false,
        pages: node.pages,
      });
    }
  }
  return out;
}

export function findDocLocation(tree: StudioTree, docId: string): DocLocation | null {
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const g of node.children) {
        const index = g.pages.findIndex(p => p.doc === docId);
        if (index >= 0) {
          return {groupId: g.id, index, totalInGroup: g.pages.length, isSubGroup: true};
        }
      }
    } else if (node.pages) {
      const index = node.pages.findIndex(p => p.doc === docId);
      if (index >= 0) {
        return {groupId: node.id, index, totalInGroup: node.pages.length, isSubGroup: false};
      }
    }
  }
  return null;
}

/**
 * 遵守 src/domain/navigation.ts 契约：
 * - 主手册子分组 (kind: 'group') 允许为空；
 * - 顶层独立栏目 (section.pages) 必须至少保留 1 篇页面。
 */
export function canLeaveGroup(loc: DocLocation | null): boolean {
  if (!loc) return false;
  return loc.isSubGroup || loc.totalInGroup > 1;
}

export function reorderDocInTree(tree: StudioTree, docId: string, delta: -1 | 1): StudioTree | null {
  const next = structuredClone(tree);
  for (const node of next.children) {
    if (node.kind !== 'section') continue;
    const lists = node.children ? node.children.map(g => g.pages) : node.pages ? [node.pages] : [];
    for (const list of lists) {
      const idx = list.findIndex(p => p.doc === docId);
      if (idx < 0) continue;
      const targetIdx = idx + delta;
      if (targetIdx < 0 || targetIdx >= list.length) return null;
      const [item] = list.splice(idx, 1);
      list.splice(targetIdx, 0, item!);
      return next;
    }
  }
  return null;
}

export function moveDocInTree(tree: StudioTree, docId: string, targetGroupId: string): StudioTree | null {
  const loc = findDocLocation(tree, docId);
  if (!loc || loc.groupId === targetGroupId || !canLeaveGroup(loc)) return null;

  const next = structuredClone(tree);
  let moved: {doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string; addedAt?: string} | null = null;

  for (const node of next.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const g of node.children) {
        if (g.id === loc.groupId) {
          const idx = g.pages.findIndex(p => p.doc === docId);
          if (idx >= 0) moved = g.pages.splice(idx, 1)[0] ?? null;
        }
      }
    } else if (node.pages && node.id === loc.groupId) {
      const idx = node.pages.findIndex(p => p.doc === docId);
      if (idx >= 0) moved = node.pages.splice(idx, 1)[0] ?? null;
    }
  }
  if (!moved) return null;

  for (const node of next.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      const target = node.children.find(g => g.id === targetGroupId);
      if (target) {
        target.pages.push(moved);
        return next;
      }
    } else if (node.pages && node.id === targetGroupId) {
      node.pages.push(moved);
      return next;
    }
  }
  return null;
}

export function renameGroupInTree(tree: StudioTree, groupId: string, nextTitle: string): StudioTree | null {
  const clean = nextTitle.trim();
  if (!clean) return null;
  const next = structuredClone(tree);
  for (const node of next.children) {
    if (node.kind !== 'section') continue;
    if (node.id === groupId && node.pages) {
      if (node.title === clean) return null;
      node.title = clean;
      return next;
    }
    if (node.children) {
      const target = node.children.find(g => g.id === groupId);
      if (target) {
        if (target.title === clean) return null;
        target.title = clean;
        return next;
      }
    }
  }
  return null;
}

export function deleteEmptyGroupInTree(tree: StudioTree, groupId: string): StudioTree | null {
  const next = structuredClone(tree);
  for (const node of next.children) {
    if (node.kind !== 'section' || !node.children || node.children.length <= 1) continue;
    const idx = node.children.findIndex(g => g.id === groupId);
    if (idx < 0) continue;
    if (node.children[idx]!.pages.length > 0) return null;
    node.children.splice(idx, 1);
    return next;
  }
  return null;
}

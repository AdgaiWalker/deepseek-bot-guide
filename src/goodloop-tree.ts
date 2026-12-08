import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';
import type * as Preset from '@docusaurus/preset-classic';
import rawTree from '../content/goodloop-tree.json' with {type: 'json'};

export interface GoodloopPageRef {
  doc: string;
  source?: string;
}

export interface GoodloopHomeNode {
  id: string;
  title: string;
  kind: 'home';
  route: string;
}

export interface GoodloopGroupNode {
  id: string;
  title: string;
  kind: 'group';
  pages: GoodloopPageRef[];
}

export interface GoodloopSectionNode {
  id: string;
  title: string;
  kind: 'section';
  children?: GoodloopGroupNode[];
  pages?: GoodloopPageRef[];
}

export interface GoodloopExternalNode {
  id: string;
  title: string;
  kind: 'external';
  href: string;
}

export type GoodloopChildNode =
  | GoodloopHomeNode
  | GoodloopSectionNode
  | GoodloopGroupNode
  | GoodloopExternalNode;

export interface GoodloopTree {
  id: string;
  parentId: string | null;
  children: GoodloopChildNode[];
}

export interface GuideSidebarCategory {
  type: 'category';
  label: string;
  items: string[];
}

export type BuiltGoodloopSidebars = SidebarsConfig & {
  guide: GuideSidebarCategory[];
};

const VALID_KINDS = new Set(['home', 'section', 'group', 'external']);
const DOC_ID_RE = /^[a-z0-9][a-z0-9/_-]*$/i;

export const goodloopTree = rawTree as GoodloopTree;

export function buildSidebarsFromTree(tree: GoodloopTree): BuiltGoodloopSidebars {
  const handbookSection = tree.children.find(
    (node): node is GoodloopSectionNode =>
      node.kind === 'section' && Array.isArray(node.children),
  );

  const guide: GuideSidebarCategory[] = (handbookSection?.children ?? []).map(group => ({
    type: 'category',
    label: group.title,
    items: group.pages.map(page => page.doc),
  }));

  const sidebars: BuiltGoodloopSidebars = {guide};

  // 「信息」「工具」「日志」等平铺栏目：只有 1 页时不生成侧栏（保持与现有一致的单页外观），
  // 放入 >= 2 篇时自动生成各自侧栏，显示左侧目录与上一页/下一页。
  for (const node of tree.children) {
    if (node.kind === 'section' && !node.children && Array.isArray(node.pages) && node.pages.length > 1) {
      sidebars[node.id] = node.pages.map(page => page.doc);
    }
  }

  return sidebars;
}

type NavbarItems = NonNullable<NonNullable<Preset.ThemeConfig['navbar']>['items']>;

export function buildNavbarFromTree(tree: GoodloopTree): {
  title: string;
  items: NavbarItems;
} {
  const homeNode = tree.children.find(
    (node): node is GoodloopHomeNode => node.kind === 'home',
  );
  const title = homeNode?.title ?? 'DIYBOT 工作手册';
  const items: NavbarItems = [{type: 'search', position: 'left'}];

  for (const node of tree.children) {
    if (node.kind === 'home') continue;

    if (node.kind === 'section' && Array.isArray(node.children)) {
      const dropdownItems = node.children
        .filter(group => group.pages.length > 0)
        .map(group => ({
          to: `/start/${group.pages[0]!.doc}`,
          label: group.title,
          className: 'handbook-entry',
        }));
      items.push({
        label: node.title,
        position: 'right',
        items: dropdownItems,
      });
      continue;
    }

    if (node.kind === 'section' && Array.isArray(node.pages)) {
      const firstPage = node.pages[0];
      if (!firstPage) continue;
      items.push({
        to: `/start/${firstPage.doc}`,
        label: node.title,
        position: 'right',
      });
      continue;
    }

    if (node.kind === 'external') {
      if (node.id === 'github') {
        items.push({
          href: node.href,
          position: 'right',
          className: 'header-github-link',
          'aria-label': `${node.title} 源码`,
        });
      } else {
        items.push({
          href: node.href,
          label: node.title,
          position: 'right',
        });
      }
    }
  }

  return {title, items};
}

export function validateGoodloopTree(
  input: unknown,
): {ok: boolean; docs: string[]; errors: string[]} {
  const errors: string[] = [];
  const docs: string[] = [];
  const seenNodeIds = new Set<string>();
  const seenDocs = new Set<string>();

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {ok: false, docs, errors: ['根节点必须是 JSON 对象']};
  }

  const root = input as Record<string, unknown>;
  if (typeof root.id !== 'string' || !root.id.trim()) {
    errors.push('根节点缺少非空字符串 id');
  } else {
    seenNodeIds.add(root.id);
  }
  if (root.parentId !== null) {
    errors.push('根节点 parentId 必须为 null');
  }
  if (!Array.isArray(root.children) || root.children.length === 0) {
    errors.push('根节点 children 必须是非空数组');
    return {ok: false, docs, errors};
  }

  function validatePages(pages: unknown, nodeId: string) {
    if (!Array.isArray(pages)) {
      errors.push(`节点 ${nodeId} 的 pages 必须是数组`);
      return;
    }
    for (const [index, entry] of pages.entries()) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        errors.push(`节点 ${nodeId} 的 pages[${index}] 必须是对象`);
        continue;
      }
      const page = entry as Record<string, unknown>;
      if (typeof page.doc !== 'string' || !DOC_ID_RE.test(page.doc) || page.doc.includes('..')) {
        errors.push(`节点 ${nodeId} 的 pages[${index}].doc 非法：${String(page.doc)}`);
        continue;
      }
      if (page.source !== undefined && (typeof page.source !== 'string' || !page.source.trim())) {
        errors.push(`节点 ${nodeId} 的 pages[${index}].source 必须是非空字符串`);
      }
      if (seenDocs.has(page.doc)) {
        errors.push(`存在重复 doc：${page.doc}`);
      } else {
        seenDocs.add(page.doc);
        docs.push(page.doc);
      }
    }
  }

  function validateNode(rawNode: unknown, pathLabel: string, allowGroupOnly = false) {
    if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) {
      errors.push(`${pathLabel} 必须是对象`);
      return;
    }
    const node = rawNode as Record<string, unknown>;
    const id = typeof node.id === 'string' && node.id.trim() ? node.id : '';
    if (!id) {
      errors.push(`${pathLabel} 缺少非空 id`);
    } else if (seenNodeIds.has(id)) {
      errors.push(`存在重复节点 id：${id}`);
    } else {
      seenNodeIds.add(id);
    }

    if (typeof node.title !== 'string' || !node.title.trim()) {
      errors.push(`${pathLabel}(${id || 'unknown'}) 缺少非空 title`);
    }

    const kind = typeof node.kind === 'string' ? node.kind : '';
    if (!VALID_KINDS.has(kind)) {
      errors.push(`${pathLabel}(${id || 'unknown'}) 的 kind 非法：${String(node.kind)}`);
      return;
    }
    if (allowGroupOnly && kind !== 'group') {
      errors.push(`${pathLabel}(${id || 'unknown'}) 在 section.children 中必须为 group`);
      return;
    }

    if (kind === 'home') {
      if (typeof node.route !== 'string' || !node.route.startsWith('/')) {
        errors.push(`home 节点 ${id} 缺少以 / 开头的 route`);
      }
    } else if (kind === 'external') {
      if (typeof node.href !== 'string' || !/^https?:\/\//.test(node.href)) {
        errors.push(`external 节点 ${id} 缺少合法 http(s) href`);
      }
    } else if (kind === 'group') {
      validatePages(node.pages, id || pathLabel);
    } else if (kind === 'section') {
      const hasChildren = Array.isArray(node.children);
      const hasPages = Array.isArray(node.pages);
      if (hasChildren === hasPages) {
        errors.push(`section 节点 ${id} 必须且只能包含 children 或 pages 之一`);
      } else if (hasChildren) {
        for (const [idx, child] of (node.children as unknown[]).entries()) {
          validateNode(child, `${pathLabel}.children[${idx}]`, true);
        }
      } else if (hasPages) {
        validatePages(node.pages, id || pathLabel);
      }
    }
  }

  for (const [idx, child] of root.children.entries()) {
    validateNode(child, `children[${idx}]`, false);
  }

  return {ok: errors.length === 0, docs, errors};
}

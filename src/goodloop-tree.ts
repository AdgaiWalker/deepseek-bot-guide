import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';
import type * as Preset from '@docusaurus/preset-classic';
import {docBase, validateGoodloopTree, type GoodloopTree} from './domain/navigation.ts';
import {handbookGroups} from './handbook-navigation.ts';

export {goodloopTree} from './handbook-navigation.ts';
export {validateGoodloopTree, type GoodloopTree};

export type GuideSidebarCategory = {type: 'category'; label: string; items: string[]};
export type BuiltGoodloopSidebars = SidebarsConfig & {guide: GuideSidebarCategory[]};
type NavbarItems = NonNullable<NonNullable<Preset.ThemeConfig['navbar']>['items']>;

function assertTree(tree: GoodloopTree) {
  const {errors} = validateGoodloopTree(tree);
  if (errors.length) throw new Error(errors.join('\n'));
}

export function buildSidebarsFromTree(tree: GoodloopTree): BuiltGoodloopSidebars {
  assertTree(tree);
  const sidebars: BuiltGoodloopSidebars = {
    guide: handbookGroups(tree)
      .filter(g => g.pages.length > 0)
      .map(g => ({type: 'category', label: g.title, items: g.pages.map(r => r.doc)})),
  };
  for (const node of tree.children) {
    if (node.kind === 'section' && node.pages && node.pages.length > 1)
      sidebars[node.id] = node.pages.map(r => r.doc);
  }
  return sidebars;
}

export function buildNavbarFromTree(tree: GoodloopTree) {
  assertTree(tree);
  const items: NavbarItems = [{type: 'search', position: 'left'}];
  const right = {position: 'right'} as const;
  const first = (pages: {doc: string}[]) => `/${docBase}/${pages[0].doc}`;
  let title = 'DIYBOT 工作手册';
  for (const node of tree.children) {
    const label = node.title;
    if (node.kind === 'home') title = label;
    else if (node.kind === 'page') items.push({...right, label, to: node.route, className: 'navbar-page-link'});
    else if (node.kind === 'section') {
      if (node.children) {
        const nonEmptyGroups = node.children.filter(g => g.pages.length > 0);
        if (nonEmptyGroups.length > 0) {
          items.push({
            ...right,
            label,
            items: nonEmptyGroups.map(g => ({label: g.title, to: first(g.pages), className: 'handbook-entry'})),
          });
        }
      } else if (node.pages && node.pages.length > 0) {
        items.push({...right, label, to: first(node.pages)});
      }
    } else {
      items.push(node.id === 'github'
        ? {...right, href: node.href, className: 'header-github-link', 'aria-label': `${label} 源码`}
        : {...right, label, href: node.href});
    }
  }
  return {title, items};
}

import {useMemo, useSyncExternalStore} from 'react';
import DocSidebar from '@theme-original/DocSidebar';
import type {Props} from '@theme/DocSidebar';
import {sidebarRevision, subscribeToSidebarReset} from '../../sidebar-expansion';

function numberArticles(sidebar: Props['sidebar']): Props['sidebar'] {
  let n = 0;
  const walk = (items: Props['sidebar']): Props['sidebar'][number][] => items.map(item =>
    item.type === 'category' ? {...item, items: walk(item.items)}
      : item.type === 'link' && item.docId ? {...item, label: `${++n}. ${item.label}`} : item);
  return walk(sidebar);
}

export default function DocSidebarWithExpansion(props: Props) {
  const revision = useSyncExternalStore(subscribeToSidebarReset, sidebarRevision, () => 0);
  const sidebar = useMemo(() => numberArticles(props.sidebar), [props.sidebar]);
  return <DocSidebar key={revision} {...props} sidebar={sidebar} />;
}

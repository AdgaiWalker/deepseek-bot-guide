import {useMemo, useSyncExternalStore} from 'react';
import DocSidebar from '@theme-original/DocSidebar';
import type {Props} from '@theme/DocSidebar';
import {sidebarRevision, subscribeToSidebarReset} from '../../sidebar-expansion';

function numberArticles(sidebar: Props['sidebar']): Props['sidebar'] {
  let position = 0;

  function numberItems(items: Props['sidebar']): Props['sidebar'][number][] {
    return items.map(item => {
      if (item.type === 'category') return {...item, items: numberItems(item.items)};
      if (item.type === 'link' && item.docId) {
        position += 1;
        return {...item, label: `${position}. ${item.label}`};
      }
      return item;
    });
  }

  return numberItems(sidebar);
}

export default function DocSidebarWithExpansion(props: Props) {
  const revision = useSyncExternalStore(subscribeToSidebarReset, sidebarRevision, () => 0);
  const sidebar = useMemo(() => numberArticles(props.sidebar), [props.sidebar]);
  return <DocSidebar key={revision} {...props} sidebar={sidebar} />;
}

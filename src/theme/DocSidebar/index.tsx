import {useSyncExternalStore} from 'react';
import DocSidebar from '@theme-original/DocSidebar';
import type {Props} from '@theme/DocSidebar';
import {sidebarRevision, subscribeToSidebarReset} from '../../sidebar-expansion';

export default function DocSidebarWithExpansion(props: Props) {
  const revision = useSyncExternalStore(subscribeToSidebarReset, sidebarRevision, () => 0);
  return <DocSidebar key={revision} {...props} />;
}

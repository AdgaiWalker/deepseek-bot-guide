import {useActiveDocContext} from '@docusaurus/plugin-content-docs/client';
import DefaultNavbarItem from '@theme-original/NavbarItem/DefaultNavbarItem';
import type {Props} from '@theme/NavbarItem/DefaultNavbarItem';
import {handbookGroup} from '../../../handbook-navigation';
import {resetSidebarExpansion} from '../../../sidebar-expansion';

export default function NavbarItemWithSidebarExpansion(props: Props) {
  return props.className === 'handbook-entry'
    ? <HandbookNavbarItem {...props} />
    : <DefaultNavbarItem {...props} />;
}

function HandbookNavbarItem(props: Props) {
  const {activeDoc} = useActiveDocContext(undefined);
  const group = handbookGroup(activeDoc?.id);
  return (
    <DefaultNavbarItem {...props}
      isActive={match => Boolean(match) || (group !== undefined && group === props.label)}
      onClick={event => {
        props.onClick?.(event);
        if (!event.defaultPrevented && event.button === 0
          && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          resetSidebarExpansion();
        }
      }} />
  );
}

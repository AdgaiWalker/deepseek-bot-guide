import DefaultNavbarItem from '@theme-original/NavbarItem/DefaultNavbarItem';
import type {Props} from '@theme/NavbarItem/DefaultNavbarItem';
import {resetSidebarExpansion} from '../../../sidebar-expansion';

export default function NavbarItemWithSidebarExpansion(props: Props) {
  if (props.className !== 'handbook-entry') return <DefaultNavbarItem {...props} />;

  return (
    <DefaultNavbarItem {...props} onClick={event => {
      props.onClick?.(event);
      if (!event.defaultPrevented && event.button === 0
        && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        resetSidebarExpansion();
      }
    }} />
  );
}

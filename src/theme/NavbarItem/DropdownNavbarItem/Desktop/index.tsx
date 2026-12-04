import {useRef} from 'react';
import NavbarItem from '@theme/NavbarItem';
import type {Props} from '@theme/NavbarItem/DropdownNavbarItem/Desktop';

export default function DropdownNavbarItemDesktop({items, label}: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  function close() {
    if (details.current) details.current.open = false;
  }

  return (
    <details
      ref={details}
      className="navbar__item dropdown dropdown--right guide-menu"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          close();
          trigger.current?.focus();
        }
      }}>
      <summary ref={trigger} className="navbar__link guide-menu__trigger">{label}</summary>
      <ul className="dropdown__menu">
        {items.map(item => (
          <NavbarItem
            key={item.to ?? item.href}
            isDropdownItem
            activeClassName="dropdown__link--active"
            {...item}
            onClick={close}
          />
        ))}
      </ul>
    </details>
  );
}

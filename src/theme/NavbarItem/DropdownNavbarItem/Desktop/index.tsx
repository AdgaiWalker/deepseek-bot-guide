import {useCallback, useEffect, useRef} from 'react';
import {translate} from '@docusaurus/Translate';
import NavbarItem from '@theme/NavbarItem';
import type {Props} from '@theme/NavbarItem/DropdownNavbarItem/Desktop';
import {ChevronDown} from 'lucide-react';

export default function DropdownNavbarItemDesktop({items, label}: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const timer = useRef<number>(undefined);
  const preview = useRef(false);
  const isLocaleMenu = items.some(item => 'lang' in item && Boolean(item.lang));
  const activeLocale = isLocaleMenu
    ? items.find(item => typeof item.className === 'string' && item.className.includes('dropdown__link--active'))?.label
    : undefined;
  const localeGroupLabel = isLocaleMenu
    ? translate({id: 'theme.navbar.mobileLanguageDropdown.label', message: 'Languages'})
    : undefined;
  const triggerLabel = isLocaleMenu
    ? (typeof activeLocale === 'string' && activeLocale ? `${localeGroupLabel} · ${activeLocale}` : localeGroupLabel)
    : undefined;
  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    if (details.current) details.current.open = false;
    preview.current = false;
  }, []);

  useEffect(() => {
    const outside = (e: Event) => {if (!details.current?.contains(e.target as Node)) close();};
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || !details.current?.open) return;
      e.preventDefault();
      close();
      trigger.current?.focus({preventScroll: true});
    };
    document.addEventListener('pointerdown', outside);
    // WebKit blurs summary with no relatedTarget before clicking an inner link; only close on known outside focus.
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [close]);

  return (
    <details ref={details} name="guide-navigation" data-locale-menu={isLocaleMenu || undefined}
      className="navbar__item dropdown dropdown--right guide-menu"
      onPointerEnter={e => {
        if (e.pointerType !== 'mouse') return;
        window.clearTimeout(timer.current);
        const menu = e.currentTarget;
        if (!menu.open) timer.current = window.setTimeout(() => {
          if (document.querySelector('dialog[open]')) return;
          preview.current = true;
          menu.open = true;
        }, 120);
      }}
      onPointerLeave={e => {
        if (e.pointerType !== 'mouse') return;
        window.clearTimeout(timer.current);
        if (!e.currentTarget.querySelector(':focus-visible')) timer.current = window.setTimeout(close, 220);
      }}>
      <summary ref={trigger} className="navbar__link guide-menu__trigger"
        aria-label={triggerLabel} title={triggerLabel}
        onClick={e => {
          window.clearTimeout(timer.current);
          if (preview.current && details.current?.open) e.preventDefault();
          preview.current = false;
        }}
        onKeyDown={e => {
          if (e.key !== 'ArrowDown' || !details.current) return;
          e.preventDefault();
          details.current.open = true;
          details.current.querySelector('a')?.focus();
        }}>
        <span className="guide-menu__label">{label}</span>
        <ChevronDown className="guide-menu__chevron" size={15} strokeWidth={2} aria-hidden="true" />
      </summary>
      <ul className="dropdown__menu">
        {items.map(item => (
          <NavbarItem key={item.to ?? item.href} isDropdownItem activeClassName="dropdown__link--active" {...item} onClick={close} />
        ))}
      </ul>
    </details>
  );
}

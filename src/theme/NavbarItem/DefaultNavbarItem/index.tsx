import {useActiveDocContext} from '@docusaurus/plugin-content-docs/client';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import DefaultNavbarItem from '@theme-original/NavbarItem/DefaultNavbarItem';
import type {Props} from '@theme/NavbarItem/DefaultNavbarItem';
import {docBase, handbookGroupId} from '../../../handbook-navigation';
import {readingPoint} from '../../../knowledge/reading';
import {setRecord, type Locale} from '../../../knowledge/records';
import {resetSidebarExpansion} from '../../../sidebar-expansion';

const plainClick = (e: React.MouseEvent) =>
  !e.defaultPrevented && !e.button && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;

export default function NavbarItemWithSidebarExpansion(props: Props) {
  if (props.lang) return <LanguageItem {...props} />;
  return props.className === 'handbook-entry' ? <HandbookNavbarItem {...props} /> : <DefaultNavbarItem {...props} />;
}

function HandbookNavbarItem(props: Props) {
  const group = handbookGroupId(useActiveDocContext(undefined).activeDoc?.id);
  const target = handbookGroupId(props.to?.split(`/${docBase}/`)[1]);
  return (
    <DefaultNavbarItem {...props}
      isActive={match => Boolean(match) || (group !== undefined && group === target)}
      onClick={e => {props.onClick?.(e); if (plainClick(e)) resetSidebarExpansion();}} />
  );
}

function LanguageItem(props: Props) {
  const {i18n} = useDocusaurusContext();
  const {activeDoc} = useActiveDocContext(undefined);
  return <DefaultNavbarItem {...props} onClick={e => {
    if (plainClick(e)) {
      const lang = i18n.locales.find(code => i18n.localeConfigs[code].htmlLang === props.lang);
      if (lang) setRecord('locale', lang as Locale);
      if (activeDoc && !e.currentTarget.hash && window.scrollY > 64) {
        const {anchor} = readingPoint(activeDoc.id);
        if (anchor) e.currentTarget.hash = anchor;
      }
    }
    props.onClick?.(e);
  }} />;
}

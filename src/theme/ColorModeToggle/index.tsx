import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {translate} from '@docusaurus/Translate';
import type {Props} from '@theme/ColorModeToggle';
import {Moon, Sun} from 'lucide-react';
import Preferences, {bindPreferencesHost} from '../../components/Preferences';
import {getRecord, observe} from '../../knowledge/records';
import s from './styles.module.css';

export default function ReadingAppearance({className, value, onChange}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const appearance = translate({message: '阅读外观'});
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystemDark(query.matches);
    sync();
    query.addEventListener('change', sync);
    const syncQuiet = () => document.documentElement.toggleAttribute('data-quiet', !!getRecord('quiet'));
    syncQuiet();
    const stop = observe(['quiet'], syncQuiet);
    let unbind: (() => void) | undefined;
    if (!rootRef.current?.closest('.navbar-sidebar')) {
      unbind = bindPreferencesHost(trigger => {
        if (document.querySelector('dialog[open]')) return;
        returnTo.current = trigger ?? (
          document.activeElement instanceof HTMLElement && document.activeElement !== document.body
            ? document.activeElement
            : null
        );
        setOpen(true);
      });
    }
    return () => {
      unbind?.();
      query.removeEventListener('change', sync);
      stop();
    };
  }, []);

  return (
    <div ref={rootRef} className={className}>
      <div className={s.controls}>
        <button type="button" className={s.action} data-appearance={value ?? 'system'}
          role="switch" aria-checked={value ? value === 'dark' : systemDark} title={appearance} aria-label={appearance}
          onClick={() => onChange(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}>
          <span className={s.track} aria-hidden="true">
            <span className={s.knob}><Sun className={s.sun} size={13} /><Moon className={s.moon} size={13} /></span>
          </span>
        </button>
      </div>
      {open && typeof document !== 'undefined' && createPortal(
        <Preferences theme={value} changeTheme={onChange} onClose={() => {
          const target = returnTo.current;
          returnTo.current = null;
          setOpen(false);
          if (!document.querySelector('dialog[open]') && target?.isConnected) {
            target.focus({preventScroll: true});
          }
        }} />,
        document.body,
      )}
    </div>
  );
}

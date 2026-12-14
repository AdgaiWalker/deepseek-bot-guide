import {useEffect, useRef, useState} from 'react';
import {translate} from '@docusaurus/Translate';
import type {Props} from '@theme/ColorModeToggle';
import {Ellipsis, Moon, Sun} from 'lucide-react';
import Preferences from '../../components/Preferences';
import {getRecord, observe} from '../../knowledge/records';
import s from './styles.module.css';

export default function ReadingAppearance({className, value, onChange}: Props) {
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const appearance = translate({message: '阅读外观'});
  const settings = translate({message: '偏好与本地记录'});
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystemDark(query.matches);
    sync();
    query.addEventListener('change', sync);
    const syncQuiet = () => document.documentElement.toggleAttribute('data-quiet', !!getRecord('quiet'));
    syncQuiet();
    const stop = observe(['quiet'], syncQuiet);
    return () => {
      query.removeEventListener('change', sync);
      stop();
    };
  }, []);

  return (
    <div className={className}>
      <div className={s.controls}>
        <button type="button" className={s.action} data-appearance={value ?? 'system'}
          role="switch" aria-checked={value ? value === 'dark' : systemDark} title={appearance} aria-label={appearance}
          onClick={() => onChange(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}>
          <span className={s.track} aria-hidden="true">
            <span className={s.knob}><Sun className={s.sun} size={13} /><Moon className={s.moon} size={13} /></span>
          </span>
        </button>
        <button type="button" ref={more} className={s.action} aria-label={settings} title={settings}
          aria-haspopup="dialog" aria-expanded={open}
          onClick={() => {if (!document.querySelector('dialog[open]')) setOpen(true);}}>
          <Ellipsis size={20} aria-hidden="true" />
        </button>
        {open && <Preferences theme={value} changeTheme={onChange} onClose={() => {
          setOpen(false);
          if (!document.querySelector('dialog[open]')) more.current?.focus({preventScroll: true});
        }} />}
      </div>
    </div>
  );
}

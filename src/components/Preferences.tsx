import {useEffect, useRef, useState} from 'react';
import {translate} from '@docusaurus/Translate';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import type {Props as Toggle} from '@theme/ColorModeToggle';
import {X} from 'lucide-react';
import {fitsHandbook, maxBackupBytes} from '../domain/profile';
import {
  clearRecords, getRecord, groups, importRecords, languages, parseBackup, savedSearch,
  setRecord, setRemember, snapshot, type Category,
} from '../knowledge/records';
import {useKnowledge} from './useKnowledge';
import s from './preferences.module.css';

const titles = {
  progress: translate({message: '阅读和清单'}),
  garden: translate({message: '花园和回访'}),
  search: translate({message: '搜索词'}),
  updates: translate({message: '关注的更新'}),
  appearance: translate({message: '外观和语言'}),
  all: translate({message: '全部记录'}),
};
const skyNames = [
  translate({message: '晴空原野'}), translate({message: '落日海岸'}), translate({message: '星夜漫游'}),
  translate({message: '晨曦薄雾'}), translate({message: '深夜月光'}),
];
const categories = Object.keys(groups) as Category[];
const title = translate({message: '偏好与本地记录'});
const unavailable = translate({message: '浏览器未能保存更改。'});
type Backup = ReturnType<typeof snapshot>;
type Operation = {clear: Category | 'all'} | {import: Backup};

function download(data: Backup) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'}));
  Object.assign(document.createElement('a'), {href: url, download: 'goodloop.json'}).click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type PreferencesOpener = (trigger?: HTMLElement | null) => void;
let preferencesOpener: PreferencesOpener | undefined;

export function bindPreferencesHost(opener: PreferencesOpener) {
  preferencesOpener = opener;
  return () => {
    if (preferencesOpener === opener) preferencesOpener = undefined;
  };
}

export function openPreferences(trigger?: HTMLElement | null) {
  if (typeof document !== 'undefined' && document.querySelector('dialog[open]')) return;
  preferencesOpener?.(trigger);
}

export default function Preferences({theme, changeTheme, onClose}: {
  theme: Toggle['value']; changeTheme: Toggle['onChange']; onClose: () => void;
}) {
  const {i18n: {localeConfigs, currentLocale}} = useDocusaurusContext();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const confirm = useRef<HTMLDivElement>(null);
  const handbook = useKnowledge();
  const {outline, checklistVersion, checklistCount} = handbook;
  const [operation, setOperation] = useState<Operation>();
  const [error, setError] = useState('');
  const [, refresh] = useState(0);

  useEffect(() => {
    const el = dialog.current;
    if (!el || el.open) return;
    if (document.querySelector('dialog[open]')) {
      onClose();
      return;
    }
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {if (operation) confirm.current?.querySelector('button')?.focus();}, [operation]);

  function feedback(saved: boolean) {
    setError(saved ? '' : unavailable);
    refresh(n => n + 1);
  }

  function exportBackup() {
    try {
      download(snapshot(theme));
      setError('');
    } catch {
      setError(translate({message: '无法完整读取本地记录，未导出文件。'}));
    }
  }

  async function load(input: File) {
    const backup = input.size < maxBackupBytes && parseBackup(await input.text().catch(() => ''));
    if (!dialog.current?.open) return;
    if (!backup || !fitsHandbook(backup, handbook)) {
      setError(translate({message: '文件无效或清单版本不同，原记录已保留。'}));
      return;
    }
    setError('');
    setOperation({import: backup});
  }

  function apply() {
    if (!operation) return;
    if ('clear' in operation) {
      if (operation.clear === 'appearance' || operation.clear === 'all') changeTheme(null);
      feedback(clearRecords(operation.clear));
    } else {
      const ok = importRecords(operation.import);
      if (ok) changeTheme(operation.import.theme);
      feedback(ok);
    }
    setOperation(undefined);
  }

  function preview(category: Category): string[] {
    if (category === 'progress') {
      const reading = getRecord('reading'), checks = getRecord('checks');
      const doc = reading && Object.hasOwn(outline, reading.doc) ? outline[reading.doc] : undefined;
      return [
        doc && [doc[''], reading!.anchor && Object.hasOwn(doc, reading!.anchor) && doc[reading!.anchor]].filter(Boolean).join(' · '),
        checks?.version === checklistVersion && translate({message: '已核对 {count} 项'},
          {count: String(checks.selected.filter(n => n < checklistCount).length)}),
      ].filter(Boolean) as string[];
    }
    if (category === 'garden') {
      const visit = getRecord('visit'), blooms = getRecord('garden');
      return [
        blooms?.length && translate({message: '种下了 {count} 朵花'}, {count: String(blooms.length)}),
        visit !== undefined && `${translate({message: '上次来访'})} · ${new Date(visit * 86400000).toLocaleDateString(currentLocale, {timeZone: 'UTC'})}`,
      ].filter(Boolean) as string[];
    }
    if (category === 'updates') {
      const watch = getRecord('watch');
      return watch ? [`${outline['review-bot']?.[''] ?? outline['log']?.[''] ?? '复核 Bot'} · ${watch.baseline}`] : [];
    }
    if (category === 'search') {
      return languages.flatMap(lang => {
        const term = savedSearch(lang);
        return term ? [`${localeConfigs[lang].label} · ${term}`] : [];
      });
    }
    const locale = getRecord('locale'), sky = getRecord('sky');
    return [
      locale && localeConfigs[locale].label,
      theme && (theme === 'light' ? translate({message: '浅色'}) : translate({message: '深色'})),
      sky !== undefined && skyNames[sky],
      getRecord('quiet') && translate({message: '减少动态效果'}),
      getRecord('ambience') && translate({message: '恢复环境音'}),
    ].filter(Boolean) as string[];
  }

  const toggles: [string, boolean, (on: boolean) => boolean][] = [
    [translate({message: '减少动态效果'}), !!getRecord('quiet'), on => setRecord('quiet', on || undefined)],
    [translate({message: '下次保留阅读和清单进度'}), !!getRecord('remember'), setRemember],
    [translate({message: '在当前标签页记住搜索词'}), !getRecord('noSearch'),
      on => setRecord('noSearch', !on || undefined) && (on || clearRecords('search'))],
  ];

  return (
    <dialog ref={dialog} className={s.dialog} aria-label={title}
      onClose={e => {if (!e.currentTarget.open) onClose();}}
      onCancel={e => {
        if (operation) {
          e.preventDefault();
          setOperation(undefined);
        }
      }}
      onClick={e => {if (e.target === e.currentTarget) e.currentTarget.close();}}>
      <div className={s.panel}>
        <header>
          <h2>{title}</h2>
          <button className={s.close} type="button" aria-label={translate({message: '关闭'})}
            onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
        </header>
        {operation ? (
          <div ref={confirm} className={s.confirm}>
            {'clear' in operation ? <>
              <strong>{translate({message: '清除「{category}」？'}, {category: titles[operation.clear]})}</strong>
              <p>{translate({message: '此浏览器中的这些记录会被删除，无法撤销。'})}</p>
            </> : <>
              <strong>{translate({message: '导入并覆盖同类记录？'})}</strong>
              {operation.import.records.watch && <p>{translate({message: '导入会恢复对复核 Bot 更新的关注。'})}</p>}
              <pre>{JSON.stringify(operation.import, null, 2)}</pre>
            </>}
            <div className={s.actions}>
              <button type="button" onClick={() => setOperation(undefined)}>{translate({message: '取消'})}</button>
              <button type="button" className={s.danger} onClick={apply}>
                {'clear' in operation ? translate({message: '确认清除'}) : translate({message: '确认导入'})}
              </button>
            </div>
          </div>
        ) : <>
          <label>{translate({message: '阅读外观'})}
            <select value={theme ?? 'system'} onChange={e => changeTheme(e.target.value === 'system' ? null : e.target.value as 'light' | 'dark')}>
              <option value="system">{translate({message: '跟随系统'})}</option>
              <option value="light">{translate({message: '浅色'})}</option>
              <option value="dark">{translate({message: '深色'})}</option>
            </select>
          </label>
          {toggles.map(([label, checked, onChange]) => (
            <label key={label}>{label}<input type="checkbox" checked={checked} onChange={e => feedback(onChange(e.target.checked))} /></label>
          ))}
          <p>{translate({message: '记录只在当前浏览器中。无痕窗口关闭或清除站点数据后可能丢失。'})}</p>
          <details className={s.records}>
            <summary>{translate({message: '查看本地记录'})}</summary>
            {categories.map(category => {
              const record = preview(category);
              return <details key={category}>
                <summary>{titles[category]}</summary>
                {record.length ? <>
                  {record.map((line, i) => <p key={i}>{line}</p>)}
                  <button type="button" className={s.danger} onClick={() => setOperation({clear: category})}>
                    {translate({message: '清除这类记录'})}
                  </button>
                </> : <p>{translate({message: '暂无记录'})}</p>}
              </details>;
            })}
            <p>{translate({message: 'JSON 包含进度、花园、外观与关注，不含搜索词和本次时段。'})}</p>
            <div className={s.actions}>
              <button type="button" onClick={exportBackup}>{translate({message: '导出 JSON'})}</button>
              <input hidden type="file" ref={file} accept=".json,application/json" onChange={e => {
                const selected = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (selected) void load(selected);
              }} />
              <button type="button" onClick={() => file.current?.click()}>{translate({message: '导入 JSON'})}</button>
              <button type="button" className={s.danger} onClick={() => setOperation({clear: 'all'})}>
                {translate({message: '全部清除'})}
              </button>
            </div>
          </details>
        </>}
        {error && <p role="status" className={s.danger}>{error}</p>}
      </div>
    </dialog>
  );
}

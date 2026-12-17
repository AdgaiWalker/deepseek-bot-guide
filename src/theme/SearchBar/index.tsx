import {Fragment, useCallback, useEffect, useId, useMemo, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {useHistory} from '@docusaurus/router';
import {translate} from '@docusaurus/Translate';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {ArrowLeft, ChevronRight, Delete, FileText, Hash, Search} from 'lucide-react';
import {openPreferences} from '../../components/Preferences';
import type {SearchRecord} from '../../knowledge/public';
import {saveSearch, savedSearch, type Locale} from '../../knowledge/records';
import type {SearchHit, SiteSearch} from '../../knowledge/site-search';
import {buildRepoIssueUrl, trackSignal} from '../../knowledge/telemetry';
import styles from './styles.module.css';

type SearchTools = Pick<typeof import('../../knowledge/site-search'), 'matchParts' | 'matchExcerpt'> & {find: SiteSearch};
let loading: Promise<SearchTools> | undefined;

// Hover, focus and keyboard entry share one load and one 6s deadline.
function loadSearch() {
  if (loading) return loading;
  let timer: number;
  const timeout = new Promise<never>((_, reject) => {timer = window.setTimeout(() => reject(Error('Search timed out')), 6000);});
  const request = Promise.all([
    import('@generated/diybot-knowledge/default/search-index.json'),
    import('../../knowledge/site-search'),
  ]).then(([{default: catalog}, {createSiteSearch, matchParts, matchExcerpt}]) =>
    ({find: createSiteSearch(catalog), matchParts, matchExcerpt}));
  return loading = Promise.race([request, timeout])
    .finally(() => window.clearTimeout(timer))
    .catch(err => {loading = undefined; throw err;});
}

export default function SearchBar() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const compositionEnd = useRef(-Infinity);
  const inputId = useId(), listId = useId();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [tools, setTools] = useState<SearchTools>();
  const [failed, setFailed] = useState(false);
  const locale = useDocusaurusContext().i18n.currentLocale as Locale;
  const history = useHistory();
  const searchTerm = query.trim();
  const reportedZeroHits = useRef<Set<string>>(new Set());
  const results = useMemo(() => tools && searchTerm
    ? tools.find(searchTerm).map(hit => renderHit(hit, tools)) : [], [tools, searchTerm]);

  useEffect(() => {
    if (!tools || searchTerm.length < 2 || results.length > 0) return;
    const key = `${locale}:${searchTerm.toLowerCase()}`;
    if (reportedZeroHits.current.has(key)) return;
    const timer = window.setTimeout(() => {
      reportedZeroHits.current.add(key);
      trackSignal({type: 'search_zero_hit', path: window.location.pathname, locale, query: searchTerm});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [tools, searchTerm, results.length, locale]);

  const prepare = useCallback(() => {
    if (tools) return;
    setFailed(false);
    loadSearch().then(setTools, () => setFailed(true));
  }, [tools]);

  const open = useCallback(() => {
    if (!dialog.current?.open) {
      if (document.querySelector('dialog[open]')) return;
      const active = document.activeElement;
      returnTo.current = active instanceof HTMLElement && active !== document.body ? active : trigger.current;
      setQuery(savedSearch(locale));
      compositionEnd.current = -Infinity;
      setSelected(0);
      dialog.current?.showModal();
      prepare();
      input.current?.select();
    }
    input.current?.focus();
  }, [locale, prepare]);

  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.isComposing || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      open();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [open]);

  const dismiss = () => {returnTo.current = null; dialog.current?.close();};
  function changeQuery(value: string) {
    setQuery(value);
    saveSearch(locale, value);
    setSelected(0);
    list.current?.scrollTo(0, 0);
  }
  const isComposing = (e: React.KeyboardEvent) => e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229;

  return <>
    <button type="button" ref={trigger} className={styles.trigger}
      onPointerEnter={prepare} onFocus={prepare} aria-label={translate({message: '搜索'})} aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K" onClick={e => {e.currentTarget.focus({preventScroll: true}); open();}}>
      <Search size={16} aria-hidden="true" />
      <span className={styles.label}>{translate({message: '搜索'})}</span>
      <kbd className={styles.shortcut}>⌘ K</kbd>
    </button>
    <dialog ref={dialog} className={styles.dialog} aria-label={translate({message: '搜索全站内容'})}
      onClose={() => {if (!dialog.current?.open && returnTo.current?.isConnected) returnTo.current.focus({preventScroll: true});}}
      onClick={e => {if (e.target === e.currentTarget) e.currentTarget.close();}}
      onKeyDown={e => {
        if (e.key === 'Escape' && !isComposing(e)) {
          e.preventDefault();
          e.currentTarget.close();
        }
      }}>
      <div className={styles.panel}>
        <form noValidate role="search" className={styles.form} onSubmit={e => {
          e.preventDefault();
          if (performance.now() - compositionEnd.current < 500 || !results[selected]) return;
          const record: SearchRecord = results[selected].record;
          dismiss();
          if (record.file) window.location.assign(record.href); else history.push(record.href);
        }}>
          <label htmlFor={inputId} className={styles.searchIcon}><Search size={18} aria-hidden="true" /></label>
          <button type="button" className={`${styles.iconButton} ${styles.back}`} aria-label={translate({message: '关闭搜索'})}
            onClick={() => dialog.current?.close()}><ArrowLeft size={18} aria-hidden="true" /></button>
          <input id={inputId} ref={input} className={styles.input} type="search" role="combobox"
            aria-label={translate({message: '搜索全站内容'})} aria-expanded={results.length > 0} aria-controls={listId}
            aria-activedescendant={results[selected] ? `${listId}-${selected}` : undefined}
            aria-autocomplete="list" placeholder={translate({message: '搜索'})} autoComplete="off" autoCapitalize="off"
            enterKeyHint="go" spellCheck={false} maxLength={64} value={query}
            onCompositionStart={() => {compositionEnd.current = Infinity;}}
            onCompositionEnd={() => {compositionEnd.current = performance.now();}}
            onChange={e => changeQuery(e.target.value)}
            onKeyDown={e => {
              if (isComposing(e) || (e.key === 'Enter' && performance.now() - compositionEnd.current < 500)) {
                if (e.key === 'Enter') e.preventDefault();
                return;
              }
              if (!results.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
              e.preventDefault();
              const next = (selected + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
              setSelected(next);
              list.current?.children[next]?.scrollIntoView({block: 'nearest'});
            }} />
          <button type="button" className={styles.iconButton} title={translate({message: '清空搜索'})}
            aria-label={translate({message: '清空搜索'})} disabled={!query}
            onClick={() => {changeQuery(''); input.current?.focus();}}>
            <Delete size={18} aria-hidden="true" />
          </button>
        </form>
        <ul id={listId} ref={list} role="listbox" aria-label={translate({message: '搜索结果'})} className={styles.results} hidden={!results.length}>
          {results.map(({record, label, content}, index) => {
            const opts = {
              id: `${listId}-${index}`, role: 'option', 'aria-selected': selected === index, 'aria-label': label,
              tabIndex: -1, className: styles.result, onClick: dismiss, onMouseEnter: () => setSelected(index),
            };
            return <li key={record.href} role="presentation">
              {record.file ? <a href={record.href} {...opts}>{content}</a>
                : <Link to={record.href} autoAddBaseUrl={false} {...opts}>{content}</Link>}
            </li>;
          })}
        </ul>
        {failed ? <p role="status" className={styles.empty}>
          {translate({message: '搜索索引加载失败。'})}
          <button type="button" onClick={prepare}>{translate({message: '重试'})}</button>
          <Link to="/start/handbook" onClick={dismiss}>{translate({message: '浏览手册'})}</Link>
        </p> : searchTerm && !results.length && <p className={styles.empty} role="status">
          {tools ? <>
            {translate({message: '没有找到「{searchTerm}」'}, {searchTerm})}{' '}
            <a
              href={buildRepoIssueUrl(`[新场景] 希望补充：${searchTerm}`)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {translate({id: 'search.requestTopic', message: '提个新场景 →'})}
            </a>
          </> : translate({message: '正在加载搜索索引…'})}
        </p>}
        <div className={styles.footerBar}>
          <div className={styles.hint} aria-hidden="true">
            <span><kbd>↑</kbd> <kbd>↓</kbd> {translate({message: '切换'})}</span>
            <span><kbd>↵</kbd> {translate({message: '打开'})}</span>
            <span><kbd>Esc</kbd> {translate({message: '关闭'})}</span>
          </div>
          <button
            type="button"
            className={styles.preferencesBtn}
            aria-haspopup="dialog"
            onClick={() => {
              const opener = returnTo.current?.isConnected ? returnTo.current : trigger.current;
              dismiss();
              openPreferences(opener);
            }}>
            {translate({message: '偏好与本地记录'})}
          </button>
        </div>
      </div>
    </dialog>
  </>;
}

// Selection changes never need to rebuild or highlight the same excerpt.
function renderHit({record, terms}: SearchHit, {matchParts, matchExcerpt}: SearchTools) {
  const parents = record.section ? [record.title, ...(record.parents ?? [])] : [];
  const title = record.section ?? record.title;
  const body = record.text && !matchParts([...parents, title].join(' '), terms).some(p => p.matched)
    ? matchExcerpt(record.text, terms) : '';
  const excerpt = body ? matchParts(body, terms) : [];
  const marks = (parts: ReturnType<SearchTools['matchParts']>) =>
    parts.map((p, i) => p.matched ? <mark key={i}>{p.text}</mark> : <Fragment key={i}>{p.text}</Fragment>);
  const content = <>
    <span className={styles.trail}>
      {record.section ? <Hash size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
      {parents.map((parent, d) => <Fragment key={d}>
        <span className={styles.parent}>{marks(matchParts(parent, terms))}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </Fragment>)}
      <span className={styles.resultTitle}>{marks(matchParts(title, terms))}</span>
      {record.file && <span className={styles.fileType}>Markdown</span>}
    </span>
    {excerpt.some(p => p.matched) && <span className={styles.excerpt}>{marks(excerpt)}</span>}
  </>;
  return {record, label: [...parents, title].join(' › '), content};
}

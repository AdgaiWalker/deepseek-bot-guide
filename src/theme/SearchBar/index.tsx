import {Fragment, useCallback, useEffect, useId, useMemo, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {useHistory} from '@docusaurus/router';
import {ArrowLeft, ChevronRight, Delete, FileText, Hash, List, Search} from 'lucide-react';
import type {SearchRecord} from '../../knowledge/public';
import type {SiteSearch} from '../../knowledge/site-search';
import styles from './styles.module.css';

const queryKey = 'diybot:search-query';
const detailKey = 'diybot:search-details';

type SearchTools = Pick<typeof import('../../knowledge/site-search'), 'matchParts' | 'matchExcerpt'> & {find: SiteSearch};
let loadingSearch: Promise<SearchTools> | undefined;

function loadSearch() {
  return loadingSearch ??= Promise.all([
    import('@generated/diybot-knowledge/default/search-index.json'),
    import('../../knowledge/site-search'),
  ]).then(([{default: records}, {createSiteSearch, matchParts, matchExcerpt}]) => ({
    find: createSiteSearch(records), matchParts, matchExcerpt,
  })).catch(error => {
    loadingSearch = undefined;
    throw error;
  });
}

function savedPreference(key: string) {
  try {
    return (key === queryKey ? sessionStorage : localStorage).getItem(key);
  } catch {
    return null;
  }
}

function rememberPreference(key: string, value: string) {
  try {
    (key === queryKey ? sessionStorage : localStorage).setItem(key, value);
  } catch {
    // The modal can still search with storage disabled.
  }
}

export default function SearchBar() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const inputId = useId();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [detailed, setDetailed] = useState(false);
  const [selected, setSelected] = useState(0);
  const [tools, setTools] = useState<SearchTools>();
  const [failed, setFailed] = useState(false);
  const history = useHistory();
  const searchTerm = query.trim();
  const results = useMemo(() => searchTerm ? tools?.find(searchTerm) ?? [] : [], [searchTerm, tools]);

  const prepare = useCallback(() => {
    setFailed(false);
    loadSearch().then(setTools, () => setFailed(true));
  }, []);

  const open = useCallback(() => {
    if (!dialog.current?.open) {
      setQuery(current => savedPreference(queryKey) ?? current);
      setDetailed(current => (savedPreference(detailKey) ?? String(current)) === 'true');
      setSelected(0);
      dialog.current?.showModal();
      prepare();
      input.current?.select();
    }
    input.current?.focus();
  }, [prepare]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      open();
    }

    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [open]);

  function changeQuery(value: string) {
    setQuery(value);
    rememberPreference(queryKey, value);
    setSelected(0);
    list.current?.scrollTo(0, 0);
  }

  function selectResult(result: SearchRecord) {
    dialog.current?.close();
    if (result.file) window.location.assign(result.href);
    else history.push(result.href);
  }

  function highlighted(text: string, terms: string[]) {
    return tools?.matchParts(text, terms).map((part, index) => part.matched
      ? <mark key={index}>{part.text}</mark> : <Fragment key={index}>{part.text}</Fragment>);
  }

  return (
    <>
      <button type="button" className={styles.trigger} aria-label="搜索" aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K" onClick={open}>
        <Search size={16} aria-hidden="true" />
        <span className={styles.label}>搜索</span>
        <kbd className={styles.shortcut}>⌘ K</kbd>
      </button>
      <dialog ref={dialog} className={styles.dialog} aria-label="搜索全站内容"
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
            event.preventDefault();
            event.currentTarget.close();
          }
        }}>
        <div className={styles.panel}>
          <form role="search" className={styles.form} onSubmit={event => {
            event.preventDefault();
            if (results[selected]) selectResult(results[selected].record);
          }}>
            <label htmlFor={inputId} className={styles.searchIcon}><Search size={18} aria-hidden="true" /></label>
            <button type="button" className={`${styles.iconButton} ${styles.back}`} aria-label="关闭搜索"
              onClick={() => dialog.current?.close()}><ArrowLeft size={18} aria-hidden="true" /></button>
            <input id={inputId} ref={input} className={styles.input} type="search" role="combobox"
              aria-label="搜索全站内容" aria-expanded={results.length > 0} aria-controls={listId}
              aria-activedescendant={results[selected] ? `${listId}-${selected}` : undefined}
              aria-autocomplete="list" placeholder="搜索" autoComplete="off" autoCapitalize="off"
              enterKeyHint="go" spellCheck={false} maxLength={64}
              value={query}
              onChange={event => changeQuery(event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
                  if (event.key === 'Enter') event.preventDefault();
                  return;
                }
                if (!results.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
                event.preventDefault();
                const next = (selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
                setSelected(next);
                list.current?.children[next]?.scrollIntoView({block: 'nearest'});
              }} />
            <button type="button" className={styles.iconButton} title="显示正文摘要" aria-label="显示正文摘要"
              aria-pressed={detailed} disabled={!results.length} onClick={() => {
                rememberPreference(detailKey, String(!detailed));
                setDetailed(!detailed);
                input.current?.focus();
              }}><List size={19} aria-hidden="true" /></button>
            <button type="button" className={styles.iconButton} title="清空搜索" aria-label="清空搜索"
              disabled={!query} onClick={() => {changeQuery(''); input.current?.focus();}}>
              <Delete size={18} aria-hidden="true" />
            </button>
          </form>
          <ul id={listId} ref={list} role="listbox" aria-label="搜索结果" className={styles.results} hidden={!results.length}>
            {results.map(({record, terms}, index) => {
              const parents = record.section ? [record.title, ...(record.parents ?? [])] : [];
              const title = record.section ?? record.title;
              const content = <>
                <span className={styles.trail}>
                  {record.section ? <Hash size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                  {parents.map((parent, depth) => <Fragment key={depth}>
                    <span className={styles.parent}>{highlighted(parent, terms)}</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </Fragment>)}
                  <span className={styles.resultTitle}>{highlighted(title, terms)}</span>
                  {record.file && <span className={styles.fileType}>Markdown</span>}
                </span>
                {detailed && record.text && <span className={styles.excerpt}>
                  {highlighted(tools!.matchExcerpt(record.text, terms), terms)}
                </span>}
              </>;
              const options = {id: `${listId}-${index}`, role: 'option', 'aria-selected': selected === index,
                'aria-label': [...parents, title].join(' › '), tabIndex: -1, className: styles.result,
                onClick: () => dialog.current?.close(), onMouseMove: () => setSelected(index)};
              return <li key={record.href} role="presentation">
                {record.file ? <a href={record.href} {...options}>{content}</a>
                  : <Link to={record.href} autoAddBaseUrl={false} {...options}>{content}</Link>}
              </li>;
            })}
          </ul>
          {failed ? <p role="status" className={styles.empty}>搜索索引加载失败。<button type="button" onClick={prepare}>重试</button></p>
            : searchTerm && !results.length && <p className={styles.empty} role="status">
              {tools ? <>没有找到「{searchTerm}」</> : '正在加载搜索索引…'}
            </p>}
          <div className={styles.hint} aria-hidden="true">
            <span><kbd>↑</kbd> <kbd>↓</kbd> 切换</span><span><kbd>↵</kbd> 打开</span><span><kbd>Esc</kbd> 关闭</span>
          </div>
        </div>
      </dialog>
    </>
  );
}

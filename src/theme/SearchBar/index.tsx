import {useEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {useHistory} from '@docusaurus/router';
import useBaseUrl from '@docusaurus/useBaseUrl';
import pages from '../../generated/doc-pages.json';
import styles from './styles.module.css';

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase();
}

const entries = Object.entries(pages).map(([slug, markdown]) => {
  const title = markdown.split('\n', 1)[0].slice(2);
  const content = normalize(markdown.replace(/\]\([^)]+\)/g, ']'));
  return {slug, title, content};
});

export default function SearchBar() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const base = useBaseUrl('/start/');
  const history = useHistory();
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  const results = entries.filter(({content}) => terms.every(term => content.includes(term)));

  function open() {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      open();
    }

    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        aria-label="搜索"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={open}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" />
          <path d="m10.25 10.25 3 3" />
        </svg>
        <span className={styles.label}>搜索</span>
        <kbd className={styles.shortcut}>⌘ K</kbd>
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label="搜索手册"
        onClose={() => setQuery('')}
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.close();
          }
        }}>
        <div className={styles.panel}>
          <form
            role="search"
            className={styles.form}
            onSubmit={event => {
              event.preventDefault();
              if (results.length && terms.length) {
                dialog.current?.close();
                history.push(base + results[0].slug);
              }
            }}>
            <input
              ref={input}
              className={styles.input}
              type="search"
              aria-label="搜索手册内容"
              placeholder="搜索手册内容"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault();
              }}
            />
            <button type="button" className={styles.close} onClick={() => dialog.current?.close()}>
              关闭
            </button>
          </form>
          {results.length > 0 ? (
            <ul className={styles.results}>
              {results.map(result => (
                <li key={result.slug}>
                  <Link to={`/start/${result.slug}`} onClick={() => dialog.current?.close()}>{result.title}</Link>
                </li>
              ))}
            </ul>
          ) : <p className={styles.empty} role="status">没有匹配的内容</p>}
        </div>
      </dialog>
    </>
  );
}

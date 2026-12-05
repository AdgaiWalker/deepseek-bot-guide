import {useEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {useHistory} from '@docusaurus/router';
import {usePluginData} from '@docusaurus/useGlobalData';
import {Search} from 'lucide-react';
import pages from '../../generated/doc-pages.json';
import type {KnowledgePluginData} from '../../knowledge/public';
import styles from './styles.module.css';

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase();
}

const entries = Object.entries(pages).map(([key, markdown]) => {
  const title = markdown.split('\n', 1)[0].slice(2);
  const content = normalize(markdown.replace(/\]\([^)]+\)/g, ']'));
  return {key, title, content};
});

export default function SearchBar() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const {documentPermalinks} = usePluginData('diybot-knowledge') as KnowledgePluginData;
  const history = useHistory();
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  const results = entries.flatMap(({key, title, content}) => {
    const href = documentPermalinks[key];
    return href && terms.every(term => content.includes(term)) ? [{href, title}] : [];
  });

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
        <Search size={16} aria-hidden="true" />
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
                history.push(results[0].href);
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
                <li key={result.href}>
                  <Link to={result.href} autoAddBaseUrl={false} onClick={() => dialog.current?.close()}>{result.title}</Link>
                </li>
              ))}
            </ul>
          ) : <p className={styles.empty} role="status">没有匹配的内容</p>}
        </div>
      </dialog>
    </>
  );
}

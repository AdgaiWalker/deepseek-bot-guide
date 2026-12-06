import {type ReactNode, useEffect, useState} from 'react';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {Check, Copy} from 'lucide-react';
import pages from '@generated/diybot-knowledge/default/articles.json';
import {clipboardMarkdown, documentKey} from '../knowledge/public';
import styles from './taskTools.module.css';

export default function CopyPage({children}: {children: ReactNode}) {
  const [label, setLabel] = useState('Copy page');
  const page = documentKey(useDoc().metadata.permalink);

  useEffect(() => {
    if (label === 'Copy page') return;
    const timer = window.setTimeout(() => setLabel('Copy page'), 1800);
    return () => window.clearTimeout(timer);
  }, [label]);

  async function copyPage() {
    try {
      const {origin} = window.location;
      const markdown = clipboardMarkdown(pages[page], origin);
      await navigator.clipboard.writeText(markdown);
      setLabel('Copied');
    } catch {
      setLabel('Copy failed');
    }
  }

  return (
    <div className={styles.pageHeader}>
      <div className={styles.pageHeaderRow}>
        {children}
        <div className={styles.pageHeaderAction}>
          <button
            type="button"
            className={`button button--secondary button--outline button--sm ${styles.copyPage}`}
            aria-live="polite"
            onClick={copyPage}>
            {label === 'Copied'
              ? <Check size={14} aria-hidden="true" />
              : <Copy size={14} aria-hidden="true" />}
            {label}
          </button>
        </div>
      </div>
    </div>
  );
}

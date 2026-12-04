import {type ReactNode, useEffect, useState} from 'react';
import pages from '../generated/doc-pages.json';
import styles from './taskTools.module.css';

export default function CopyPage({page, children}: {page: keyof typeof pages; children: ReactNode}) {
  const [label, setLabel] = useState('Copy page');

  useEffect(() => {
    if (label === 'Copy page') return;
    const timer = window.setTimeout(() => setLabel('Copy page'), 1800);
    return () => window.clearTimeout(timer);
  }, [label]);

  async function copyPage() {
    try {
      await navigator.clipboard.writeText(pages[page]);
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
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              {label === 'Copied' ? <path d="m3 8 3 3 7-7" /> : (
                <>
                  <path d="M6 3.5H4.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H10" />
                  <rect x="6" y="2" width="4" height="3" rx="1" />
                </>
              )}
            </svg>
            {label}
          </button>
        </div>
      </div>
    </div>
  );
}

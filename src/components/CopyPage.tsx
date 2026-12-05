import {type ReactNode, useEffect, useState} from 'react';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {usePluginData} from '@docusaurus/useGlobalData';
import {Check, Copy} from 'lucide-react';
import pages from '../generated/doc-pages.json';
import {knowledgeMarkdown, type KnowledgeEntry, type PublicKnowledge} from '../knowledge/public';
import styles from './taskTools.module.css';

export default function CopyPage({page, children}: {page: keyof typeof pages; children: ReactNode}) {
  const [label, setLabel] = useState('Copy page');
  const {siteConfig} = useDocusaurusContext();
  const knowledge = usePluginData('diybot-knowledge') as PublicKnowledge;

  useEffect(() => {
    if (label === 'Copy page') return;
    const timer = window.setTimeout(() => setLabel('Copy page'), 1800);
    return () => window.clearTimeout(timer);
  }, [label]);

  async function copyPage() {
    try {
      const markdown = pages[page].replace(
        /<!-- diybot-knowledge:(log|recipe) -->/g,
        (_, entry: KnowledgeEntry) => knowledgeMarkdown(knowledge, entry, siteConfig.url),
      );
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

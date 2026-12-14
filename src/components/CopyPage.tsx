import type {ReactNode} from 'react';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {translate} from '@docusaurus/Translate';
import {Check, Copy} from 'lucide-react';
import pages from '@generated/diybot-knowledge/default/articles.json';
import {findStreamOriginForDoc} from '../domain/river';
import {goodloopTree} from '../handbook-navigation';
import {registeredStreams} from '../stream-registry';
import {clipboardMarkdown, documentKey} from '../knowledge/public';
import {CopyFallback, useCopy} from './useCopy';
import styles from './taskTools.module.css';

export default function CopyPage({children}: {children: ReactNode}) {
  const {id, permalink} = useDoc().metadata;
  const page = documentKey(permalink);
  const streamOrigin = findStreamOriginForDoc(goodloopTree, id, registeredStreams);
  const state = useCopy(() => clipboardMarkdown(pages[page], window.location.origin));
  const copied = state.status === 'copied';
  const Icon = copied ? Check : Copy;
  return (
    <div className={styles.pageHeader}>
      <div className={styles.pageHeaderRow}>
        {children}
        <button type="button" className={styles.copyPage} aria-live="polite" aria-busy={state.pending}
          data-status={state.status} onClick={state.copy}>
          <Icon size={15} aria-hidden="true" />
          {state.label ?? (copied ? translate({id: 'Copied', message: '已复制'}) : translate({id: 'Copy page', message: '复制页面'}))}
        </button>
      </div>
      {streamOrigin ? (
        <p className={styles.streamOrigin}>
          <a href={streamOrigin.attributionUrl} target="_blank" rel="noopener noreferrer">
            {translate({id: 'streamOrigin.fromStream', message: '来自水流'})} · {streamOrigin.stream.name} ↗
          </a>
        </p>
      ) : null}
      <CopyFallback state={state} hidden={!state.manual} textLabel={translate({message: '文章原文'})} />
    </div>
  );
}

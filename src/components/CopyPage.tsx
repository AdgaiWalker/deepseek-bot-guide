import type {ReactNode} from 'react';
import Head from '@docusaurus/Head';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {translate} from '@docusaurus/Translate';
import {Check, Copy} from 'lucide-react';
import pages from '@generated/diybot-knowledge/default/articles.json';
import {findStreamOriginForDoc} from '../domain/river';
import {goodloopTree} from '../handbook-navigation';
import {registeredStreams} from '../stream-registry';
import {clipboardMarkdown, documentKey} from '../knowledge/public';
import {extractDocMeta, type DocKind, type DocStage, type DocStatus} from '../knowledge/prompt-meta';
import {CopyFallback, useCopy} from './useCopy';
import styles from './taskTools.module.css';

function translateStage(stage: DocStage): string {
  switch (stage) {
    case 'give':
      return translate({id: 'docMeta.stage.give', message: '先用上'});
    case 'grow':
      return translate({id: 'docMeta.stage.grow', message: '接着练'});
    case 'co-create':
      return translate({id: 'docMeta.stage.co-create', message: '一起解'});
  }
}

function translateKind(kind: DocKind): string {
  switch (kind) {
    case 'prompt':
      return translate({id: 'docMeta.kind.prompt', message: '可复制提示词'});
    case 'tool':
      return translate({id: 'docMeta.kind.tool', message: '实践工具'});
    case 'material':
      return translate({id: 'docMeta.kind.material', message: '实践资料'});
    case 'problem':
      return translate({id: 'docMeta.kind.problem', message: '共创议题'});
  }
}

function translateStatus(status: DocStatus): string {
  switch (status) {
    case 'verified':
      return translate({id: 'docMeta.status.verified', message: '已实测'});
    case 'draft':
      return translate({id: 'docMeta.status.draft', message: '草稿框架'});
    case 'testing':
      return translate({id: 'docMeta.status.testing', message: '实测中'});
    case 'archived':
      return translate({id: 'docMeta.status.archived', message: '已归档'});
  }
}

export default function CopyPage({children}: {children: ReactNode}) {
  const {i18n} = useDocusaurusContext();
  const {metadata: {id, permalink, source}, frontMatter} = useDoc();
  const page = documentKey(permalink);
  const streamOrigin = findStreamOriginForDoc(goodloopTree, id, registeredStreams);
  const isUntranslatedFallback = i18n.currentLocale !== 'zh-Hans' && source.startsWith('@site/docs/');
  const docMeta = extractDocMeta(frontMatter as Record<string, unknown>);
  const metaItems = docMeta
    ? [
        docMeta.stage ? translateStage(docMeta.stage) : null,
        docMeta.kind ? translateKind(docMeta.kind) : null,
        docMeta.status ? translateStatus(docMeta.status) : null,
        docMeta.cost ?? null,
        docMeta.testedOn ?? null,
      ].filter((item): item is string => Boolean(item))
    : [];
  const state = useCopy(() => clipboardMarkdown(pages[page], window.location.origin));
  const copied = state.status === 'copied';
  const Icon = copied ? Check : Copy;
  return (
    <div className={styles.pageHeader}>
      {streamOrigin?.sourceUrl && streamOrigin.sourcePublic ? (
        <Head>
          <link rel="canonical" href={streamOrigin.sourceUrl} />
        </Head>
      ) : null}
      <div className={styles.pageHeaderRow}>
        {children}
        <button
          type="button"
          className={styles.copyPage}
          aria-live="polite"
          aria-busy={state.pending}
          data-status={state.status}
          title={translate({id: 'copyPage.hint', message: '复制整页 Markdown，可直接粘贴给任意 AI 作为提示词或上下文'})}
          onClick={state.copy}
        >
          <Icon size={15} aria-hidden="true" />
          {state.label ?? (copied ? translate({id: 'Copied', message: '已复制'}) : translate({id: 'Copy page', message: '复制页面'}))}
        </button>
      </div>
      {metaItems.length > 0 ? (
        <p className={styles.docMeta}>
          {metaItems.map((item, idx) => (
            <span key={idx} className={styles.docMetaItem}>{item}</span>
          ))}
        </p>
      ) : null}
      {streamOrigin ? (
        <p className={styles.streamOrigin}>
          <a href={streamOrigin.attributionUrl} target="_blank" rel="noopener noreferrer">
            {translate({id: 'streamOrigin.fromStream', message: '来自水流'})} · {streamOrigin.stream.name} ↗
          </a>
        </p>
      ) : null}
      {isUntranslatedFallback ? (
        <p className={styles.fallbackNotice} role="note">
          {translate({id: 'doc.untranslatedNotice', message: '本文暂未翻译，当前显示简体中文原文。'})}
        </p>
      ) : null}
      <CopyFallback state={state} hidden={!state.manual} textLabel={translate({message: '文章原文'})} />
    </div>
  );
}

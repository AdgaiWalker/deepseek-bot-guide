import {useEffect, useMemo, useState} from 'react';
import DOMPurify from 'dompurify';
import {marked} from 'marked';
import {compileStreamArticleToRiverMd} from '@stream-river/core';
import {ArrowLeft, Check, Code2, ShieldAlert} from 'lucide-react';
import {studioApi, type StudioRepoState} from '../api.ts';
import type {IngestCandidate} from './StreamsInboxView.tsx';
import {listEditableGroups} from './TreeDocsView.tsx';

export function IngestWorkbench({
  state,
  candidate,
  onBack,
  onSynced,
  onReload,
  onStatus,
}: {
  state: StudioRepoState;
  candidate: IngestCandidate | null;
  onBack?: () => void;
  onSynced: (payload: {slug: string; doc: string; url: string; groupPath: string[]; mode: 'commit' | 'pr'; prUrl?: string}) => void;
  onReload: () => Promise<void>;
  onStatus: (msg: {tone: 'ok' | 'err'; text: string}) => void;
}) {
  const groups = useMemo(() => listEditableGroups(state), [state]);
  const [groupId, setGroupId] = useState(() => groups[0]?.id ?? 'tools');
  const [docId, setDocId] = useState(candidate?.slug ?? '');
  const [rawContent, setRawContent] = useState(candidate?.rawContent ?? '');
  const [showSource, setShowSource] = useState(false);
  const [loadingUpstream, setLoadingUpstream] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!candidate) return;
    setDocId(candidate.slug);
    if (candidate.rawContent) {
      setRawContent(candidate.rawContent);
      return;
    }
    if (!candidate.contentUrl) return;
    let active = true;
    setLoadingUpstream(true);
    fetch(candidate.contentUrl)
      .then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(text => {
        if (active) setRawContent(text);
      })
      .catch(() => {
        if (active) setRawContent('');
      })
      .finally(() => {
        if (active) setLoadingUpstream(false);
      });
    return () => {
      active = false;
    };
  }, [candidate]);

  const compiled = useMemo(() => {
    if (!candidate) return null;
    return compileStreamArticleToRiverMd({
      title: candidate.title,
      rawContent: rawContent || '',
      format: candidate.format,
      streamOrigin: candidate.streamOrigin,
    });
  }, [candidate, rawContent]);

  const previewHtml = useMemo(() => {
    if (!compiled) return '';
    return DOMPurify.sanitize(marked.parse(compiled.body, {async: false, gfm: true}) as string);
  }, [compiled]);

  if (!candidate) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const res = await studioApi.mutate({
        confirm: true,
        action: 'ingest_stream_item',
        streamId: candidate.streamId,
        slug: candidate.slug,
        docId: docId.trim() || candidate.slug,
        title: candidate.title,
        groupId,
        streamOrigin: candidate.streamOrigin,
        format: candidate.format,
        sourcePublic: candidate.sourcePublic,
        rawContent: rawContent || undefined,
        contentUrl: rawContent ? undefined : candidate.contentUrl,
      });
      const targetGroup = groups.find(g => g.id === groupId);
      const finalDoc = docId.trim() || candidate.slug;
      onSynced({
        slug: candidate.slug,
        doc: finalDoc,
        url: `https://goodloop.si/start/${finalDoc}`,
        groupPath: targetGroup ? targetGroup.label.split(' / ') : [groupId],
        mode: res.mode,
        prUrl: res.prUrl,
      });
      await onReload();
      onStatus({
        tone: 'ok',
        text:
          res.mode === 'pr'
            ? `已创建收录 PR：${res.prUrl}`
            : `已收录「${candidate.title}」至 ${targetGroup?.label ?? groupId}（${res.commitSha?.slice(0, 7)}）`,
      });
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '收录失败'});
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="studio-canvas stack">
      <div className="doc-toolbar">
        <div className="row" style={{gap: 10}}>
          {onBack ? (
            <button type="button" className="btn btn-icon ux-btn-squish" aria-label="返回" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          ) : null}
          <span className="doc-title-path">{candidate.title}</span>
        </div>

        <div className="row" style={{gap: 8}}>
          <select
            className="select"
            style={{width: 'auto', minWidth: 160}}
            aria-label="目标分组"
            value={groupId}
            onChange={e => setGroupId(e.target.value)}
          >
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`btn btn-icon ux-btn-squish ${showSource ? 'btn-subtle' : ''}`}
            aria-label="源码与 ID"
            aria-pressed={showSource}
            onClick={() => setShowSource(v => !v)}
          >
            <Code2 size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-primary ux-btn-squish"
            disabled={submitting || loadingUpstream}
            onClick={() => void handleConfirm()}
          >
            <Check size={15} aria-hidden="true" />
            {submitting ? '收录中…' : '收录'}
          </button>
        </div>
      </div>

      {!candidate.sourcePublic ? (
        <div className="diag-bar warn" role="status">
          <span className="row">
            <ShieldAlert size={14} aria-hidden="true" />
            非公开源稿 · 404 防护生效
          </span>
        </div>
      ) : null}

      {compiled && compiled.warnings.length > 0 ? (
        <div className="diag-bar" role="status">
          <span>{compiled.warnings.join(' · ')}</span>
        </div>
      ) : null}

      {showSource ? (
        <div className="stack">
          <div className="row" style={{maxWidth: 320}}>
            <input
              className="input mono"
              aria-label="大河文档 ID"
              value={docId}
              onChange={e => setDocId(e.target.value)}
            />
          </div>
          {compiled ? <pre className="preview-source">{compiled.markdown}</pre> : null}
        </div>
      ) : null}

      {loadingUpstream ? (
        <div className="stack" aria-busy="true">
          <div className="ux-skeleton" style={{height: 24, width: '50%'}} />
          <div className="ux-skeleton" style={{height: 220, width: '100%'}} />
        </div>
      ) : compiled ? (
        <article className="preview-pane" dangerouslySetInnerHTML={{__html: previewHtml}} />
      ) : null}
    </section>
  );
}

import {useEffect, useMemo, useState} from 'react';
import DOMPurify from 'dompurify';
import {marked} from 'marked';
import {compileStreamArticleToRiverMd} from '@stream-river/core';
import {CheckCircle2} from 'lucide-react';
import {studioApi, type StudioRepoState} from '../api.ts';
import type {IngestCandidate} from './StreamsInboxView.tsx';
import {listEditableGroups} from './TreeDocsView.tsx';

export function IngestWorkbench({
  state,
  candidate,
  onSynced,
  onReload,
  onStatus,
}: {
  state: StudioRepoState;
  candidate: IngestCandidate | null;
  onSynced: (payload: {slug: string; doc: string; url: string; groupPath: string[]; mode: 'commit' | 'pr'; prUrl?: string}) => void;
  onReload: () => Promise<void>;
  onStatus: (msg: {tone: 'ok' | 'err'; text: string}) => void;
}) {
  const groups = useMemo(() => listEditableGroups(state), [state]);
  const [groupId, setGroupId] = useState(() => groups[0]?.id ?? 'tools');
  const [docId, setDocId] = useState(candidate?.slug ?? '');
  const [rawContent, setRawContent] = useState(candidate?.rawContent ?? '');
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

  if (!candidate) {
    return (
      <section className="card">
        <p className="muted">请从「水流收件箱」选择一篇文章，或从已连接的博客后台点击「送到大河 Studio」进入收录预览。</p>
      </section>
    );
  }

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
    <section className="card stack">
      <div className="row" style={{justifyContent: 'space-between'}}>
        <div>
          <strong>收录预览工作台 · {candidate.title}</strong>
          <div className="muted mono" style={{fontSize: 12}}>
            {candidate.streamId}:{candidate.slug} · {candidate.format} ·{' '}
            {candidate.sourcePublic ? '原文公开' : '非公开源稿（404 防护生效）'}
          </div>
        </div>
        <button type="button" className="btn btn-primary" disabled={submitting || loadingUpstream} onClick={() => void handleConfirm()}>
          <CheckCircle2 size={14} />{submitting ? '提交中…' : '确认收录并提交'}
        </button>
      </div>

      <div className="row">
        <label style={{flex: 1}}>
          <span className="muted" style={{fontSize: 12}}>目标格子</span>
          <select className="select" value={groupId} onChange={e => setGroupId(e.target.value)}>
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.label}（{g.pages.length} 篇）
              </option>
            ))}
          </select>
        </label>
        <label style={{flex: 1}}>
          <span className="muted" style={{fontSize: 12}}>大河文档 ID（落盘为 docs/&lt;docId&gt;.md）</span>
          <input className="input mono" value={docId} onChange={e => setDocId(e.target.value)} />
        </label>
      </div>

      {compiled && compiled.warnings.length > 0 ? (
        <div className="notice" role="status">
          {compiled.warnings.map((w, i) => (
            <div key={i}>• {w}</div>
          ))}
        </div>
      ) : null}

      {loadingUpstream ? (
        <p className="muted">正在拉取上游正文…</p>
      ) : compiled ? (
        <div className="editor-split">
          <pre className="preview-pane mono" style={{margin: 0, whiteSpace: 'pre-wrap'}}>
            {compiled.markdown}
          </pre>
          <div className="preview-pane" dangerouslySetInnerHTML={{__html: previewHtml}} />
        </div>
      ) : null}
    </section>
  );
}

import {useCallback, useEffect, useId, useRef, useState} from 'react';
import type {StreamArticleItem} from '@stream-river/core';
import {ArrowRight, Globe, Plus, RefreshCw, Trash2, Waves, X} from 'lucide-react';
import {studioApi, type StreamsScanResponse, type StudioRepoState} from '../api.ts';

export interface IngestCandidate {
  streamId: string;
  streamName: string;
  streamOrigin: string;
  slug: string;
  title: string;
  contentUrl?: string;
  rawContent?: string;
  format: 'portable-markdown/v1' | 'gfm' | 'html';
  sourcePublic: boolean;
}

export function StreamsInboxView({
  state,
  onReload,
  onSelectIngest,
  onStatus,
}: {
  state: StudioRepoState;
  onReload: () => Promise<void>;
  onSelectIngest: (candidate: IngestCandidate) => void;
  onStatus: (msg: {tone: 'ok' | 'err'; text: string}) => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<StreamsScanResponse | null>(null);
  const [subTab, setSubTab] = useState<'new' | 'updated' | 'withdrawn'>('new');
  const [streamsOpen, setStreamsOpen] = useState(false);
  const [newStreamId, setNewStreamId] = useState('');
  const [newStreamName, setNewStreamName] = useState('');
  const [newStreamOrigin, setNewStreamOrigin] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<string | null>(null);

  const idRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const originRef = useRef<HTMLInputElement>(null);
  const lastCompEndRef = useRef<number>(-1);
  const errId = useId();

  const handleScan = useCallback(
    async (silent = false) => {
      setScanning(true);
      try {
        const res = await studioApi.scanStreams();
        setScanResult(res);
        if (!silent) {
          onStatus({
            tone: 'ok',
            text: `已扫描 ${res.streams.length} 条水流`,
          });
        }
      } catch (err) {
        onStatus({tone: 'err', text: err instanceof Error ? err.message : '扫描失败'});
      } finally {
        setScanning(false);
      }
    },
    [onStatus],
  );

  // Zero-click auto-scan when entering 水流 tab (L1 implicit gesture)
  useEffect(() => {
    void handleScan(true);
  }, [handleScan]);

  const shouldGuardImeEnter = (e: React.KeyboardEvent): boolean => {
    if (e.key !== 'Enter') return false;
    const native = e.nativeEvent as KeyboardEvent;
    if (native.isComposing || native.keyCode === 229) return true;
    if (lastCompEndRef.current > 0 && performance.now() - lastCompEndRef.current < 500) {
      lastCompEndRef.current = -1;
      return true;
    }
    return false;
  };

  const handleAddStream = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = newStreamId.trim().toLowerCase();
    const name = newStreamName.trim();
    const origin = newStreamOrigin.trim().replace(/\/+$/, '');
    if (!id) {
      setInvalidField('id');
      setFormError('请输入支流 ID');
      idRef.current?.focus();
      return;
    }
    if (!name) {
      setInvalidField('name');
      setFormError('请输入博客名称');
      nameRef.current?.focus();
      return;
    }
    if (!origin.startsWith('https://')) {
      setInvalidField('origin');
      setFormError('请输入 https:// 开头的站点地址');
      originRef.current?.focus();
      return;
    }
    setFormError(null);
    setInvalidField(null);
    const next = {
      version: 1 as const,
      streams: [
        ...state.streams.streams,
        {
          id,
          name,
          origin,
          manifestUrl: `${origin}/.well-known/river.json`,
          postUrlTemplate: `${origin}/posts/{slug}`,
          defaultFormat: 'portable-markdown/v1' as const,
          trustLevel: 'reviewed' as const,
          addedAt: new Date().toISOString().slice(0, 10),
        },
      ],
    };
    try {
      await studioApi.mutate({confirm: true, action: 'update_streams', streams: next});
      setNewStreamId('');
      setNewStreamName('');
      setNewStreamOrigin('');
      setStreamsOpen(false);
      await onReload();
      await handleScan(true);
      onStatus({tone: 'ok', text: `已登记「${name}」`});
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '登记失败');
    }
  };

  const handleRemoveWithdrawn = async (doc: string) => {
    try {
      await studioApi.mutate({confirm: true, action: 'delete_doc', docId: doc, deleteFile: true});
      await onReload();
      await handleScan(true);
      onStatus({tone: 'ok', text: `已移出 ${doc}`});
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '移出失败'});
    }
  };

  const toCandidate = (streamId: string, streamName: string, item: StreamArticleItem): IngestCandidate => {
    const stream = state.streams.streams.find(s => s.id === streamId);
    return {
      streamId,
      streamName,
      streamOrigin: stream?.origin || new URL(item.url).origin,
      slug: item.slug,
      title: item.title,
      contentUrl: item.contentUrl ?? item.rawMdUrl,
      format: item.contentFormat ?? 'gfm',
      sourcePublic: true,
    };
  };

  return (
    <section className="studio-canvas stack">
      <div className="row-between" style={{paddingBottom: 12, borderBottom: 'var(--ux-ring-hairline) solid var(--ux-border-subtle)'}}>
        <div className="row" role="tablist" aria-label="水流筛选">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'new'}
            className={`studio-tab ${subTab === 'new' ? 'is-active' : ''}`}
            onClick={() => setSubTab('new')}
          >
            待收录
            {scanResult ? <span className="ux-tabular">{scanResult.newItems.length}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'updated'}
            className={`studio-tab ${subTab === 'updated' ? 'is-active' : ''}`}
            onClick={() => setSubTab('updated')}
          >
            已更新
            {scanResult ? <span className="ux-tabular">{scanResult.updatedItems.length}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'withdrawn'}
            className={`studio-tab ${subTab === 'withdrawn' ? 'is-active' : ''}`}
            onClick={() => setSubTab('withdrawn')}
          >
            已撤回
            {scanResult ? <span className="ux-tabular">{scanResult.withdrawnItems.length}</span> : null}
          </button>
        </div>

        <div className="row" style={{gap: 4}}>
          <button
            type="button"
            className="btn ux-btn-squish"
            aria-expanded={streamsOpen}
            onClick={() => setStreamsOpen(v => !v)}
          >
            <Waves size={14} aria-hidden="true" />
            支流 <span className="ux-tabular">{state.streams.streams.length}</span>
          </button>
          <button
            type="button"
            className="btn btn-icon ux-btn-squish"
            aria-label="重新扫描"
            disabled={scanning}
            onClick={() => void handleScan(false)}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="streams-drawer" hidden={!streamsOpen}>
        <div className="stack" style={{gap: 10}}>
          <div className="row-between">
            <strong style={{fontSize: 13}}>已登记支流</strong>
            <button type="button" className="btn btn-icon" aria-label="收起支流管理" onClick={() => setStreamsOpen(false)}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {state.streams.streams.map(s => (
            <div key={s.id} className="row-between" style={{fontSize: 13}}>
              <span className="row" style={{gap: 6}}>
                <Globe size={13} className="muted" aria-hidden="true" />
                <strong>{s.name}</strong>
                <span className="mono muted">{s.id}</span>
              </span>
              <span className="mono muted">{s.origin}</span>
            </div>
          ))}
          <form
            className="studio-form"
            noValidate
            onSubmit={e => void handleAddStream(e)}
            onKeyDown={e => {
              if (shouldGuardImeEnter(e)) e.preventDefault();
            }}
          >
            <div className="row">
              <input
                ref={idRef}
                className="input mono"
                style={{maxWidth: 120}}
                placeholder="ID"
                aria-label="支流 ID"
                aria-invalid={invalidField === 'id' || undefined}
                aria-describedby={invalidField === 'id' && formError ? errId : undefined}
                value={newStreamId}
                onCompositionEnd={() => {
                  lastCompEndRef.current = performance.now();
                }}
                onChange={e => setNewStreamId(e.target.value)}
              />
              <input
                ref={nameRef}
                className="input"
                style={{maxWidth: 160}}
                placeholder="名称"
                aria-label="博客名称"
                aria-invalid={invalidField === 'name' || undefined}
                aria-describedby={invalidField === 'name' && formError ? errId : undefined}
                value={newStreamName}
                onCompositionEnd={() => {
                  lastCompEndRef.current = performance.now();
                }}
                onChange={e => setNewStreamName(e.target.value)}
              />
              <input
                ref={originRef}
                className="input mono"
                style={{flex: 1, minWidth: 180}}
                placeholder="https://example.com"
                aria-label="站点地址"
                aria-invalid={invalidField === 'origin' || undefined}
                aria-describedby={invalidField === 'origin' && formError ? errId : undefined}
                value={newStreamOrigin}
                onCompositionEnd={() => {
                  lastCompEndRef.current = performance.now();
                }}
                onChange={e => setNewStreamOrigin(e.target.value)}
              />
              <button type="submit" className="btn btn-primary ux-btn-squish">
                <Plus size={14} aria-hidden="true" />
                登记
              </button>
            </div>
            {formError ? (
              <span id={errId} className="field-error" role="alert">
                {formError}
              </span>
            ) : null}
          </form>
        </div>
      </div>

      {scanResult?.errors.length ? (
        <div className="diag-bar err" role="alert">
          {scanResult.errors.map(e => (
            <div key={e.manifestUrl}>
              {e.manifestUrl}: {e.error}
            </div>
          ))}
        </div>
      ) : null}

      {scanning && !scanResult ? (
        <div className="stack" aria-busy="true">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="ux-skeleton" style={{height: 52, width: '100%'}} />
          ))}
        </div>
      ) : scanResult ? (
        <div className="list-clean">
          {subTab === 'new' ? (
            scanResult.newItems.length === 0 ? (
              <p className="muted" style={{padding: '24px 8px'}}>
                暂无待收录文章
              </p>
            ) : (
              scanResult.newItems.map(entry => (
                <div key={`${entry.streamId}:${entry.item.slug}`} className="list-row">
                  <div className="list-row-main">
                    <span className="list-row-title">{entry.item.title}</span>
                    <span className="list-row-meta">
                      <Globe size={12} aria-hidden="true" />
                      <span>{entry.streamName}</span>
                      {entry.item.summary ? <span>· {entry.item.summary}</span> : null}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-subtle ux-btn-squish"
                    onClick={() => onSelectIngest(toCandidate(entry.streamId, entry.streamName, entry.item))}
                  >
                    收录
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              ))
            )
          ) : subTab === 'updated' ? (
            scanResult.updatedItems.length === 0 ? (
              <p className="muted" style={{padding: '24px 8px'}}>
                暂无上游变更
              </p>
            ) : (
              scanResult.updatedItems.map(entry => (
                <div key={entry.update.doc} className="list-row">
                  <div className="list-row-main">
                    <span className="list-row-title">{entry.update.item.title}</span>
                    <span className="list-row-meta">{entry.streamName} · 内容已更新</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary ux-btn-squish"
                    onClick={() => onSelectIngest(toCandidate(entry.streamId, entry.streamName, entry.update.item))}
                  >
                    更新
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              ))
            )
          ) : scanResult.withdrawnItems.length === 0 ? (
            <p className="muted" style={{padding: '24px 8px'}}>
              暂无撤回通知
            </p>
          ) : (
            scanResult.withdrawnItems.map(entry => (
              <div key={entry.withdrawn.doc} className="list-row">
                <div className="list-row-main">
                  <span className="list-row-title">{entry.withdrawn.doc}</span>
                  <span className="list-row-meta mono">{entry.withdrawn.source}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-danger ux-btn-squish"
                  onClick={() => void handleRemoveWithdrawn(entry.withdrawn.doc)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  移出
                </button>
              </div>
            ))
          )}
        </div>
      ) : null}
    </section>
  );
}

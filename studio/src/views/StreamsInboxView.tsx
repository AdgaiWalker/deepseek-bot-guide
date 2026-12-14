import {useState} from 'react';
import type {StreamArticleItem} from '@stream-river/core';
import {Plus, RefreshCw, Trash2} from 'lucide-react';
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
  const [newStreamId, setNewStreamId] = useState('');
  const [newStreamName, setNewStreamName] = useState('');
  const [newStreamOrigin, setNewStreamOrigin] = useState('');

  const handleScan = async () => {
    setScanning(true);
    try {
      const res = await studioApi.scanStreams();
      setScanResult(res);
      onStatus({
        tone: 'ok',
        text: `扫描完成：新增 ${res.newItems.length} · 变更 ${res.updatedItems.length} · 撤回 ${res.withdrawnItems.length}`,
      });
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '扫描失败'});
    } finally {
      setScanning(false);
    }
  };

  const handleAddStream = async () => {
    const id = newStreamId.trim().toLowerCase();
    const name = newStreamName.trim();
    const origin = newStreamOrigin.trim().replace(/\/+$/, '');
    if (!id || !name || !origin.startsWith('https://')) return;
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
      await onReload();
      onStatus({tone: 'ok', text: `已登记新水流「${name}」`});
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '登记失败'});
    }
  };

  const handleRemoveWithdrawn = async (doc: string) => {
    try {
      await studioApi.mutate({confirm: true, action: 'delete_doc', docId: doc, deleteFile: true});
      await onReload();
      onStatus({tone: 'ok', text: `已尊重作者撤回，移出 ${doc}`});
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
    <div className="stack">
      <section className="card stack">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <div>
            <strong>已登记水流名录（content/streams.json）</strong>
            <span className="muted" style={{marginLeft: 8}}>{state.streams.streams.length} 条支流</span>
          </div>
          <button type="button" className="btn btn-primary" disabled={scanning} onClick={() => void handleScan()}>
            <RefreshCw size={14} />{scanning ? '扫描中…' : '扫描全部水流'}
          </button>
        </div>

        <div className="stack" style={{gap: 6}}>
          {state.streams.streams.map(s => (
            <div key={s.id} className="row" style={{justifyContent: 'space-between', padding: '6px 10px', background: 'var(--surface-alt)', borderRadius: 7}}>
              <div>
                <strong>{s.name}</strong> <span className="badge mono">{s.id}</span>
                <div className="muted mono" style={{fontSize: 12}}>{s.manifestUrl}</div>
              </div>
              <span className="badge">{s.defaultFormat ?? 'gfm'}</span>
            </div>
          ))}
        </div>

        <div className="row">
          <input className="input mono" style={{maxWidth: 140}} placeholder="stream id" value={newStreamId} onChange={e => setNewStreamId(e.target.value)} />
          <input className="input" style={{maxWidth: 180}} placeholder="博客名称" value={newStreamName} onChange={e => setNewStreamName(e.target.value)} />
          <input className="input mono" style={{flex: 1}} placeholder="https://example.com" value={newStreamOrigin} onChange={e => setNewStreamOrigin(e.target.value)} />
          <button type="button" className="btn" onClick={() => void handleAddStream()}>
            <Plus size={14} />登记水流
          </button>
        </div>
      </section>

      {scanResult ? (
        <section className="card stack">
          <div className="row">
            <button type="button" className={`studio-tab ${subTab === 'new' ? 'is-active' : ''}`} onClick={() => setSubTab('new')}>
              新增待审 ({scanResult.newItems.length})
            </button>
            <button type="button" className={`studio-tab ${subTab === 'updated' ? 'is-active' : ''}`} onClick={() => setSubTab('updated')}>
              上游已更新 ({scanResult.updatedItems.length})
            </button>
            <button type="button" className={`studio-tab ${subTab === 'withdrawn' ? 'is-active' : ''}`} onClick={() => setSubTab('withdrawn')}>
              上游已撤回 ({scanResult.withdrawnItems.length})
            </button>
          </div>

          {scanResult.errors.length > 0 ? (
            <div className="notice err">
              {scanResult.errors.map(e => (
                <div key={e.manifestUrl}>{e.manifestUrl}: {e.error}</div>
              ))}
            </div>
          ) : null}

          {subTab === 'new' ? (
            <div className="stack" style={{gap: 8}}>
              {scanResult.newItems.map(entry => (
                <div key={`${entry.streamId}:${entry.item.slug}`} className="row" style={{justifyContent: 'space-between', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8}}>
                  <div>
                    <strong>{entry.item.title}</strong> <span className="badge mono">{entry.streamId}:{entry.item.slug}</span>
                    {entry.item.contentFormat ? <span className="badge ok" style={{marginLeft: 6}}>{entry.item.contentFormat}</span> : null}
                    <div className="muted" style={{fontSize: 12.5}}>{entry.item.summary || entry.item.url}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onSelectIngest(toCandidate(entry.streamId, entry.streamName, entry.item))}
                  >
                    进入收录预览
                  </button>
                </div>
              ))}
            </div>
          ) : subTab === 'updated' ? (
            <div className="stack" style={{gap: 8}}>
              {scanResult.updatedItems.length === 0 ? (
                <p className="muted">暂无上游 SHA-256 变更。</p>
              ) : (
                scanResult.updatedItems.map(entry => (
                  <div key={entry.update.doc} className="row" style={{justifyContent: 'space-between', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8}}>
                    <div>
                      <strong>{entry.update.item.title}</strong> <span className="badge warn">SHA-256 已变</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onSelectIngest(toCandidate(entry.streamId, entry.streamName, entry.update.item))}
                    >
                      审稿更新
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="stack" style={{gap: 8}}>
              {scanResult.withdrawnItems.length === 0 ? (
                <p className="muted">暂无上游撤回作品。</p>
              ) : (
                scanResult.withdrawnItems.map(entry => (
                  <div key={entry.withdrawn.doc} className="row" style={{justifyContent: 'space-between', padding: '8px 10px', border: '1px solid var(--red)', borderRadius: 8}}>
                    <div>
                      <strong>{entry.withdrawn.doc}</strong> <span className="badge err">作者已撤回</span>
                      <div className="muted mono">{entry.withdrawn.source}</div>
                    </div>
                    <button type="button" className="btn btn-danger" onClick={() => void handleRemoveWithdrawn(entry.withdrawn.doc)}>
                      <Trash2 size={14} />立即移出
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

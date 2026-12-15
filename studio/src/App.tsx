import {useCallback, useEffect, useState} from 'react';
import {Globe, LogIn, LogOut, RefreshCw} from 'lucide-react';
import {
  getStoredSessionToken,
  resolveApiBase,
  setStoredSessionToken,
  studioApi,
  type StudioRepoState,
  type StudioUser,
} from './api.ts';
import {useRiverEmbedBridge} from './embed/useRiverEmbedBridge.ts';
import {DeploysView} from './views/DeploysView.tsx';
import {IngestWorkbench} from './views/IngestWorkbench.tsx';
import {StreamsInboxView, type IngestCandidate} from './views/StreamsInboxView.tsx';
import {TreeDocsView} from './views/TreeDocsView.tsx';

type TabKey = 'docs' | 'inbox' | 'ingest' | 'deploys';

export function App() {
  const [user, setUser] = useState<StudioUser | null>(null);
  const [state, setState] = useState<StudioRepoState | null>(null);
  const [tab, setTab] = useState<TabKey>('docs');
  const [candidate, setCandidate] = useState<IngestCandidate | null>(null);
  const [status, setStatus] = useState<{tone: 'ok' | 'err'; text: string} | null>(null);
  const [booting, setBooting] = useState(true);

  const {isEmbed, notifySynced} = useRiverEmbedBridge({
    riverId: 'goodloop',
    onHandoff: draft => {
      setCandidate({
        streamId: draft.streamId,
        streamOrigin: draft.streamOrigin,
        streamName: draft.streamId,
        slug: draft.slug,
        title: draft.title,
        rawContent: draft.portableMarkdown,
        format: 'portable-markdown/v1',
        sourcePublic: draft.sourcePublic,
      });
      setTab('ingest');
      setStatus({tone: 'ok', text: `已接收来自 ${draft.streamId} 的文章「${draft.title}」，可预览后确认收录`});
    },
  });

  const loadAll = useCallback(async () => {
    if (!getStoredSessionToken()) {
      setUser(null);
      setState(null);
      setBooting(false);
      return;
    }
    try {
      const [me, repoState] = await Promise.all([studioApi.me(), studioApi.getState()]);
      setUser(me);
      setState(repoState);
    } catch {
      setStoredSessionToken(null);
      setUser(null);
      setState(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const acceptToken = (token: string) => {
      setStoredSessionToken(token);
      void loadAll();
    };
    const onAuthMessage = (event: MessageEvent) => {
      let expectedAuthOrigin = window.location.origin;
      const apiBase = resolveApiBase();
      if (apiBase) {
        try {
          expectedAuthOrigin = new URL(apiBase, window.location.origin).origin;
        } catch {
          expectedAuthOrigin = window.location.origin;
        }
      }
      if (event.origin !== expectedAuthOrigin) return;
      const data = event.data as {type?: string; token?: string} | null;
      if (data?.type === 'studio:auth-complete' && typeof data.token === 'string') {
        acceptToken(data.token);
      }
    };
    window.addEventListener('message', onAuthMessage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('goodloop-studio-auth');
        bc.onmessage = event => {
          const data = event.data as {type?: string; token?: string} | null;
          if (data?.type === 'studio:auth-complete' && typeof data.token === 'string') {
            bc?.postMessage({type: 'studio:auth-ack'});
            acceptToken(data.token);
          }
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.removeEventListener('message', onAuthMessage);
      try {
        bc?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [loadAll]);

  const handleLogin = async () => {
    const apiBase = resolveApiBase();
    // Support first-party popup OAuth (and direct JSON login fallback in local dev mode)
    const popup = window.open(`${apiBase}/api/auth/login`, 'goodloop-studio-auth', 'width=520,height=640');
    if (!popup) {
      try {
        const res = await fetch(`${apiBase}/api/auth/login?mode=json`);
        if (res.ok) {
          const data = (await res.json()) as {token?: string};
          if (data.token) {
            setStoredSessionToken(data.token);
            await loadAll();
          }
        }
      } catch (err) {
        setStatus({tone: 'err', text: err instanceof Error ? err.message : '登录失败'});
      }
    }
  };

  const handleLogout = async () => {
    await studioApi.logout().catch(() => {});
    setStoredSessionToken(null);
    setUser(null);
    setState(null);
  };

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="row">
          <span className="studio-brand">
            <Globe size={17} /> Goodloop Studio
            {isEmbed ? <span className="badge">嵌入模式</span> : null}
          </span>
          {user ? (
            <nav className="studio-tabs" aria-label="Studio 视图">
              <button type="button" className={`studio-tab ${tab === 'docs' ? 'is-active' : ''}`} onClick={() => setTab('docs')}>
                手册与文档
              </button>
              <button type="button" className={`studio-tab ${tab === 'inbox' ? 'is-active' : ''}`} onClick={() => setTab('inbox')}>
                水流收件箱
              </button>
              <button type="button" className={`studio-tab ${tab === 'ingest' ? 'is-active' : ''}`} onClick={() => setTab('ingest')}>
                收录工作台
              </button>
              <button type="button" className={`studio-tab ${tab === 'deploys' ? 'is-active' : ''}`} onClick={() => setTab('deploys')}>
                发布记录
              </button>
            </nav>
          ) : null}
        </div>

        <div className="row">
          {user ? (
            <>
              <span className={`badge ${user.canPush ? 'ok' : 'warn'}`}>
                {user.login} · {user.canPush ? 'Maintainer 直推' : '协作者 PR'}
              </span>
              <button type="button" className="btn" onClick={() => void loadAll()}>
                <RefreshCw size={14} />刷新
              </button>
              <button type="button" className="btn" onClick={() => void handleLogout()}>
                <LogOut size={14} />退出
              </button>
            </>
          ) : null}
        </div>
      </header>

      <main className="studio-main stack">
        {status ? (
          <div className={`notice ${status.tone}`} role="status">
            {status.text}
          </div>
        ) : null}

        {booting ? (
          <section className="card">
            <p className="muted">正在连接 Goodloop Studio…</p>
          </section>
        ) : !user || !state ? (
          <section className="card stack" style={{maxWidth: 460, margin: '40px auto', textAlign: 'center'}}>
            <h2 style={{margin: 0}}>登录 Goodloop 独立控制面</h2>
            <p className="muted" style={{margin: 0}}>
              复用 GitHub 仓库权限：Maintainer 单 Commit 原子提交，外部协作者自动创建 Pull Request。
            </p>
            <div>
              <button type="button" className="btn btn-primary" onClick={() => void handleLogin()}>
                <LogIn size={15} />使用 GitHub 登录
              </button>
            </div>
          </section>
        ) : tab === 'docs' ? (
          <TreeDocsView state={state} onReload={loadAll} onStatus={setStatus} />
        ) : tab === 'inbox' ? (
          <StreamsInboxView
            state={state}
            onReload={loadAll}
            onSelectIngest={c => {
              setCandidate(c);
              setTab('ingest');
            }}
            onStatus={setStatus}
          />
        ) : tab === 'ingest' ? (
          <IngestWorkbench
            state={state}
            candidate={candidate}
            onSynced={notifySynced}
            onReload={loadAll}
            onStatus={setStatus}
          />
        ) : (
          <DeploysView state={state} />
        )}
      </main>
    </div>
  );
}

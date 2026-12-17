import {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react';
import {Activity, FileText, Globe, Inbox, LogIn, LogOut, RefreshCw, X} from 'lucide-react';
import {
  getStoredSessionToken,
  resolveApiBase,
  setStoredSessionToken,
  studioApi,
  type StudioRepoState,
  type StudioUser,
} from './api.ts';
import {useRiverEmbedBridge} from './embed/useRiverEmbedBridge.ts';
import {AccessModeSwitch} from './components/AccessModeSwitch.tsx';
import type {IngestCandidate} from './views/StreamsInboxView.tsx';

const DeploysView = lazy(() => import('./views/DeploysView.tsx').then(m => ({default: m.DeploysView})));
const IngestWorkbench = lazy(() => import('./views/IngestWorkbench.tsx').then(m => ({default: m.IngestWorkbench})));
const StreamsInboxView = lazy(() => import('./views/StreamsInboxView.tsx').then(m => ({default: m.StreamsInboxView})));
const TreeDocsView = lazy(() => import('./views/TreeDocsView.tsx').then(m => ({default: m.TreeDocsView})));

type TabKey = 'docs' | 'inbox' | 'deploys';

const TAB_TITLES: Record<TabKey | 'ingest', string> = {
  docs: '文档 · Goodloop Studio',
  inbox: '水流 · Goodloop Studio',
  deploys: '发布 · Goodloop Studio',
  ingest: '收录 · Goodloop Studio',
};

function createHandshakeId(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function App() {
  const [user, setUser] = useState<StudioUser | null>(null);
  const [state, setState] = useState<StudioRepoState | null>(null);
  const [tab, setTab] = useState<TabKey>('docs');
  const [candidate, setCandidate] = useState<IngestCandidate | null>(null);
  const [status, setStatus] = useState<{tone: 'ok' | 'err'; text: string} | null>(null);
  const [booting, setBooting] = useState(true);
  const [wideEditor, setWideEditor] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const activeHandshakeRef = useRef<string | null>(null);

  const stopHandshakePoll = useCallback(() => {
    activeHandshakeRef.current = null;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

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
      setStatus({tone: 'ok', text: `已接收「${draft.title}」`});
    },
  });

  useEffect(() => {
    document.title = candidate ? TAB_TITLES.ingest : TAB_TITLES[tab];
  }, [tab, candidate]);

  useEffect(() => {
    if (!status || status.tone !== 'ok') return;
    const timer = window.setTimeout(() => setStatus(null), 4200);
    return () => window.clearTimeout(timer);
  }, [status]);

  const loadAll = useCallback(async () => {
    if (!getStoredSessionToken()) {
      setUser(null);
      setState(null);
      setBooting(false);
      return;
    }
    try {
      const [me, repoState] = await Promise.all([studioApi.me(), studioApi.getState()]);
      if (!me.canPush) {
        setStoredSessionToken(null);
        setUser(null);
        setState(null);
        setStatus({tone: 'err', text: '当前账号未获得 Goodloop 仓库编辑权限'});
        return;
      }
      setUser(me);
      setState(repoState);
    } catch (err) {
      setStoredSessionToken(null);
      setUser(null);
      setState(null);
      if (
        err instanceof Error &&
        (err.message.includes('协作者') || err.message.includes('仅站长') || err.message.includes('编辑权限'))
      ) {
        setStatus({tone: 'err', text: err.message});
      }
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const acceptToken = useCallback(
    (token: string) => {
      stopHandshakePoll();
      setStoredSessionToken(token);
      void loadAll();
    },
    [loadAll, stopHandshakePoll],
  );

  const rejectAuth = useCallback(
    (message?: string) => {
      stopHandshakePoll();
      setStoredSessionToken(null);
      setUser(null);
      setState(null);
      setStatus({tone: 'err', text: message || '当前账号未获得 Goodloop 仓库编辑权限'});
    },
    [stopHandshakePoll],
  );

  useEffect(() => {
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
      const data = event.data as {type?: string; token?: string; message?: string} | null;
      if (data?.type === 'studio:auth-complete' && typeof data.token === 'string') {
        acceptToken(data.token);
      } else if (data?.type === 'studio:auth-denied') {
        rejectAuth(data.message);
      }
    };
    window.addEventListener('message', onAuthMessage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('goodloop-studio-auth');
        bc.onmessage = event => {
          const data = event.data as {type?: string; token?: string; message?: string} | null;
          if (data?.type === 'studio:auth-complete' && typeof data.token === 'string') {
            bc?.postMessage({type: 'studio:auth-ack'});
            acceptToken(data.token);
          } else if (data?.type === 'studio:auth-denied') {
            rejectAuth(data.message);
          }
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      stopHandshakePoll();
      window.removeEventListener('message', onAuthMessage);
      try {
        bc?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [acceptToken, rejectAuth, stopHandshakePoll]);

  const startHandshakePoll = useCallback(
    (handshake: string) => {
      stopHandshakePoll();
      activeHandshakeRef.current = handshake;
      let attempts = 0;
      const tick = async () => {
        if (activeHandshakeRef.current !== handshake) return;
        attempts += 1;
        try {
          const res = await studioApi.pollAuthHandshake(handshake);
          if (activeHandshakeRef.current !== handshake) return;
          if (res.status === 'ready' && res.token) {
            acceptToken(res.token);
            return;
          }
          if (res.status === 'denied') {
            rejectAuth(res.message);
            return;
          }
        } catch {
          // ignore transient poll errors and retry until timeout
        }
        if (attempts < 90 && activeHandshakeRef.current === handshake) {
          pollTimerRef.current = window.setTimeout(() => void tick(), 1200);
        }
      };
      pollTimerRef.current = window.setTimeout(() => void tick(), 1200);
    },
    [acceptToken, rejectAuth, stopHandshakePoll],
  );

  const handleLogin = async () => {
    const apiBase = resolveApiBase();
    const handshake = createHandshakeId();
    const popup = window.open(
      `${apiBase}/api/auth/login?handshake=${encodeURIComponent(handshake)}`,
      'goodloop-studio-auth',
      'width=520,height=640',
    );
    startHandshakePoll(handshake);
    if (!popup) {
      try {
        const res = await fetch(`${apiBase}/api/auth/login?mode=json`);
        if (res.ok) {
          const data = (await res.json()) as {token?: string};
          if (data.token) {
            acceptToken(data.token);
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
    setCandidate(null);
  };

  return (
    <div className="studio-shell">
      {user ? (
        <header className="studio-header">
          <div className="studio-header-inner">
            <div className="row" style={{gap: 16}}>
              {!isEmbed ? (
                <span className="studio-brand">
                  <Globe size={16} aria-hidden="true" />
                  Goodloop
                </span>
              ) : null}
              <nav className="studio-tabs" aria-label="主导航">
                <button
                  type="button"
                  className={`studio-tab ${!candidate && tab === 'docs' ? 'is-active' : ''}`}
                  onClick={() => {
                    setCandidate(null);
                    setTab('docs');
                  }}
                >
                  <FileText size={15} aria-hidden="true" />
                  文档
                </button>
                <button
                  type="button"
                  className={`studio-tab ${candidate || tab === 'inbox' ? 'is-active' : ''}`}
                  onClick={() => {
                    setCandidate(null);
                    setTab('inbox');
                  }}
                >
                  <Inbox size={15} aria-hidden="true" />
                  水流
                </button>
                <button
                  type="button"
                  className={`studio-tab ${!candidate && tab === 'deploys' ? 'is-active' : ''}`}
                  onClick={() => {
                    setCandidate(null);
                    setTab('deploys');
                  }}
                >
                  <Activity size={15} aria-hidden="true" />
                  发布
                </button>
              </nav>
            </div>

            <div className="row" style={{gap: 6}}>
              {user.isOwner ? (
                <AccessModeSwitch
                  mode={user.accessMode ?? 'owner_only'}
                  onChange={(nextMode, updatedAt) => {
                    setUser(prev =>
                      prev ? {...prev, accessMode: nextMode, accessUpdatedAt: updatedAt} : prev,
                    );
                  }}
                  onStatus={setStatus}
                />
              ) : null}
              <span className="row muted" style={{fontSize: 13, gap: 6, marginRight: 4}}>
                <span
                  className={`dot-status ${user.canPush ? 'ok' : 'warn'}`}
                  aria-label={user.canPush ? '直推权限' : 'PR 协作'}
                />
                {user.login}
              </span>
              <button
                type="button"
                className="btn btn-icon ux-btn-squish"
                aria-label="刷新"
                onClick={() => void loadAll()}
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-icon ux-btn-squish"
                aria-label="退出"
                onClick={() => void handleLogout()}
              >
                <LogOut size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>
      ) : null}

      <main className={`studio-main ${!candidate && tab === 'docs' && wideEditor ? 'is-wide' : ''}`}>
        {status ? (
          <div className={`notice ${status.tone}`} role="status">
            <span>{status.text}</span>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="关闭提示"
              onClick={() => setStatus(null)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {booting ? (
          <div className="stack" aria-busy="true">
            <div className="ux-skeleton" style={{height: 28, width: 180}} />
            <div className="ux-skeleton" style={{height: 18, width: '60%'}} />
            <div className="ux-skeleton" style={{height: 18, width: '42%'}} />
          </div>
        ) : !user || !state ? (
          <section className="studio-login-stage">
            <Globe size={28} strokeWidth={1.6} aria-hidden="true" />
            <h1 className="studio-login-title">Goodloop Studio</h1>
            <button
              id="studio-primary-cta"
              type="button"
              className="btn btn-primary ux-btn-squish"
              onClick={() => void handleLogin()}
            >
              <LogIn size={15} aria-hidden="true" />
              GitHub 登录
            </button>
            {candidate ? (
              <p className="muted" style={{margin: 0, fontSize: 13}}>
                登录后自动载入「{candidate.title}」
              </p>
            ) : null}
          </section>
        ) : (
          <Suspense
            fallback={
              <div className="studio-canvas stack" aria-busy="true">
                <div className="ux-skeleton" style={{height: 28, width: 180}} />
                <div className="ux-skeleton" style={{height: 220, width: '100%'}} />
              </div>
            }
          >
            {candidate ? (
              <IngestWorkbench
                state={state}
                candidate={candidate}
                onBack={() => setCandidate(null)}
                onSynced={payload => {
                  notifySynced(payload);
                  setCandidate(null);
                  setTab('docs');
                }}
                onReload={loadAll}
                onStatus={setStatus}
              />
            ) : tab === 'docs' ? (
              <TreeDocsView
                state={state}
                onReload={loadAll}
                onPatchState={updater => setState(prev => (prev ? updater(prev) : prev))}
                onStatus={setStatus}
                onWideChange={setWideEditor}
              />
            ) : tab === 'inbox' ? (
              <StreamsInboxView
                state={state}
                onReload={loadAll}
                onSelectIngest={c => setCandidate(c)}
                onStatus={setStatus}
              />
            ) : (
              <DeploysView state={state} />
            )}
          </Suspense>
        )}
      </main>
    </div>
  );
}

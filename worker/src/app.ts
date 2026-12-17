import {Hono} from 'hono';
import {cors} from 'hono/cors';
import {
  analyzeStreamDrift,
  assertSafePublicHttpsUrl,
  checkProtectedAnchors,
  compileStreamArticleToRiverMd,
  extractTreePageSlots,
  PROTECTED_ANCHORS,
  safeFetchText,
  validateMdxSyntax,
  type RiverConfluenceRef,
  type StreamContentFormat,
  type StreamManifest,
  type StreamsRegistry,
} from '@stream-river/core';
import {validateGoodloopTree, type GoodloopTree} from '../../src/domain/navigation.ts';
import {validateStreamsRegistry} from '../../src/domain/river.ts';
import {GitHubRepoGateway, type RepoGateway} from './github.ts';
import {sealSession, unsealSession, type StudioSessionPayload} from './session.ts';

export interface AuthHandshakeStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: {expirationTtl?: number}): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface WorkerEnv {
  GITHUB_REPO_OWNER?: string;
  GITHUB_REPO_NAME?: string;
  GITHUB_BRANCH?: string;
  STUDIO_ORIGIN?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  /** 仅本地开发与沙盒 E2E 允许开启 */
  DEV_AUTH_ENABLED?: string;
  AUTH_HANDSHAKES?: AuthHandshakeStore;
}

export interface CreateStudioAppOptions {
  gateway?: RepoGateway;
  fetchImpl?: typeof fetch;
  envOverride?: Partial<WorkerEnv>;
}

export type StudioAccessMode = 'owner_only' | 'collaborators';

export interface StudioAccessPolicy {
  mode: StudioAccessMode;
  updatedAt: string | null;
  updatedBy: string | null;
}

const DOC_ID_RE = /^[a-z0-9][\w-]*(?:\/[\w-]+)*$/i;
const HANDSHAKE_RE = /^[a-f0-9]{32,128}$/i;
const HANDSHAKE_TTL_SEC = 120;
const ACCESS_POLICY_KV_KEY = 'studio:access_policy';
const DEFAULT_ACCESS_POLICY: StudioAccessPolicy = {
  mode: 'owner_only',
  updatedAt: null,
  updatedBy: null,
};

function isRepoOwner(login: string, env: {GITHUB_REPO_OWNER: string}): boolean {
  return login.trim().toLowerCase() === env.GITHUB_REPO_OWNER.trim().toLowerCase();
}

function resolveEnv(cEnv: WorkerEnv | undefined, override?: Partial<WorkerEnv>): Required<Pick<WorkerEnv, 'GITHUB_REPO_OWNER' | 'GITHUB_REPO_NAME' | 'GITHUB_BRANCH' | 'STUDIO_ORIGIN' | 'SESSION_SECRET'>> & WorkerEnv {
  const merged = {...(cEnv ?? {}), ...(override ?? {})};
  return {
    ...merged,
    GITHUB_REPO_OWNER: merged.GITHUB_REPO_OWNER || 'AdgaiWalker',
    GITHUB_REPO_NAME: merged.GITHUB_REPO_NAME || 'deepseek-bot-guide',
    GITHUB_BRANCH: merged.GITHUB_BRANCH || 'main',
    STUDIO_ORIGIN: (merged.STUDIO_ORIGIN || 'https://studio.goodloop.si').replace(/\/+$/, ''),
    SESSION_SECRET:
      merged.SESSION_SECRET ||
      (merged.DEV_AUTH_ENABLED === 'true' ? 'dev-only-insecure-secret-change-in-prod-32bytes' : ''),
  };
}

function getBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function renderPopupDeniedHtml(studioOrigin: string, login: string, customMessage?: string): string {
  const safeOrigin = JSON.stringify(studioOrigin);
  const message =
    customMessage ||
    `当前 GitHub 账号（@${login}）未获得 Goodloop 仓库编辑权限。如需协作，请联系管理员在 GitHub Collaborators 中添加。`;
  const safeMsg = JSON.stringify(message);
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>无编辑权限 · Goodloop Studio</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;padding:28px;color:#111;background:#fafafa;line-height:1.6}h1{font-size:18px;margin:0 0 8px}p{margin:0;color:#525252;font-size:14px}</style>
</head>
<body>
  <h1>无编辑权限</h1>
  <p>${message.replace(/</g, '&lt;')}</p>
<script>
(function () {
  var studioOrigin = ${safeOrigin};
  var msg = ${safeMsg};
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage({ type: 'studio:auth-denied', message: msg }, studioOrigin);
    }
  } catch (e) {}
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      var bc = new BroadcastChannel('goodloop-studio-auth');
      bc.postMessage({ type: 'studio:auth-denied', message: msg });
      setTimeout(function () { try { bc.close(); } catch (e) {} }, 150);
    }
  } catch (e) {}
})();
</script></body></html>`;
}

function renderPopupCallbackHtml(studioOrigin: string, token: string, hasHandshake = false): string {
  const safeOrigin = JSON.stringify(studioOrigin);
  const safeToken = JSON.stringify(token);
  const safeHandshake = hasHandshake ? 'true' : 'false';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Goodloop Studio 登录完成</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#111;background:#fafafa}a.btn{display:inline-block;margin-top:12px;padding:8px 14px;border-radius:8px;background:#111;color:#fff;text-decoration:none}</style>
</head>
<body><p id="msg">登录完成，正在返回 Goodloop Studio…</p>
<div id="fallback" style="display:none">
  <p id="fallback-text">已获得登录会话，请直接进入独立 Studio：</p>
  <a class="btn" id="openStudio" href="#">直接进入独立 Studio</a>
</div>
<script>
(function () {
  var studioOrigin = ${safeOrigin};
  var token = ${safeToken};
  var hasHandshake = ${safeHandshake};
  var delivered = false;
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage({ type: 'studio:auth-complete', token: token }, studioOrigin);
      delivered = true;
    }
  } catch (e) {}
  var bc = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('goodloop-studio-auth');
      bc.onmessage = function (ev) {
        if (ev && ev.data && ev.data.type === 'studio:auth-ack') {
          delivered = true;
          try { bc.close(); } catch (e) {}
          window.close();
        }
      };
      bc.postMessage({ type: 'studio:auth-complete', token: token });
    }
  } catch (e) {}
  if (delivered) {
    setTimeout(function () {
      try { if (bc) bc.close(); } catch (e) {}
      window.close();
    }, 150);
    return;
  }
  setTimeout(function () {
    if (delivered) return;
    try { if (bc) bc.close(); } catch (e) {}
    if (hasHandshake) {
      var msgEl = document.getElementById('msg');
      if (msgEl) msgEl.textContent = '登录已完成，正在同步至控制面（可关闭此窗口）';
      window.close();
      return;
    }
    try { window.sessionStorage.setItem('goodloop_studio_session_jwe', token); } catch (e) {}
    try { window.localStorage.setItem('goodloop_studio_session_jwe', token); } catch (e) {}
    var link = document.getElementById('openStudio');
    if (link) {
      link.setAttribute('href', studioOrigin);
      link.addEventListener('click', function (ev) {
        ev.preventDefault();
        window.location.replace(studioOrigin);
      });
    }
    var fb = document.getElementById('fallback');
    if (fb) fb.style.display = 'block';
  }, 450);
})();
</script></body></html>`;
}

function findPageSourceInTree(tree: GoodloopTree, docId: string): {source?: string; sourcePublic?: boolean} | null {
  for (const node of tree.children) {
    if (node.kind !== 'section') continue;
    const list = node.children ? node.children.flatMap(g => g.pages) : (node.pages ?? []);
    const hit = list.find(p => p.doc === docId);
    if (hit) return {source: hit.source, sourcePublic: hit.sourcePublic};
  }
  return null;
}

async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return `sha256:${Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')}`;
}

function nowIsoInShanghai(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+08:00`;
}

async function normalizeStreamManifest(
  parsed: Record<string, unknown>,
  target: {id: string; name: string; manifestUrl: string},
): Promise<StreamManifest> {
  if (
    typeof parsed.version === 'string' &&
    parsed.version.startsWith('https://jsonfeed.org/version/') &&
    Array.isArray(parsed.items)
  ) {
    const origin = new URL(target.manifestUrl).origin;
    const feedItems = parsed.items as Array<Record<string, unknown>>;
    const items = await Promise.all(
      feedItems.map(async (raw, idx) => {
        const url = typeof raw.url === 'string' && raw.url.startsWith('http') ? raw.url : origin;
        const rawId = typeof raw.id === 'string' ? raw.id : url;
        const slugCandidate = rawId.replace(/\/+$/, '').split('/').pop() || `item-${idx + 1}`;
        const slug = slugCandidate.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || `item-${idx + 1}`;
        const contentText = typeof raw.content_text === 'string' ? raw.content_text : '';
        const contentHtml = typeof raw.content_html === 'string' ? raw.content_html : '';
        const body = contentText || contentHtml || (typeof raw.summary === 'string' ? raw.summary : '');
        const sha = await computeSha256Hex(body);
        const date =
          typeof raw.date_modified === 'string'
            ? raw.date_modified
            : typeof raw.date_published === 'string'
              ? raw.date_published
              : new Date().toISOString();
        return {
          slug,
          title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : slug,
          summary: typeof raw.summary === 'string' ? raw.summary : '',
          url,
          rawMdUrl: url,
          contentUrl: url,
          contentFormat: (contentText ? 'gfm' : 'html') as StreamContentFormat,
          contentSha256: sha,
          sha256: sha,
          lang: typeof raw.language === 'string' ? raw.language : 'zh-CN',
          date,
          updated: date,
          tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
          citable: true,
        };
      }),
    );
    return {
      contract: 'stream-river/v1',
      role: 'stream',
      stream: {
        id: target.id,
        name: (typeof parsed.title === 'string' && parsed.title.trim()) || target.name,
        origin,
        manifestUrl: target.manifestUrl,
        postUrlTemplate: `${origin}/posts/{slug}`,
        defaultFormat: 'html',
      },
      items,
    };
  }
  return parsed as unknown as StreamManifest;
}

function buildConfluenceRefs(tree: GoodloopTree, streams: StreamsRegistry): RiverConfluenceRef[] {
  const byId = new Map(streams.streams.map(s => [s.id, s]));
  const refs: RiverConfluenceRef[] = [];
  for (const slot of extractTreePageSlots(tree)) {
    if (!slot.source || !slot.source.includes(':')) continue;
    const idx = slot.source.indexOf(':');
    const streamId = slot.source.slice(0, idx);
    const slug = slot.source.slice(idx + 1);
    const stream = byId.get(streamId);
    const sourceUrl =
      stream && slot.sourcePublic !== false
        ? stream.postUrlTemplate.replace('{slug}', slug)
        : null;
    refs.push({doc: slot.doc, streamId, slug, sourceUrl});
  }
  return refs;
}

export function createStudioApp(options?: CreateStudioAppOptions) {
  const app = new Hono<{Bindings: WorkerEnv; Variables: {session: StudioSessionPayload}}>();
  app.onError((err, c) => {
    console.error('[goodloop-studio-api]', err);
    return c.json({code: 'internal-error', message: err instanceof Error ? err.message : String(err)}, 500);
  });
  const fetcher: typeof fetch = options?.fetchImpl
    ? (input, init) => options.fetchImpl!(input, init)
    : (input, init) => fetch(input, init);
  const memoryHandshakes = new Map<string, {token: string; expiresAt: number}>();
  let memoryAccessPolicy: StudioAccessPolicy = {...DEFAULT_ACCESS_POLICY};

  const readAccessPolicy = async (env: WorkerEnv): Promise<StudioAccessPolicy> => {
    if (env.AUTH_HANDSHAKES) {
      try {
        const raw = await env.AUTH_HANDSHAKES.get(ACCESS_POLICY_KV_KEY);
        if (!raw) return {...DEFAULT_ACCESS_POLICY};
        const parsed = JSON.parse(raw) as Partial<StudioAccessPolicy>;
        if (parsed.mode === 'collaborators' || parsed.mode === 'owner_only') {
          return {
            mode: parsed.mode,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
            updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
          };
        }
      } catch {
        // fail-closed to owner_only on storage or parse error
      }
      return {...DEFAULT_ACCESS_POLICY};
    }
    return {...memoryAccessPolicy};
  };

  const writeAccessPolicy = async (
    env: WorkerEnv,
    mode: StudioAccessMode,
    updatedBy: string,
  ): Promise<StudioAccessPolicy> => {
    const next: StudioAccessPolicy = {
      mode,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    if (env.AUTH_HANDSHAKES) {
      await env.AUTH_HANDSHAKES.put(ACCESS_POLICY_KV_KEY, JSON.stringify(next));
    } else {
      memoryAccessPolicy = next;
    }
    return next;
  };

  const evaluateUserAccess = (
    user: {login: string; canPush: boolean},
    env: {GITHUB_REPO_OWNER: string},
    policy: StudioAccessPolicy,
  ): {allowed: true} | {allowed: false; code: 'no_push' | 'owner_only'; message: string} => {
    if (user.canPush !== true) {
      return {
        allowed: false,
        code: 'no_push',
        message: `当前 GitHub 账号（@${user.login}）未获得 Goodloop 仓库编辑权限`,
      };
    }
    if (policy.mode === 'owner_only' && !isRepoOwner(user.login, env)) {
      return {
        allowed: false,
        code: 'owner_only',
        message: `当前为仅站长模式，共创准入已关闭（@${user.login}）`,
      };
    }
    return {allowed: true};
  };

  const putHandshakeToken = async (env: WorkerEnv, handshake: string, token: string): Promise<void> => {
    const key = `hs:${handshake}`;
    if (env.AUTH_HANDSHAKES) {
      await env.AUTH_HANDSHAKES.put(key, token, {expirationTtl: HANDSHAKE_TTL_SEC});
      return;
    }
    memoryHandshakes.set(key, {token, expiresAt: Date.now() + HANDSHAKE_TTL_SEC * 1000});
  };

  const takeHandshakeToken = async (env: WorkerEnv, handshake: string): Promise<string | null> => {
    const key = `hs:${handshake}`;
    if (env.AUTH_HANDSHAKES) {
      const value = await env.AUTH_HANDSHAKES.get(key);
      if (value) await env.AUTH_HANDSHAKES.delete(key);
      return value;
    }
    const entry = memoryHandshakes.get(key);
    memoryHandshakes.delete(key);
    if (!entry || entry.expiresAt < Date.now()) return null;
    return entry.token;
  };

  app.use('/api/*', async (c, next) => {
    const env = resolveEnv(c.env, options?.envOverride);
    const middleware = cors({
      origin: origin => (origin === env.STUDIO_ORIGIN ? origin : env.STUDIO_ORIGIN),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    });
    await middleware(c, next);
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Robots-Tag', 'noindex, nofollow');
  });

  const getGateway = (env: ReturnType<typeof resolveEnv>): RepoGateway => {
    if (options?.gateway) return options.gateway;
    return new GitHubRepoGateway({
      owner: env.GITHUB_REPO_OWNER,
      repo: env.GITHUB_REPO_NAME,
      branch: env.GITHUB_BRANCH,
      fetchImpl: fetcher,
    });
  };

  type SessionAuthResult =
    | {ok: true; session: StudioSessionPayload}
    | {ok: false; status: 401 | 403; code: 'unauthorized' | 'forbidden'; message: string};

  const requireAuthorizedSession = async (c: {
    req: {header: (name: string) => string | undefined};
    env: WorkerEnv;
  }): Promise<SessionAuthResult> => {
    const env = resolveEnv(c.env, options?.envOverride);
    if (!env.SESSION_SECRET) return {ok: false, status: 401, code: 'unauthorized', message: '未登录'};
    const token = getBearerToken(c.req.header('Authorization'));
    if (!token) return {ok: false, status: 401, code: 'unauthorized', message: '未登录'};
    const session = await unsealSession(token, env.SESSION_SECRET);
    if (!session) return {ok: false, status: 401, code: 'unauthorized', message: '未登录'};
    const policy = await readAccessPolicy(env);
    const decision = evaluateUserAccess(session, env, policy);
    if (!decision.allowed) {
      return {ok: false, status: 403, code: 'forbidden', message: decision.message};
    }
    return {ok: true, session};
  };

  // 1. GET /api/auth/login
  app.get('/api/auth/login', async c => {
    const env = resolveEnv(c.env, options?.envOverride);
    const rawHandshake = c.req.query('handshake')?.trim() ?? '';
    const handshake = HANDSHAKE_RE.test(rawHandshake) ? rawHandshake : '';
    if (env.DEV_AUTH_ENABLED === 'true') {
      const gw = getGateway(env);
      const user = await gw.getUserAndPermissions('dev-local-token');
      const policy = await readAccessPolicy(env);
      const decision = evaluateUserAccess(user, env, policy);
      if (!decision.allowed) {
        if (handshake) {
          await putHandshakeToken(
            env,
            handshake,
            `${decision.code === 'owner_only' ? 'denied_locked:' : 'denied:'}${user.login}`,
          );
        }
        if (c.req.query('mode') === 'json') {
          return c.json({code: 'forbidden', message: decision.message}, 403);
        }
        return c.html(renderPopupDeniedHtml(env.STUDIO_ORIGIN, user.login, decision.message), 403);
      }
      const token = await sealSession(
        {login: user.login, avatarUrl: user.avatarUrl, accessToken: 'dev-local-token', canPush: user.canPush},
        env.SESSION_SECRET,
      );
      if (handshake) await putHandshakeToken(env, handshake, token);
      if (c.req.query('mode') === 'json') {
        return c.json({token, user});
      }
      return c.html(renderPopupCallbackHtml(env.STUDIO_ORIGIN, token, Boolean(handshake)));
    }
    if (!env.GITHUB_CLIENT_ID) {
      return c.json({code: 'oauth-not-configured', message: '未配置 GITHUB_CLIENT_ID'}, 503);
    }
    if (!env.SESSION_SECRET) {
      return c.json({code: 'session-secret-not-configured', message: '未配置 SESSION_SECRET'}, 503);
    }
    const state = crypto.randomUUID();
    const redirectUri = new URL('/api/auth/callback', c.req.url).toString();
    const authorizeUrl = new URL('https://github.com/login/oauth/authorize');
    authorizeUrl.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('scope', 'public_repo read:user');
    authorizeUrl.searchParams.set('state', state);
    c.header('Set-Cookie', `gl_oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600`, {append: true});
    if (handshake) {
      c.header('Set-Cookie', `gl_oauth_handshake=${handshake}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600`, {append: true});
    }
    return c.redirect(authorizeUrl.toString(), 302);
  });

  // 2. GET /api/auth/callback
  app.get('/api/auth/callback', async c => {
    const env = resolveEnv(c.env, options?.envOverride);
    const code = c.req.query('code');
    const state = c.req.query('state');
    const cookieHeader = c.req.header('Cookie') ?? '';
    const stateCookie = cookieHeader.match(/(?:^|;\s*)gl_oauth_state=([^;]+)/)?.[1];
    const rawHandshake = cookieHeader.match(/(?:^|;\s*)gl_oauth_handshake=([^;]+)/)?.[1] ?? '';
    const handshake = HANDSHAKE_RE.test(rawHandshake) ? rawHandshake : '';
    if (!code || !state || !stateCookie || state !== stateCookie) {
      return c.json({code: 'invalid-oauth-state', message: 'OAuth state 校验失败'}, 400);
    }
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
      return c.json({code: 'oauth-not-configured', message: '缺少 GitHub OAuth 凭据'}, 503);
    }
    if (!env.SESSION_SECRET) {
      return c.json({code: 'session-secret-not-configured', message: '未配置 SESSION_SECRET'}, 503);
    }
    const tokenRes = await fetcher('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'GoodloopStudioWorker/1.0',
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
      }),
    });
    const tokenJson = (await tokenRes.json()) as {access_token?: string; error?: string};
    if (!tokenJson.access_token) {
      return c.json({code: 'oauth-exchange-failed', message: tokenJson.error || '无法换取 GitHub 令牌'}, 401);
    }
    const gw = getGateway(env);
    const user = await gw.getUserAndPermissions(tokenJson.access_token);
    c.header('Set-Cookie', 'gl_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0', {append: true});
    c.header('Set-Cookie', 'gl_oauth_handshake=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0', {append: true});
    const policy = await readAccessPolicy(env);
    const decision = evaluateUserAccess(user, env, policy);
    if (!decision.allowed) {
      if (handshake) {
        await putHandshakeToken(
          env,
          handshake,
          `${decision.code === 'owner_only' ? 'denied_locked:' : 'denied:'}${user.login}`,
        );
      }
      return c.html(renderPopupDeniedHtml(env.STUDIO_ORIGIN, user.login, decision.message), 403);
    }
    const sealed = await sealSession(
      {
        login: user.login,
        avatarUrl: user.avatarUrl,
        accessToken: tokenJson.access_token,
        canPush: user.canPush,
      },
      env.SESSION_SECRET,
    );
    if (handshake) {
      await putHandshakeToken(env, handshake, sealed);
    }
    return c.html(renderPopupCallbackHtml(env.STUDIO_ORIGIN, sealed, Boolean(handshake)));
  });

  // 2b. GET /api/auth/poll (one-time token handoff for storage-partitioned cross-site iframes)
  app.get('/api/auth/poll', async c => {
    const env = resolveEnv(c.env, options?.envOverride);
    const handshake = c.req.query('handshake')?.trim() ?? '';
    c.header('Cache-Control', 'no-store');
    if (!HANDSHAKE_RE.test(handshake)) {
      return c.json({code: 'invalid-handshake', message: '非法登录握手凭据'}, 400);
    }
    const value = await takeHandshakeToken(env, handshake);
    if (!value) {
      return c.json({status: 'pending'});
    }
    if (value.startsWith('denied_locked:')) {
      const login = value.slice('denied_locked:'.length);
      return c.json({
        status: 'denied',
        message: `当前为仅站长模式，共创准入已关闭（@${login}）`,
      });
    }
    if (value.startsWith('denied:')) {
      const login = value.slice('denied:'.length);
      return c.json({
        status: 'denied',
        message: `当前 GitHub 账号（@${login}）未获得 Goodloop 仓库编辑权限`,
      });
    }
    return c.json({status: 'ready', token: value});
  });

  // 3. GET /api/auth/me
  app.get('/api/auth/me', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const {session} = auth;
    const env = resolveEnv(c.env, options?.envOverride);
    const policy = await readAccessPolicy(env);
    return c.json({
      login: session.login,
      avatarUrl: session.avatarUrl,
      canPush: session.canPush,
      isOwner: isRepoOwner(session.login, env),
      accessMode: policy.mode,
      accessUpdatedAt: policy.updatedAt,
      repo: `${env.GITHUB_REPO_OWNER}/${env.GITHUB_REPO_NAME}`,
      branch: env.GITHUB_BRANCH,
    });
  });

  // 3b. POST /api/admin/access-policy (owner-only co-creation gate switch)
  app.post('/api/admin/access-policy', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const env = resolveEnv(c.env, options?.envOverride);
    if (!isRepoOwner(auth.session.login, env)) {
      return c.json({code: 'forbidden', message: '仅仓库所有者可切换共创准入开关'}, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as {mode?: unknown};
    if (body.mode !== 'owner_only' && body.mode !== 'collaborators') {
      return c.json({code: 'invalid-mode', message: 'mode 必须为 owner_only 或 collaborators'}, 400);
    }
    const next = await writeAccessPolicy(env, body.mode, auth.session.login);
    return c.json(next);
  });

  // 4. POST /api/auth/logout
  app.post('/api/auth/logout', c => c.body(null, 204));

  // 5. GET /api/repo/state
  app.get('/api/repo/state', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const env = resolveEnv(c.env, options?.envOverride);
    const state = await getGateway(env).getRepoState(auth.session.accessToken);
    return c.json({...state, protectedAnchors: PROTECTED_ANCHORS});
  });

  // 6. GET /api/repo/doc/:docId
  app.get('/api/repo/doc/:docId', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const docId = decodeURIComponent(c.req.param('docId'));
    if (!DOC_ID_RE.test(docId) || docId.includes('..')) {
      return c.json({code: 'invalid-doc-id', message: `非法文档 ID：${docId}`}, 400);
    }
    const env = resolveEnv(c.env, options?.envOverride);
    const gw = getGateway(env);
    const [doc, state] = await Promise.all([
      gw.getDoc(auth.session.accessToken, docId),
      gw.getRepoState(auth.session.accessToken),
    ]);
    if (!doc) return c.json({code: 'doc-not-found', message: `找不到文档：${docId}`}, 404);
    const slot = findPageSourceInTree(state.tree as unknown as GoodloopTree, docId);
    return c.json({
      ...doc,
      source: slot?.source ?? null,
      sourcePublic: slot?.sourcePublic ?? true,
      protectedAnchors: [...(PROTECTED_ANCHORS[docId] ?? [])],
    });
  });

  // 7. POST /api/streams/scan
  app.post('/api/streams/scan', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const {session} = auth;
    const env = resolveEnv(c.env, options?.envOverride);
    const body = (await c.req.json().catch(() => ({}))) as {manifestUrls?: string[]};
    const state = await getGateway(env).getRepoState(session.accessToken);
    const slots = extractTreePageSlots(state.tree as Parameters<typeof extractTreePageSlots>[0]);

    const targets =
      Array.isArray(body.manifestUrls) && body.manifestUrls.length > 0
        ? body.manifestUrls.map(url => ({id: 'custom', name: url, manifestUrl: url}))
        : state.streams.streams;

    const newItems: Array<{streamId: string; streamName: string; item: unknown}> = [];
    const updatedItems: Array<{streamId: string; streamName: string; update: unknown}> = [];
    const withdrawnItems: Array<{streamId: string; streamName: string; withdrawn: unknown}> = [];
    const errors: Array<{manifestUrl: string; error: string}> = [];

    for (const target of targets) {
      try {
        assertSafePublicHttpsUrl(target.manifestUrl);
        const fetched = await safeFetchText(target.manifestUrl, {fetchImpl: fetcher, timeoutMs: 5_000});
        if (fetched.status !== 200) throw new Error(`HTTP ${fetched.status}`);
        const parsed = JSON.parse(fetched.text) as Record<string, unknown>;
        const manifest = await normalizeStreamManifest(parsed, target);
        const report = analyzeStreamDrift({
          stream: {id: manifest.stream?.id || target.id, name: manifest.stream?.name || target.name},
          manifest,
          slots,
        });
        for (const item of report.newItems) newItems.push({streamId: report.streamId, streamName: report.streamName, item});
        for (const update of report.updatedItems) updatedItems.push({streamId: report.streamId, streamName: report.streamName, update});
        for (const withdrawn of report.withdrawnItems) withdrawnItems.push({streamId: report.streamId, streamName: report.streamName, withdrawn});
      } catch (err) {
        errors.push({
          manifestUrl: target.manifestUrl,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return c.json({
      streams: state.streams.streams,
      newItems,
      updatedItems,
      withdrawnItems,
      errors,
    });
  });

  // 7b. POST /api/streams/preview (server-side SSRF-guarded fetch so non-CORS external blogs preview cleanly)
  app.post('/api/streams/preview', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const body = (await c.req.json().catch(() => null)) as {url?: string} | null;
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!url) return c.json({code: 'invalid-payload', message: '缺少上游正文地址'}, 400);
    try {
      assertSafePublicHttpsUrl(url);
    } catch (err) {
      return c.json({code: 'invalid-content-url', message: err instanceof Error ? err.message : '非法上游正文地址'}, 400);
    }
    try {
      const fetched = await safeFetchText(url, {fetchImpl: fetcher, timeoutMs: 8_000});
      if (fetched.status !== 200) {
        return c.json({code: 'upstream-fetch-failed', message: `拉取上游正文失败：HTTP ${fetched.status}`}, 502);
      }
      return c.json({content: fetched.text});
    } catch (err) {
      return c.json({code: 'upstream-fetch-failed', message: err instanceof Error ? err.message : '拉取上游正文失败'}, 502);
    }
  });

  // 8. POST /api/repo/mutate
  app.post('/api/repo/mutate', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const {session} = auth;
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body.confirm !== true) {
      return c.json({code: 'confirm-required', message: '危险写操作必须显式传 confirm: true'}, 400);
    }

    const action = typeof body.action === 'string' ? body.action : '';
    const env = resolveEnv(c.env, options?.envOverride);
    const gw = getGateway(env);
    const state = await gw.getRepoState(session.accessToken);
    const currentTree = state.tree as unknown as GoodloopTree;

    const baseSha = typeof body.baseSha === 'string' ? body.baseSha.trim() : '';
    if (
      baseSha &&
      (action === 'save_doc' ||
        action === 'create_doc' ||
        action === 'delete_doc' ||
        action === 'update_tree' ||
        action === 'update_streams' ||
        action === 'ingest_stream_item') &&
      baseSha !== state.headSha
    ) {
      return c.json(
        {
          code: 'sha-conflict',
          message: '远端仓库已有新提交，为避免覆盖最新内容已拦截本次保存。请点击顶部刷新同步后再提交。',
          headSha: state.headSha,
        },
        409,
      );
    }

    if (action === 'save_doc') {
      const docId = String(body.docId ?? '').trim();
      const content = typeof body.content === 'string' ? body.content : null;
      const ext = body.ext === '.mdx' ? '.mdx' : '.md';
      const allowAnchorRemoval = body.allowAnchorRemoval === true;
      if (!DOC_ID_RE.test(docId) || content === null) {
        return c.json({code: 'invalid-payload', message: '缺少合法 docId 或 content'}, 400);
      }
      if (ext === '.mdx') {
        const mdxCheck = validateMdxSyntax(content);
        if (!mdxCheck.ok) {
          return c.json({code: 'mdx-syntax-error', message: 'MDX 语法预检未通过', errors: mdxCheck.errors}, 400);
        }
      }
      if (!allowAnchorRemoval) {
        const anchorCheck = checkProtectedAnchors(docId, content);
        if (!anchorCheck.ok) {
          return c.json(
            {
              code: 'protected-anchor-missing',
              message: `缺失受保护锚点：${anchorCheck.missing.join('、')}`,
              missing: anchorCheck.missing,
            },
            400,
          );
        }
      }
      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        upsert: [{path: `docs/${docId}${ext}`, content: `${content.replace(/\r\n?/g, '\n').trimEnd()}\n`}],
        message: typeof body.message === 'string' && body.message.trim() ? body.message.trim() : `studio: 更新文档 ${docId}`,
      });
      return c.json(res);
    }

    if (action === 'create_doc') {
      const docId = String(body.docId ?? '').trim();
      const title = String(body.title ?? '').trim() || docId;
      const groupId = String(body.groupId ?? '').trim();
      const content = typeof body.content === 'string' ? body.content : `---\ntitle: ${title}\n---\n\n# ${title}\n\n`;
      if (!DOC_ID_RE.test(docId) || !groupId) {
        return c.json({code: 'invalid-payload', message: '缺少合法 docId 或 groupId'}, 400);
      }
      if (state.docs.some(d => d.docId === docId)) {
        return c.json(
          {code: 'doc-already-exists', message: `文档 ID「${docId}」已存在，请更换 Slug 或直接编辑原文档`},
          409,
        );
      }
      const nextTree = structuredClone(currentTree);
      const addedAt = nowIsoInShanghai();
      let inserted = false;
      for (const node of nextTree.children) {
        if (node.kind !== 'section') continue;
        if (node.id === groupId && node.pages) {
          node.pages.push({doc: docId, addedAt});
          inserted = true;
        } else if (node.children) {
          const g = node.children.find(ch => ch.id === groupId);
          if (g) {
            g.pages.push({doc: docId, addedAt});
            inserted = true;
          }
        }
      }
      if (!inserted) return c.json({code: 'group-not-found', message: `找不到分组：${groupId}`}, 404);
      const check = validateGoodloopTree(nextTree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);

      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        upsert: [
          {path: `docs/${docId}.md`, content: `${content.replace(/\r\n?/g, '\n').trimEnd()}\n`},
          {path: 'content/goodloop-tree.json', content: `${JSON.stringify(nextTree, null, 2)}\n`},
        ],
        message: `studio: 新建文档 ${docId}`,
      });
      return c.json(res);
    }

    if (action === 'delete_doc') {
      const docId = String(body.docId ?? '').trim();
      const deleteFile = body.deleteFile === true;
      if (!DOC_ID_RE.test(docId)) {
        return c.json({code: 'invalid-doc-id', message: `非法文档 ID：${docId}`}, 400);
      }
      if (PROTECTED_ANCHORS[docId]?.length && body.allowAnchorRemoval !== true) {
        return c.json({code: 'protected-doc', message: `文档 ${docId} 包含受保护公共锚点，禁止直接删除`}, 400);
      }
      const nextTree = structuredClone(currentTree);
      let removed = false;
      for (const node of nextTree.children) {
        if (node.kind !== 'section') continue;
        if (node.pages) {
          const idx = node.pages.findIndex(p => p.doc === docId);
          if (idx >= 0) {
            node.pages.splice(idx, 1);
            removed = true;
          }
        } else if (node.children) {
          for (const g of node.children) {
            const idx = g.pages.findIndex(p => p.doc === docId);
            if (idx >= 0) {
              g.pages.splice(idx, 1);
              removed = true;
            }
          }
        }
      }
      if (!removed) return c.json({code: 'doc-not-found', message: `目录树中找不到 ${docId}`}, 404);
      const check = validateGoodloopTree(nextTree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);

      const existing = state.docs.find(d => d.docId === docId);
      const i18nPaths = state.i18nDocPaths?.[docId] ?? [];
      const removePaths = deleteFile
        ? Array.from(new Set([...(existing ? [`docs/${docId}${existing.ext}`] : []), ...i18nPaths]))
        : [];
      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        upsert: [{path: 'content/goodloop-tree.json', content: `${JSON.stringify(nextTree, null, 2)}\n`}],
        remove: removePaths,
        message: `studio: 移出文档 ${docId}`,
      });
      return c.json(res);
    }

    if (action === 'update_tree') {
      const check = validateGoodloopTree(body.tree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);
      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        upsert: [{path: 'content/goodloop-tree.json', content: `${JSON.stringify(body.tree, null, 2)}\n`}],
        message: typeof body.message === 'string' && body.message.trim() ? body.message.trim() : 'studio: 更新目录树结构',
      });
      return c.json(res);
    }

    if (action === 'update_streams') {
      const check = validateStreamsRegistry(body.streams);
      if (!check.ok) return c.json({code: 'invalid-streams', message: check.errors.join('；')}, 400);
      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        upsert: [{path: 'content/streams.json', content: `${JSON.stringify(check.registry, null, 2)}\n`}],
        message: 'studio: 更新已登记水流名录',
      });
      return c.json(res);
    }

    if (action === 'ingest_stream_item') {
      const streamId = String(body.streamId ?? '').trim();
      const slug = String(body.slug ?? '').trim();
      const docId = String(body.docId ?? slug).trim();
      const title = String(body.title ?? slug).trim();
      const groupId = String(body.groupId ?? '').trim();
      const sourcePublic = body.sourcePublic !== false;
      const format = (body.format as StreamContentFormat | undefined) ?? 'portable-markdown/v1';
      const streamOrigin = String(body.streamOrigin ?? '').trim();
      let rawContent = typeof body.rawContent === 'string' ? body.rawContent : '';

      if (!DOC_ID_RE.test(docId) || !streamId || !slug || !groupId || !streamOrigin) {
        return c.json({code: 'invalid-payload', message: '收录参数不完整'}, 400);
      }

      if (!rawContent && typeof body.contentUrl === 'string') {
        try {
          assertSafePublicHttpsUrl(body.contentUrl);
        } catch (err) {
          return c.json(
            {code: 'invalid-content-url', message: err instanceof Error ? err.message : '非法上游正文地址'},
            400,
          );
        }
        try {
          const fetched = await safeFetchText(body.contentUrl, {fetchImpl: fetcher, timeoutMs: 8_000});
          if (fetched.status !== 200) {
            return c.json({code: 'upstream-fetch-failed', message: `拉取上游正文失败：HTTP ${fetched.status}`}, 502);
          }
          rawContent = fetched.text;
        } catch (err) {
          return c.json(
            {code: 'upstream-fetch-failed', message: err instanceof Error ? err.message : '拉取上游正文失败'},
            502,
          );
        }
      }

      const compiled = compileStreamArticleToRiverMd({
        title,
        rawContent,
        format,
        streamOrigin,
        riverConfluences: buildConfluenceRefs(currentTree, state.streams),
      });

      if (PROTECTED_ANCHORS[docId]?.length && body.allowAnchorRemoval !== true) {
        const anchorCheck = checkProtectedAnchors(docId, compiled.markdown);
        if (!anchorCheck.ok) {
          return c.json(
            {
              code: 'protected-anchor-missing',
              message: `缺失受保护锚点：${anchorCheck.missing.join('、')}`,
              missing: anchorCheck.missing,
            },
            400,
          );
        }
      }

      const nextTree = structuredClone(currentTree);
      const sourceCoord = `${streamId}:${slug}`;
      const providedSha = typeof body.sourceSha256 === 'string' && body.sourceSha256.trim() ? body.sourceSha256.trim() : '';
      const resolvedSha256 = providedSha || (rawContent ? await computeSha256Hex(rawContent) : '');

      // Update in-place if docId already exists (moving if user chose a different groupId); otherwise insert into groupId
      let existingGroupId: string | null = null;
      let existingList: Array<{doc: string; source?: string; sourcePublic?: boolean; sourceSha256?: string; addedAt?: string}> | null = null;
      let existingIdx = -1;
      for (const node of nextTree.children) {
        if (node.kind !== 'section') continue;
        if (node.pages) {
          const idx = node.pages.findIndex(p => p.doc === docId);
          if (idx >= 0) {
            existingGroupId = node.id;
            existingList = node.pages;
            existingIdx = idx;
          }
        } else if (node.children) {
          for (const g of node.children) {
            const idx = g.pages.findIndex(p => p.doc === docId);
            if (idx >= 0) {
              existingGroupId = g.id;
              existingList = g.pages;
              existingIdx = idx;
            }
          }
        }
      }

      const existingAddedAt = existingList && existingIdx >= 0 ? existingList[existingIdx]?.addedAt : undefined;
      const pageEntry = {
        doc: docId,
        source: sourceCoord,
        ...(sourcePublic ? {} : {sourcePublic: false}),
        ...(resolvedSha256 ? {sourceSha256: resolvedSha256} : {}),
        addedAt: existingAddedAt ?? nowIsoInShanghai(),
      };

      const appendToGroup = (targetGroupId: string): boolean => {
        for (const node of nextTree.children) {
          if (node.kind !== 'section') continue;
          if (node.id === targetGroupId && node.pages) {
            node.pages.push(pageEntry);
            return true;
          }
          if (node.children) {
            const g = node.children.find(ch => ch.id === targetGroupId);
            if (g) {
              g.pages.push(pageEntry);
              return true;
            }
          }
        }
        return false;
      };

      let placed = false;
      let actualGroupId = groupId;
      if (existingList && existingIdx >= 0 && existingGroupId) {
        if (!groupId || groupId === existingGroupId) {
          existingList[existingIdx] = pageEntry;
          actualGroupId = existingGroupId;
          placed = true;
        } else {
          existingList.splice(existingIdx, 1);
          placed = appendToGroup(groupId);
          if (!placed) return c.json({code: 'group-not-found', message: `找不到目标分组：${groupId}`}, 404);
          actualGroupId = groupId;
        }
      } else {
        placed = appendToGroup(groupId);
      }
      if (!placed) return c.json({code: 'group-not-found', message: `找不到目标分组：${groupId}`}, 404);

      const check = validateGoodloopTree(nextTree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);

      const existing = state.docs.find(d => d.docId === docId);
      const removePaths = existing?.ext === '.mdx' ? [`docs/${docId}.mdx`] : [];
      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        upsert: [
          {path: `docs/${docId}.md`, content: compiled.markdown},
          {path: 'content/goodloop-tree.json', content: `${JSON.stringify(nextTree, null, 2)}\n`},
        ],
        remove: removePaths,
        message: `river: 收录 ${sourceCoord} 至 ${actualGroupId}`,
      });
      return c.json({...res, groupId: actualGroupId, compiled: {title: compiled.title, warnings: compiled.warnings, stats: compiled.stats}});
    }

    return c.json({code: 'unknown-action', message: `不支持的写入动作：${action}`}, 400);
  });

  // 9. POST /api/repo/upload-image (zero-friction Cmd+V / drag-drop image upload to static/img/uploads/)
  const IMAGE_MIME_EXT: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
  };
  app.post('/api/repo/upload-image', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const {session} = auth;
    const body = (await c.req.json().catch(() => null)) as {
      filename?: string;
      mimeType?: string;
      base64?: string;
    } | null;
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const ext = IMAGE_MIME_EXT[mimeType];
    if (!ext) {
      return c.json({code: 'unsupported-image-type', message: '仅支持 PNG / JPG / WebP / GIF / AVIF 图片'}, 400);
    }
    const rawBase64 = typeof body?.base64 === 'string' ? body.base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '') : '';
    if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
      return c.json({code: 'invalid-image-payload', message: '图片数据格式无效'}, 400);
    }
    const approxBytes = Math.floor((rawBase64.length * 3) / 4);
    if (approxBytes > 5 * 1024 * 1024) {
      return c.json({code: 'image-too-large', message: '单张图片不能超过 5 MB'}, 413);
    }
    const now = new Date();
    const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const rand = Math.random().toString(36).slice(2, 6);
    const fileName = `${Date.now()}-${rand}.${ext}`;
    const repoPath = `static/img/uploads/${ym}/${fileName}`;
    const env = resolveEnv(c.env, options?.envOverride);
    const gw = getGateway(env);
    const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
      upsert: [{path: repoPath, content: rawBase64, encoding: 'base64'}],
      message: `studio: 上传图片 ${fileName}`,
    });
    const publicUrl = `/img/uploads/${ym}/${fileName}`;
    return c.json({
      ...res,
      path: repoPath,
      url: publicUrl,
    });
  });

  return app;
}

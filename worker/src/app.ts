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
  type StreamContentFormat,
} from '@stream-river/core';
import {validateGoodloopTree, type GoodloopTree} from '../../src/domain/navigation.ts';
import {validateStreamsRegistry} from '../../src/domain/river.ts';
import {
  getBearerToken,
  isRepoOwner,
  renderPopupCallbackHtml,
  renderPopupDeniedHtml,
  resolveEnv,
  type AuthHandshakeStore,
  type WorkerEnv,
} from './auth-html.ts';
import {GitHubRepoGateway, type RepoGateway} from './github.ts';
import {sealSession, unsealSession, type StudioSessionPayload} from './session.ts';
import {createTelemetryStore, readTelemetrySummary, recordTelemetryEvent, validateTelemetryEvent} from './telemetry.ts';
import {
  appendPageToTreeGroup,
  buildConfluenceRefs,
  computeSha256Hex,
  findPageSourceInTree,
  locatePageInTree,
  normalizeStreamManifest,
  nowIsoInShanghai,
  type MutableTreePage,
} from './tree-helpers.ts';

export type {AuthHandshakeStore, WorkerEnv};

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

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

export function createStudioApp(options?: CreateStudioAppOptions) {
  const app = new Hono<{Bindings: WorkerEnv; Variables: {session: StudioSessionPayload}}>();
  app.onError((err, c) => {
    const coded = err as Error & {code?: string; status?: number};
    if (coded?.code === 'sha-conflict' || coded?.status === 409) {
      return c.json({code: 'sha-conflict', message: coded.message || '远端仓库已有新提交，请刷新后重试'}, 409);
    }
    console.error('[goodloop-studio-api]', err);
    return c.json({code: 'internal-error', message: err instanceof Error ? err.message : String(err)}, 500);
  });

  const fetcher: typeof fetch = options?.fetchImpl
    ? (input, init) => options.fetchImpl!(input, init)
    : (input, init) => fetch(input, init);
  const memoryHandshakes = new Map<string, {token: string; expiresAt: number}>();
  const memoryTelemetry = new Map<string, string>();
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
    const next: StudioAccessPolicy = {mode, updatedAt: new Date().toISOString(), updatedBy};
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
    const started = performance.now();
    const env = resolveEnv(c.env, options?.envOverride);
    const isPublicTelemetry = c.req.path === '/api/telemetry';
    const publicSiteOrigin = env.STUDIO_ORIGIN.replace('//studio.', '//');
    const middleware = cors({
      origin: origin => {
        if (origin === env.STUDIO_ORIGIN) return origin;
        if (isPublicTelemetry && origin === publicSiteOrigin) return origin;
        return env.STUDIO_ORIGIN;
      },
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    });
    await middleware(c, next);
    c.header('Server-Timing', `total;dur=${(performance.now() - started).toFixed(1)}`);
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
      snapshotStore: env.AUTH_HANDSHAKES,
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
      if (c.req.query('mode') === 'json') return c.json({token, user});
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
      {login: user.login, avatarUrl: user.avatarUrl, accessToken: tokenJson.access_token, canPush: user.canPush},
      env.SESSION_SECRET,
    );
    if (handshake) await putHandshakeToken(env, handshake, sealed);
    return c.html(renderPopupCallbackHtml(env.STUDIO_ORIGIN, sealed, Boolean(handshake)));
  });

  // 2b. GET /api/auth/poll
  app.get('/api/auth/poll', async c => {
    const env = resolveEnv(c.env, options?.envOverride);
    const handshake = c.req.query('handshake')?.trim() ?? '';
    c.header('Cache-Control', 'no-store');
    if (!HANDSHAKE_RE.test(handshake)) {
      return c.json({code: 'invalid-handshake', message: '非法登录握手凭据'}, 400);
    }
    const value = await takeHandshakeToken(env, handshake);
    if (!value) return c.json({status: 'pending'});
    if (value.startsWith('denied_locked:')) {
      return c.json({status: 'denied', message: `当前为仅站长模式，共创准入已关闭（@${value.slice('denied_locked:'.length)}）`});
    }
    if (value.startsWith('denied:')) {
      return c.json({status: 'denied', message: `当前 GitHub 账号（@${value.slice('denied:'.length)}）未获得 Goodloop 仓库编辑权限`});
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

  // 3b. POST /api/admin/access-policy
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
    return c.json(await writeAccessPolicy(env, body.mode, auth.session.login));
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
    const rawExt = c.req.query('ext');
    const preferredExt = rawExt === '.md' || rawExt === '.mdx' ? rawExt : undefined;
    const env = resolveEnv(c.env, options?.envOverride);
    const gw = getGateway(env);
    const [doc, tree] = await Promise.all([
      gw.getDoc(auth.session.accessToken, docId, preferredExt),
      gw.getTreeOnly ? gw.getTreeOnly(auth.session.accessToken) : gw.getRepoState(auth.session.accessToken).then(s => s.tree),
    ]);
    if (!doc) return c.json({code: 'doc-not-found', message: `找不到文档：${docId}`}, 404);
    const slot = findPageSourceInTree(tree as unknown as GoodloopTree, docId);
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
        errors.push({manifestUrl: target.manifestUrl, error: err instanceof Error ? err.message : String(err)});
      }
    }

    return c.json({streams: state.streams.streams, newItems, updatedItems, withdrawnItems, errors});
  });

  // 7b. POST /api/streams/preview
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
    const baseSha = typeof body.baseSha === 'string' ? body.baseSha.trim() : '';
    const casOpt = baseSha ? {expectedBaseSha: baseSha} : {};
    const needsFullState = action === 'create_doc' || action === 'delete_doc' || action === 'ingest_stream_item';
    const state = needsFullState ? await gw.getRepoState(session.accessToken) : null;
    const headSha = state
      ? state.headSha
      : baseSha
        ? gw.getHeadSha
          ? await gw.getHeadSha(session.accessToken)
          : (await gw.getRepoState(session.accessToken)).headSha
        : '';

    if (
      baseSha &&
      (action === 'save_doc' ||
        action === 'create_doc' ||
        action === 'delete_doc' ||
        action === 'update_tree' ||
        action === 'update_streams' ||
        action === 'ingest_stream_item') &&
      baseSha !== headSha
    ) {
      return c.json(
        {
          code: 'sha-conflict',
          message: '远端仓库已有新提交，为避免覆盖最新内容已拦截本次保存。请点击顶部刷新同步后再提交。',
          headSha,
        },
        409,
      );
    }

    if (action === 'save_doc') {
      const docId = String(body.docId ?? '').trim();
      const content = typeof body.content === 'string' ? body.content : null;
      const ext = body.ext === '.mdx' ? '.mdx' : '.md';
      if (!DOC_ID_RE.test(docId) || content === null) {
        return c.json({code: 'invalid-payload', message: '缺少合法 docId 或 content'}, 400);
      }
      if (ext === '.mdx') {
        const mdxCheck = validateMdxSyntax(content);
        if (!mdxCheck.ok) {
          return c.json({code: 'mdx-syntax-error', message: 'MDX 语法预检未通过', errors: mdxCheck.errors}, 400);
        }
      }
      if (body.allowAnchorRemoval !== true) {
        const anchorCheck = checkProtectedAnchors(docId, content);
        if (!anchorCheck.ok) {
          return c.json(
            {code: 'protected-anchor-missing', message: `缺失受保护锚点：${anchorCheck.missing.join('、')}`, missing: anchorCheck.missing},
            400,
          );
        }
      }
      return c.json(
        await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
          ...casOpt,
          upsert: [{path: `docs/${docId}${ext}`, content: `${content.replace(/\r\n?/g, '\n').trimEnd()}\n`}],
          message: typeof body.message === 'string' && body.message.trim() ? body.message.trim() : `studio: 更新文档 ${docId}`,
        }),
      );
    }

    if (action === 'update_tree') {
      const check = validateGoodloopTree(body.tree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);
      return c.json(
        await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
          ...casOpt,
          upsert: [{path: 'content/goodloop-tree.json', content: `${JSON.stringify(body.tree, null, 2)}\n`}],
          message: typeof body.message === 'string' && body.message.trim() ? body.message.trim() : 'studio: 更新目录树结构',
        }),
      );
    }

    if (action === 'update_streams') {
      const check = validateStreamsRegistry(body.streams);
      if (!check.ok) return c.json({code: 'invalid-streams', message: check.errors.join('；')}, 400);
      return c.json(
        await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
          ...casOpt,
          upsert: [{path: 'content/streams.json', content: `${JSON.stringify(check.registry, null, 2)}\n`}],
          message: 'studio: 更新已登记水流名录',
        }),
      );
    }

    if (!state) return c.json({code: 'unknown-action', message: `不支持的写入动作：${action}`}, 400);
    const currentTree = state.tree as unknown as GoodloopTree;

    if (action === 'create_doc') {
      const docId = String(body.docId ?? '').trim();
      const title = String(body.title ?? '').trim() || docId;
      const groupId = String(body.groupId ?? '').trim();
      const content = typeof body.content === 'string' ? body.content : `---\ntitle: ${title}\n---\n\n# ${title}\n\n`;
      if (!DOC_ID_RE.test(docId) || !groupId) {
        return c.json({code: 'invalid-payload', message: '缺少合法 docId 或 groupId'}, 400);
      }
      if (state.docs.some(d => d.docId === docId)) {
        return c.json({code: 'doc-already-exists', message: `文档 ID「${docId}」已存在，请更换 Slug 或直接编辑原文档`}, 409);
      }
      const nextTree = structuredClone(currentTree);
      if (!appendPageToTreeGroup(nextTree, groupId, {doc: docId, addedAt: nowIsoInShanghai()})) {
        return c.json({code: 'group-not-found', message: `找不到分组：${groupId}`}, 404);
      }
      const check = validateGoodloopTree(nextTree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);

      return c.json(
        await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
          ...casOpt,
          upsert: [
            {path: `docs/${docId}.md`, content: `${content.replace(/\r\n?/g, '\n').trimEnd()}\n`},
            {path: 'content/goodloop-tree.json', content: `${JSON.stringify(nextTree, null, 2)}\n`},
          ],
          message: `studio: 新建文档 ${docId}`,
        }),
      );
    }

    if (action === 'delete_doc') {
      const docId = String(body.docId ?? '').trim();
      if (!DOC_ID_RE.test(docId)) return c.json({code: 'invalid-doc-id', message: `非法文档 ID：${docId}`}, 400);
      if (PROTECTED_ANCHORS[docId]?.length && body.allowAnchorRemoval !== true) {
        return c.json({code: 'protected-doc', message: `文档 ${docId} 包含受保护公共锚点，禁止直接删除`}, 400);
      }
      const nextTree = structuredClone(currentTree);
      const located = locatePageInTree(nextTree, docId);
      if (!located) return c.json({code: 'doc-not-found', message: `目录树中找不到 ${docId}`}, 404);
      located.list.splice(located.index, 1);
      const check = validateGoodloopTree(nextTree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);

      const existing = state.docs.find(d => d.docId === docId);
      const i18nPaths = state.i18nDocPaths?.[docId] ?? [];
      const removePaths =
        body.deleteFile === true
          ? Array.from(new Set([...(existing ? [`docs/${docId}${existing.ext}`] : []), ...i18nPaths]))
          : [];
      return c.json(
        await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
          ...casOpt,
          upsert: [{path: 'content/goodloop-tree.json', content: `${JSON.stringify(nextTree, null, 2)}\n`}],
          remove: removePaths,
          message: `studio: 移出文档 ${docId}`,
        }),
      );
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
          return c.json({code: 'invalid-content-url', message: err instanceof Error ? err.message : '非法上游正文地址'}, 400);
        }
        try {
          const fetched = await safeFetchText(body.contentUrl, {fetchImpl: fetcher, timeoutMs: 8_000});
          if (fetched.status !== 200) {
            return c.json({code: 'upstream-fetch-failed', message: `拉取上游正文失败：HTTP ${fetched.status}`}, 502);
          }
          rawContent = fetched.text;
        } catch (err) {
          return c.json({code: 'upstream-fetch-failed', message: err instanceof Error ? err.message : '拉取上游正文失败'}, 502);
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
            {code: 'protected-anchor-missing', message: `缺失受保护锚点：${anchorCheck.missing.join('、')}`, missing: anchorCheck.missing},
            400,
          );
        }
      }

      const nextTree = structuredClone(currentTree);
      const sourceCoord = `${streamId}:${slug}`;
      const providedSha = typeof body.sourceSha256 === 'string' && body.sourceSha256.trim() ? body.sourceSha256.trim() : '';
      const resolvedSha256 = providedSha || (rawContent ? await computeSha256Hex(rawContent) : '');
      const existingLoc = locatePageInTree(nextTree, docId);
      const pageEntry: MutableTreePage = {
        doc: docId,
        source: sourceCoord,
        ...(sourcePublic ? {} : {sourcePublic: false}),
        ...(resolvedSha256 ? {sourceSha256: resolvedSha256} : {}),
        addedAt: existingLoc?.page.addedAt ?? nowIsoInShanghai(),
      };

      let placed = false;
      let actualGroupId = groupId;
      if (existingLoc) {
        if (!groupId || groupId === existingLoc.groupId) {
          existingLoc.list[existingLoc.index] = pageEntry;
          actualGroupId = existingLoc.groupId;
          placed = true;
        } else {
          existingLoc.list.splice(existingLoc.index, 1);
          placed = appendPageToTreeGroup(nextTree, groupId, pageEntry);
          if (!placed) return c.json({code: 'group-not-found', message: `找不到目标分组：${groupId}`}, 404);
          actualGroupId = groupId;
        }
      } else {
        placed = appendPageToTreeGroup(nextTree, groupId, pageEntry);
      }
      if (!placed) return c.json({code: 'group-not-found', message: `找不到目标分组：${groupId}`}, 404);

      const check = validateGoodloopTree(nextTree);
      if (!check.ok) return c.json({code: 'invalid-tree', message: check.errors.join('；')}, 400);

      const existing = state.docs.find(d => d.docId === docId);
      const removePaths = existing?.ext === '.mdx' ? [`docs/${docId}.mdx`] : [];
      const res = await gw.commitOrPr(session.accessToken, session.canPush, session.login, {
        ...casOpt,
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

  // 9. POST /api/repo/upload-image
  app.post('/api/repo/upload-image', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const {session} = auth;
    const body = (await c.req.json().catch(() => null)) as {filename?: string; mimeType?: string; base64?: string} | null;
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const ext = IMAGE_MIME_EXT[mimeType];
    if (!ext) {
      return c.json({code: 'unsupported-image-type', message: '仅支持 PNG / JPG / WebP / GIF / AVIF 图片'}, 400);
    }
    const rawBase64 = typeof body?.base64 === 'string' ? body.base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '') : '';
    if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
      return c.json({code: 'invalid-image-payload', message: '图片数据格式无效'}, 400);
    }
    if (Math.floor((rawBase64.length * 3) / 4) > 5 * 1024 * 1024) {
      return c.json({code: 'image-too-large', message: '单张图片不能超过 5 MB'}, 413);
    }
    const now = new Date();
    const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    const repoPath = `static/img/uploads/${ym}/${fileName}`;
    const env = resolveEnv(c.env, options?.envOverride);
    const res = await getGateway(env).commitOrPr(session.accessToken, session.canPush, session.login, {
      upsert: [{path: repoPath, content: rawBase64, encoding: 'base64'}],
      message: `studio: 上传图片 ${fileName}`,
    });
    return c.json({...res, path: repoPath, url: `/img/uploads/${ym}/${fileName}`});
  });

  // 10. POST /api/telemetry (public anonymous reader signals, zero cookies/PII)
  app.post('/api/telemetry', async c => {
    const body = await c.req.json().catch(() => null);
    const event = validateTelemetryEvent(body);
    if (!event) {
      return c.json({code: 'invalid-telemetry', message: '无效的事件负载'}, 400);
    }
    const env = resolveEnv(c.env, options?.envOverride);
    const store = createTelemetryStore(env.AUTH_HANDSHAKES, memoryTelemetry);
    await recordTelemetryEvent(store, event);
    return c.json({ok: true}, 202);
  });

  // 11. GET /api/telemetry/summary (authenticated Studio view)
  app.get('/api/telemetry/summary', async c => {
    const auth = await requireAuthorizedSession(c);
    if (!auth.ok) return c.json({code: auth.code, message: auth.message}, auth.status);
    const env = resolveEnv(c.env, options?.envOverride);
    const days = Number(c.req.query('days') ?? '14');
    const store = createTelemetryStore(env.AUTH_HANDSHAKES, memoryTelemetry);
    return c.json(await readTelemetrySummary(store, days));
  });

  return app;
}

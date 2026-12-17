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

export function isRepoOwner(login: string, env: {GITHUB_REPO_OWNER: string}): boolean {
  return login.trim().toLowerCase() === env.GITHUB_REPO_OWNER.trim().toLowerCase();
}

export function resolveEnv(
  cEnv: WorkerEnv | undefined,
  override?: Partial<WorkerEnv>,
): Required<
  Pick<WorkerEnv, 'GITHUB_REPO_OWNER' | 'GITHUB_REPO_NAME' | 'GITHUB_BRANCH' | 'STUDIO_ORIGIN' | 'SESSION_SECRET'>
> &
  WorkerEnv {
  const merged = {...(cEnv ?? {}), ...(override ?? {})};
  return {
    ...merged,
    GITHUB_REPO_OWNER: merged.GITHUB_REPO_OWNER || 'AdgaiWalker',
    GITHUB_REPO_NAME: merged.GITHUB_REPO_NAME || 'make-ai-work-for-you',
    GITHUB_BRANCH: merged.GITHUB_BRANCH || 'main',
    STUDIO_ORIGIN: (merged.STUDIO_ORIGIN || 'https://studio.goodloop.si').replace(/\/+$/, ''),
    SESSION_SECRET:
      merged.SESSION_SECRET ||
      (merged.DEV_AUTH_ENABLED === 'true' ? 'dev-only-insecure-secret-change-in-prod-32bytes' : ''),
  };
}

export function getBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

export function renderPopupDeniedHtml(studioOrigin: string, login: string, customMessage?: string): string {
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

export function renderPopupCallbackHtml(studioOrigin: string, token: string, hasHandshake = false): string {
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

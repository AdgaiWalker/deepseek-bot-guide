/**
 * 无状态 AES-256-GCM 密封会话令牌（JWE 风格 compact 格式：v1.<iv_b64u>.<ct_b64u>）：
 * - 零数据库、零 KV，依赖 Web Crypto API（Cloudflare Worker 与 Node 24 原生兼容）；
 * - 存入 studio.goodloop.si 独立源 sessionStorage，跨站 iframe 场景免第三方 Cookie 且宿主机不可读。
 */

export interface StudioSessionPayload {
  login: string;
  avatarUrl: string;
  accessToken: string;
  canPush: boolean;
  exp: number; // epoch seconds
}

const SESSION_PREFIX = 'v1';
const DEFAULT_TTL_SECONDS = 8 * 60 * 60;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const secretBytes = new TextEncoder().encode(secret);
  const digest = await crypto.subtle.digest('SHA-256', secretBytes);
  return crypto.subtle.importKey('raw', digest, {name: 'AES-GCM'}, false, ['encrypt', 'decrypt']);
}

export async function sealSession(
  payload: Omit<StudioSessionPayload, 'exp'> & {exp?: number},
  secret: string,
  ttlSeconds = DEFAULT_TTL_SECONDS,
): Promise<string> {
  const exp = payload.exp ?? Math.floor(Date.now() / 1000) + ttlSeconds;
  const full: StudioSessionPayload = {...payload, exp};
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(full));
  const cipherBuf = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, plain);
  return `${SESSION_PREFIX}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipherBuf))}`;
}

export async function unsealSession(
  token: string,
  secret: string,
  nowEpochSeconds = Math.floor(Date.now() / 1000),
): Promise<StudioSessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX) return null;
  try {
    const key = await deriveAesKey(secret);
    const iv = fromBase64Url(parts[1]!);
    const cipher = fromBase64Url(parts[2]!);
    if (iv.byteLength !== 12 || cipher.byteLength < 17) return null;
    const plainBuf = await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer>},
      key,
      cipher as Uint8Array<ArrayBuffer>,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as Partial<StudioSessionPayload>;
    if (
      typeof parsed.login !== 'string' ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.canPush !== 'boolean' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= nowEpochSeconds) return null;
    return {
      login: parsed.login,
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : '',
      accessToken: parsed.accessToken,
      canPush: parsed.canPush,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

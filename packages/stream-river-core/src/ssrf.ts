const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isBlockedIpv4(host: string): boolean {
  const m = host.match(IPV4_RE);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some(n => Number.isNaN(n) || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean.includes(':')) return false;
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
  if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice('::ffff:'.length);
    return isBlockedIpv4(mapped) || mapped.includes(':');
  }
  return false;
}

/**
 * 严格 SSRF 防护：仅允许公网 HTTPS URL，拒绝本地回环、私网 IP、云元数据段、内嵌凭据与非 HTTPS 协议。
 */
export function assertSafePublicHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(`ssrf-invalid-url: ${raw}`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`ssrf-non-https: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new Error('ssrf-embedded-credentials');
  }
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`ssrf-blocked-host: ${host}`);
  }
  if (isBlockedIpv4(host) || isBlockedIpv6(host)) {
    throw new Error(`ssrf-blocked-ip: ${host}`);
  }
  return url;
}

export interface SafeFetchOptions {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
  accept?: string;
}

export async function safeFetchText(
  rawUrl: string,
  options?: SafeFetchOptions,
): Promise<{url: string; status: number; contentType: string; text: string}> {
  const maxBytes = options?.maxBytes ?? 2_000_000;
  const timeoutMs = options?.timeoutMs ?? 5_000;
  const maxRedirects = options?.maxRedirects ?? 3;
  const fetcher: typeof fetch = options?.fetchImpl
    ? (input, init) => options.fetchImpl!(input, init)
    : (input, init) => fetch(input, init);

  let currentUrl = assertSafePublicHttpsUrl(rawUrl).toString();
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetcher(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: options?.accept ?? 'application/json, text/markdown, text/plain, text/html;q=0.8',
          'User-Agent': 'StreamRiverBot/1.1 (+https://goodloop.si/.well-known/river.json)',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === maxRedirects) {
          throw new Error(`ssrf-redirect-limit: ${res.status}`);
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = assertSafePublicHttpsUrl(nextUrl).toString();
        continue;
      }

      const contentType = res.headers.get('content-type') ?? '';
      const declaredLen = Number(res.headers.get('content-length') ?? '0');
      if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
        throw new Error(`ssrf-response-too-large: ${declaredLen}`);
      }

      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > maxBytes) {
        throw new Error(`ssrf-response-too-large: ${buf.byteLength}`);
      }

      const text = new TextDecoder('utf-8', {fatal: false}).decode(buf);
      return {url: currentUrl, status: res.status, contentType, text};
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('ssrf-redirect-exhausted');
}

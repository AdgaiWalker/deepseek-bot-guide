import {goodloopTree} from '../goodloop-tree';

export type ReaderSignal =
  | {type: 'page_view'; path: string; locale?: string}
  | {type: 'copy_prompt'; path: string; locale?: string; label?: string}
  | {type: 'search_zero_hit'; path: string; locale?: string; query: string}
  | {type: 'doc_feedback'; path: string; locale?: string; label: 'helpful' | 'broken'};

const STUDIO_ORIGIN = 'https://studio.goodloop.si';

function resolveRepoBaseUrl(): string {
  const node = goodloopTree.children.find(child => child.kind === 'external' && child.id === 'github');
  return (node && node.kind === 'external' ? node.href : '').replace(/\/+$/, '');
}

export function buildRepoIssueUrl(title: string, body?: string): string {
  const base = resolveRepoBaseUrl();
  if (!base) return '#';
  const params = new URLSearchParams();
  params.set('title', title);
  if (body) params.set('body', body);
  return `${base}/issues/new?${params.toString()}`;
}

function isProductionSite(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'goodloop.si' || host === 'www.goodloop.si';
}

export function trackSignal(signal: ReaderSignal): void {
  if (!isProductionSite()) return;
  if (typeof navigator !== 'undefined' && navigator.doNotTrack === '1') return;
  const body = JSON.stringify({
    ...signal,
    locale: signal.locale || document.documentElement.lang || 'zh-Hans',
  });
  const endpoint = `${STUDIO_ORIGIN}/api/telemetry`;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], {type: 'application/json'});
      if (navigator.sendBeacon(endpoint, blob)) return;
    }
    void fetch(endpoint, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body,
      keepalive: true,
      mode: 'cors',
      credentials: 'omit',
    }).catch(() => {});
  } catch {
    // Telemetry is strictly best-effort and never interrupts reading.
  }
}

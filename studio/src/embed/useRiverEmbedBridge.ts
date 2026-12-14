import {useCallback, useEffect, useRef, useState} from 'react';
import {
  isValidEmbedMessage,
  RIVER_EMBED_PROTOCOL_VERSION,
  type RiverEmbedMessage,
} from '@stream-river/core';

export interface StreamHandoffDraft {
  streamId: string;
  streamOrigin: string;
  slug: string;
  title: string;
  portableMarkdown: string;
  sourcePublic: boolean;
  lang: string;
  sha256?: string;
}

export function useRiverEmbedBridge(options: {
  riverId?: string;
  onHandoff: (draft: StreamHandoffDraft) => void;
}) {
  const isEmbed =
    typeof window !== 'undefined' &&
    (window.location.pathname.startsWith('/embed') ||
      new URLSearchParams(window.location.search).get('embed') === '1');
  const [hostOrigin, setHostOrigin] = useState<string | null>(null);
  const [streamContext, setStreamContext] = useState<{
    streamId: string;
    manifestUrl: string;
    locale: string;
    theme: 'light' | 'dark';
  } | null>(null);
  const onHandoffRef = useRef(options.onHandoff);
  onHandoffRef.current = options.onHandoff;
  const hostOriginRef = useRef<string | null>(null);
  const streamContextRef = useRef(streamContext);
  streamContextRef.current = streamContext;

  useEffect(() => {
    if (!isEmbed || typeof window === 'undefined') return;
    const expectedOrigin = new URLSearchParams(window.location.search).get('hostOrigin')?.trim() || null;

    const handleMessage = (event: MessageEvent) => {
      if (expectedOrigin && event.origin !== expectedOrigin) return;
      if (!isValidEmbedMessage(event.data)) return;
      const msg = event.data as RiverEmbedMessage;
      hostOriginRef.current = event.origin;
      setHostOrigin(event.origin);

      if (msg.type === 'stream:init') {
        const nextCtx = {
          streamId: msg.streamId,
          manifestUrl: msg.manifestUrl,
          locale: msg.locale,
          theme: msg.theme,
        };
        streamContextRef.current = nextCtx;
        setStreamContext(nextCtx);
        document.documentElement.setAttribute('data-theme', msg.theme);
      } else if (msg.type === 'stream:handoff') {
        const ctx = streamContextRef.current;
        let origin = 'https://www.iwalk.pro';
        if (ctx?.manifestUrl) {
          try {
            origin = new URL(ctx.manifestUrl).origin;
          } catch {
            // keep default fallback origin
          }
        }
        onHandoffRef.current({
          streamId: ctx?.streamId || 'iwalk',
          streamOrigin: origin,
          slug: msg.slug,
          title: msg.title,
          portableMarkdown: msg.portableMarkdown,
          sourcePublic: msg.sourcePublic,
          lang: msg.lang,
          sha256: msg.sha256,
        });
      }
    };

    window.addEventListener('message', handleMessage);
    const targetOrigin = expectedOrigin || '*';
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          protocol: RIVER_EMBED_PROTOCOL_VERSION,
          type: 'river:ready',
          riverId: options.riverId ?? 'goodloop',
          capabilities: ['edit', 'ingest', 'pr'],
        } satisfies RiverEmbedMessage,
        targetOrigin,
      );
    }

    return () => window.removeEventListener('message', handleMessage);
  }, [isEmbed, options.riverId]);

  const notifySynced = useCallback(
    (payload: {slug: string; doc: string; url: string; groupPath: string[]; mode: 'commit' | 'pr'; prUrl?: string}) => {
      if (!isEmbed || !window.parent || window.parent === window) return;
      const targetOrigin = hostOriginRef.current || new URLSearchParams(window.location.search).get('hostOrigin');
      if (!targetOrigin) return;
      window.parent.postMessage(
        {
          protocol: RIVER_EMBED_PROTOCOL_VERSION,
          type: 'river:synced',
          riverId: options.riverId ?? 'goodloop',
          ...payload,
        } satisfies RiverEmbedMessage,
        targetOrigin,
      );
    },
    [isEmbed, options.riverId],
  );

  return {isEmbed, hostOrigin, streamContext, notifySynced};
}

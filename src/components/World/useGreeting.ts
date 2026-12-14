import {useCallback, useEffect, useRef} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';

// A gesture may arrive before window.load. Keep it synchronous so the browser
// can play the clip immediately, but never hold up page load for optional audio.
export function useGreeting() {
  const url = useBaseUrl('/audio/loop-loop.wav?v=3');
  const voice = useRef<HTMLAudioElement | null>(null);
  const prepare = useCallback(() => {
    if (!voice.current && typeof Audio === 'function') {
      voice.current = new Audio(url);
      voice.current.volume = 0.58;
    }
    return voice.current;
  }, [url]);

  useEffect(() => {
    if (document.readyState === 'complete') prepare();
    else window.addEventListener('load', prepare, {once: true});
    const hide = () => {if (document.hidden) voice.current?.pause();};
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('load', prepare);
      document.removeEventListener('visibilitychange', hide);
      voice.current?.pause();
      voice.current = null;
    };
  }, [prepare]);

  return function greet(fallback?: () => void) {
    if (document.hidden) return null;
    const clip = prepare();
    if (!clip || (!clip.paused && !clip.ended)) return clip;
    clip.currentTime = 0;
    void clip.play().catch(error => {
      if (error.name !== 'AbortError' && voice.current === clip) fallback?.();
    });
    return clip;
  };
}

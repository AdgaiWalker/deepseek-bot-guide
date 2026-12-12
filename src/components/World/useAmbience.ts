import {useCallback, useEffect, useRef, useState} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';

const landscapes = [
  {
    cutoff: 950,
    wind: 0.075,
    swell: 0.11,
    root: 392,
    notes: [0, 4, 7, 9, 12, 16],
  },
  {
    cutoff: 1600,
    wind: 0.105,
    swell: 0.16,
    root: 220,
    notes: [0, 5, 7, 10, 12, 17],
  },
  {
    cutoff: 470,
    wind: 0.05,
    swell: 0.07,
    root: 330,
    notes: [0, 5, 7, 12, 14, 19],
  },
];

function playScene(ctx: AudioContext, scene: number) {
  const {cutoff, wind, swell, root, notes} = landscapes[scene] ?? landscapes[0];
  const mix = ctx.createGain();
  mix.gain.value = 0;
  mix.gain.setTargetAtTime(1, ctx.currentTime, 0.16);
  mix.connect(ctx.destination);

  // 一段循环的风声，用比循环更长的周期改变音量，模拟风势或潮汐。
  const air = ctx.createBufferSource();
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  air.buffer = buffer;
  air.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.frequency.value = cutoff;
  const volume = ctx.createGain();
  volume.gain.value = wind;
  air.connect(filter).connect(volume).connect(mix);
  const tide = ctx.createOscillator();
  const depth = ctx.createGain();
  depth.gain.value = wind * (scene === 1 ? 0.75 : 0.4);
  tide.frequency.value = swell;
  tide.connect(depth).connect(volume.gain);
  air.start();
  tide.start();

  function tone(
    at: number,
    hz: number,
    length: number,
    level: number,
    endHz = hz,
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(endHz, at + length);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(mix);
    osc.start(at);
    osc.stop(at + length);
  }

  let timer: number;
  function phrase() {
    const start = ctx.currentTime + 0.08;
    const offset = Math.floor(Math.random() * 3);
    const melody = Math.random() < 0.5 ? [0, 2, 3] : [2, 1, 0];
    const step = 0.4 + Math.random() * 0.36;
    melody.forEach((degree, i) => {
      const hz = root * 2 ** (notes[degree + offset] / 12);
      const at = start + step * i;
      tone(at, hz, scene === 2 ? 3.8 : 2.4, 0.038);
      tone(at, hz * 2.003, 0.85, 0.006);
    });
    if (scene === 0) {
      const bird = 1400 + Math.random() * 300;
      tone(start + 3.5, bird, 0.19, 0.009, bird * 1.45);
      tone(start + 3.72, bird * 1.3, 0.23, 0.008, bird);
    }
    timer = window.setTimeout(phrase, 7500 + Math.random() * 6500);
  }
  phrase();

  return () => {
    window.clearTimeout(timer);
    mix.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    air.stop(ctx.currentTime + 0.18);
    tide.stop(ctx.currentTime + 0.18);
    window.setTimeout(() => mix.disconnect(), 200);
  };
}

export function useAmbience(scene: number) {
  const greetingUrl = useBaseUrl('/audio/loop-loop.wav?v=3');
  const voice = useRef<HTMLAudioElement | null>(null);
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    // The greeting is played by the robot tap, independently of ambient audio.
    if (typeof Audio !== 'function') return;
    const clip = new Audio(greetingUrl);
    clip.volume = 0.58;
    voice.current = clip;
    const pauseWhenHidden = () => {
      if (document.hidden) clip.pause();
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', pauseWhenHidden);
      clip.pause();
      voice.current = null;
    };
  }, [greetingUrl]);

  useEffect(() => {
    if (!audio) {
      setUnavailable(typeof window.AudioContext !== 'function');
      return;
    }
    return () => {
      // 给当前场景留出淡出时间。
      window.setTimeout(() => void audio.close().catch(() => {}), 210);
    };
  }, [audio]);

  const resume = useCallback((ctx: AudioContext) => {
    void ctx
      .resume()
      .catch(() => setAudio((current) => (current === ctx ? null : current)));
  }, []);

  useEffect(() => {
    if (!audio) return;
    let stop: (() => void) | undefined;
    const sync = () => {
      stop?.();
      if (document.hidden) {
        stop = undefined;
        void audio.suspend().catch(() => {});
      } else {
        resume(audio);
        stop = playScene(audio, scene);
      }
    };
    if (!document.hidden) stop = playScene(audio, scene);
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      stop?.();
    };
  }, [audio, scene, resume]);

  function toggle() {
    if (audio) {
      setAudio(null);
      return;
    }
    try {
      // 在用户手势内解锁音频，避免移动浏览器拦截播放。
      const ctx = new AudioContext();
      resume(ctx);
      setAudio(ctx);
    } catch {
      setUnavailable(true);
    }
  }

  function chime(action: 'seed' | 'wave') {
    if (!audio || audio.state !== 'running') return;
    const notes = {
      seed: [659, 988, 1318],
      wave: [784, 1047],
    }[action];
    notes.forEach((hz, i) => {
      const at =
        audio.currentTime + (action === 'seed' && i === 2 ? 0.62 : i * 0.082);
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.052, at + 0.009);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.33);
    });
  }

  function greet() {
    const clip = voice.current;
    if (!clip || document.hidden) return null;
    // One voice at a time, even when the user taps repeatedly.
    if (!clip.paused && !clip.ended) return clip;
    clip.currentTime = 0;
    void clip.play().catch((error) => {
      if (error.name !== 'AbortError' && voice.current === clip) chime('wave');
    });
    return clip;
  }

  return {enabled: audio !== null, toggle, unavailable, chime, greet};
}

import {getRecord, observe, setRecord} from '../../knowledge/records';
import {useEffect, useState} from 'react';
import {useGreeting} from './useGreeting';

// [cutoff, wind, swell, root, notes]
const landscapes: Array<[number, number, number, number, number[]]> = [
  [950, 0.075, 0.11, 392, [0, 4, 7, 9, 12, 16]],
  [1600, 0.105, 0.16, 220, [0, 5, 7, 10, 12, 17]],
  [470, 0.05, 0.07, 330, [0, 5, 7, 12, 14, 19]],
  [1120, 0.046, 0.085, 294, [0, 4, 7, 11, 12, 16]],
  [330, 0.035, 0.055, 196, [0, 7, 12, 14, 16, 19]],
];

function playTone(ctx: AudioContext, dest: AudioNode, at: number, hz: number,
  length: number, level: number, attack = 0.025, endHz = hz) {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.frequency.setValueAtTime(hz, at);
  if (endHz !== hz) osc.frequency.exponentialRampToValueAtTime(endHz, at + length);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(dest);
  osc.start(at);
  osc.stop(at + length + 0.01);
}

function playScene(ctx: AudioContext, scene: number) {
  const [cutoff, wind, swell, root, notes] = landscapes[scene] ?? landscapes[0];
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
  const filter = ctx.createBiquadFilter(), volume = ctx.createGain();
  filter.frequency.value = cutoff;
  volume.gain.value = wind;
  air.connect(filter).connect(volume).connect(mix);
  const tide = ctx.createOscillator(), depth = ctx.createGain();
  depth.gain.value = wind * (scene === 1 ? 0.75 : 0.4);
  tide.frequency.value = swell;
  tide.connect(depth).connect(volume.gain);
  air.start();
  tide.start();

  let timer: number;
  function phrase() {
    const start = ctx.currentTime + 0.08, offset = Math.floor(Math.random() * 3);
    const melody = Math.random() < 0.5 ? [0, 2, 3] : [2, 1, 0], step = 0.4 + Math.random() * 0.36;
    melody.forEach((degree, i) => {
      const hz = root * 2 ** (notes[degree + offset] / 12), at = start + step * i;
      playTone(ctx, mix, at, hz, scene === 2 ? 3.8 : 2.4, 0.038);
      playTone(ctx, mix, at, hz * 2.003, 0.85, 0.006);
    });
    if (scene === 0) {
      const bird = 1400 + Math.random() * 300;
      playTone(ctx, mix, start + 3.5, bird, 0.19, 0.009, 0.025, bird * 1.45);
      playTone(ctx, mix, start + 3.72, bird * 1.3, 0.23, 0.008, 0.025, bird);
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
  const greet = useGreeting();
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [preferred, setPreferred] = useState(false);
  const unlock = (ctx: AudioContext) =>
    void ctx.resume().catch(() => setAudio(current => (current === ctx ? null : current)));

  useEffect(() => {
    // The preference can offer a restart. Only an explicit audio gesture starts playback.
    const sync = () => {
      const enabled = !!getRecord('ambience');
      setPreferred(enabled);
      if (!enabled) setAudio(null);
    };
    sync();
    return observe(['ambience'], sync);
  }, []);

  useEffect(() => {
    if (!audio) {
      setUnavailable(typeof window.AudioContext !== 'function');
      return;
    }
    // 给当前场景留出淡出时间。
    return () => {
      window.setTimeout(() => void audio.close().catch(() => {}), 210);
    };
  }, [audio]);

  useEffect(() => {
    if (!audio) return;
    let stop: (() => void) | undefined;
    const sync = () => {
      stop?.();
      if (document.hidden) {
        stop = undefined;
        void audio.suspend().catch(() => {});
      } else {
        unlock(audio);
        stop = playScene(audio, scene);
      }
    };
    if (!document.hidden) stop = playScene(audio, scene);
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      stop?.();
    };
  }, [audio, scene]);

  function toggle() {
    if (audio) {
      setRecord('ambience', undefined);
      setAudio(null);
      return;
    }
    try {
      // 在用户手势内解锁音频，避免移动浏览器拦截播放。
      const ctx = new AudioContext();
      unlock(ctx);
      setAudio(ctx);
      setRecord('ambience', true);
    } catch {
      setUnavailable(true);
    }
  }

  function chime(action: 'seed' | 'wave') {
    if (!audio || audio.state !== 'running') return;
    (action === 'seed' ? [659, 988, 1318] : [784, 1047]).forEach((hz, i) => {
      const at = audio.currentTime + (action === 'seed' && i === 2 ? 0.62 : i * 0.082);
      playTone(audio, audio.destination, at, hz, 0.32, 0.052, 0.009);
    });
  }

  return {enabled: audio !== null, preferred, toggle, unavailable, chime, greet: () => greet(() => chime('wave'))};
}

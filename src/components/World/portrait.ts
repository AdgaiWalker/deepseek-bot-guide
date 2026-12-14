import * as THREE from 'three';
import {createRobot} from './robot';
import {createStage, type Frame} from './stage';

export function mountPortrait(canvas: HTMLCanvasElement) {
  const camera = new THREE.OrthographicCamera(-1.8, 1.8, 2.29, -0.11, 0.01, 20);
  const stage = createStage(canvas, camera, {interval: 40, update});
  if (!stage) return null;
  const {scene, invalidate, reduced, dispose} = stage;
  camera.position.set(0, 1.55, 8);
  camera.lookAt(0, 0, 0);
  const sun = new THREE.DirectionalLight(0xffedcc, 2.4);
  sun.position.set(-4, 7, 5);
  const bot = createRobot();
  bot.root.rotation.y = 0.2;
  bot.root.position.x = -0.09;
  scene.add(bot.root, new THREE.HemisphereLight(0xfffbf4, 0xc4d0ff, 2.2), sun);

  let x = 0, y = 0, waveUntil = 0;
  let clip: HTMLAudioElement | null = null;
  function update({now, elapsed}: Frame) {
    bot.update({time: elapsed, wave: now < waveUntil, lookX: x, lookY: y, attention: x || y ? 1 : 0,
      reduced: reduced(), voiceTime: clip && !clip.paused ? clip.currentTime : -1});
    return waveUntil;
  }
  invalidate();
  return {
    dispose,
    look(dx: number, dy: number) {x = dx; y = dy;},
    wave(audio: HTMLAudioElement | null) {
      clip = audio;
      waveUntil = performance.now() + 1260;
      invalidate();
    },
  };
}

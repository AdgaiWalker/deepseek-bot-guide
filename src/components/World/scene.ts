import * as THREE from 'three';
import {cssVars} from './blocks.ts';
import {createRobot, createMill} from './robot.ts';
import {createTerrain, plantingSpot, signpostFoot} from './terrain.ts';
import {createLetters} from './letters.ts';
import {createGarden} from './garden.ts';
import {createSkylight} from './skylight.ts';
import {createBeacon} from './beacon.ts';
import {createSignpost} from './signpost.ts';
import {atNight, calendarDay, dawn, dusk, midnight, stars as starry, type Bloom} from '../../domain/landscape.ts';
import {createStage, type Frame} from './stage.ts';
import {currentSky, lastVisit, openGarden} from './visits.ts';

const {clamp, damp, lerp, smoothstep} = THREE.MathUtils;
const angle = Math.atan2(8, 30);

export type ShadowState = {
  initialFrame: boolean;
  dirty: boolean;
  reduced: boolean;
  wasReduced: boolean;
  slow: boolean;
  waving: boolean;
  wasWaving: boolean;
  waveSettling: boolean;
  moving: boolean;
  transitioning: boolean;
  blooming: boolean;
  tick: number;
};

// In reduced-motion mode, draw() only runs on discrete state invalidations, so refreshing shadows on
// every drawn reduced-motion frame guarantees no stale shadows at zero ongoing frame cost.
export function shouldUpdateShadow(s: ShadowState) {
  if (s.initialFrame || s.dirty || s.reduced || s.reduced !== s.wasReduced || s.waving !== s.wasWaving) return true;
  if (!s.slow) return true;
  if (s.waving || s.waveSettling || s.moving || s.transitioning || s.blooming) return true;
  return s.tick % 3 === 0;
}

// Linear-light theme palettes: [fog, sky, sun, sunPower, horizon0, horizon1, horizon2].
const themes = [
  [0xd8f6ff, 0xffffff, 0xfff5d9, 2.2, 0x56a9fc, 0x99dbff, 0xd1f4ff],
  [0xffc5a5, 0xffd2ce, 0xffb364, 1.95, 0x7864bc, 0xff9d81, 0xffe598],
  [0x546695, 0x6d83e5, 0xa8ccff, 0.91, 0x091335, 0x293773, 0x887dc6],
  [0xffdcc3, 0xffe3f6, 0xffd795, 1.74, 0x778ed8, 0xffc5bb, 0xffefbe],
  [0x343966, 0x5664af, 0x98abff, 0.69, 0x030821, 0x101d4c, 0x45528d],
].map(([fog, sky, sun, power, ...stops]) => ({
  fog: new THREE.Color(fog), sky: new THREE.Color(sky), sun: new THREE.Color(sun), power,
  stops: stops.map(c => new THREE.Color(c)),
}));

export function mountWorld(canvas: HTMLCanvasElement, sign: HTMLElement, ready: (ok: boolean) => void) {
  const camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 100);
  const stage = createStage(canvas, camera, {interval: 30, update, ready, onHide});
  if (!stage) return null;
  const {scene: world, renderer, invalidate, reduced, slow, signal} = stage;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  world.add(camera);

  const sky = new THREE.HemisphereLight(0xffffff, 0xdce3ff, 2);
  const moonlight = new THREE.Color(0x6d7ecc);
  const sun = new THREE.DirectionalLight(0xfff5d9, 2.2);
  sun.position.set(-9, 14, 7);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {left: -14, right: 14, top: 14, bottom: -14, far: 50});
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.025;
  const fog = new THREE.Fog(0xd8f6ff, 36, 72);
  world.fog = fog;
  world.add(sky, sun);

  const terrain = createTerrain(world), garden = createGarden(world), beacon = createBeacon(world);
  const bot = createRobot(), mills = [createMill(), createMill()];
  world.add(bot.root, mills[0].root, mills[1].root);
  const title = createLetters();
  camera.add(title);
  title.ripple(0);
  const surface = canvas.parentElement!;
  const setVar = cssVars(surface);
  const stars = createSkylight(camera, surface), signpost = createSignpost(world, sign);

  const visited = lastVisit();
  const longAway = visited !== undefined && calendarDay() - visited > 6;
  let restoreFlowers = true, shadowDirty = true, shadowTick = 0;
  let wasWaving = false, wasReduced = reduced(), wasTransitioning = false;
  const visits = openGarden(() => {restoreFlowers = shadowDirty = true; invalidate();});
  let talking: HTMLAudioElement | null = null;
  const pointer = new THREE.Vector2(), rayPoint = new THREE.Vector2(), gaze = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  let aspect = 1, viewportHeight = 1, theme = currentSky();
  let sunset = 0, night = 0, morning = 0, late = 0, wander = 0;
  const horizon = themes[theme].stops.map(c => c.clone());
  let botX = 0, restingX = 0, botZ = 0, held = false, windy = false, signLit = false, mailActive = false;
  let pace = 0, footstep = 0, wind = 1, paletteTime = -Infinity, greetingAfter = 0;
  let elapsed = 0, tracking = false, waveUntil = 0, lampActive = false, shower = -Infinity;
  let intro = !reduced() && theme !== midnight, driftX = 0, driftY = 0, lastSize = '';

  function resize() {
    const {clientWidth: w, clientHeight: h} = canvas;
    if (!w || !h) return;
    aspect = w / h;
    viewportHeight = h;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(3200000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.left = -5 * aspect;
    camera.right = 5 * aspect;
    camera.updateProjectionMatrix();
    terrain.fit(aspect);
    const small = aspect <= 1;
    // The field, the post and the traveller are composed as one group.
    botX = small ? 1.99 * aspect : Math.min(1.72, 1.21 * aspect);
    botZ = small ? (h <= 680 ? 6.7 : 7.35) : 6.57;
    restingX = signpostFoot(aspect).x + (small ? Math.min(1.34, aspect * 1.77) : 5.65 * sign.offsetWidth / h + 0.55);
    bot.root.position.set(botX, -1.45, botZ);
    bot.root.scale.setScalar(small ? Math.min(0.97, aspect * 1.94) : Math.min(1.32, aspect * 1.04));
    setVar('--bot-height', (18.6 * bot.root.scale.y).toFixed(2) + 'cqh');
    setVar('--bot-width', (13.2 * bot.root.scale.y).toFixed(2) + 'cqh');
    beacon.root.position.set(small ? aspect * 2.68 : 2.42 * aspect, -3.56, small ? -8.1 : -7.7);
    beacon.root.scale.setScalar(small ? Math.min(0.71, aspect * 0.98) : Math.min(0.95, aspect * 0.54));
    // Keep the rotor and setting sun hit centres disjoint across viewports.
    const millX = small ? 0.102 : Math.min(0.197, 0.248 - Math.max(24 / w, 0.085 / aspect));
    mills.forEach(({root}, i) => {
      root.position.set(aspect * ((millX - 0.5) * 10 - i * 1.07), -1.45, small ? 1 : 0);
      root.rotation.y = -0.3;
      root.scale.setScalar((i ? 0.44 : 0.67) * Math.min(1, aspect * 0.85));
      root.visible = !small || i === 0;
    });
    signpost.resize(w, h);
    const size = `${w}x${h}`;
    if (lastSize && size !== lastSize) restoreFlowers = true;
    lastSize = size;
    const millHeight = mills[0].root.scale.y;
    setVar('--mill-x', millX * 100 + '%');
    setVar('--mill-y', 50 - (-1.45 + 2.48 * millHeight - (small ? 0.27 : 0)) * 9.65 + '%');
    setVar('--mill-size', 24 * millHeight + 'cqh');
    shadowDirty = true;
    invalidate();
  }

  function pointFor({u, v}: Bloom) {
    ray.setFromCamera(rayPoint.set(2 * u - 1, 1 - 2 * v), camera);
    return plantingSpot(ray.ray);
  }

  function onHide() {
    leave();
    waveUntil = greetingAfter = 0;
    intro = false;
    shadowDirty = true;
  }

  function update({now, dt, elapsed: time, first: initialFrame}: Frame) {
    elapsed = time;
    const reducedMotion = reduced(), t = reducedMotion ? 0 : elapsed, light = themes[theme];
    const blend = initialFrame || reducedMotion || elapsed - paletteTime > 1.18 ? 1 : 1 - Math.exp(-dt * 5.6);
    if (initialFrame || elapsed - paletteTime < 1.4 || reducedMotion) {
      horizon.forEach((color, i) => {
        color.lerp(light.stops[i], blend);
        setVar('--sky-' + i, color.getStyle());
      });
    }
    fog.color.lerp(light.fog, blend);
    sky.color.lerp(light.sky, blend);
    sun.color.lerp(light.sun, blend);
    sun.intensity = lerp(sun.intensity, light.power, blend);
    sunset = lerp(sunset, +(theme === dusk), blend);
    night = lerp(night, +atNight(theme), blend);
    morning = lerp(morning, +(theme === dawn), blend);
    late = lerp(late, +(theme === midnight), blend);
    wander = lerp(wander, +(theme === starry), blend);
    sky.groundColor.set(0xdce3ff).lerp(moonlight, night);

    const small = aspect <= 1;
    driftX = reducedMotion ? 0 : damp(driftX, pointer.x, 5, dt);
    driftY = reducedMotion ? 0 : damp(driftY, pointer.y, 5, dt);
    camera.rotation.set(-angle + driftY * 0.009, driftX * 0.02, 0, 'YXZ');
    camera.position.set(0, 0, Math.hypot(8, 30)).applyQuaternion(camera.quaternion);
    camera.updateMatrixWorld();
    signpost.update(camera, night, signLit);
    title.position.set(0, (small ? 2.5 : 2.31) + (reducedMotion ? 0 : 0.036 * Math.sin(elapsed * 1.4)), -8);
    title.rotation.set(-driftY * 0.055, driftX * 0.105, 0);
    title.scale.setScalar(Math.min(0.9, aspect * (small ? 0.63 : 0.51)));
    title.react(elapsed, tracking ? 0.5 + pointer.x * 5 * aspect / (10.5 * title.scale.x) : -1,
      0.5 - (pointer.y * 5 - title.position.y) / (1.99 * title.scale.y), reducedMotion);
    beacon.update(t, night, Number(lampActive));
    stars.update({time: t, aspect, height: viewportHeight, night, sunset, dawn: morning,
      midnight: late, showerAge: elapsed - shower, reduced: reducedMotion});
    terrain(t, theme, aspect, blend, night, morning, sunset);

    pace = reducedMotion ? 0 : damp(pace, now > waveUntil && !held ? wander : 0, 7, dt);
    footstep = reducedMotion ? 0 : footstep + dt * pace;
    const walk = Math.min(0.32, aspect * 0.33) * wander * Math.sin(footstep * 1.1);
    const approach = longAway && late < 0.1 && !reducedMotion && t < 2.6 ? smoothstep(t, 0.65, 2.6) - 1 : 0;
    bot.root.position.set(lerp(botX + walk, restingX, late), -1.45, botZ + 0.63 * late + approach * 0.75);
    const projected = gaze.copy(bot.root.position).project(camera), floor = (projected.y + 1) * 50;
    setVar('--bot-x', ((projected.x + 1) * 50).toFixed(2) + '%');
    setVar('--bot-floor', floor.toFixed(2) + '%');
    setVar('--above-bot', (floor + bot.root.scale.y * 20.65).toFixed(2) + '%');
    const stride = Math.sin(footstep * 6) * pace - approach * Math.sin(t * 9);

    if (restoreFlowers) {
      garden.clear();
      visits.restore((flower, i) => {
        const point = pointFor(flower);
        garden.plant(point, point, flower.sky, -Infinity, i, flower.stage);
      });
      if (initialFrame && intro) garden.arrive(bot.antennaTip(), aspect * 10);
      restoreFlowers = false;
      shadowDirty = true;
    }
    if (intro && elapsed >= 0.91) {
      intro = false;
      if (!reducedMotion && visited !== undefined && theme !== midnight) greetingAfter = now + (longAway ? 950 : 1);
    }
    if (reducedMotion) greetingAfter = 0;
    if (greetingAfter && now >= greetingAfter) {waveUntil = now + 1050; greetingAfter = 0;}
    const waving = now < waveUntil;
    gaze.copy(bot.root.position).setY(bot.root.position.y + 1.18 * bot.root.scale.y).project(camera);
    const x = (pointer.x - gaze.x) * aspect, y = pointer.y - gaze.y;
    if (talking?.ended || talking?.paused) talking = null;
    bot.update({
      time: elapsed, wave: waving, reduced: reducedMotion, morning, evening: sunset,
      walk: wander, sleep: late, stride, voiceTime: talking?.currentTime,
      lookX: tracking ? clamp(x * 1.45, -1, 1) : 0, lookY: tracking ? clamp(y * 1.6, -1, 1) : 0,
      attention: tracking ? 1 - smoothstep(Math.hypot(x, y), 0.1, 0.45) : 0,
    });
    if (bot.envelope.visible) {
      bot.envelope.rotation.z = mailActive ? 0.39 : 0.18;
      bot.envelope.position.y = mailActive ? 65 : 58;
      const mail = bot.envelope.getWorldPosition(gaze).project(camera);
      setVar('--mail-x', ((mail.x + 1) * 50).toFixed(2) + '%');
      setVar('--mail-y', ((1 - mail.y) * 50).toFixed(2) + '%');
    }
    const blooming = garden.update(elapsed, reducedMotion, night);
    wind = damp(wind, windy ? 2.4 : 1, 5, dt);
    mills.forEach(m => m.update(t, wind));
    const transitioning = blend < 1;
    const moving = wander > 0.01 || pace > 0.01 || approach < -0.001;
    const waveSettling = waveUntil > 0 && now < waveUntil + 500;
    const updateShadow = shouldUpdateShadow({
      initialFrame, dirty: shadowDirty, reduced: reducedMotion, wasReduced,
      slow: slow(), waving, wasWaving, waveSettling, moving,
      transitioning: transitioning || wasTransitioning, blooming,
      tick: shadowTick + 1,
    });
    if (updateShadow) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
      shadowTick = 0;
    } else shadowTick++;
    wasWaving = waving;
    wasReduced = reducedMotion;
    wasTransitioning = transitioning;
    return waveUntil;
  }

  function move(e: PointerEvent) {
    if (reduced()) return;
    const rect = canvas.getBoundingClientRect();
    if (e.clientY < rect.top) return leave();
    pointer.set(2 * (e.clientX - rect.left) / rect.width - 1, 1 - 2 * (e.clientY - rect.top) / rect.height);
    tracking = true;
  }
  function leave() {
    tracking = false;
    pointer.set(0, 0);
  }
  window.addEventListener('pointermove', move, {signal});
  window.addEventListener('pointerdown', move, {signal});
  document.documentElement.addEventListener('pointerleave', leave, {signal});
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  observer.observe(sign);
  visits.grow();
  resize();
  return {
    change(index: number) {
      if (theme === index) return;
      theme = index;
      paletteTime = elapsed;
      shadowDirty = true;
      invalidate();
    },
    reduced,
    grow: visits.grow,
    letter(visible: boolean, active = false) {
      bot.envelope.visible = visible;
      mailActive = active;
      invalidate();
    },
    wind(enabled: boolean) {windy = enabled;},
    pauseWalk(active: boolean) {held = active;},
    highlight(active: boolean) {signLit = active; invalidate();},
    endShower() {shower = -Infinity; invalidate();},
    celebrate() {
      shower = elapsed;
      title.ripple(elapsed);
      waveUntil = performance.now() + 1450;
      shadowDirty = true;
      invalidate();
    },
    plant(u: number, v: number) {
      intro = false;
      const {flower, index} = visits.plant(clamp(u, 0, 1), clamp(v, 0.5, 1), theme);
      garden.plant(bot.antennaTip(), pointFor(flower), flower.sky, elapsed, index, flower.stage);
      shadowDirty = true;
      invalidate();
    },
    light(active: boolean) {lampActive = active; invalidate();},
    wave(clip: HTMLAudioElement | null) {
      talking = clip;
      intro = false;
      waveUntil = performance.now() + 1350;
      shadowDirty = true;
      invalidate();
    },
    dispose() {
      observer.disconnect();
      visits.dispose();
      stage.dispose();
    },
  };
}

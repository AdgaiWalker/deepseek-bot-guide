import * as THREE from 'three';
import {createRobot, createMill} from './robot';
import {createTerrain, plantingSpot} from './terrain';
import {createLetters} from './letters';
import {createGarden} from './garden';
import {createSkylight} from './skylight';
import {createBeacon} from './beacon';
import {createSignpost} from './signpost';

const {clamp, damp, lerp, smoothstep} = THREE.MathUtils;
const angle = Math.atan2(8, 30);
const daylight = [
  [0xd8f6ff, 0xffffff, 0xfff5d9, 2.2],
  [0xffc5a5, 0xffd2ce, 0xffb364, 1.95],
  [0x546695, 0x6d83e5, 0xa8ccff, 0.91],
].map(([fog, sky, sun, power]) => ({
  fog: new THREE.Color(fog),
  sky: new THREE.Color(sky),
  sun: new THREE.Color(sun),
  power,
}));

export function mountWorld(
  canvas: HTMLCanvasElement,
  sign: HTMLElement,
  ready: (ok: boolean) => void,
) {
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true});
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const world = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 100);
  world.add(camera);
  const sky = new THREE.HemisphereLight(0xffffff, 0xdce3ff, 2);
  const moonlight = new THREE.Color(0x6d7ecc);
  const sun = new THREE.DirectionalLight(0xfff5d9, 2.2);
  sun.position.set(-9, 14, 7);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -14,
    right: 14,
    top: 14,
    bottom: -14,
    far: 50,
  });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.025;
  world.add(sky, sun);
  const fog = new THREE.Fog(0xd8f6ff, 36, 72);
  world.fog = fog;
  const terrain = createTerrain(world);
  const garden = createGarden(world);
  const beacon = createBeacon(world);
  const bot = createRobot();
  const mills = [createMill(), createMill()];
  world.add(bot.root, ...mills.map((m) => m.root));
  const title = createLetters();
  camera.add(title);
  title.ripple(0);
  const stars = createSkylight(camera);
  const signpost = createSignpost(world, sign);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let talking: HTMLAudioElement | null = null;
  const pointer = new THREE.Vector2();
  const gaze = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  let aspect = 1,
    theme = 0,
    sunset = 0,
    night = 0;
  let elapsed = 0,
    last = performance.now(),
    frame = 0,
    dirty = true;
  let initialFrame = true,
    lostContext = false,
    tracking = false,
    waving = false,
    waveUntil = 0;
  let lampActive = false,
    shower = -Infinity;
  let intro = !reduced.matches,
    driftX = 0,
    driftY = 0;
  function resize() {
    const {clientWidth: w, clientHeight: h} = canvas;
    if (!w || !h) return;
    aspect = w / h;
    renderer.setPixelRatio(
      Math.min(devicePixelRatio, 2, Math.sqrt(3200000 / (w * h))),
    );
    renderer.setSize(w, h, false);
    camera.left = -5 * aspect;
    camera.right = 5 * aspect;
    camera.updateProjectionMatrix();
    const small = aspect <= 1;
    // The field, the post and the traveller are composed as one group.
    const botX = small ? 1.99 * aspect : Math.min(1.72, 1.21 * aspect);
    bot.root.position.set(botX, -1.45, small ? 7.35 : 6.57);
    bot.root.scale.setScalar(
      small ? Math.min(0.97, aspect * 1.94) : Math.min(1.32, aspect * 1.04),
    );
    beacon.root.position.set(
      small ? aspect * 2.68 : 2.42 * aspect,
      -3.56,
      small ? -8.1 : -7.7,
    );
    beacon.root.scale.setScalar(
      small ? Math.min(0.71, aspect * 0.98) : Math.min(0.95, aspect * 0.54),
    );
    mills.forEach(({root}, i) => {
      root.position.set(
        -aspect * (small ? 3.98 + i * 0.82 : 3.03 + i * 1.07),
        -1.45,
        small ? 1 : 0,
      );
      root.rotation.y = -0.3;
      root.scale.setScalar((i ? 0.44 : 0.67) * Math.min(1, aspect * 0.85));
      root.visible = !small || i === 0;
    });
    signpost.resize(w, h);
    dirty = true;
  }

  function moveCamera(dt: number) {
    const small = aspect <= 1;
    // Orbit the ridge and project the link through the same camera as the board.
    driftX = reduced.matches ? 0 : damp(driftX, pointer.x, 5, dt);
    driftY = reduced.matches ? 0 : damp(driftY, pointer.y, 5, dt);
    camera.rotation.set(-angle + driftY * 0.009, driftX * 0.02, 0, 'YXZ');
    camera.position
      .set(0, 0, Math.hypot(8, 30))
      .applyQuaternion(camera.quaternion);
    camera.updateMatrixWorld();
    signpost.update(camera, night);
    const bob = reduced.matches ? 0 : 0.036 * Math.sin(elapsed * 1.4);
    title.position.set(0, (small ? 2.5 : 2.31) + bob, -8);
    title.rotation.set(-driftY * 0.055, driftX * 0.105, 0);
    title.scale.setScalar(Math.min(0.9, aspect * (small ? 0.63 : 0.51)));
    const u = 0.5 + (pointer.x * 5 * aspect) / (10.5 * title.scale.x);
    const v = 0.5 - (pointer.y * 5 - title.position.y) / (1.99 * title.scale.y);
    title.react(elapsed, tracking ? u : -1, v, reduced.matches);
    beacon.update(reduced.matches ? 0 : elapsed, night, Number(lampActive));
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    if (document.hidden || lostContext) return;
    if (
      !dirty &&
      (reduced.matches ? !waving || now < waveUntil : now - last < 30)
    )
      return;
    const dt = clamp((now - last) / 1000, 0, 0.1);
    elapsed += dt;
    last = now;
    const t = reduced.matches ? 0 : elapsed;
    const light = daylight[theme];
    const blend = reduced.matches ? 1 : 1 - Math.exp(-dt * 5);
    fog.color.lerp(light.fog, blend);
    sky.color.lerp(light.sky, blend);
    sun.color.lerp(light.sun, blend);
    sun.intensity = lerp(sun.intensity, light.power, blend);
    sunset = lerp(sunset, +(theme === 1), blend);
    night = lerp(night, +(theme === 2), blend);
    sky.groundColor.set(0xdce3ff).lerp(moonlight, night);
    moveCamera(dt);
    stars.update(t, aspect, night, sunset, elapsed - shower, reduced.matches);
    terrain(t, theme, aspect);
    if (intro && elapsed >= 0.91) {
      intro = false;
      if (!reduced.matches) waveUntil = now + 1050;
    }
    waving = now < waveUntil;
    gaze.copy(bot.root.position);
    gaze.y += 1.18 * bot.root.scale.y;
    gaze.project(camera);
    const x = (pointer.x - gaze.x) * aspect,
      y = pointer.y - gaze.y;
    if (talking?.ended || talking?.paused) talking = null;
    bot.update(
      elapsed,
      waving,
      tracking ? clamp(x * 1.45, -1, 1) : 0,
      tracking ? clamp(y * 1.6, -1, 1) : 0,
      tracking ? 1 - smoothstep(Math.hypot(x, y), 0.1, 0.45) : 0,
      reduced.matches,
      talking?.currentTime,
    );
    garden.update(elapsed, reduced.matches, night);
    mills.forEach((m) => m.update(t));
    renderer.render(world, camera);
    if (initialFrame) {
      ready(true);
      initialFrame = false;
    }
    dirty = false;
  }

  function move(e: PointerEvent) {
    if (reduced.matches) return;
    const rect = canvas.getBoundingClientRect();
    if (e.clientY < rect.top) return leave();
    pointer.set(
      (2 * (e.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (e.clientY - rect.top)) / rect.height,
    );
    tracking = true;
  }
  function leave() {
    tracking = false;
    pointer.set(0, 0);
  }
  function releaseResources() {
    world.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        for (const mat of [obj.material].flat()) mat.dispose();
        if (obj instanceof THREE.InstancedMesh) obj.dispose();
      }
    });
    sun.shadow.dispose();
  }
  function lost(e: Event) {
    e.preventDefault();
    lostContext = true;
    // Drop listeners tied to the old context before Three recreates its
    // buffers. The CPU-side meshes and planted flowers can be rendered again.
    releaseResources();
    ready(false);
  }
  function restored() {
    lostContext = false;
    initialFrame = true;
    dirty = true;
  }
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerdown', move);
  document.documentElement.addEventListener('pointerleave', leave);
  reduced.addEventListener('change', resize);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  observer.observe(sign);
  resize();
  if (intro) garden.arrive(bot.antennaTip(), aspect * 10);
  draw(performance.now());
  return {
    change(index: number) {
      theme = index;
      if (theme !== 2) shower = -Infinity;
      dirty = true;
    },
    celebrate() {
      shower = elapsed;
      title.ripple(elapsed);
      waveUntil = performance.now() + 1450;
      dirty = true;
    },
    plant(u: number, v: number) {
      intro = false;
      ray.setFromCamera(new THREE.Vector2(2 * u - 1, 1 - 2 * v), camera);
      garden.plant(bot.antennaTip(), plantingSpot(ray.ray), theme, elapsed);
      dirty = true;
    },
    light(active: boolean) {
      lampActive = active;
      dirty = true;
    },
    wave(clip: HTMLAudioElement | null) {
      talking = clip;
      intro = false;
      waveUntil = performance.now() + 1350;
      dirty = true;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      reduced.removeEventListener('change', resize);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      releaseResources();
      renderer.dispose();
    },
  };
}

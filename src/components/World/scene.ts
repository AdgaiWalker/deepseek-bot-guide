import * as THREE from 'three';
import {createRobot, createMill} from './robot';
import {createTerrain, plantingSpot} from './terrain';
import {createLetters} from './letters';
import {createGarden} from './garden';
import {createSkylight} from './skylight';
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
  paths: HTMLElement,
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
  const bot = createRobot();
  const mills = [createMill(), createMill()];
  world.add(bot.root, ...mills.map((m) => m.root));
  const title = createLetters();
  camera.add(title);
  title.ripple(0);
  const stars = createSkylight(camera);
  const signs = createSignpost(camera, Array.from(paths.querySelectorAll('a')));

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let talking: HTMLAudioElement | null = null;
  const pointer = new THREE.Vector2();
  const gaze = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const aim = new THREE.Vector3();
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
  let entering = false,
    travel = 0,
    previousTravel = -1,
    focus = -1,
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
    bot.root.position.set(
      Math.min(2.9, aspect * 1.85),
      -1.45,
      small ? 7.5 : 5.5,
    );
    mills.forEach(({root}, i) => {
      root.position.set(
        -Math.min(5.5 + 1.65 * i, aspect * (3.15 + 1.32 * i)),
        -1.45,
        small ? 1 : 0,
      );
      root.rotation.y = -0.3;
      root.scale.setScalar((i ? 0.51 : 0.72) * Math.min(1, aspect + 0.25));
    });
    signs.resize(w, h);
    dirty = true;
  }

  function moveCamera(dt: number) {
    const small = aspect <= 1;
    const speed = reduced.matches ? 1 : dt / 0.48;
    travel = clamp(travel + (entering ? speed : -speed), 0, 1);
    const progress = smoothstep(travel, 0, 1);
    const zoom = lerp(
      1,
      small ? Math.min(1.65, 0.7 + 1.54 * aspect) : 1.94,
      progress,
    );
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    // Orbit around the ridge, so near flowers and distant clouds slide at
    // different speeds. Keep the traveller in reach at both ends of the path.
    driftX = reduced.matches ? 0 : damp(driftX, pointer.x, 5, dt);
    driftY = reduced.matches ? 0 : damp(driftY, pointer.y, 5, dt);
    camera.rotation.set(-angle + driftY * 0.009, driftX * 0.02, 0, 'YXZ');
    const {x, y, z} = bot.root.position;
    const dx = x - ((small ? 2 : 1.95) * aspect) / zoom;
    const dy =
      y * Math.cos(angle) - z * Math.sin(angle) + (small ? 3.6 : 3) / zoom;
    aim.set(
      dx * progress,
      dy * progress * Math.cos(angle),
      -dy * progress * Math.sin(angle),
    );
    camera.position
      .set(0, 0, Math.hypot(8, 30))
      .applyQuaternion(camera.quaternion)
      .add(aim);
    camera.updateMatrixWorld();
    title.visible = progress < 0.75;
    title.position.set(
      0,
      (2.34 +
        (reduced.matches ? 0 : 0.045 * Math.sin(elapsed * 1.4)) +
        progress * 5) /
        zoom,
      -8,
    );
    title.rotation.set(-driftY * 0.065, driftX * 0.12, 0);
    title.scale.setScalar(Math.min(1.08, aspect * 0.85) / zoom);
    const u = 0.5 + (pointer.x * 5 * aspect) / (10.5 * title.scale.x * zoom);
    const v =
      0.5 -
      ((pointer.y * 5) / zoom - title.position.y) / (1.99 * title.scale.y);
    title.react(elapsed, tracking && !entering ? u : -1, v, reduced.matches);
    signs.update(progress, zoom, focus);
    if (travel !== previousTravel) {
      paths.style.setProperty('--drop', 100 * (1 - progress) ** 3 + 'dvh');
      previousTravel = travel;
    }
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
      if (!entering && !reduced.matches) waveUntil = now + 1050;
    }
    waving = now < waveUntil;
    gaze.copy(bot.root.position);
    gaze.y += 1.18;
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
    pointer.set(
      (2 * e.clientX) / canvas.clientWidth - 1,
      1 - (2 * e.clientY) / canvas.clientHeight,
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
  observer.observe(paths);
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
    journey(go: boolean) {
      entering = go;
      focus = -1;
      if (go) {
        intro = false;
        signs.resize(canvas.clientWidth, canvas.clientHeight);
      }

      dirty = true;
    },
    highlight(index: number) {
      focus = index;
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

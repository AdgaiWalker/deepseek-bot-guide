import * as THREE from 'three';
import {block, boxGeo, cssVars, dynamicMesh, uploadMesh} from './blocks.ts';

const {smoothstep, lerp} = THREE.MathUtils;

type LightFrame = {
  time: number; aspect: number; height: number; night: number; sunset: number;
  dawn: number; midnight: number; showerAge: number; reduced: boolean;
};

// Camera height is ten world units. Keep the whole target (including its 22 px minimum
// radius) below the slogan and above the ridge.
function sunsetLevel(aspect: number, height: number) {
  const low = Math.min(aspect <= 1 ? 0.39 : 0.25, 0.8 - 220 / height);
  if (aspect <= 1) return low;
  const wide = height <= 540 ? 1.76 : 1.5;
  return lerp(low, 0.71, smoothstep(aspect, wide, wide + 0.16));
}

export function createSkylight(camera: THREE.OrthographicCamera, surface: HTMLElement) {
  const sky = new THREE.Group();
  sky.position.z = -65;
  camera.add(sky);
  // Sky sprites always face the camera head-on, so a single +Z quad suffices.
  const quad = boxGeo(16);
  const setVar = cssVars(surface);

  const spriteBatch = (count: number, geo: THREE.BufferGeometry = quad) =>
    dynamicMesh(sky, geo, new THREE.MeshBasicMaterial({transparent: true, fog: false, depthWrite: false}), count);
  const pixel = (mesh: THREE.InstancedMesh, x: number, y: number, w: number, h: number, color: number) =>
    block(mesh, color, x, y, 0, w, h, 0.01);

  // Horizontal 1 px strips for the crescent moon and banded sun.
  function luminary(moon: boolean) {
    const mesh = spriteBatch(76);
    for (let y = -11.5; y < 12; y++) {
      if (!moon && (y === -5.5 || y === -9.5)) continue;
      const half = Math.round(Math.sqrt(144 - y * y)), cut = 100 - (y - 5) ** 2;
      const right = moon && cut > 0 ? Math.round(4 - Math.sqrt(cut)) : half, tip = 8 - right;
      if (moon && cut > 0 && tip < half) pixel(mesh, (tip + half) / 2, y, half - tip, 1, 0xffeb93);
      const width = Math.min(half, right) + half;
      if (width <= 0) continue;
      const face = moon
        ? (y < -8 ? 0xffcf63 : y < -4 ? 0xffe58b : 0xfffac8)
        : (y < -7 ? 0xffb650 : y < -2 ? 0xffdf64 : y < 4 ? 0xfff491 : 0xfffed3);
      pixel(mesh, -half + width / 2, y, width, 1, face);
      if (moon) pixel(mesh, -half + 0.5, y, 1, 1, y < 0 ? 0xffad48 : 0xffe481);
    }
    if (moon) {
      for (const [x, y, w, h, c] of [
        [-6.5, -4, 3, 2, 0xffde81], [-3, -6, 2, 2, 0xffdb79],
        [6, 4, 5, 1, 0xffec82], [6, 4, 1, 5, 0xffffda],
      ]) pixel(mesh, x, y, w, h, c);
    }
    mesh.renderOrder = 2;
    return mesh;
  }

  const moon = luminary(true), sun = luminary(false);
  const halo = spriteBatch(10, new THREE.CircleGeometry(1, 30));
  for (let i = 0; i < 10; i++) {
    const r = 13 + 0.24 * i * i;
    pixel(halo, 0, 0, r, r, 0xffd779);
  }
  halo.renderOrder = 1;

  // Deterministic star field gives stable landmarks across sky transitions.
  const stars = Array.from({length: 136}, (_, i) => ({
    x: ((i * 0.618034 + 0.23) % 1) - 0.5,
    y: 4.79 - ((i * 0.377439) % 1) * 4.31,
    size: i % 12 === 0 ? 0.052 : 0.018 + (i % 5) * 0.004,
    color: [0xc5e8ff, 0xfff1b8, 0xe8e0ff, 0xa6bdff][i % 4],
  }));
  // At most five meteors in flight together, 37 blocks each.
  const lights = spriteBatch(stars.length + 24 + 5 * 37 + 40);
  const sparkle = (x: number, y: number, s: number, c: number) => {
    pixel(lights, x, y, 3 * s, s, c);
    pixel(lights, x, y, s, 3.8 * s, c);
    pixel(lights, x, y, s, s, 0xfffefa);
  };

  function shower(age: number, width: number) {
    if (age < 0 || age >= 4) return;
    for (let i = 0; i < 10; i++) {
      const t = age - i * 0.3;
      if (t < 0 || t > 1.25) continue;
      const x0 = width * (((0.9 + i * 0.382) % 1) - 0.34), y0 = 5.12 - (i % 3) * 0.83;
      const dx = Math.min(7, width * 0.6), dy = 2.87 + (i % 4) * 0.24;
      const glow = smoothstep(t, 0, 0.15) * (1 - smoothstep(t, 0.78, 1.25));
      const x = x0 - dx * t, y = y0 - dy * t;
      const clearText = Math.max(smoothstep(Math.abs(x), 2.55, 2.9), smoothstep(y, width < 10 ? 1.65 : 1.18, 1.85));
      const clearHeader = Math.max(smoothstep(Math.abs(x) / width, 0.32, 0.39), 1 - smoothstep(y, 3.68, 3.96));
      const size = (i % 2 ? 0.045 : 0.073) * glow * clearText * clearHeader;
      if (size < 0.002) continue;
      for (let j = 1; j <= 34; j++) {
        const p = t - j * 0.009;
        if (p < 0) break;
        const h = size * (1 - j / 35) * Math.max(
          1 - smoothstep(y0 - dy * p, 3.72, 4.0), smoothstep(Math.abs(x0 - dx * p) / width, 0.32, 0.39));
        pixel(lights, x0 - dx * p, y0 - dy * p, 1.3 * h, h, j < 8 ? 0xffee98 : j < 16 ? 0xffad60 : 0xc095ed);
      }
      sparkle(x, y, size, 0xfff7ad);
    }
  }

  let staticStars = '';
  function update({time, aspect, height, night, sunset, dawn, midnight, showerAge, reduced}: LightFrame) {
    sky.scale.setScalar(1 / camera.zoom);
    const width = 10 * aspect, portrait = aspect <= 1, low = sunset + 0.74 * dawn;
    const settingX = lerp(0.212, 0.252, smoothstep(aspect, 1.28, 1.5));
    const x = -width * lerp(portrait ? 0.327 : 0.307, settingX, sunset);
    const y = lerp(portrait ? 3.93 : 3.87, sunsetLevel(aspect, height), sunset);
    const radius = (portrait ? Math.min(0.32, aspect * 0.62) : 0.41) * (1 + 0.28 * low), size = radius / 12;
    setVar('--orb-x', ((0.5 + x / width) * 100).toFixed(2) + '%');
    setVar('--orb-y', (50 - y * 10).toFixed(2) + '%');
    setVar('--orb-size', (20 * radius).toFixed(2) + 'cqh');
    moon.visible = night > 0.001;
    moon.material.opacity = night;
    sun.visible = night < 0.999;
    sun.material.opacity = 1 - night;
    halo.material.opacity = 0.026 + sunset * 0.012;
    for (const body of [moon, sun, halo]) {
      body.position.set(x, y, 0);
      body.scale.setScalar(size);
    }

    const rain = !reduced && showerAge >= 0 && showerAge < 4;
    lights.visible = night > 0.001 || rain;
    if (!lights.visible) return;
    lights.material.opacity = rain ? 1 : night;
    const key = reduced ? `${width.toFixed(2)}:${x.toFixed(2)}:${y.toFixed(2)}:${midnight > 0.65}` : '';
    if (reduced && key === staticStars) return;
    staticStars = key;
    lights.count = 0;
    const tick = reduced ? 0 : time;
    for (let i = 0; i < stars.length; i++) {
      if ((rain && night < 0.35) || (midnight > 0.65 && i % 3 === 0)) continue;
      const s = stars[i];
      if (s.y > 3.65 && s.y < 4.72 && Math.abs(s.x) < 0.36) continue;
      if (Math.hypot(s.x * width - x, s.y - y) < size * 18) continue;
      if (s.y < (portrait ? 1.77 : 1.24) && Math.abs(s.x * width) < 2.65) continue;
      const r = s.size * (0.79 + 0.34 * Math.sin(i + tick * (1.5 + (i % 5) * 0.32)));
      if (i % 12 === 0) sparkle(s.x * width, s.y, r, s.color);
      else pixel(lights, s.x * width, s.y, r, r, s.color);
    }
    if (rain) shower(showerAge, width);
    else if (!reduced && midnight > 0.75) {
      const age = time % 21 - 12;
      if (age > 0 && age < 1.35) {
        const fade = smoothstep(age, 0, 0.24) * (1 - smoothstep(age, 0.74, 1.35));
        for (let i = 0; i < 24; i++) {
          const t = age - i * 0.009, r = 0.036 * fade * (1 - i / 24);
          pixel(lights, width * (0.38 - t * 0.29), 4.95 - 1.6 * t, r * 1.8, r, 0xdfddff);
        }
      }
    }
    uploadMesh(lights);
  }
  return {update};
}

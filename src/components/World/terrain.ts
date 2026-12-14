import * as THREE from 'three';
import {boxGeo, layer} from './blocks.ts';

const land = -1.45, water = -3.56;
const {smoothstep, lerp} = THREE.MathUtils;
const coast = (x: number) =>
  4.35 - 5.05 * (x < 0 ? smoothstep(-x, 0, 3.3) : smoothstep(x, 3.6, 9.2)) + 0.22 * Math.sin(3.3 * x);

function hill(x: number, z: number) {
  // Keep the ridge flat under the traveler and the two wind turbines.
  const roll = smoothstep(Math.abs(x), 3.6, 10) * smoothstep(z, 0.5, 8);
  return land + Math.round(roll * (0.6 + 0.28 * Math.sin(x * 1.4 + z * 0.7) + 0.22 * Math.sin(z)) * 14) / 14;
}

// Stand inland of the coast, behind the bend in the fence.
export function signpostFoot(aspect: number) {
  const x = -Math.min(1.97, 1.35 * aspect + 0.17);
  const z = Math.max(coast(x) + 0.42, 4.1, 3.26 - x);
  return new THREE.Vector3(x, hill(x, z), z);
}

// Intersect the same stepped ridge that the terrain builder uses.
export function plantingSpot(ray: THREE.Ray) {
  const at = new THREE.Vector3();
  let y = land;
  for (let i = 0; i < 3; i++) {
    ray.at((y - ray.origin.y) / ray.direction.y, at);
    at.x = THREE.MathUtils.clamp(at.x, -12, 12);
    at.z = THREE.MathUtils.clamp(at.z, Math.max(3, coast(at.x) + 0.48), 10.8);
    y = hill(at.x, at.z);
  }
  return at.setY(y);
}

const trail = (z: number) => -1.2 + 1.35 * Math.cos((z - 3.8) * 0.38) + 0.4 * Math.sin((z - 3.8) * 0.6);
const radius = (z: number) => 0.19 + Math.max(0, z - 4) * 0.082;

// Conservative visibility bucket (0..31 in 0.1-aspect steps, 32 = always below viewport).
function worldBucket(m: Float32Array, o: number) {
  const x = m[o + 12], y = m[o + 13], z = m[o + 14];
  const w = Math.hypot(m[o], m[o + 1], m[o + 2]);
  const h = Math.hypot(m[o + 4], m[o + 5], m[o + 6]);
  const d = Math.hypot(m[o + 8], m[o + 10]);
  const top = y + h * 0.5;
  if ((top < 0 ? top * 0.963 : top * 0.969) - (z - d * 0.5) * 0.2489 + (Math.abs(x) + w * 0.5) * 0.006 < -5.02)
    return 32;
  const req = Math.max(0, (Math.abs(x) - (w + d) * 0.5 - Math.abs(z) * 0.021 - 0.12) / 5);
  return Math.min(31, Math.floor(req * 10));
}

const cloudBucket = (m: Float32Array, o: number) =>
  Math.min(31, Math.floor(Math.max(0, Math.abs(m[o + 12]) - m[o] * 0.5 - 0.38) * 2));

let terrain: ReturnType<typeof landscape> | undefined;

function landscape() {
  // Seeded so a return to the home page always finds the same landscape.
  let seed = 1357;
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const between = (a: number, b: number) => lerp(a, b, rand());
  const pick = (colors: number[]) => colors[Math.floor(rand() * colors.length)];
  const field = layer(6600), foliage = layer(2900), fence = layer(36);
  const distance = layer(800), clouds = layer(1300), gulls = layer(24);
  const ocean = layer(), foam = layer(380), mist = layer(60), dew = layer(100), ripples = layer(60);

  for (const [x, y, s] of [[0, 0, 1], [-0.59, -0.4, 0.7], [-0.13, -0.64, 0.49]]) {
    for (const step of [0, -1, -2, -3, 1, 2, 3]) {
      const i = Math.abs(step);
      gulls.box(x + step * 0.054 * s, y + (i * 0.043 - i * i * 0.007) * s, i * 0.01,
        0.063 * s, 0.038 * s, 0.045, 0x132854);
    }
  }

  // Long cloud banks broken up into terraces with sunlit tops and blue undersides.
  function cumulus(x: number, bottom: number, width: number, height: number, depth: number) {
    const n = Math.ceil(width / 0.21);
    for (let i = -n; i <= n; i++) {
      const f = i / n, roof = height * Math.sqrt(1 - f * f);
      const base = bottom + between(-0.06, 0.06), top = base + roof + between(0.06, 0.23);
      const z = depth + Math.round((roof + rand() * 0.34) * 5) / 5;
      const px = x + width * f, y = (base + 0.258 * z) / 0.966, h = (top - base) / 0.966, d = 1.12 * width / n;
      clouds.box(px, y + h / 2, z, d, h, 0.5, 0xfff9f6, between(1.57, 1.74));
      clouds.box(px, y + h * 0.265, z + 0.22, d, h * 0.55, 0.28, 0xced9ff, 1.19);
    }
  }
  for (const side of [-1, 1]) {
    const summit = side < 0 ? 3.18 : 2.8;
    for (const [cx, bottom, w, h, z] of [
      [9.6, -0.15, 5.7, 1.45, -22], [8.6, 0.34, 2.45, summit * 0.74, -20],
      [7.35, 0.21, 1.52, summit * 0.63, -19], [8.2, 0.95, 1.4, summit - 1.03, -18],
    ]) cumulus(side * cx, bottom, w, h, z);
    for (let i = 0; i < 20; i++) {
      const x = between(3.3, 12), s = smoothstep(x, 3.25, 8);
      cumulus(side * x, -0.36 + rand() * s * 1.9, between(0.32, 0.6 + s), between(0.1, 0.3 + s), between(-17, -14));
    }
    for (let i = 0; i < 26; i++) {
      const x = between(0, 14), h = x < 5 ? between(-0.78, -0.22) : between(-0.73, 3.8);
      const y = ((side > 0 && x > 5 && x < 7.5 && h > 2.5 ? h - 2.2 : h) - 5.16) / 0.966;
      const len = between(0.15, 1.1);
      clouds.box(side * x, y, -20, len, between(0.024, 0.058), 0.13, 0xc6efff, 1.3);
      clouds.box(side * (x + len * 0.34), y + 0.04, -20.1, len * 0.48, 0.055, 0.13, 0xe2faff, 1.42);
    }
  }

  // Paler remote ridges behind darker outcrops give depth in an orthographic view.
  [0x8cddff, 0x58b7f4, 0x398dd8].forEach((ridge, row) => {
    const z = -13 + row * 2.25;
    for (let i = -90; i <= 90; i++) {
      const x = i * 0.18, edge = smoothstep(Math.abs(x), 0, 6);
      const h = 0.18 + Math.abs(Math.sin(x * 1.2 + row)) * 0.16
        + edge * (0.22 + 0.21 * Math.cos(x * 1.6 - row) + 0.08 * Math.sin(x * 3)) + rand() * 0.08;
      distance.box(x, (-1.24 - row * 0.17 + z * 0.258 + h) / 0.966 - 0.65, z, 0.185, 1.3, 0.24, ridge, between(1, 1.1));
    }
  });

  const sea = [0x1995de, 0x11afe9, 0x21c9dd, 0x5addea];
  for (let i = 0; i < 62; i++) {
    const z = -8.68 + i * 0.25;
    ocean.box(0, water - 0.16, z, 36, 0.32, 0.25, sea[i >> 4], between(0.92, 1.07));
    for (let j = 0; j < 6; j++) {
      const x = j < 2 ? 1.1 + between(-1, 1) * rand() : between(-9, 9);
      foam.box(x, water + 0.008, z + rand() * 0.21, between(0.04, 0.36), 0.01, between(0.02, 0.07),
        j < 2 ? 0xffffff : 0x8bebff, between(0.56, 1.22));
    }
  }

  for (const [x, z, w, h] of [[-6.3, -5.9, 2.75, 0.45], [-1.18, -5.6, 0.54, 0.13], [8.36, -3.4, 2.1, 0.4]]) {
    for (let u = -w; u <= w; u += 0.16) {
      const curve = Math.sqrt(1 - (u / w) ** 2);
      const height = 0.05 + h * curve * (0.8 + 0.18 * Math.cos(u * 5) + 0.16 * rand());
      const depth = 0.14 + curve * 0.84 + rand() * 0.16, y = water + height;
      distance.box(x + u, water + 0.01, z, 0.165, 0.016, depth + 0.38, 0xc3faff);
      distance.box(x + u, water + height / 2, z, 0.165, height, depth, 0x93abb4);
      distance.box(x + u, y, z, 0.17, 0.08, depth, 0x6ab994);
      if (rand() > 0.3) distance.box(x + u, y + 0.06, z, 0.17, between(0.12, 0.24), 0.24, 0x22848c);
    }
  }

  function flower(x: number, y: number, z: number, s: number) {
    const hue = pick([0xff5033, 0xffe12b, 0xffffff, 0xffffff]);
    const stem = s * between(1.3, 2.55), angle = between(-0.45, 0.45), tip = y + stem;
    foliage.box(x, y + stem / 2, z, s * 0.14, stem, s * 0.14, 0x569124);
    foliage.box(x, tip, z, s, s * 0.47, s * 0.48, hue, 1.26, angle);
    foliage.box(x, tip, z, s * 0.47, s, s * 0.47, hue, 1.26, angle);
    foliage.box(x, tip + 0.01, z + s * 0.22, s * 0.39, s * 0.39, s * 0.18, 0xffaf00, 1.4, angle);
  }

  for (let i = -62; i <= 62; i++) {
    const x = i * 0.24;
    for (let j = -6; j < 54; j++) {
      const z = j * 0.32;
      if (z < coast(x)) continue;
      const y = hill(x, z);
      const onPath = z > 3.8 && Math.abs(x - trail(z)) < radius(z) + between(-0.12, 0.12);
      const patch = Math.sin(x * 1.6 + z) * 0.5 + Math.cos(z * 1.7 - 0.5 * x) * 0.5;
      const grass = patch < -0.2 ? 0x6db542 : patch < 0.6 ? 0x8acc43 : 0x9fd948;
      const shade = 1 - 0.45 * smoothstep(z, 8, 16);
      // Trim interior column height to the lowest neighbor step to eliminate hidden vertical overdraw.
      const interior = i > -62 && i < 62 && j < 53
        && z - 0.32 >= coast(x) && z >= coast(x - 0.24) && z >= coast(x + 0.24);
      const colH = interior
        ? Math.max(0.06, y - Math.min(hill(x, z + 0.32), hill(x - 0.24, z), hill(x + 0.24, z)) + 0.04) : 1.6;
      field.box(x, y - colH / 2, z, 0.24, colH, 0.32, onPath ? 0xffcf88 : grass, between(0.92, 1.05) * shade);
      if (onPath) {
        if (rand() < 0.36)
          field.box(x, y + 0.009, z, between(0.05, 0.21), 0.018, 0.1, pick([0xe5a15d, 0xffedb0]), shade);
        continue;
      }
      if (Math.abs(x) > 11 || z > 15.6) continue;
      const px = x + between(-0.11, 0.11), pz = z + between(-0.15, 0.15), s = smoothstep(z, 2, 15);
      if (Math.abs(x) + z * 0.35 > 11.45 && rand() < 0.55) {
        const h = between(0.14, 0.62);
        foliage.box(px, y + h / 2, pz, 0.37, h, 0.49, pick([0x127348, 0x32953d, 0x6da92c]), 1, 0, rand());
        if (rand() < 0.1) flower(px, y + h, pz, between(0.18, 0.35));
      } else if (rand() < (Math.abs(x) > 4 || z > 10 ? 0.065 : 0.024) && z > 1) {
        flower(px, y, pz, between(0.058, 0.11) * (1 + s * 1.12));
      } else if (rand() < 0.42) {
        const h = between(0.05, 0.16) * (1 + s * 0.64);
        foliage.box(px, y + h / 2, pz, 0.036, h, 0.035,
          pick([0x93c340, 0xc4e960, 0xaeed4a, 0x5c9b32]), 1.16 * shade, between(-0.55, 0.55));
      }
    }
  }

  let prevX = 0, prevY = 0, prevZ = 0;
  for (let i = 0; i < 12; i++) {
    const z = 4.63 + i * (0.46 + i * 0.046), x = trail(z) - radius(z) - 0.33, y = hill(x, z);
    const h = 0.25 + 0.036 * i, w = 0.066 + i * 0.008, py = y + h * 0.74;
    fence.box(x, y + h / 2, z, w, h, w, 0xfff7d9, 1.13);
    if (i) {
      const dist = Math.hypot(x - prevX, py - prevY, z - prevZ), angle = Math.atan2(x - prevX, z - prevZ);
      for (const offset of [0, h * 0.4])
        fence.box((x + prevX) / 2, (py + prevY) / 2 - offset, (z + prevZ) / 2, w * 0.6, w * 0.76, dist, 0xffebca, 1.1, 0, angle);
    }
    prevX = x; prevY = py; prevZ = z;
  }

  // Low bands of mist sit behind the islet, but in front of the mountain faces.
  for (let i = 0; i < 58; i++) {
    const mx = between(-12, 12), mz = between(-8.95, -8.1);
    mist.box(mx, water + between(0.04, 0.51), mz, between(0.5, 4), between(0.03, 0.1), 0.05, 0xfff2ef);
    const u = between(-8, 8), v = between(5, 10);
    if (Math.abs(u - trail(v)) > radius(v) + 0.2) {
      const y = hill(u, v) + between(0.12, 0.34);
      dew.box(u, y, v, 0.08, 0.021, 0.02, 0xfffcde);
      dew.box(u, y, v, 0.021, 0.13, 0.02, 0xf4fcff);
    }
    const vz = between(-8.6, 2.4), vx = between(-1, 1) * between(0.08, 1.65);
    ripples.box(vx, water + 0.012, vz, between(0.04, 0.46), 0.012, between(0.035, 0.12), 0xffefac);
  }

  return {
    field, fence, foliage, distance, clouds, ocean, gulls, mist, dew, ripples, foam,
    offsets: [field.pack(worldBucket), foliage.pack(worldBucket), distance.pack(worldBucket), clouds.pack(cloudBucket, 32)],
  };
}

export function createTerrain(scene: THREE.Scene) {
  const data = terrain ??= landscape();
  const solid = new THREE.MeshLambertMaterial(), seaPaint = solid.clone();
  const open = boxGeo(23), flat = boxGeo(20);
  const [veil, drops, reflection] = [data.mist, data.dew, data.ripples].map(batch => {
    const mesh = batch.build(new THREE.MeshBasicMaterial({transparent: true, depthWrite: false, fog: false}), flat);
    scene.add(mesh);
    return mesh;
  });
  const ridges = data.distance.build(solid, open), bank = data.clouds.build(solid, open);
  const sea = data.ocean.build(seaPaint, flat), glints = data.foam.build(new THREE.MeshBasicMaterial(), flat);
  const meadow = data.field.build(solid, open), leaves = data.foliage.build(solid, boxGeo(55));
  const posts = data.fence.build(solid, boxGeo(63)), birds = data.gulls.build(solid, open);
  meadow.receiveShadow = leaves.receiveShadow = posts.receiveShadow = posts.castShadow = true;
  scene.add(ridges, bank, sea, glints, meadow, leaves, posts, birds);

  const eveningGlow = new THREE.Color(0xff7770), morningGlow = new THREE.Color(0xffbbc8), glint = new THREE.Color();
  const reflections = [0xffffff, 0xffbb74, 0x699ccc, 0xffefb6, 0x7790cd].map(c => new THREE.Color(c));
  const cullable = [meadow, leaves, ridges];

  function update(time: number, theme: number, aspect: number, blend: number, night: number, morning: number, sunset: number) {
    // Keep the clouds framing the title in portrait, where only a sliver of water is visible.
    const span = Math.min(1.52, aspect * 0.61), height = 0.53 + Math.min(1, span) * 0.47;
    bank.scale.set(span, height, height);
    bank.position.x = span * 0.34 * Math.sin(time * 0.08);
    birds.scale.setScalar(height * (1 - night));
    birds.position.set(span * (5.82 + 0.55 * Math.cos(time * 0.19)), 0.5 + 0.1 * Math.sin(time * 0.74), -12);
    birds.rotation.z = 0.13 * Math.cos(time * 0.77);
    veil.visible = drops.visible = morning > 0.002;
    if (veil.visible) {
      veil.material.opacity = 0.26 * morning;
      veil.position.x = 0.45 * Math.sin(time * 0.12);
      drops.material.opacity = (0.55 + 0.16 * Math.sin(time * 1.77)) * morning;
    }
    seaPaint.emissive.copy(eveningGlow).multiplyScalar(0.18 * sunset).lerp(morningGlow, 0.15 * morning);
    reflection.visible = morning + sunset > 0.002;
    reflection.position.x = 0.06 * Math.sin(time * 1.14);
    reflection.material.opacity = (0.5 * morning + 0.87 * sunset) * (0.94 + 0.06 * Math.sin(time * 2.6));
    glints.position.x = 0.085 * Math.sin(time * 0.8);
    glint.lerp(reflections[theme], blend);
    glints.material.color.copy(glint).multiplyScalar(0.91 + 0.12 * Math.sin(time * 2.4));
  }
  function fit(aspect: number) {
    const slot = Math.min(31, Math.floor(aspect * 10)) + 1;
    cullable.forEach((mesh, i) => {mesh.count = data.offsets[i][slot];});
    const cloudLimit = (5 * aspect + 0.55) / Math.min(1.52, aspect * 0.61);
    bank.count = data.offsets[3][Math.min(31, Math.floor(cloudLimit * 2)) + 1];
  }
  return Object.assign(update, {fit});
}

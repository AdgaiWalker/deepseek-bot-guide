import * as THREE from 'three';

const land = -1.45;
const water = -3.56;
const {smoothstep, lerp} = THREE.MathUtils;

function coast(x: number) {
  const rise = x < 0 ? smoothstep(-x, 0, 3.3) : smoothstep(x, 3.6, 9.2);
  return 4.35 - 5.05 * rise + 0.22 * Math.sin(3.3 * x);
}

function hill(x: number, z: number) {
  // Keep the ridge flat under the traveler and the two wind turbines.
  const roll = smoothstep(Math.abs(x), 3.6, 10) * smoothstep(z, 0.5, 8);
  const height =
    roll * (0.6 + 0.28 * Math.sin(x * 1.4 + z * 0.7) + 0.22 * Math.sin(z));
  return land + Math.round(height * 14) / 14;
}

// Stand inland of the coast, behind the bend in the fence. On narrow
// screens the bend comes closer, so move the foot further up the ridge.
export function signpostFoot(aspect: number) {
  const x = -Math.min(1.97, 1.35 * aspect + 0.17);
  const z = Math.max(coast(x) + 0.42, 4.1, 3.26 - x);
  return new THREE.Vector3(x, hill(x, z), z);
}

// Intersect the same stepped ridge that the terrain builder uses. Taps in
// the sky land along its far edge, beyond the reach of the foreground UI.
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

function trail(z: number) {
  return (
    -1.2 + 1.35 * Math.cos((z - 3.8) * 0.38) + 0.4 * Math.sin((z - 3.8) * 0.6)
  );
}

function radius(z: number) {
  return 0.19 + Math.max(0, z - 4) * 0.082;
}

// A batch shares one cube geometry, material and draw call, even for individual grass blades.
function blocks() {
  const matrices: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];
  const transform = new THREE.Object3D();
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tint: number,
    brightness = 1,
    tilt = 0,
    yaw = 0,
  ) {
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.set(0, yaw, tilt);
    transform.updateMatrix();
    matrices.push(transform.matrix.clone());
    colors.push(new THREE.Color(tint).multiplyScalar(brightness));
  }
  function build<T extends THREE.Material>(material: T) {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      material,
      matrices.length,
    );
    matrices.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, colors[i]);
    });
    return mesh;
  }
  return {box, build};
}

export function createTerrain(scene: THREE.Scene) {
  // Seeded so a return to the home page always finds the same landscape.
  let seed = 1357;
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const between = (a: number, b: number) => lerp(a, b, rand());
  const pick = (colors: number[]) => colors[Math.floor(rand() * colors.length)];
  const solid = new THREE.MeshLambertMaterial();
  const field = blocks();
  const foliage = blocks();
  const fence = blocks();
  const distance = blocks();
  const clouds = blocks();
  const ocean = blocks();
  const foam = blocks();
  const gulls = blocks();

  for (const [x, y, size] of [
    [0, 0, 1],
    [-0.59, -0.4, 0.7],
    [-0.13, -0.64, 0.49],
  ]) {
    for (const side of [-1, 1]) {
      for (let i = side < 0 ? 0 : 1; i < 4; i++) {
        const height = (i * 0.043 - i * i * 0.007) * size;
        gulls.box(
          x + side * i * 0.054 * size,
          y + height,
          i * 0.01,
          0.063 * size,
          0.038 * size,
          0.045,
          0x132854,
        );
      }
    }
  }

  // Long cloud banks broken up into terraces with sunlit tops and blue undersides.
  function cumulus(
    x: number,
    bottom: number,
    width: number,
    height: number,
    depth: number,
  ) {
    const n = Math.ceil(width / 0.21);
    for (let i = -n; i <= n; i++) {
      const fraction = i / n;
      const roof = height * Math.sqrt(1 - fraction ** 2);
      const base = bottom + between(-0.06, 0.06);
      const top = base + roof + between(0.06, 0.23);
      const z = depth + Math.round((roof + rand() * 0.34) * 5) / 5;
      const px = x + width * fraction;
      const y = (base + 0.258 * z) / 0.966;
      const h = (top - base) / 0.966;
      const d = (1.12 * width) / n;
      clouds.box(px, y + h / 2, z, d, h, 0.5, 0xfff9f6, between(1.57, 1.74));
      clouds.box(
        px,
        y + h * 0.265,
        z + 0.22,
        d,
        h * 0.55,
        0.28,
        0xced9ff,
        1.19,
      );
    }
  }
  for (const side of [-1, 1]) {
    const summit = side < 0 ? 3.18 : 2.8;
    cumulus(side * 9.6, -0.15, 5.7, 1.45, -22);
    cumulus(side * 8.6, 0.34, 2.45, summit * 0.74, -20);
    cumulus(side * 7.35, 0.21, 1.52, summit * 0.63, -19);
    cumulus(side * 8.2, 0.95, 1.4, summit - 1.03, -18);
    for (let i = 0; i < 20; i++) {
      const x = between(3.3, 12);
      const scale = smoothstep(x, 3.25, 8);
      cumulus(
        side * x,
        -0.36 + rand() * scale * 1.9,
        between(0.32, 0.6 + scale),
        between(0.1, 0.3 + scale),
        between(-17, -14),
      );
    }
    for (let i = 0; i < 26; i++) {
      const x = between(0, 14);
      const h = x < 5 ? between(-0.78, -0.22) : between(-0.73, 3.8);
      const belowFlock = side > 0 && x > 5 && x < 7.5 && h > 2.5;
      const y = ((belowFlock ? h - 2.2 : h) - 5.16) / 0.966;
      const length = between(0.15, 1.1);
      clouds.box(
        side * x,
        y,
        -20,
        length,
        between(0.024, 0.058),
        0.13,
        0xc6efff,
        1.3,
      );
      clouds.box(
        side * (x + length * 0.34),
        y + 0.04,
        -20.1,
        length * 0.48,
        0.055,
        0.13,
        0xe2faff,
        1.42,
      );
    }
  }

  // Paler remote ridges behind darker outcrops give depth in an orthographic view.
  for (let row = 0; row < 3; row++) {
    const z = -13 + row * 2.25;
    for (let i = -90; i <= 90; i++) {
      const x = i * 0.18;
      const edge = smoothstep(Math.abs(x), 0, 6);
      const h =
        0.18 +
        Math.abs(Math.sin(x * 1.2 + row)) * 0.16 +
        edge *
          (0.22 + 0.21 * Math.cos(x * 1.6 - row) + 0.08 * Math.sin(x * 3)) +
        rand() * 0.08;
      const y = (-1.24 - row * 0.17 + z * 0.258 + h) / 0.966;
      distance.box(
        x,
        y - 0.65,
        z,
        0.185,
        1.3,
        0.24,
        [0x8cddff, 0x58b7f4, 0x398dd8][row],
        between(1, 1.1),
      );
    }
  }

  for (let i = 0; i < 62; i++) {
    const z = -8.68 + i * 0.25;
    ocean.box(
      0,
      water - 0.16,
      z,
      36,
      0.32,
      0.25,
      [0x1995de, 0x11afe9, 0x21c9dd, 0x5addea][Math.floor(i / 16)],
      between(0.92, 1.07),
    );
    for (let j = 0; j < 6; j++) {
      const x = j < 2 ? 1.1 + between(-1, 1) * rand() : between(-9, 9);
      foam.box(
        x,
        water + 0.008,
        z + rand() * 0.21,
        between(0.04, 0.36),
        0.01,
        between(0.02, 0.07),
        j < 2 ? 0xffffff : 0x8bebff,
        between(0.56, 1.22),
      );
    }
  }
  function island(x: number, z: number, w: number, h: number) {
    for (let u = -w; u <= w; u += 0.16) {
      const curve = Math.sqrt(1 - (u / w) ** 2);
      const height =
        0.05 + h * curve * (0.8 + 0.18 * Math.cos(u * 5) + 0.16 * rand());
      const depth = 0.14 + curve * 0.84 + rand() * 0.16;
      const y = water + height;
      distance.box(
        x + u,
        water + 0.01,
        z,
        0.165,
        0.016,
        depth + 0.38,
        0xc3faff,
      );
      distance.box(
        x + u,
        water + height / 2,
        z,
        0.165,
        height,
        depth,
        0x93abb4,
      );
      distance.box(x + u, y, z, 0.17, 0.08, depth, 0x6ab994);
      if (rand() > 0.3) {
        distance.box(
          x + u,
          y + 0.06,
          z,
          0.17,
          between(0.12, 0.24),
          0.24,
          0x22848c,
        );
      }
    }
  }
  island(-6.3, -5.9, 2.75, 0.45);
  island(-1.18, -5.6, 0.54, 0.13);
  island(8.36, -3.4, 2.1, 0.4);

  function flower(x: number, y: number, z: number, size: number) {
    const hue = pick([0xff5033, 0xffe12b, 0xffffff, 0xffffff]);
    const stem = size * between(1.3, 2.55);
    foliage.box(x, y + stem / 2, z, size * 0.14, stem, size * 0.14, 0x569124);
    const angle = between(-0.45, 0.45);
    foliage.box(
      x,
      y + stem,
      z,
      size,
      size * 0.47,
      size * 0.48,
      hue,
      1.26,
      angle,
    );
    foliage.box(
      x,
      y + stem,
      z,
      size * 0.47,
      size,
      size * 0.47,
      hue,
      1.26,
      angle,
    );
    foliage.box(
      x,
      y + stem + 0.01,
      z + size * 0.22,
      size * 0.39,
      size * 0.39,
      size * 0.18,
      0xffaf00,
      1.4,
      angle,
    );
  }

  for (let i = -62; i <= 62; i++) {
    const x = i * 0.24;
    for (let j = -6; j < 54; j++) {
      const z = j * 0.32;
      if (z < coast(x)) continue;
      const y = hill(x, z);
      const onPath =
        z > 3.8 && Math.abs(x - trail(z)) < radius(z) + between(-0.12, 0.12);
      const patch =
        Math.sin(x * 1.6 + z) * 0.5 + Math.cos(z * 1.7 - 0.5 * x) * 0.5;
      const tint = onPath
        ? 0xffcf88
        : patch < -0.2
          ? 0x6db542
          : patch < 0.6
            ? 0x8acc43
            : 0x9fd948;
      const shade = 1 - 0.45 * smoothstep(z, 8, 16);
      field.box(
        x,
        y - 0.8,
        z,
        0.24,
        1.6,
        0.32,
        tint,
        between(0.92, 1.05) * shade,
      );
      if (onPath) {
        if (rand() < 0.36) {
          field.box(
            x,
            y + 0.009,
            z,
            between(0.05, 0.21),
            0.018,
            0.1,
            pick([0xe5a15d, 0xffedb0]),
            shade,
          );
        }
        continue;
      }

      if (Math.abs(x) > 11 || z > 15.6) continue;
      const px = x + between(-0.11, 0.11);
      const pz = z + between(-0.15, 0.15);
      const s = smoothstep(z, 2, 15);
      const inCorner = Math.abs(x) + z * 0.35 > 11.45;
      if (inCorner && rand() < 0.55) {
        const h = between(0.14, 0.62);
        foliage.box(
          px,
          y + h / 2,
          pz,
          0.37,
          h,
          0.49,
          pick([0x127348, 0x32953d, 0x6da92c]),
          1,
          0,
          rand(),
        );
        if (rand() < 0.1) flower(px, y + h, pz, between(0.18, 0.35));
      } else if (
        rand() < (Math.abs(x) > 4 || z > 10 ? 0.065 : 0.024) &&
        z > 1
      ) {
        flower(px, y, pz, between(0.058, 0.11) * (1 + s * 1.12));
      } else if (rand() < 0.42) {
        const h = between(0.05, 0.16) * (1 + s * 0.64);
        const tint = pick([0x93c340, 0xc4e960, 0xaeed4a, 0x5c9b32]);
        foliage.box(
          px,
          y + h / 2,
          pz,
          0.036,
          h,
          0.035,
          tint,
          1.16 * shade,
          between(-0.55, 0.55),
        );
      }
    }
  }

  let prev = new THREE.Vector3();
  for (let i = 0; i < 12; i++) {
    const z = 4.63 + i * (0.46 + i * 0.046);
    const x = trail(z) - radius(z) - 0.33;
    const y = hill(x, z);
    const h = 0.25 + 0.036 * i;
    const w = 0.066 + i * 0.008;
    fence.box(x, y + h / 2, z, w, h, w, 0xfff7d9, 1.13);
    const pos = new THREE.Vector3(x, y + h * 0.74, z);
    if (i) {
      const mid = pos.clone().lerp(prev, 0.5);
      const angle = Math.atan2(x - prev.x, z - prev.z);
      for (const offset of [0, h * 0.4]) {
        fence.box(
          mid.x,
          mid.y - offset,
          mid.z,
          w * 0.6,
          w * 0.76,
          pos.distanceTo(prev),
          0xffebca,
          1.1,
          0,
          angle,
        );
      }
    }
    prev = pos;
  }

  const meadow = field.build(solid);
  const posts = fence.build(solid);
  const leaves = foliage.build(solid);
  meadow.receiveShadow = leaves.receiveShadow = posts.receiveShadow = true;
  posts.castShadow = true;
  const bank = clouds.build(solid);
  const sea = ocean.build(solid);
  const birds = gulls.build(solid);
  const glints = foam.build(new THREE.MeshBasicMaterial());
  scene.add(
    distance.build(solid),
    bank,
    sea,
    glints,
    meadow,
    leaves,
    posts,
    birds,
  );

  const reflections = [0xffffff, 0xffbb74, 0x699ccc];
  return (time: number, theme: number, aspect = 16 / 9) => {
    // Keep the clouds framing the title in portrait, where only a sliver of water is visible.
    const span = Math.min(1.52, aspect * 0.61);
    const height = 0.53 + Math.min(1, span) * 0.47;
    bank.scale.set(span, height, height);
    bank.position.x = span * 0.34 * Math.sin(time * 0.08);
    birds.scale.setScalar(height);
    birds.position.set(
      span * (5.82 + 0.55 * Math.cos(time * 0.19)),
      0.5 + 0.1 * Math.sin(time * 0.74),
      -12,
    );
    birds.rotation.z = 0.13 * Math.cos(time * 0.77);
    glints.position.x = 0.085 * Math.sin(time * 0.8);
    glints.material.color
      .setHex(reflections[theme])
      .multiplyScalar(0.91 + 0.12 * Math.sin(time * 2.4));
  };
}

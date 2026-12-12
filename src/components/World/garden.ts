import * as THREE from 'three';

const capacity = 12;
const flight = 0.56;
const impact = 0.055;
const {smoothstep, lerp} = THREE.MathUtils;

type Seed = {
  from: THREE.Vector3;
  to: THREE.Vector3;
  theme: number;
  start: number;
  height: number;
  arc: number;
  tilt: number;
  arrival?: boolean;
};

export function createGarden(scene: THREE.Scene) {
  const seeds: Seed[] = [];
  const cube = new THREE.BoxGeometry();
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const tint = new THREE.Color();

  function batch(material: THREE.Material, perSeed: number) {
    const mesh = new THREE.InstancedMesh(cube, material, capacity * perSeed);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  }

  const plants = batch(new THREE.MeshLambertMaterial(), 12);
  plants.castShadow = true;
  const light = batch(new THREE.MeshBasicMaterial(), 25);
  const fireflies = batch(
    new THREE.MeshBasicMaterial({transparent: true, depthWrite: false}),
    3,
  );

  function upload(mesh: THREE.InstancedMesh) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function block(
    mesh: THREE.InstancedMesh,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0,
  ) {
    matrix.makeRotationZ(angle).scale(scale.set(w, h, d));
    mesh.setMatrixAt(mesh.count, matrix.setPosition(x, y, z));
    mesh.setColorAt(mesh.count++, tint.setHex(color));
  }

  // Stepped four-point silhouette, like the two stars beside the title.
  function star(x: number, y: number, z: number, size: number, night = false) {
    const rim = night ? 0x41b7ff : 0xff9214;
    const body = night ? 0x85ffff : 0xffe332;
    block(light, rim, x, y, z, size, size * 0.25, size * 0.18);
    block(light, rim, x, y, z, size * 0.25, size, size * 0.19);
    block(light, rim, x, y, z, size * 0.55, size * 0.55, size * 0.2);
    block(
      light,
      body,
      x,
      y,
      z + size * 0.1,
      size * 0.89,
      size * 0.15,
      size * 0.08,
    );
    block(
      light,
      body,
      x,
      y,
      z + size * 0.1,
      size * 0.15,
      size * 0.89,
      size * 0.09,
    );
    block(
      light,
      body,
      x,
      y,
      z + size * 0.1,
      size * 0.42,
      size * 0.42,
      size * 0.1,
    );
    block(
      light,
      0xfffbe1,
      x,
      y,
      z + size * 0.16,
      size * 0.24,
      size * 0.24,
      size * 0.08,
    );
  }

  function shoot(seed: Seed, age: number) {
    const {from, to, arc} = seed;
    const t = Math.min(1, age / (seed.arrival ? 0.92 : flight));
    // All the specks sample the same parabola at successively earlier times.
    for (let i = 0; i <= 18; i++) {
      const p = t - i * 0.023;
      if (p < 0) break;
      const x = lerp(from.x, to.x, p);
      const y = lerp(from.y, to.y + 0.21, p) + arc * 4 * p * (1 - p);
      const z = lerp(from.z, to.z, p);
      if (!i) {
        star(x, y, z, t === 1 ? 0.51 : 0.39);
      } else {
        const size = 0.12 * (1 - i / 21);
        const drift = Math.sin(i * 2.7) * i * 0.007;
        block(
          light,
          i % 3 ? 0xffdb36 : 0xffffd0,
          x + drift,
          y - drift,
          z,
          size,
          size,
          size,
        );
      }
    }
  }

  function burst(seed: Seed, age: number) {
    const t = age / 0.45;
    const reach = 1 - (1 - t) ** 3;
    for (let i = 0; i < 13; i++) {
      const angle = (i * 2 * Math.PI) / 13 + seed.tilt;
      const radius = (i % 2 ? 0.35 : 0.6) * reach;
      const size = (1 - t) * (i % 3 ? 0.08 : 0.12);
      block(
        light,
        i % 2 ? 0xffda3e : 0xffffca,
        seed.to.x + radius * Math.cos(angle),
        seed.to.y + 0.21 + radius * Math.sin(angle) + 1.6 * t * (1 - t),
        seed.to.z + Math.sin(i * 4) * radius,
        size,
        size,
        size,
        angle + t,
      );
    }
  }

  function flower(seed: Seed, age: number) {
    const {x, y, z} = seed.to;
    const growth = smoothstep(age, 0, 0.26);
    const h = seed.height * growth;
    block(plants, 0x22844a, x, y + h / 2, z, 0.048, h, 0.048);
    for (let side = -1; side <= 1; side += 2) {
      const dy = h * (0.42 + side * 0.09);
      block(
        plants,
        side < 0 ? 0x3cb456 : 0x259540,
        x + side * 0.093 * growth,
        y + dy,
        z,
        0.21 * growth,
        0.08 * growth,
        0.095 * growth,
        side * 0.49,
      );
    }
    if (age <= 0.12) return;
    const t = Math.min(1, (age - 0.12) / 0.44);
    const size = 1 - (1 - t) ** 3 * Math.cos(8 * t);
    if (seed.theme === 2) {
      star(x, y + h, z, 0.48 * size, true);
      return;
    }
    const pink = seed.theme === 1;
    const petals = pink ? 6 : 8;
    for (let i = 0; i < petals; i++) {
      const angle = (i * 2 * Math.PI) / petals + seed.tilt;
      const color = pink
        ? i % 2
          ? 0xff797f
          : 0xff4961
        : i % 2
          ? 0xffda0e
          : 0xffb000;
      block(
        plants,
        color,
        x + 0.13 * size * Math.cos(angle),
        y + h + 0.13 * size * Math.sin(angle),
        z,
        0.15 * size,
        (pink ? 0.15 : 0.104) * size,
        0.09 * size,
        angle,
      );
    }
    block(
      plants,
      pink ? 0xffda3f : 0x783d29,
      x,
      y + h,
      z + 0.052 * size,
      0.17 * size,
      0.17 * size,
      0.088 * size,
      seed.tilt,
    );
    block(
      light,
      pink ? 0xfff7b2 : 0xffab44,
      x - 0.035 * size,
      y + h + 0.034 * size,
      z + 0.1 * size,
      0.047 * size,
      0.047 * size,
      0.013 * size,
      seed.tilt,
    );
  }

  let animating = false;
  function arrive(tip: THREE.Vector3, width: number) {
    const from = tip.clone();
    from.x = width * 0.52;
    from.y += 4.8;
    seeds.push({
      from,
      to: tip,
      start: 0,
      theme: 0,
      height: 0,
      arc: 0.9,
      tilt: 0,
      arrival: true,
    });
    animating = true;
  }
  function plant(
    from: THREE.Vector3,
    to: THREE.Vector3,
    theme: number,
    time: number,
  ) {
    if (seeds.length === capacity) seeds.shift();
    seeds.push({
      from: from.clone(),
      to: to.clone(),
      start: time,
      theme,
      height: 0.46 + Math.random() * 0.1,
      arc: 0.8 + Math.min(0.52, from.distanceTo(to) * 0.05),
      tilt: Math.random() * 0.5 - 0.25,
    });
    animating = true;
  }

  function update(time: number, reduced: boolean, night: number) {
    // Little lights rise out of the flowers that the visitor planted.
    fireflies.visible = night > 0.02;
    if (fireflies.visible) {
      const t = reduced ? 0 : time;
      fireflies.count = 0;
      fireflies.material.opacity = night;
      for (const seed of seeds) {
        if (seed.arrival || time - seed.start < 1) continue;
        const {x, y, z} = seed.to;
        for (let i = 0; i < 3; i++) {
          const a = x + 2.1 * i + t;
          const size = 0.032 + Math.sin(2.7 * a) * 0.018;
          block(
            fireflies,
            i === 1 ? 0xbfffc8 : 0xfff09f,
            x + Math.cos(a) * 0.46,
            y + 0.86 + 0.28 * Math.sin(a * 1.4),
            z + Math.sin(a) * 0.5,
            size,
            size,
            size,
          );
        }
      }
      upload(fireflies);
    }
    if (!animating) return;
    animating = false;
    plants.count = light.count = 0;
    for (let i = 0; i < seeds.length; i++) {
      const seed = seeds[i];
      // Don't replay a finished bloom if the motion preference changes again.
      if (reduced) seed.start = -Infinity;
      const age = Math.max(0, time - seed.start);
      const growth = age - (seed.arrival ? 0.92 : flight) - impact;
      if (growth < 0.56) animating = true;
      if (growth < 0) shoot(seed, age);
      else {
        if (growth < 0.45) burst(seed, growth);
        if (!seed.arrival) flower(seed, growth);
      }
    }
    upload(plants);
    upload(light);
  }

  return {plant, update, arrive};
}

import * as THREE from 'three';
import {block, dynamicMesh, uploadMesh} from './blocks.ts';
import {atNight, dawn, dusk, maxBlooms} from '../../domain/landscape.ts';

const capacity = maxBlooms + 1; // one extra seed for the opening trail
const flight = 0.56, impact = 0.055;
const {smoothstep, lerp} = THREE.MathUtils;

type Seed = {
  from: THREE.Vector3; to: THREE.Vector3; theme: number; start: number;
  height: number; arc: number; tilt: number; arrival?: boolean; stage: number; impacted?: boolean;
};

export function createGarden(scene: THREE.Scene) {
  const seeds: Seed[] = [];
  const cube = new THREE.BoxGeometry();
  const batch = <M extends THREE.Material>(mat: M, perSeed: number) => {
    const mesh = dynamicMesh(scene, cube, mat, capacity * perSeed);
    mesh.visible = false;
    return mesh;
  };
  const plants = batch(new THREE.MeshLambertMaterial(), 22);
  plants.castShadow = true;
  const light = batch(new THREE.MeshBasicMaterial(), 25);
  const fireflies = batch(new THREE.MeshBasicMaterial({transparent: true, depthWrite: false}), 5);

  // Crossed bars, central square, and a small white glint.
  function star(x: number, y: number, z: number, size: number, night = false) {
    const rim = night ? 0x41b7ff : 0xff9214, core = night ? 0x85ffff : 0xffe332;
    for (const [paint, dz, w, h, d] of [
      [rim, 0, 1, 0.25, 0.18], [rim, 0, 0.25, 1, 0.19], [rim, 0, 0.55, 0.55, 0.2],
      [core, 0.1, 0.89, 0.15, 0.08], [core, 0.1, 0.15, 0.89, 0.09], [core, 0.1, 0.42, 0.42, 0.1],
      [0xfffbe1, 0.16, 0.24, 0.24, 0.08],
    ]) block(light, paint, x, y, z + size * dz, size * w, size * h, size * d);
  }

  function shoot(seed: Seed, age: number) {
    const {from, to, arc} = seed;
    const t = Math.min(1, age / (seed.arrival ? 0.92 : flight));
    for (let i = 0; i <= 18; i++) {
      const p = t - i * 0.023;
      if (p < 0) break;
      const x = lerp(from.x, to.x, p), y = lerp(from.y, to.y + 0.21, p) + arc * 4 * p * (1 - p), z = lerp(from.z, to.z, p);
      if (!i) star(x, y, z, t === 1 ? 0.51 : 0.39);
      else {
        const size = 0.12 * (1 - i / 21), drift = Math.sin(i * 2.7) * i * 0.007;
        block(light, i % 3 ? 0xffdb36 : 0xffffd0, x + drift, y - drift, z, size, size, size);
      }
    }
  }

  function burst(seed: Seed, age: number) {
    const t = age / 0.45, reach = 1 - (1 - t) ** 3;
    for (let i = 0; i < 13; i++) {
      const angle = (i * 2 * Math.PI) / 13 + seed.tilt;
      const radius = (i % 2 ? 0.35 : 0.6) * reach, size = (1 - t) * (i % 3 ? 0.08 : 0.12);
      block(light, i % 2 ? 0xffda3e : 0xffffca, seed.to.x + radius * Math.cos(angle),
        seed.to.y + 0.21 + radius * Math.sin(angle) + 1.6 * t * (1 - t),
        seed.to.z + Math.sin(i * 4) * radius, size, size, size, angle + t);
    }
  }

  function flower(seed: Seed, age: number) {
    const {x, y, z} = seed.to;
    const growth = smoothstep(age, 0, 0.26), h = (seed.height + 0.09 * seed.stage) * growth;
    block(plants, 0x22844a, x, y + h / 2, z, 0.048, h, 0.048);
    for (const side of [-1, 1]) {
      block(plants, side < 0 ? 0x3cb456 : 0x259540, x + side * 0.093 * growth, y + h * (0.42 + side * 0.09), z,
        0.21 * growth, 0.08 * growth, 0.095 * growth, side * 0.49);
      if (seed.stage > 0) {
        block(plants, 0x63c451, x + side * 0.09, y + h * 0.66, z, 0.22 * growth, 0.075 * growth, 0.085, side * 0.6);
        if (seed.stage === 2) {
          const stem = h * (side === 1 ? 0.58 : 0.76);
          const bud = atNight(seed.theme) ? 0x85faff : seed.theme === dusk ? 0xff7d7c : 0xffe65d;
          block(plants, 0x308943, x + side * 0.26, y + stem / 2, z, 0.04, stem, 0.05, -side * 0.19);
          block(plants, bud, x + side * 0.3, y + stem, z, 0.19, 0.12, 0.09, side * 0.6);
          block(light, bud, x + side * 0.3, y + stem, z, 0.08, 0.2, 0.085, side * 0.6);
        }
      }
    }
    if (age <= 0.12) return;
    const t = Math.min(1, (age - 0.12) / 0.44), size = 1 - (1 - t) ** 3 * Math.cos(8 * t);
    if (atNight(seed.theme)) return star(x, y + h, z, 0.48 * size, true);
    const pink = seed.theme === dusk, petals = pink ? 6 : 8, tip = y + h;
    const colors = seed.theme === dawn ? [0xd6c4ff, 0xfef6ff] : pink ? [0xff4961, 0xff797f] : [0xffb000, 0xffda0e];
    for (let i = 0; i < petals; i++) {
      const angle = i * 2 * Math.PI / petals + seed.tilt;
      block(plants, colors[i % 2], x + 0.13 * size * Math.cos(angle), tip + 0.13 * size * Math.sin(angle), z,
        0.15 * size, (pink ? 0.15 : 0.104) * size, 0.09 * size, angle);
    }
    block(plants, pink ? 0xffda3f : 0x783d29, x, tip, z + 0.052 * size, 0.17 * size, 0.17 * size, 0.088 * size, seed.tilt);
    block(light, pink ? 0xfff7b2 : 0xffab44, x - 0.035 * size, tip + 0.034 * size, z + 0.1 * size,
      0.047 * size, 0.047 * size, 0.013 * size, seed.tilt);
  }

  let animating = false, staticFlies = -1;
  function arrive(tip: THREE.Vector3, width: number) {
    const from = tip.clone();
    from.x = width * 0.52;
    from.y += 4.8;
    seeds.unshift({from, to: tip, start: 0, theme: 0, height: 0, arc: 0.9, tilt: 0, arrival: true, stage: 0});
    animating = true;
    staticFlies = -1;
  }
  function plant(from: THREE.Vector3, to: THREE.Vector3, theme: number, time: number, index: number, stage: number) {
    seeds[index + (seeds[0]?.arrival ? 1 : 0)] = {
      from: from.clone(), to: to.clone(), start: time, theme, stage,
      height: 0.46 + (index % 4) * 0.03,
      arc: 0.8 + Math.min(0.52, from.distanceTo(to) * 0.05),
      tilt: Math.sin(index * 2.4) * 0.24,
    };
    animating = true;
    staticFlies = -1;
  }

  function update(time: number, reduced: boolean, night: number) {
    fireflies.visible = night > 0.02;
    if (fireflies.visible) {
      fireflies.material.opacity = night;
      if (!reduced || staticFlies !== seeds.length) {
        staticFlies = reduced ? seeds.length : -1;
        const t = reduced ? 0 : time;
        fireflies.count = 0;
        for (let i = 0; i < 16; i++) {
          const phase = i * 5.87 + t, size = 0.012 + 0.019 * (1 + Math.sin(phase * 1.3));
          block(fireflies, i % 3 ? 0xffed9f : 0xafffe1,
            Math.sin(i * 1.5) * 7.2 + Math.cos(phase * 0.6) * 0.36,
            -0.64 + Math.cos(i * 7.1 + t * 0.62) * 0.46, 5 + i % 6, size, size, size);
        }
        for (const seed of seeds) {
          if (seed.arrival || time - seed.start < 1) continue;
          const {x, y, z} = seed.to;
          for (let i = 0; i < 3; i++) {
            const a = x + 2.1 * i + t, size = 0.032 + Math.sin(2.7 * a) * 0.018;
            block(fireflies, i === 1 ? 0xbfffc8 : 0xfff09f, x + Math.cos(a) * 0.46,
              y + 0.86 + 0.28 * Math.sin(a * 1.4), z + Math.sin(a) * 0.5, size, size, size);
          }
        }
        uploadMesh(fireflies, true);
      }
    }
    if (!animating) return false;
    const prevPlants = plants.count;
    animating = false;
    plants.count = light.count = 0;
    let blooming = false;
    for (const seed of seeds) {
      // Don't replay a finished bloom if the motion preference changes again.
      if (reduced) seed.start = -Infinity;
      const dur = seed.arrival ? 0.92 : flight;
      const age = Math.max(0, time - seed.start);
      const growth = age - dur - impact;
      // Preserve one visible impact frame even if a slow-GPU dt step crosses the 55 ms hitstop window.
      const missedImpact = !reduced && !seed.arrival && !seed.impacted && seed.start > -Infinity
        && growth >= 0 && growth < 0.12;
      if (growth < 0.56 || missedImpact) animating = true;
      if (growth < 0 || missedImpact) {
        if (age >= dur) seed.impacted = true;
        shoot(seed, missedImpact ? dur : age);
      } else {
        seed.impacted = true;
        if (growth < 0.45) burst(seed, growth);
        if (!seed.arrival) {
          flower(seed, growth);
          if (seed.start > -Infinity) blooming = true;
        }
      }
    }
    uploadMesh(plants, true);
    uploadMesh(light, true);
    return blooming || plants.count !== prevPlants;
  }

  return {
    plant, update, arrive,
    clear() {seeds.length = 0; animating = true; staticFlies = -1;},
  };
}

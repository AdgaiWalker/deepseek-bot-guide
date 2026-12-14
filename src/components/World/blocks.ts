import * as THREE from 'three';

export type Block = [
  color: number, x: number, y: number, z: number, width: number, height: number, depth: number, angle?: number,
];

// Cache sliced face buffers per 6-bit mask (+x:1,-x:2,+y:4,-y:8,+z:16,-z:32) so repeat mounts stay O(1).
const faceCache = new Map<number, [Float32Array, Float32Array, Uint16Array]>();
let unitBox: THREE.BoxGeometry | undefined;

export function boxGeo(mask = 63) {
  if (mask === 63) return new THREE.BoxGeometry();
  let cached = faceCache.get(mask);
  if (!cached) {
    const base = unitBox ??= new THREE.BoxGeometry();
    const sp = base.attributes.position.array, sn = base.attributes.normal.array, si = base.index!.array;
    const faces = [0, 1, 2, 3, 4, 5].filter(g => mask & (1 << g));
    const pos = new Float32Array(faces.length * 12), norm = new Float32Array(faces.length * 12);
    const idx = new Uint16Array(faces.length * 6);
    faces.forEach((g, f) => {
      pos.set(sp.subarray(g * 12, g * 12 + 12), f * 12);
      norm.set(sn.subarray(g * 12, g * 12 + 12), f * 12);
      const shift = f * 4 - g * 4;
      for (let k = 0; k < 6; k++) idx[f * 6 + k] = si[g * 6 + k] + shift;
    });
    faceCache.set(mask, cached = [pos, norm, idx]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(cached[0], 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(cached[1], 3));
  geo.setIndex(new THREE.BufferAttribute(cached[2], 1));
  return geo;
}

// Cache CSS custom property writes on a container to avoid redundant style recalcs.
export function cssVars(el: HTMLElement) {
  const seen = new Map<string, string>();
  return (name: string, value: string) => {
    if (seen.get(name) === value) return;
    seen.set(name, value);
    el.style.setProperty(name, value);
  };
}

// Shared dynamic InstancedMesh factory and upload helper for particles and sky sprites.
export function dynamicMesh<M extends THREE.Material>(
  parent: THREE.Object3D, geo: THREE.BufferGeometry, material: M, capacity: number,
) {
  const mesh = new THREE.InstancedMesh(geo, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  parent.add(mesh);
  return mesh;
}

export function uploadMesh(mesh: THREE.InstancedMesh, toggleVisibility = false) {
  if (toggleVisibility) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// Static voxel layers keep immutable, tightly packed CPU buffers; each mount gets fresh GPU state.
export function layer(capacity = 64) {
  if (!Number.isSafeInteger(capacity) || capacity <= 0) throw RangeError('方块容量必须为正整数');
  const color = new THREE.Color();
  let matrices = new Float32Array(capacity * 16), colors = new Float32Array(capacity * 3);
  let size = 0;

  function box(x: number, y: number, z: number, w: number, h: number, d: number,
    tint: number, brightness = 1, tilt = 0, yaw = 0) {
    if (size === capacity) {
      capacity *= 2;
      const next = new Float32Array(capacity * 16), palette = new Float32Array(capacity * 3);
      next.set(matrices);
      palette.set(colors);
      matrices = next;
      colors = palette;
    }
    const o = size * 16;
    if (tilt || yaw) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cz = Math.cos(tilt), sz = Math.sin(tilt);
      matrices[o] = cy * cz * w;
      matrices[o + 1] = sz * w;
      matrices[o + 2] = -sy * cz * w;
      matrices[o + 4] = -cy * sz * h;
      matrices[o + 5] = cz * h;
      matrices[o + 6] = sy * sz * h;
      matrices[o + 8] = sy * d;
      matrices[o + 10] = cy * d;
    } else {
      matrices[o] = w;
      matrices[o + 5] = h;
      matrices[o + 10] = d;
    }
    matrices[o + 12] = x;
    matrices[o + 13] = y;
    matrices[o + 14] = z;
    matrices[o + 15] = 1;
    color.setHex(tint).multiplyScalar(brightness).toArray(colors, size * 3);
    size++;
  }

  // Bucket instances by visibility band in O(N), reversing order inside each bucket for front-to-back early-Z.
  function pack(bucketOf: (m: Float32Array, o: number) => number, buckets = 33) {
    const counts = new Uint32Array(buckets), ids = new Uint8Array(size);
    for (let i = 0; i < size; i++) counts[ids[i] = bucketOf(matrices, i * 16)]++;
    const offsets = new Uint32Array(buckets + 1);
    for (let b = 0; b < buckets; b++) offsets[b + 1] = offsets[b] + counts[b];
    const cursor = offsets.slice();
    const nextM = new Float32Array(size * 16), nextC = new Float32Array(size * 3);
    for (let i = size - 1; i >= 0; i--) {
      const dst = cursor[ids[i]]++;
      nextM.set(matrices.subarray(i * 16, i * 16 + 16), dst * 16);
      nextC.set(colors.subarray(i * 3, i * 3 + 3), dst * 3);
    }
    matrices = nextM;
    colors = nextC;
    return offsets;
  }

  function build<M extends THREE.Material>(material: M, geo: THREE.BufferGeometry) {
    const mesh = new THREE.InstancedMesh(geo, material, 0);
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrices.subarray(0, size * 16), 16);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors.subarray(0, size * 3), 3);
    mesh.count = size;
    return mesh;
  }
  return {box, pack, build};
}

const rotation = new THREE.Matrix4(), scale = new THREE.Vector3(), tint = new THREE.Color();
export function block(mesh: THREE.InstancedMesh, color: number, x: number, y: number, z: number,
  w: number, h: number, d: number, angle = 0) {
  rotation.makeRotationZ(angle).scale(scale.set(w, h, d)).setPosition(x, y, z);
  mesh.setMatrixAt(mesh.count, rotation);
  mesh.setColorAt(mesh.count++, tint.setHex(color));
}

export function blocksFactory() {
  const cube = new THREE.BoxGeometry();
  const paint = new THREE.MeshLambertMaterial(), glow = new THREE.MeshBasicMaterial();
  return (parent: THREE.Object3D, pieces: Block[], lit = false) => {
    const mesh = new THREE.InstancedMesh(cube, lit ? glow : paint, pieces.length);
    mesh.count = 0;
    pieces.forEach(piece => block(mesh, ...piece));
    mesh.castShadow = mesh.receiveShadow = !lit;
    parent.add(mesh);
    return mesh;
  };
}

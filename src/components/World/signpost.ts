import * as THREE from 'three';

// One board, aligned to the native link in camera space.
export function createSignpost(camera: THREE.Camera, sign: HTMLElement) {
  const root = new THREE.Group();
  root.position.z = -6;
  camera.add(root);
  const cube = new THREE.BoxGeometry();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  type Box = [number, number, number, number, number, number, number];

  function build(parts: Box[]) {
    const material = new THREE.MeshBasicMaterial({fog: false});
    const mesh = new THREE.InstancedMesh(cube, material, parts.length);
    parts.forEach(([tint, x, y, z, w, h, d], i) => {
      mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z));
      mesh.setColorAt(i, color.setHex(tint));
    });
    root.add(mesh);
    return mesh;
  }

  const edge = 0x392540;
  const post = build([
    [edge, 0, 0, 0, 1, 1, 0.4],
    [0x85402e, 0, 0, 0.21, 0.8, 0.988, 0.1],
    [0xc5783e, -0.08, 0, 0.27, 0.54, 0.98, 0.05],
    [0xffc66c, -0.34, 0, 0.31, 0.09, 0.98, 0.04],
    [0x62313b, 0.14, -0.22, 0.31, 0.1, 0.34, 0.02],
    [0x9c502a, -0.19, 0.23, 0.31, 0.08, 0.31, 0.02],
  ]);

  const grass = build([
    [0x254233, 0, -0.012, -0.18, 1.58, 0.095, 0.11],
    [0x4c7925, 0.09, 0, -0.11, 1.22, 0.15, 0.08],
    [0x4c7925, -0.41, 0.13, 0, 0.28, 0.27, 0.1],
    [0x9dcf37, -0.44, 0.23, 0.1, 0.15, 0.39, 0.1],
    [0xc9e74c, -0.57, 0.21, 0.12, 0.14, 0.18, 0.08],
    [0x72a526, -0.25, 0.1, 0.2, 0.13, 0.21, 0.07],
    [0x72a526, 0.48, 0.1, 0.01, 0.21, 0.21, 0.11],
    [0x91c136, 0.54, 0.18, 0.12, 0.1, 0.28, 0.08],
    [0xbed844, 0.39, 0.1, 0.18, 0.11, 0.16, 0.08],
    [0xfffbdb, -0.45, 0.44, 0.19, 0.34, 0.12, 0.12],
    [0xfffbdb, -0.45, 0.44, 0.2, 0.12, 0.34, 0.11],
    [0xffaa29, -0.45, 0.44, 0.29, 0.13, 0.13, 0.1],
  ]);

  const planks: Box[] = [];
  // Interlocking strips form the stepped arrow tip. Units are fractions
  // of the plank's width and height, depth is in camera units.
  function plank(c: number, y: number, z: number, inset: number) {
    for (let i = 0; i < 5; i++) {
      const left = -0.5 + inset / 5 + (i > 3 ? 0.018 : 0);
      const right = 0.5 - i * 0.022 - inset / 5;
      planks.push([
        c,
        (left + right) / 2,
        y,
        z - i * 0.007,
        right - left,
        1 - 0.18 * (4 - i) - 2 * inset,
        0.09,
      ]);
    }
  }
  plank(edge, -0.045, 0, 0);
  plank(0x874424, -0.045, 0.08, 0.055);
  plank(edge, 0.03, 0.16, 0);
  plank(0xe88e35, 0.03, 0.23, 0.055);
  plank(0xffd64f, 0.067, 0.3, 0.105);
  planks.push(
    [0xffefab, -0.04, 0.36, 0.36, 0.82, 0.09, 0.06],
    [0xfffae3, -0.32, 0.36, 0.4, 0.22, 0.09, 0.02],
    [0xd67d33, 0.24, -0.282, 0.36, 0.21, 0.035, 0.05],
    [0xe99e4b, -0.29, -0.264, 0.36, 0.14, 0.038, 0.05],
    [edge, -0.431, 0.035, 0.36, 0.031, 0.135, 0.05],
    [0xffe7a4, -0.436, 0.06, 0.4, 0.013, 0.062, 0.05],
  );
  const board = build(planks);
  board.rotation.set(0, -0.035, 0.022);

  function resize(viewport: DOMRect) {
    const rect = sign.getBoundingClientRect();
    const unit = 10 / viewport.height;
    const x =
      (rect.left - viewport.left + (rect.width - viewport.width) / 2) * unit;
    const y = 5 - (rect.top - viewport.top + rect.height / 2) * unit;
    const h = rect.height * unit;
    board.position.set(x, y, 0);
    board.scale.set(rect.width * unit, h, 1);
    const top = y + h * 0.84;
    const foot = -3.18;
    post.position.set(x - board.scale.x * 0.045, (top + foot) / 2, -0.65);
    post.scale.set(h * 0.37, top - foot, 1);
    grass.position.set(post.position.x, foot, -0.26);
    grass.scale.setScalar(h * 0.66);
  }
  return {resize};
}

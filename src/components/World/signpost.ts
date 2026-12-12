import * as THREE from 'three';

// Match the real link hit areas. The boards live in camera space so the
// labels remain sharp and operable throughout the camera move.
export function createSignpost(camera: THREE.Camera, links: HTMLElement[]) {
  const root = new THREE.Group();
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

  const boards = links.map((_, index) => {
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
    plank(index === 0 ? 0xffd64f : 0xffcf83, 0.067, 0.3, 0.105);
    planks.push(
      [0xffefab, -0.04, 0.36, 0.36, 0.82, 0.09, 0.06],
      [0xfffae3, -0.32, 0.36, 0.4, 0.22, 0.09, 0.02],
      [0xd67d33, 0.24, -0.282, 0.36, 0.21, 0.035, 0.05],
      [0xe99e4b, -0.29, -0.264, 0.36, 0.14, 0.038, 0.05],
      [edge, -0.431, 0.035, 0.36, 0.031, 0.156, 0.05],
      [0xffe7a4, -0.436, 0.06, 0.4, 0.013, 0.062, 0.05],
    );
    const mesh = build(planks);
    mesh.rotation.z = (index % 2 ? -1 : 1) * 0.022;
    return mesh;
  });

  function resize(width: number, height: number) {
    const unit = 10 / height;
    const container = links[0]?.parentElement?.getBoundingClientRect();
    if (!container) return;
    links.forEach((link, i) => {
      const x = container.left + link.offsetLeft;
      const y = container.top + link.offsetTop;
      const {offsetWidth: w, offsetHeight: h} = link;
      boards[i].position.set(
        (x + w / 2 - width / 2) * unit,
        5 - (y + h / 2) * unit,
        0,
      );
      boards[i].scale.set(w * unit, h * unit, 1);
    });
    const first = boards[0];
    if (!first) return;
    const top = first.position.y + first.scale.y * 0.84;
    const foot = -3.4;
    post.position.set(
      first.position.x - first.scale.x * 0.12,
      (top + foot) / 2,
      -0.65,
    );
    post.scale.set(first.scale.y * 0.39, top - foot, 1);
    grass.position.set(post.position.x, foot, -0.26);
    grass.scale.setScalar(first.scale.y * 0.66);
  }

  function update(progress: number, zoom: number, focus: number) {
    root.visible = progress > 0;
    if (!root.visible) return;
    root.position.set(0, (-10 * (1 - progress) ** 3) / zoom, -6);
    root.scale.setScalar(1 / zoom);
    boards.forEach((board, i) => {
      board.material.color.setHex(i === focus ? 0xffe164 : 0xffffff);
      board.rotation.y = i === focus ? -0.13 : -0.035;
    });
  }
  return {resize, update};
}

import * as THREE from 'three';
import {signpostFoot} from './terrain';

export function createSignpost(scene: THREE.Scene, sign: HTMLElement) {
  const root = new THREE.Group();
  scene.add(root);
  const wood = new THREE.MeshLambertMaterial();
  const cube = new THREE.BoxGeometry();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  type Box = [number, number, number, number, number, number, number];

  function build(parts: Box[]) {
    const mesh = new THREE.InstancedMesh(cube, wood, parts.length);
    mesh.castShadow = mesh.receiveShadow = true;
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

  // Blades and a few stones overlap the buried end of the post.
  const grass = build([
    [0x707461, -0.27, 0.04, 0.09, 0.22, 0.11, 0.23],
    [0xc4bd90, -0.27, 0.1, 0.09, 0.17, 0.04, 0.17],
    [0x7e805d, 0.23, 0.02, 0.17, 0.16, 0.07, 0.13],
    [0xbfb883, 0.23, 0.065, 0.17, 0.13, 0.03, 0.1],
    [0x4c892b, -0.14, 0.07, 0.2, 0.075, 0.19, 0.055],
    [0x8ccf36, -0.07, 0.04, 0.21, 0.06, 0.12, 0.045],
    [0x97ce41, 0.15, 0.09, 0.23, 0.06, 0.22, 0.05],
    [0x559723, 0.31, 0.105, 0.01, 0.075, 0.23, 0.065],
    [0xa5dc4f, 0.38, 0.065, -0.02, 0.06, 0.16, 0.055],
  ]);
  const contact = new THREE.Mesh(
    new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial({
      color: 0x213212,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.005;
  root.add(contact);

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
  board.material = wood.clone();
  board.rotation.set(0, -0.035, 0.022);

  const anchor = new THREE.Vector3();
  let halfWidth = 0,
    halfHeight = 0;

  function resize(width: number, height: number) {
    halfWidth = width / 2;
    halfHeight = height / 2;
    root.position.copy(signpostFoot(width / height));

    // The responsive link supplies dimensions only. All positions originate
    // at the terrain contact point and the board is fastened to the post.
    const unit = 10 / height;
    const w = sign.offsetWidth * unit;
    const h = sign.offsetHeight * unit;
    const boardY = width <= height ? 1.48 : 1.77;
    const top = boardY + h * 0.81;
    const buried = 0.16;
    post.scale.set(0.36 * h, top + buried, 0.55 * h);
    post.position.y = (top - buried) / 2;
    board.scale.set(w, h, 0.46 * h);
    board.position.set(w * 0.045, boardY, 0.2 * h);
    grass.scale.setScalar(h);
    contact.scale.set(0.55 * h, 0.35 * h, 1);
    root.updateMatrixWorld(true);
  }

  function update(camera: THREE.Camera, night: number) {
    // Bright paint keeps the dark lettering readable in moonlight.
    board.material.color.setRGB(
      1 + 4 * night,
      1 + 1.85 * night,
      1 + 0.56 * night,
    );

    // Project the centre of the painted face, not the back of the plank.
    anchor.set(0, 0.025, 0.35).applyMatrix4(board.matrixWorld).project(camera);
    const left = ((1 + anchor.x) * halfWidth).toFixed(2);
    const top = ((1 - anchor.y) * halfHeight).toFixed(2);
    sign.style.setProperty('--face', `translate(${left}px, ${top}px)`);
  }
  return {resize, update};
}

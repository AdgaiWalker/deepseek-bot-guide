import * as THREE from 'three';

// Local sea level is y=0. X spans two units, with the lit face towards +Z.
export function createBeacon(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);
  const cube = new THREE.BoxGeometry();
  type Block = [number, number, number, number, number, number, number];
  const solid: Block[] = [];
  const lit: Block[] = [];

  // Cliff, turf, wet rocks and short bands of foam share the same shoreline.
  // Each shelf has a different setback, opening a little cove by the cottage.
  const heights = [
    0.04, 0.09, 0.17, 0.21, 0.23, 0.23, 0.23, 0.25, 0.29, 0.31, 0.31, 0.31,
    0.29, 0.23, 0.2, 0.14, 0.09, 0.04,
  ];
  heights.forEach((height, i) => {
    const x = (i - 8.5) * 0.108;
    const depth = 0.28 + height * 1.7;
    const z = i === 3 || i === 4 || i === 13 ? 0.046 : -0.015;
    solid.push(
      [0xbcffff, x, 0.009, z, 0.109, 0.018, depth + 0.13],
      [0x497594, x, 0.02, z, 0.109, 0.045, depth + 0.06],
      [
        i % 3 === 0 ? 0x7598af : 0x85adbd,
        x,
        height / 2,
        z,
        0.108,
        height,
        depth,
      ],
    );
    if (height > 0.13) {
      solid.push(
        [0x278771, x, height, z, 0.108, 0.044, depth + 0.01],
        [
          i < 10 ? 0xa1d64f : 0x85c13a,
          x,
          height + 0.026,
          z,
          0.108,
          0.033,
          depth + 0.02,
        ],
      );
    }
  });
  solid.push(
    [0xe5ffff, -0.83, 0.016, 0.36, 0.34, 0.013, 0.042],
    [0xdfffff, 0.85, 0.016, 0.33, 0.3, 0.013, 0.042],
    [0xe5ffff, 0.18, 0.014, 0.463, 0.47, 0.011, 0.027],
    [0x58809f, 0.56, 0.063, 0.358, 0.18, 0.126, 0.135],
    [0x7095ac, -0.52, 0.053, 0.352, 0.23, 0.106, 0.12],
  );

  const navy = 0x243967;
  const ivory = 0xfff6dc;
  const red = 0xf04937;
  const clay = 0xb83434;
  // The treetops lean inland in the same wind as Loop's scarf.
  function pine(x: number, base: number, z: number, size: number) {
    solid.push([0x654142, x, base + 0.09 * size, z, 0.04, 0.18 * size, 0.04]);
    for (let i = 0; i < 3; i++) {
      const w = size * (0.235 - i * 0.073);
      solid.push([
        [0x105769, 0x0c856d, 0x46aa60][i],
        x + i * 0.017,
        base + size * (0.17 + 0.11 * i),
        z,
        w,
        0.14 * size,
        w,
      ]);
    }
  }
  pine(-0.64, 0.21, -0.075, 1.02);
  pine(-0.75, 0.15, 0.06, 0.61);
  pine(0.61, 0.231, -0.072, 0.84);
  pine(0.73, 0.15, 0.041, 0.56);

  // Keeper's house with overlapping tiles, a recessed door and a lit window.
  solid.push(
    [ivory, -0.303, 0.348, 0.019, 0.408, 0.194, 0.258],
    [0xb4583d, -0.19, 0.338, 0.153, 0.072, 0.146, 0.014],
    [navy, -0.392, 0.362, 0.153, 0.093, 0.093, 0.014],
    [0x9b3931, -0.43, 0.553, -0.05, 0.064, 0.165, 0.063],
    [navy, -0.43, 0.638, -0.05, 0.085, 0.035, 0.081],
  );
  for (let i = 0; i < 3; i++) {
    solid.push([
      i ? red : clay,
      -0.303,
      0.46 + i * 0.048,
      0.019,
      0.47 - i * 0.053,
      0.054,
      0.34 - i * 0.12,
    ]);
  }
  lit.push([0xffbd54, -0.392, 0.362, 0.164, 0.059, 0.058, 0.015]);

  const x = 0.237;
  // Crossed courses give the tapered tower a stepped, octagonal silhouette.
  function course(tint: number, bottom: number, top: number, width: number) {
    const mid = (bottom + top) / 2;
    const shade = new THREE.Color(tint).multiplyScalar(0.76).getHex();
    solid.push(
      [shade, x, mid, 0, width, top - bottom, width * 0.64],
      [tint, x, mid, 0, width * 0.64, top - bottom - 0.002, width],
    );
  }
  course(navy, 0.337, 0.395, 0.392);
  course(ivory, 0.395, 0.628, 0.33);
  course(red, 0.628, 0.822, 0.296);
  course(ivory, 0.822, 1.021, 0.258);
  course(navy, 1.021, 1.072, 0.408);
  solid.push(
    [navy, x, 0.476, 0.168, 0.083, 0.162, 0.018],
    [navy, x, 0.913, 0.132, 0.052, 0.088, 0.01],
    [ivory, x, 1.088, 0, 0.272, 0.037, 0.241],
    [navy, x, 1.181, 0, 0.228, 0.15, 0.199],
  );
  for (const side of [-1, 1]) {
    solid.push([navy, x + side * 0.184, 1.11, 0.082, 0.02, 0.11, 0.023]);
  }
  solid.push([navy, x, 1.157, 0.083, 0.38, 0.018, 0.018]);
  course(clay, 1.248, 1.288, 0.332);
  course(red, 1.288, 1.349, 0.256);
  course(red, 1.349, 1.394, 0.152);
  course(navy, 1.394, 1.451, 0.037);
  lit.push(
    [0xffb52e, x, 1.177, 0.109, 0.173, 0.125, 0.028],
    [0xfffac5, x, 1.18, 0.131, 0.098, 0.112, 0.032],
  );

  function batch(parts: Block[], material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(cube, material, parts.length);
    const m = new THREE.Matrix4();
    const tint = new THREE.Color();
    parts.forEach(([rgb, cx, y, z, w, h, d], i) => {
      mesh.setMatrixAt(i, m.makeScale(w, h, d).setPosition(cx, y, z));
      mesh.setColorAt(i, tint.setHex(rgb));
    });
    root.add(mesh);
  }
  batch(solid, new THREE.MeshLambertMaterial());
  const lantern = new THREE.MeshBasicMaterial({fog: false});
  batch(lit, lantern);

  // A fading shaft stays within the islet's silhouette. The four-component
  // vertex colours let the tip disappear without a texture or post-processing.
  const shaft = new THREE.BufferGeometry();
  shaft.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [0, 0.033, 0, -1.18, 0.13, 0, -1.18, -0.22, 0, 0, -0.033, 0],
      3,
    ),
  );
  shaft.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      [1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1],
      4,
    ),
  );
  shaft.setIndex([0, 1, 2, 0, 2, 3]);
  const beam = new THREE.Mesh(
    shaft,
    new THREE.MeshBasicMaterial({
      color: 0xffe28a,
      transparent: true,
      vertexColors: true,
      depthWrite: false,
      fog: false,
    }),
  );
  beam.position.set(x, 1.18, 0.157);
  root.add(beam);

  function update(time: number, night: number, glow: number) {
    const sweep = Math.sin(time * 0.77);
    const strength = Math.max(night, glow);
    beam.visible = strength > 0.01;
    beam.rotation.z = 0.048 + sweep * 0.079;
    beam.material.opacity = strength * (0.53 + 0.12 * sweep);
    lantern.color.setScalar(1 + strength * (0.72 + 0.21 * sweep));
  }
  update(0, 0, 0);
  return {root, update};
}

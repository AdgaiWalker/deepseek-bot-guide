import * as THREE from 'three';

type Block = [
  color: number,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  angle?: number,
];

// Each rigid part has one draw call, including its small coloured details.
function blocksFactory() {
  const cube = new THREE.BoxGeometry();
  const paint = new THREE.MeshLambertMaterial();
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  const scale = new THREE.Vector3();

  return (parent: THREE.Object3D, pieces: Block[], lit = false) => {
    const mesh = new THREE.InstancedMesh(
      cube,
      lit ? new THREE.MeshBasicMaterial() : paint,
      pieces.length,
    );
    pieces.forEach(
      ([color, x, y, z, width, height, depth, angle = 0], index) => {
        matrix.makeRotationZ(angle).scale(scale.set(width, height, depth));
        mesh.setMatrixAt(index, matrix.setPosition(x, y, z));
        mesh.setColorAt(index, tint.setHex(color));
      },
    );
    mesh.castShadow = mesh.receiveShadow = !lit;
    parent.add(mesh);
    return mesh;
  };
}

const white = 0xfff7e4;
const pearl = 0xdcdcf4;
const steel = 0x8888b4;
const joint = 0x363058;
const ink = 0x161831;
const gold = 0xffbd0a;
const yellow = 0xffe535;
const orange = 0xff7910;

export function createRobot() {
  const blocks = blocksFactory();
  const root = new THREE.Group();
  const figure = new THREE.Group();
  figure.scale.setScalar(0.01);
  root.add(figure);

  const suit: Block[] = [
    [joint, 0, 31, 0, 44, 12, 32],
    [pearl, 0, 47, 0, 49, 28, 40],
    [white, 0, 56, 0, 54, 29, 42],
    [joint, 0, 78, 0, 25, 22, 25],
  ];
  for (const side of [-1, 1]) {
    const x = side * 16;
    const z = side * 6;
    suit.push(
      [joint, x, 22, z, 16, 24, 16],
      [pearl, x, 17, z, 22, 20, 23],
      [white, x, 11, z + 4, 23, 12, 31],
      [joint, x, 4, z + 4, 24, 7, 32],
      [steel, x, 6, z + 8, 25, 4, 19],
      [joint, side * 18, 57, 0, 7, 31, 46],
    );
  }
  // The traveller looks back over one shoulder, showing the pack and its clasp.
  suit.push(
    [joint, 0, 50, -31, 55, 46, 20],
    [0x6a4baf, 0, 50, -37, 51, 44, 25],
    [0x936de7, 0, 50, -40, 47, 40, 23],
    [0x49377d, 0, 54, -51, 49, 5, 5],
    [0xbc99ff, 0, 62, -46, 50, 13, 16],
    [0x795aca, 0, 48, -53, 9, 24, 4],
    [white, 0, 53, -56, 11, 12, 4],
    [0x2672b8, 0, 53, -59, 7, 7, 3],
    [0x7152ac, 27, 45, -35, 9, 26, 18],
    [0xb995ec, 27, 58, -35, 10, 5, 18],
    [orange, 0, 71, 0, 62, 9, 55],
    [gold, 0, 76, 0, 66, 9, 60],
    [yellow, 0, 81, 0, 60, 5, 54],
    [gold, 0, 76, -34, 23, 15, 20],
  );
  const body = blocks(figure, suit);
  body.rotation.y = -2.29;

  function arm(side: number) {
    const sleeve = blocks(body, [
      [joint, 0, 0, 0, 16, 16, 16],
      [white, 0, -9, 0, 19, 22, 21],
      [pearl, 0, -20, 0, 20, 12, 22],
      [joint, 0, -29, 0, 13, 10, 16],
      [steel, 0, -34, 0, 16, 12, 17],
      [pearl, 0, -31, 9, 10, 9, 7],
    ]);
    sleeve.position.set(side * 32, 61, 2);
    return sleeve;
  }
  const nearArm = arm(1);
  arm(-1).rotation.z = -0.16;

  const helmet: Block[] = [
    [ink, 0, 0, 0, 94, 56, 62],
    [joint, 0, 0, 0, 80, 68, 62],
    [pearl, 0, 0, 1, 98, 48, 56],
    [pearl, 0, 0, 1, 92, 60, 57],
    [white, 0, 0, 2, 84, 67, 60],
    [white, 0, 0, 2, 69, 73, 51],
    [white, 0, 0, 33, 86, 49, 9],
    [white, 0, 0, 33, 72, 61, 9],
    [joint, 0, 0, 38, 74, 40, 6],
    [joint, 0, 0, 38, 62, 49, 6],
    [0x071324, 0, -1, 40, 71, 36, 5],
    [0x071324, 0, -1, 40, 59, 44, 5],
    [0x5e7894, -25, 17, 43, 9, 3, 2],
    [0xb6e6ff, -31, 13, 43, 4, 4, 2],
    [joint, 0, 37, 0, 19, 6, 14],
  ];
  for (const side of [-1, 1]) {
    helmet.push(
      [joint, side * 49, -5, -3, 6, 29, 25],
      [joint, side * 49, -5, -3, 6, 21, 33],
      [steel, side * 53, -5, -3, 8, 23, 21],
      [steel, side * 53, -5, -3, 8, 17, 27],
      [pearl, side * 57, -4, -3, 5, 19, 17],
      [pearl, side * 57, -4, -3, 5, 13, 22],
    );
  }
  const head = blocks(figure, helmet);
  const eyes = blocks(
    head,
    [
      [0x29edff, -16, 0, 0, 10, 17, 3],
      [0x29edff, 16, 0, 0, 10, 17, 3],
      [0xabffff, -16, 6, 2, 10, 5, 1],
      [0xabffff, 16, 6, 2, 10, 5, 1],
    ],
    true,
  );
  const arcs: Block[] = [];
  for (const x of [-16, 16]) {
    for (let i = -2; i <= 2; i++) {
      arcs.push([
        i ? 0x29edff : 0xabffff,
        x + i * 3,
        5 - Math.abs(i) * 4,
        0,
        6,
        6,
        3,
      ]);
    }
  }
  const smile = blocks(head, arcs, true);
  smile.position.z = 44;
  const mouth = blocks(
    head,
    [
      [0x34f6ff, 0, 3, 0, 7, 3, 2],
      [0x34f6ff, 0, -3, 0, 7, 3, 2],
      [0xacffff, -4, 0, 0, 3, 5, 2],
      [0xacffff, 4, 0, 0, 3, 5, 2],
    ],
    true,
  );
  mouth.position.set(0, -11, 44);
  const antenna = blocks(head, [
    [ink, 0, 10, 0, 4, 23, 4],
    [orange, 0, 24, 0, 15, 15, 15],
    [gold, 0, 26, 0, 17, 12, 16],
    [yellow, 0, 32, 0, 12, 4, 12],
    [white, -4, 29, 8, 5, 5, 2],
  ]);
  antenna.position.y = 37;

  // Two loose scarf ends bend independently in the wind.
  const strips = 16;
  const cloth: Block[] = [];
  for (let i = 0; i < strips; i++) {
    const color = i === strips - 2 ? orange : i < 5 ? gold : yellow;
    cloth.push(
      [color, 0, 0, 0, 1, 1, 1],
      [i === strips - 2 ? gold : orange, 0, 0, 0, 1, 1, 1],
    );
  }
  const scarf = blocks(figure, cloth);
  scarf.frustumCulled = false;
  const matrix = new THREE.Matrix4();
  const {clamp, damp, smoothstep} = THREE.MathUtils;
  let greeting = 0;
  let lastTime = 0;
  let waving = false;
  let hopStart = -1;
  let turn = 0;
  let pitch = 0;
  let tilt = 0;

  // The short upward call and longer answer follow playback, including a
  // slow first load. Silent greetings keep the normal wave animation.
  function syllable(t: number, center: number, width: number) {
    return 1 - smoothstep(Math.abs(t - center), 0.024, width);
  }

  function update(
    time: number,
    wave: boolean,
    lookX = 0,
    lookY = 0,
    attention = 0,
    reduced = false,
    voiceTime = -1,
  ) {
    const delta = Math.max(0, time - lastTime);
    lastTime = time;
    if (wave && !waving && time - hopStart > 0.6) hopStart = time;
    waving = wave;
    const age = voiceTime >= 0 ? voiceTime : time - hopStart;
    greeting = reduced ? Number(wave) : damp(greeting, Number(wave), 12, delta);

    // The eyes find the pointer first. The heavier helmet follows a beat later.
    turn = reduced ? 0 : damp(turn, lookX, 8, delta);
    pitch = reduced ? 0 : damp(pitch, lookY, 8, delta);
    tilt = reduced ? 0 : damp(tilt, attention, 10, delta);
    eyes.position.set(
      reduced ? 0 : damp(eyes.position.x, lookX * 6, 26, delta),
      reduced ? 0 : damp(eyes.position.y, lookY * 3.5, 26, delta),
      44,
    );
    eyes.visible = greeting < 0.28;
    smile.visible = !eyes.visible;
    const speech = reduced ? -1 : voiceTime;
    const call = syllable(speech, 0.13, 0.095);
    const answer = syllable(speech, 0.44, 0.135);
    const vowel = Math.max(call, answer);
    mouth.visible = vowel > 0.03;
    mouth.scale.y = vowel;
    const bounce = Math.max(
      syllable(speech, 0.17, 0.12),
      syllable(speech, 0.48, 0.15),
    );
    antenna.scale.setScalar(1 + bounce * 0.12);
    if (reduced) time = 0;

    // Compress while grounded, follow a parabola in flight, then cushion the landing.
    const flight = clamp((age - 0.09) / 0.36, 0, 1);
    const lift = reduced ? 0 : 4 * flight * (1 - flight);
    const squash = reduced
      ? 0
      : 0.075 * Math.sin(Math.PI * clamp(age / 0.09, 0, 1)) +
        0.065 * Math.sin(Math.PI * clamp((age - 0.45) / 0.14, 0, 1));
    figure.position.y = lift * 0.25;
    const width = 0.01 * (1 + 0.5 * squash);
    figure.scale.set(width, 0.01 * (1 - squash), width);
    const glance = turn * (1 - 0.55 * greeting);
    body.rotation.y = -2.29 + 0.48 * Math.max(0, glance);
    const breath = Math.sin(time * 2.3);
    head.position.set(-4 + 8 * greeting, 119 + breath * 1.4, 0);
    head.rotation.set(
      -0.17 - pitch * 0.23 - lift * 0.08 - call * 0.1 + answer * 0.12,
      -0.62 +
        0.08 * Math.sin(time * 1.3) +
        greeting * 0.35 +
        tilt * 0.25 +
        glance * (glance > 0 ? 0.88 : 0.23),
      -0.13 + breath * 0.055 + tilt * 0.28 + call * 0.13,
      'YXZ',
    );
    antenna.rotation.z =
      -0.37 + 0.1 * Math.sin(time * 3) + lift * 0.25 - squash * 2.3;
    eyes.scale.y = clamp(Math.abs((time % 4.7) - 3) * 10, 0.12, 1);
    nearArm.position.z = 2 + 8 * greeting;
    nearArm.rotation.set(
      -(0.36 + 0.1 * breath) * (1 - greeting),
      -0.68 * greeting,
      0.14 + greeting * (1.87 + 0.31 * Math.sin(time * 11)),
      'YXZ',
    );

    for (let i = 0; i < strips; i++) {
      const t = i / (strips - 1);
      const gust = Math.sin(time * 4.3 - t * 5.5) * t;
      matrix
        .makeScale(7, 12 + t * 4, 5)
        .setPosition(28 + 80 * t, 76 + 25 * t + gust * 8, 18 - t * 12);
      scarf.setMatrixAt(2 * i, matrix);
      matrix
        .makeScale(5, 10, 6)
        .setPosition(28 + 52 * t, 76 - 14 * t - gust * 6, 13 - t * 13);
      scarf.setMatrixAt(2 * i + 1, matrix);
    }
    scarf.instanceMatrix.needsUpdate = true;
  }
  update(0, false);
  function antennaTip() {
    return antenna.localToWorld(new THREE.Vector3(0, 26, 0));
  }
  return {root, update, antennaTip};
}

export function createMill() {
  const blocks = blocksFactory();
  const root = new THREE.Group();
  const tower: Block[] = [
    [steel, 0, 0.08, 0, 0.27, 0.16, 0.27],
    [pearl, 0, 2.47, -0.03, 0.24, 0.21, 0.53],
    [white, 0, 2.54, 0, 0.2, 0.16, 0.46],
    [0x668eb2, 0, 2.47, 0.25, 0.23, 0.23, 0.09],
  ];
  for (let i = 0; i < 8; i++) {
    const width = 0.192 - i * 0.012;
    tower.push([white, 0, 0.25 + i * 0.29, 0, width, 0.3, width]);
  }
  blocks(root, tower);

  const blades: Block[] = [
    [white, 0, 0, 0, 0.2, 0.2, 0.17],
    [pearl, 0, 0, 0.09, 0.14, 0.14, 0.1],
    [white, 0, 0, 0.15, 0.08, 0.08, 0.04],
  ];
  const blade: Block[] = [
    [pearl, 0, 0.18, 0, 0.07, 0.23, 0.065],
    [white, 0.023, 0.42, 0, 0.14, 0.34, 0.06],
    [white, 0.005, 0.725, 0, 0.105, 0.28, 0.055],
    [white, -0.01, 1, 0, 0.075, 0.29, 0.05],
    [white, -0.025, 1.18, 0, 0.045, 0.08, 0.045],
  ];
  for (let i = 0; i < 3; i++) {
    const angle = (i * 2 * Math.PI) / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const [color, x, y, z, width, height, depth] of blade) {
      blades.push([
        color,
        cos * x - sin * y,
        sin * x + cos * y,
        z,
        width,
        height,
        depth,
        angle,
      ]);
    }
  }
  const rotor = blocks(root, blades);
  rotor.position.set(0, 2.48, 0.34);
  function update(time: number) {
    rotor.rotation.z = 0.61 - time * 0.49;
  }
  update(0);
  return {root, update};
}

import * as THREE from 'three';
import {blocksFactory, type Block} from './blocks.ts';

const white = 0xfff7e4, pearl = 0xdcdcf4, steel = 0x8888b4, joint = 0x363058;
const ink = 0x161831, gold = 0xffbd0a, yellow = 0xffe535, orange = 0xff7910;

type Pose = {
  time: number; wave: boolean; reduced: boolean;
  lookX?: number; lookY?: number; attention?: number; voiceTime?: number;
  morning?: number; evening?: number; walk?: number; sleep?: number; stride?: number;
};

// Centered, mirrored, and crossed-silhouette voxel helpers remove repeated coordinates.
const centered = (rows: Array<[number, number, number, number, number, number]>): Block[] =>
  rows.map(([c, y, z, w, h, d]) => [c, 0, y, z, w, h, d]);
const mirror = (c: number, x: number, y: number, z: number, w: number, h: number, d: number): Block[] => [
  [c, -x, y, z, w, h, d], [c, x, y, z, w, h, d],
];
const crossed = (c: number, y: number, z: number, d: number, w1: number, h1: number, w2: number, h2: number): Block[] => [
  [c, 0, y, z, w1, h1, d], [c, 0, y, z, w2, h2, d],
];

export function createRobot() {
  const blocks = blocksFactory();
  const root = new THREE.Group(), figure = new THREE.Group();
  figure.scale.setScalar(0.01);
  root.add(figure);

  // The traveller looks back over one shoulder, showing the pack and its clasp.
  const body = blocks(figure, [
    ...centered([
      [joint, 31, 0, 44, 12, 32], [pearl, 47, 0, 49, 28, 40], [white, 56, 0, 54, 29, 42],
      [joint, 78, 0, 25, 22, 25], [joint, 50, -31, 55, 46, 20], [0x6a4baf, 50, -37, 51, 44, 25],
      [0x936de7, 50, -40, 47, 40, 23], [0x49377d, 54, -51, 49, 5, 5], [0xbc99ff, 62, -46, 50, 13, 16],
      [0x795aca, 48, -53, 9, 24, 4], [white, 53, -56, 11, 12, 4], [0x2672b8, 53, -59, 7, 7, 3],
      [orange, 71, 0, 62, 9, 55], [gold, 76, 0, 66, 9, 60], [yellow, 81, 0, 60, 5, 54],
      [gold, 76, -34, 23, 15, 20],
    ]),
    ...mirror(joint, 18, 57, 0, 7, 31, 46),
    [0x7152ac, 27, 45, -35, 9, 26, 18],
    [0xb995ec, 27, 58, -35, 10, 5, 18],
  ]);
  body.rotation.y = -2.29;

  const legParts = centered([
    [joint, -6, 0, 16, 24, 16], [pearl, -11, 0, 22, 20, 23],
    [white, -17, 4, 23, 12, 31], [joint, -24, 4, 24, 7, 32], [steel, -22, 8, 25, 4, 19],
  ]);
  const legs = [-1, 1].map(side => {
    const leg = blocks(body, legParts);
    leg.position.set(side * 16, 28, side * 6);
    return leg;
  });

  // An envelope tucked into the outer pocket, projected through the same camera as the pack.
  const envelope = new THREE.Group();
  figure.add(envelope);
  envelope.position.set(57, 58, 47);
  envelope.rotation.set(-0.18, -0.08, 0.18);
  const mail: Block[] = [
    ...centered([
      [0x412043, 0, 0, 34, 24, 3], [0xe6922a, 0, 2, 30, 20, 2],
      [0xffedb1, 1, 3, 29, 17, 1], [0xffffde, 6, 4, 28, 7, 1], [0xcf423b, -2, 6, 7, 7, 2],
    ]),
    [0xff9163, -1, 0, 8, 3, 2, 1],
  ];
  for (let i = 0; i < 5; i++) mail.push(...mirror(0xaf5a27, 13 - i * 2.7, 7 - i * 2, 5, 3.5, 2, 1));
  blocks(envelope, mail, true);
  envelope.visible = false;

  const armParts = centered([
    [joint, 0, 0, 16, 16, 16], [white, -9, 0, 19, 22, 21], [pearl, -20, 0, 20, 12, 22],
    [joint, -29, 0, 13, 10, 16], [steel, -34, 0, 16, 12, 17], [pearl, -31, 9, 10, 9, 7],
  ]);
  const [nearArm, farArm] = [1, -1].map(side => {
    const sleeve = blocks(body, armParts);
    sleeve.position.set(side * 32, 61, 2);
    return sleeve;
  });

  const lantern = new THREE.Group();
  figure.add(lantern);
  blocks(lantern, [
    ...mirror(joint, 5, -4, 0, 2, 11, 2),
    ...centered([
      [gold, -10, 0, 17, 4, 15], [joint, -13, 0, 20, 3, 18],
      [joint, -33, 0, 20, 4, 18], [orange, -36, 0, 16, 3, 15],
    ]),
  ]);
  blocks(lantern, centered([
    [0xff911d, -23, 0, 17, 18, 15], [0xffde61, -23, 1, 15, 16, 16], [0xfff8ce, -23, 8, 9, 13, 3],
  ]), true);
  const glow = new THREE.PointLight(0xffae43, 0, 2.9, 1.6);
  glow.position.set(0, -22, 14);
  lantern.add(glow);

  const helmet: Block[] = [
    ...centered([
      [ink, 0, 0, 94, 56, 62], [joint, 0, 0, 80, 68, 62],
      [pearl, 0, 1, 98, 48, 56], [pearl, 0, 1, 92, 60, 57],
      [white, 0, 2, 84, 67, 60], [white, 0, 2, 69, 73, 51], [joint, 37, 0, 19, 6, 14],
    ]),
    ...crossed(white, 0, 33, 9, 86, 49, 72, 61),
    ...crossed(joint, 0, 38, 6, 74, 40, 62, 49),
    ...crossed(0x071324, -1, 40, 5, 71, 36, 59, 44),
    [0x5e7894, -25, 17, 43, 9, 3, 2],
    [0xb6e6ff, -31, 13, 43, 4, 4, 2],
  ];
  for (const [c, x, y, w, h1, d1, h2, d2] of [
    [joint, 49, -5, 6, 29, 25, 21, 33], [steel, 53, -5, 8, 23, 21, 17, 27], [pearl, 57, -4, 5, 19, 17, 13, 22],
  ]) helmet.push(...mirror(c, x, y, -3, w, h1, d1), ...mirror(c, x, y, -3, w, h2, d2));

  const head = blocks(figure, helmet);
  const eyes = blocks(head, [...mirror(0x29edff, 16, 0, 0, 10, 17, 3), ...mirror(0xabffff, 16, 6, 2, 10, 5, 1)], true);
  const peek = blocks(head, [[0x40eaff, 16, -2, 44, 10, 13, 3]], true);
  const smile = blocks(head, [-16, 16].flatMap(x => [-2, -1, 0, 1, 2].map(
    i => [i ? 0x29edff : 0xabffff, x + i * 3, 5 - Math.abs(i) * 4, 0, 6, 6, 3] as Block,
  )), true);
  smile.position.z = 44;
  const mouth = blocks(head, [
    ...centered([[0x34f6ff, 3, 0, 7, 3, 2], [0x34f6ff, -3, 0, 7, 3, 2]]),
    ...mirror(0xacffff, 4, 0, 0, 3, 5, 2),
  ], true);
  mouth.position.set(0, -11, 44);
  const antenna = blocks(head, [
    ...centered([
      [ink, 10, 0, 4, 23, 4], [orange, 24, 0, 15, 15, 15],
      [gold, 26, 0, 17, 12, 16], [yellow, 32, 0, 12, 4, 12],
    ]),
    [white, -4, 29, 8, 5, 5, 2],
  ]);
  antenna.position.y = 37;

  // Two loose scarf ends bend independently in the wind.
  const strips = 16;
  const scarf = blocks(figure, Array.from({length: strips}, (_, i): Block[] => [
    [i === strips - 2 ? orange : i < 5 ? gold : yellow, 0, 0, 0, 1, 1, 1],
    [i === strips - 2 ? gold : orange, 0, 0, 0, 1, 1, 1],
  ]).flat());
  scarf.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const {clamp, damp, smoothstep} = THREE.MathUtils;
  let greeting = 0, lastTime = 0, waving = false, hopStart = -1;
  let turn = 0, pitch = 0, tilt = 0, lastScarf = '';
  const syllable = (t: number, center: number, width: number) =>
    1 - smoothstep(Math.abs(t - center), 0.024, width);

  function update({time, wave, reduced, lookX = 0, lookY = 0, attention = 0, voiceTime = -1,
    morning = 0, evening = 0, walk = 0, sleep = 0, stride = 0}: Pose) {
    const delta = Math.max(0, time - lastTime);
    lastTime = time;
    if (wave && !waving && time - hopStart > 0.6) hopStart = time;
    waving = wave;
    const age = voiceTime >= 0 ? voiceTime : time - hopStart;
    const smooth = (cur: number, target: number, rate: number) => (reduced ? 0 : damp(cur, target, rate, delta));
    greeting = reduced ? Number(wave) : damp(greeting, Number(wave), 12, delta);

    // The eyes find the pointer first. The heavier helmet follows a beat later.
    turn = smooth(turn, lookX, 8);
    pitch = smooth(pitch, lookY, 8);
    tilt = smooth(tilt, attention, 10);
    eyes.position.set(smooth(eyes.position.x, lookX * 6, 26), smooth(eyes.position.y, lookY * 3.5, 26), 44);
    eyes.visible = greeting < 0.28;
    smile.visible = !eyes.visible;
    const speech = reduced ? -1 : voiceTime;
    const call = syllable(speech, 0.13, 0.095), answer = syllable(speech, 0.44, 0.135);
    const vowel = Math.max(call, answer);
    mouth.visible = vowel > 0.03;
    mouth.scale.y = vowel;
    antenna.scale.setScalar(1 + Math.max(syllable(speech, 0.17, 0.12), syllable(speech, 0.48, 0.15)) * 0.12);
    if (reduced) time = 0;

    // Compress while grounded, follow a parabola in flight, then cushion the landing.
    const flight = clamp((age - 0.09) / 0.36, 0, 1);
    const lift = reduced ? 0 : 4 * flight * (1 - flight);
    const squash = reduced ? 0
      : 0.075 * Math.sin(Math.PI * clamp(age / 0.09, 0, 1))
        + 0.065 * Math.sin(Math.PI * clamp((age - 0.45) / 0.14, 0, 1));
    const width = 0.01 * (1 + 0.5 * squash);
    figure.scale.set(width, 0.01 * (1 - squash), width);
    const quiet = 1 - greeting;
    const stretch = reduced ? 0 : morning * quiet * Math.pow(Math.max(0, Math.cos(time * 0.62 - 1)), 4);
    const sit = (evening + sleep) * quiet, sleepy = sleep * quiet, pace = walk * quiet;
    const glance = turn * (1 - 0.55 * greeting);
    figure.position.y = lift * 0.25 + 0.04 * Math.abs(stride) * pace - 0.234 * sit;
    legs.forEach((leg, i) => {
      const step = stride * (i ? 1 : -1) * pace;
      leg.rotation.x = -1.4 * sit + step * 0.46;
      leg.position.y = 28 + Math.max(0, step) * 5;
    });
    body.rotation.y = -2.29 + 0.48 * Math.max(0, glance) + 1.45 * sit + 0.35 * pace;
    const breath = Math.sin(time * 2.3);
    head.position.set(-4 + 8 * greeting - 4 * sleepy, 119 + breath * 1.4 + stretch * 4 - 5 * sleepy, 0);
    const seaward = evening * quiet * (1 - tilt) * (0.52 + 0.48 * Math.sin(time * 0.54));
    head.rotation.set(
      -0.17 - pitch * 0.23 - lift * 0.08 - call * 0.1 + answer * 0.12 + 0.29 * sleepy - 0.16 * stretch,
      -0.62 + 0.08 * Math.sin(time * 1.3) + greeting * 0.35 - 1.16 * seaward + 0.46 * sleepy
        + tilt * 0.25 + glance * (glance > 0 ? 0.88 : 0.23),
      -0.13 + breath * 0.055 + tilt * 0.28 + call * 0.13 + 0.39 * sleepy + 0.12 * stretch, 'YXZ',
    );
    antenna.rotation.z = -0.37 + 0.1 * Math.sin(time * 3) + lift * 0.25 - squash * 2.3;
    eyes.scale.y = clamp(Math.abs((time % 4.7) - 3) * 10, 0.12, 1 - 0.86 * sleepy);
    peek.visible = sleepy > 0.65 && tilt > 0.18;
    farArm.rotation.z = -0.16 - 2.1 * stretch - 0.3 * stride * pace;
    farArm.rotation.x = -0.8 * sit;
    nearArm.position.z = 2 + 8 * greeting;
    nearArm.rotation.set(
      -(0.36 + 0.1 * breath) * quiet - 0.68 * sit - 0.45 * pace, -0.68 * greeting,
      0.14 + 2.16 * stretch + 1.29 * pace + greeting * (1.87 + 0.31 * Math.sin(time * 11)), 'YXZ',
    );

    lantern.visible = pace > 0.1;
    if (lantern.visible) {
      lantern.position.set(0, -35, 0).applyEuler(nearArm.rotation).add(nearArm.position).applyEuler(body.rotation);
      lantern.rotation.z = 0.13 * stride;
      glow.intensity = (1.24 + 0.1 * breath) * pace;
    }
    const scarfKey = reduced ? `r:${sleepy.toFixed(3)}` : '';
    if (!reduced || scarfKey !== lastScarf) {
      lastScarf = scarfKey;
      for (let i = 0; i < strips; i++) {
        const t = i / (strips - 1);
        const gust = Math.sin(time * 4.3 - t * 5.5) * t * (1 - 0.78 * sleepy);
        matrix.makeScale(7, 12 + t * 4, 5).setPosition(28 + 80 * t, 76 + 25 * t + gust * 8, 18 - t * 12);
        scarf.setMatrixAt(2 * i, matrix);
        matrix.makeScale(5, 10, 6).setPosition(28 + 52 * t, 76 - 14 * t - gust * 6, 13 - t * 13);
        scarf.setMatrixAt(2 * i + 1, matrix);
      }
      scarf.instanceMatrix.needsUpdate = true;
    }
  }
  update({time: 0, wave: false, reduced: false});
  return {root, update, envelope, antennaTip: () => antenna.localToWorld(new THREE.Vector3(0, 26, 0))};
}

export function createMill() {
  const blocks = blocksFactory();
  const root = new THREE.Group();
  const tower = centered([
    [steel, 0.08, 0, 0.27, 0.16, 0.27], [pearl, 2.47, -0.03, 0.24, 0.21, 0.53],
    [white, 2.54, 0, 0.2, 0.16, 0.46], [0x668eb2, 2.47, 0.25, 0.23, 0.23, 0.09],
  ]);
  for (let i = 0; i < 8; i++) {
    const w = 0.192 - i * 0.012;
    tower.push([white, 0, 0.25 + i * 0.29, 0, w, 0.3, w]);
  }
  blocks(root, tower);

  const blades = centered([
    [white, 0, 0, 0.2, 0.2, 0.17], [pearl, 0, 0.09, 0.14, 0.14, 0.1], [white, 0, 0.15, 0.08, 0.08, 0.04],
  ]);
  const blade: Array<[number, number, number, number, number, number]> = [
    [pearl, 0, 0.18, 0.07, 0.23, 0.065], [white, 0.023, 0.42, 0.14, 0.34, 0.06],
    [white, 0.005, 0.725, 0.105, 0.28, 0.055], [white, -0.01, 1, 0.075, 0.29, 0.05],
    [white, -0.025, 1.18, 0.045, 0.08, 0.045],
  ];
  for (let i = 0; i < 3; i++) {
    const angle = (i * 2 * Math.PI) / 3, cos = Math.cos(angle), sin = Math.sin(angle);
    for (const [c, x, y, w, h, d] of blade)
      blades.push([c, cos * x - sin * y, sin * x + cos * y, 0, w, h, d, angle]);
  }
  const rotor = blocks(root, blades);
  rotor.position.set(0, 2.48, 0.34);
  let previous = 0;
  function update(time: number, speed = 1) {
    if (!time) rotor.rotation.z = 0.61;
    rotor.rotation.z -= Math.max(0, time - previous) * 0.49 * speed;
    previous = time;
  }
  update(0);
  return {root, update};
}

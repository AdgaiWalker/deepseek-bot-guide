import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import * as THREE from 'three';
import {addBloom, growGarden, maxBlooms, skyForHour, type Bloom} from '../src/domain/landscape.ts';
import {createGarden} from '../src/components/World/garden.ts';
import {createSignpost} from '../src/components/World/signpost.ts';
import {createSkylight} from '../src/components/World/skylight.ts';
import {createRobot, createMill} from '../src/components/World/robot.ts';
import {createTerrain, plantingSpot, signpostFoot} from '../src/components/World/terrain.ts';
import {createLetters} from '../src/components/World/letters.ts';
import {shouldUpdateShadow, type ShadowState} from '../src/components/World/scene.ts';
import {createPacer, stepPacer} from '../src/components/World/stage.ts';

const options = {seed: 130126, numRuns: 160};
const unit = fc.double({min: 0, max: 1, noNaN: true});
const bloom = fc.record({u: unit, v: unit.map(v => (v + 1) / 2), stage: fc.nat(2),
  sky: fc.nat(4), planted: fc.nat(1000000)});
const garden = fc.array(bloom, {maxLength: maxBlooms});
const day = fc.integer({min: -1000000, max: 1000000});

test('G1/任意时钟变化下花园单调、幂等，植株身份不变', () => {
  fc.assert(fc.property(garden, day, day, (items, a, b) => {
    const once = growGarden(items, a);
    assert.deepEqual(growGarden(once, b), growGarden(items, Math.max(a, b)));
    assert.deepEqual(growGarden(once, a), once);
    for (const [i, flower] of once.entries()) {
      assert(flower.stage >= items[i].stage && flower.stage <= 2);
      assert.deepEqual({...flower, stage: items[i].stage}, {...items[i]});
    }
  }), options);
  for (let hour = 0; hour < 24; hour++) assert([0,1,2,3,4].includes(skyForHour(hour)));
});

test('G2/满园保留原来的 12 朵，最近位置并列时选最早一朵', () => {
  fc.assert(fc.property(fc.array(bloom, {minLength: 12, maxLength: 24}), flowers => {
    let state: Bloom[] = [];
    for (const flower of [...flowers, flowers[0]]) {
      const previous = state.slice();
      const {next, index} = addBloom(state, flower);
      assert(index >= 0 && index < next.length && next.length <= maxBlooms);
      if (previous.length < maxBlooms) assert.deepEqual(next, [...previous, flower]);
      else {
        assert.deepEqual(next, previous);
        const ds = previous.map(b => (flower.u - b.u) ** 2 + (flower.v - b.v) ** 2);
        assert.equal(index, ds.indexOf(Math.min(...ds)));
      }
      state = next;
    }
  }), options);
});

test('13cc616/牌根位于草地，文字和命中区跟随同一个三维锚点', () => {
  const scene = new THREE.Scene(), style = new Map<string, string>();
  const el = {offsetWidth: 150, offsetHeight: 56, style: {setProperty: style.set.bind(style)}};
  const sign = createSignpost(scene, el as unknown as HTMLElement);
  const root = scene.children[0];
  assert(root.children.length > 1);
  const board = root.children.at(-1)!;
  fc.assert(fc.property(fc.integer({min: 320, max: 3440}), fc.integer({min: 256, max: 1440}), unit, (w, h, drift) => {
    const a = w / h;
    const camera = new THREE.OrthographicCamera(-5*a, 5*a, 5, -5, 0.1, 100);
    camera.rotation.set(-Math.atan2(8,30), (drift - 0.5) * 0.04, 0, 'YXZ');
    camera.position.set(0,0,31).applyQuaternion(camera.quaternion);
    camera.updateMatrixWorld();
    sign.resize(w, h);
    sign.update(camera, drift, false);
    const foot = signpostFoot(a);
    assert(root.position.equals(foot) && foot.y === -1.45 && foot.x >= -1.97 && foot.z >= 4.1);
    const post = root.children[0];
    assert(post.position.y - post.scale.y / 2 < 0);
    const expected = board.localToWorld(new THREE.Vector3(0, 0.025, 0.35)).project(camera);
    const coords = style.get('--face')?.match(/-?\d+\.\d+/g)?.map(Number);
    assert(coords?.length === 2);
    assert(Math.abs(coords[0] - (1 + expected.x)*w/2) < 0.006);
    assert(Math.abs(coords[1] - (1 - expected.y)*h/2) < 0.006);
  }), options);
});

test('G3/星花在飞行、冲击、开花时不得写出实例缓冲区', () => {
  fc.assert(fc.property(fc.array(bloom, {minLength: maxBlooms, maxLength: maxBlooms}), unit, (flowers, dt) => {
    const scene = new THREE.Scene(), garden = createGarden(scene), origin = new THREE.Vector3();
    garden.arrive(origin, 10);
    flowers.forEach((b, i) => garden.plant(origin, new THREE.Vector3(b.u, 0, b.v), b.sky, i * dt / 4, i, b.stage));
    for (const t of [0.56, 0.615, 0.86, 1.05, 1.4, 5]) {
      garden.update(t, false, 1);
      assert.equal(scene.children.length, 3);
      for (const mesh of scene.children) {
        assert(mesh instanceof THREE.InstancedMesh);
        assert(mesh.count <= mesh.instanceMatrix.count && mesh.count >= 0);
      }
    }
  }), {...options, numRuns: 40});
});

test('G4/重返原野时材质、相机动画和字标顶点互不污染', () => {
  const first = new THREE.Scene(), second = new THREE.Scene();
  const update = createTerrain(first);
  createTerrain(second);
  assert(first.children.length >= 10 && first.children.length === second.children.length);
  update(1, 1, 2, 1, 0, 0, 1);
  for (const [i, layer] of first.children.entries()) {
    const other = second.children[i];
    assert(layer instanceof THREE.InstancedMesh && other instanceof THREE.InstancedMesh);
    assert.notEqual(layer.material, other.material);
    assert.equal(layer.count, other.count);
    assert(layer.count > 0 && layer.count <= layer.instanceMatrix.count);
  }
  const a = createLetters(), b = createLetters();
  const vertices = (group: THREE.Group) => (group.children[0] as THREE.Mesh).geometry.attributes.position.array;
  const initial = vertices(b).slice();
  a.ripple(0);
  a.react(0.26, 0.8, 0.3, false);
  assert.notDeepEqual(vertices(a), initial);
  assert.deepEqual(vertices(b), initial);
  a.react(0.5, 0, 0, true);
  assert.deepEqual(vertices(a), initial);
});

test('G5/任意视口与镜头漂移下的种花射线始终落在海岸内侧有限高程平面', () => {
  const angle = Math.atan2(8, 30);
  const smoothstep = (x: number, min: number, max: number) => THREE.MathUtils.smoothstep(x, min, max);
  const coast = (x: number) => {
    const rise = x < 0 ? smoothstep(-x, 0, 3.3) : smoothstep(x, 3.6, 9.2);
    return 4.35 - 5.05 * rise + 0.22 * Math.sin(3.3 * x);
  };
  fc.assert(fc.property(
    fc.integer({min: 320, max: 3440}), fc.integer({min: 256, max: 1440}),
    unit, unit.map(v => 0.5 + v * 0.5),
    fc.double({min: -1, max: 1, noNaN: true}), fc.double({min: -1, max: 1, noNaN: true}),
    (w, h, u, v, driftX, driftY) => {
      const a = w / h;
      const camera = new THREE.OrthographicCamera(-5 * a, 5 * a, 5, -5, 0.1, 100);
      camera.rotation.set(-angle + driftY * 0.009, driftX * 0.02, 0, 'YXZ');
      camera.position.set(0, 0, Math.hypot(8, 30)).applyQuaternion(camera.quaternion);
      camera.updateMatrixWorld();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(2 * u - 1, 1 - 2 * v), camera);
      const pt = plantingSpot(ray.ray);
      assert(Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z));
      assert(pt.x >= -12 && pt.x <= 12);
      assert(pt.z >= Math.max(3, coast(pt.x) + 0.48) - 1e-9 && pt.z <= 10.8 + 1e-9);
      assert(pt.y >= -1.45 - 1e-9);
    },
  ), {seed: 130127, numRuns: 160});
});

test('G6/天光与流星雨在任意时间与视口下不溢出实例缓冲且轨道坐标有限', () => {
  const camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 100);
  const style = new Map<string, string>();
  const surface = {style: {setProperty: style.set.bind(style)}} as unknown as HTMLElement;
  const skylight = createSkylight(camera, surface);
  const skyGroup = camera.children[0];
  assert(skyGroup);
  // Regression for height === 540 boundary matching CSS @container (max-height: 540px)
  skylight.update({time: 0, aspect: 880 / 540, height: 540, night: 0, sunset: 1, dawn: 0, midnight: 0, showerAge: -1, reduced: true});
  const orbYAt540 = parseFloat(style.get('--orb-y')!);
  assert(orbYAt540 >= 47, `h=540 落日过早抬升: --orb-y=${orbYAt540}%`);
  // Regression for compact viewports (both portrait and near-square landscape): dusk orb top >= 42% of world height
  for (const [w, h] of [[320, 256], [320, 311], [320, 321], [320, 336], [730, 704]]) {
    skylight.update({time: 0, aspect: w / h, height: h, night: 0, sunset: 1, dawn: 0, midnight: 0, showerAge: -1, reduced: true});
    const orbY = parseFloat(style.get('--orb-y')!) / 100 * h;
    const orbR = Math.max(22, parseFloat(style.get('--orb-size')!) / 100 * h / 2);
    assert(orbY - orbR >= 0.42 * h - 0.15, `${w}×${h} 落日上沿过高: top=${(orbY - orbR).toFixed(2)} < ${(0.42 * h).toFixed(2)}`);
  }
  fc.assert(fc.property(
    fc.integer({min: 320, max: 3440}), fc.integer({min: 256, max: 1440}),
    fc.double({min: 0, max: 1000, noNaN: true}),
    unit, unit, unit, unit,
    fc.double({min: -1, max: 5, noNaN: true}),
    fc.boolean(),
    (w, h, time, night, sunset, dawn, midnight, showerAge, reduced) => {
      skylight.update({time, aspect: w / h, height: h, night, sunset, dawn, midnight, showerAge, reduced});
      for (const child of skyGroup.children) {
        assert(child instanceof THREE.InstancedMesh);
        assert(child.count >= 0 && child.count <= child.instanceMatrix.count);
      }
      for (const prop of ['--orb-x', '--orb-y', '--orb-size']) {
        const val = style.get(prop);
        assert(val && Number.isFinite(parseFloat(val)), `invalid ${prop}=${val}`);
      }
    },
  ), {seed: 130128, numRuns: 160});
});

test('G7/Loop 机器人与风车在任意姿态参数下不产生 NaN 变换', () => {
  const bot = createRobot();
  const mill = createMill();
  const signed = fc.double({min: -1, max: 1, noNaN: true});
  fc.assert(fc.property(
    fc.double({min: 0, max: 200, noNaN: true}), fc.boolean(), fc.boolean(),
    signed, signed, unit, fc.double({min: -1, max: 2, noNaN: true}),
    unit, unit, unit, unit, signed, fc.double({min: 0, max: 4, noNaN: true}),
    (time, wave, reduced, lookX, lookY, attention, voiceTime, morning, evening, walk, sleep, stride, speed) => {
      bot.update({time, wave, reduced, lookX, lookY, attention, voiceTime, morning, evening, walk, sleep, stride});
      mill.update(time, speed);
      const tip = bot.antennaTip();
      assert(Number.isFinite(tip.x) && Number.isFinite(tip.y) && Number.isFinite(tip.z));
      bot.root.traverse(obj => {
        assert(Number.isFinite(obj.position.x) && Number.isFinite(obj.position.y) && Number.isFinite(obj.position.z));
        assert(Number.isFinite(obj.rotation.x) && Number.isFinite(obj.rotation.y) && Number.isFinite(obj.rotation.z));
      });
    },
  ), {seed: 130129, numRuns: 100});
});

test('G8/terrain.fit(aspect) 裁剪单调有界且任意相机漂移下零可见漏裁', () => {
  const scene = new THREE.Scene();
  const terrain = createTerrain(scene);
  // Scene child order in terrain.ts:222-232: veil, drops, reflection, ridges, bank, sea, glints, meadow, leaves, posts, birds
  const meshes = scene.children as THREE.InstancedMesh[];
  const ridges = meshes[3], bank = meshes[4], meadow = meshes[7], leaves = meshes[8];
  const worldCullable = [meadow, leaves, ridges];

  // Monotonicity & capacity bounds across arbitrary positive aspects
  fc.assert(fc.property(
    fc.double({min: 0.25, max: 4, noNaN: true}),
    fc.double({min: 0.25, max: 4, noNaN: true}),
    (a, b) => {
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      terrain.fit(lo);
      const loCounts = worldCullable.map(m => m.count);
      for (const mesh of meshes) assert(mesh.count >= 0 && mesh.count <= mesh.instanceMatrix.count);
      terrain.fit(hi);
      const hiCounts = worldCullable.map(m => m.count);
      for (const mesh of meshes) assert(mesh.count >= 0 && mesh.count <= mesh.instanceMatrix.count);
      for (let i = 0; i < worldCullable.length; i++) {
        assert(loCounts[i] <= hiCounts[i], `cull count decreased: aspect ${lo}->${hi}`);
      }
    },
  ), {seed: 130130, numRuns: 120});

  // Verify real culling happens at standard desktop aspect (16:9)
  terrain.fit(16 / 9);
  assert(meadow.count < meadow.instanceMatrix.count, 'meadow should cull off-screen/below-viewport boxes');
  assert(leaves.count < leaves.instanceMatrix.count, 'leaves should cull off-screen/below-viewport boxes');

  // Soundness: no culled instance (idx >= mesh.count) may intersect NDC [-1, 1] x [-1, 1] under any camera drift
  const angle = Math.atan2(8, 30);
  const corners = [
    [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5],
    [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5],
  ];
  const mat = new THREE.Matrix4(), worldMat = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const aspect of [0.35, 0.6, 1.0, 1.6, 2.4, 3.5]) {
    terrain.fit(aspect);
    const camera = new THREE.OrthographicCamera(-5 * aspect, 5 * aspect, 5, -5, 0.1, 100);
    const span = Math.min(1.52, aspect * 0.61), height = 0.53 + Math.min(1, span) * 0.47;
    for (const driftX of [-1, 1]) for (const driftY of [-1, 1]) {
      camera.rotation.set(-angle + driftY * 0.009, driftX * 0.02, 0, 'YXZ');
      camera.position.set(0, 0, Math.hypot(8, 30)).applyQuaternion(camera.quaternion);
      camera.updateMatrixWorld();
      const checkCulled = (mesh: THREE.InstancedMesh, parentMat?: THREE.Matrix4) => {
        for (let idx = mesh.count; idx < mesh.instanceMatrix.count; idx++) {
          mesh.getMatrixAt(idx, mat);
          if (parentMat) worldMat.multiplyMatrices(parentMat, mat);
          else worldMat.copy(mat);
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [cx, cy, cz] of corners) {
            v.set(cx, cy, cz).applyMatrix4(worldMat).project(camera);
            if (v.x < minX) minX = v.x;
            if (v.x > maxX) maxX = v.x;
            if (v.y < minY) minY = v.y;
            if (v.y > maxY) maxY = v.y;
          }
          const overlaps = maxX > -1 && minX < 1 && maxY > -1 && minY < 1;
          assert.equal(overlaps, false, `culled box visible at aspect=${aspect} drift=(${driftX},${driftY}) idx=${idx}`);
        }
      };
      for (const mesh of worldCullable) checkCulled(mesh);
      for (const sway of [-1, 1]) {
        const cloudParent = new THREE.Matrix4().compose(
          new THREE.Vector3(sway * span * 0.34, 0, 0),
          new THREE.Quaternion(),
          new THREE.Vector3(span, height, height),
        );
        checkCulled(bank, cloudParent);
      }
    }
  }
});

test('P0-2 & P1-3 · 减少动态/安静模式阴影始终刷新，单帧尖峰不锁慢速模式且持续慢渲染正常让出', () => {
  const shadowArb: fc.Arbitrary<ShadowState> = fc.record({
    initialFrame: fc.boolean(),
    dirty: fc.boolean(),
    reduced: fc.boolean(),
    wasReduced: fc.boolean(),
    slow: fc.boolean(),
    waving: fc.boolean(),
    wasWaving: fc.boolean(),
    waveSettling: fc.boolean(),
    moving: fc.boolean(),
    transitioning: fc.boolean(),
    blooming: fc.boolean(),
    tick: fc.integer({min: 0, max: 30}),
  });
  fc.assert(fc.property(shadowArb, s => {
    const out = shouldUpdateShadow(s);
    // P0-2 Repro A: any reduced-motion drawn frame (including wave/celebrate end with dirty=false) MUST refresh shadows
    if (s.reduced) assert.equal(out, true);
    // P0-2 Repro B: toggling reduced/quiet or wave start/end MUST refresh shadows
    if (s.reduced !== s.wasReduced || s.waving !== s.wasWaving) assert.equal(out, true);
    // Initial, dirty, normal-speed, or active slow-GPU transitions MUST refresh shadows
    if (s.initialFrame || s.dirty || !s.slow) assert.equal(out, true);
    if (s.waving || s.waveSettling || s.moving || s.transitioning || s.blooming) assert.equal(out, true);
    // Idle slow-GPU frames throttle to every 3rd tick
    const idleSlow = !s.initialFrame && !s.dirty && !s.reduced && !s.wasReduced && s.slow
      && !s.waving && !s.wasWaving && !s.waveSettling && !s.moving && !s.transitioning && !s.blooming;
    if (idleSlow) assert.equal(out, s.tick % 3 === 0);
  }), {seed: 130131, numRuns: 200});

  // P1-3: Single transient GC/occluded spike must NOT trigger slow-mode yielding
  const spike = createPacer();
  assert.equal(stepPacer(spike, 900, 1200, false), 0);
  assert.equal(spike.slow, false);
  assert.equal(stepPacer(spike, 12, 16, false), 0);
  assert.equal(spike.slow, false);

  // P1-3: Sustained SwiftShader slowness enters slow mode on 2nd slow frame and yields in [60, 180] ms
  const sw = createPacer();
  assert.equal(stepPacer(sw, 180, 200, false), 0);
  const y2 = stepPacer(sw, 180, 200, false);
  assert(sw.slow && y2 >= 60 && y2 <= 180);

  // P1-3: Fast GPU recovering from temporary occlusion exits slow mode within <= 4 frames via probe
  let exitedAt = -1;
  let cooled = true;
  for (let frame = 1; frame <= 6; frame++) {
    const y = stepPacer(sw, 10, 16, cooled);
    cooled = y > 0;
    if (!sw.slow && y === 0) {exitedAt = frame; break;}
  }
  assert(exitedAt > 0 && exitedAt <= 4, `pacer failed to exit slow mode promptly: exitedAt=${exitedAt}`);

  // Bounds property across arbitrary frame timings
  fc.assert(fc.property(
    fc.array(fc.tuple(
      fc.double({min: 0, max: 5000, noNaN: true}),
      fc.double({min: 0, max: 5000, noNaN: true}),
    ), {minLength: 1, maxLength: 30}),
    samples => {
      const p = createPacer();
      let isCooled = false;
      for (const [r, w] of samples) {
        const y = stepPacer(p, r, w, isCooled);
        assert(Number.isInteger(y) && (y === 0 || (y >= 60 && y <= 180)));
        assert(Number.isFinite(p.cost) && p.cost >= 0 && p.cost <= 260);
        isCooled = y > 0;
      }
    },
  ), {seed: 130132, numRuns: 100});
});

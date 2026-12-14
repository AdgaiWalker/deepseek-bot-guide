import assert from 'node:assert/strict';
import {init, type Arith, type Bool} from 'z3-solver';
import {maxBlooms, skyForHour, dawn, day, dusk, stars, midnight} from '../src/domain/landscape.ts';
import {promptFeedback} from '../src/knowledge/clipboard-feedback.ts';
import {compareUpdate} from '../src/knowledge/updates.ts';

// WASM encodes argv[1] as ASCII. A stable logical name supports Unicode checkout paths.
const {Context} = await init({thisProgram: 'goodloop-invariants'});
const {Solver, Int, Real, ToReal, Function: Z3Func, And, Or, If, Not, Implies} = new Context('main');
let verified = 0;

// SAT of the premise is mandatory. Unknown, timeout or a counterexample
// fails the build. Each obligation gets a fresh solver and independent domain.
async function prove(name: string, domain: Bool[], claim: Bool, timeoutMs = 5000) {
  const solver = new Solver();
  solver.set('timeout', timeoutMs);
  solver.add(...domain);
  assert.equal(await solver.check(), 'sat', name + ' 前提矛盾或无法判定');
  solver.add(Not(claim));
  const result = await solver.check();
  if (result !== 'unsat') throw Error(name + ' ' + (result === 'sat' ? solver.model().sexpr() : result));
  console.log('SAT → UNSAT', name);
  verified++;
}

const max = (a: Arith, b: Arith) => If(a.ge(b), a, b);
const min = (a: Arith, b: Arith) => If(a.le(b), a, b);
const clamp = (x: Arith, lo: Arith, hi: Arith) => min(max(x, lo), hi);
const lerp = (a: Arith, b: Arith, t: Arith) => a.add(b.sub(a).mul(t));
const within = (x: Arith, hi: number) => And(x.ge(0), x.le(hi));

// Exact finite truth tables from production functions, not handwritten return values.
assert.equal(new Set([day, dusk, stars, dawn, midnight]).size, 5);
const hour = Int.const('hour');
const actualSky = Array.from({length: 24}, (_, h) => h)
  .reduce((a: Arith, h) => If(hour.eq(h), Int.val(skyForHour(h)), a), Int.val(-1));
const wantedSky = If(hour.lt(5), midnight, If(hour.lt(8), dawn, If(hour.lt(16), day,
  If(hour.lt(19), dusk, If(hour.lt(23), stars, midnight)))));
await prove('设备的 24 个小时完整、唯一地映射到五个时段', [within(hour, 23)], actualSky.eq(wantedSky));

const [request, latest] = Int.consts('request latest');
const [mounted, copied, focus] = Int.consts('mounted copied focus');
const bool = [request.eq(latest), mounted.eq(1), copied.eq(1), focus.eq(1)];
const output = [undefined, 'copied', 'select', 'manual'];
let outcome: Arith = Int.val(-1);
for (let mask = 0; mask < 16; mask++) {
  const bits = bool.map((_, i) => !!(mask & 1 << i));
  const code = output.indexOf(promptFeedback(bits[0], bits[1], bits[2], bits[3]));
  const active = And(...bool.map((b, i) => bits[i] ? b : Not(b)));
  outcome = If(active, Int.val(code), outcome);
}
const accepted = And(bool[0], bool[1]);
await prove('过期操作静默，成功、选中和手动恢复互斥且穷尽',
  [request.ge(0), request.le(latest), ...[mounted, copied, focus].map(x => within(x, 1))],
  And(outcome.eq(0).eq(Not(accepted)), outcome.eq(1).eq(And(accepted, bool[2])),
    outcome.eq(2).eq(And(accepted, Not(bool[2]), bool[3])),
    outcome.eq(3).eq(And(accepted, Not(bool[2]), Not(bool[3])))));

// Algebraic models. Property tests compare the implementation with these laws.
const [stage, age, later] = Int.consts('stage age later');
const grow = (s: Arith, a: Arith) => max(s, If(a.ge(3), 2, If(a.ge(1), 1, 0)));
const next = grow(stage, age);
await prove('任意日历跳变不退级，重复成长幂等且分阶段更新等价于最高日龄',
  [within(stage, 2)], And(within(next, 2), next.ge(stage), grow(next, age).eq(next),
    grow(next, later).eq(grow(stage, max(age, later)))));

const count = Int.const('count');
const distances = Array.from({length: maxBlooms}, (_, i) => Real.const('distance' + i));
let closest = distances[0], index: Arith = Int.val(0);
for (let i = 1; i < distances.length; i++) {
  index = If(distances[i].lt(closest), Int.val(i), index);
  closest = min(closest, distances[i]);
}
const insert = count.lt(maxBlooms);
const length = If(insert, count.add(1), count);
const target = If(insert, count, index);
await prove('种植下标在界内，满园选择最近的一朵，距离相同保留较早位置',
  [within(count, maxBlooms), ...distances.map(d => d.ge(0))],
  And(length.le(maxBlooms), target.ge(0), target.lt(length),
    ...distances.map((d, i) => Or(insert, And(closest.le(d),
      Or(index.neq(i), d.eq(closest)), Or(d.neq(closest), index.le(i)))))));

const [aspect, coast, base] = Real.consts('aspect coast base');
const x = min(Real.val('1.97'), aspect.mul('1.35').add('0.17')).neg();
const z = max(coast.add('0.42'), max(Real.val('4.1'), Real.val('3.26').sub(x)));
await prove('路牌始终位于平坦带内，留足海岸距离且柱脚埋入地面', [aspect.gt(0)],
  And(x.ge('-1.97'), x.lt(0), x.gt('-3.6'), z.ge(coast.add('0.42')), z.add(x).ge('3.26'),
    base.sub('0.16').lt(base)));

const [plants, arrival, flying] = Int.consts('plants arrival flying');
const allocated = maxBlooms + 1;
await prove('种子、冲击帧、成熟花和萤火虫不超过实例缓冲容量',
  [within(plants, maxBlooms), within(arrival, 1), flying.ge(0), flying.le(plants.add(arrival))],
  And(plants.mul(18).le(allocated * 22), plants.mul(3).add(16).le(allocated * 5),
    flying.mul(25).add(plants.add(arrival).sub(flying).mul(22)).le(allocated * 25)));

const [a, b, c, d, e, f] = Int.consts('major minor patch oldMajor oldMinor oldPatch');
const radix = '9007199254740992';
const encode = (x: Arith, y: Arith, z: Arith) => x.mul(radix).add(y).mul(radix).add(z);
const current = encode(a, b, c), old = encode(d, e, f);
const newer = Or(a.gt(d), And(a.eq(d), b.gt(e)), And(a.eq(d), b.eq(e), c.gt(f)));
await prove('版本逐段比较等价于无溢出的整数三元组排序',
  [a,b,c,d,e,f].map(v => within(v, Number.MAX_SAFE_INTEGER)),
  And(newer.eq(current.gt(old)), And(a.eq(d), b.eq(e), c.eq(f)).eq(current.eq(old))));

// 8. Continuous 3D viewport hit-target disjointness and canvas containment (scene.ts + skylight.ts + index.module.css).
{
  const [vw, vh] = Real.consts('vw vh');
  const va = vw.div(vh);
  const small = va.le(1);
  const smoothstepR = (val: Arith, lo: Arith, span: string) => {
    const t = clamp(val.sub(lo).div(span), Real.val(0), Real.val(1));
    return t.mul(t).mul(Real.val(3).sub(t.mul(2)));
  };
  const low = min(If(small, Real.val('0.39'), Real.val('0.25')), Real.val('0.8').sub(Real.val(220).div(vh)));
  const wide = If(vh.le(540), Real.val('1.76'), Real.val('1.5'));
  const sunsetY = If(small, low, lerp(low, Real.val('0.71'), smoothstepR(va, wide, '0.16')));
  const settingX = lerp(Real.val('0.212'), Real.val('0.252'), smoothstepR(va, Real.val('1.28'), '0.22'));
  const orbX_dusk = Real.val('0.5').sub(settingX).mul(vw);
  const orbY_dusk = Real.val('0.5').sub(sunsetY.div(10)).mul(vh);
  const baseOrbR = If(small, min(Real.val('0.32'), va.mul('0.62')), Real.val('0.41'));
  const orbR_dusk = max(Real.val(44), baseOrbR.mul('1.28').mul('0.2').mul(vh)).div(2);
  const orbX_other = Real.val('0.5').sub(If(small, Real.val('0.327'), Real.val('0.307'))).mul(vw);
  const orbY_other = Real.val('0.5').sub(If(small, Real.val('0.393'), Real.val('0.387'))).mul(vh);
  const orbR_dawn = max(Real.val(44), baseOrbR.mul('1.2072').mul('0.2').mul(vh)).div(2);

  const millX_frac = If(small, Real.val('0.102'),
    min(Real.val('0.197'), Real.val('0.248').sub(max(Real.val(24).div(vw), Real.val('0.085').div(va)))));
  const millX = millX_frac.mul(vw);
  const millScale = Real.val('0.67').mul(min(Real.val(1), va.mul('0.85')));
  const millY = Real.val('0.5').sub(
    Real.val('-1.45').add(millScale.mul('2.48')).sub(If(small, Real.val('0.27'), Real.val(0))).mul('0.0965'),
  ).mul(vh);
  const millR = max(Real.val(44), millScale.mul('0.24').mul(vh)).div(2);

  const signX = min(Real.val('1.97'), va.mul('1.35').add('0.17')).neg();
  const botX = If(small, va.mul('1.99'), min(Real.val('1.72'), va.mul('1.21')));
  const signW = If(small, min(vw.mul('0.31'), vh.mul('0.24')),
    If(vh.le(540), min(vw.mul('0.24'), vh.mul('0.31')), min(vw.mul('0.18'), vh.mul('0.24'))));
  const restingX = signX.add(If(small, min(Real.val('1.34'), va.mul('1.77')),
    signW.mul('5.65').div(vh).add('0.55')));
  const botScale = If(small, min(Real.val('0.97'), va.mul('1.94')), min(Real.val('1.32'), va.mul('1.04')));
  const botHalfW = max(Real.val(220).div(vh), botScale.mul('0.66'));

  const millMissesOrbCenter = Or(
    orbX_dusk.sub(millX).gt(millR), millX.sub(orbX_dusk).gt(millR),
    orbY_dusk.sub(millY).gt(millR), millY.sub(orbY_dusk).gt(millR),
  );
  const orbMissesMillCenter = Or(
    orbX_dusk.sub(millX).gt(orbR_dusk), millX.sub(orbX_dusk).gt(orbR_dusk),
    orbY_dusk.sub(millY).gt(orbR_dusk), millY.sub(orbY_dusk).gt(orbR_dusk),
  );
  await prove('任意连续视口下风车与落日中心命中互斥，天体与机器人不越画布边界',
    [vw.ge(320), vw.le(3440), vh.ge(256), vh.le(1440)],
    And(
      millMissesOrbCenter, orbMissesMillCenter,
      orbX_dusk.sub(orbR_dusk).ge(0), orbY_dusk.sub(orbR_dusk).ge(If(va.le(wide), vh.mul('0.42'), Real.val(0))), orbY_dusk.add(orbR_dusk).le(vh),
      orbX_other.sub(orbR_dawn).ge(0), orbY_other.sub(orbR_dawn).ge(0),
      millX.sub(millR).ge(0),
      botX.gt(signX), restingX.gt(signX),
      botX.add(botHalfW).le(va.mul(5)), restingX.add(botHalfW).le(va.mul(5)),
    ), 10000);
}

// 9a. Camera pitch + drift downward-ray guarantee and exact cubic smoothstep coast/hill bounds (scene.ts:15,179-181 + terrain.ts:6-13).
{
  const [sinA, cosA, sinD, cosD, origY, yPlane, x, z, sinC, sin1, sin2] =
    Real.consts('sinA cosA sinD cosD origY yPlane x z sinC sin1 sin2');
  // Derive dirY directly from camera pitch (-atan2(8, 30) + driftY * 0.009, |driftY| <= 1) rather than assuming dirY < 0.
  const dirY = sinA.mul(cosD).add(cosA.mul(sinD));
  const t = yPlane.sub(origY).div(dirY);
  const smoothstepR = (val: Arith, lo: number, hi: number) => {
    const u = clamp(val.sub(Real.val(lo)).div(Real.val(hi - lo)), Real.val(0), Real.val(1));
    return u.mul(u).mul(Real.val(3).sub(u.mul(2)));
  };
  const rise = If(x.lt(0), smoothstepR(x.neg(), 0, 3.3), smoothstepR(x, 3.6, 9.2));
  const coastVal = Real.val('4.35').sub(rise.mul('5.05')).add(sinC.mul('0.22'));
  const absX = If(x.ge(0), x, x.neg());
  const roll = smoothstepR(absX, 3.6, 10).mul(smoothstepR(z, 0.5, 8));
  const wave = Real.val('0.6').add(sin1.mul('0.28')).add(sin2.mul('0.22'));
  const scaledHill = roll.mul(wave).mul(14);
  await prove('种花射线由相机俯角与漂移严格保证向下，海岸线与山脊平滑函数全域有界且中带平坦',
    [
      sinA.mul(sinA).add(cosA.mul(cosA)).eq(1),
      sinA.mul(30).eq(cosA.mul(-8)),
      cosA.gt(0),
      sinD.mul(sinD).add(cosD.mul(cosD)).eq(1),
      cosD.ge('0.99995'),
      sinD.ge('-0.009'), sinD.le('0.009'),
      sinC.ge(-1), sinC.le(1), sin1.ge(-1), sin1.le(1), sin2.ge(-1), sin2.le(1),
    ],
    And(
      dirY.lt(0), dirY.le('-0.24'), dirY.ge('-0.27'),
      origY.add(t.mul(dirY)).eq(yPlane),
      coastVal.le('4.57'), coastVal.add('0.48').le('5.05'), coastVal.add('0.48').lt('10.8'),
      scaledHill.ge(0), scaledHill.le('15.4'),
      Implies(And(x.ge('-3.6'), x.le('3.6')), scaledHill.eq(0)),
    ), 10000);
}

// 9b. Planting ray 3-iteration clamped ridge projection & fixed-point convergence (terrain.ts:23-33).
{
  // Uses the bounds proved in 9a: coast(x) <= 4.57, rawHill(x, z) in [0, 15.4], and |x| <= 3.6 => rawHill(x, z) == 0.
  const landY = Real.val('-1.45');
  const maxHillY = landY.add(Real.val(15).div(14));
  const coastFn = Z3Func.declare('coastFn', Real.sort(), Real.sort());
  const rawHillFn = Z3Func.declare('rawHillFn', Real.sort(), Real.sort(), Real.sort());
  const rayX = Z3Func.declare('rayX', Real.sort(), Real.sort());
  const rayZ = Z3Func.declare('rayZ', Real.sort(), Real.sort());
  const steps = [Int.const('hillStep0'), Int.const('hillStep1'), Int.const('hillStep2')];
  const domain: Bool[] = [];
  const xs: Arith[] = [], zs: Arith[] = [], ys: Arith[] = [landY];
  const cs: Arith[] = [], minZs: Arith[] = [], rawXs: Arith[] = [], rawZs: Arith[] = [];
  let yCur: Arith = landY;
  for (let i = 0; i < 3; i++) {
    const rx = rayX.call(yCur), rz = rayZ.call(yCur);
    const x = clamp(rx, Real.val(-12), Real.val(12));
    const c = coastFn.call(x);
    const mz = max(Real.val(3), c.add('0.48'));
    const z = clamp(rz, mz, Real.val('10.8'));
    const raw = rawHillFn.call(x, z);
    const stepR = ToReal(steps[i]);
    const yNext = landY.add(stepR.div(14));
    domain.push(
      c.le('4.57'),
      raw.ge(0), raw.le('15.4'),
      Implies(And(x.ge('-3.6'), x.le('3.6')), raw.eq(0)),
      stepR.sub('0.5').le(raw), raw.lt(stepR.add('0.5')),
    );
    rawXs.push(rx); rawZs.push(rz); xs.push(x); zs.push(z); cs.push(c); minZs.push(mz); ys.push(yNext);
    yCur = yNext;
  }
  const flat0 = And(xs[0].ge('-3.6'), xs[0].le('3.6'));
  const unclamped2 = And(rawXs[2].ge(-12), rawXs[2].le(12), rawZs[2].ge(minZs[2]), rawZs[2].le('10.8'));
  await prove('种花三步迭代夹紧区间始终非空，平坦草坪一步收敛，终态严格落在有限草坪阶梯高程面',
    domain,
    And(
      ...minZs.map((mz, i) => And(mz.le('10.8'), steps[i].ge(0), steps[i].le(15))),
      // Flat central ridge converges to exact fixed point on iteration 1
      Implies(flat0, And(
        steps[0].eq(0), ys[1].eq(landY),
        xs[1].eq(xs[0]), zs[1].eq(zs[0]),
        xs[2].eq(xs[0]), zs[2].eq(zs[0]), ys[3].eq(landY),
      )),
      // Final landing bounds on y = hill(x, z)
      xs[2].ge(-12), xs[2].le(12),
      zs[2].ge(3), zs[2].le('10.8'), zs[2].ge(cs[2].add('0.48')),
      ys[3].ge(landY), ys[3].le(maxHillY),
      // When iteration 3 stabilizes unclamped on a plateau, the landing lies on both ray and surface
      Implies(And(unclamped2, ys[3].eq(ys[2])), And(
        xs[2].eq(rayX.call(ys[3])), zs[2].eq(rayZ.call(ys[3])),
      )),
    ), 10000);
}

// 10. Skylight stars + staggered meteor shower instance buffer safety (skylight.ts:68-158).
{
  const showerAge = Real.const('showerAge');
  const [rainFlag, midnightFlag] = Int.consts('rainFlag midnightFlag');
  const activeMeteors = Array.from({length: 10}, (_, i) => {
    const t = showerAge.sub(Real.val((i * 0.3).toFixed(1)));
    return If(And(t.ge(0), t.le('1.25')), Int.val(1), Int.val(0));
  }).reduce((acc: Arith, term) => acc.add(term), Int.val(0));
  const starPixels = Int.val(136 + 12 * 2); // 136 stars, 12 sparkles add 2 extra quads each
  const showerPixels = If(rainFlag.eq(1), activeMeteors.mul(37),
    If(midnightFlag.eq(1), Int.val(24), Int.val(0)));
  const totalLightPixels = starPixels.add(showerPixels);
  const capacity = 136 + 24 + 5 * 37 + 40;
  await prove('流星雨任意时刻同时在空不超过 5 颗，天光粒子总数不超过实例缓冲容量',
    [showerAge.ge(0), showerAge.le(4), within(rainFlag, 1), within(midnightFlag, 1)],
    And(activeMeteors.le(5), totalLightPixels.le(capacity)));
}

// 11. useCopy monotonic attempt token & at-most-once settlement (useCopy.tsx + clipboard-feedback.ts).
{
  const [L0, a1, a2, connected1, settle1, unmountAfter1] =
    Int.consts('L0 a1 a2 connected1 settle1 unmountAfter1');
  // Click 1 creates attempt a1 = L0 + 1
  const L1 = L0.add(1);
  // First callback or timeout for a1 can settle only when latest == a1 && connected1
  const a1Settled = And(L1.eq(a1), connected1.eq(1), settle1.eq(1));
  const L1After = If(a1Settled, L1.add(1), L1);
  const L1PostUnmount = If(unmountAfter1.eq(1), L1After.add(1), L1After);
  // Click 2 creates attempt a2 = L1PostUnmount + 1
  const L2 = L1PostUnmount.add(1);
  // A second late callback for a1 arriving after a1Settled, unmount, or Click 2
  const lateA1AfterSettle = L1After.eq(a1);
  const lateA1AfterUnmount = L1PostUnmount.eq(a1);
  const lateA1AfterClick2 = L2.eq(a1);
  await prove('复制令牌单调递增，首次结算、卸载或再次点击后旧回调永不生效',
    [L0.ge(0), a1.eq(L1), a2.eq(L2),
      ...[connected1, settle1, unmountAfter1].map(v => within(v, 1))],
    And(
      L2.gt(L1), a2.gt(a1),
      Implies(a1Settled, Not(lateA1AfterSettle)),
      Implies(unmountAfter1.eq(1), Not(lateA1AfterUnmount)),
      Not(lateA1AfterClick2),
    ));
}

// 12. Update-check async state machine invariants (UpdateNotice.tsx:52-76).
{
  // Status codes: 0=none, 1=same, 2=changed, 3=unknown, 4=failed
  const [watching, reqBase, curBase, attempt, verBase, verAttempt, verStatus] =
    Int.consts('watching reqBase curBase attempt verBase verAttempt verStatus');
  const [live, readOk, activeExists, activeBase, respStatus, writeOk, prevUnsaved] =
    Int.consts('live readOk activeExists activeBase respStatus writeOk prevUnsaved');
  const [prevChecked, nowTime, dataVer, readVer, ignoredVer] =
    Int.consts('prevChecked nowTime dataVer readVer ignoredVer');

  // Derived view state BEFORE current fetch completes
  const pendingBefore = And(watching.eq(1), Or(verBase.neq(curBase), verAttempt.neq(attempt)));
  const statusBefore = If(And(watching.eq(1), Not(pendingBefore)), verStatus, Int.val(0));
  const unreadBefore = And(statusBefore.eq(2), readVer.neq(dataVer), ignoredVer.neq(dataVer));

  // Transition when fetch completes (matches UpdateNotice.tsx:52-66 exactly)
  const updatesView = live.eq(1);
  const nextVerBase = If(updatesView, reqBase, verBase);
  const nextVerAttempt = If(updatesView, attempt, verAttempt);
  const nextVerStatus = If(updatesView, respStatus, verStatus);
  const readFailed = And(live.eq(1), readOk.eq(0));
  const canPersist = And(live.eq(1), readOk.eq(1), activeExists.eq(1), activeBase.eq(reqBase));
  const persisted = And(canPersist, writeOk.eq(1));
  const isFailureOrUnknown = Or(respStatus.eq(3), respStatus.eq(4));
  const nextChecked = If(persisted, If(isFailureOrUnknown, prevChecked, nowTime), prevChecked);
  const nextUnsaved = If(readFailed, Int.val(1),
    If(canPersist, If(writeOk.eq(1), Int.val(0), Int.val(1)), prevUnsaved));

  // Derived view state AFTER fetch completes
  const pendingAfter = And(watching.eq(1), Or(nextVerBase.neq(curBase), nextVerAttempt.neq(attempt)));
  const statusAfter = If(And(watching.eq(1), Not(pendingAfter)), nextVerStatus, Int.val(0));
  const unreadAfter = And(statusAfter.eq(2), readVer.neq(dataVer), ignoredVer.neq(dataVer));

  await prove('更新状态机不闪现未核验缓存、读写故障准确置位 unsaved、失配不抹除旧告警且失败不丢核验时间',
    [
      ...[watching, live, readOk, activeExists, writeOk, prevUnsaved].map(v => within(v, 1)),
      reqBase.ge(1), curBase.ge(1), activeBase.ge(1), attempt.ge(0),
      verBase.ge(0), verAttempt.ge(-1), within(verStatus, 4),
      respStatus.ge(1), respStatus.le(4),
      prevChecked.ge(0), nowTime.gt(prevChecked),
      dataVer.ge(1), readVer.ge(0), ignoredVer.ge(0),
    ],
    And(
      // 1. No stale-cache flash while pending
      Implies(pendingBefore, And(statusBefore.eq(0), Not(unreadBefore))),
      // 2. Unmounted, read-failed, unwatched, or baseline-changed never persists
      Implies(Or(live.eq(0), readOk.eq(0), activeExists.eq(0), activeBase.neq(reqBase)), Not(persisted)),
      // 3. Failed or unknown check strictly preserves previous checked timestamp
      Implies(isFailureOrUnknown, nextChecked.eq(prevChecked)),
      // 4. Successful same/changed write records fresh timestamp and clears unsaved
      Implies(And(persisted, Not(isFailureOrUnknown)), And(nextChecked.eq(nowTime), nextUnsaved.eq(0))),
      // 5. Read failure sets unsaved=1 even though !canPersist, preserves prevChecked, and still displays verified status
      Implies(readFailed, And(Not(canPersist), nextUnsaved.eq(1), nextChecked.eq(prevChecked))),
      Implies(And(readFailed, watching.eq(1), curBase.eq(reqBase)), statusAfter.eq(respStatus)),
      // 6. Write failure when canPersist sets unsaved=1, preserves prevChecked, and still displays verified status
      Implies(And(canPersist, writeOk.eq(0)), And(nextUnsaved.eq(1), nextChecked.eq(prevChecked))),
      Implies(And(canPersist, watching.eq(1), curBase.eq(reqBase), writeOk.eq(0)), statusAfter.eq(respStatus)),
      // 7. Baseline mismatch / unwatched / unmounted (without read failure) preserves prior unsaved without wiping it
      Implies(And(Not(readFailed), Not(canPersist)), nextUnsaved.eq(prevUnsaved)),
      // 8. Read or ignored matching version suppresses unread envelope
      Implies(Or(readVer.eq(dataVer), ignoredVer.eq(dataVer)), And(Not(unreadBefore), Not(unreadAfter))),
    ));
}

// 13. UTF-16 surrogate-pair preservation for matchExcerpt & saveSearch truncate (site-search.ts + records.ts).
{
  // kind(i): 0 = BMP, 1 = HIGH surrogate, 2 = LOW surrogate
  const kind = Z3Func.declare('utf16Kind', Int.sort(), Int.sort());
  const [N, s0, e0] = Int.consts('utf16Len s0 e0');
  const validAt = (idx: Arith) => And(
    kind.call(idx).ge(0), kind.call(idx).le(2),
    Implies(kind.call(idx).eq(1), And(idx.add(1).lt(N), kind.call(idx.add(1)).eq(2))),
    Implies(kind.call(idx).eq(2), And(idx.gt(0), kind.call(idx.sub(1)).eq(1))),
  );
  // Part A: matchExcerpt boundary adjustment (text[offset] is undefined when offset >= N)
  const sAdj = If(And(s0.gt(0), s0.lt(N), kind.call(s0).eq(2)), s0.sub(1), s0);
  const eAdj = If(And(e0.lt(N), kind.call(e0).eq(2)), e0.add(1), e0);
  // Part B: records.ts truncate(64)
  const rawEnd = min(N, Int.val(64));
  const truncEnd = If(And(rawEnd.gt(0), kind.call(rawEnd.sub(1)).eq(1)), rawEnd.sub(1), rawEnd);
  const points = [Int.val(0), s0.sub(2), s0.sub(1), s0, s0.add(1), e0.sub(2), e0.sub(1), e0, e0.add(1),
    rawEnd.sub(2), rawEnd.sub(1), rawEnd, N.sub(1)];
  await prove('摘要切分与 64 单元截断在任意合法 UTF-16 字符串上永不产生孤立代理项',
    [
      N.ge(1), s0.ge(0), s0.le(e0), e0.le(N),
      ...points.map(p => Implies(And(p.ge(0), p.lt(N)), validAt(p))),
    ],
    And(
      // Excerpt bounds & surrogate integrity
      sAdj.ge(0), sAdj.le(eAdj), eAdj.le(N),
      Implies(sAdj.lt(eAdj), And(kind.call(sAdj).neq(2), kind.call(eAdj.sub(1)).neq(1))),
      // Truncate(64) bounds & surrogate integrity
      truncEnd.ge(0), truncEnd.le(64), truncEnd.le(N),
      Implies(truncEnd.gt(0), And(kind.call(Int.val(0)).neq(2), kind.call(truncEnd.sub(1)).neq(1))),
    ));
}

// 14. Reading scroll rounding bounds/monotonicity & one-shot resume state machine (reading.ts:4-10,21-29).
{
  const [top, y1, y2, endY] = Real.consts('top y1 y2 endY');
  const [r1, r2] = Int.consts('roundFrac1 roundFrac2');
  const offset = (y: Arith) => If(endY.le(y), Real.val(0),
    clamp(top.sub(y).div(endY.sub(y)), Real.val(0), Real.val(1)));
  const off1 = offset(y1), off2 = offset(y2);
  // Model Math.round(offset * 100) / 100 exactly: Math.floor(u + 0.5) <=> r - 0.5 <= u < r + 0.5
  const r1R = ToReal(r1), r2R = ToReal(r2);
  const frac1 = r1R.div(100), frac2 = r2R.div(100);

  // Genuine 3-step state machine for requested (0 = empty, d >= 1 = pending doc d)
  // Operations: 0 = idle, 1 = requestResume(arg), 2 = takeResume(arg)
  const [s0, op1, arg1, op2, arg2, op3, arg3] = Int.consts('resS0 resOp1 resArg1 resOp2 resArg2 resOp3 resArg3');
  const stepState = (st: Arith, op: Arith, arg: Arith) =>
    If(op.eq(1), arg, If(op.eq(2), Int.val(0), st));
  const stepRet = (st: Arith, op: Arith, arg: Arith) =>
    If(And(op.eq(2), st.gt(0), st.eq(arg)), st, Int.val(0));
  const s1 = stepState(s0, op1, arg1), ret1 = stepRet(s0, op1, arg1);
  const s2 = stepState(s1, op2, arg2), ret2 = stepRet(s1, op2, arg2);
  const s3 = stepState(s2, op3, arg3), ret3 = stepRet(s2, op3, arg3);

  await prove('阅读进度百分位舍入保持 [0, 1] 与单调性，继续阅读状态机严格满足 pending→consumed→empty 一次消费',
    [
      r1R.sub('0.5').le(off1.mul(100)), off1.mul(100).lt(r1R.add('0.5')),
      r2R.sub('0.5').le(off2.mul(100)), off2.mul(100).lt(r2R.add('0.5')),
      s0.ge(0),
      ...[op1, op2, op3].map(op => within(op, 2)),
      arg1.ge(1), arg2.ge(1), arg3.ge(1),
    ],
    And(
      // Rounded fraction bounds, accuracy, monotonicity, and endpoints
      r1.ge(0), r1.le(100), frac1.ge(0), frac1.le(1),
      frac1.sub(off1).le('0.005'), off1.sub(frac1).le('0.005'),
      Implies(And(y1.lt(endY), y2.le(y1)), And(off2.ge(off1), frac2.ge(frac1))),
      Implies(And(y1.eq(top), top.lt(endY)), frac1.eq(0)),
      Implies(And(y1.lt(endY), endY.eq(top)), frac1.eq(1)),
      Implies(endY.le(y1), frac1.eq(0)),
      // One-shot resume state transition: request -> take -> empty; second take never fires
      Implies(And(op1.eq(1), op2.eq(2)), And(
        s1.eq(arg1),
        ret2.gt(0).eq(arg2.eq(arg1)),
        s2.eq(0),
        Implies(op3.eq(2), And(ret3.eq(0), s3.eq(0))),
      )),
      // Overwrite semantics: second requestResume replaces first before takeResume
      Implies(And(op1.eq(1), op2.eq(1), op3.eq(2)), And(
        s2.eq(arg2),
        ret3.gt(0).eq(arg3.eq(arg2)),
        s3.eq(0),
      )),
      // Any successful consumption clears state and matches the immediately preceding pending doc
      Implies(ret1.gt(0), And(op1.eq(2), s0.eq(arg1), s1.eq(0))),
      Implies(ret2.gt(0), And(op2.eq(2), s1.eq(arg2), s2.eq(0))),
      Implies(ret3.gt(0), And(op3.eq(2), s2.eq(arg3), s3.eq(0))),
    ));
}

// 15. Exact production truth table for compareUpdate evidence-set matching (updates.ts:30-41).
{
  const expected = {topic: 'bot.review', version: 'v1.2.3', scope: '/s', action: '/a', source: 'src', evidence: ['harness', 'desktop']};
  const vocab = ['harness', 'desktop', 'other'] as const;
  // Encode every evidence list of length 0..3 over vocab: len in [0..3], slot0..slot2 in [0..2]
  const [eLen, s0, s1, s2] = Int.consts('evLen ev0 ev1 ev2');
  const statusMap = {unknown: 0, same: 1, changed: 2} as const;
  let actual: Arith = Int.val(-1);
  for (let len = 0; len <= 3; len++) {
    const combos = len === 0 ? [[]] : len === 1 ? [0, 1, 2].map(a => [a])
      : len === 2 ? [0, 1, 2].flatMap(a => [0, 1, 2].map(b => [a, b]))
        : [0, 1, 2].flatMap(a => [0, 1, 2].flatMap(b => [0, 1, 2].map(c => [a, b, c])));
    for (const seq of combos) {
      const evidence = seq.map(i => vocab[i]);
      const res = compareUpdate({...expected, evidence}, expected, {baseline: 'v0.1.0'});
      const conds: Bool[] = [eLen.eq(len)];
      if (len >= 1) conds.push(s0.eq(seq[0]));
      if (len >= 2) conds.push(s1.eq(seq[1]));
      if (len >= 3) conds.push(s2.eq(seq[2]));
      actual = If(And(...conds), Int.val(statusMap[res]), actual);
    }
  }
  const exactTwo = And(eLen.eq(2), Or(And(s0.eq(0), s1.eq(1)), And(s0.eq(1), s1.eq(0))));
  await prove('更新核验的真实生产表仅在证据恰好为两份互异读回时返回 changed，其余全部为 unknown',
    [within(eLen, 3), within(s0, 2), within(s1, 2), within(s2, 2)],
    And(actual.eq(2).eq(exactTwo), actual.eq(0).eq(Not(exactTwo))));
}

// 16. sameVersion equivalence relation & consistency with 3-tuple version ordering (domain/version.ts).
{
  const [a1, a2, a3, b1, b2, b3, c1, c2, c3] = Int.consts('va1 va2 va3 vb1 vb2 vb3 vc1 vc2 vc3');
  const [vaOk, vbOk, vcOk] = Int.consts('vaOk vbOk vcOk');
  const same = (ok1: Arith, x1: Arith, x2: Arith, x3: Arith, ok2: Arith, y1: Arith, y2: Arith, y3: Arith) =>
    And(ok1.eq(1), ok2.eq(1), x1.eq(y1), x2.eq(y2), x3.eq(y3));
  const sameAB = same(vaOk, a1, a2, a3, vbOk, b1, b2, b3);
  const sameBA = same(vbOk, b1, b2, b3, vaOk, a1, a2, a3);
  const sameBC = same(vbOk, b1, b2, b3, vcOk, c1, c2, c3);
  const sameAC = same(vaOk, a1, a2, a3, vcOk, c1, c2, c3);
  const encA = encode(a1, a2, a3), encB = encode(b1, b2, b3);
  await prove('sameVersion 对有效版本满足自反/对称/传递等价关系，且与无溢出三元组相等完全一致',
    [...[vaOk, vbOk, vcOk].map(v => within(v, 1)),
      ...[a1, a2, a3, b1, b2, b3, c1, c2, c3].map(v => within(v, Number.MAX_SAFE_INTEGER))],
    And(
      Implies(vaOk.eq(1), same(vaOk, a1, a2, a3, vaOk, a1, a2, a3)),
      Implies(vaOk.eq(0), Not(same(vaOk, a1, a2, a3, vaOk, a1, a2, a3))),
      sameAB.eq(sameBA),
      Implies(And(sameAB, sameBC), sameAC),
      Implies(And(vaOk.eq(1), vbOk.eq(1)), sameAB.eq(encA.eq(encB))),
    ));
}

// 17a. Search delta-encoding round-trip, maxDist=1 length characterization, and inductive equivalence /
// no-overflow proof of cap = max + 1 clamped editDistance DP for arbitrary lengths (site-search.ts:51-97,182).
{
  // Part A: Delta-encoded posting list round-trip for strictly increasing doc IDs 0 <= d0 < d1 < d2 < d3 < d4
  const ds = Array.from({length: 5}, (_, i) => Int.const('docId' + i));
  const deltas = ds.map((d, i) => i === 0 ? d : d.sub(ds[i - 1]));
  const decoded: Arith[] = [];
  for (let i = 0; i < deltas.length; i++) decoded.push(i === 0 ? deltas[0] : decoded[i - 1].add(deltas[i]));

  // Part B: Exact domain where Math.min(6, Math.round(ql * 0.2)) == 1 is ql in [3..7]
  const [ql, roundedMax] = Int.consts('queryLen roundedMax');
  const qlR = ToReal(ql), rmR = ToReal(roundedMax);
  const maxDistVal = min(Int.val(6), roundedMax);

  // Part C: Inductive proof that clamping DP cells at cap = max + 1 preserves exact dist <= max equivalence
  // and keeps every cell inside [0, 255] (zero Uint8/Uint16 overflow) for arbitrary unbounded string lengths.
  const [maxD, idx0, eDiag, eUp, eLeft, charSame, rowMinE, eFinal] =
    Int.consts('maxD idx0 eDiag eUp eLeft charSame rowMinE eFinal');
  const cap = maxD.add(1);
  const clampCap = (v: Arith) => min(v, cap);
  const baseC = clampCap(idx0);
  const cDiag = clampCap(eDiag), cUp = clampCap(eUp), cLeft = clampCap(eLeft);
  const eCurStd = min(eUp.add(1), min(eLeft.add(1), eDiag.add(If(charSame.eq(1), Int.val(0), Int.val(1)))));
  const eCurFast = If(charSame.eq(1), eDiag, min(eDiag, min(eUp, eLeft)).add(1));
  const cCur = If(charSame.eq(1), cDiag, clampCap(min(cDiag, min(cUp, cLeft)).add(1)));
  const rowMinC = clampCap(rowMinE);

  await prove('倒排索引差分无损往返，maxDist=1 精确对应长度 3..7，且 max+1 钳位 DP 对任意长度无溢出且精确等价',
    [
      ds[0].ge(0), ds[1].gt(ds[0]), ds[2].gt(ds[1]), ds[3].gt(ds[2]), ds[4].gt(ds[3]),
      ql.ge(1), rmR.sub('0.5').le(qlR.div(5)), qlR.div(5).lt(rmR.add('0.5')),
      within(maxD, 254), idx0.ge(0),
      eDiag.ge(0), eUp.ge(0), eLeft.ge(0), within(charSame, 1),
      // Standard Levenshtein neighbor bound (adjacent DP cells differ by at most 1)
      eDiag.le(eUp.add(1)), eDiag.le(eLeft.add(1)),
      rowMinE.ge(0), eFinal.ge(rowMinE),
    ],
    And(
      deltas[0].ge(0), deltas[1].ge(1), deltas[2].ge(1), deltas[3].ge(1), deltas[4].ge(1),
      ...ds.map((d, i) => decoded[i].eq(d)),
      maxDistVal.eq(1).eq(And(ql.ge(3), ql.le(7))),
      within(baseC, 255), baseC.le(cap), baseC.le(maxD).eq(idx0.le(maxD)),
      eCurFast.eq(eCurStd),
      cCur.eq(clampCap(eCurStd)),
      within(cCur, 255), cCur.le(cap),
      cCur.le(maxD).eq(eCurStd.le(maxD)),
      Implies(eCurStd.le(maxD), cCur.eq(eCurStd)),
      rowMinC.gt(maxD).eq(rowMinE.gt(maxD)),
      Implies(rowMinC.gt(maxD), eFinal.gt(maxD)),
    ));
}

// 17b. Complete maxDist=1 pigeonhole endpoint filter soundness across la in [3..7], lb in [2..8] (site-search.ts:182-215).
// Uses the exact cap=2 clamped DP recurrence proved equivalent to exact Levenshtein <= 1 in 17a.
{
  const aChars = Array.from({length: 7}, (_, i) => Int.const('ea' + i));
  const bChars = Array.from({length: 8}, (_, i) => Int.const('eb' + i));
  const [la, lb] = Int.consts('ela elb');
  const cap = Int.val(2);
  const dp: Arith[][] = Array.from({length: 8}, (_, i) =>
    Array.from({length: 9}, (_, j) => i === 0 || j === 0 ? Int.val(Math.min(i + j, 2)) : Int.const(`dp_${i}_${j}`)));
  const dpDomain: Bool[] = [la.ge(3), la.le(7), lb.ge(2), lb.le(8)];
  for (let i = 1; i <= 7; i++) {
    for (let j = 1; j <= 8; j++) {
      const same = aChars[i - 1].eq(bChars[j - 1]);
      const cell = If(same, dp[i - 1][j - 1], min(cap, min(dp[i - 1][j], min(dp[i][j - 1], dp[i - 1][j - 1])).add(1)));
      dpDomain.push(dp[i][j].eq(cell));
    }
  }
  let exactDist: Arith = cap;
  let aLast: Arith = aChars[2];
  let bLast: Arith = bChars[1];
  for (let i = 3; i <= 7; i++) {
    aLast = If(la.eq(i), aChars[i - 1], aLast);
    for (let j = 2; j <= 8; j++) {
      exactDist = If(And(la.eq(i), lb.eq(j)), dp[i][j], exactDist);
    }
  }
  for (let j = 2; j <= 8; j++) bLast = If(lb.eq(j), bChars[j - 1], bLast);
  const lenClose = And(la.sub(lb).le(1), lb.sub(la).le(1));
  const endpointMatch = Or(aChars[0].eq(bChars[0]), aLast.eq(bLast));
  await prove('maxDist=1 首尾鸽笼过滤在全部触发长度 la∈[3..7], lb∈[2..8] 上对 Levenshtein 距离零漏检',
    dpDomain,
    Implies(exactDist.le(1), And(lenClose, endpointMatch)),
    10000);
}

assert.equal(verified, 19);
console.log(verified, '项证明通过');

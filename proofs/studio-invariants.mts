import assert from 'node:assert/strict';
import {init, type Arith as Z3Arith, type Bool as Z3Bool} from 'z3-solver';
// Asts are typed by their originating Z3 context. The proof uses the named
// `studio` context below, so its helper signatures must use that context too.
type Arith = Z3Arith<'studio'>;
type Bool = Z3Bool<'studio'>;

/**
 * Goodloop Studio / Worker / 协议层形式化不变量证明 + 负向变异自检（防模型-代码漂移）：
 * 1. 访问控制 Fail-Closed 状态机（isOwner / canPush / policyMode / kvError）
 * 2. 跨站 iframe 登录握手一次性消费（防重放）
 * 3. CAS 乐观锁线性化（expectedBaseSha 写保护，禁止 non-fast-forward 静默覆盖）
 * 4. CommonMark 嵌套围栏状态机（内层不同字符或更短围栏永不提前闭合外层围栏）
 *
 * 运行 `node proofs/studio-invariants.mts` 执行正向证明（SAT 前提 -> UNSAT 违例）；
 * 同时每条定理自动跑一次负向变异检验（故意破坏实现规则，断言 Z3 必须返回 SAT 反例），
 * 排除空泛永真式。
 */
const {Context} = await init({thisProgram: 'goodloop-studio-invariants'});
const {Solver, Int, And, Or, If, Not, Implies} = new Context('studio');
let verified = 0;

async function proveWithMutationGuard(
  name: string,
  domain: Bool[],
  claim: Bool,
  mutatedDomain: Bool[],
  mutatedClaim: Bool,
  timeoutMs = 5000,
) {
  // 1. 正向证明：前提可满足，且目标不变量不可违例（UNSAT）
  const solver = new Solver();
  solver.set('timeout', timeoutMs);
  solver.add(...domain);
  assert.equal(await solver.check(), 'sat', `${name} 前提矛盾`);
  solver.add(Not(claim));
  const res = await solver.check();
  if (res !== 'unsat') {
    throw new Error(`${name} 正向证明失败 (${res}): ${res === 'sat' ? solver.model().sexpr() : ''}`);
  }

  // 2. 负向变异检验：故意破坏实现语义，Z3 必须能吐出反例（SAT）
  const negSolver = new Solver();
  negSolver.set('timeout', timeoutMs);
  negSolver.add(...mutatedDomain, Not(mutatedClaim));
  const negRes = await negSolver.check();
  assert.equal(negRes, 'sat', `${name} 负向变异未触发反例，可能存在空泛永真式`);
  console.log('SAT → UNSAT (+ mutation caught)', name);
  verified += 1;
}

const within = (x: Arith, hi: number) => And(x.ge(0), x.le(hi));

// 1. Worker 访问控制 Fail-Closed 状态机 (worker/src/app.ts: readAccessPolicy + evaluateUserAccess)
{
  // policyRaw: 0=owner_only, 1=collaborators; kvOk: 0=error/corrupt, 1=ok
  const [canPush, isOwner, policyRaw, kvOk] = Int.consts('canPush isOwner policyRaw kvOk');
  const domain = [canPush, isOwner, policyRaw, kvOk].map(v => within(v, 1));
  const effectiveMode = If(kvOk.eq(1), policyRaw, Int.val(0)); // fail-closed to owner_only on KV error
  const allowed = And(canPush.eq(1), Or(effectiveMode.eq(1), isOwner.eq(1)));

  // 变异体：KV 报错时误回退为 collaborators (fail-open)
  const mutatedMode = If(kvOk.eq(1), policyRaw, Int.val(1));
  const mutatedAllowed = And(canPush.eq(1), Or(mutatedMode.eq(1), isOwner.eq(1)));

  const invariant = (allowExpr: Bool) =>
    And(
      Implies(canPush.eq(0), Not(allowExpr)),
      Implies(And(kvOk.eq(0), isOwner.eq(0)), Not(allowExpr)),
      Implies(And(policyRaw.eq(0), isOwner.eq(0)), Not(allowExpr)),
      Implies(And(canPush.eq(1), isOwner.eq(1)), allowExpr),
    );

  await proveWithMutationGuard(
    'Worker 访问控制严格 Fail-Closed：无写权限或 KV 故障时非站长永不放行，站长始终可用',
    domain,
    invariant(allowed),
    domain,
    invariant(mutatedAllowed),
  );
}

// 2. 跨站 iframe 握手凭据一次性消费（worker/src/app.ts: takeHandshakeToken）
{
  // state: 0=empty, 1=ready; poll1 / poll2: 0=no-op, 1=poll
  const [s0, expired, p1, p2] = Int.consts('hs0 hsExpired hsPoll1 hsPoll2');
  const domain = [s0, expired, p1, p2].map(v => within(v, 1));
  const ret1 = If(And(p1.eq(1), s0.eq(1), expired.eq(0)), Int.val(1), Int.val(0));
  const s1 = If(p1.eq(1), Int.val(0), s0);
  const ret2 = If(And(p2.eq(1), s1.eq(1), expired.eq(0)), Int.val(1), Int.val(0));

  // 变异体：消费后忘记删除（重放漏洞）
  const mutatedS1 = s0;
  const mutatedRet2 = If(And(p2.eq(1), mutatedS1.eq(1), expired.eq(0)), Int.val(1), Int.val(0));

  const claim = (r1: Arith, r2: Arith) =>
    And(
      Implies(expired.eq(1), And(r1.eq(0), r2.eq(0))),
      Not(And(r1.eq(1), r2.eq(1))), // 最多被消费一次
    );

  await proveWithMutationGuard(
    '跨站登录握手凭据过期即失效，且任意连续轮询最多消费一次（零重放）',
    domain,
    claim(ret1, ret2),
    domain,
    claim(ret1, mutatedRet2),
  );
}

// 3. CAS 乐观锁线性化（worker/src/app.ts + worker/src/github.ts: expectedBaseSha）
{
  // headBefore: 预检时 HEAD；headAtPatch: PATCH ref 瞬间 HEAD（可能被并发提交推进）
  const [baseSha, headBefore, headAtPatch, hasExpected] = Int.consts('casBase casHeadBefore casHeadAtPatch casHasExp');
  const domain = [
    baseSha.ge(1),
    headBefore.ge(1),
    headAtPatch.ge(headBefore), // HEAD 单调前进
    within(hasExpected, 1),
  ];
  // 正确实现：预检通过(baseSha == headBefore) 且 PATCH 时严格校验(baseSha == headAtPatch) -> 仅在二者相等时写入
  const precheckOk = Or(hasExpected.eq(0), baseSha.eq(headBefore));
  const patchCommitted = And(precheckOk, Or(hasExpected.eq(0), baseSha.eq(headAtPatch)));
  const lostUpdate = And(hasExpected.eq(1), baseSha.neq(headAtPatch), patchCommitted);

  // 变异体（正是修复前的真实反例 #3）：PATCH 409/422 时静默重试拉取最新 HEAD 覆盖写入
  const mutatedCommitted = precheckOk;
  const mutatedLostUpdate = And(hasExpected.eq(1), baseSha.neq(headAtPatch), mutatedCommitted);

  await proveWithMutationGuard(
    'CAS 乐观锁在 TOCTOU 并发推进窗口内严禁静默覆盖，零丢失更新（Lost Update）',
    domain,
    Not(lostUpdate),
    domain,
    Not(mutatedLostUpdate),
  );
}

// 4. CommonMark 嵌套围栏配对律（packages/stream-river-core/src/preflight.ts: forEachNonFencedLine）
{
  // char: 0=backtick, 1=tilde; len >= 3; hasInfo: 0=none, 1=has info string
  const [openChar, openLen, lineChar, lineLen, lineHasInfo] = Int.consts(
    'openChar openLen lineChar lineLen lineHasInfo',
  );
  const domain = [
    within(openChar, 1),
    openLen.ge(3),
    openLen.le(10),
    within(lineChar, 1),
    lineLen.ge(3),
    lineLen.le(10),
    within(lineHasInfo, 1),
  ];
  // 正确规则：同字符 && 长度 >= openLen && 无 info string 才闭合
  const closes = And(lineChar.eq(openChar), lineLen.ge(openLen), lineHasInfo.eq(0));
  // 变异体（正是修复前的真实反例 #1）：任何 >=3 围栏行都直接翻转 inFence
  const mutatedCloses = lineLen.ge(3);

  const invariant = (closeExpr: Bool) =>
    And(
      Implies(lineChar.neq(openChar), Not(closeExpr)),
      Implies(lineLen.lt(openLen), Not(closeExpr)),
      Implies(lineHasInfo.eq(1), Not(closeExpr)),
      Implies(And(lineChar.eq(openChar), lineLen.ge(openLen), lineHasInfo.eq(0)), closeExpr),
    );

  await proveWithMutationGuard(
    'CommonMark 嵌套围栏闭合律：不同字符、更短长度或含 info string 的内层围栏永不提前闭合外层',
    domain,
    invariant(closes),
    domain,
    invariant(mutatedCloses),
  );
}

assert.equal(verified, 4);
console.log(verified, '项 Studio/Worker 形式化证明及负向变异自检全部通过');

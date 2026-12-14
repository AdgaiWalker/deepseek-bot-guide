import * as THREE from 'three';
import {getRecord, observe} from '../../knowledge/records.ts';

export type Frame = {now: number; elapsed: number; dt: number; first: boolean};
type Options = {
  interval: number;
  update(frame: Frame): number;
  ready?(ok: boolean): void;
  onHide?(): void;
};

export type PacerState = {
  cost: number;
  slow: boolean;
  streak: number;
  fastYields: number;
  probeAfter: number;
};

const slowLimit = 55;
const maxSample = 260;

export function createPacer(): PacerState {
  return {cost: 0, slow: false, streak: 0, fastYields: 0, probeAfter: 3};
}

// Separate sustained GPU/SwiftShader backpressure from single-frame stalls or occluded-window rAF throttling.
// Returns the setTimeout yield duration in ms (0 schedules the next rAF directly).
export function stepPacer(state: PacerState, renderMs: number, waitMs: number, cooled: boolean): number {
  const load = Math.min(maxSample, Math.max(0, renderMs, waitMs));
  if (cooled) {
    if (load > slowLimit) {
      state.cost = Math.max(load, state.cost * 0.85);
      state.fastYields = 0;
      state.slow = true;
    } else {
      state.cost = Math.max(load, state.cost * 0.88);
      state.fastYields++;
      if (state.fastYields >= state.probeAfter) {
        // Probe with one un-yielded frame to verify whether GPU backpressure is still present.
        state.fastYields = 0;
        return 0;
      }
    }
  } else {
    state.cost = state.cost ? state.cost * 0.5 + load * 0.5 : load;
    if (load > slowLimit) {
      state.streak++;
      if (state.slow) {
        state.probeAfter = Math.min(12, state.probeAfter * 2);
        state.cost = Math.max(state.cost, load);
      } else if (state.streak >= 2) {
        state.slow = true;
        state.fastYields = 0;
        state.probeAfter = 3;
      }
    } else {
      state.streak = 0;
      state.slow = false;
      state.fastYields = 0;
      state.probeAfter = 3;
      state.cost = load;
    }
  }
  return state.slow ? Math.min(180, Math.max(60, Math.round(state.cost * 0.7))) : 0;
}

// The world and the portrait share the same lifecycle, including recovery.
// The updater returns the time the last one-shot pose will finish.
export function createStage(canvas: HTMLCanvasElement, camera: THREE.Camera, options: Options) {
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true});
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({canvas, context, alpha: true, antialias: true});
  const scene = new THREE.Scene();
  const events = new AbortController();
  const {signal} = events;
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  let quiet = getRecord('quiet');
  const reduced = () => quiet || media.matches;
  let frame = 0, last = performance.now(), elapsed = 0, scheduledAt = 0;
  let wake: number | undefined;
  let dirty = true, first = true, lost = false, cooled = false, yielding = false;
  const pacer = createPacer();

  function resetPacer() {
    Object.assign(pacer, createPacer());
    scheduledAt = 0;
    cooled = yielding = false;
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = scheduledAt = 0;
    window.clearTimeout(wake);
    cooled = yielding = false;
  }
  function schedule(fromYield = false) {
    if (frame || signal.aborted || document.hidden || lost) return;
    cooled = fromYield || yielding;
    yielding = false;
    scheduledAt = performance.now();
    frame = requestAnimationFrame(draw);
  }
  function invalidate() {
    dirty = true;
    window.clearTimeout(wake);
    schedule();
  }
  function draw(now: number) {
    frame = 0;
    if (document.hidden || lost || signal.aborted) return;
    const start = performance.now(), waitMs = scheduledAt ? start - scheduledAt : 0;
    scheduledAt = 0;
    if (!dirty && now - last < options.interval) return schedule(cooled);
    const wasFirst = first, wasCooled = cooled;
    cooled = false;
    const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.1);
    last = now;
    elapsed += dt;
    dirty = false;
    const until = options.update({now, elapsed, dt, first: wasFirst});
    renderer.render(scene, camera);
    const renderMs = performance.now() - start;
    if (wasFirst) options.ready?.(true);
    first = false;
    window.clearTimeout(wake);
    if (!reduced()) {
      // Yield between heavy frames so software WebGL never starves UI input or compositor commits.
      const yieldMs = wasFirst ? 0 : stepPacer(pacer, renderMs, waitMs, wasCooled);
      if (yieldMs > 0) {
        yielding = true;
        wake = window.setTimeout(() => schedule(true), yieldMs);
      } else schedule();
    } else if (until > now) wake = window.setTimeout(invalidate, Math.ceil(until - now) + 1);
  }

  function release() {
    const assets = new Set<{dispose(): void}>();
    scene.traverse(obj => {
      if (obj instanceof THREE.DirectionalLight) assets.add(obj.shadow);
      if (!(obj instanceof THREE.Mesh)) return;
      assets.add(obj.geometry);
      for (const m of [obj.material].flat()) assets.add(m);
      if (obj instanceof THREE.InstancedMesh) assets.add(obj);
    });
    assets.forEach(asset => asset.dispose());
  }

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = true;
    pause();
    release();
    options.ready?.(false);
  }, {signal});
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    first = true;
    resetPacer();
    last = performance.now();
    invalidate();
  }, {signal});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      options.onHide?.();
    } else {
      resetPacer();
      last = performance.now();
      invalidate();
    }
  }, {signal});
  const syncMotion = () => {
    quiet = getRecord('quiet');
    resetPacer();
    last = performance.now();
    invalidate();
  };
  media.addEventListener('change', syncMotion, {signal});
  const off = observe(['quiet'], syncMotion);
  return {
    scene, renderer, signal, invalidate, reduced, slow: () => pacer.slow,
    dispose() {
      events.abort();
      off();
      pause();
      release();
      renderer.dispose();
    },
  };
}

// Each operation in this model is synchronous, as in the Web Storage API.
// A single failing operation should leave both stores byte-for-byte unchanged.
export function fixture() {
  let attempts = 0, failAt = -1;
  function step() { if (++attempts === failAt) throw new Error('simulated storage failure'); }
  function bucket() {
    const data = new Map([['unrelated', 'keep']]);
    return {
      data, getItem(k: string) {step(); return data.get(k) ?? null;},
      setItem(k: string, v: string) {step(); data.set(k, v);},
      removeItem(k: string) {step(); data.delete(k);},
    };
  }
  const local = bucket(), session = bucket();
  for (const [key, value] of Object.entries({window: new EventTarget(), localStorage: local, sessionStorage: session})) {
    Object.defineProperty(globalThis, key, {configurable: true, value});
  }
  return {local, session, steps: () => attempts, fail(n: number) {attempts = 0; failAt = n;},
    state: () => [local, session].map(b => Object.fromEntries(b.data))};
}

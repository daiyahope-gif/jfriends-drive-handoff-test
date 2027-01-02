// 試作の画面と、決まりを通さない自動テストのための置き場所。開き直すと消える。
const copy = v => (v === undefined ? undefined : structuredClone(v));
const queues = new WeakMap();
const memoryInstances = new WeakSet();
export const isMemoryBackend = backend => memoryInstances.has(backend);
export function memoryBackend({ uid = 'demo-admin', data = new Map(), offline = () => false, loseReply = () => false } = {}) {
  const check = () => { if (offline()) throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
  const backend = {
    uid, data, now: () => Date.now(),
    async get(path) { check(); return copy(data.get(path)) ?? null; },
    async list(parent, where = []) {
      check();
      return [...data].filter(([p, d]) => p.startsWith(`${parent}/`) && !p.slice(parent.length + 1).includes('/') && where.every(([k, v]) => d[k] === v)).map(([p, d]) => ({ id: p.slice(parent.length + 1), data: copy(d) }));
    },
    run(fn) {
      const next = (queues.get(data) ?? Promise.resolve()).then(async () => {
        check();
        const writes = new Map(), result = await fn({ get: async p => copy(data.get(p)) ?? null, set: (p, v) => writes.set(p, copy(v)) });
        check();
        for (const [p, v] of writes) data.set(p, v);
        if (writes.size && loseReply()) throw Object.assign(new Error('no reply'), { code: 'unavailable' }); // 書けたが、返事が届かない
        return result;
      });
      queues.set(data, next.catch(() => {}));
      return next;
    },
  };
  memoryInstances.add(backend);
  return backend;
}

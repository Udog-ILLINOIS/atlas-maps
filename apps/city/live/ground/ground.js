// Main-thread side of the real ground: starts the worker, tells it where the player is, hands its colours to the world. Does no work itself.
/** live: { origin, tpl, minz, maxz } as given to createWorld; setCell(cx, cy, patch) as in world/API.md;
 *  setWide({ n, data, box }): one picture of the land out to the horizon, n x n RGBA, row 0 = north, box in local metres; replaces the one before.
 *  ready(): promise that resolves when the surroundings are on screen; nothing starts before, but after 45 s at the latest (without it: 6 s). */
export function createGround({ live, setCell, setWide, ready }) {
  const stats = { on: false, why: 'waits for the first street' }, early = []; let w = null, t = 0, dead = false, open = false, asked = false;
  // nothing is loaded or computed before the first street stands: the map itself needs the cores and the line
  const go = () => { open = true; }, wait = () => { if (asked) return; asked = true; if (ready) Promise.resolve(ready()).then(go, go); setTimeout(go, ready ? 45000 : 6000).unref?.(); };
  const start = () => { try { w = new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module' }); } catch (e) { stats.why = String(e.message || e); dead = true; return; }
    w.onmessage = ({ data: m }) => { if (dead) return; if (m.stats) Object.assign(stats, m.stats, { on: true }); if (m.wide) setWide?.(m.wide); if (m.cell) Promise.resolve(setCell(...m.cell, m.patch)).catch(e => console.warn('ground', e)); };
    w.onerror = e => { e.preventDefault?.(); stats.why = e.message || 'worker error'; stats.on = false; }; w.postMessage({ init: { origin: live.origin, tpl: live.tpl, minz: live.minz, maxz: live.maxz } }); };
  /** trees(cx, cy, Float32Array): what live/shapes found in the scans; comes back through setCell without what is not green in the photo */
  return { stats, trees(cx, cy, t) { if (dead) return; if (!w) { early.push([cx, cy, t]); return; } w.postMessage({ cell: [cx, cy], trees: t }); }, update(x, z, vx = 0, vz = 0, dt = .016) { t -= dt; if (t > 0 || dead) return; if (!open) { wait(); return; } t = .5; if (!w) { start(); if (!w) return; for (const [i, j, q] of early.splice(0)) w.postMessage({ cell: [i, j], trees: q }); } w.postMessage({ focus: { x, z, vx, vz } }); }, dispose() { dead = true; w?.terminate(); } };
}

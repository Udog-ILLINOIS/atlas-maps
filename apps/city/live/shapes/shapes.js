// Main-thread side of the measured buildings: starts the scan worker, tells it where the player is, hands finished cells to the world. Does no work itself.
import { tileBox } from '../../world/worlddata.js';
/** live: { origin, tpl, minz, maxz } as given to createWorld; refresh(cx, cy, shapes) -> Promise and cells (Map of world cells) from the world; onTrees(cx, cy, trees) gets the trees seen in the same scan. */
export function createShapes({ live, refresh, cells, onTrees }) {
  const stats = { on: false, shown: 0 }, queue = [], at = { x: 0, z: 0 }; let w = null, t = 0, fails = 0, dead = false, sending = false;
  const nearest = () => { let b = 0, bd = Infinity; for (let i = 0; i < queue.length; i++) { const [x, y] = queue[i], c = cells?.get(x * 1048576 + y), a = tileBox(17, x, y), d = Math.hypot((a[0] + a[2]) / 2 - at.x, (a[1] + a[3]) / 2 - at.z) + (c && c.state !== 'live' ? 1e4 : 0); if (d < bd) { bd = d; b = i; } } return queue.splice(b, 1)[0]; };
  const drain = async () => { if (sending) return; sending = true; while (queue.length && !dead) { const [x, y, s] = nearest(); try { await refresh(x, y, s); stats.shown++; } catch (e) { if (!fails++) console.warn('shapes', e); } } sending = false; }; // one cell at a time: each is a whole mesh job
  const start = () => {
    try { w = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' }); } catch (e) { stats.why = String(e.message || e); dead = true; return; }
    w.onmessage = e => { const t0 = performance.now(), m = e.data; if (m.stats) Object.assign(stats, m.stats, { on: true }); if (m.trees) onTrees?.(...m.cell, m.trees); else if (m.cell) { const q = queue.find(q => q[0] === m.cell[0] && q[1] === m.cell[1]); if (q) q[2] = m.shapes; else queue.push([...m.cell, m.shapes]); drain(); } stats.main = Math.max(stats.main || 0, performance.now() - t0); }; // longest stop on this thread, unpacking included
    w.onerror = e => { e.preventDefault?.(); stats.why = e.message || 'worker error'; stats.on = false; }; w.postMessage({ init: { origin: live.origin, tpl: live.tpl, minz: live.minz, maxz: live.maxz } });
  };
  return { stats, update(x, z, vx = 0, vz = 0, dt = .016) { t -= dt; if (t > 0 || dead) return; t = .5; at.x = x; at.z = z; if (!w) { let ok = !cells; if (cells) for (const c of cells.values()) if (c.state === 'live') { ok = true; break; } if (!ok) return; start(); if (!w) return; } w.postMessage({ focus: { x, z, vx, vz } }); }, dispose() { dead = true; w?.terminate(); queue.length = 0; } };
}

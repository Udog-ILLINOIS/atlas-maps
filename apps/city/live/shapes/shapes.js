// Main-thread side of the measured buildings: starts the scan worker, tells it where the player is, hands finished cells to the world. Does no work itself.
/** live: { origin, tpl, minz, maxz } as given to createWorld; refresh(cx, cy, shapes) -> Promise and cells (Map of world cells) from the world. */
export function createShapes({ live, refresh, cells }) {
  const stats = { on: false, shown: 0 }, queue = []; let w = null, t = 0, fails = 0, dead = false, sending = false;
  const drain = async () => { if (sending) return; sending = true; while (queue.length && !dead) { const [x, y, s] = queue.shift(); try { await refresh(x, y, s); stats.shown++; } catch (e) { if (!fails++) console.warn('shapes', e); } } sending = false; }; // one cell at a time: each is a whole mesh job
  const start = () => {
    try { w = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' }); } catch (e) { stats.why = String(e.message || e); dead = true; return; }
    w.onmessage = ({ data: m }) => { if (m.stats) Object.assign(stats, m.stats, { on: true }); if (m.cell) { const q = queue.find(q => q[0] === m.cell[0] && q[1] === m.cell[1]); if (q) q[2] = m.shapes; else queue.push([...m.cell, m.shapes]); drain(); } };
    w.onerror = e => { e.preventDefault?.(); stats.why = e.message || 'worker error'; stats.on = false; }; w.postMessage({ init: { origin: live.origin, tpl: live.tpl, minz: live.minz, maxz: live.maxz } });
  };
  return { stats, update(x, z, vx = 0, vz = 0, dt = .016) { t -= dt; if (t > 0 || dead) return; t = .5; if (!w) { let ok = !cells; if (cells) for (const c of cells.values()) if (c.state === 'live') { ok = true; break; } if (!ok) return; start(); if (!w) return; } w.postMessage({ focus: { x, z, vx, vz } }); }, dispose() { dead = true; w?.terminate(); queue.length = 0; } };
}

// Routes for the GPS, off the main thread (building the hierarchy takes about half a second on a laptop).
import { Router } from '../../../core/router.js';
import { setBase } from '../../../core/load.js';
let R;
onmessage = async e => {
  const m = e.data;
  if (m.base) { try { setBase(m.base); R = await Router.load(); postMessage({ ready: 1, timing: R.timing }); } catch (err) { postMessage({ failed: String(err) }); } return; }
  const t = performance.now(); try { const r = R.route(m.from, m.to, { mode: 'car' }).routes[0]; postMessage({ id: m.id, route: { geometry: r.geometry, steps: r.steps, duration_s: r.duration_s, distance_m: r.distance_m }, ms: performance.now() - t }); } catch (err) { postMessage({ id: m.id, error: err.code || 'NO_ROUTE' }); }
};

// Routes for the GPS, off the main thread (building the hierarchy takes about half a second on a laptop).
import { Router } from '../../../core/router.js';
import { setBase } from '../../../core/load.js';
import { LocalRouter } from '../../maps/localroute.js';
import { liveTile } from './maptiles.js';
let R, live = false;
onmessage = async e => {
  const m = e.data;
  if (m.live) { live = true; R = new LocalRouter(async (z, x, y) => liveTile(m.live.live.tpl, z, x, y)); postMessage({ ready: 1 }); return; }
  if (m.base) { try { setBase(m.base); R = await Router.load(); postMessage({ ready: 1, timing: R.timing }); } catch (err) { postMessage({ failed: String(err) }); } return; }
  const t = performance.now(); try { const r = (live ? await R.route(m.from, m.to, { mode: 'car' }) : R.route(m.from, m.to, { mode: 'car' })).routes[0]; postMessage({ id: m.id, route: { geometry: r.geometry, steps: r.steps, duration_s: r.duration_s, distance_m: r.distance_m }, ms: performance.now() - t }); } catch (err) { postMessage({ id: m.id, error: err.code || 'NO_ROUTE' }); }
};

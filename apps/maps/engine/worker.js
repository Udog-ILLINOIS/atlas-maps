import { setBase } from '../../../core/load.js';
import { loadTile } from './tilework.js';
const live = new Map(); // id -> AbortController; cancelling closes the request, so bytes nobody needs are never sent
self.onmessage = async ({ data: m }) => {
  if (m.base) return setBase(m.base);
  if (m.cancel !== undefined) return void live.get(m.cancel)?.abort();
  const c = new AbortController(); live.set(m.id, c);
  try { const t = await loadTile(m.z, m.x, m.y, m.src, c.signal), tr = t.transfer; delete t.transfer; self.postMessage({ id: m.id, tile: t }, tr); }
  catch (e) { self.postMessage(c.signal.aborted ? { id: m.id, cancelled: true } : { id: m.id, error: String(e.message || e), status: e.status }); }
  live.delete(m.id);
};

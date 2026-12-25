import { setBase } from '../../../core/load.js';
import { loadTile } from './tilework.js';
const dead = new Set();
self.onmessage = async ({ data: m }) => {
  if (m.base) return setBase(m.base);
  if (m.cancel !== undefined) return void dead.add(m.cancel);
  try { if (dead.delete(m.id)) return self.postMessage({ id: m.id, cancelled: true }); const t = await loadTile(m.z, m.x, m.y), tr = t.transfer; delete t.transfer; self.postMessage({ id: m.id, tile: t }, tr); }
  catch (e) { self.postMessage({ id: m.id, error: String(e.message || e) }); }
};

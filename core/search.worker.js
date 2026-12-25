// Optional: run the search engine off the main thread. Messages: {id, method:'search'|'nearby'|'reverse', args} -> {id, result|error}
import { Search } from './search.js';
import { setBase } from './load.js';
const u = new URL(self.location.href).searchParams.get('base'); if (u) setBase(u);
const ready = Search.load();
self.onmessage = async e => { const { id, method, args = [] } = e.data; try { const S = await ready; self.postMessage({ id, result: method === 'categories' ? S.categories : S[method](...args) }); } catch (err) { self.postMessage({ id, error: String(err.message || err) }); } };

// Loads our own data files: fetch in the browser (raw .bin in dev, base64-in-JSON when published), fs in Node.
// One loader per data folder: the default one serves data/out (Miami); loader(url) opens any other folder.
const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined' && typeof importScripts === 'undefined';
export function b64ToBuffer(s) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
function make(start) {
  let base = start, manifest;
  const packs = new Map();   // published builds group neighbouring tiles into packs ({path: base64}); keep the few most recent ones
  async function nodeRead(path) {
    const { readFile } = await import('node:fs/promises');
    const b = await readFile(new URL(path, base));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
  async function get(path) {
    let err;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(new URL(path, base));
        if (r.ok) return r;
        err = new Error(`${path}: HTTP ${r.status}`);
        if (r.status === 404) break;
      } catch (e) { err = e; }
      await new Promise(s => setTimeout(s, 200 << i));
    }
    throw err;
  }
  const getManifest = () => manifest ??= get('manifest.json').then(r => r.json()).then(m => { if (m.groups) { m.packs = {}; for (const [n, l] of Object.entries(m.groups)) for (const t of l) m.packs[`tiles/${t}.bin`] = n; } return m; }).catch(() => ({ format: 'bin' }));
  function loadPack(name) {
    let p = packs.get(name);
    if (p) packs.delete(name); else { p = get(name).then(r => r.json()); p.catch(() => packs.delete(name)); }
    packs.set(name, p);
    if (packs.size > 8) packs.delete(packs.keys().next().value);
    return p;
  }
  return {
    get base() { return base; },
    setBase(url) { base = url.endsWith('/') ? url : url + '/'; manifest = undefined; packs.clear(); },
    async loadBin(path) {
      if (isNode) return nodeRead(path);
      const m = await getManifest(), pk = m.packs?.[path];
      if (pk) return b64ToBuffer((await loadPack(pk))[path]);
      if (m.format !== 'b64') return (await get(path)).arrayBuffer();
      const parts = await (await get(path + '.json')).json();
      return b64ToBuffer(parts.join(''));
    },
    async loadJSON(path) {
      if (isNode) return JSON.parse(new TextDecoder().decode(await nodeRead(path)));
      return (await get(path)).json();
    }
  };
}
const main = make(new URL('../data/out/', import.meta.url).href), others = new Map();
export const setBase = main.setBase, getBase = () => main.base, loadBin = main.loadBin, loadJSON = main.loadJSON;
/** loader for another data folder, e.g. loader('…/data/world/') */
export function loader(url) {
  if (!url.endsWith('/')) url += '/'; if (url === main.base) return main;
  let l = others.get(url); if (!l) others.set(url, l = make(url)); return l;
}

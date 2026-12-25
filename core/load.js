// Loads our own data files: fetch in the browser (raw .bin in dev, base64-in-JSON when published), fs in Node.
const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined' && typeof importScripts === 'undefined';
let base = new URL('../data/out/', import.meta.url).href, manifest;
export function setBase(url) { base = url.endsWith('/') ? url : url + '/'; manifest = undefined; }
export const getBase = () => base;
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
const getManifest = () => manifest ??= get('manifest.json').then(r => r.json()).catch(() => ({ format: 'bin' }));
export function b64ToBuffer(s) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
// Published builds group neighbouring tiles into packs ({path: base64}); keep the few most recent ones.
const packs = new Map();
function loadPack(name) {
  let p = packs.get(name);
  if (p) packs.delete(name); else { p = get(name).then(r => r.json()); p.catch(() => packs.delete(name)); }
  packs.set(name, p);
  if (packs.size > 8) packs.delete(packs.keys().next().value);
  return p;
}
export async function loadBin(path) {
  if (isNode) return nodeRead(path);
  const m = await getManifest();
  const pk = m.packs?.[path];
  if (pk) return b64ToBuffer((await loadPack(pk))[path]);
  if (m.format !== 'b64') return (await get(path)).arrayBuffer();
  const parts = await (await get(path + '.json')).json();
  return b64ToBuffer(parts.join(''));
}
export async function loadJSON(path) {
  if (isNode) return JSON.parse(new TextDecoder().decode(await nodeRead(path)));
  return (await get(path)).json();
}

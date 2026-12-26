// LAZ decoding with laz-perf (WebAssembly). One module per worker.
import createLazPerf from './vendor/laz-perf.js';
import { slices } from '../budget.js';
let mod = null;
/** wasm: ArrayBuffer (Node, tests); browsers fetch the file next to this one. */
export const ready = wasm => mod ||= (async () => { const wasmBinary = wasm || await (await fetch(new URL('./vendor/laz-perf.wasm', import.meta.url))).arrayBuffer(); return createLazPerf({ wasmBinary }); })().catch(e => { mod = null; throw e; });
/** Whole .laz file -> { n, x, y, z: Float64/Float32Array in file units, cls, ret: Uint8Array (return number | number of returns << 4) } */
export async function decode(u8) {
  const M = await ready(); return slices('detail', unzip(M, u8)); }
function* unzip(M, u8) {
  const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), sx = d.getFloat64(131, true), sy = d.getFloat64(139, true), sz = d.getFloat64(147, true), ox = d.getFloat64(155, true), oy = d.getFloat64(163, true), oz = d.getFloat64(171, true);
  const z = new M.LASZip(), buf = M._malloc(u8.length); M.HEAPU8.set(u8, buf); let pt = 0;
  try {
    z.open(buf, u8.length); const n = z.getCount(), len = z.getPointLength(), fmt = z.getPointFormat() & 63; pt = M._malloc(len); const o = { n, x: new Float64Array(n), y: new Float64Array(n), z: new Float32Array(n), cls: new Uint8Array(n), ret: new Uint8Array(n) }; let H = M.HEAPU8, v = new DataView(H.buffer);
    for (let i = 0; i < n; i++) { if (!(i & 4095)) yield; z.getPoint(pt); if (H !== M.HEAPU8) { H = M.HEAPU8; v = new DataView(H.buffer); } o.x[i] = v.getInt32(pt, true) * sx + ox; o.y[i] = v.getInt32(pt + 4, true) * sy + oy; o.z[i] = v.getInt32(pt + 8, true) * sz + oz; const r = H[pt + 14]; if (fmt < 6) { o.ret[i] = r & 7 | (r >> 3 & 7) << 4; o.cls[i] = H[pt + 15] & 31; } else { o.ret[i] = r; o.cls[i] = H[pt + 16]; } } return o;
  } finally { if (pt) M._free(pt); M._free(buf); z.delete(); }
}
/** One compressed chunk of n points as stored in a COPC file; h: { fmt, len, s: scale, o: offset } */
export async function chunk(u8, n, { fmt, len, s, o: q }) {
  const M = await ready(); return slices('detail', unchunk(M, u8, n, fmt, len, s, q)); }
function* unchunk(M, u8, n, fmt, len, s, q) {
  const z = new M.ChunkDecoder(), buf = M._malloc(u8.length), pt = M._malloc(len); M.HEAPU8.set(u8, buf); const o = { n, x: new Float64Array(n), y: new Float64Array(n), z: new Float32Array(n), cls: new Uint8Array(n), ret: new Uint8Array(n) };
  try { z.open(fmt, len, buf); let H = M.HEAPU8, v = new DataView(H.buffer); for (let i = 0; i < n; i++) { if (!(i & 4095)) yield; z.getPoint(pt); if (H !== M.HEAPU8) { H = M.HEAPU8; v = new DataView(H.buffer); } o.x[i] = v.getInt32(pt, true) * s[0] + q[0]; o.y[i] = v.getInt32(pt + 4, true) * s[1] + q[1]; o.z[i] = v.getInt32(pt + 8, true) * s[2] + q[2]; o.ret[i] = H[pt + 14]; o.cls[i] = H[pt + 16]; } return o; } finally { M._free(pt); M._free(buf); z.delete(); }
}

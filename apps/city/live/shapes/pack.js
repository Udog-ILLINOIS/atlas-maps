// Shapes of one cell as one block of bytes: the main thread only passes it on, whatever the number of buildings in it.
/** { id: shape } -> { pack: Uint8Array }. Layout: length of the text, the text (typed arrays replaced by { $: [type, offset, length] }), the arrays. */
const TYPES = { Float32Array, Float64Array, Int32Array, Uint32Array, Uint16Array, Uint8Array };
export function pack(shapes) {
  const A = []; let at = 0; const text = new TextEncoder().encode(JSON.stringify(shapes, (k, v) => { if (typeof v === 'number' && !isFinite(v)) return { $n: String(v) }; if (!ArrayBuffer.isView(v)) return v; const o = { $: [v.constructor.name, at, v.length] }; A.push([at, v]); at += v.byteLength + 7 & ~7; return o; })), head = 4 + text.length + 7 & ~7, out = new Uint8Array(head + at);
  new Uint32Array(out.buffer, 0, 1)[0] = text.length; out.set(text, 4); for (const [o, v] of A) out.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), head + o); return { pack: out };
}
/** Takes packed or plain shapes, so callers need not know which they hold. Every array gets its own memory (it may be transferred later). */
export function unpack(p) {
  if (!p?.pack) return p; const u = p.pack, n = new DataView(u.buffer, u.byteOffset).getUint32(0, true), head = 4 + n + 7 & ~7;
  return JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + n)), (k, v) => { if (v && v.$n) return +v.$n; if (!v || !Array.isArray(v.$) || !TYPES[v.$[0]]) return v; const T = TYPES[v.$[0]], b = v.$[2] * T.BYTES_PER_ELEMENT; return new T(u.slice(head + v.$[1], head + v.$[1] + b).buffer); });
}

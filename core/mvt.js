// Mapbox Vector Tile 2.1 encoder/decoder, written from the public specification. No dependencies.
// Layers: { [name]: { extent, features: [{ type:1|2|3, id?, props, geom: Int32Array[] }] } }
//  type 1: one array with every point; type 2: one array per line; type 3: one array per ring, unclosed, outer rings positive area.
// The protobuf feature id is exposed as `feature.id` and, unless the tags carry one, as `props.id`
// (stable ids travel as feature ids because a per-feature value-table entry would cost twice as much).
const enc = new TextEncoder(), dec = new TextDecoder();

class Writer {
  constructor(n = 1 << 16) { this.b = new Uint8Array(n); this.p = 0; }
  room(n) {
    if (this.p + n <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.p + n)); b.set(this.b.subarray(0, this.p)); this.b = b;
  }
  varint(v) {
    this.room(10);
    while (v > 0x7fffffff) { this.b[this.p++] = (v % 128) | 128; v = Math.floor(v / 128); }
    while (v > 127) { this.b[this.p++] = (v & 127) | 128; v >>>= 7; }
    this.b[this.p++] = v;
  }
  bytes(field, u8) { this.varint(field << 3 | 2); this.varint(u8.length); this.room(u8.length); this.b.set(u8, this.p); this.p += u8.length; }
  field(field, v) { this.varint(field << 3); this.varint(v); }
  double(field, v) { this.varint(field << 3 | 1); this.room(8); new DataView(this.b.buffer).setFloat64(this.p, v, true); this.p += 8; }
  packed(field, a) { scratch.p = 0; for (let i = 0; i < a.length; i++) scratch.varint(a[i]); this.bytes(field, scratch.b.subarray(0, scratch.p)); }
  done() { return this.b.slice(0, this.p); }
}
const scratch = new Writer();
const zz = v => (v << 1 ^ v >> 31) >>> 0;

function commands(type, geom) {
  const out = []; let x = 0, y = 0;
  const put = (a, i) => { out.push(zz(a[i] - x), zz(a[i + 1] - y)); x = a[i]; y = a[i + 1]; };
  if (type === 1) {
    let n = 0; for (const a of geom) n += a.length >> 1;
    if (n) out.push(n << 3 | 1);
    for (const a of geom) for (let i = 0; i < a.length; i += 2) put(a, i);
    return out;
  }
  const min = type === 3 ? 6 : 4;
  for (const a of geom) {
    if (a.length < min) continue;
    out.push(9); put(a, 0);
    out.push((a.length / 2 - 1) << 3 | 2);
    for (let i = 2; i < a.length; i += 2) put(a, i);
    if (type === 3) out.push(15);
  }
  return out;
}

function value(v) {
  const w = new Writer(32);
  if (typeof v === 'string') w.bytes(1, enc.encode(v));
  else if (typeof v === 'boolean') w.field(7, v ? 1 : 0);
  else if (Number.isSafeInteger(v) && Math.abs(v) < 2 ** 52) v >= 0 ? w.field(5, v) : w.field(6, -v * 2 - 1);
  else w.double(3, v);
  return w.done();
}

export function encodeTile(layers) {
  const tile = new Writer();
  for (const [name, L] of Object.entries(layers)) {
    if (!L.features.length) continue;
    const w = new Writer(), keys = new Map(), vals = new Map(), vlist = [];
    w.field(15, 2); w.bytes(1, enc.encode(name));
    for (const f of L.features) {
      const g = commands(f.type, f.geom); if (!g.length) continue;
      const tags = [];
      for (const k in f.props) {
        const v = f.props[k]; if (v === null || v === undefined) continue;
        if (!keys.has(k)) keys.set(k, keys.size);
        const vk = (typeof v)[0] + v; let vi = vals.get(vk);
        if (vi === undefined) { vals.set(vk, vi = vlist.length); vlist.push(v); }
        tags.push(keys.get(k), vi);
      }
      const fw = new Writer(64 + g.length * 5);
      if (f.id !== undefined && f.id !== null) fw.field(1, f.id);
      if (tags.length) fw.packed(2, tags);
      fw.field(3, f.type); fw.packed(4, g);
      w.bytes(2, fw.b.subarray(0, fw.p));
    }
    for (const k of keys.keys()) w.bytes(3, enc.encode(k));
    for (const v of vlist) w.bytes(4, value(v));
    w.field(5, L.extent || 4096);
    tile.bytes(3, w.b.subarray(0, w.p));
  }
  return tile.done();
}

class Reader {
  constructor(b, p = 0, end = b.length) { this.b = b; this.p = p; this.end = end; }
  varint() {
    const b = this.b; if (this.p >= this.end) throw new Error('MVT: truncated');
    let c = b[this.p++]; if (c < 128) return c;
    let v = c & 127, m = 128;
    do { if (this.p >= this.end) throw new Error('MVT: truncated'); c = b[this.p++]; v += (c & 127) * m; m *= 128; } while (c > 127);
    return v;
  }
  big() { let v = 0n, s = 0n, c; do { if (this.p >= this.end) throw new Error('MVT: truncated'); c = this.b[this.p++]; v |= BigInt(c & 127) << s; s += 7n; } while (c > 127); return v; }
  sub() { const n = this.varint(), s = this.p; if (s + n > this.end) throw new Error('MVT: truncated'); this.p += n; return new Reader(this.b, s, s + n); }
  str() { const r = this.sub(); return dec.decode(this.b.subarray(r.p, r.end)); }
  skip(wire) {
    if (wire === 0) this.big(); else if (wire === 1) this.p += 8; else if (wire === 2) this.sub();
    else if (wire === 5) this.p += 4; else throw new Error('MVT: bad wire type ' + wire);
  }
}

function readValue(r) {
  let v = null; const dv = new DataView(r.b.buffer, r.b.byteOffset);
  while (r.p < r.end) {
    const t = r.varint(), f = t >> 3;
    if (f === 1) v = r.str();
    else if (f === 2) { v = dv.getFloat32(r.p, true); r.p += 4; }
    else if (f === 3) { v = dv.getFloat64(r.p, true); r.p += 8; }
    else if (f === 4) v = Number(BigInt.asIntN(64, r.big()));
    else if (f === 5) v = r.varint();
    else if (f === 6) { const n = r.big(); v = Number(n & 1n ? -(n >> 1n) - 1n : n >> 1n); }
    else if (f === 7) v = r.varint() !== 0;
    else r.skip(t & 7);
  }
  return v;
}

function readGeom(r, type) {
  const geom = [], pts = []; let cur = null, x = 0, y = 0;
  const flush = () => { if (cur && cur.length) geom.push(Int32Array.from(cur)); cur = null; };
  while (r.p < r.end) {
    const c = r.varint(), op = c & 7; let n = c >>> 3;
    if (op === 7) { flush(); continue; }
    if (op !== 1 && op !== 2) throw new Error('MVT: bad command ' + op);
    while (n-- > 0) {
      const a = r.varint(), b = r.varint(); x += a >>> 1 ^ -(a & 1); y += b >>> 1 ^ -(b & 1);
      if (type === 1) pts.push(x, y);
      else { if (op === 1) { flush(); cur = []; } cur.push(x, y); }
    }
  }
  flush(); return type === 1 ? [Int32Array.from(pts)] : geom;
}

export const decodeTile = buf => { const g = decodeTileG(buf); let r; while (!(r = g.next()).done); return r.value; };
/** The same in small steps, for background work in slices */
export function* decodeTileG(buf) {
  const out = {}, r = new Reader(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
  while (r.p < r.end) {
    const t = r.varint(); if (t !== 26) { r.skip(t & 7); continue; }
    const L = r.sub(), keys = [], vals = [], raw = []; let name = '', extent = 4096;
    while (L.p < L.end) {
      const u = L.varint(), f = u >> 3;
      if (f === 1) name = L.str(); else if (f === 2) raw.push(L.sub()); else if (f === 3) keys.push(L.str());
      else if (f === 4) vals.push(readValue(L.sub())); else if (f === 5) extent = L.varint(); else L.skip(u & 7);
    }
    const features = []; let step = 0; yield;
    for (const F of raw) { if (!(++step & 63)) yield;
      const props = {}; let type = 0, id, g;
      while (F.p < F.end) {
        const u = F.varint(), f = u >> 3;
        if (f === 1) id = F.varint();
        else if (f === 2) { const s = F.sub(); while (s.p < s.end) { const k = s.varint(); props[keys[k]] = vals[s.varint()]; } }
        else if (f === 3) type = F.varint(); else if (f === 4) g = F.sub(); else F.skip(u & 7);
      }
      if (!g || type < 1 || type > 3) continue;
      const o = { type, props, geom: readGeom(g, type) };
      if (id !== undefined) { o.id = id; if (props.id === undefined) props.id = id; }
      features.push(o);
    }
    out[name] = { extent, features };
  }
  return out;
}

// PMTiles v3 reader over HTTP range requests (own implementation of the public spec). Browser workers and Node 22.
const gunzip = async u => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
export const tileId = (z, x, y) => { let id = (4 ** z - 1) / 3; for (let s = 2 ** (z - 1); s >= 1; s /= 2) { const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0; id += s * s * (3 * rx ^ ry); if (!ry) { if (rx) { x = s - 1 - x & s - 1; y = s - 1 - y & s - 1; } else { x &= s - 1; y &= s - 1; } [x, y] = [y, x]; } else { x &= s - 1; y &= s - 1; } } return id; };
function directory(u) {
  let p = 0; const vi = () => { let r = 0, s = 1, b; do { b = u[p++]; r += (b & 127) * s; s *= 128; } while (b & 128); return r; }, n = vi(), E = Array.from({ length: n }, () => ({ id: 0, run: 0, len: 0, off: 0 }));
  let l = 0; for (const e of E) e.id = l += vi(); for (const e of E) e.run = vi(); for (const e of E) e.len = vi(); E.forEach((e, i) => { const v = vi(); e.off = v ? v - 1 : E[i - 1].off + E[i - 1].len; }); return E;
}
/** range(url, from, length) -> Uint8Array */
export class PMTiles {
  constructor(url, range) { this.url = url; this.range = range; this.leaf = new Map(); this.bytes = 0; }
  async get(o, l) { const u = await this.range(this.url, o, l); this.bytes += u.length; return u; }
  open() { return this.head ||= (async () => {
    const u = await this.get(0, 16384), d = new DataView(u.buffer, u.byteOffset), n = i => Number(d.getBigUint64(i, true)); if (u[0] !== 0x50 || u[1] !== 0x4d || u[7] !== 3) throw new Error('not PMTiles 3');
    const h = { root: n(8), rootLen: n(16), leaf: n(40), data: n(56), dirZip: u[97] === 2, zip: u[98] === 2, min: u[100], max: u[101] }; let r = h.root + h.rootLen <= u.length ? u.subarray(h.root, h.root + h.rootLen) : await this.get(h.root, h.rootLen); h.dir = directory(h.dirZip ? await gunzip(r) : r); return h;
  })().catch(e => { this.head = null; throw e; }); }
  async tile(z, x, y) {
    const h = await this.open(), id = tileId(z, x, y); let D = h.dir;
    for (let k = 0; k < 4; k++) {
      let a = 0, b = D.length - 1, e = null; while (a <= b) { const m = a + b >> 1; if (D[m].id <= id) { e = D[m]; a = m + 1; } else b = m - 1; } if (!e) return null;
      if (e.run) { if (id - e.id >= e.run) return null; const u = await this.get(h.data + e.off, e.len); return h.zip ? gunzip(u) : u; }
      let L = this.leaf.get(e.off); if (!L) { L = this.get(h.leaf + e.off, e.len).then(async u => directory(h.dirZip ? await gunzip(u) : u)); L.catch(() => this.leaf.delete(e.off)); this.leaf.set(e.off, L); if (this.leaf.size > 40) this.leaf.delete(this.leaf.keys().next().value); } D = await L;
    }
    return null;
  }
}

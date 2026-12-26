// Shared maths. Conventions: x east, z south (= -north), y up. heading h: compass radians, 0 = north (-z), clockwise.
// forward = (sin h, -cos h), right = (cos h, sin h). A three.js model whose nose points to -z uses rotation.y = -h.
export const TAU = Math.PI * 2, PI = Math.PI;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrap = (a) => { a = a % TAU; return a > PI ? a - TAU : a < -PI ? a + TAU : a; };
export const angDiff = (a, b) => wrap(a - b);
export const headingOf = (dx, dz) => Math.atan2(dx, -dz);
export const dist = (ax, az, bx, bz) => Math.sqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));
export const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));
export function turnTo(h, t, d) { const e = wrap(t - h); return wrap(h + clamp(e, -d, d)); }

/** sfc32-style small deterministic generator. State is 1 integer so it serialises with the save. */
export class RNG {
  constructor(seed = 1) { this.s = (seed >>> 0) || 1; }
  next() { // mulberry32
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(n) { return (this.next() * n) | 0; }
  pick(arr) { return arr[(this.next() * arr.length) | 0]; }
  chance(p) { return this.next() < p; }
}
export const hash32 = (n) => { n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); return (n ^ (n >>> 16)) >>> 0; };

const INT = new Set('id type kind seg _seg ci color occupants gear _sleep _level _plate _dir _node _nextEnd _crossE edge lane node n turn level resv touched _edge'.split(' ')), settled = new Set();
/** The engine compiles for the kind of value each field has held so far (whole number, fraction, one sort of object) and throws the code away when another comes along. So the first car, person and
 *  path of a page run through all of them at once, and get their values back: nothing changes later in play. */
export function settle(name, o) {
  if (settled.has(name)) return o; settled.add(name); const all = [0.5, {}, [], 'a'];
  for (const k of Object.keys(o)) { const v = o[k], t = typeof v; if (INT.has(k) || t === 'boolean') continue; if (t === 'number') o[k] = v + 0.5; else if (v === undefined) for (const q of all) o[k] = q; else { o[k] = {}; o[k] = []; } o[k] = v; } return o;
}

/** Spatial hash rebuilt each step from an array of {x,z}. Intrusive linked lists in typed arrays: no allocation. */
export class Hash {
  constructor(cell, cap = 512, bits = 10) {
    this.cell = cell; this.inv = 1 / cell; this.mask = (1 << bits) - 1;
    this.head = new Int32Array(1 << bits).fill(-1); this.next = new Int32Array(cap);
    this.items = []; this.n = 0; this.brute = false; this.out = [];
  }
  key(ix, iz) { return (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) & this.mask; }
  build(items) {
    const n = items.length, own = this.items; this.n = n; for (let i = 0; i < n; i++) own[i] = items[i]; // a copy, so removals during the step are safe
    if (this.brute) return;
    if (n > this.next.length) this.next = new Int32Array(n * 2);
    this.head.fill(-1);
    for (let i = 0; i < n; i++) {
      const o = items[i], k = this.key(Math.floor(o.x * this.inv), Math.floor(o.z * this.inv));
      this.next[i] = this.head[k]; this.head[k] = i;
    }
  }
  /** Results are placed in this.out; returns the count. A second query overwrites the first. */
  query(x, z, r) {
    const out = this.out, it = this.items, r2 = r * r; let c = 0;
    if (this.brute) {
      for (let i = 0; i < this.n; i++) { const o = it[i], dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz <= r2) out[c++] = o; }
      return c;
    }
    const x0 = Math.floor((x - r) * this.inv), x1 = Math.floor((x + r) * this.inv), z0 = Math.floor((z - r) * this.inv), z1 = Math.floor((z + r) * this.inv);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) >= this.n) {
      for (let i = 0; i < this.n; i++) { const o = it[i], dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz <= r2) out[c++] = o; }
      return c;
    }
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      for (let i = this.head[this.key(ix, iz)]; i >= 0; i = this.next[i]) {
        const o = it[i];
        if (Math.floor(o.x * this.inv) !== ix || Math.floor(o.z * this.inv) !== iz) continue; // other cell, same bucket
        const dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz <= r2) out[c++] = o;
      }
    }
    return c;
  }
}

/** Swap-remove from an array of entities. */
export function removeAt(arr, i) { const l = arr.length - 1; if (i !== l) arr[i] = arr[l]; arr.length = l; }
export function removeOf(arr, o) { const i = arr.indexOf(o); if (i >= 0) removeAt(arr, i); return i >= 0; }

/** Segment/segment crossing test. */
export function segHit(ax, az, bx, bz, cx, cz, dx, dz) {
  const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz, den = rX * sZ - rZ * sX;
  if (den === 0) return -1;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / den, u = ((cx - ax) * rZ - (cz - az) * rX) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}
export function inPoly(p, x, z) {
  let c = false; const n = p.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  }
  return c;
}

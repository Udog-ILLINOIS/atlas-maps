// Which blocks stand hidden behind the front row of houses. Pure JS, no three.js. Seen from the eye, every wall covers an interval of directions up to some steepness; the steepest cover per direction,
// taken only from walls nearer than the thing in question, is a horizon. What stays below it in all its directions cannot be seen. Walls count at their far end (never too high), gaps between houses stay open.
const N = 4096, K = N / (Math.PI * 2), STEP = 2, NB = 160; // walls wait in rings of 2 m, so nothing has to be sorted
export class Horizon {
  constructor() { this.h = new Float32Array(N); this.part = new Float32Array(N); this.low = new Float32Array(N); this.items = Array.from({ length: NB }, () => []); this.reset(0, 0, 0); }
  reset(x, y, z) { this.x = x; this.y = y; this.z = z; this.h.fill(-1e9); this.part.fill(0); this.low.fill(1e9); for (const l of this.items) l.length = 0; this.next = 0; }
  /** A wall from the ground up to height top (absolute), seen from outside or inside. */
  wall(ax, az, bx, bz, top) {
    ax -= this.x; bx -= this.x; az -= this.z; bz -= this.z; const L = Math.hypot(bx - ax, bz - az); if (L < .3) return; const n = Math.min(8, Math.ceil(L / 30));
    for (let i = 0; i < n; i++) { const t = i / n, u = (i + 1) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, qx = ax + (bx - ax) * u, qz = az + (bz - az) * u, dp = Math.hypot(px, pz), dq = Math.hypot(qx, qz), far = Math.max(dp, dq), near = Math.min(dp, dq); if (near < .5) continue;
      let a = Math.atan2(pz, px), b = Math.atan2(qz, qx), w = b - a; if (w > Math.PI) w -= 2 * Math.PI; else if (w < -Math.PI) w += 2 * Math.PI; if (w < 0) { a = b; w = -w; } if (w < 1e-4 || w > 3) continue; this.items[Math.min(NB - 1, Math.ceil(far / STEP))]?.push({ d: far, a, w, e: top > this.y ? (top - this.y) / far : (top - this.y) / near }); }
  }
  /** Outline of a building (flat x, z ring). Only the sides that face the eye matter. */
  ring(p, top) { let A = 0; const n = p.length; for (let i = 0, j = n - 2; i < n; j = i, i += 2) A += p[j] * p[i + 1] - p[i] * p[j + 1]; for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const s = (p[i] - p[j]) * (this.z - p[j + 1]) - (p[i + 1] - p[j + 1]) * (this.x - p[j]); if (s * A < 0) this.wall(p[j], p[j + 1], p[i], p[i + 1], top); } }
  add(o) { // directions fully covered take the steepness at once; one covered in parts by several walls (a party wall, a corner) takes the lowest of them once the parts add up
    const { h, part, low } = this, s = o.a * K, e = (o.a + o.w) * K, i0 = Math.floor(s), i1 = Math.floor(e); if (i0 === i1) { this.piece(i0, e - s, o.e); return; } this.piece(i0, i0 + 1 - s, o.e); this.piece(i1, e - i1, o.e); for (let i = i0 + 1; i < i1; i++) { const k = i & N - 1; if (o.e > h[k]) h[k] = o.e; } void part; void low;
  }
  piece(i, f, e) { const k = i & N - 1; if (e <= this.h[k]) return; this.low[k] = Math.min(this.low[k], e); if ((this.part[k] += f) >= .97) { this.h[k] = Math.max(this.h[k], this.low[k]); this.part[k] = 0; this.low[k] = 1e9; } }
  /** Is a box (x0 z0 x1 z1) with this top out of sight? Ask in order of growing distance: only walls nearer than the box are used. from: nothing of it is nearer than this. */
  hides(b, top, from = 0) {
    const x0 = b[0] - this.x, z0 = b[1] - this.z, x1 = b[2] - this.x, z1 = b[3] - this.z, d = Math.max(from, Math.hypot(Math.max(x0, 0, -x1), Math.max(z0, 0, -z1)));
    if (d < 8) return false; while (this.next < NB && this.next * STEP <= d) { for (const o of this.items[this.next]) if (o.d <= d) this.add(o); this.next++; }
    const e = top > this.y ? (top - this.y) / d : (top - this.y) / Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))), h = this.h; if (x0 < 0 && x1 > 0 && z0 < 0 && z1 > 0) { for (let i = 0; i < N; i++) if (h[i] < e) return false; return true; }
    const m = Math.atan2((z0 + z1) / 2, (x0 + x1) / 2); let lo = 0, hi = 0; for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { let w = Math.atan2(z, x) - m; if (w > Math.PI) w -= 2 * Math.PI; else if (w < -Math.PI) w += 2 * Math.PI; if (w < lo) lo = w; if (w > hi) hi = w; }
    for (let i = Math.floor((m + lo) * K), j = Math.floor((m + hi) * K); i <= j; i++) if (h[i & N - 1] < e) return false; return true;
  }
}

// Camera in web-mercator world units [0,1], tile size 512 px. All maths in float64; matrices are made relative to the
// centre so that float32 on the GPU stays precise at zoom 22.
export const TILE = 512, FOV = 0.6435011087932844, C = 40075016.686, MAXPITCH = 70;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export { clamp };
export const lon2x = l => (l + 180) / 360, lat2y = l => { const s = Math.sin(Math.max(-85.0511, Math.min(85.0511, l)) * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
export const x2lon = x => (x - Math.floor(x)) * 360 - 180, y2lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
export class Camera {
  constructor() { this.x = .5; this.y = .5; this.zoom = 12; this.bearing = 0; this.pitch = 0; this.w = 800; this.h = 600; this.pad = { l: 0, r: 0, t: 0, b: 0 }; this.update(); }
  update() {
    const { w, h, pad } = this, b = this.bearing * Math.PI / 180, p = this.pitch * Math.PI / 180;
    this.ws = TILE * 2 ** this.zoom; this.D = .5 * h / Math.tan(FOV / 2);
    this.cb = Math.cos(b); this.sb = Math.sin(b); this.cp = Math.cos(p); this.sp = Math.sin(p);
    this.ox = pad.l + (w - pad.l - pad.r) / 2; this.oy = pad.t + (h - pad.t - pad.b) / 2;
    this.lat = y2lat(this.y); this.ppm = this.ws / (C * Math.cos(this.lat * Math.PI / 180)); // px per metre
    // farthest ground distance worth drawing
    const top = this.cp - (this.oy / this.D) * this.sp, far = top > .02 ? this.D * this.cp / top : this.D * 50;
    this.far = Math.min(far * 1.02 + 50, this.D * 14); this.near = Math.max(1, this.D * .04);
    // clip = P * V, column major, input px offset from centre (x east, y south, z up)
    const { D, cb, sb, cp, sp } = this, n = this.near, f = this.far + 200, X = 2 * D / w, Y = 2 * D / h, sx = 2 * this.ox / w - 1, sy = 1 - 2 * this.oy / h, A = (f + n) / (f - n), B = -2 * f * n / (f - n);
    // view x' = cb x + sb y ; y' = -sb x + cb y ; up = -y' cp + z sp ; dist = D - y' sp - z cp
    const dist = [sb * sp, -cb * sp, -cp, D], up = [sb * cp, -cb * cp, sp, 0], rt = [cb, sb, 0, 0], m = this.m = new Float64Array(16);
    for (let i = 0; i < 4; i++) { m[i * 4] = X * rt[i] + sx * dist[i]; m[i * 4 + 1] = Y * up[i] + sy * dist[i]; m[i * 4 + 2] = A * dist[i] + (i === 3 ? B : 0); m[i * 4 + 3] = dist[i]; }
    return this;
  }
  /** matrix for local units: world = origin + unit*scale(world units); z in metres */
  matrix(ox, oy, unit, out = new Float32Array(16)) {
    const m = this.m, s = unit * this.ws, tx = (ox - this.x) * this.ws, ty = (oy - this.y) * this.ws, k = this.ppm;
    for (let r = 0; r < 4; r++) { out[r] = m[r] * s; out[4 + r] = m[4 + r] * s; out[8 + r] = m[8 + r] * k; out[12 + r] = m[r] * tx + m[4 + r] * ty + m[12 + r]; }
    return out;
  }
  /** world -> [screen x, screen y, distance]; picks the copy of the world nearest to the centre */
  project(x, y, z = 0, o = [0, 0, 0]) { return this.raw(x + Math.round(this.x - x), y, z, o); }
  raw(x, y, z = 0, o = [0, 0, 0]) {
    const dx = (x - this.x) * this.ws, dy = (y - this.y) * this.ws, h = z * this.ppm, xr = this.cb * dx + this.sb * dy, yr = -this.sb * dx + this.cb * dy;
    const d = this.D - yr * this.sp - h * this.cp, k = d > 1 ? this.D / d : -1;
    o[0] = this.ox + xr * k; o[1] = this.oy - (-yr * this.cp + h * this.sp) * k; o[2] = d; return o;
  }
  unproject(sx, sy) {
    const a = (sx - this.ox) / this.D, b = (this.oy - sy) / this.D, den = Math.max(this.cp - b * this.sp, .04);
    const yr = -b * this.D / den, dist = this.D - yr * this.sp, xr = a * dist;
    return [this.x + (this.cb * xr - this.sb * yr) / this.ws, this.y + (this.sb * xr + this.cb * yr) / this.ws];
  }
  /** move so that world point lies under a screen point */
  pin(world, sx, sy) { const u = this.unproject(sx, sy); this.x += world[0] - u[0]; this.y += world[1] - u[1]; this.update(); }
  footprint(m = 0) { return [[-m, -m], [this.w + m, -m], [this.w + m, this.h + m], [-m, this.h + m]].map(p => this.unproject(p[0], p[1])); }
  get lngLat() { return [x2lon(this.x - Math.floor(this.x)), y2lat(this.y)]; }
  set lngLat([a, b]) { this.x = lon2x(a); this.y = lat2y(b); }
}

// Named spots of our Miami. Coordinates are real street locations; every name here is invented.
import { dist, wrap, hash32, PI } from './util.js';
import { toLocal } from '../../../core/geo.js';
export const ll = (lat, lon) => { const [e, n] = toLocal(lon, lat); return [e, -n]; };
const P = (kind, id, name, lat, lon, extra) => ({ kind, id, name, lat, lon, ...extra });
export const PLACES = [
  P('gun', 'gun1', 'Tamiami Tackle & Arms', 25.7655, -80.233), P('gun', 'gun2', 'Upriver Arms', 25.8125, -80.1995), P('gun', 'gun3', 'Sandbar Sporting', 25.7892, -80.1335),
  P('clothes', 'cl1', 'Biscayne Threads', 25.7741, -80.1915), P('clothes', 'cl2', 'Sunday Linen', 25.7895, -80.1375), P('clothes', 'cl3', 'Segunda Vuelta Thrift', 25.7665, -80.2085),
  P('respray', 'rs1', 'Second Coat', 25.8025, -80.2035), P('respray', 'rs2', 'Eighth Street Finish', 25.7667, -80.2035), P('respray', 'rs3', 'Salt & Primer', 25.7935, -80.1435),
  P('safehouse', 'sh1', 'Marisol’s walk-up', 25.7625, -80.1965), P('safehouse', 'sh2', 'Dex’s boatyard room', 25.7735, -80.2055),
  P('hospital', 'h1', 'Civic Hospital', 25.7905, -80.211), P('hospital', 'h2', 'Bayshore Medical', 25.812, -80.1415), P('hospital', 'h3', 'Roads Urgent Care', 25.7535, -80.206),
  P('police', 'p1', 'River Precinct', 25.7765, -80.1985), P('police', 'p2', 'Beach Precinct', 25.7815, -80.1345), P('police', 'p3', 'Upper Avenue Precinct', 25.8325, -80.1935),
  P('store', 'st1', 'Ventanita Dos Primas', 25.7659, -80.2145), P('store', 'st2', 'Flagler Quick Stop', 25.7743, -80.2035), P('store', 'st3', 'Palma Spirits', 25.8005, -80.1915), P('store', 'st4', 'Ocean Drift Souvenirs', 25.7825, -80.1325), P('store', 'st5', 'Night Heron Pharmacy', 25.8265, -80.1955),
  P('job', 'dl1', 'La Ola Bakery', 25.7648, -80.2012, { job: 'delivery' }), P('job', 'dl2', 'Hold Fast Couriers', 25.7995, -80.2, { job: 'delivery' }), P('job', 'tx1', 'Pelican Cab stand', 25.776, -80.1915, { job: 'taxi' }), P('job', 'rc1', 'Causeway Run', 25.7878, -80.1905, { job: 'race' }), P('job', 'rc2', 'Eighth to the Water', 25.7662, -80.2215, { job: 'race' }),
  P('spot', 'start', 'Brickell side street', 25.76542, -80.19292), P('spot', 'lot', 'Tidewater Towing', 25.7672, -80.1965), P('spot', 'boatyard', 'Promesa Boatyard', 25.7738, -80.2065), P('spot', 'icehouse', 'Fulgencio Ice & Crab', 25.7788, -80.2075), P('spot', 'oyster', 'The Gilded Grouper', 25.7612, -80.1915), P('spot', 'gallery', 'Vane sales gallery', 25.8003, -80.1985), P('spot', 'dropoff', 'Edgewater seawall', 25.7962, -80.1875), P('spot', 'depot', 'Rail yard sheds', 25.8075, -80.2045), P('spot', 'penthouse', 'Vane tower valet', 25.7702, -80.1895), P('spot', 'marina', 'Island marina', 25.7905, -80.1615), P('spot', 'overlook', 'Bayfront steps', 25.7768, -80.1868),
];
const CELL = 800, JOBS = new Set(['race', 'delivery', 'taxi', 'chase']);
const RATE = { store: 85, respray: 45, clothes: 40, gun: 35, hospital: 30, police: 30, safehouse: 25, delivery: 35, taxi: 25, race: 25, chase: 30 }; // chance per square, percent
const FROM = { store: ['store'], respray: ['respray'], clothes: ['clothes'], hospital: ['hospital'], police: ['police'], safehouse: ['stay'], delivery: ['food'], taxi: ['stop', 'sight'], race: ['park', 'sight'] };
const NAMES = { // invented: a shop you can rob never carries the name of the real one
  store: ['{street} Quick Stop', 'Two Sisters Market', '{street} Corner Shop', 'Night Heron Drugs', 'Lucky Penny Grocer', 'Last Bus Snacks'], respray: ['Second Coat', '{street} Finish', 'Salt & Primer', 'Dry by Five'], clothes: ['Sunday Linen', 'Second Lap Thrift', '{street} Threads', 'Plain Good Coats'],
  gun: ['Upriver Arms', 'Long Shot Supply', '{street} Tackle & Arms'], hospital: ['{street} Urgent Care', 'Civic Hospital', 'Good Shepherd Clinic'], police: ['{street} Precinct', 'Central Precinct'], safehouse: ['{street} walk-up', 'Room over the laundry', 'Top-floor back room'],
  delivery: ['La Ola Bakery', 'Hold Fast Couriers', 'Hot Tray Kitchen'], taxi: ['Pelican Cab stand'], race: ['{street} Run', 'Midnight Loop', 'Long Way Home'], chase: ['Tidewater Towing', 'Fair Play Recovery'] };
export class Places {
  constructor(sim) { this.sim = sim; this.all = []; this.by = {}; this.cells = new Set(); this.fixed = false; if (sim.net.live) return; for (const d of PLACES) { const [x, z] = ll(d.lat, d.lon), k = this.kerb(x, z); if (!k) continue; const p = { ...d, ...k }; this.all.push(p); this.by[p.id] = p; } }
  /** Point on the pavement nearest (x,z): {x,z,heading (facing the road), rx,rz,rh (lane beside it), edge}. */
  kerb(x, z, maxCls = 5, r = 900) {
    const net = this.sim.net, o = {}; let R = 60, ok = false; while (R <= r && !(ok = this.near5(x, z, R, o, maxCls))) R *= 2.2; if (!ok) return null; const w = net.walk(o.edge); if (!w) return null; const p = w.path, m = { seg: 0 }; let bs = 0, bd = 1e18; for (let s = 1; s < p.len - 1; s += 2) { p.at(s, m); const d = (m.px - x) ** 2 + (m.pz - z) ** 2; if (d < bd) { bd = d; bs = s; } } if (p.len < 3) bs = p.len / 2; m.seg = 0; p.at(bs, m);
    const L = net.lane(o.edge, net.lanes(o.edge) - 1), q = { seg: 0 }; L.at((bs / p.len) * L.len, q); return { x: m.px, z: m.pz, heading: wrap(m.ph - (PI / 2) * net.sd), rx: q.px, rz: q.pz, rh: q.ph, edge: o.edge, y: 0 };
  }
  /** Not a bridge approach: no raised road within 130 m along connected streets, and level ground if the terrain is loaded. */
  flat(e) {
    const net = this.sim.net, g = net.g, c = (this._flat ??= new Map()); let v = c.get(e); if (v === undefined) {
      v = true; const q = [[g.edgeTo[e], 0], [g.edgeFrom[e], 0]], seen = new Set([g.edgeTo[e], g.edgeFrom[e]]);
      for (let k = 0; k < q.length && v; k++) { const [n, d] = q[k], go = (f, m) => { if (net.cls[f] > 5) return; if (g.edgeLevel[f] > 0) { v = false; return; } if (d + g.edgeLen[f] < 130 && !seen.has(m)) { seen.add(m); q.push([m, d + g.edgeLen[f]]); } }; for (let i = g.firstOut[n]; i < g.firstOut[n + 1]; i++) go(g.outEdges[i], g.edgeTo[g.outEdges[i]]); for (let i = net.firstIn[n]; i < net.firstIn[n + 1]; i++) go(net.inEdges[i], g.edgeFrom[net.inEdges[i]]); }
      c.set(e, v);
    }
    if (!v) return false; const u = g.edgeFrom[e], w = g.edgeTo[e], x = (net.nx[u] + net.nx[w]) / 2, z = (net.nz[u] + net.nz[w]) / 2; if (net.live) return !this.sim.env.ready(x, z) || Math.abs(net.yAt(net.nx[u], net.nz[u], 0) - net.yAt(net.nx[w], net.nz[w], 0)) < 1; return !this.sim.env.ready(x, z) || Math.max(net.yAt(net.nx[u], net.nz[u], 0), net.yAt(net.nx[w], net.nz[w], 0)) < 0.7;
  }
  near5(x, z, R, o, maxCls) { // nearest edge with a usable ground-level pavement
    const net = this.sim.net, E = net.edgesNear(x, z, R).slice(); let b = 1e18, e0 = -1; for (const e of E) { if (!net.hasWalk(e) || net.g.edgeLevel[e] !== 0 || net.cls[e] > maxCls || net.g.edgeLen[e] < 22 || !this.flat(e)) continue; const g = net.geom(e); for (let i = 0; i + 3 < g.length; i += 2) { const ax = g[i], az = g[i + 1], dx = g[i + 2] - ax, dz = g[i + 3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), side = ((x - ax) * -dz + (z - az) * dx) * net.sd; const d = Math.hypot(x - ax - dx * t, z - az - dz * t) + (side < 0 ? 3 : 0); if (d < b) { b = d; e0 = e; } } } if (e0 < 0 || b > R * 1.3) return false; o.edge = e0; return true;
  }
  // ---- free roam: places made up for wherever we are -------------------------------------------
  /** Every 800 m square of the world has its own places, decided by its position alone: the same ones for everybody and whenever you come back.
   *  They stand where the map has something of the kind, or else on some street of the square. Returns true when anything changed. */
  renew(x, z) {
    if (this.fixed) return false; const n0 = this.all.length, C = CELL; let made = 0;
    for (let i = this.all.length - 1; i >= 0; i--) { const p = this.all[i]; if (dist(p.x, p.z, x, z) > 3200 && !this.busy(p)) { this.all.splice(i, 1); delete this.by[p.id]; } } for (const k of this.cells) { const [a, b] = k.split(','); if (dist((+a + 0.5) * C, (+b + 0.5) * C, x, z) > 3800) this.cells.delete(k); }
    const near = []; for (let a = Math.floor((x - 1150) / C); a <= Math.floor((x + 1150) / C); a++) for (let b = Math.floor((z - 1150) / C); b <= Math.floor((z + 1150) / C); b++) { const d = dist((a + 0.5) * C, (b + 0.5) * C, x, z); if (d < 1150) near.push([a, b, d]); } near.sort((p, q) => p[2] - q[2]);
    for (const [a, b] of near) { const key = a + ',' + b; if (this.cells.has(key)) continue; this.cells.add(key); for (const k in RATE) if (hash32(this.salt(a, b, k)) % 100 < RATE[k]) made += this.found(a, b, k); }
    for (const k in RATE) for (const [a, b] of near) { if (this.all.some((p) => (p.job ?? p.kind) === k)) break; made += this.found(a, b, k); } // never a town without a hospital
    return made > 0 || this.all.length !== n0;
  }
  busy(p) { return this.sim.loops?.m?.id === p.id || this.sim.loops?.m?.store?.id === p.id; }
  salt(a, b, k) { let h = 7; for (let i = 0; i < k.length; i++) h = (Math.imul(h, 31) + k.charCodeAt(i)) | 0; return (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ h) >>> 0; }
  found(a, b, k) {
    const h = this.salt(a, b, k), id = `${k}_${a}_${b}`, C = CELL; if (this.by[id]) return 0; let best = null, bh = 1e18; const want = FROM[k]; if (want) for (const q of this.sim.net.g.pois ?? []) { if (!want.includes(q.kind) || Math.floor(q.x / C) !== a || Math.floor(q.z / C) !== b) continue; const w = hash32((Math.round(q.x * 2) * 92821) ^ Math.round(q.z * 2) ^ h); if (w < bh) { bh = w; best = q; } }
    for (let t = 0; t < 4; t++) { const x = !t && best ? best.x : (a + 0.1 + (hash32(h + t * 3 + 1) % 800) / 1000) * C, z = !t && best ? best.z : (b + 0.1 + (hash32(h + t * 3 + 2) % 800) / 1000) * C, s = this.kerb(x, z, 5, 140); if (!s || this.sim.env.isWater(s.x, s.z) || this.all.some((p) => dist(p.x, p.z, s.x, s.z) < 25)) continue; return this.put({ kind: k, id, name: this.title(k, s, h) }, s); }
    return 0;
  }
  title(k, s, h) { const L = NAMES[k] ?? ['Spot'], n = L[hash32(h + 9) % L.length], st = this.sim.phone.street(s.rx, s.rz); return n.replace('{street}', /^(a side street|the waterfront)$/.test(st) ? 'Corner' : st); }
  put(d, s) { const job = JOBS.has(d.kind) ? d.kind : undefined, p = { ...d, ...s, kind: job ? 'job' : d.kind, job }; this.all.push(p); this.by[p.id] = p; return 1; }
  /** The page's own list instead: [{kind,name,x,z}]. Each is moved to the nearest pavement; ones without a street nearby are dropped. */
  set(list) { this.fixed = true; this.all.length = 0; this.by = {}; list.forEach((q, i) => { const s = this.kerb(q.x, q.z, 5, 250); if (s) this.put({ kind: q.kind, id: q.id ?? `${q.kind}_${i}`, name: q.name ?? this.title(q.kind, s, i) }, s); }); return this.all.length; }
  near(kind, x, z) { let b = null, d = 1e18; for (const p of this.all) if (p.kind === kind) { const q = dist(p.x, p.z, x, z); if (q < d) { d = q; b = p; } } return b ?? this.start(); }
  get(id) { return this.by[id] ?? this.start(); }
  start() { return this.by.start ?? this.kerb(0, 0) ?? { x: 0, z: 0, heading: 0, rx: 0, rz: 0, rh: 0 }; }
}

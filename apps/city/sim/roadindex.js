// Segment index of a road graph (static hash in CSR form, 40 m cells, x east / z south). No imports: the live graph builds it in its worker.
export function indexRoads(g) {
  const C = 40, X = g.nodeXY; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let e = 0; e < g.edgeCount; e++) if (!g.alive || g.alive[e]) for (const v of [g.edgeFrom[e], g.edgeTo[e]]) { const x = X[2 * v], z = -X[2 * v + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  if (x0 > x1) x0 = z0 = x1 = z1 = 0; x0 -= 200; z0 -= 200; x1 += 200; z1 += 200; const w = Math.ceil((x1 - x0) / C), h = Math.ceil((z1 - z0) / C), start = new Uint32Array(w * h + 1), se = [], sc = [], sp = [];
  for (let e = 0; e < g.edgeCount; e++) {
    const r = g.edgeReverse[e]; if ((r >= 0 && r < e) || (g.alive && !g.alive[e])) continue; // one direction only
    const s = g.geom(e); let n = 0, px = 0, pz = 0; const put = (ax, az, bx, bz) => { const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) - 12 - x0) / C)), cx1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + 12 - x0) / C)), cz0 = Math.max(0, Math.floor((Math.min(az, bz) - 12 - z0) / C)), cz1 = Math.min(h - 1, Math.floor((Math.max(az, bz) + 12 - z0) / C)), k = sp.length; sp.push(ax, az, bx, bz); for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) { se.push(e); sc.push(cz * w + cx, k); start[cz * w + cx + 1]++; } };
    for (let i = 0; i < s.length; i += 2) { const x = s[i], z = -s[i + 1]; if (n && Math.hypot(x - px, z - pz) < 0.05) continue; if (n) put(px, pz, x, z); px = x; pz = z; n++; }
    if (n < 2) { const f = g.edgeFrom[e], t = g.edgeTo[e]; put(X[2 * f], -X[2 * f + 1], X[2 * t] + (f === t ? 0.1 : 0), -X[2 * t + 1] + 0.01); }
  }
  for (let i = 0; i < w * h; i++) start[i + 1] += start[i]; const cur = start.slice(0, w * h), n = se.length, segE = new Uint32Array(n), segA = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) { const j = cur[sc[2 * k]]++, p = sc[2 * k + 1]; segE[j] = se[k]; segA[j * 4] = sp[p]; segA[j * 4 + 1] = sp[p + 1]; segA[j * 4 + 2] = sp[p + 2]; segA[j * 4 + 3] = sp[p + 3]; }
  return { x0, z0, w, h, start, segE, segA };
}

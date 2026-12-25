// Synthetic grid city used by the sim tests: n x n blocks of `block` metres, two-lane avenues every third street, signals on them.
export function gridGraph({ n = 8, block = 110, signals = true } = {}) {
  const N = n * n, nodeXY = new Float32Array(N * 2), nodeSignal = new Uint8Array(N), id = (i, j) => j * n + i, half = ((n - 1) * block) / 2;
  const from = [], to = [], cls = [], lanes = [], major = (k) => k % 3 === 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { nodeXY[id(i, j) * 2] = i * block - half; nodeXY[id(i, j) * 2 + 1] = j * block - half; if (signals && (major(i) || major(j)) && i > 0 && j > 0 && i < n - 1 && j < n - 1) nodeSignal[id(i, j)] = 1; }
  const add = (a, b, m) => { from.push(a, b); to.push(b, a); cls.push(m ? 0 : 1, m ? 0 : 1); lanes.push(m ? 2 : 1, m ? 2 : 1); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (i + 1 < n) add(id(i, j), id(i + 1, j), major(j)); if (j + 1 < n) add(id(i, j), id(i, j + 1), major(i)); }
  const E = from.length, edgeFrom = Uint32Array.from(from), edgeTo = Uint32Array.from(to), edgeReverse = new Int32Array(E).map((_, e) => e ^ 1), firstOut = new Uint32Array(N + 1), outEdges = new Uint32Array(E);
  for (const f of from) firstOut[f + 1]++; for (let i = 0; i < N; i++) firstOut[i + 1] += firstOut[i]; const c = firstOut.slice(); from.forEach((f, e) => (outEdges[c[f]++] = e));
  const g = { nodeCount: N, nodeXY, edgeCount: E, edgeFrom, edgeTo, edgeLen: new Float32Array(E).fill(block), edgeSpeed: Float32Array.from(cls, (k) => (k ? 11 : 15.6)), edgeClass: Uint8Array.from(cls), classNames: ['primary', 'residential'], edgeLanes: Uint8Array.from(lanes), edgeReverse, edgeNameIdx: new Uint32Array(E), names: ['Test St'], edgeLevel: new Int8Array(E), nodeSignal, firstOut, outEdges,
    geom: (e) => Float32Array.of(nodeXY[from[e] * 2], nodeXY[from[e] * 2 + 1], nodeXY[to[e] * 2], nodeXY[to[e] * 2 + 1]),
    allowedNext: (e) => { const o = []; for (let i = firstOut[to[e]]; i < firstOut[to[e] + 1]; i++) o.push(outEdges[i]); return o; } };
  return g;
}
/** One building per block, 14 m back from the streets. */
export function gridColliders({ n = 8, block = 110 } = {}) {
  const half = ((n - 1) * block) / 2, polys = [], m = 14;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const x = i * block - half, e = j * block - half; polys.push({ poly: Float32Array.of(x + m, -(e + m), x + block - m, -(e + m), x + block - m, -(e + block - m), x + m, -(e + block - m)), h: 20, mh: 0 }); }
  return { query(x, z, r) { return polys.filter((p) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.poly.length; i += 2) { a = Math.min(a, p.poly[i]); b = Math.max(b, p.poly[i]); c = Math.min(c, p.poly[i + 1]); d = Math.max(d, p.poly[i + 1]); } return x + r > a && x - r < b && z + r > c && z - r < d; }); } };
}
export const dryWater = { isWater: () => false };
export const flatGround = { height: (x, z, l) => (l > 0 ? l * 5 : 0) };

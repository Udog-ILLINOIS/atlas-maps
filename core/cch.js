// Customizable Contraction Hierarchy (Dibbelt, Strasser, Wagner 2014/2016) on typed arrays.
// Vertices are identified by RANK (0 = contracted first). Topology depends only on the graph and the order;
// customize() turns integer arc weights into shortcut weights; query() climbs the elimination tree.
export const INF = 1e9;   // INF + INF still fits an int32

// n vertices; arcs given as rank pairs (tail, head). Returns the chordal supergraph (upward adjacency, sorted) and elimination tree.
export function buildTopology(n, tail, head) {
  const m = tail.length, deg = new Uint32Array(n + 1);
  for (let i = 0; i < m; i++) if (tail[i] !== head[i]) deg[Math.min(tail[i], head[i]) + 1]++;
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const nb = new Uint32Array(deg[n]), fill = deg.slice();
  for (let i = 0; i < m; i++) if (tail[i] !== head[i]) { const a = Math.min(tail[i], head[i]); nb[fill[a]++] = Math.max(tail[i], head[i]); }
  const parent = new Int32Array(n).fill(-1), firstUp = new Uint32Array(n + 1), mark = new Int32Array(n).fill(-1);
  const childHead = new Int32Array(n).fill(-1), childNext = new Int32Array(n).fill(-1);
  let up = new Uint32Array(Math.max(1024, m * 4)), size = 0;
  for (let v = 0; v < n; v++) {
    const start = size; mark[v] = v;
    const need = size + n - v; if (need > up.length) { const u = new Uint32Array(Math.max(need, up.length * 1.6 | 0)); u.set(up); up = u; }
    for (let i = deg[v]; i < deg[v + 1]; i++) { const w = nb[i]; if (mark[w] !== v) { mark[w] = v; up[size++] = w; } }
    for (let c = childHead[v]; c >= 0; c = childNext[c])
      for (let i = firstUp[c]; i < firstUp[c + 1]; i++) { const w = up[i]; if (mark[w] !== v) { mark[w] = v; up[size++] = w; } }
    if (size - start > 1) up.subarray(start, size).sort();
    firstUp[v + 1] = size;
    if (size > start) { const p = parent[v] = up[start]; childNext[v] = childHead[p]; childHead[p] = v; }
  }
  return { n, firstUp, head: up.slice(0, size), parent };
}

export class CCH {
  // topo from buildTopology (possibly with always-infinite arcs pruned; `parent` must stay the elimination tree).
  constructor(topo) {
    const { n, firstUp, head, parent } = topo;
    Object.assign(this, { n, firstUp, head, parent, m: head.length });
    const m = this.m, fd = this.firstDown = new Uint32Array(n + 1);
    for (let i = 0; i < m; i++) fd[head[i] + 1]++;
    for (let i = 0; i < n; i++) fd[i + 1] += fd[i];
    const down = this.downArc = new Uint32Array(m), pos = fd.slice();   // arcs (z -> x), z ascending
    this.tail = new Uint32Array(m);
    for (let v = 0; v < n; v++) for (let a = firstUp[v]; a < firstUp[v + 1]; a++) { this.tail[a] = v; down[pos[head[a]]++] = a; }
    this.pos = new Int32Array(n).fill(-1);
    // query scratch
    this.df = new Int32Array(n).fill(INF); this.db = new Int32Array(n).fill(INF);
    this.pf = new Int32Array(n).fill(-1); this.pb = new Int32Array(n).fill(-1);
    this.tag = new Uint8Array(n);
  }
  findArc(a, b) {   // arc id of the undirected pair, -1 if none
    if (a > b) { const t = a; a = b; b = t; }
    let lo = this.firstUp[a], hi = this.firstUp[a + 1] - 1;
    const H = this.head;
    while (lo <= hi) { const mid = (lo + hi) >> 1, h = H[mid]; if (h === b) return mid; if (h < b) lo = mid + 1; else hi = mid - 1; }
    return -1;
  }
  newMetric() { const m = this.m; return { up: new Int32Array(m), dn: new Int32Array(m), upMid: new Int32Array(m), dnMid: new Int32Array(m) }; }
  // slot: Int32Array, input arc i -> 2*arc + (0 if tail<head (up), 1 if down); w: integer weights
  slots(tail, head) {
    const s = new Int32Array(tail.length);
    for (let i = 0; i < s.length; i++) { const a = tail[i] === head[i] ? -1 : this.findArc(tail[i], head[i]); s[i] = a < 0 ? -1 : 2 * a + (tail[i] < head[i] ? 0 : 1); }
    return s;
  }
  customize(slot, w, metric = this.newMetric()) {
    const { up, dn, upMid, dnMid } = metric, { firstUp, head, firstDown, downArc, tail, pos, n } = this;
    up.fill(INF); dn.fill(INF); upMid.fill(-1); dnMid.fill(-1);
    for (let i = 0; i < slot.length; i++) { const s = slot[i]; if (s < 0) continue; const a = s >> 1, t = s & 1 ? dn : up; if (w[i] < t[a]) t[a] = w[i]; }
    for (let x = 0; x < n; x++) {
      const xs = firstUp[x], xe = firstUp[x + 1];
      if (xs === xe) continue;
      for (let c = xs; c < xe; c++) pos[head[c]] = c;
      for (let d = firstDown[x], de = firstDown[x + 1]; d < de; d++) {
        const a = downArc[d], z = tail[a], uzx = up[a], dxz = dn[a];
        for (let b = a + 1, be = firstUp[z + 1]; b < be; b++) {
          const c = pos[head[b]];
          if (c < 0) continue;                       // only when pruned: that shortcut is infinite in every metric
          const p = dxz + up[b]; if (p < up[c]) { up[c] = p; upMid[c] = z; }
          const q = dn[b] + uzx; if (q < dn[c]) { dn[c] = q; dnMid[c] = z; }
        }
      }
      for (let c = xs; c < xe; c++) pos[head[c]] = -1;
    }
    return metric;
  }
  // sources/targets: rank arrays with initial integer costs (>= 0). collect: also return meeting candidates [rank, cost].
  query(metric, src, srcCost, dst, dstCost, collect = 0) {
    const { df, db, pf, pb, tag, parent, firstUp, head } = this, { up, dn } = metric;
    // union of elimination-tree ancestor chains, visited in ascending rank via a small k-way merge of chain cursors
    const cur = [];
    for (let i = 0; i < src.length; i++) { const v = src[i]; if (srcCost[i] < df[v]) { df[v] = srcCost[i]; pf[v] = -1; } if (!(tag[v] & 4)) { tag[v] |= 4; cur.push(v); } }
    for (let i = 0; i < dst.length; i++) { const v = dst[i]; if (dstCost[i] < db[v]) { db[v] = dstCost[i]; pb[v] = -1; } if (!(tag[v] & 4)) { tag[v] |= 4; cur.push(v); } }
    let best = INF, meet = -1, visited = 0;
    const seen = this.seen ??= new Int32Array(this.n), slack = collect ? collect : 1, cand = collect ? [] : null;
    while (cur.length) {
      let k = 0, v = cur[0];
      for (let i = 1; i < cur.length; i++) if (cur[i] < v) { v = cur[i]; k = i; }
      const p = parent[v];
      if (p < 0 || (tag[p] & 4)) { cur[k] = cur[cur.length - 1]; cur.pop(); } else { tag[p] |= 4; cur[k] = p; }
      seen[visited++] = v;
      const a = df[v], b = db[v], lim = best * slack;
      if (a < INF && b < INF) { const s = a + b; if (s < best) { best = s; meet = v; } if (cand) cand.push(v, s); }
      if (a < lim) for (let i = firstUp[v], e = firstUp[v + 1]; i < e; i++) { const h = head[i], d = a + up[i]; if (d < df[h]) { df[h] = d; pf[h] = i; } }
      if (b < lim) for (let i = firstUp[v], e = firstUp[v + 1]; i < e; i++) { const h = head[i], d = b + dn[i]; if (d < db[h]) { db[h] = d; pb[h] = i; } }
    }
    let result = null;
    if (best < INF) {
      result = { cost: best, meet, visited, path: (v = meet) => this.unpack(metric, v), cand };
      if (collect) result.paths = null;
    }
    this._visited = visited;
    if (result && !collect) result.ranks = this.unpack(metric, meet);
    if (!result || !collect) this.release();
    return result;
  }
  release() {   // must be called after a collect query once its paths were unpacked
    const { df, db, tag, seen } = this;
    for (let i = 0; i < this._visited; i++) { const v = seen[i]; df[v] = INF; db[v] = INF; tag[v] = 0; }
    this._visited = 0;
  }
  // cost only: no unpacking
  distance(metric, src, srcCost, dst, dstCost) { const r = this.query(metric, src, srcCost, dst, dstCost, 1); if (!r) return INF; const c = r.cost; this.release(); return c; }
  unpack(metric, meet) {
    const { pf, pb, tail } = this, left = [], out = [];
    for (let v = meet, a; (a = pf[v]) >= 0; v = tail[a]) left.push(a);
    let v = left.length ? tail[left[left.length - 1]] : meet;
    out.push(v);
    for (let i = left.length - 1; i >= 0; i--) this._expand(metric, left[i], 0, out);
    for (let u = meet, a; (a = pb[u]) >= 0; u = tail[a]) this._expand(metric, a, 1, out);
    return out;
  }
  _expand(metric, arc, dir, out) {   // dir 0: tail->head, 1: head->tail; appends every vertex after the first
    const { tail, head } = this, st = [arc * 2 + dir];
    while (st.length) {
      const s = st.pop(), a = s >> 1, d = s & 1, z = (d ? metric.dnMid : metric.upMid)[a], t = tail[a], h = head[a];
      if (z < 0) { out.push(d ? t : h); continue; }
      const at = this.findArc(z, t), ah = this.findArc(z, h);
      if (d) st.push(at * 2, ah * 2 + 1);        // h -> z (down on arc z-h), then z -> t (up on arc z-t)
      else st.push(ah * 2, at * 2 + 1);
    }
  }
}

// Builds a real Router from a hand-drawn network. nodes: {A:[east,north] metres}; links: 'A-B' two-way, 'A>B' one-way; opts: name, cls, ref, link, round, via:[[e,n]..]
import { Router } from '../../core/router.js';
import { C, FLAG, CTL, buildCar, buildFoot, footArcs, stateArcs, quantize, writePack } from '../../core/roadgraph.js';
import { buildTopology } from '../../core/cch.js';
import { fromLocal } from '../../core/geo.js';
export function tiny(nodes, links, { bans = [], signals = [] } = {}) {
  const id = Object.fromEntries(Object.keys(nodes).map((k, i) => [k, i])), n = links.length, names = [''], nid = s => { let i = names.indexOf(s || ''); if (i < 0) i = names.push(s) - 1; return i; };
  const u8 = () => new Uint8Array(n), t = { linkCount: n, nodeCount: Object.keys(nodes).length, from: new Uint32Array(n), to: new Uint32Array(n), cls: u8(), flags: u8(), level: new Int8Array(n), name: new Uint16Array(n), ref: new Uint16Array(n), dirs: u8(), sf: u8(), sb: u8(), ctlF: u8(), ctlB: u8(), nodeSignal: new Uint8Array(Object.keys(nodes).length), pts: [], bans: [] };
  const ends = []; links.forEach(([k, o = {}], i) => { const one = k.includes('>'), [a, b] = k.split(/[->]/); ends.push([a, b, one]); t.from[i] = id[a]; t.to[i] = id[b]; t.cls[i] = C[o.cls || 'residential']; t.flags[i] = (o.link ? FLAG.LINK : 0) | (o.round ? FLAG.ROUNDABOUT : 0) | (o.toll ? FLAG.TOLL : 0) | (o.priv ? FLAG.PRIVATE : 0); t.name[i] = nid(o.name); t.ref[i] = nid(o.ref); t.dirs[i] = one ? 1 : 3; t.sf[i] = t.sb[i] = o.mph || 0; t.pts.push([nodes[a], ...(o.via || []), nodes[b]].map(p => fromLocal(...p))); });
  for (const s of signals) { t.nodeSignal[id[s]] = 1; ends.forEach(([a, b], i) => { if (b === s) t.ctlF[i] = CTL.SIGNAL; if (a === s) t.ctlB[i] = CTL.SIGNAL; }); }
  let e = 0; const eid = {}; ends.forEach(([a, b, one]) => { eid[a + b] = e++; if (!one) eid[b + a] = e++; });
  t.bans = bans.map(s => { const v = s.split('>'), r = []; for (let i = 1; i < v.length; i++) r.push(eid[v[i - 1] + v[i]]); return r; });
  const g = buildCar(t), a = stateArcs(g), rank = Uint32Array.from({ length: g.stateCount }, (_, i) => i), F = { linkCount: n, nodeCount: t.nodeCount, from: t.from, to: t.to, cls: t.cls, flags: u8(), level: t.level, name: t.name, dirs: Uint8Array.from(t.dirs, d => 1 | (d & 1 ? 2 : 0) | (d & 2 ? 4 : 0)), pts: t.pts }, fa = footArcs(F);
  const { bin, meta } = writePack({ car: t, carRank: rank, carTopo: buildTopology(g.stateCount, a.tail, a.head), foot: F, footRank: Uint32Array.from({ length: F.nodeCount }, (_, i) => i), footTopo: buildTopology(F.nodeCount, fa.tail, fa.head) });
  meta.names = names; const R = new Router(JSON.parse(JSON.stringify(meta)), bin.buffer.slice(0)); return { R, eid, at: (k, de = 0, dn = 0) => fromLocal(nodes[k][0] + de, nodes[k][1] + dn), ll: (x, y) => fromLocal(x, y) };
}
export function rng(seed) { let s = seed >>> 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

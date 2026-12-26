// Raw tiles of Overture's base and places archives (OpenStreetMap land, land use, water, street furniture with their full tags). No imports from world/**: any worker may load this.
import { PMTiles } from '../shapes/pmtiles.js';
import { release } from '../shapes/overture.js';
import { once } from './keep.js';
const HOST = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com', KNOWN = '2026-12-16.0';
const late = (signal, ms) => signal && AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
const range = async (url, o, l) => { const r = await fetch(url, { headers: { Range: `bytes=${o}-${o + l - 1}` }, credentials: 'omit', signal: late(null, 40000) }); if (r.status !== 206) { r.body?.cancel(); throw new Error('HTTP ' + r.status); } return new Uint8Array(await r.arrayBuffer()); };
export const net = { range }; // replaced in tests
const files = new Map();
/** the newest release that still answers; the known one first, which saves a request */
const open = name => { let p = files.get(name); if (!p) { files.set(name, p = (async () => { let err; const tried = new Set(); for (const list of [async () => [KNOWN], release]) for (const r of (await list()).slice(0, 3)) { if (tried.has(r)) continue; tried.add(r); const a = new PMTiles(`${HOST}/tiles/${r}/${name}.pmtiles`, (...q) => net.range(...q)); try { const h = await a.open(); a.zip = h.zip; h.zip = false; return a; } catch (e) { err = e; } } throw err; })()); p.catch(() => files.delete(name)); } return p; };
const gunzip = async u => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
/** z13 is the deepest level of the base archive */
export const BASEZ = 13;
const raw = (name, z, x, y) => once('base', `${name}/${z}/${x}/${y}`, 30, async () => { const a = await open(name), u = await a.tile(z, x, y); return u ? { zip: a.zip, u: u.slice() } : null; });
const tile = async (name, z, x, y, signal) => { signal?.throwIfAborted(); const r = await raw(name, z, x, y); signal?.throwIfAborted(); return r ? r.zip ? gunzip(r.u) : r.u : null; };
/** unzipped bytes of one z13 tile of base.pmtiles (decodeTile in core/mvt.js reads them); null: no such tile; rejects when the network fails. Kept 30 days, downloaded once for all workers. */
export const baseTile = (x, y, { signal } = {}) => tile('base', BASEZ, x, y, signal);
/** the same for places.pmtiles (z14): shops and services with address, phone, website */
export const placesTile = (x, y, { signal } = {}) => tile('places', 14, x, y, signal);

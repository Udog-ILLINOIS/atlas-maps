// What the streamed world costs: tiles, bytes and waiting for a scripted visit (Chicago, downtown, out to z3, Tokyo, one fast zoom out),
// and the same with one idea removed at a time. Bytes are what the street service really sends (gzip). Time depends on this machine and,
// since tiles are replayed from disk with a fixed delay, not on anybody's network.
// usage: node bench/world-loading.mjs [--source real|own] [--delay 60] [--only base]
import { rig, stray, longestBare } from '../tests/helpers/world-rig.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, source = arg('source', 'real'), delay = +arg('delay', 60), only = arg('only', '');
const VARIANTS = { base: {}, 'no look-ahead': { prefetch: false }, 'no skipping of passed levels': { skip: false } }; let port = 8485, bad = 0;
for (const [name, opt] of Object.entries(VARIANTS)) {
  if (only && only !== name) continue; const r = await rig({ source, delay, port: port++ }), { p } = r; await p.evaluate(o => Object.assign(__atlas.map.opt, o), opt); const rows = []; let n0 = 0, own = 0;
  const step = async (label, f) => { const t = Date.now(); await f?.(); await r.settled(); await p.waitForTimeout(700); await r.settled(); const L = r.log.slice(n0).filter(q => q.z !== undefined), F = (await r.frames()).filter(x => x.t); n0 = r.log.length; rows.push({ step: label, tiles: L.length, MB: +(L.reduce((s, q) => s + q.n, 0) / 1e6).toFixed(2), waitMs: Date.now() - t }); };
  const c = [800, 400]; await step('first view (Chicago, z14)');
  await step('drag to downtown', async () => { for (let i = 0; i < 6; i++) { await p.mouse.move(c[0], 650); await p.mouse.down(); await p.mouse.move(c[0] - 40, 150, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(250); } });
  await step('buttons out to z3', async () => { for (let i = 0; i < 11; i++) { await p.click('#b-out'); await p.waitForTimeout(260); } });
  await step('fly to Tokyo', async () => { await p.click('text=Tokyo'); await p.waitForTimeout(4500); });
  const F = await r.frames(), S = stray(r.log, F), T = r.log.filter(q => q.z !== undefined), twice = T.length - new Set(T.map(q => [q.z, q.x, q.y].join('/'))).size;
  console.log(`\n${name}: source ${source}, ${delay} ms per tile, first drawn after ${r.firstMs} ms`); console.table(rows);
  const sum = { tiles: T.length, MB: +(T.reduce((s, q) => s + q.n, 0) / 1e6).toFixed(2), askedTwice: twice, outsideViewAndRing: S.length, longestBareMs: longestBare(F, 'bare'), longestBareWithStandInMs: longestBare(F, 'lazy'), frames: F.length, pageErrors: r.errors.length, ownDataFiles: r.own.length }; console.log(JSON.stringify(sum));
  if (name === 'base') { if (rows[0].MB > 3) bad++; if (S.length) { bad++; console.log('outside:', S.slice(0, 6).map(q => `${q.z}/${q.x}/${q.y}`).join(' ')); } if (sum.longestBareWithStandInMs > 150) bad++; if (sum.pageErrors) bad++; }
  await r.close();
  // one fast zoom out, 40 wheel events 30 ms apart, in a small window without labels: software GL draws a full one at 2 frames a second, which is not a fast zoom
  const q = await rig({ source, delay, port: port++, w: 480, h: 320, query: '?labels=0' }); await q.p.evaluate(o => Object.assign(__atlas.map.opt, o), opt); await q.settled(); await q.p.waitForTimeout(700); const n = q.log.length, t = Date.now(); await q.wheel(40, 240, 30); await q.settled(); await q.p.waitForTimeout(700); await q.settled();
  const W = q.log.slice(n).filter(x => x.z !== undefined), G = await q.frames(); console.log(`fast wheel out to the planet, 480x320: ${W.length} tiles, ${(W.reduce((a, x) => a + x.n, 0) / 1e6).toFixed(2)} MB, ${Date.now() - t} ms, bare with a stand-in in memory ${longestBare(G, 'lazy')} ms`); if (name === 'base' && longestBare(G, 'lazy') > 150) bad++; await q.close();
}
console.log(bad ? `\n${bad} budget(s) missed` : '\nall budgets met'); process.exitCode = bad ? 1 : 0;

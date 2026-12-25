// node bench/search.mjs : load time, size, latency percentiles over whole queries and every keystroke prefix (cold caches per round).
import { statSync } from 'node:fs'; import os from 'node:os';
import { Search } from '../core/search.js'; import { QUERIES } from './queries.mjs';
const t = performance.now(), S = await Search.load(), load = performance.now() - t, near = [-80.1918, 25.7683], P = (a, q) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
const size = f => statSync(new URL('../data/out/' + f, import.meta.url)).size;
console.log(`cpu ${os.cpus()[0].model} x${os.cpus().length}, node ${process.version}`);
console.log(`load ${load.toFixed(0)} ms | search.bin ${size('search.bin')} + search.json ${size('search.json')} = ${((size('search.bin') + size('search.json')) / 1e6).toFixed(2)} MB`);
const run = (label, qs) => {
  const all = [], worst = []; for (let r = 0; r < 6; r++) { S.vocab.cache.clear(); S.svocab.cache.clear(); for (const q of qs) { const a = performance.now(); S.search(q, { near, limit: 5 }); const d = performance.now() - a; if (r) { all.push(d); worst.push([d, q]); } } }
  worst.sort((a, b) => b[0] - a[0]); console.log(`${label.padEnd(22)} n=${all.length} p50 ${P(all, .5).toFixed(2)} p95 ${P(all, .95).toFixed(2)} p99 ${P(all, .99).toFixed(2)} max ${P(all, 1).toFixed(2)} ms | slowest: ${[...new Set(worst.slice(0, 30).map(w => w[1]))].slice(0, 6).join(' / ')}`); return P(all, .95);
};
const a = run('full queries', QUERIES), b = run('every keystroke', QUERIES.flatMap(q => Array.from({ length: q.length }, (_, i) => q.slice(0, i + 1))));
const rv = []; for (let i = 0; i < 3000; i++) { const p = [-80.29 + Math.random() * .18, 25.7 + Math.random() * .17], s = performance.now(); S.reverse(p); rv.push(performance.now() - s); }
console.log(`reverse                n=3000 p50 ${P(rv, .5).toFixed(3)} p95 ${P(rv, .95).toFixed(3)} ms`);
if (a > 10 || b > 10) { console.error('p95 above the 10 ms budget'); process.exitCode = 1; }

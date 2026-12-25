// M13 in a real browser worker: PORT must be free. node bench/routing-browser.mjs
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { execSync } from 'node:child_process';
const { chromium } = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'), port = process.env.PORT || 8471;
const srv = spawn('node', ['tools/serve.mjs'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT: port }, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 600));
let b; try { b = await chromium.launch(); const p = await b.newPage(); p.on('console', m => console.error(m.text())); await p.goto(`http://127.0.0.1:${port}/package.json`);
  const res = await p.evaluate(() => new Promise((ok, no) => {
    const src = `import {Router} from '${location.origin}/core/router.js'; const t0=performance.now(); const R=await Router.load(); const load=performance.now()-t0; let s=5; const r=()=>(s=(s*1103515245+12345)&0x7fffffff)/0x7fffffff, g=R.car;
      const pos=()=>{const e=r()*g.edgeCount|0,t=r(),v=g.edgeReverse[e];return v<0?[{edge:e,t}]:[{edge:e,t},{edge:v,t:1-t}]}; const m=R.metric('live'), q=[]; for(let i=0;i<3000;i++){const a=pos(),b=pos(),t=performance.now();R._carQuery(m,a,b);q.push(performance.now()-t)}
      const w=new Float32Array(g.edgeCount).map(()=>.6+2*r()), cz=[]; for(let i=0;i<7;i++)cz.push(R.setTraffic(w)); const ll=()=>{const G=g.base,k=G.ptFirst[r()*G.linkCount|0];return[-81+G.px[k]/1e6,25+G.py[k]/1e6]}; const full=[]; for(let i=0;i<1000;i++){const a=ll(),b=ll(),t=performance.now();R.route(a,b,{alternatives:2});full.push(performance.now()-t)}
      const tf=performance.now(); const wk=R.route([-80.1918,25.7617],[-80.199,25.801],{mode:'walk'}); const P=(a,p)=>+a.sort((x,y)=>x-y)[a.length*p|0].toFixed(2);
      postMessage({load_ms:+load.toFixed(0),phases:R.timing,customize_p50:P(cz,.5),query_p50:P(q,.5),query_p95:P(q,.95),full_2alts_p50:P(full,.5),full_2alts_p95:P(full,.95),firstWalkRoute_ms:+(performance.now()-tf).toFixed(0),walkSteps:wk.routes[0].steps.length});`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), { type: 'module' }); w.onmessage = e => ok(e.data); w.onerror = e => no(new Error(e.message || 'worker failed')); }));
  console.log({ browser: 'Chromium ' + b.version(), where: 'module worker', ...res });
} finally { await b?.close(); srv.kill(); }

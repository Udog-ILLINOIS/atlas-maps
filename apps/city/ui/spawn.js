// Starts a module worker. Sandboxed frames (origin "null") refuse module workers, but allow a classic worker from a
// blob: there the worker's modules are fetched and joined into one script first. Works for this project's plain ES modules.
const ID = '[A-Za-z_$][\\w$]*';
const names = s => s.split(',').map(x => x.trim()).filter(Boolean).map(x => x.split(/\s+as\s+/));

// Names declared by "const a = 1, b = [2, 3];", starting right after the keyword.
export function declared(s, i) {
  const out = []; let depth = 0, want = true;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { i = s.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i) + 1; continue; }
    if (c === '/' && /[=(,:[!&|?{};>]\s*$/.test(s.slice(Math.max(0, i - 12), i))) { for (let cls = false; ++i < s.length;) { if (s[i] === '\\') i++; else if (s[i] === '[') cls = true; else if (s[i] === ']') cls = false; else if (s[i] === '/' && !cls) break; } continue; }
    if (c === '"' || c === "'" || c === '`') { while (++i < s.length && s[i] !== c) if (s[i] === '\\') i++; continue; }
    if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
    else if (!depth && c === ',') want = true; else if (!depth && c === ';') break;
    else if (want && !depth && /[\w$]/.test(c)) { const m = new RegExp(ID, 'y'); m.lastIndex = i; const k = m.exec(s); if (!k) break; out.push(k[0]); i += k[0].length - 1; want = false; }
  }
  return out;
}
export function transform(src, url, dep) {
  const ex = []; let head = '';
  src = src.replace(new RegExp(`^export\\s+(?:const|let|var)\\s`, 'gm'), (m, at) => { for (const n of declared(src, at + m.length)) ex.push([n, n]); return m; });
  src = src.replace(new RegExp(`^import\\s+(?:\\*\\s+as\\s+(${ID})|\\{([^}]*)\\})\\s+from\\s+['"]([^'"]+)['"];?`, 'gm'), (_, star, list, p) => { const v = dep(new URL(p, url).href); head += star ? `const ${star}=${v};` : `const {${names(list).map(([a, b]) => (b ? `${a}:${b}` : a)).join()}}=${v};`; return ''; })
    .replace(/^export\s*\{([^}]*)\}\s*;?/gm, (_, l) => { for (const [a, b] of names(l)) ex.push([a, b || a]); return ''; })
    .replace(new RegExp(`^export\\s+((?:async\\s+)?function\\s*\\*?\\s*|class\\s+)(${ID})`, 'gm'), (_, k, n) => { ex.push([n, n]); return k + n; })
    .replace(/^export\s+(?=const|let|var)/gm, '').replace(/\bimport\.meta\.url\b/g, JSON.stringify(url));
  if (/^\s*(import|export)\s/m.test(src)) throw new Error('cannot join ' + url);
  return `(()=>{${head}\n${src}\nreturn {${ex.map(([a, b]) => `get ${b}(){return ${a}}`).join()}}})()`;
}
export async function join(url, read = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.text(); }) {
  const text = new Map(), order = [], state = new Map();
  const visit = async u => {
    if (state.has(u)) { if (state.get(u) === 1) throw new Error('import cycle at ' + u); return; } state.set(u, 1); const s = await read(u); text.set(u, s);
    for (const m of s.matchAll(/^import\s[^'"]*from\s+['"]([^'"]+)['"]/gm)) await visit(new URL(m[1], u).href);
    state.set(u, 2); order.push(u);
  };
  await visit(url); const v = u => 'm' + order.indexOf(u);
  return '"use strict";' + order.map(u => `const ${v(u)}=${transform(text.get(u), u, v)};`).join('\n');
}
export async function spawn(url) {
  url = String(url);
  if (self.origin !== 'null') try { return new Worker(url, { type: 'module' }); } catch {}
  const b = URL.createObjectURL(new Blob([await join(url)], { type: 'text/javascript' })); return new Worker(b);
}

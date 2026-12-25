// Packs worker.js and everything it imports into one classic script. Frames with an opaque origin may not start a worker from a URL,
// nor import modules inside one, but may start it from a Blob that needs no further loading.
export async function inlineWorkerURL(entry) {
  const mods = new Map(), order = [];
  const add = async url => {
    if (mods.has(url)) return; mods.set(url, null); const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); let src = await r.text(); const deps = [], abs = p => new URL(p, url).href;
    src = src.replace(/^import\s*\*\s*as\s+(\w+)\s+from\s*['"]([^'"]+)['"];?/gm, (_, n, p) => { deps.push(abs(p)); return `const ${n} = __m[${JSON.stringify(abs(p))}];`; }).replace(/^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?/gm, (_, n, p) => { deps.push(abs(p)); return `const {${n.replace(/\s+as\s+/g, ': ')}} = __m[${JSON.stringify(abs(p))}];`; });
    src = src.replace(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, (_, p) => { deps.push(/^node:/.test(p) ? '' : abs(p)); return `Promise.resolve(__m[${JSON.stringify(abs(p))}])`; }).replace(/\bimport\.meta\.url\b/g, JSON.stringify(url)).replace(/^export\s+(?=const|let|function|class|async)/gm, '').replace(/^export\s*\{[^}]*\};?/gm, '');
    for (const d of deps) if (d) await add(d); const names = url === entry ? [] : Object.keys(await import(url)); order.push(`__m[${JSON.stringify(url)}] = (() => {${src}\nreturn {${names.join(', ')}}; })();`);
  };
  await add(entry); return URL.createObjectURL(new Blob(['"use strict"; const __m = {};\n' + order.join('\n')], { type: 'text/javascript' }));
}

// A line comment in the middle of a line swallows whatever is put behind it later: valid code, but the game draws nothing. No parser complains, so this looks for code inside such comments.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname, CODE = /\)\s*\{|\)\s*=>|=>\s*[\w({]|;\s*$|[;)}]\s*((if|for|while)\s*\(|(const|let|return|await|try|else)\b)|\bif \(.*\)\s*[\w{]|[\w\])]\s*[+\-*|?]?=\s*[^=].*;|\w\([^)]*\);\s*($|\w+[.(=]|\})/;
/** -> comment texts that hold code */
const swallowed = src => src.split('\n').map((l, i) => { const m = /\S.*?\s\/\/\s(.*)$/.exec(l); return m && !/^\s*(\/\/|\*|\/\*)/.test(l) && CODE.test(m[1]) ? `${i + 1}: ${m[1].slice(0, 140)}` : null; }).filter(Boolean);
test('finds code behind a comment, leaves prose alone', () => {
  assert.equal(swallowed("try { a(); } catch (e) {} // whatever fails there, the picture goes on if (show) { gpu.begin(); render(); }").length, 1); assert.equal(swallowed('a(); // first step b = c + 1; go();').length, 1);
  assert.equal(swallowed("a(); // a slow chip: fewer pixels (see pace.js), then x = 3\n// b(); c();\nconst u = 'https://x.org/a'; // {x, y} of the player").length, 0);
});
test('no code is lost behind a comment', () => { const bad = []; for (const f of fs.globSync('{apps,core,tools}/**/*.{js,mjs}', { cwd: root })) { const s = fs.readFileSync(root + f, 'utf8'); for (const l of swallowed(s)) bad.push(`${f}:${l}`); } assert.deepEqual(bad, []); });

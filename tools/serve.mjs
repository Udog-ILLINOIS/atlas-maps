import http from 'node:http'; import { createReadStream, statSync } from 'node:fs'; import { extname, join, normalize } from 'node:path';
const root = process.env.ROOT || new URL('..', import.meta.url).pathname, port = +(process.env.PORT || 8080);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
http.createServer((q, s) => {
  let p = join(root, normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  try { if (statSync(p).isDirectory()) p = join(p, 'index.html'); const st = statSync(p);
    s.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-store' }); createReadStream(p).pipe(s);
  } catch { s.writeHead(404); s.end('not found'); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));

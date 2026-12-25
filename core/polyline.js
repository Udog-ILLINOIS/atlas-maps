// Google's documented Encoded Polyline Algorithm. points: [[lat, lon], ...]
export function encode(points, precision = 5) {
  const f = 10 ** precision, r = v => v < 0 ? -Math.round(-v) : Math.round(v);
  let out = '', pa = 0, po = 0;
  const put = d => { let v = d < 0 ? -2 * d - 1 : 2 * d; while (v >= 32) { out += String.fromCharCode((v % 32 | 32) + 63); v = Math.floor(v / 32); } out += String.fromCharCode(v + 63); };
  for (const [a, o] of points) { const A = r(a * f), O = r(o * f); put(A - pa); put(O - po); pa = A; po = O; }
  return out;
}
export function decode(str, precision = 5) {
  const f = 10 ** precision, out = []; let i = 0, a = 0, o = 0;
  const get = () => { let v = 0, m = 1, b; do { if (i >= str.length) throw new Error('truncated polyline'); b = str.charCodeAt(i++) - 63; v += (b & 31) * m; m *= 32; } while (b >= 32); return v & 1 ? -(v + 1) / 2 : v / 2; };
  while (i < str.length) { a += get(); o += get(); out.push([a / f, o / f]); }
  return out;
}

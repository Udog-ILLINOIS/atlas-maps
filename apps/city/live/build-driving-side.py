#!/usr/bin/env python3
"""Offline: Natural Earth 10m countries (public domain) -> driving-side.js, a run-length raster of where traffic keeps LEFT.
A cell belongs to the nearest country up to ~0.3 degree offshore, so coasts and harbours are right. Run: python3 apps/city/live/build-driving-side.py"""
import zipfile, struct, pathlib, numpy as np
from PIL import Image, ImageDraw
ROOT = pathlib.Path(__file__).resolve().parents[3]; ST = 0.05; W, H = int(360 / ST), int(180 / ST)
LEFT = set('''GBR IRL IMN JEY GGY MLT CYP CYN AUS NZL FJI PNG SLB TON TUV KIR NRU WSM COK NIU NFK JPN HKG MAC IND PAK BGD LKA NPL BTN MDV THA MYS SGP BRN IDN TLS
ZAF NAM BWA ZWE ZMB MWI MOZ TZA KEN UGA LSO SWZ MUS SYC SHN JAM BHS BRB TTO GUY SUR GRD LCA VCT DMA ATG KNA MSR AIA VGB VIR CYM TCA BMU FLK PCN SGS IOT WSB ESB CNM'''.split())
z = zipfile.ZipFile(ROOT / 'data/raw/ne/ne_10m_admin_0_countries.zip'); n = [f for f in z.namelist() if f.endswith('.shp')][0][:-4]
shp, dbf = z.read(n + '.shp'), z.read(n + '.dbf')
cnt, hl, rl = struct.unpack('<IHH', dbf[4:12]); off = 1; pos = 32; col = {}
while dbf[pos] != 13:
    name = dbf[pos:pos + 11].split(b'\0')[0].decode(); ln = dbf[pos + 16]; col[name] = (off, ln); off += ln; pos += 32
o, l = col['ADM0_A3']; codes = [dbf[hl + i * rl + o:hl + i * rl + o + l].decode().strip() for i in range(cnt)]
print('listed but absent from the map:', sorted(LEFT - set(codes)))
img = Image.new('L', (W, H), 0); d = ImageDraw.Draw(img); p = 100; i = 0; order = []
while p < len(shp):
    ln = struct.unpack('>I', shp[p + 4:p + 8])[0] * 2; r = shp[p + 8:p + 8 + ln]; p += 8 + ln
    if struct.unpack('<I', r[:4])[0] == 5:
        np_, nq = struct.unpack('<II', r[36:44]); parts = list(struct.unpack(f'<{np_}I', r[44:44 + 4 * np_])) + [nq]; xy = np.frombuffer(r, '<f8', nq * 2, 44 + 4 * np_).reshape(-1, 2)
        order.append((codes[i] in LEFT, [xy[a:b] for a, b in zip(parts, parts[1:])]))
    i += 1
area = lambda a: float(np.dot(a[:-1, 0], a[1:, 1]) - np.dot(a[1:, 0], a[:-1, 1]))
rings = [(left, a) for left, R in order for a in R if area(a) < 0]; rings.sort(key=lambda q: area(q[1]))  # outer rings (clockwise), big first: enclaves such as Lesotho paint over
for left, a in rings:
    q = [((x + 180) / ST - .5, (90 - y) / ST - .5) for x, y in a]; v = 1 if left else 2; d.polygon(q, fill=v) if len(q) > 2 else None; d.line(q, fill=v)
G = np.array(img)
for _ in range(6):
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        s = np.roll(G, (dy, dx), (0, 1)); G = np.where(G == 0, s, G)
rows = []
for y in range(H):
    b = (G[y] == 1).astype(int); e = np.flatnonzero(np.diff(np.concatenate([[0], b, [0]]))); last = 0; out = []
    for c in e: out.append(np.base_repr(int(c) - last, 36).lower()); last = int(c)
    rows.append(' '.join(out))
comp = []; k = 0
while k < H:
    m = k
    while m < H and rows[m] == rows[k]: m += 1
    comp.append(rows[k] + (f'*{m - k}' if m - k > 1 else '')); k = m
js = '''// Made by build-driving-side.py from Natural Earth (public domain). Rows of run lengths, base 36, %g degree cells from (-180,90); "*n" repeats a row.
const D = '%s';
let R = null;
/** Does traffic keep left here? Good to about 5 km at land borders. */
export function drivesLeft(lon, lat) {
  if (!R) { R = []; for (const s of D.split(',')) { const [a, n] = s.split('*'); let c = 0; const r = a ? a.split(' ').map((q) => (c += parseInt(q, 36))) : []; for (let i = 0; i < (+n || 1); i++) R.push(r); } }
  const x = Math.floor(((((lon + 180) %% 360) + 360) %% 360) / %g), r = R[Math.max(0, Math.min(R.length - 1, Math.floor((90 - lat) / %g)))]; let i = 0; while (i < r.length && r[i] <= x) i++; return (i & 1) === 1;
}
''' % (ST, ','.join(comp), ST, ST)
(ROOT / 'apps/city/live/driving-side.js').write_text(js); print(len(js), 'bytes')

# Builds usgs.json: which public USGS 3DEP point clouds cover a place. Input: resources.geojson from github.com/hobuinc/usgs-lidar (public domain data).
# Usage: python3 index-usgs.py resources.geojson usgs.json
import json, sys, re, math
def dp(p, e):
    if len(p) < 3: return p
    (ax, ay), (bx, by) = p[0], p[-1]; dx, dy = bx - ax, by - ay; l = math.hypot(dx, dy) or 1e-9; m, k = 0, 0
    for i in range(1, len(p) - 1):
        d = abs((p[i][0] - ax) * dy - (p[i][1] - ay) * dx) / l if l > 1e-6 else math.hypot(p[i][0] - ax, p[i][1] - ay)
        if d > m: m, k = d, i
    return [p[0], p[-1]] if m <= e else dp(p[:k + 1], e)[:-1] + dp(p[k:], e)
sys.setrecursionlimit(20000); out = []
for f in json.load(open(sys.argv[1]))['features']:
    n, c, g = f['properties']['name'], f['properties']['count'], f['geometry']
    if not g: continue
    P = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]; R, A = [], 0
    for p in P:
        r = p[0]; a = abs(sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r)))) / 2; la = r[0][1]; A += a * 111.2 ** 2 * math.cos(math.radians(la))
        if a < 2e-5 and len(P) > 1: continue
        k = max(1, len(r) // 2); s = dp(r[:k + 1], .008)[:-1] + dp(r[k:], .008)
        if len(s) > 3: R.append([v for q in s[:-1] for v in (round(q[0] * 1000), round(q[1] * 1000))])
    if not R: continue
    for r in R:  # deltas are shorter
        for i in range(len(r) - 1, 1, -1): r[i] -= r[i - 2]
    y = [int(v) for v in re.findall(r'(?<!\d)(20[0-2]\d)(?!\d)', n)] or [2000 + int(v) for v in re.findall(r'_[A-D](\d\d)(?!\d)', n)]; out.append([n, y[0] if y else 0, round(c / max(A, 1e-3) / 1e6, 1), R])
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':')); print(len(out), 'datasets')

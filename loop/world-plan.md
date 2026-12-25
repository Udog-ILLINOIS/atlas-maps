# World map: what fits where (measured 2026-12-25)
- Street-level planet as vector tiles: 140.2 GB (Protomaps 2026-12-24 build, 1.43 billion tiles, z0-15; read from its header). Overture source: segments 73 GB, buildings 278 GB, addresses 28 GB, places 13 GB.
- Same archive by zoom, unique tiles, gzipped: z0-5 15 MB, z6 30 MB, z7 146 MB, z8 375 MB. Each zoom costs ~2.5-5x the last.
- Our host: page may only fetch its own files, 64 MB per upload call. So the planet at street level cannot live on the page; low zooms and chosen cities can.
- What a viewer downloads is NOT the problem: only tiles in view load (tens of KB to ~2 MB per pack). Storage and hosting are.
## Phases
1. In the hosted page: whole world z0-6/7 (own tiles from Natural Earth, public domain) + "regions" with full detail (Miami, then New York, London, Tokyo), each loaded only when you go there.
2. Street level everywhere: one planet archive on the user's own storage with range requests, page served from the user's own domain (the current host blocks outside requests). User decision: account + monthly cost.
3. Worldwide directions/search: region graphs stitched by a highway-level overlay; server or very large tiled index. Not started.

## Superseded 2026-12-25: stream, don't store (user decision)
The earlier claim that street level everywhere needs our own 140 GB was WRONG: OpenFreeMap serves the planet free, keyless, CORS-open (checked: Chicago z14 tile 211 KB in 0.2 s, z0 49 KB). Nothing is stored; the browser asks for what is in view. Start: North Side of Chicago.
Only remaining blocker, PROVEN by the host's published rules: the claude.ai page blocks requests to other sites, so the streaming build needs an ordinary static host.

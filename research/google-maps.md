# Google Maps: public-information reverse engineering

Researched 2026-12-25. Method: public papers, Google documentation, Google blog posts, patents, open specs and open-source code. No Google Maps tile, API, private endpoint or app was queried. All URLs in the claim tables were opened; items seen only in search snippets are in their own section.

**Confidence**
- `CONFIRMED`: Google/DeepMind says it (docs, blog, paper by Google staff, Google help/terms).
- `REPORTED`: a non-Google source says it, or it is a fact about a non-Google system or algorithm taken from its own authors.
- `INFERRED`: our deduction, reasoning given in the claim.
- `PATENT`: what a Google-assigned patent describes. A patent shows an idea was filed, **not** that the product uses it.

## 0. Legal boundary (not legal advice)

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| L01 | Maps end-user terms, section 2: users may not redistribute or create a new product or service based on Google Maps, mass download or bulk-feed content, or use Google Maps "to create or augment any other mapping-related dataset ... for use in a service that is a substitute for, or a substantially similar service to, Google Maps". | CONFIRMED | https://www.google.com/help/terms_maps/ | This is directly our case. No Google-derived data anywhere: not as input, ground truth, tuning target or test fixture. |
| L02 | Platform agreement 3.2.1 bars customers from reverse engineering or trying to extract source code of the Services. | CONFIRMED | https://cloud.google.com/maps-platform/terms | Do not decompile clients or inspect Google endpoints. Do not take an API key for this project. |
| L03 | Same agreement, "No Scraping / No Caching / No Creating Content": no bulk download of tiles, geocodes, directions, distance-matrix results; no tracing roads or buildings; no using Maps Content to train, test, validate or fine-tune models. | CONFIRMED | https://cloud.google.com/maps-platform/terms | Never score our ETA, router or geocoder against Google output. Validate against Dijkstra, held-out open data, and synthetic truth. |
| L04 | Map Tiles API policies restrict pre-fetching, caching, storage and offline use, and require Google logo and data attribution. | CONFIRMED | https://developers.google.com/maps/documentation/tile/policies | Do not use Google tiles even as a temporary basemap. |
| L05 | OSM data is ODbL: credit OpenStreetMap; adapted data may be distributed only under the same licence. | REPORTED (OSM) | https://www.openstreetmap.org/copyright | Visible "© OpenStreetMap contributors" on the map; state ODbL for any published derived database. |
| L06 | Overture licences vary by theme: several themes (incl. Transportation) are ODbL; places sources are listed as CDLA Permissive 2.0; addresses have mixed per-source terms. | REPORTED (Overture) | https://docs.overturemaps.org/attribution/ | Carry source/licence metadata through the pipeline. |
| L07 | OSMF's public tile server forbids bulk download and prefetch features. | REPORTED (OSMF) | https://operations.osmfoundation.org/policies/tiles/ | Build from data extracts, never from tile.openstreetmap.org. |

## 1. Tiles and coordinates

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| T01 | Web Mercator; base tile 256x256; world coordinates 0-256 with origin at the NW corner (180°W, about 85°N), x east, y south. | CONFIRMED | https://developers.google.com/maps/documentation/javascript/coordinates | Same XYZ scheme (y down, not TMS). |
| T02 | pixel = world * 2^zoom; tile = floor(pixel / 256). Each zoom has 4x the pixels of the previous one. | CONFIRMED | https://developers.google.com/maps/documentation/javascript/coordinates | One shared, unit-tested projection module (M01, M02). |
| T03 | Google's sample clamps sin(lat) to ±0.9999 (about 89.189°) and uses Chicago (41.85, -87.65). | CONFIRMED | https://developers.google.com/maps/documentation/javascript/examples/map-coordinates | Clamp before log; use Chicago as the fixture. |
| T04 | 2D roadmap tiles go from z0 to z22; roadmap tiles are images rendered from vector data. | CONFIRMED | https://developers.google.com/maps/documentation/tile/roadmap | Camera to z22 by overzooming; source tiles can stop near z14 (our choice). |
| T05 | Since Maps 5.0 for Android (Dec 2010) the client downloads "vector tiles" of geometry and draws them. One vector tile serves many zoom levels. | CONFIRMED | https://maps.googleblog.com/2010/12/under-hood-of-google-maps-50-for.html | Overzoom vector tiles; restyle rather than refetch. |
| T06 | Google said vector tiles need "more than 100 times less data to view maps across all zoom levels", and that 20 zooms of raster took more than 360 billion tiles. | CONFIRMED (2010 marketing figures) | https://maps.googleblog.com/2010/12/under-hood-of-google-maps-50-for.html | Direction is reliable; do not reuse 100x as our own claim. |
| T07 | Google's internal vector tile wire format is not documented in anything we opened. MVT is an independent open spec that uses "the Google tile scheme" as its extent convention. | INFERRED (absence of evidence) | https://raw.githubusercontent.com/mapbox/vector-tile-spec/master/2.1/README.md | Use MVT; never claim it is Google's format. |
| T08 | MVT 2.1: integer tile-local coordinates (extent commonly 4096), y down, zigzag deltas; exterior rings positive area and interior negative by the surveyor's formula; geometry may extend past the extent as a buffer. | REPORTED (spec) | https://raw.githubusercontent.com/mapbox/vector-tile-spec/master/2.1/README.md | At z14, 1/4096 tile = about 0.60 m at the equator (our arithmetic). Winding needs explicit tests. |
| T09 | PMTiles v3: single file; header + root directory in the first 16,384 bytes; TileIDs follow cumulative Hilbert curves; run lengths and shared offsets allow deduplication. | REPORTED (spec) | https://raw.githubusercontent.com/protomaps/PMTiles/main/spec/v3/spec.md | Static hosting with HTTP range requests, no tile server. |
| T10 | geojson-vt defaults: tolerance 3, extent 4096, buffer 64, with Douglas-Peucker simplification. | REPORTED | https://raw.githubusercontent.com/mapbox/geojson-vt/main/README.md ; https://raw.githubusercontent.com/mapbox/geojson-vt/main/src/simplify.js | Good starting parameters. |
| T11 | S2 projects a cube onto the sphere, has levels 0-30 (leaf about 1 cm) and orders cells on a Hilbert curve. | REPORTED (S2 project docs) | https://s2geometry.io/devguide/s2cell_hierarchy | S2 is optional for us; Mercator tile/Hilbert keys or an R-tree suffice at city scale. We did not verify where Maps uses S2. |
| T12 | Plus Codes: base-20 alphabet `23456789CFGHJMPQRVWX`; first 10 digits interleave lat/lng down to 0.000125°. | CONFIRMED (Google repo) | https://raw.githubusercontent.com/google/open-location-code/main/Documentation/Specification/specification.md | Cheap offline "address" fallback in search. |

## 2. Rendering

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| R01 | The JS vector map is made of vector tiles "drawn at load time on the client-side using WebGL", with tilt, heading, 3D buildings and fractional zoom (default on for vector maps). | CONFIRMED | https://developers.google.com/maps/documentation/javascript/vector-map | Continuous zoom, pitch, bearing and extruded buildings are the baseline. |
| R02 | Patent US8681176: server sends geometry plus style identifiers; style descriptions can be sent separately, so a restyle needs no new geometry. | PATENT | https://patents.google.com/patent/US8681176B1/en | Evidence for style/geometry separation; ours is a JSON style evaluated on the client. |
| R03 | Patent US8937627: during a zoom change, draw old and new tiles with one consistent zoom style until all new tiles arrive. Listed "Active, expires 2033". | PATENT | https://patents.google.com/patent/US8937627B1/en | Evaluating style from the camera's fractional zoom for every tile gives one look. Have claims reviewed before any commercial release. |
| R04 | MapLibre: main thread handles events and rendering at an ideal 60 fps; fetch, PBF decode, layout and bucket building happen in web workers. | REPORTED (MapLibre) | https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/developer-guides/life-of-a-tile.md | Same split; transfer ArrayBuffers and cap GPU uploads per frame. |
| R05 | float32 cannot hold global Mercator at street zoom. With world in [0,1), spacing in [0.5,1) is 2^-24, i.e. 2.39 m at the equator, or 4 px at z18 (256 px tiles). | INFERRED (our arithmetic) | n/a | Never send absolute world coordinates to the GPU. |
| R06 | Published fixes: tile-local vertices with a float64 CPU camera-minus-tile offset split into hi/lo floats (X-GIS); viewport-dependent translation of common space (deck.gl). | REPORTED | https://x-gis.github.io/X-GIS/docs/concepts/rtc ; https://raw.githubusercontent.com/visgl/deck.gl/master/docs/developer-guide/coordinate-systems.md | Int16 tile-local vertices + per-tile matrix composed in float64, downcast last. |

## 3. Labels

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| B01 | Patent US8896630: label data carries the zoom range in which it is valid, a style by feature type and zoom, and a relative rank used to choose labels when space is short. | PATENT | https://patents.google.com/patent/US8896630B1/en | Emit `rank`, `minzoom`, `maxzoom` per label in the tile pipeline. |
| B02 | MapLibre places labels in screen space through a grid index (25 px cells, 100 px viewport padding), matches symbols across tiles by `crossTileID`, and fades over 300 ms by default. | REPORTED (source) | https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/symbol/collision_index.ts ; https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/symbol/placement.ts ; https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/ui/map.ts | Greedy by rank + grid; stable cross-tile IDs; fades. |
| B03 | Patent US10460495 (Mapbox, not Google): circle bounds in a grid index over the viewport, with collision result setting a target opacity. | REPORTED | https://patents.google.com/patent/US10460495B1/en | Prefer axis-aligned/rotated boxes in our own index; get review before commercial use. |

## 4. Search and geocoding

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| G01 | Autocomplete (New) returns at most five predictions, ordered by "perceived relevance"; input may be full words, substrings, place names, addresses or plus codes. | CONFIRMED | https://developers.google.com/maps/documentation/places/web-service/place-autocomplete | Top-5 list, prefix search over names, addresses and plus codes. |
| G02 | `locationBias` prefers an area but allows outside results; `locationRestriction` is a hard limit. They are mutually exclusive; with neither, IP bias is used. Bias circle radius is 0-50,000 m. | CONFIRMED | https://developers.google.com/maps/documentation/places/web-service/place-autocomplete | Two distinct modes; default bias = viewport. |
| G03 | Predictions include matched-substring offsets, a cursor `inputOffset`, and straight-line distance only if `origin` is given. | CONFIRMED | https://developers.google.com/maps/documentation/places/web-service/place-autocomplete | Return highlight ranges and distance. |
| G04 | Session tokens group keystrokes and the final selection for billing. | CONFIRMED | https://developers.google.com/maps/documentation/places/web-service/session-tokens | Not needed; use debounce and stale-response discard. |
| G05 | Geocoder precision labels: `ROOFTOP`, `RANGE_INTERPOLATED` (between two precise points), `GEOMETRIC_CENTER`, `APPROXIMATE`; `partial_match` flags inexact matches. | CONFIRMED | https://developers.google.com/maps/documentation/geocoding/requests-geocoding | Return an honest precision field: OSM/Overture address point, TIGER range interpolation, street/area centre, approximate. |
| G06 | Ranking signals and weights are not published. | INFERRED | n/a | Design our own: text match, distance, importance, type; tune on our own labelled queries. |

## 5. Routing, traffic, alternatives

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| N01 | The Google RHIP paper says learned rewards let them "evaluate rθ once offline for every edge in the graph, store the results in a database, precompute contraction hierarchies (Geisberger et al., 2012), and use a fast graph search algorithm" for online requests. This is the strongest first-party evidence that CH fits Google's design. It is phrased as what the approach allows, not as a description of the current production router. | CONFIRMED (wording); production use INFERRED | https://arxiv.org/pdf/2305.11290 | CH is a well-supported choice. Do not write "Google Maps runs CH" as fact. |
| N02 | A 2024 academic paper states CH is used in "Google Maps", without first-party evidence that we saw. | REPORTED | https://arxiv.org/pdf/2412.18008 | Secondary support only. |
| N03 | Customizable Route Planning is by Microsoft and is "the core of the routing engine currently in use by Bing Maps" (2013). | REPORTED (Microsoft) | https://www.microsoft.com/en-us/research/wp-content/uploads/2013/01/crp_web_130724.pdf | Never attribute CRP to Google. |
| N04 | A 2015 survey says companies "tend to be secretive" about algorithms. It names CRP for Bing, CH for OSRM and Transfer Patterns for Google Maps public transit; it does not name Google's road algorithm. | REPORTED | https://arxiv.org/pdf/1504.05140 | Same uncertainty as N01. |
| N05 | Western Europe, one thread: Dijkstra 2.195 s, bidirectional 1.206 s, CRP 1.65 ms, CH 0.110 ms. | REPORTED | https://arxiv.org/pdf/1504.05140 | At city/state scale even simple CH is far inside an interactive budget. |
| N06 | CH: contract nodes in importance order; add a shortcut only if no witness path exists; the query is a bidirectional upward search. Stopping a witness search early only adds superfluous shortcuts; results stay correct. The query must not stop when the two searches first meet. | REPORTED | https://ae.iti.kit.edu/download/diploma_thesis_geisberger.pdf | Limit witness search freely; get the stopping rule right (M10). |
| N07 | CCH: metric-independent nested-dissection order, then fast customization. Europe: 0.74 s customization (16 threads), 413 µs query; single-arc updates average about 0.05 ms, max 81-135 ms. Google appears only as a research-award funder. | REPORTED | https://arxiv.org/pdf/1402.0402 | Best fit for live traffic: re-customize weights without re-ordering. Funding is not evidence of use. |
| N08 | CRP customizes Europe in about 1 s on 12 cores, and handles turn costs through shared per-intersection turn tables. | REPORTED | https://www.microsoft.com/en-us/research/wp-content/uploads/2013/01/crp_web_130724.pdf | Alternative to CCH, more code. |
| N09 | ALT = A* with landmarks and the triangle inequality; landmarks near the graph boundary work best. | REPORTED | https://arxiv.org/pdf/1504.05140 | Useful independent second router for cross-checks. |
| N10 | OSRM car profile: turn penalty 7.5 s, turn bias 1.075, U-turn 20 s, oncoming-traffic turn +2 s, turn restrictions on. | REPORTED (source) | https://raw.githubusercontent.com/Project-OSRM/osrm-backend/master/profiles/car.lua | Starting values; route on an edge-based graph so turns are edges. |
| N11 | OSRM recommends MLD by default and CH for cases such as very large distance matrices. | REPORTED | https://raw.githubusercontent.com/Project-OSRM/osrm-backend/master/README.md | Consistent with preferring a customizable method when weights change. |
| N12 | Valhalla: run-time costing on a 3-level tiled graph (4°, 1°, 0.25°), mainly bidirectional A*; transition cost depends on turn type, likelihood of stopping, and name consistency. | REPORTED | https://valhalla.github.io/valhalla/concepts/costing/dynamic-costing/ ; https://valhalla.github.io/valhalla/concepts/tiles/ ; https://valhalla.github.io/valhalla/contributing/architecture/thor/path-algorithm/ | Tiled graph suits offline use; a small name-change penalty gives simpler routes. |
| N13 | Google's route choice also weighs road quality, size and directness, tolls, authoritative closures/speed limits and user incident reports. | CONFIRMED | https://blog.google/products/maps/google-maps-101-how-ai-helps-predict-traffic-and-determine-routes/ | Cost = time + penalties, not time alone. |
| N14 | RHIP on a 200M-state graph: route match up 15.9% (driving) and 24.1% (two-wheeler) **relative** to an "ETA+penalties" baseline. | CONFIRMED | https://arxiv.org/pdf/2305.11290 ; https://research.google/blog/world-scale-inverse-reinforcement-learning-in-google-maps/ | "ETA+penalties" was Google's tuned baseline, so it is a respectable design for us. We have no trip data for IRL. |
| N15 | Routing preferences: `TRAFFIC_UNAWARE` (lowest latency, no live traffic), `TRAFFIC_AWARE`, `TRAFFIC_AWARE_OPTIMAL` (most accurate, slowest). | CONFIRMED | https://developers.google.com/maps/documentation/routes/config_trade_offs | Expose free-flow and traffic modes. |
| N16 | Traffic on a route is given as intervals of polyline point indexes labelled NORMAL, SLOW, TRAFFIC_JAM. Intervals are contiguous and cover the route. | CONFIRMED | https://developers.google.com/maps/documentation/routes/traffic_on_polylines | Same shape of output from our simulated traffic (M20). |
| N17 | Up to three alternatives plus the default; none with intermediate waypoints; sometimes none exist. | CONFIRMED | https://developers.google.com/maps/documentation/routes/alternative-routes ; https://developers.google.com/maps/documentation/routes/reference/rest/v2/TopLevel/computeRoutes | Cap at 3; returning zero is valid. |
| N18 | Via-node alternatives (Abraham et al.): experiments used max stretch 25%, max sharing 80%, min local optimality 25% (of the detour). OSRM MLD base values: 25% longer, 75% shared, 10% local optimality, tightened by route length. | REPORTED | https://www.microsoft.com/en-us/research/wp-content/uploads/2010/01/alternativeSea2010.pdf ; https://raw.githubusercontent.com/Project-OSRM/osrm-backend/master/src/engine/routing_algorithms/alternative_path_mld.cpp | Adopt 25/80/25. Google's criteria are unpublished. |
| N19 | Encoded polyline: round(value*1e5), delta from previous point, left shift, invert if negative, 5-bit chunks, +63. Lossy. Google publishes a worked example. | CONFIRMED | https://developers.google.com/maps/documentation/utilities/polylinealgorithm | Exact fixture (M03). |
| N20 | Routes API offers `OVERVIEW` (few points) and `HIGH_QUALITY` polylines, and up to 25 intermediate waypoints. | CONFIRMED | https://developers.google.com/maps/documentation/routes/reference/rest/v2/TopLevel/computeRoutes | Simplify for overview, keep full geometry for navigation. |

## 6. ETA and traffic prediction

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| E01 | Google combines aggregate live location data with historical patterns to predict traffic 10, 20 or 50 minutes ahead. | CONFIRMED | https://blog.google/products/maps/google-maps-101-how-ai-helps-predict-traffic-and-determine-routes/ | Time-dependent speeds: free flow x time-of-week profile, blended with live (for us, simulated) data. |
| E02 | A GNN runs over "supersegments" (connected segments following typical routes) and predicts each for fixed horizons of 0, 600, 1200, 1800 and 3600 s. | CONFIRMED | https://arxiv.org/pdf/2108.11482 | Copy the structure: per-segment-group, per-horizon travel-time tables. |
| E03 | At serving time supersegments are chained: the predicted arrival at one sets the horizon used for the next, interpolating between horizons. | CONFIRMED | https://arxiv.org/pdf/2108.11482 | ETA must accumulate time along the route, not use departure-time speeds throughout (M23). |
| E04 | Predictions are cached in a lookup table, not computed per request. Tested at 15 s refresh, with no measurable regression up to 2 minutes. | CONFIRMED | https://arxiv.org/pdf/2108.11482 | Precomputed tables; a 2-minute refresh is enough. |
| E05 | Inputs: 17 two-minute real-time windows; historical 8-minute windows averaged over 17 weeks; segment length and road class; learned embeddings. Turn-specific speeds are used where a segment splits. | CONFIRMED | https://arxiv.org/pdf/2108.11482 | Without probe data we cannot replicate the accuracy. Model turn delay separately. |
| E06 | Reported gain: over 40% fewer "negative ETA outcomes" (error above a threshold) in cities like Sydney. The blog gives up to 50% in some cities, and says ETAs were already accurate for over 97% of trips. "Accurate" is not defined there. | CONFIRMED (figures); definition unknown | https://arxiv.org/pdf/2108.11482 ; https://deepmind.google/discover/blog/traffic-prediction-with-advanced-graph-neural-networks/ | Do not promise 97%. Report our own metric with its definition. |
| E07 | API traffic models: BEST_GUESS (default, uses live traffic), PESSIMISTIC, OPTIMISTIC. BEST_GUESS can fall outside the other two. | CONFIRMED | https://developers.google.com/maps/documentation/routes/traffic-model | Offer an ETA range. |

## 7. Navigation UX

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| V01 | Roads API snaps up to 100 points to "the most likely roads" travelled; consecutive points should be within 300 m; optional interpolation follows road geometry. | CONFIRMED | https://developers.google.com/maps/documentation/roads/snap | Snap by sequence likelihood, not nearest road. Google does not name its algorithm here. |
| V02 | HMM map matching (Newson & Krumm, Microsoft): Gaussian emission (σ=4.07 m on their data), transition on the difference between route and great-circle distance, Viterbi, 200 m candidate limit; 0.11% error at 30 s sampling on their data. | REPORTED | https://www.microsoft.com/en-us/research/wp-content/uploads/2016/12/map-matching-ACM-GIS-camera-ready.pdf | Implement this; Valhalla's meili uses the same HMM/Viterbi design (https://valhalla.github.io/valhalla/contributing/architecture/meili/algorithms/). |
| V03 | Navigation SDK states: ENROUTE, REROUTING (no upcoming step available, "Rerouting..." shown), STOPPED. | CONFIRMED | https://developers.google.com/maps/documentation/navigation/android-sdk/tbt-feed | Same 3-state machine. |
| V04 | A listener fires when a reroute is requested because the vehicle left the route. No threshold is given. | CONFIRMED | https://developers.google.com/maps/documentation/navigation/android-sdk/reference/com/google/android/libraries/navigation/Navigator.ReroutingListener | Threshold is our own choice (M25). |
| V05 | Step feed has road name, maneuver icon, distance, remaining time and lane guidance; SDK events cover arrival, road-snapped location, and remaining time/distance. | CONFIRMED | https://developers.google.com/maps/documentation/navigation/android-sdk/tbt-feed ; https://developers.google.com/maps/documentation/navigation/android-sdk/events | Instruction = maneuver type + road name + distance; lanes only where OSM tags exist. |
| V06 | Default speed alert: red text when less than 5 mph (10 km/h) over the limit, white on red above that. | CONFIRMED | https://developers.google.com/maps/documentation/navigation/android-sdk/reference/com/google/android/libraries/navigation/Navigator | Optional; show only where a speed limit is tagged. |

## 8. Offline

| ID | Claim | Confidence | Source URL | Implication for our build |
|---|---|---|---|---|
| O01 | Users download an area; driving directions work offline if the whole route is inside it. No transit, cycling or walking directions, traffic or alternate routes offline. | CONFIRMED | https://support.google.com/maps/answer/6291838?hl=en | Region pack = tiles + graph + search index. We could offer walking and alternatives offline. |
| O02 | Downloads expire; within 15 days of expiry they auto-update on Wi-Fi. | CONFIRMED | https://support.google.com/maps/answer/6291838?hl=en | Version packs and show data age. |
| O03 | In 2010 Navigation cached map data and turn restrictions around the route, so offline rerouting works. | CONFIRMED | https://maps.googleblog.com/2010/12/under-hood-of-google-maps-50-for.html | Router in the browser (worker/WASM); reroute needs no network. |

## 9. Testable behaviour spec

"Source" = the expected value comes from a cited document. "**Design**" = our own choice, not a Google figure. All performance limits are Design. Reference machine: record CPU, GPU and browser with each result.

| # | Level | Behaviour | Pass threshold | Basis |
|---|---|---|---|---|
| M01 | must | Tile maths for Chicago (41.85, -87.65) | World = (65.6711, 95.1749) ±0.0001. z3: pixel (525, 761), tile (2, 2). z10: tile (262, 380). z14: tile (4202, 6091). z19: tile (134494, 194918) | Source formula and point (T03). The page computes its values live, so these numbers are our evaluation of Google's code |
| M02 | must | lat/lng → world → lat/lng round trip | 10,000 random points with abs(lat) ≤ 85.05: error ≤ 1e-9°; poles never give NaN/Inf | Design |
| M03 | must | Polyline encoding | (38.5,-120.2),(40.7,-120.95),(43.252,-126.453) → exactly ``_p~iF~ps\|U_ulLnnqC_mqNvxq`@`` (table escapes the pipe; the string has no backslash). Value -179.9832104 → `` `~oia@ `` | Source (N19); 3-point string reproduced by our script |
| M04 | must | Polyline decode(encode(x)) | 1,000 random lines: each coordinate within 0.5e-5° (+1e-9), no accumulated drift | Source precision, Design test |
| M05 | must | MVT validity | An independent decoder reads 100% of tiles; all exterior rings positive and interior rings negative; no zero-length LineTo | Source (T08) |
| M06 | must | PMTiles layout | Header + compressed root directory ≤ 16,384 bytes; 1,000 random tile reads equal source bytes | Source (T09) |
| M07 | must | Seams between tiles | Rendered line/polygon crossing 100 tile edges has no gap > 1 px, at integer and fractional zoom | Design |
| M08 | must | High-zoom precision | At z20 and z22, GPU-projected vertex within 0.5 px of the float64 CPU result; no jitter > 0.5 px over a 1,000-step slow pan | Design (R05) |
| M09 | must | Simplification | Max deviation ≤ 1 px at the tile's display zoom; no polygon collapses to < 4 points without being dropped | Design |
| M10 | must | CH/CCH query equals Dijkstra | 1,000 random pairs + 100 near pairs + unreachable pairs: identical integer cost on all; unpacked path cost equals reported cost | Design; exactness is the CH theorem (N06) |
| M11 | must | Turn restrictions and one-ways | 0 violations over 1,000 routes, checked by an independent validator; fixtures for no_*, only_*, U-turn | Design |
| M12 | must | Turn costs change routes | Fixture where a left-turn penalty flips the best route; edge-based result equals brute force | Design (N10) |
| M13 | must | Query speed | City graph (~1M edges): p95 ≤ 10 ms, p50 ≤ 2 ms in a browser worker, including unpacking | Design; literature shows 0.11-1.65 ms on Europe in native code |
| M14 | should | Speedup over Dijkstra | ≥ 100x median on long queries on the same graph | Design |
| M15 | must | Live traffic update | New weights for all edges usable in ≤ 1 s on the city graph; M10 still passes afterwards | Design (N07, N08) |
| M16 | must | Closures | Closing an edge removes it from every new route; reopening restores the original cost exactly | Design |
| M17 | should | Alternatives | 0-3 routes; each ≤ 1.25x optimal cost, ≤ 80% shared with the best, local optimality ≥ 25% of the detour, no loops | Count: source (N17). Limits: academic (N18), adopted by Design |
| M18 | must | Geocoder known items | 200 held-out open-data addresses: top-1 within 50 m for ≥ 90%; top-5 ≥ 97% | Design |
| M19 | must | Autocomplete | ≤ 5 results; correct highlight offsets; p95 ≤ 50 ms per keystroke locally; stale responses never overwrite newer ones | Count: source (G01). Latency: Design |
| M20 | must | Traffic intervals on a route | Contiguous, start at 0, end at last point, only the 3 labels | Source (N16) |
| M21 | should | One-typo tolerance | Single edit in names ≥ 5 letters: target in top 5 for ≥ 85% of 200 queries | Design |
| M22 | must | Bias vs restriction; precision label | Restriction: 0 results outside. Bias: a unique exact name outside is still found. Every result carries one of 4 precision levels, and interpolated is never labelled rooftop | Source (G02, G05) |
| M23 | must | ETA accumulates along the route | On synthetic congestion starting at t+20 min, ETA matches a time-stepped simulator within 1%; the departure-snapshot method is shown to fail the same case | Structure: source (E03). Number: Design |
| M24 | should | ETA sanity on simulated trips | Median absolute error ≤ 10%, and better than free-flow. Labelled as **simulated**, never compared with Google | Design |
| M25 | must | Off-route detection and reroute | Leaving the route by > 40 m for 3 consecutive 1 Hz fixes triggers REROUTING; new route shown ≤ 1 s after trigger; no false reroute in 100 on-route traces with σ = 5 m noise | States: source (V03). Numbers: Design |
| M26 | must | Map matching | Synthetic traces at 1 Hz, σ = 5 m: ≥ 98% of points on the true edge, including a parallel-road fixture | Design (V02) |
| M27 | must | Instructions | Golden tests for 20 junction types; every step has type, distance, and road name when tagged; step distances sum to route length ±1 m | Design (V05) |
| M28 | must | Labels | 0 overlapping boxes per settled frame unless overlap is allowed; higher rank always beats lower on conflict; same feature shown once across tiles | Design (B01, B02) |
| M29 | should | Label stability | Pan with no zoom: no visible label flickers off and on within 1 s; fades 300 ms | Fade: MapLibre default. Rest: Design |
| M30 | must | Frame rate, load and offline | Scripted pan/zoom/tilt: p95 frame ≤ 16.7 ms, no main-thread task > 50 ms; with the network off, a downloaded region pans, searches, routes and reroutes with 0 failed requests | Offline: source idea (O01, O03). Numbers: Design (60 fps is MapLibre's stated ideal) |

Additional required check: OSM/Overture attribution is visible at all map sizes (L05, L06).

## 10. Unknown / could not verify

- **Google's production road-routing algorithm.** N01 is close, but no source opened states what runs today.
- Google's vector tile format, tile sizes, label solver, geocoder ranking, alternative-route criteria, off-route threshold, and serving latency. No first-party numbers found. Our performance limits are therefore not "Google parity".
- What "accurate for 97% of trips" means (error tolerance not stated).
- Whether any patented method is in the product; current legal status and claim scope of the patents (the status lines come from Google Patents, which disclaims accuracy).
- Where S2 is used inside Maps.
- TIGER/Line licence wording: the Census documentation page was opened (https://www.census.gov/programs-surveys/geography/technical-documentation/complete-technical-documentation/tiger-geo-line.html) but we did not find a licence statement on it. Check the technical documentation PDF before shipping.
- The alternatives authors reported missing arcs on major highways in the TIGER/USA routing data they tried in 2010 (N18 source). Prefer OSM/Overture for the routing graph and use TIGER for address ranges.

### Seen only in search snippets (not opened; do not rely on)

- Offline maps expire after one year (snippet attributed to Google help; the versions we opened do not state it). 120,000 km² area cap (2016 third-party guide).
- Patents US9448754 (resolving label collisions, Google), US8803901 (style interpolation across zooms), US8872848 (vector data as tiles), US9396508 (difference tiles): Google Patents returned 503 or we did not open them.
- Google Maps desktop using vector tiles since 2013 (Wikipedia snippet).

// Suppliers of measured data. All optional: with none set the world is drawn from map tiles alone. Contract: "Real data" in world/API.md.
// These run inside the mesh workers (and in Node); what arrives later goes through world.setCell on the main thread.
export const hooks = {
  /** async (x, y) -> building features of one z14 tile (tile units 0..4096, props as in OpenMapTiles + props.o), or null */
  buildings: null,
  /** (q, b, d, k) -> draws walls and roof of a building that has q.shape */
  draw: null,
  /** q -> where each outer wall of a measured building ends: per edge of its outline [[t0, t1, height, height]..], or null (live/shapes/draw.js) */
  walls: null,
  /** { load: async box -> void, at: (x, z) -> metres above the local datum }. load is awaited before anything in that box is built */
  terrain: null,
  /** async (x, y) -> ((road) => width in metres between kerbs, or 0 for unknown), or null. road: { pts, kind, name, oneway, lanes, w } */
  streets: null,
  /** (x, y) -> fields, mapped trees, lots, docks and fences of one z14 tile that are known by now, or null (live/ground/places.js) */
  places: null,
  /** What is written down about single houses: { load: async (x, y) -> void, give: (buildings, x, y, loc, E) -> how many got o.fact } for one z14 tile (live/homes/index.js) */
  homes: null,
  /** (field, { g, d, box, at }) -> writes markings and gear of one of tile.fields into a block's buffers (live/ground/fields.js) */
  fields: null,
};

// The drawings of world/special, kept apart from the list so that only who builds meshes carries them.
import { SPECIALS, placed } from './index.js';
export const MODELS = { wrigley: () => import('./wrigley.js') };

/** Worker job: both versions in the metres of the map, standing on its ground. surf(x, z): height of the ground there */
export async function make(id, near, surf) {
  const e = SPECIALS.find(q => q.id === id), { build } = await MODELS[id](), [x, z] = placed(e).origin, D = e.ground.map(g => surf(x + g[0], z + g[1]) - g[2]).sort((a, b) => a - b), y = D[D.length >> 1];
  const r = build(near).done(true), p = r.pos; for (let i = 0; i < p.length; i += 3) { p[i] += x; p[i + 1] += y; p[i + 2] += z; } r.lift = y; return r;
}

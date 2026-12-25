// How wide a street is and how many lanes it has where the open tiles (OpenMapTiles schema) do not say. One table for the drawn road
// (world) and the driven one (sim): if they disagree cars drive on the pavement. Pure, and depends only on the feature, so every client sees the same city.
//   roadStyle(class, oneway, ramp) -> { lanes, half }   lanes: per direction of travel; half: metres from the mapped line to the kerb
// class is the OpenMapTiles one: motorway trunk primary secondary tertiary minor service (anything else counts as service).
const T = { //      two-way [lanes, half]   one-way
  motorway: [[2, 7.6], [3, 5.9]], trunk: [[2, 7.2], [2, 4.1]], primary: [[2, 7.0], [2, 4.0]], secondary: [[1, 5.2], [2, 3.9]],
  tertiary: [[1, 4.6], [1, 3.0]], minor: [[1, 3.9], [1, 2.9]], service: [[1, 2.9], [1, 2.0]] };
const RAMP = { lanes: 1, half: 2.6 }, S = {}; for (const k in T) S[k] = T[k].map(([lanes, half]) => Object.freeze({ lanes, half })); Object.freeze(RAMP);
export function roadStyle(cls, oneway, ramp) { return ramp ? RAMP : (S[cls] ?? S.service)[oneway ? 1 : 0]; }
/** Metres of climb per tile layer for bridges that carry no height, and the longest slope used to reach it. */
export const LAYER_H = 6;

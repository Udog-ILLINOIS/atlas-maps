// Style tables shared by worker (ids) and renderer (colours and widths per frame). Tiles store only a style id per
// vertex/segment, so switching theme or zoom never re-tessellates anything.
const ids = list => Object.fromEntries(list.map((k, i) => [k, i]));
export const FILLS = ['earth', 'residential', 'industrial', 'retail', 'school', 'hospital', 'airport', 'parking', 'park', 'grass', 'golf', 'wood', 'cemetery', 'garden', 'beach', 'pitch', 'pier', 'water', 'pool', 'bld', 'paper', 'marina', 'runway', 'ice', 'farm', 'reserve', 'urban'];
export const F = ids(FILLS);
export const FILL_ALIAS = { sand: 'beach', forest: 'wood', scrub: 'wood', mangrove: 'wood', wetland: 'wood', nature_reserve: 'park', recreation: 'park', recreation_ground: 'park', meadow: 'grass', playground: 'park', track: 'pitch', stadium: 'pitch', swimming_pool: 'pool', university: 'school', college: 'school', commercial: 'retail', dock: 'pier', aerodrome: 'airport', plaza: 'retail', pedestrian: 'retail', dog_park: 'park', golf_course: 'golf', rockland: 'residential', military: 'industrial', railway: 'industrial', port: 'industrial', construction: 'industrial', apron: 'runway', taxiway: 'runway', pier: 'pier', religious: 'school', rock: 'pier', helipad: 'runway' };
export const LINES = ['coast', 'coast2', 'waterway', 'ferry', 'motorwayC', 'motorway', 'trunkC', 'trunk', 'primaryC', 'primary', 'secondaryC', 'secondary', 'tertiaryC', 'tertiary', 'residentialC', 'residential', 'serviceC', 'service', 'footwayC', 'footway', 'cycleway', 'steps', 'sidewalk', 'railC', 'rail', 'tunnelC', 'tunnel', 'tunnelBig', 'arrow',
  'routeC', 'route', 'route1', 'route2', 'route3', 'altC', 'alt', 'walk', 'tr0', 'tr1', 'tr2', 'tr3', 'reach0', 'reach1', 'reach2', 'reach3', 'measure', 'neat', 'neatB', 'done', 'bridgeS', 'borderC', 'border', 'disputed', 'state', 'runwayL', 'taxiL'];
export const L = ids(LINES);
export const CLASS = { motorway: 0, trunk: 1, primary: 2, secondary: 3, tertiary: 4, residential: 5, unclassified: 5, living_street: 5, service: 6, pedestrian: 7, footway: 7, path: 7, cycleway: 8, steps: 9, rail: 10 };
export const CLASSN = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'footway', 'cycleway', 'steps', 'rail'];

const hex = c => { const n = parseInt(c.slice(1, 7), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, c.length > 7 ? parseInt(c.slice(7), 16) / 255 : 1]; };
export { hex };
// Deco: Miami Beach stucco pastels over bay water. Neon: Ocean Drive after dark. Relief: low sun with cast shadows.
export const THEMES = {
  light: {
    name: 'Deco', dark: false,
    fill: { earth: '#f1eef3', residential: '#eeebf1', industrial: '#e9e8ee', retail: '#f9ebe8', school: '#eee6f4', hospital: '#fbe2e6', airport: '#e7e9f1', parking: '#eae8ee', park: '#c9e6c4', grass: '#d9ecd0', golf: '#d0ebbd', wood: '#b9dcb8', cemetery: '#d6e4d2', garden: '#cfe8c6', beach: '#fbe9c1', pitch: '#b4dcb8', pier: '#e7e0e4', water: '#93d8dc', pool: '#74cbdc', bld: '#e3dce6', paper: '#e4e1ea', marina: '#93d8dc', runway: '#d6d9e6', ice: '#fbfcfe', farm: '#f3f0ec', reserve: '#dcedd8', urban: '#e3dce8' },
    line: { coast: '#d3f2ee', coast2: '#eafaf5', waterway: '#93d8dc', ferry: '#5fb3ba', motorwayC: '#cf5f78', motorway: '#f48ea1', trunkC: '#d98692', trunk: '#f9b5b6', primaryC: '#dba598', primary: '#fdd3c6', secondaryC: '#cbc3d3', secondary: '#ffffff', tertiaryC: '#d0c9d7', tertiary: '#ffffff', residentialC: '#d9d3de', residential: '#ffffff', serviceC: '#e0dbe4', service: '#fbfafc', footwayC: '#ffffff', footway: '#d6c3d0', cycleway: '#55b18c', steps: '#c9b2c2', sidewalk: '#e6dde4', railC: '#b9b2c4', rail: '#f4f2f5', tunnelC: '#c9c2d0', tunnel: '#eeebf1', tunnelBig: '#f6d3d8', arrow: '#8d8399', borderC: '#8d7a9c38', border: '#8a7a99', disputed: '#8a7a99', state: '#b3a6bf', runwayL: '#cfd3e2', taxiL: '#dcdfea' },
    ui: { water: '#93d8dc' }, wall: '#e9e1eb', roof: '#ebe4ee', edge: '#c9bdce', sky: '#dff1f3', sun: [.5, .72, .62], cool: '#a498b6', ambient: .55, ao: .13, win: .05, shadow: null,
    text: { road: ['#5b5267', '#ffffff'], big: ['#7a2c40', '#fff3f2'], place: ['#2b2440', '#ffffff'], hood: ['#6a5f7d', '#fbfafc'], water: ['#1f6f7a', '#a7e0e2'], park: ['#2f6b46', '#eef7ea'], poi: ['#463d57', '#ffffff'], num: ['#93889f', '#f4f2f5'] },
    tree: ['#8fc596', '#6fae7c']
  },
  dark: {
    name: 'Neon', dark: true,
    fill: { earth: '#1f2239', residential: '#20233b', industrial: '#1c1f33', retail: '#2a2541', school: '#262444', hospital: '#35233f', airport: '#23273f', parking: '#1c1f34', park: '#1b3a3d', grass: '#1e3539', golf: '#1d3f3c', wood: '#18363a', cemetery: '#213339', garden: '#1d3a3c', beach: '#39354a', pitch: '#1f4a47', pier: '#2b2d47', water: '#0b2a38', pool: '#14566a', bld: '#2b2f50', paper: '#141627', marina: '#0b2a38', runway: '#2f3450', ice: '#39406a', farm: '#212540', reserve: '#1d3040', urban: '#2f3157' },
    line: { coast: '#124350', coast2: '#1a5a66', waterway: '#0b2a38', ferry: '#1f5c6b', motorwayC: '#5b1f42', motorway: '#e4608a', trunkC: '#4a2141', trunk: '#b04d7b', primaryC: '#38234a', primary: '#8a4b7c', secondaryC: '#191b30', secondary: '#525a86', tertiaryC: '#191b30', tertiary: '#454c74', residentialC: '#191b30', residential: '#3a4065', serviceC: '#1b1e33', service: '#30355a', footwayC: '#1f2239', footway: '#6a6794', cycleway: '#3fa287', steps: '#6a6794', sidewalk: '#3b3e60', railC: '#5f6489', rail: '#1f2239', tunnelC: '#3b3f63', tunnel: '#272b48', tunnelBig: '#53304f', arrow: '#a3a9d6', borderC: '#8b93d030', border: '#8d94cc', disputed: '#8d94cc', state: '#565d8f', runwayL: '#363c5c', taxiL: '#2d3250' },
    wall: '#343960', roof: '#3d4370', edge: '#5a629a', sky: '#161a30', sun: [.5, .72, .62], ambient: .5, ao: .3, win: 1, shadow: null,
    text: { road: ['#c3c8ec', '#1a1d33'], big: ['#ffd3df', '#3a1830'], place: ['#ffffff', '#141729'], hood: ['#a9aedb', '#181b30'], water: ['#66b9c9', '#0b2a38'], park: ['#8fd0b4', '#173033'], poi: ['#dfe1f7', '#181b30'], num: ['#7d83b4', '#1f2239'] },
    tree: ['#2c6a60', '#235650']
  },
  relief: {
    name: 'Relief', dark: false,
    fill: { earth: '#ece4d8', residential: '#ebe2d5', industrial: '#e0d9cf', retail: '#f0dfcf', school: '#e9dcd6', hospital: '#f1d9d2', airport: '#dcd9d5', parking: '#d9d2c8', park: '#a9c98c', grass: '#bcd39a', golf: '#aed186', wood: '#8db67c', cemetery: '#b9c9a0', garden: '#afcf90', beach: '#f6dfae', pitch: '#93c283', pier: '#cfc4b8', water: '#2f98a8', pool: '#3bb6cc', bld: '#e9dfd6', paper: '#d8cfc4', marina: '#2f98a8', runway: '#c3c0be', ice: '#fbf8f4', farm: '#ede2cc', reserve: '#cbd9ae', urban: '#dccfc3' },
    line: { coast: '#5fc0c0', coast2: '#a5e0d2', waterway: '#2f98a8', ferry: '#8fd0cf', motorwayC: '#b5534a', motorway: '#ee8a74', trunkC: '#bf7463', trunk: '#f2ab93', primaryC: '#bf9a86', primary: '#f7ceb6', secondaryC: '#b9aea4', secondary: '#fdf9f3', tertiaryC: '#bfb4a9', tertiary: '#fbf6ef', residentialC: '#c9bfb4', residential: '#f9f4ec', serviceC: '#d2c8bd', service: '#f3ece2', footwayC: '#f9f4ec', footway: '#b39c88', cycleway: '#4f9e78', steps: '#a68e7a', sidewalk: '#d3c5b6', railC: '#978c82', rail: '#ece4d8', tunnelC: '#c3b8ad', tunnel: '#e5dcd0', tunnelBig: '#efc6b8', arrow: '#8a7c70', borderC: '#6b4f4438', border: '#86695b', disputed: '#86695b', state: '#b39d8b', runwayL: '#bdbab8', taxiL: '#cbc8c4' },
    wall: '#f6ebe0', roof: '#fbf4ea', edge: '#c9b8a8', sky: '#f7dfc6', sun: [.8, .42, .52], ambient: .42, win: .06, ao: .2, shadow: '#3b2f57', warm: '#fff0d8', cool: '#8d86b4',
    text: { road: ['#5e5148', '#fffaf2'], big: ['#7a2f22', '#fff2ea'], place: ['#33251f', '#fffaf2'], hood: ['#6f5f55', '#fbf4ea'], water: ['#eafaf6', '#1f7f90'], park: ['#2f5a33', '#dcebc6'], poi: ['#43362f', '#fffaf2'], num: ['#94857a', '#ece4d8'] },
    tree: ['#86b46c', '#5f8f52']
  }
};
const OVER = { // overlay lines: [light, dark, relief]
  routeC: ['#ffffff', '#081019', '#ffffff'], route: ['#1b2f86', '#7ce8df', '#1b2f86'], route1: ['#f2a31b', '#ffc04d', '#f2a31b'], route2: ['#e4572e', '#ff7a4d', '#e4572e'], route3: ['#8e1230', '#ff3b5c', '#8e1230'],
  altC: ['#7b88bd', '#24525c', '#7b88bd'], alt: ['#bcc6ea', '#3d7f88', '#bcc6ea'], walk: ['#1b2f86', '#7ce8df', '#1b2f86'], done: ['#9aa0b8', '#55607a', '#9aa0b8'],
  tr0: ['#2f9e77', '#3fae88', '#2f9e77'], tr1: ['#f2a31b', '#f0b040', '#f2a31b'], tr2: ['#e4572e', '#ff7043', '#e4572e'], tr3: ['#8e1230', '#ff3b5c', '#8e1230'],
  reach0: ['#0e7c86', '#8ff5e6', '#0e7c86'], reach1: ['#4b63c9', '#6fb7ff', '#4b63c9'], reach2: ['#a04cb0', '#b58cff', '#a04cb0'], reach3: ['#e0567c', '#ff8ab0', '#e0567c'],
  measure: ['#1b2f86', '#ffffff', '#1b2f86'], neat: ['#2b2440', '#c3c8ec', '#33251f'], neatB: ['#ffffff', '#1f2239', '#fffaf2'], bridgeS: ['#00000022', '#00000055', '#3b2f5544']
};
const cache = {};
/** past zoom 8.6 built-up areas from the overview melt into the ground, so they never show as a block beside street detail */
export function palette(theme, z = 0) {
  const base = colours(theme), m = Math.round(lin(z, 8.6, 9.8) * 8); if (!m) return base; const key = theme + m; if (cache[key]) return cache[key];
  const fill = base.fill.slice(), u = FILLS.indexOf('urban') * 4; for (let i = 0; i < 4; i++) fill[u + i] += (fill[i] - fill[u + i]) * m / 8; return cache[key] = { ...base, fill };
}
function colours(theme) {
  if (cache[theme]) return cache[theme];
  const t = THEMES[theme], k = theme === 'light' ? 0 : theme === 'dark' ? 1 : 2, fill = new Float32Array(32 * 4), line = new Float32Array(64 * 4);
  FILLS.forEach((n, i) => fill.set(hex(t.fill[n]), i * 4));
  LINES.forEach((n, i) => line.set(hex(t.line[n] || OVER[n][k]), i * 4));
  return cache[theme] = { fill, line, t };
}
// ---- widths: css px at zoom (512 px tiles), exponential interpolation
const st = (z, ...s) => { if (z <= s[0][0]) return s[0][1]; for (let i = 1; i < s.length; i++) if (z <= s[i][0]) { const [a, u] = s[i - 1], [b, v] = s[i], t = (1.5 ** (z - a) - 1) / (1.5 ** (b - a) - 1); return u + (v - u) * t; } const e = s[s.length - 1]; return e[1] * 1.5 ** Math.min(z - e[0], 3); };
const lin = (z, a, b) => z <= a ? 0 : z >= b ? 1 : (z - a) / (b - a);
export { lin };
const W = {
  motorway: z => st(z, [4, .5], [6, .9], [9, 1.5], [11, 2], [13, 3.6], [15, 8], [17, 20]), trunk: z => st(z, [5, .35], [7, .7], [9, 1.1], [11, 1.9], [13, 3.8], [15, 8.5], [17, 20]), primary: z => st(z, [7, .3], [9, .7], [11, 1.5], [13, 3.4], [15, 8], [17, 20]),
  secondary: z => st(z, [10, .4], [11, 1], [13, 2.8], [15, 7], [17, 18]), tertiary: z => st(z, [10.5, 0], [12, 1], [13, 1.8], [15, 6], [17, 16]), residential: z => st(z, [11.6, 0], [12.6, .7], [14, 2.2], [15, 4.6], [17, 13]),
  service: z => st(z, [13.4, 0], [14.2, .9], [15, 2.2], [17, 7.5]), footway: z => st(z, [14.2, 0], [15, 1], [17, 2.2]), cycleway: z => st(z, [13, 0], [14.5, 1], [17, 2.4]), steps: z => st(z, [14.6, 0], [15.5, 2], [17, 4]), rail: z => st(z, [9, .12], [13, .7], [15, 2.2], [17, 4])
};
/** out: Float32Array 64*4: [width px, extra casing px, blend towards real metres 0..1, flags] flags 1 dash, 2 blur, 4 arrow */
export function lineParams(z, out, o = {}) {
  const put = (n, w, extra = 0, real = 0, fl = 0) => { const i = L[n] * 4; out[i] = w; out[i + 1] = extra; out[i + 2] = real; out[i + 3] = fl; };
  const real = lin(z, 14.5, 16.5);
  put('coast', st(z, [0, 2.5], [5, 4], [9, 6], [12, 11], [14, 20], [17, 70]), 0, 0, 2); put('coast2', st(z, [0, 1], [5, 1.6], [9, 2.2], [12, 4], [14, 7], [17, 26]), 0, 0, 2); put('waterway', st(z, [3, .4], [7, .8], [10, 1], [14, 2.5], [17, 9]));
  put('sidewalk', st(z, [15.6, 0], [16.6, .9], [18, 2.6]), 0, 0, 1);
  put('ferry', 1.2, 0, 0, 1);
  for (const c of ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']) { const w = W[c](z), big = c === 'motorway' || c === 'trunk' || c === 'primary'; put(c, w, 0, real); put(c + 'C', w, w > .3 ? (big ? 1.4 : 1.1) * lin(z, big ? 10 : 12.3, 14) * (z > 15 ? 1.25 : 1) : 0, real); if (w <= .01) put(c + 'C', 0, 0, 0); }
  put('footwayC', W.footway(z), z > 15 ? 1.6 : 0); put('footway', W.footway(z), 0, 0, 1); put('cycleway', W.cycleway(z), 0, 0, 1); put('steps', W.steps(z), 0, 0, 1); put('railC', W.rail(z), .4); put('rail', Math.max(0, W.rail(z) - 1), 0, 0, 1);
  const tw = W.secondary(z) * .85; put('tunnelC', tw, 1.2, 0, 1); put('tunnel', tw, 0); put('tunnelBig', tw, 0); put('arrow', z > 15.4 ? 9 : 0, 0, 0, 4);
  put('bridgeS', 0); const bo = st(z, [0, .5], [3, .7], [5, 1], [8, 1.6], [12, 2.4]); put('borderC', bo, st(z, [0, .4], [4, .9], [7, 2])); put('border', bo); put('disputed', bo, 0, 0, 1); put('state', st(z, [3, 0], [5, .8], [8, 1.2], [12, 1.8]), 0, 0, z > 5 ? 1 : 0); put('runwayL', st(z, [9, 1], [11, 3], [14, 18], [17, 130])); put('taxiL', st(z, [11, .5], [14, 6], [17, 46]));
  const r = st(z, [10, 4], [13, 5.5], [15, 8], [18, 16]);
  put('route', r); put('route1', r); put('route2', r); put('route3', r); put('done', r); put('routeC', r, 3.4); put('alt', r * .85); put('altC', r * .85, 2.4); put('walk', r * .8, 0, 0, 8);
  const tr = st(z, [10, 1.1], [12, 1.7], [14, 2.6], [16, 4], [18, 7]); for (const i of [0, 1, 2, 3]) put('tr' + i, tr * (i > 1 ? 1.25 : i ? 1 : .7)), put('reach' + i, st(z, [10, 1.2], [13, 2.4], [15, 5], [17, 9]));
  put('measure', 2.5); put('neat', 5); put('neatB', 3.2);
  return out;
}

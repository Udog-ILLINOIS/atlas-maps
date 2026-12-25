import test from 'node:test'; import assert from 'node:assert/strict';
import { sourceCredits } from '../apps/city/live/credits.js'; import { PHOTOS, photosAt } from '../apps/city/live/ground/photos.js';
const at = (lon, lat, o = {}) => sourceCredits({ photos: photosAt(lon, lat).map(p => p.id).join(' '), scans: 'survey', measured: true, lon, lat, ...o }), text = L => L.map(c => c[0]).join(' | ');
test('Chicago: USGS photos and scans, terrain, the map itself', () => { const t = text(at(-87.65, 41.94)); for (const w of [/OpenFreeMap/, /OpenStreetMap/, /Overture/, /USGS 3D Elevation Program/, /Terrain Tiles/]) assert.match(t, w); assert.ok(t.includes(PHOTOS.find(p => p.id === 'usgs').credit)); assert.doesNotMatch(t, /IGN|地理院/); });
test('Tokyo: GSI with the link its licence asks for, no USGS scans', () => { const L = at(139.7, 35.66), g = L.find(c => /地理院/.test(c[0])); assert.equal(g[1], 'https://maps.gsi.go.jp/development/ichiran.html'); assert.doesNotMatch(g[0], /http/); assert.doesNotMatch(text(L), /3D Elevation Program|IGN LiDAR/); });
test('Paris: IGN', () => { const t = text(at(2.336, 48.86)); assert.match(t, /IGN LiDAR HD/); assert.doesNotMatch(t, /3D Elevation Program/); });
test('credits only what is in use', () => { const t = text(at(-87.65, 41.94, { photos: '', scans: '', measured: false })); assert.match(t, /OpenStreetMap/); assert.doesNotMatch(t, /USGS|Terrain|Overture/); });
test('every photo source has a credit', () => { for (const p of PHOTOS) assert.ok(sourceCredits({ photos: p.id }).length >= 5, p.id); });

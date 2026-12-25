// The built-in places that stand in when the search service is silent.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises';
const src = await readFile(new URL('../apps/city/live/find.js', import.meta.url), 'utf8'), body = src.slice(src.indexOf('const KNOWN'), src.indexOf('export async function search')).replace('export const known', 'const known');
const known = new Function(body + '; return known;')(), KNOWN = new Function(body + '; return KNOWN;')();
test('finds a landmark by name, in any case, with or without its city', () => { for (const q of ['Eiffel Tower', 'eiffel', 'tower paris']) assert.equal(known(q)[0].title, 'Eiffel Tower', q); assert.ok(known('tokyo').length > 1); assert.deepEqual(known('zzzz'), []); assert.deepEqual(known('  '), []); });
test('every entry has a name, a country or city and a real position', () => { for (const k of KNOWN) { assert.equal(k.length, 4, k.join()); assert.ok(Math.abs(+k[2]) <= 180 && Math.abs(+k[3]) <= 85, k.join()); } });

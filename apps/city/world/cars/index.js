// The player's own car: a detailed model (see build.py for where it comes from), read from a file instead of made in code.
import * as THREE from 'three';
export const CREDIT = ['Car model: “Car Concept” by Eric Chadwick, © Darmstadt Graphics Group, CC BY 4.0', 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept'];
/** -> { body, wheel: geometry data, L, W, wr, tw, wheels } */
export function unpackCar(buf) {
  const D = new DataView(buf); if (D.getUint32(0, true) !== 0x31524143) throw new Error('not a car'); const [W, L, wr, tw, ...h] = Array.from({ length: 16 }, (_, i) => D.getFloat32(4 + i * 4, true)); let at = 68;
  const part = S => { const n = D.getUint32(at, true), m = D.getUint32(at + 4, true); at += 8; const q = new Int16Array(buf, at, n * 3), p = new Float32Array(n * 3), N = new Int8Array(n * 4), C = new Uint8Array(n * 4); for (let i = 0; i < n * 3; i++) p[i] = q[i] / S; at += n * 6; const nr = new Int8Array(buf, at, n * 3); at += n * 3; const c = new Uint8Array(buf, at, n * 4); at += n * 4; at += (4 - (n * 13) % 4) % 4; for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { N[i * 4 + k] = nr[i * 3 + k]; C[i * 4 + k] = c[i * 4 + 1 + k]; } C[i * 4 + 3] = c[i * 4]; } const I = new Uint32Array(buf.slice(at, at + m * 4)); at += m * 4; return { p, N, C, I }; };
  const body = part(10000), wheel = part(30000); return { body, wheel, L, W, wr, tw, headY: .66, tailY: .96, wheels: [0, 1, 2, 3].map(i => [h[i * 3], h[i * 3 + 1], h[i * 3 + 2], i < 2 ? 1 : 0]) };
}
export function geometryOf({ p, N, C, I }) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aN', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); g.setAttribute('aUV', new THREE.BufferAttribute(new Float32Array(p.length / 3 * 2).fill(.5), 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g; }
/** Same shape as the models made in code (vehicles.js) */
export async function loadCar() { const r = await fetch(new URL('./concept.bin', import.meta.url)); if (!r.ok) throw new Error('HTTP ' + r.status); const c = unpackCar(await r.arrayBuffer()); return Object.assign(c, { geometry: () => geometryOf(c.body) }); }

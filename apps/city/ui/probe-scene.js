// What the machine test draws: a street-high view of ground below and a front above, with the city's own materials.
import * as THREE from 'three';
const quad = (pos, n, uv, extra) => { const g = new THREE.BufferGeometry(), f = (name, size, v) => g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(Array(4).fill(v).flat()), size)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('aUV', new THREE.BufferAttribute(new Float32Array(uv), 2)); f('aN', 4, [...n, 0]); for (const [k, v] of Object.entries(extra)) f(k, v.length, v); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
/** -> { draw(w, h), free() } */
export function probeScene(renderer, mats) {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1.6, 0.2, 500), targets = new Map(); cam.position.set(0, 1.7, 0); cam.lookAt(0, 1.7, -10); cam.updateMatrixWorld();
  const add = (g, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.material.side ??= THREE.DoubleSide; scene.add(o); return g; };
  const gs = [add(quad([-80, 0, 1, 80, 0, 1, 80, 0, -30, -80, 0, -30], [0, 1, 0], [0, 0, 160, 0, 160, 31, 0, 31], { aM: [3, 0, 0, 0] }), mats.g), add(quad([-80, 0, -30, 80, 0, -30, 80, 60, -30, -80, 60, -30], [0, 0, 1], [0, 0, 160, 0, 160, 60, 0, 60], { aB: [1, 60, 160, 3], aC: [170, 150, 130, 0], aCen: [0, -40] }), mats.b)];
  return {
    draw(w, h) { const k = w + 'x' + h; let t = targets.get(k); if (!t) targets.set(k, t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true })); const was = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = true; renderer.setRenderTarget(t); renderer.render(scene, cam); renderer.setRenderTarget(was); renderer.autoClear = ac; },
    free() { for (const g of gs) g.dispose(); for (const t of targets.values()) t.dispose(); },
  };
}

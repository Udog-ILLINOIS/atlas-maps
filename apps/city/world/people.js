// One skinned human for everybody. Shape, clothes and hair vary per instance; poses are computed on the CPU into a bone texture.
import { Kit } from './props.js';
export const B = { HIP: 0, SPINE: 1, CHEST: 2, HEAD: 3, UAL: 4, FAL: 5, HAL: 6, UAR: 7, FAR: 8, HAR: 9, THL: 10, SHL: 11, FTL: 12, THR: 13, SHR: 14, FTR: 15 }, NB = 16;
export const HF = { SKIN: 0, TOP: 1, BOTTOM: 2, SHOE: 3, HAIR: 4, ARM: 5, LEG: 6, EYE: 7, SKIRT: 8, HAIRL: 9, BEARD: 10, BELT: 11, HAT: 12, LIP: 13, MASK: 14, BAG: 15 };
const J = [[0, .94, 0], [0, 1.06, 0], [0, 1.25, 0], [0, 1.50, 0], [-.185, 1.405, 0], [-.225, 1.13, 0], [-.245, .885, -.01], [.185, 1.405, 0], [.225, 1.13, 0], [.245, .885, -.01], [-.095, .92, 0], [-.10, .50, 0], [-.10, .085, .01], [.095, .92, 0], [.10, .50, 0], [.10, .085, .01]], PAR = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14];
/** low: the same person with fewer rings and sides and no face, for the distance and for shadows. */
export function body(low = false) {
  const k = new Kit(); k.sk = []; const v0 = k.v.bind(k); let cur = [0, 0, 0, 0]; // boneA boneB weightB fem
  k.v = (...a) => { k.sk.push(...cur); return v0(...a); };
  const ring = (secs, seg, fl) => { // elliptical rings: [x,y,z,rx,rz,boneA,boneB,wB,fem,param]
    if (low) { seg = seg > 8 ? 6 : 5; if (secs.length > 4) secs = secs.filter((_, i) => i % 2 === 0 || i === secs.length - 1); } k.fl = fl; const s = k.p.length / 3; secs.forEach((q, i) => { const a = secs[Math.max(0, i - 1)], b = secs[Math.min(secs.length - 1, i + 1)], dy = b[1] - a[1], dr = (b[3] + b[4] - a[3] - a[4]) / 2; for (let j = 0; j <= seg; j++) { const t = j / seg * 6.28318, c = Math.cos(t), w = Math.sin(t); cur = [q[5], q[6], q[7], q[8] || 0]; const sh = q[10] || 0; k.v(q[0] + c * q[3], q[1], q[2] + w * q[4] - (w < 0 ? sh * w * w * Math.abs(c) ** .5 : 0), c / q[3], -dr / Math.max(.02, Math.abs(dy)) * Math.sign(dy) * 6, w / q[4], j / seg, q[9] ?? i / (secs.length - 1)); } });
    const m = seg + 1; for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < seg; j++) { const a = s + i * m + j; k.i.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); } for (const [r, d] of [[0, -1], [secs.length - 1, 1]]) { const q = secs[r]; cur = [q[5], q[6], q[7], 0]; const c = k.v(q[0], q[1], q[2], 0, d * Math.sign(secs[secs.length - 1][1] - secs[0][1]), 0, 0, q[9] ?? r), b = s + r * m; for (let j = 0; j < seg; j++) k.i.push(c, b + j, b + j + 1); }
  };
  const X = 14; // torso: jeans/skirt block, belt, shirt
  ring([[0, .83, .005, .135, .10, 0, 0, 0, .25, 0], [0, .90, .008, .160, .118, 0, 0, 0, .55, .3], [0, .97, .004, .155, .110, 0, 0, 0, .2, .7], [0, 1.02, 0, .143, .100, 0, 1, .4, -.2, 1]], X, HF.BOTTOM);
  ring([[0, .985, 0, .158, .114, 0, 1, .3, .1, 0], [0, 1.06, -.002, .146, .103, 1, 1, 0, -.75, .2], [0, 1.15, -.006, .154, .107, 1, 2, .5, -.55, .4], [0, 1.25, -.008, .170, .115, 2, 2, 0, -.2, .6, .035], [0, 1.34, -.002, .182, .112, 2, 2, 0, -.55, .8, .022], [0, 1.405, .004, .180, .094, 2, 2, 0, -.7, .88], [0, 1.445, .008, .128, .076, 2, 2, 0, -.6, .94], [0, 1.468, .01, .080, .066, 2, 2, 0, -.5, .97], [0, 1.475, .01, .062, .058, 2, 3, .3, -.3, 1]], X, HF.TOP);
  ring([[0, 1.44, .008, .056, .056, 2, 2, 0, -.3], [0, 1.50, .002, .050, .052, 2, 3, .5, -.3], [0, 1.56, -.006, .052, .056, 3, 3, 0, -.3]], 10, HF.SKIN);
  // head: skull with jaw, nose, eyes, ears
  ring([[0, 1.535, -.028, .030, .036, 3, 3, 0], [0, 1.555, -.026, .050, .058, 3, 3, 0], [0, 1.585, -.016, .064, .076, 3, 3, 0], [0, 1.625, -.006, .074, .088, 3, 3, 0], [0, 1.665, 0, .078, .094, 3, 3, 0], [0, 1.705, .004, .077, .094, 3, 3, 0], [0, 1.745, .008, .067, .082, 3, 3, 0], [0, 1.772, .010, .042, .052, 3, 3, 0], [0, 1.782, .010, .012, .016, 3, 3, 0]], 14, HF.SKIN);
  if (!low) { cur = [3, 3, 0, 0]; k.fl = HF.SKIN; k.quad([-.013, 1.618, -.090], [.013, 1.618, -.090], [.006, 1.665, -.094], [-.006, 1.665, -.094]); k.ball(0, 1.627, -.100, .0135, .012, 6); for (const s of [-1, 1]) k.ball(s * .078, 1.645, .010, .014, .024, 6);
  k.fl = HF.EYE; for (const s of [-1, 1]) { k.col = [245, 243, 238]; k.ball(s * .029, 1.660, -.0815, .0125, .0095, 6); k.col = [28, 20, 16]; k.ball(s * .029, 1.660, -.0915, .006, .0065, 6); k.col = [40, 28, 22]; k.box(s * .030, 1.681, -.0905, .030, .006, .008); } k.fl = HF.LIP; k.box(0, 1.592, -.0885, .034, .010, .008); }
  // hair: short cap, long fall, beard, hat, mask
  ring([[0, 1.640, .028, .083, .080, 3, 3, 0], [0, 1.685, .012, .088, .098, 3, 3, 0], [0, 1.725, .008, .087, .100, 3, 3, 0], [0, 1.765, .010, .073, .087, 3, 3, 0], [0, 1.795, .012, .046, .056, 3, 3, 0], [0, 1.804, .012, .010, .012, 3, 3, 0]], 14, HF.HAIR);
  ring([[0, 1.33, .095, .085, .022, 2, 2, 0], [0, 1.42, .088, .108, .034, 2, 3, .4], [0, 1.52, .068, .112, .048, 3, 3, 0], [0, 1.62, .044, .104, .066, 3, 3, 0], [0, 1.70, .024, .098, .090, 3, 3, 0], [0, 1.76, .016, .082, .092, 3, 3, 0], [0, 1.805, .014, .046, .054, 3, 3, 0]], 14, HF.HAIRL);
  ring([[0, 1.526, -.034, .040, .046, 3, 3, 0], [0, 1.556, -.030, .058, .066, 3, 3, 0], [0, 1.592, -.013, .069, .0755, 3, 3, 0]], 12, HF.BEARD);
  ring([[0, 1.702, -.050, .092, .132, 3, 3, 0], [0, 1.708, -.045, .090, .126, 3, 3, 0], [0, 1.712, .008, .090, .100, 3, 3, 0], [0, 1.775, .010, .080, .092, 3, 3, 0], [0, 1.812, .012, .046, .054, 3, 3, 0]], 14, HF.HAT);
  ring([[0, 1.528, -.030, .046, .052, 3, 3, 0], [0, 1.575, -.018, .069, .083, 3, 3, 0], [0, 1.632, -.008, .080, .098, 3, 3, 0]], 12, HF.MASK);
  // skirt
  ring([[0, .60, 0, .235, .215, 0, 0, 0, .3, 0], [0, .76, 0, .205, .172, 0, 0, 0, .5, .4], [0, .92, .006, .170, .128, 0, 0, 0, .5, .8], [0, 1.02, 0, .148, .106, 0, 1, .4, -.2, 1]], X, HF.SKIRT);
  for (const s of [-1, 1]) {
    const a = s < 0 ? 4 : 7, f = a + 1, h = a + 2, t = s < 0 ? 10 : 13, n = t + 1, e = t + 2;
    ring([[s * .140, 1.430, .002, .036, .050, 2, a, .4, -.4, 0], [s * .176, 1.416, 0, .043, .053, a, 2, .3, -.5, .06], [s * .194, 1.34, .002, .046, .052, a, a, 0, -.55, .2], [s * .212, 1.24, .002, .044, .047, a, a, 0, -.45, .36], [s * .222, 1.155, .002, .038, .041, a, f, .35, -.35, .48], [s * .226, 1.11, 0, .037, .040, f, a, .3, -.35, .55], [s * .232, 1.04, -.002, .036, .038, f, f, 0, -.35, .7], [s * .240, .94, -.006, .027, .029, f, f, 0, -.3, .9], [s * .244, .895, -.008, .023, .026, f, h, .5, -.2, 1]], 10, HF.ARM);
    ring([[s * .245, .895, -.008, .021, .027, h, h, 0], [s * .247, .85, -.012, .019, .040, h, h, 0], [s * .246, .80, -.016, .016, .036, h, h, 0], [s * .240, .755, -.018, .012, .026, h, h, 0]], 8, HF.SKIN); cur = [h, h, 0, 0]; k.fl = HF.SKIN; if (!low) k.ball(s * .236, .845, -.052, .013, .030, 6);
    ring([[s * .085, .925, .006, .080, .098, 0, t, .5, .5, 0], [s * .094, .84, .004, .083, .094, t, 0, .15, .5, .12], [s * .098, .72, 0, .073, .082, t, t, 0, .3, .34], [s * .100, .58, -.004, .057, .063, t, t, 0, .05, .5], [s * .100, .50, -.006, .053, .058, t, n, .5, 0, .58], [s * .100, .42, .006, .051, .058, n, n, 0, 0, .66], [s * .100, .33, .012, .050, .059, n, n, 0, 0, .75], [s * .100, .20, .010, .038, .043, n, n, 0, -.1, .9], [s * .100, .095, .008, .034, .038, n, e, .3, -.1, 1]], 10, HF.LEG);
    cur = [e, e, 0, 0]; k.fl = HF.SHOE; const m = k.p.length / 3; k.loft([[.075, .030, .075], [.05, .040, .095], [-.02, .042, .082], [-.10, .045, .062], [-.165, .036, .045], [-.19, .018, .032]].map(([z, w, y]) => ({ z, pts: [[s * .1 - w, .004], [s * .1 - w * .95, y * .6], [s * .1 - w * .55, y], [s * .1 + w * .55, y], [s * .1 + w * .95, y * .6], [s * .1 + w, .004]] }))); void m;
  }
  cur = [2, 2, 0, 0]; k.fl = HF.BAG; k.box(0, 1.24, .15, .27, .36, .12);
  cur = [9, 9, 0, 0]; const g = (f, c, x, y, z, a, b, d) => { k.fl = f; k.col = c; k.box(.243 + x, y, z, a, b, d); }, dk = [30, 31, 34]; // held things: hand hangs down, so 'forward' is -y and 'up' is -z
  g(16, dk, 0, .70, -.075, .026, .19, .034); g(16, dk, 0, .80, -.035, .028, .045, .10); g(17, dk, 0, .60, -.07, .045, .62, .06); g(17, [70, 52, 38], 0, .97, -.045, .04, .20, .10); g(17, dk, 0, .62, -.02, .03, .05, .13); g(17, dk, 0, .24, -.07, .02, .16, .02); g(19, [18, 19, 22], 0, .78, -.05, .072, .15, .010); k.fl = 18; k.col = [176, 138, 92]; k.tube([[.243, .86, -.03, .016], [.243, .55, -.12, .024], [.243, .12, -.22, .036]], 8);
  return k;
}
// ---------- poses
export const NP = 27; // hipY pitch roll yaw | spineX spineY chestX | headX headY | aL: x z y elbow | aR: x z y elbow | tL kL aL | tR kR aR | tLz tRz | hipZ wristR lean
export const I = { hy: 0, hp: 1, hr: 2, hw: 3, sx: 4, sy: 5, cx: 6, nx: 7, ny: 8, lx: 9, lz: 10, ly: 11, le: 12, rx: 13, rz: 14, ry: 15, re: 16, tl: 17, kl: 18, fl: 19, tr: 20, kr: 21, fr: 22, zl: 23, zr: 24, hz: 25, wr: 26 };
const sin = Math.sin, cos = Math.cos, max = Math.max;
/** Fill o with target joint angles. ph = stride phase, t = time, s = per-person constant 0..1 */
export function pose(o, anim, sp, ph, t, s, aim = 0) {
  o.fill(0); const br = sin(t * 1.7 + s * 9) * .02; o[I.lz] = -.07; o[I.rz] = .07; o[I.le] = .16; o[I.re] = .16; o[I.cx] = br;
  const legs = (A, K, up) => { const a = sin(ph), b = sin(ph + Math.PI); o[I.tl] = A * a + up; o[I.tr] = A * b + up; o[I.kl] = -(K * max(0, cos(ph)) ** 1.4 + .10 + K * .12); o[I.kr] = -(K * max(0, cos(ph + Math.PI)) ** 1.4 + .10 + K * .12); o[I.fl] = -.25 * a * A - .5 * max(0, -a) * A; o[I.fr] = -.25 * b * A - .5 * max(0, -b) * A; };
  const gait = () => {
    if (sp > 3.1) { const r = Math.min(1, (sp - 3) / 4); legs(.72 + .22 * r, 1.35 + .35 * r, .16); o[I.hy] = -.045 + .05 * Math.abs(cos(ph)); o[I.sx] = -.13 - .10 * r; o[I.cx] = -.05; o[I.nx] = .13; o[I.sy] = .16 * sin(ph); o[I.hw] = -.12 * sin(ph); o[I.lx] = -.85 * sin(ph) + .05; o[I.rx] = .85 * sin(ph) + .05; o[I.le] = o[I.re] = 1.45; o[I.lz] = -.16; o[I.rz] = .16; }
    else if (sp > .15) { const w = Math.min(1, sp / 1.4); legs(.46 * w, .78 * w, .02); o[I.hy] = -.018 + .018 * Math.abs(cos(ph)); o[I.hr] = .035 * cos(ph) * w; o[I.hw] = -.07 * sin(ph) * w; o[I.sy] = .10 * sin(ph) * w; o[I.lx] = -.42 * w * sin(ph); o[I.rx] = .42 * w * sin(ph); o[I.le] = .22 + .18 * max(0, -sin(ph)); o[I.re] = .22 + .18 * max(0, sin(ph)); o[I.sx] = -.03; }
    else { const w = sin(t * .4 + s * 20); o[I.hr] = .03 * w; o[I.hw] = .06 * w; o[I.zl] = -.05; o[I.zr] = .05; o[I.kl] = o[I.kr] = -.04; o[I.ny] = .35 * sin(t * .31 + s * 40) * max(0, sin(t * .13 + s * 11)); o[I.nx] = -.02; if (s > .55 && s < .8) { o[I.lx] = .55; o[I.le] = 1.9; o[I.lz] = .35; o[I.rx] = .55; o[I.re] = 1.85; o[I.rz] = -.35; } else if (s >= .8) { o[I.rz] = .55; o[I.re] = 1.75; o[I.ry] = -.9; } }
  };
  switch (anim) {
    case 'run': gait(); break;
    case 'aim': gait(); o[I.rx] = 1.50 + aim; o[I.re] = .06; o[I.rz] = -.10; o[I.lx] = 1.36 + aim; o[I.le] = .42; o[I.lz] = .52; o[I.sy] = o[I.hw] = 0; o[I.sx] = -.05 + aim * .1; o[I.nx] = aim * .5; if (sp < .15) { o[I.tl] = .16; o[I.tr] = -.14; o[I.kl] = -.16; o[I.kr] = -.10; o[I.zl] = -.08; o[I.zr] = .08; } break;
    case 'punch': { gait(); const p = sin(t * 11), q = max(0, p), r = max(0, -p); o[I.rx] = 1.0 + .55 * q; o[I.re] = 1.9 - 1.75 * q; o[I.lx] = 1.0 + .55 * r; o[I.le] = 1.9 - 1.75 * r; o[I.sy] = .38 * p; o[I.sx] = -.12; o[I.tl] = .25; o[I.tr] = -.2; o[I.kl] = -.3; o[I.kr] = -.2; break; }
    case 'drive': o[I.hy] = -.40; o[I.tl] = o[I.tr] = 1.35; o[I.kl] = o[I.kr] = -1.15; o[I.zl] = -.12; o[I.zr] = .12; o[I.sx] = .16; o[I.lx] = o[I.rx] = .95; o[I.le] = o[I.re] = .55; break;
    case 'ride': o[I.hy] = -.10; o[I.tl] = o[I.tr] = 1.05; o[I.kl] = o[I.kr] = -1.45; o[I.zl] = -.30; o[I.zr] = .30; o[I.sx] = -.42; o[I.nx] = .30; o[I.lx] = o[I.rx] = 1.28; o[I.le] = o[I.re] = .30; o[I.lz] = -.12; o[I.rz] = .12; break;
    case 'sit': o[I.hy] = -.46; o[I.tl] = o[I.tr] = 1.5; o[I.kl] = o[I.kr] = -1.5; o[I.sx] = .05; o[I.lx] = o[I.rx] = .45; o[I.le] = o[I.re] = .7; break;
    case 'fall': o[I.hp] = 1.1; o[I.hy] = -.45; o[I.lx] = 2.3; o[I.rx] = 1.9; o[I.lz] = -.7; o[I.rz] = .8; o[I.tl] = .5; o[I.tr] = -.1; o[I.kl] = -.9; o[I.kr] = -.5; o[I.sx] = -.2; break;
    case 'dead': o[I.hp] = 1.53; o[I.hy] = -.83; o[I.lx] = .4; o[I.lz] = -1.1 - s * .4; o[I.rz] = .6 + s; o[I.rx] = .2; o[I.re] = .8; o[I.tl] = .25 * s; o[I.kl] = -.6 * s; o[I.zl] = -.22; o[I.zr] = .18; o[I.ny] = .6 - s; break;
    case 'cower': case 'crouch': { const c = anim === 'cower'; o[I.hy] = c ? -.48 : -.30; o[I.tl] = c ? 1.55 : 1.1 + .3 * sin(ph) * Math.min(1, sp); o[I.tr] = c ? 1.35 : .8 - .3 * sin(ph) * Math.min(1, sp); o[I.kl] = c ? -2.25 : -1.5; o[I.kr] = c ? -2.2 : -1.45; o[I.fl] = o[I.fr] = .5; o[I.sx] = c ? -.75 : -.42; o[I.cx] = c ? -.35 + .02 * sin(t * 19) : 0; o[I.nx] = c ? -.35 : .35; o[I.lx] = o[I.rx] = c ? 2.35 : .6; o[I.le] = o[I.re] = c ? 2.15 : 1; o[I.lz] = c ? .15 : -.1; o[I.rz] = c ? -.15 : .1; break; }
    case 'phone': case 'film': gait(); o[I.rx] = anim === 'film' ? 1.35 : .75; o[I.re] = anim === 'film' ? .55 : 1.45; o[I.rz] = -.25; o[I.nx] = anim === 'film' ? 0 : -.35; if (anim === 'film') { o[I.lx] = 1.25; o[I.le] = .7; o[I.lz] = .35; } break;
    case 'handsup': gait(); o[I.lx] = o[I.rx] = 2.75; o[I.lz] = -.28; o[I.rz] = .28; o[I.le] = o[I.re] = .55 + .04 * sin(t * 13); break;
    // t is the time since the move began for these three
    case 'vault': { const u = Math.min(1, t / .7), k = sin(Math.PI * u); o[I.hp] = -.55 * k; o[I.hy] = -.12 * k; o[I.sx] = -.35 * k; o[I.lx] = .5 + .5 * k; o[I.le] = .15; o[I.lz] = -.15; o[I.rx] = .9 * k; o[I.rz] = .5 * k; o[I.re] = .5; o[I.tl] = 1.35 * k; o[I.kl] = -1.5 * k; o[I.tr] = .2 + .9 * sin(Math.PI * Math.max(0, u - .2)); o[I.kr] = -1.1 * k; break; }
    case 'dodge': { const u = Math.min(1, t / .42), k = sin(Math.PI * u); o[I.hp] = -6.2832 * u; o[I.hy] = -.5 * k; o[I.tl] = o[I.tr] = 1.9 * k; o[I.kl] = o[I.kr] = -2.1 * k; o[I.sx] = -.8 * k; o[I.nx] = -.5 * k; o[I.lx] = o[I.rx] = 1.5 * k; o[I.le] = o[I.re] = 1.5 * k; break; }
    case 'hit': { const k = Math.exp(-t * 4); o[I.sx] = .35 * k; o[I.nx] = .4 * k; o[I.sy] = (s > .5 ? .4 : -.4) * k; o[I.lx] = .5 * k; o[I.rx] = .7 * k; o[I.le] = o[I.re] = .3 + .9 * k; o[I.tl] = -.25; o[I.tr] = .25; o[I.kl] = -.3; o[I.kr] = -.15; break; }
    case 'jump': o[I.tl] = .9; o[I.tr] = .1; o[I.kl] = -1.2; o[I.kr] = -.7; o[I.lx] = -.5; o[I.rx] = 1.2; o[I.lz] = -.7; o[I.rz] = .7; o[I.sx] = -.12; break;
    case 'swim': o[I.hp] = -1.32; o[I.hy] = -.55; o[I.nx] = .75; o[I.lx] = 1.5 + 1.4 * sin(t * 4); o[I.rx] = 1.5 - 1.4 * sin(t * 4); o[I.tl] = .25 * sin(t * 9); o[I.tr] = -.25 * sin(t * 9); o[I.kl] = o[I.kr] = -.2; break;
    case 'enter': gait(); o[I.rx] = 1.1; o[I.re] = .3; o[I.sx] = -.3; break;
    default: gait();
  }
}
const W = new Float32Array(NB * 12), R = new Float32Array(9);
function rot(x, y, z) { const a = cos(x), b = sin(x), c = cos(y), d = sin(y), e = cos(z), f = sin(z); R[0] = c * e + d * b * f; R[1] = d * b * e - c * f; R[2] = d * a; R[3] = a * f; R[4] = a * e; R[5] = -b; R[6] = c * b * f - d * e; R[7] = d * f + c * b * e; R[8] = c * a; } // yaw * pitch * roll
/** Skin matrices (3x4 rows) for one person into out[off...]. */
export function skin(o, x, y, z, h, sc, out, off) {
  const ch = cos(-h), sh = sin(-h);
  for (let b = 0; b < NB; b++) {
    let ax = 0, ay = 0, az = 0; switch (b) { case 0: ax = o[I.hp]; ay = o[I.hw]; az = o[I.hr]; break; case 1: ax = o[I.sx]; ay = o[I.sy] * .5; break; case 2: ax = o[I.cx] + o[I.sx] * .4; ay = o[I.sy] * .7 - o[I.hw]; break; case 3: ax = o[I.nx]; ay = o[I.ny]; break; case 4: ax = o[I.lx]; ay = o[I.ly]; az = o[I.lz]; break; case 5: ax = o[I.le]; break; case 7: ax = o[I.rx]; ay = o[I.ry]; az = o[I.rz]; break; case 8: ax = o[I.re]; break; case 9: ax = o[I.wr]; break; case 10: ax = o[I.tl]; az = o[I.zl]; break; case 11: ax = o[I.kl]; break; case 12: ax = o[I.fl]; break; case 13: ax = o[I.tr]; az = o[I.zr]; break; case 14: ax = o[I.kr]; break; case 15: ax = o[I.fr]; break; }
    rot(ax, ay, az); const w = b * 12, j = J[b];
    if (b === 0) { const px = 0, py = j[1] + o[I.hy], pz = o[I.hz]; for (let c = 0; c < 3; c++) { W[w + c] = R[c]; W[w + 4 + c] = R[3 + c]; W[w + 8 + c] = R[6 + c]; } W[w + 3] = px; W[w + 7] = py; W[w + 11] = pz; }
    else { const p = PAR[b] * 12, q = J[PAR[b]], dx = j[0] - q[0], dy = j[1] - q[1], dz = j[2] - q[2]; for (let r = 0; r < 3; r++) { const a = W[p + r * 4], e = W[p + r * 4 + 1], f = W[p + r * 4 + 2]; W[w + r * 4] = a * R[0] + e * R[3] + f * R[6]; W[w + r * 4 + 1] = a * R[1] + e * R[4] + f * R[7]; W[w + r * 4 + 2] = a * R[2] + e * R[5] + f * R[8]; W[w + r * 4 + 3] = W[p + r * 4 + 3] + a * dx + e * dy + f * dz; } }
  }
  for (let b = 0; b < NB; b++) { const w = b * 12, j = J[b], u = off + b * 12; for (let c = 0; c < 4; c++) { let a = W[w + c], e = W[w + 4 + c], f = W[w + 8 + c]; if (c === 3) { a -= W[w] * j[0] + W[w + 1] * j[1] + W[w + 2] * j[2]; e -= W[w + 4] * j[0] + W[w + 5] * j[1] + W[w + 6] * j[2]; f -= W[w + 8] * j[0] + W[w + 9] * j[1] + W[w + 10] * j[2]; } a *= sc; e *= sc; f *= sc; out[u + c] = ch * a + sh * f + (c === 3 ? x : 0); out[u + 4 + c] = e + (c === 3 ? y : 0); out[u + 8 + c] = -sh * a + ch * f + (c === 3 ? z : 0); } }
}
/** Hand transform of the last skinned person, for held things: position + forward. */
export const JOINTS = J;

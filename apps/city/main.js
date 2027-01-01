// Biscayne: boot, frame loop and the wiring between sim, world and interface.
import * as THREE from 'three';
import { loadFonts } from './ui/fonts.js';
import { h } from './ui/dom.js';
import { settings, loadSettings, setSetting, onSetting, readSave, writeSave, readFree, writeFree } from './ui/settings.js';
import { Input } from './ui/input.js';
import { CameraRig, wallHit } from './ui/camera.js';
import { Hud, Wheel } from './ui/hud.js';
import { Touch } from './ui/touch.js';
import { Title, Panel } from './ui/menu.js';
import { Phone } from './ui/phone.js';
import { Shop } from './ui/shop.js';
import { PauseMap, openLimits } from './ui/pausemap.js';
import { Nav } from './ui/nav.js';
import { initMap, getPlaces, around, mapStats } from './ui/basemap.js';
import { loadRoads, liveRoutes } from './ui/routes.js';
import { GameAudio } from './ui/audio.js';
import { Radio, STATIONS } from './ui/radio.js';
import { spawn } from './ui/spawn.js';
import { Interp } from './ui/interp.js';
import { dispatchLine, newsLine } from './ui/dispatch.js';
import { Governor, LADDER, START, STALL, startOf, loadOf, isSoftware, ratioOf } from './ui/governor.js';
import { Pacer, Fences, GpuTimer, probe, stepsOf } from './ui/pace.js';
import { probeScene } from './ui/probe-scene.js';
import { Health } from './ui/health.js';
import { setPressure } from './live/budget.js';
import { CREDIT as CAR } from './world/cars/index.js';
import { Bot } from './ui/bot.js';
import { fromLocal, toLocal, setOrigin } from '../../core/geo.js';
import { openLive, LIVE_CREDIT } from '../../core/source.js';
import { wardrobe } from './world/entities.js';
import { Finder } from './live/find.js';
import { parseAt, frameOf, mapHref, explain, pack, unpack, Drop, REFRAME } from './live/session.js';

const STEP = 1 / 60, MAX_STEPS = 6, T0 = performance.now();
const ui = document.getElementById('ui'), canvas = document.getElementById('view');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const SOLO = !/[?&]full\b/.test(location.search); // the city is being built: only the player and the car are in it. ?full brings traffic, people, police and jobs back
const AT = parseAt(location.search); // set: free roam at that spot. Not set: the story in Miami.
const G = { mode: 'boot', overlay: null, sim: null, world: null, roads: null, places: [], frame: 0, slow: 1, acc: 0, tips: new Set() };
const stats = { fps: 0, cpu: 0, simMs: 0, worldMs: 0, uiMs: 0, frames: 0, rested: 0, dropped: 0, worst: 0, hist: new Float32Array(600), n: 0, boot: {} };

loadSettings();
const input = new Input(canvas), audio = new GameAudio(), radio = new Radio(audio), nav = new Nav(), interp = new Interp();
const hud = new Hud(ui), wheel = new Wheel(ui), touch = new Touch(ui, input, canvas), fade = h('div', { style: 'position:absolute;inset:0;background:#04171b;opacity:0' });
hud.el.after(fade); hud.el.hidden = true; touch.hide(true);
const S = () => G.sim?.state;
const api = { state: S, nav, radio, audio };

const title = new Title(ui, { start: n => start(n), settings: t => openPanel(t), hasSave: () => !!readSave() });
const map = new PauseMap(ui, { state: () => ({ x: S().player.x, z: S().player.z, heading: S().player.heading, area: S().wanted.searchArea }), blips: () => blips(true), nav, close: () => overlay(null), sound: k => audio.uiSound(k), toMap: AT && (() => toMap()), travel: AT && (() => travel()), blocked: () => (S().wanted.stars ? 'police' : S().mission ? 'job' : ''), finder: AT && new Finder({ at: () => { const l = here(); return [l.lon, l.lat]; }, pois: () => { const l = here(); return around(l.lon, l.lat).then(a => a.pois); }, pick: x => { const [e, n] = toLocal(...x.lonlat); nav.setWaypoint({ x: e, z: -n, name: x.title }); map.lookAt({ x: e, z: -n }); } }), credit: AT && (() => credit()) });
const phone = new Phone(ui, {
  ...api, place: AT && (() => place.hd || place.st || 'Here'), state: S, close: () => phone.show(false), openMap: () => { phone.show(false); overlay('map'); }, photo: () => { phone.show(false); photo(true); }, waypoint: p => nav.setWaypoint({ x: p.x, z: p.z }), toast: t => hud.toast(t),
  switchChar: () => input.edges.add('switchChar'), abort: () => G.sim.abortMission(), playRadio: i => { audio.start(); if (i < 0) { radio.play(false); G.radioOff = true; } else { G.radioOff = false; G.phoneRadio = true; radio.play(true); radio.set(i); } },
  call: w => { phone.show(false); if (w === 'car') { const r = G.sim.callCar?.(); hud.toast(r?.ok ? 'Your car is at the kerb.' : r?.reason || 'No car available right now.'); } else taxi(); },
});
const panel = new Panel(ui, {
  live: !!AT, credit: AT && (() => credit()), report: () => report(), input, inGame: () => G.mode === 'play', close: () => (G.mode === 'play' ? overlay(null) : closePanel()), toTitle, getSave: () => (G.mode === 'play' ? makeSave() : readSave()), loadSave: o => { writeSave(o); panel.hide(); G.overlay = null; start(false); },
  map: () => overlay('map'), photo: () => photo(true), missionTitle: () => S()?.mission?.name, canRetry: () => S()?.mission?.state === 'active', retry: () => { G.sim.abortMission(); overlay(null); },
  photoState: () => { const f = G.world?.facades; return !f ? '' : f.bad ? 'Mapillary did not accept this key.' : f.count.made + f.count.kept ? `Working: ${f.count.made + f.count.kept} real fronts so far.` : ''; },
  summary: () => { const s = S(), q = s.stats || {}; return [['Money', '$' + Math.round(s.player.money).toLocaleString('en-US')], ['Jobs finished', q.missions ?? 0], ['Distance', settings.units === 'kmh' ? `${((q.distance || 0) / 1000).toFixed(1)} km` : `${((q.distance || 0) / 1609.34).toFixed(1)} mi`], ['Found items', `${q.collectibles ?? 0} of ${q.collectiblesTotal ?? 0}`], ['Times arrested', q.busted ?? 0]]; },
});

const shop = new Shop(ui, { state: S, buy: id => { const r = G.sim.buy(id); events(); return r; }, close: () => overlay(null), sound: k => audio.uiSound(k) });

// ------------------------------------------------------------------ boot
const renderer = (() => { try { return new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { return null; } })();
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.25, 9000), rig = new CameraRig(camera);
const touchy = matchMedia('(pointer: coarse)').matches;
// Automatic quality: starts low, measures this machine with our own street, then up or down by measured time (ui/governor.js, ui/pace.js).
const gpuName = () => { try { const g = renderer.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); } catch { return 'unknown'; } };
const chip = gpuName(), software = isSoftware(chip), health = new Health(), before = health.open(chip), TOP = touchy ? 5 : LADDER.length - 1;
const auto = new Governor({ level: startOf({ trouble: before.trouble, software, saved: before.saved, max: TOP }), max: TOP, wary: !!before.trouble }), gpu = renderer && new GpuTimer(renderer.getContext()), pacer = new Pacer(), fences = renderer && new Fences(renderer.getContext());
const isAuto = () => settings.quality === 'auto' || G.simple, fpsOf = l => (G.simple ? 20 : settings.frameRate === 'auto' ? l.fps : settings.frameRate === 'max' ? 1000 : +settings.frameRate);
auto.wantOf = l => 1000 / pacer.hz * stepsOf(pacer.hz, fpsOf(l));
const qualityOf = () => (isAuto() ? auto.now.q : settings.quality);
const pixelRatio = () => (isAuto() ? ratioOf(auto.now, devicePixelRatio, innerWidth, innerHeight) * (G.simple ? 0.75 : 1) : Math.min(touchy ? 1.6 : 2, devicePixelRatio || 1)) * settings.resScale;
/** Hands the present rung to the city, the streets and the picture. Compiles nothing. */
function setPicture() { const w = G.world; if (!w) return; if (w.quality !== qualityOf()) w.setQuality(qualityOf()); if (w.options) w.options.dynamicRes = false; w.setSize(innerWidth, innerHeight, pixelRatio()); G.sim?.setLoad?.(isAuto() ? loadOf(auto.level) : 1); G.wake = performance.now(); }
function govern(gap, cpu) {
  const ms = gpu.x ? gpu.read() : (m => (m == null ? null : m * 0.7))(fences.take()); // without a timer: from handing a frame over to its end, which includes some waiting
  if (fences.lost !== (G.lostWas || 0)) { G.lostWas = fences.lost; gap = Math.max(gap, STALL); } // a frame that took the chip more than a second is a stall, although our own code went on
  if (G.overlay || G.hold || G.blur || rig.busy || document.hidden) { auto.hold(1); setPressure(0); return; }
  const n = auto.stalls; setPressure(clamp((gap / auto.wantOf(auto.now) - 1.15) * 0.8, 0, 1)); const moved = auto.frame(gap, cpu, ms, Math.abs(S().player.speed || 0) < 2 && !S().wanted.stars);
  if (auto.stalls > n) { health.stall(); perf.stalls.push([Math.round(performance.now()), Math.round(gap)]); if (perf.stalls.length > 20) perf.stalls.shift(); }
  if (moved && isAuto()) setPicture(); if (isAuto() && !G.thin && loadOf(auto.level) < 1 && auto.since > 15) { G.thin = 1; hud.toast('To keep up on this computer, the streets have fewer cars and people.', 5000); } if (auto.hopeless && !settings.slowOk && !G.simple) { if (isAuto()) tooSlow(); else { auto.slow = 0; setSetting('quality', 'auto'); hud.toast('That quality was too heavy here. It is automatic again.', 5000); } }
}
/** Even the lowest rung is too slow: nothing more is drawn or computed until the player decides. */
function tooSlow() {
  G.halt = true; save(); phone.show(false); if (crd) crd.hidden = true; input.release(); input.unlock(); input.enabled = false; radio.play(false); audio.setDuck(0); fences.clear(); health.stall();
  slowBox.fail('The street is too heavy for this computer', 'Drawing was stopped so that your computer stays usable. The simplest picture is small, without reflections and fine shadows, at 20 frames a second.', [['Simplest picture', () => { slowBox.show(false); setSetting('slowOk', true); G.simple = true; auto.to(0); auto.max = 0; auto.slow = 0; setPicture(); G.halt = false; audio.setDuck(1); auto.hold(2); input.enabled = !G.overlay; G.acc = 0; canvas.focus({ preventScroll: true }); }], AT ? ['Back to map', () => toMap()] : ['Reload', () => location.reload()]]);
}
/** Draws our own street a few times, small, for at most 300 ms, and sets the first rung from it. Before the city is drawn, with shaders already compiled. */
async function measure(w) {
  if (G.measured || software || !w?.mats?.g) return; G.measured = true; let t; try { t = probeScene(renderer, w.mats); const r = await probe(renderer.getContext(), (a, b) => t.draw(a, b)); if (r.per < 0 && !r.aborted) return; stats.probe = r; health.probed(r); const l = startOf({ probe: r, saved: before.saved, trouble: before.trouble, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, max: auto.max }); if (!G.simple) auto.level = l; stats.start = auto.level; setPicture(); } catch (e) { console.warn('machine test', e); } finally { t?.free(); }
}
async function boot() {
  audio.prepare();
  if (AT) return bootLive();
  let p = 0; const mark = (k, w, t) => { stats.boot[k] = Math.round(performance.now() - T0); p += w; title.progress(p, t); };
  await loadFonts(); document.body.classList.add('fonts'); mark('fonts', 0.07, 'Unrolling the map');
  if (!renderer) { title.fail('This game needs WebGL 2. Turn on hardware acceleration in your browser, or try another browser.'); return; }
  resize();
  const mapReady = initMap().then(() => mark('map', 0.1, 'Paving the streets')), roads = loadRoads().then(r => { G.roads = r; mark('roads', 0.23, 'Raising the skyline'); return r; });
  const [{ createWorld }, { createSim }] = await Promise.all([import('./world/world.js'), import('./sim/index.js')]); mark('code', 0.1);
  G.createSim = createSim; const r = await roads;
  G.world = await createWorld({ renderer, scene, camera, quality: qualityOf() }); mark('world', 0.2, 'Filling the bay');
  resize(); await G.world.warm?.(); await measure(G.world); makeSim(null); G.unused = true; mark('sim', 0.1, 'Opening the causeways');
  G.mode = 'title'; requestAnimationFrame(tick);
  let gp = 0; await Promise.all([mapReady, G.world.whenReady(S().player.x, S().player.z, NEAR, f => { const d = clamp(f, 0, 1) * 0.2 - gp; if (d > 0) { gp += d; mark('ground', d, 'Raising Brickell'); } })]);
  nav.R = r; getPlaces().then(a => { G.places = a.filter(q => !/city|town|state|county/.test(q.kind)); });
  title.ready(); stats.boot.ready = Math.round(performance.now() - T0);
}
function makeSim(save) {
  const w = G.world; G.sim = createSimSafe(w); if (save) try { if (!G.sim.restore(save)) hud.toast('That save could not be read. Starting a new game.'); } catch (e) { console.warn('restore', e); }
  G.sim.step(STEP, {}); // the first step fills the streets and is slow, so it belongs to loading
  G.view = interp.view(S(), 1); G.bot = new Bot(G.sim); listen(G.sim); rig.snap(S().player); G.acc = 0; G.done = false;
}
// Control is handed over only when everything within NEAR metres is drawn and solid. A new spot is covered by a veil until then.
const NEAR = 160;
async function arrive(x, z) {
  const id = G.arriving = (G.arriving || 0) + 1; G.hold = true; fade.style.transition = ''; fade.style.opacity = 1; G.fadeV = null; veil.hidden = false; veilBar.style.transform = 'scaleX(0)';
  await G.world.whenReady(x, z, NEAR, f => { veilBar.style.transform = `scaleX(${clamp(f, 0, 1)})`; }); if (id !== G.arriving) return;
  rig.snap(S().player); await presented(); if (id !== G.arriving) return;
  veil.hidden = true; G.hold = false; G.acc = 0; fade.style.transition = 'opacity .45s'; fade.style.opacity = 0; setTimeout(() => { fade.style.transition = ''; }, 460);
}
/** Resolves when a frame with everything near at full strength has left the graphics chip. Cells fade in per drawn frame, so few frames would show a city of glass. */
async function presented() {
  const w = G.world, gl = renderer.getContext(); for (const c of w.cells.values()) if (c.state === 'live' && !c.dying) c.fade = 1;
  const drawn = () => new Promise(q => { G.drawn = 0; const f = () => (G.drawn > 0 || w !== G.world ? q() : setTimeout(f, 8)); f(); });
  for (let i = 0; i < 2; i++) { await drawn(); if (w !== G.world) return; const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (s) { await new Promise(q => { const t = performance.now(), f = () => { const r = gl.getSyncParameter(s, gl.SYNC_STATUS); r === gl.SIGNALED || gl.isContextLost() || performance.now() - t > 6000 ? q() : setTimeout(f, 8); }; f(); }); gl.deleteSync(s); } }
  await new Promise(q => requestAnimationFrame(() => requestAnimationFrame(q)));
}
const veilBar = h('i'), veil = h('div', { class: 'veil', hidden: true, role: 'status' }, h('b', {}, 'Getting the street ready'), h('span', {}, veilBar)); fade.after(veil);
const createSimSafe = w => G.createSim({ graph: G.roads.graph, colliders: w.colliders, water: w.water, ground: w.ground, seed: 7, difficulty: settings.difficulty, start: 'marisol', solo: SOLO });

const makeSave = () => ({ v: 1, sim: G.sim.serialize(), way: nav.way, tips: [...G.tips], msgs: phone.msgs.slice(-20) });
function save() { if (G.mode !== 'play') return false; if (AT) { G.saveAt = performance.now(); return S().player.mode === 'dead' || S().player.mode === 'busted' ? false : writeFree(pack(G.sim)); } const m = S().player.mode; if (m === 'dead' || m === 'busted') return false; G.saveAt = performance.now(); return writeSave(makeSave()); }

function start(fresh) {
  audio.start(); const s = fresh ? null : readSave(); if (!(G.unused && !s?.sim)) makeSim(s?.sim || null); else G.sim.setDifficulty(settings.difficulty); G.unused = false; G.tips = new Set(s?.tips || []); phone.msgs = s?.msgs || []; phone.unread = 0; phone.ledger = []; nav.setTarget(null); nav.setWaypoint(s?.way || null);
  title.show(false); panel.hide(); hud.el.hidden = false; hud.clearSay(); hud.toasts.length = 0; hud.cashShown = null; hud.result(null); G.overlay = null; G.mode = 'play'; G.playT = 0; G.saveAt = performance.now(); input.enabled = true; input.edges.clear(); touch.hide(false); hud.resize(); canvas.focus({ preventScroll: true });
  if (touchy || settings.touch === 'on') { touch.enable(settings.touch !== 'off'); if (touch.on) input.device = 'touch'; }
  arrive(S().player.x, S().player.z);
  if (!touchy) input.lock();
}
function toTitle() { if (AT) return toMap(); save(); G.mode = 'title'; overlay(null); hud.el.hidden = true; touch.hide(true); input.enabled = false; input.unlock(); radio.play(false); phone.show(false); fade.style.opacity = 0; title.ready(); title.show(true); }

// ------------------------------------------------------------------ free roam: anywhere on earth, on live tiles
const lostBox = new Drop(ui), netBox = new Drop(ui), slowBox = new Drop(ui); for (const b of [lostBox, netBox, slowBox]) b.el.setAttribute('role', 'alert');
const drop = new Drop(ui), mapLink = document.getElementById('map-link');
/** Credits for everything the picture is made of right now (live/credits.js). On the map, in the pause menu, and for a few seconds after arriving. */
function credit(short) { const w = G.world, l = w && here(), m = w?.measured?.stats, q = w?.shapes?.stats, L = w && G.credits ? G.credits({ photos: m?.source, scans: q?.source, measured: q?.on, fronts: !!w.facades?.drawn, air: w.aerial?.stats.source, lon: l.lon, lat: l.lat }) : LIVE_CREDIT; return [...L, CAR].map(c => (short && c[2] ? [c[2], c[1]] : c)).flatMap(([t, u], i) => [i ? ', ' : '', u ? h('a', { href: u, target: '_blank', rel: 'noopener' }, t) : t]); }
const crd = AT && h('p', { class: 'arrcredit', hidden: true }); if (crd) ui.append(crd);
/** Shown for 10 s of play after arriving, and again when a new source comes in while driving. */
function showCredit() { if (!crd || G.hold) return; const n = credit(true), k = n.map(x => x.textContent ?? x).join(''); if (k === G.creditKey) return; G.creditKey = k; crd.replaceChildren(...n); crd.hidden = false; ui.classList.add('credits'); ui.style.setProperty('--cr', crd.offsetHeight + 'px'); clearTimeout(G.creditT); G.creditT = setTimeout(() => { crd.hidden = true; ui.classList.remove('credits'); }, 10000); }
const here = () => { const p = S()?.player, l = p ? fromLocal(p.x, -p.z) : [AT.lon, AT.lat]; return { lon: l[0], lat: l[1], heading: p ? p.heading : AT.heading }; };
const backHref = () => { const l = here(); return mapHref(mapLink?.getAttribute('href') || '../maps/index.html', l.lon, l.lat, l.heading); };
function toMap() { save(); location.assign(backHref()); }
async function bootLive() {
  title.show(false); await loadFonts(); document.body.classList.add('fonts', 'roam'); document.title = 'Free roam'; drop.show(true); if (!renderer) return drop.fail('This game needs WebGL 2', 'Turn on hardware acceleration in your browser, or try another browser.', [['Back to map', backHref()]]);
  addEventListener('keydown', () => audio.start(), { once: true }); resize(); requestAnimationFrame(tick); await enter(AT, readFree());
}
const TJ = (() => { try { const u = new URLSearchParams(location.search).get('tilejson'), v = u && new URL(u, location.href); return v && v.origin === location.origin ? v.href : undefined; } catch { return undefined; } })(); // tests only: tiles from this same server
/** Builds the city around a point and puts the player behind the wheel. Used at the start, on retry and when the frame moves. */
async function enter(at, own, heat = false) {
  const breathe = async () => { await new Promise(q => setTimeout(q)); if (id !== G.entering) throw new Error('replaced'); }, id = G.entering = (G.entering || 0) + 1, t0 = performance.now(), mark = k => { stats.boot[k] = Math.round(performance.now() - t0); }; let ok = true; G.mode = 'drop'; G.hold = true; drop.v = 0; drop.progress(0.04, 'Finding the street', '');
  try {
    G.routes?.close(); G.world?.dispose(); G.world = G.sim = null; const origin = frameOf(at.lon, at.lat); setOrigin(...origin); openLimits();
    const live = await openLive({ url: TJ }).catch(e => { throw Object.assign(e, { code: 'TILES' }); }); mark('tilejson'); drop.progress(0.1); const cfg = { live: { tpl: live.tpl, minz: live.minz, maxz: live.maxz }, origin };
    const [x, n] = toLocal(at.lon, at.lat), z = -n; const [{ createWorld }, { createSim }, { growGraph }] = await Promise.all([import('./world/world.js'), import('./sim/index.js'), import('./live/graph.js')]); G.createSim = createSim; mark('code');
    const m = initMap(cfg), [net, w] = await Promise.all([
      growGraph({ lon: at.lon, lat: at.lat, radius: 1500, live: cfg.live, worker: () => spawn(new URL('./live/graph-worker.js', import.meta.url)) }).then(g => { if (!(g.graph.edgeCount > 0)) throw Object.assign(new Error('no roads'), { code: 'NO_ROADS' }); mark('roads'); drop.progress(0.3, undefined, 'Laying out the roads'); return g; }, e => { throw e.code === 'NO_ROADS' ? e : Object.assign(e, { code: e.code || 'TILES' }); }),
      createWorld({ renderer, scene: new THREE.Scene(), camera, quality: qualityOf(), live: { origin, ...cfg.live } }).then(v => { mark('world'); return v; }), m]);
    G.net = net; G.world = w; G.creditKey = ''; if (w.facades) w.facades.onbad = () => hud.toast('The street photo key was not accepted. Check it under Settings, Display.', 6000); if (!G.credits) import('./live/credits.js').then(m => { G.credits = m.sourceCredits; }, e => console.warn('credits', e)); G.routes = nav.R = liveRoutes(cfg); await breathe(); resize(); await breathe();
    G.sim = createSim({ graph: net.graph, colliders: w.colliders, water: w.water, ground: w.ground, seed: 7, difficulty: settings.difficulty, start: 'marisol', story: false, live: true, solo: SOLO, month: new Date().getMonth(), at: { x, z, heading: at.heading } });
    G.sim.stalls = (x, z, r) => G.world?.stallsNear?.(x, z, r) ?? []; // parking spaces, for parked cars in lots
    await breathe(); const p = S().player; if (Math.hypot(p.x - x, p.z - z) > 2200) throw Object.assign(new Error('no road near'), { code: 'NO_ROADS' });
    G.sim.setTime(10 * 3600); unpack(G.sim, own, { heat }); mark('sim'); G.view = interp.view(S(), 1); G.bot = new Bot(G.sim); listen(G.sim); G.acc = 0; places(true); G.anyLive = false; G.drawn = null; w.options.cheap = true; G.warm = false; await breathe(); const ww = w.warm ? w.warm().then(o => { stats.boot.warm = Math.round(o.ms); }).catch(e => console.warn('warm', e)) : Promise.resolve(), warmed = ww.then(() => (id === G.entering ? measure(w) : 0)).then(() => { if (id === G.entering) G.warm = true; });
    await breathe(); drop.progress(0.4, street(p) || 'Free roam', 'Raising the buildings'); nav.setTarget(null); nav.setWaypoint(at.way || (at.to ? (([e, no]) => ({ x: e, z: -no }))(toLocal(at.to.lon, at.to.lat)) : null));
    hud.clearSay(); hud.toasts.length = 0; hud.cashShown = null; hud.result(null); G.overlay = null; G.mode = 'play'; G.playT = 0; G.saveAt = performance.now(); hud.el.hidden = true; fade.style.transition = ''; fade.style.opacity = 0; G.fadeV = 0;
    rig.dropFrom(p, 330, () => { hud.toast(street(S().player) || 'You are on the road.', 2200); });
    let best = 0; const t1 = performance.now(), slow = setInterval(() => { if (id !== G.entering) return clearInterval(slow); if (w.stats.tileError) drop.progress(0, undefined, 'The street map is not answering. Trying again.'); else if (performance.now() - t1 > 12000) drop.progress(0, undefined, 'Still raising the buildings. This takes longer on slow graphics.'); }, 1000); await breathe(); build(id, p);
    try { await w.whenReady(p.x, p.z, NEAR, f => { if (f > best) best = f; drop.progress(0.4 + 0.6 * f); }); await warmed; } finally { clearInterval(slow); } if (id !== G.entering) return;
    await breathe(); G.sim.step(STEP, {}); G.view = interp.view(S(), 1); mark('ready'); await breathe(); w.options.cheap = false; await presented(id);
    drop.show(false); input.enabled = true; input.edges.clear(); hud.el.hidden = false; touch.hide(false); hud.resize(); canvas.focus({ preventScroll: true }); if (touchy || settings.touch === 'on') { touch.enable(settings.touch !== 'off'); if (touch.on) input.device = 'touch'; } rig.release(); G.hold = false; G.acc = 0; w.facades?.setToken(settings.photoKey); /* only now: the first street comes first */ auto.hold(2); G.sim.setLoad?.(isAuto() ? loadOf(auto.level) : 1); if (before.trouble && !G.told) { G.told = 1; hud.toast('Last time the picture got stuck, so it starts simple and grows only while it runs well.', 6000); } if (w.facades && !settings.photoKey && !settings.keyAsked) { setSetting('keyAsked', true); hud.toast('For real windows and shopfronts, add a street photo key: pause menu, Display.', 6000); } /* said once; the game never waits for it */ stats.boot.ready ??= Math.round(performance.now() - T0);
  } catch (e) { ok = false; if (id !== G.entering) return; console.warn('free roam', e); G.mode = 'failed'; const [a, b] = explain(e); drop.fail(a, b, [e.code !== 'NO_ROADS' && !e.blocked && ['Try again', () => enter(at, own, heat)], G.prev && ['Back to where I was', () => { const q = G.prev; G.prev = null; enter(q, own, true); }], ['Back to map', backHref()]].filter(Boolean)); }
  return ok;
}
/** While the city is built, building does not wait for drawing: cells are finished on a timer, and a slow graphics chip gets a new picture only now and then. */
function build(id, p) {
  let t = performance.now(); const w = G.world, f = { x: p.x, z: p.z, y: p.y, vx: 0, vz: 0 }, go = () => { if (id !== G.entering || !G.hold || w !== G.world) return; const n = performance.now(), dt = Math.min(0.1, (n - t) / 1000); t = n; try { w.update(dt, f, G.view); if (!G.anyLive) for (const c of w.cells.values()) if (c.state === 'live') { G.anyLive = true; break; } } catch (e) { console.error(e); } setTimeout(go, 6); }; go();
}
const hang = { at: 0, gap: 0, was: 0 };
function mayDraw() { const n = performance.now(); if (hang.was) { hang.gap = n - hang.was; hang.was = 0; } if (G.drawn === 0) { hang.was = n; return true; } if (software || !G.anyLive || !G.warm || !fences.ready()) return false; if (hang.gap > 45 && n - hang.at < Math.min(6000, hang.gap * 4)) return false; hang.at = hang.was = n; return true; }
const street = p => { try { const s = G.sim.phone.street(p.x, p.z); return /^(a side street|the waterfront)$/.test(s) ? '' : s; } catch { return ''; } };
function places(now) { const l = here(), q = G.placeAt; if (!now && q && Math.hypot(q.x - S().player.x, q.z - S().player.z) < 900) return; G.placeAt = { x: S().player.x, z: S().player.z }; const w = G.world; around(l.lon, l.lat).then(a => { if (w === G.world) G.places = a.hoods.filter(o => !/city|town/.test(o.kind)).concat(a.hoods.filter(o => /city|town|village/.test(o.kind)).map(o => ({ ...o, far: 1 }))); }, () => { G.placeAt = q || null; }); }
/** About once a second: more roads ahead, new neighbourhood names, and a new frame when the old one is too far away. */
function liveStep(p) {
  if (Math.abs(S().t - (G.liveT ?? -9)) < 1) return; G.liveT = S().t; G.net.follow(G.sim)?.then?.(c => { if (c) map.dirty = true; }, () => {}); places(false); showCredit();
  const te = G.world.stats.tileError; if (te && !G.tileWarn) hud.toast('The street map stopped answering. New streets will appear when it is back.', 5000); G.tileWarn = !!te;
  const far = Math.hypot(p.x, p.z), calm = !S().mission && p.mode !== 'dead' && p.mode !== 'busted'; if (far > REFRAME && (calm && !S().wanted.stars || far > REFRAME * 1.5) && calm && !G.moving) reframe();
}
/** The ground here cannot be fetched: the sim waits for it, so its clock cannot tell. Runs on real time, drawn above the fade; goes away when the street arrives. */
function offline() {
  const w = G.world, p = S().player, n = performance.now(), bad = w.stats.tileError && !G.moving && !G.overlay && !rig.move?.drop && (!veil.hidden || !w.ground.ready(p.x, p.z));
  if (!bad) { G.badAt = 0; if (G.offline) { G.offline = false; netBox.show(false); input.enabled = !G.overlay; } return; }
  G.badAt ||= n; if (G.offline || n - G.badAt < 800) return; G.offline = true; phone.show(false); input.release(); input.unlock(); input.enabled = false;
  netBox.fail('The street map does not answer', 'The street ahead could not be loaded. The game waits here and goes on by itself when the map is back.', [['Try again', () => { G.offline = false; netBox.show(false); G.arriving = (G.arriving || 0) + 1; veil.hidden = true; reframe(); }], ['Back to map', () => toMap()]]);
}
async function reframe() {
  G.moving = true; const l = here(), w = nav.way && fromLocal(nav.way.x, -nav.way.z), own = pack(G.sim); writeFree(own); fade.style.transition = 'opacity .5s'; fade.style.opacity = 1; await new Promise(r => setTimeout(r, 520));
  phone.show(false); overlay(null); input.enabled = false; G.lost = renderer.getContext().isContextLost(); /* after a lost context nothing of the old scene may be drawn */ await enter({ ...l, to: w && { lon: w[0], lat: w[1] } }, own, true); G.moving = false;
}
/** From the in-game map to the waypoint, however far: the city there is built and the car comes along. */
async function travel() {
  const w = nav.way; if (!w || G.moving) return; if (S().wanted.stars) return; if (S().mission) G.sim.abortMission(); // the map's button says so
  G.moving = true; const l = fromLocal(w.x, -w.z), own = pack(G.sim); G.prev = here(); writeFree(own); overlay(null); input.enabled = false; phone.show(false); nav.setWaypoint(null); fade.style.transition = 'opacity .4s'; fade.style.opacity = 1; await new Promise(r => setTimeout(r, 420));
  if (await enter({ lon: l[0], lat: l[1], heading: 0, to: { lon: l[0], lat: l[1] } }, own, true)) { G.prev = null; try { history.replaceState(null, '', `?at=${l[0].toFixed(6)},${l[1].toFixed(6)},0&from=map`); } catch {} } G.moving = false;
}
function openPanel(tab) { title.show(G.mode !== 'title' ? false : false); panel.show(tab); }
function closePanel() { panel.hide(); if (G.mode === 'title') { title.show(true); title.ready(); } }

// ------------------------------------------------------------------ overlays: pause | map | photo
function overlay(name) {
  if (G.mode !== 'play' && name) return; if (name === G.overlay) name = null; const was = G.overlay; G.overlay = name;
  panel.hide(); if (map.open) map.show(false); if (shop.open) shop.show(false); if (was === 'photo') photoUi.hidden = true;
  if (wheel.isOpen) wheel.close();
  if (name) { input.release(); input.unlock(); input.enabled = false; phone.show(false); } else { input.enabled = G.mode === 'play'; if (was && G.mode === 'play') { canvas.focus({ preventScroll: true }); if (input.device === 'keys' && was !== 'photo') input.lock(); } }
  if (name === 'pause') { save(); panel.show(); } if (name === 'map') map.show(true); if (name === 'shop') shop.show(true); if (name === 'photo') photoUi.hidden = false;
  hud.el.classList.toggle('off', !!name); touch.hide(!!name || G.mode !== 'play'); audio.setDuck(name ? 0.15 : 1);
  if (name) audio.uiSound('ok'); else if (was) audio.uiSound('back');
}
const paused = () => G.mode !== 'play' || !!G.overlay || document.hidden;

// photo mode: the world stands still, the camera orbits
const PH = { yaw: 0, pitch: 0.15, dist: 5, fov: 50 }, fovI = h('input', { type: 'range', min: 16, max: 90, value: 50, 'aria-label': 'Zoom', oninput: e => { PH.fov = 106 - e.target.value; } }), distI = h('input', { type: 'range', min: 1.5, max: 40, step: 0.1, value: 5, 'aria-label': 'Distance', oninput: e => { PH.dist = +e.target.value; } });
const photoUi = h('div', { class: 'photo', hidden: true }, h('div', { class: 'tools' }, h('label', {}, 'Zoom', fovI), h('label', {}, 'Distance', distI), h('button', { class: 'btn main', onclick: () => shoot() }, 'Take photo'), h('button', { class: 'btn', onclick: () => overlay(null) }, 'Done'))); ui.append(photoUi);
function photo() { overlay('photo'); if (G.overlay !== 'photo') return; PH.yaw = rig.yawNow || 0; PH.pitch = 0.12; }
{ let pt = null; canvas.addEventListener('pointerdown', e => { if (G.overlay === 'photo') { pt = [e.clientX, e.clientY]; } }); addEventListener('pointermove', e => { if (pt && G.overlay === 'photo') { PH.yaw += (e.clientX - pt[0]) * 0.006; PH.pitch = clamp(PH.pitch + (e.clientY - pt[1]) * 0.005, -0.3, 1.3); pt = [e.clientX, e.clientY]; } }); addEventListener('pointerup', () => { pt = null; }); }
function shoot() {
  G.world.render(); const w = 640, k = Math.min(1, w / canvas.width), c = h('canvas', { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) }); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); audio.uiSound('shutter');
  phone.shots.push({ url: c.toDataURL('image/jpeg', 0.85), posted: true, likes: Math.round(20 + Math.random() * 400 + S().wanted.stars * 900) }); if (phone.shots.length > 8) phone.shots.shift(); hud.toast('Photo posted to Pelican.'); fade.style.transition = 'opacity .25s'; fade.style.opacity = 0.5; setTimeout(() => { fade.style.opacity = 0; setTimeout(() => { fade.style.transition = ''; }, 260); }, 60);
}
function taxi() {
  const d = nav.dest, p = S().player; if (!d) return hud.toast('Set a waypoint first. The cab goes there.'); if (S().wanted.stars) return hud.toast('No driver takes you while the police are after you.');
  const far = dist(d, p); if (far < 80) return hud.toast('You are almost there. Walk.');
  const k = AT && G.sim.places.kerb(d.x, d.z, 6, 400), s = !AT && G.roads.snap(fromLocal(d.x, -d.z), { maxDist: 400 }); let x = k ? k.x : d.x, z = k ? k.z : d.z, head = k ? k.rh : 0; if (AT && !k) return hud.toast('No cab goes there. The place is outside the loaded streets.'); if (s) { const [e, n] = toLocal(...s.lonlat); head = s.bearing * Math.PI / 180; x = e + Math.cos(head) * 9; z = -n + Math.sin(head) * 9; }
  fade.style.transition = 'opacity .5s'; fade.style.opacity = 1; G.hold = true; setTimeout(async () => { G.sim.teleport(x, z, head); arrive(x, z); }, 520);
}

// ------------------------------------------------------------------ input events
input.on('pause', () => { if (G.mode === 'title') { if (panel.open) closePanel(); return; } if (phone.open) return phone.show(false); overlay(G.overlay ? null : 'pause'); });
input.on('unlock', () => { if (G.mode === 'play' && !G.overlay && !phone.open && !wheel.isOpen) overlay('pause'); });
input.on('map', () => { if (G.mode === 'play' && (!G.overlay || G.overlay === 'map')) overlay('map'); });
input.on('phone', () => { if (SOLO || G.mode !== 'play' || G.overlay) return; const on = !phone.open; phone.show(on); if (on) input.unlock(); else { canvas.focus({ preventScroll: true }); if (input.device === 'keys') input.lock(); } audio.uiSound(on ? 'ok' : 'back'); });
input.on('camera', () => { if (G.mode === 'play' && S().player.mode === 'car') hud.toast({ chase: 'Chase camera', far: 'Far camera', bonnet: 'Bonnet camera', cinematic: 'Cinematic camera' }[rig.cycle()], 1200); });
input.on('radio', () => { if (G.mode !== 'play') return; if (S().player.mode !== 'car' && !radio.on) return; audio.start(); if (!radio.on) { G.radioOff = false; radio.play(true); radioToast(); return; } const s = radio.next(); G.radioOff = !s; if (!s) { radio.play(false); radio.station = 0; hud.toast('Radio off', 1500); } else radioToast(); });
radio.changed = () => {}; const radioToast = () => { const i = radio.info; if (i) hud.toast(`${i.name}: ${i.title}, ${i.by}`, 2600); };
const ICON = { melee: 'fist', pistol: 'pistol', smg: 'smg', shotgun: 'shotgun', rifle: 'rifle' }, iconOf = w => (w ? (w.kind === 'melee' ? (/bat/i.test(w.id) ? 'bat' : /knife|machete/i.test(w.id) ? 'knife' : 'fist') : ICON[w.kind] || 'pistol') : 'fist');
input.on('wheel', on => {
  if (SOLO) return;
  if (G.mode !== 'play' || G.overlay) return; const p = S().player;
  if (on) { if (p.mode === 'dead' || p.mode === 'busted') return; G.wheelT = performance.now(); wheel.open(p.weapons.map(w => ({ name: w.name, icon: iconOf(w), ammo: w.magSize ? `${w.mag} / ${w.ammo}` : '', note: w.magSize ? `${w.mag} loaded, ${w.ammo} spare` : 'Close range', none: w.magSize && !w.mag && !w.ammo })), p.slot); if (input.device === 'touch') wheel.tapped = () => pickWheel(); else wheel.tapped = null; }
  else if (wheel.isOpen && input.device !== 'touch') pickWheel();
});
function pickWheel() { const tap = performance.now() - G.wheelT < 170; wheel.close(); if (tap && input.device !== 'touch') { const p = S().player, m = p.weapons.findIndex(w => w.kind === 'melee'); G.slot = p.slot === m ? (G.lastSlot ?? p.weapons.findIndex(w => w.kind !== 'melee')) : (G.lastSlot = p.slot, m); if (G.slot < 0) G.slot = null; } else G.slot = wheel.sel; input.look.x = input.look.y = 0; }
wheel.onmove = () => audio.uiSound('move');
input.on('wheelAim', v => { if (Math.hypot(v.x, v.y) > 0.5) wheel.aim(v.x, v.y); });
input.on('digit', n => { if (SOLO) return; if (wheel.isOpen) wheel.pick(n - 1); else if (G.mode === 'play' && S().player.weapons[n - 1]) G.slot = n - 1; });
const focusables = () => [...(shop.open ? shop.el : panel.open ? panel.el : title.el).querySelectorAll('button:not(:disabled),select,input')].filter(e => e.offsetParent);
input.on('padA', () => { if (panel.open || shop.open || G.mode === 'title' || phone.open) document.activeElement?.click?.(); }); input.on('padB', () => { if (phone.open) phone.show(false); else if (G.overlay) overlay(null); else if (G.mode === 'title' && panel.open) closePanel(); });
document.addEventListener('visibilitychange', () => { last = drawnAt = 0; auto.hold(1); if (document.hidden) health.close(auto.held); else health.again(); if (document.hidden) { input.release(); if (G.mode === 'play' && !G.overlay) overlay('pause'); audio.suspend(true); } else audio.suspend(false); });
addEventListener('pagehide', () => { save(); health.close(auto.held); }); addEventListener('pageshow', e => { if (e.persisted) health.again(); });
// Another window has the keys: a few pictures a second are enough. Only after this page has had them, since a page inside a frame may never be told.
addEventListener('blur', () => { G.blur = true; }); for (const k of ['focus', 'pointerdown', 'keydown']) addEventListener(k, () => { G.blur = false; G.wake = performance.now(); }, true); for (const k of ['pointermove', 'input', 'click', 'wheel']) addEventListener(k, () => { G.wake = performance.now(); }, { capture: true, passive: true });
canvas.addEventListener('pointerdown', () => { audio.start(); if (G.mode === 'play' && phone.open && input.device === 'keys') phone.show(false); });
// Nothing is drawn while the context is gone, notices included, so this one is a panel of its own.
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault(); const kept = G.mode === 'play' && save(); G.lost = true; input.release(); input.unlock(); input.enabled = false; radio.play(false);
  lostBox.fail('The graphics stopped', `The graphics driver was reset. ${kept ? 'Your game is saved. ' : ''}If the picture does not come back by itself, reload the page.`, [['Reload', () => location.reload()], AT && ['Back to map', backHref()]].filter(Boolean));
});
// A new context is empty and the old scene stays black in it (measured), so free roam builds the place again, with the car, money and stars. Elsewhere, or while loading, the panel stays: Reload.
canvas.addEventListener('webglcontextrestored', () => { if (!AT || G.mode !== 'play' || G.moving) return; lostBox.show(false); G.offline = false; netBox.show(false); G.arriving = (G.arriving || 0) + 1; veil.hidden = true; reframe(); });
ui.addEventListener('click', e => { if (e.target.closest?.('button')) audio.start(); });

function resize() { const d = pixelRatio(); if (G.world?.options) G.world.options.dynamicRes = false; G.wake = performance.now(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (G.world?.setSize) G.world.setSize(innerWidth, innerHeight, d); else if (renderer) { renderer.setPixelRatio(d); renderer.setSize(innerWidth, innerHeight, false); } hud.resize(); map.dirty = true; }
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 120));
onSetting((k, v) => { if (k === 'resScale') resize(); if (k === 'quality') { G.simple = false; auto.max = TOP; auto.hold(1); setPicture(); } if (k === 'frameRate') auto.hold(1); if (k === 'difficulty') G.sim?.setDifficulty?.(v); if (k === 'reducedMotion') document.body.classList.toggle('reduced', v); if (k === 'touch') { touch.enable(v === 'on' || (v === 'auto' && touchy)); hud.resize(); } });
onSetting((k, v) => { if (k === 'photoKey') G.world?.facades?.setToken(v); }); document.body.classList.toggle('reduced', settings.reducedMotion); document.body.classList.toggle('solo', SOLO); touch.onchange = () => hud.resize();

// ------------------------------------------------------------------ what the interface needs to know
const BL = { event: ['flag', 'mission', 'Happening now'], mission: ['flag', 'mission', 'Jobs'], job: ['jobs', 'mission', 'Jobs'], race: ['flag', 'friend', 'Races'], gun: ['pistol', 'shop', 'Weapons'], clothes: ['shirt', 'shop', 'Clothes'], respray: ['spray', 'spray', 'Respray'], store: ['cart', 'shop', 'Corner stores'], safehouse: ['house', 'home', 'Safehouses'], hospital: ['heart', 'home', 'Hospitals'], police: ['cctv', 'enemy', 'Police stations'], collectible: ['star', 'shop', 'Found items'], partner: ['person', 'friend', 'Partner'], target: ['flag', 'target', 'Objective'] };
function blips(full) {
  if (SOLO) { const p = S().player, c = G.sim.playerVehicle || G.sim.lastCar, o = nav.way ? [{ x: nav.way.x, z: nav.way.z, icon: 'pin', kind: 'way', group: 'Waypoint', label: 'Waypoint', pin: true, big: true }] : []; if (p.vehicle == null && c && !c._gone) o.push({ x: c.x, z: c.z, icon: 'car', kind: 'car', group: 'Your car', label: 'Your car', pin: full }); return o; }
  const s = S(), out = []; if (!s) return out;
  for (const b of s.blips || []) { const d = BL[b.kind] || BL.mission; if (!full && b.kind === 'collectible' && dist(b, s.player) > 250) continue; out.push({ x: b.x, z: b.z, icon: d[0], kind: d[1], group: d[2], label: b.name, pin: b.kind === 'target', big: b.kind === 'target' || b.kind === 'mission' }); }
  const m = s.mission; if (m?.target && m.state === 'active' && !(s.blips || []).some(b => b.kind === 'target')) out.push({ x: m.target.x, z: m.target.z, icon: 'flag', kind: 'target', group: 'Objective', label: m.name, pin: true, big: true });
  if (nav.way && !full) out.push({ x: nav.way.x, z: nav.way.z, icon: 'pin', kind: 'way', group: 'Waypoint', pin: true, big: true });
  if (s.player.vehicle == null) { const g = G.sim.garage, c = [g?.cars[g.now]?.v, s.vehicles.find(v => v._target), G.sim.lastCar].find(v => v && !v._gone && !v.wreck && v.driver == null && dist(v, s.player) > 4 && dist(v, s.player) < 1500); if (c) out.push({ x: c.x, z: c.z, icon: 'car', kind: 'car', group: 'Your car', label: 'Your car', pin: full }); }
  const o = s.protagonists.find(q => q !== s.player); if (o && o.ai !== 'away' && !(s.blips || []).some(b => b.kind === 'partner') && dist(o, s.player) > 6) out.push({ x: o.x, z: o.z, icon: 'person', kind: 'friend', group: 'Partner', label: o.name, pin: full });
  return out;
}
const WST = { grey: ['called', 'Police called. They have no description.'], unknown: ['unknown', 'They see a suspect, not you by name.'], identified: ['seen', 'They see you.'], search: ['search', 'They lost you. Stay out of sight.'], heat: ['zoneknown', 'This area knows you. Leave, or change your look.'], heatHollow: ['zone', 'This area is on alert. You look different now.'] };
let place = {}, placeT = 0;
function where(p, dt) {
  if ((placeT -= dt) > 0) return place; placeT = 0.35; let st = ''; if (AT) st = street(p); else try { const s = G.roads.snap(fromLocal(p.x, -p.z), { maxDist: 60 }); st = s?.name || ''; } catch {}
  let b = 2600, n = ''; for (const q of G.places) { const d = Math.hypot(q.e - p.x, -q.n - p.z) + (q.far ? 1500 : 0); if (d < b) { b = d; n = q.name; } } place = { st: st || place.st && dist(p, place.p) < 90 && place.st || '', hd: n, p: { x: p.x, z: p.z } }; return place;
}
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function model(v, dt) {
  const s = S(), p = v.player, w = s.wanted, car = p.vehicle != null ? v.vehicles.find(c => c.id === p.vehicle) : null, wp = p.weapons[p.slot], st = WST[w.state] || ['none', ''], pl = where(p, dt), m = s.mission, inCar = !!car, vis = hud.e;
  G.car = car; const escaping = w.state === 'search' && w.timer != null && w.timerMax;
  return {
    health: p.health / (p.maxHealth || 100), armor: (p.armor || 0) / 100, money: p.money, weapon: wp && { name: wp.kind === 'melee' && !/bat|knife/i.test(wp.id) ? 'Hands' : wp.name, icon: iconOf(wp), mag: wp.magSize ? wp.mag : null, ammo: wp.ammo },
    inCar, speed: car?.speed || 0, rpm: car?.rpm || 0, carLine: car ? G.names?.[car.type] || '' : '', dev: input.device, street: pl.st, hood: pl.hd, nav: nav.dest && !(nav.info?.direct && nav.info.left > 1e5) ? nav.info : null,
    wanted: { show: w.state !== 'clear', level: w.stars || (w.state === 'clear' ? 0 : 1), style: st[0], label: w.state === 'grey' && Object.values(w.known).some(Boolean) ? 'Police called. They have a description.' : st[1], timer: escaping ? w.timer / w.timerMax : null, known: w.known },
    objective: m && m.state === 'active' ? { title: m.name, text: m.objective, timer: m.timer != null ? mmss(m.timer) : m.position ? `Position ${m.position}` : '' } : s.encounter ? { title: 'Close by', text: s.encounter.text, timer: '' } : null,
    prompt: retryOn(s) && !s.prompt ? { act: 'interact', text: `Try again: ${G.retry.name}` } : s.prompt && !rig.busy && p.anim !== 'enter' ? { act: ['surrender', 'mask'].includes(s.prompt.key) ? 'interact' : s.prompt.key, text: s.prompt.text } : null, aim: p.aiming || G.carAim, spread: 4 + Math.min(16, (p.speed || 0) * 2.4), hot: G.hot,
    map: () => ({ x: p.x, z: p.z, yaw: inCar ? car.heading : rig.yawNow || 0, heading: p.heading, speed: car?.speed || 0, inCar, nav: nav.dest ? nav : null, area: w.searchArea, zones: w.zones, blips: blips(false).concat(v.peds.filter(q => q.kind === 'mission' && q.mood !== 'friend' && dist(q, p) < 150).map(q => ({ x: q.x, z: q.z, dot: true }))), seen: w.state === 'identified', hidden: w.state !== 'clear' && w.hidden, pulse: 0.5 + 0.5 * Math.sin(performance.now() / 160) }),
  };
}

// First minutes: one tip at a time, each shown only until it is used.
function coach(p, inCar) {
  const T = G.tips, t = G.playT, dev = input.device; let c = null;
  const tip = (id, list, secs) => { if (T.has(id) || c) return; G.tipT ??= {}; G.tipT[id] = (G.tipT[id] || 0) + G.dt; if (G.tipT[id] > secs) T.add(id); else c = list; };
  if (rig.busy || t < 1 || s_busy()) return null;
  if (inCar) { T.add('walk'); tip('drive', dev === 'touch' ? [[['=Stick'], 'Steer'], [['=Pedals'], 'Go and brake']] : dev === 'pad' ? [[['forward'], 'Go'], [['back'], 'Brake'], [['=A'], 'Handbrake']] : [[['forward'], 'Go'], [['back'], 'Brake'], [['left', 'right'], 'Steer'], [['jump'], 'Handbrake']], 7); if (t > 45) tip('car2', dev === 'touch' ? [[['=Drag right side'], 'Look around']] : [[['radio'], 'Radio'], [['camera'], 'Camera'], [['lookBack'], 'Look back']], 6); }
  else { if (p.cover) tip('cover', dev === 'touch' ? [[['=Aim'], 'Lean out'], [['=Stick'], 'Move along']] : [[['aim'], 'Lean out'], [['left', 'right'], 'Move along'], [['radio'], 'Let go']], 6); tip('walk', dev === 'touch' ? [[['=Left thumb'], 'Walk'], [['=Right thumb'], 'Look']] : dev === 'pad' ? [[['=Left stick'], 'Walk'], [['=Right stick'], 'Look'], [['sprint'], 'Run']] : [[['forward', 'left', 'back', 'right'], 'Walk'], [['=Mouse'], input.lockRefused ? 'Drag to look' : 'Look'], [['sprint'], 'Run']], 9); if (S().wanted.state !== 'clear') tip('fight', dev === 'touch' ? [[['=Aim'], 'then attack']] : [[['wheel'], 'Hold for weapons'], [['=Right mouse'], 'Aim'], [['=Left mouse'], 'Fire']], 7); }
  if (!SOLO && S().stats?.missions > 0 && S().wanted.state === 'clear') tip('free', dev === 'touch' ? [[['=Map'], 'Find more jobs'], [['=Phone'], 'Call people']] : [[['map'], 'Map'], [['phone'], 'Phone'], ...(AT ? [] : [[['switchChar'], 'Switch character']])], 9);
  return c;
}
const s_busy = () => !hud.e.result.hidden;

// ------------------------------------------------------------------ sim events
/** Remembers the player's last crimes for the radio, by listening in on the sim's own phone feed. */
function listen(sim) { G.crimes = []; const f = sim.phone?.crime; if (!f || sim.phone.heard) return; sim.phone.heard = true; sim.phone.crime = (type, x, z) => { G.crimes.push({ type, street: AT ? street({ x, z }) : '', t: sim.t }); if (G.crimes.length > 5) G.crimes.shift(); f.call(sim.phone, type, x, z); }; }
/** Police radio: one line at a time, only what the police know. A more important line may cut the wait short. */
const pol = { until: 0, rank: 0, n: 0 };
function police(kind, rank, text) {
  if (AT && !text && kind !== 'roadblock' && kind !== 'clear') return; // in free roam the sim sends its own lines for these
  const t = S().t, s = S(), p = s.player, v = p.vehicle != null ? s.vehicles.find(q => q.id === p.vehicle) : null; if (t < pol.until && rank <= pol.rank || t < pol.until - 6) return; const pl = where(p, 0);
  text ??= dispatchLine(kind, { street: pl.st, hood: pl.hd, known: s.wanted.known, car: v && { type: v.type, color: v.color }, on: v ? 'car' : 'foot', stars: s.wanted.stars, heli: !!s.heli, crime: G.crimes?.at(-1)?.type, n: pol.n++ }); if (!text) return;
  let d = 0; const sp = settings.spokenDispatch && !settings.muted && typeof speechSynthesis !== 'undefined' && speechSynthesis.getVoices().find(q => q.localService && /^en/i.test(q.lang)); if (sp) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = sp; u.rate = 1.15; u.pitch = 0.8; u.volume = settings.volMaster * settings.volFx; speechSynthesis.speak(u); } catch {} } else d = audio.murmur(text); d = Math.max(d, 1.6 + text.length * 0.05);
  hud.say('Police radio', text, d); pol.until = t + d + 4; pol.rank = rank;
}
radio.talk = () => { const s = S(), pl = where(s.player, 0); if (s.wanted.stars || s.mission || (G.newsN = (G.newsN || 0) + 1) % 2 === 0) return ''; return newsLine({ hood: pl.hd, street: pl.st, crimes: (G.crimes || []).slice(-1), weather: s.weather, n: G.newsN >> 1 }); };
radio.said = (who, text, d) => { if (!hud.subs.length) hud.say(who, text, Math.max(d, 2 + text.length * 0.045)); };
radio.place = () => { if (!AT || !G.sim) return null; const pl = where(S().player, 0); return { street: pl.st, hood: pl.hd }; };
function events() {
  const s = S(), p = s.player, ev = G.sim.drainEvents ? G.sim.drainEvents() : s.events.splice(0); const near = e => e.x == null || (Math.abs(e.x - p.x) < 0.6 && Math.abs(e.z - p.z) < 0.6) ? null : e, near2 = e => (e.x == null ? 0 : dist(e, p));
  for (const e of ev) switch (e.type) {
    case 'say': hud.say(e.who, e.text, e.dur); break; case 'bark': if (near2(e) < 14 && !hud.subs.length) { hud.say('', e.text, 2); audio.voice(near(e), 'shout', e.female); } break;
    case 'gunshot': audio.shot(near(e), G.kinds?.[e.weapon] || e.weapon); if (e.by === 'player') rig.kick(0.22); break; case 'dry': audio.uiSound('move'); break; case 'reload': audio.door(null); break;
    case 'impact': if (e.kind === 'body') { if (e.by === 'player' || e.player) hud.hit(); audio.punch(near(e)); } else audio.impact(near(e), 0.16, e.kind === 'car' ? 'metal' : 'stone'); break; case 'melee': audio.punch(near(e)); break;
    case 'explosion': audio.impact(near(e), 1); audio.shot(near(e), 'shotgun'); if (near2(e) < 60) rig.kick(1 - near2(e) / 70); break; case 'crash': audio.impact(near(e), e.force); if (e.player) { rig.kick(e.force * 0.9); try { if (touch.on && e.force > 0.3) navigator.vibrate?.(e.force * 90); } catch {} } break;
    case 'horn': audio.horn(near(e)); break; case 'enterCar': audio.door(null); G.newCar = true; break; case 'exitCar': audio.door(null); break; case 'carjack': audio.door(null); break; case 'pedHit': audio.impact(near(e), 0.35, 'body'); break; case 'splash': audio.splash(near(e)); break; case 'land': audio.step('hard', true); break;
    case 'report': hud.toast('A witness called the police.'); police('report', 1); break;
    case 'nearMiss': hud.toast(e.combo > 1 ? `Near miss x${e.combo}` : `Near miss`, 900); break; case 'stunt': hud.toast(`Jump: ${settings.units === 'mph' ? Math.round(e.metres * 3.281) + ' ft' : Math.round(e.metres) + ' m'}, ${e.secs.toFixed(1)} s`, 2200); audio.uiSound('ok'); break; case 'copCarStolen': audio.uiSound('star'); break;
    case 'smash': audio.impact(near(e), 0.6, 'metal'); audio.uiSound('shutter'); break; case 'carAlarm': audio.alarm(near(e)); break; case 'owner': audio.voice(near(e), 'shout', e.female); break; case 'ejected': rig.kick(1); audio.voice(null, 'grunt'); break;
    case 'playerHurt': hud.hurt(Math.min(1, 0.25 + (e.dv || 6) / 40)); break; case 'dodge': case 'vault': audio.step('hard', true); break; case 'combo': rig.kick(0.12 + 0.05 * (e.n || 1)); if (e.counter) hud.toast('Countered', 900); break; case 'cover': audio.step('soft'); break;
    case 'scream': audio.voice(near(e) || e, 'scream', e.look == null ? undefined : !!wardrobe(e.look).fem); break; case 'armed': audio.voice(near(e), 'shout'); break; case 'ownCarStolen': hud.toast('Somebody is driving off in your car.'); audio.uiSound('star'); break; case 'roadRage': audio.voice(near(e), 'shout'); break; case 'spotted': police('spotted', 2); break; case 'lost': police('lost', 2); break; case 'roadblock': police('roadblock', 3); break; case 'dispatch': police(null, e.why === 'call' ? 2 : 3, e.text); break; case 'witnessStopped': hud.toast('The witness will not call.'); break;
    case 'stars': if (e.to > e.from) { audio.uiSound('star'); police('stars', 2 + e.to / 10); } break; case 'wantedClear': hud.toast('The police gave up.'); police('clear', 2); audio.uiSound('ok'); save(); break; case 'recognised': hud.toast('They recognised you.'); audio.uiSound('star'); break;
    case 'busted': card('bad', 'Booked', `Bail and fines: $${Math.round(e.fee || 0)}.`, 3.4); audio.uiSound('fail'); break; case 'wasted': card('bad', 'Lights out', `The clinic took $${Math.round(e.fee || 0)}.`, 3.4); audio.uiSound('fail'); break; case 'respawn': rig.snap(p); if (!G.fastRun) arrive(p.x, p.z); break;
    case 'money': phone.money(e.amount, e.why); if (e.amount > 0) audio.uiSound('cash'); break; case 'pickup': hud.toast(e.name ? `Picked up: ${e.name}` : 'Picked up', 1600); audio.uiSound('ok'); break; case 'alarm': if (e.on) audio.alarm(near(e)); G.alarm = e.on ? e : null; break; case 'till': audio.uiSound('cash'); break;
    case 'mission': if (e.phase === 'start') G.retry = null; if (e.phase === 'start') audio.uiSound('ok'); else if (e.phase === 'step') audio.uiSound('move'); else if (e.phase === 'passed') { card('good', 'Settled', `${e.name}${e.reward ? `. You earned $${Math.round(e.reward).toLocaleString('en-US')}` : ''}.`, 4.2); audio.uiSound('pass'); setTimeout(save, 500); } else if (e.phase === 'failed') { G.retry = e.id ? { id: e.id, name: e.name, until: s.t + 45 } : null; card('bad', 'Fell through', e.text || e.name, 3.6); audio.uiSound('fail'); } break;
    case 'checkpoint': audio.uiSound('ok'); break; case 'switch': { const q = s.player; rig.flyTo(q, () => { if (!G.fastRun) arrive(q.x, q.z); }); hud.toast(q.name, 1500); break; }
    case 'cut': rig.snap(p); if (!G.fastRun) arrive(e.x ?? p.x, e.z ?? p.z); if (e.name) hud.toast(e.name, 2200); break;
    case 'respray': hud.toast('New paint. Nobody is looking for this car now.'); break; case 'mask': hud.toast(e.on ? 'Mask on' : 'Mask off', 1200); break; case 'message': phone.message(e.who, e.text); hud.toast(`Message from ${e.who}`); break; case 'toast': hud.toast(e.text); break; case 'jump': break;
  }
}
// After a failed job: one key brings you back to where it began.
function retryJob() {
  const r = G.retry, j = r && S().jobs.find(q => q.id === r.id); G.retry = null; if (!j || S().mission) return; if (S().wanted.stars) return hud.toast('Lose the police first.');
  fade.style.transition = 'opacity .35s'; fade.style.opacity = 1; G.hold = true;
  setTimeout(async () => { G.sim.teleport(j.x, j.z, 0); G.sim.startJob(r.id); arrive(j.x, j.z); }, 370);
}
const retryOn = s => G.retry && !s.mission && !s.wanted.stars && s.t < G.retry.until && s.fade < 0.1 && s.player.mode === 'foot' && s.jobs.some(j => j.id === G.retry.id);
function card(kind, t, text, secs) { hud.result(kind, t, text); G.cardT = secs; }

// aim: what is under the crosshair
const armedInCar = p => /^(pistol|smg)$/.test(p.weapons[p.slot]?.kind || '');
function aimPoint(p) {
  const r = rig.aimRay(), L = 160; let t = L; const ex = r.x + r.dx * L, ey = r.y + r.dy * L, ez = r.z + r.dz * L, skip = Math.max(0, (p.x - r.x) * r.dx + (p.z - r.z) * r.dz) + 0.4;
  if (r.dy < -0.01) { let g = G.world.ground?.height?.(p.x, p.z, 0, p.y) ?? 0; t = Math.min(t, (r.y - g) / -r.dy); }
  const f = wallHit(G.world.colliders, r.x, r.y, r.z, ex, ey, ez, 0.01); if (f < 1) t = Math.min(t, Math.max(skip, f * L)); let hot = false;
  const s = S(); for (const q of s.peds) { if (q.anim === 'dead') continue; const dx = q.x - r.x, dz = q.z - r.z, a = dx * r.dx + (q.y + 1 - r.y) * r.dy + dz * r.dz; if (a < skip || a > t) continue; const px = r.x + r.dx * a - q.x, pz = r.z + r.dz * a - q.z, py = r.y + r.dy * a - q.y; if (px * px + pz * pz < 0.16 && py > 0 && py < 1.9) { t = a; hot = true; } }
  G.hot = hot; return { x: r.x + r.dx * t, y: r.y + r.dy * t, z: r.z + r.dz * t };
}

// ------------------------------------------------------------------ frame
let last = 0, stepFoot = 0; const vel = { x: 0, z: 0 }; let focus = { x: 0, z: 0, vx: 0, vz: 0 };
let drawnAt = 0; const SLEEP = 30000;
/** One turn per screen refresh. A frame is made only when it is due, when somebody can see it, and when the graphics chip has finished all but one of the earlier ones: frames that queue up there make the whole computer stutter. */
function tick(now) {
  if (G.halt || G.lost) { setTimeout(() => requestAnimationFrame(tick), 200); last = drawnAt = 0; return; }
  if (still()) { G.frame++; stats.rested++; setTimeout(() => requestAnimationFrame(tick), 60); last = drawnAt = 0; return; } requestAnimationFrame(tick);
  pacer.fps = G.blur && !G.hold ? 5 : G.mode === 'play' && !G.hold && !G.overlay ? fpsOf(isAuto() ? auto.now : LADDER.at(-1)) : G.overlay === 'map' ? 60 : 30; if (!pacer.tick(now)) return; if (fences && !fences.ready()) { pacer.again(); return; }
  const gap = last ? now - last : 0, dt = last ? Math.min(0.25, gap / 1000) : STEP; last = now; if (gap > SLEEP) { drawnAt = 0; auto.hold(2); } // the computer slept
  try { frame(dt, now); G.err = 0; } catch (e) { G.err = (G.err || 0) + 1; if (G.err < 4 || G.err % 300 === 0) console.error(e); }
}
/** A menu lies over a picture that does not change: nothing to draw. The city still gets a turn each second while blocks are on their way; the map draws itself while it is moved. */
function still() {
  if (G.mode !== 'play' || !G.overlay || G.hold || G.moving || G.offline || G.cardT > 0) return false; const n = performance.now(); if (n - (G.wake || 0) < 700) return false;
  if (G.overlay === 'map' && (map.dirty || map.missing || map.vel && Math.hypot(...map.vel) > 0.4 || nav.route !== map.lr || nav.way && !nav.route && !nav.error)) return false; if (G.world.stats.queued && n - (G.idleAt || 0) > 1000) { G.idleAt = n; return false; } return true;
}
function advance(dt, scale = 1) { // fixed steps; returns number of steps
  G.acc += dt * scale; let n = 0; const s = S(), sim = G.sim, max = MAX_STEPS, t0 = performance.now();
  while (G.acc >= STEP) {
    if (n === max || n > 1 && !G.fastRun && performance.now() - t0 > 7) { stats.dropped += G.acc; G.acc = 0; break; } // too slow to keep up: slow the game down instead of spiralling
    const p = s.player, inp = input.sample(p.mode === 'car'); inp.aimYaw = rig.yawNow ?? p.heading; inp.aimPitch = -(rig.pitchNow ?? 0) * (p.mode === 'car' && !G.aimP ? 0 : 1); inp.camX = rig.pos.x; inp.camZ = rig.pos.z; inp.fov = 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect); inp.phone = phone.open;
    if (inp.interact && !s.prompt && retryOn(s)) { inp.interact = false; retryJob(); }
    if (inp.interact) { const k = s.prompt?.key; if (k === 'surrender' || k === 'mask') { inp[k] = true; inp.interact = false; } else if (s.shop && (s.shop.kind === 'gun' || s.shop.kind === 'clothes' || s.shop.items?.some(i => i.swatch))) { inp.interact = false; G.wantShop = true; } }
    if (inp.holster && !p.slot && !p._last && p.weapons.length > 1) { inp.holster = false; inp.weaponSlot = 1; } // nothing drawn yet: draw the first weapon
    if (inp.aim || inp.attack) inp.aimPoint = G.aimP; if (G.slot != null) { inp.weaponSlot = G.slot; G.slot = null; }
    if (rig.busy) { inp.moveX = inp.moveY = inp.throttle = inp.steer = 0; inp.brake = 0; inp.attack = false; }
    if (G.bot?.on) { for (const k in inp) delete inp[k]; Object.assign(inp, G.bot.step(nav.way ? { ...nav.way, r: 8 } : G.botGoal?.(s))); }
    // The sim ignores input for a moment after a crash and while the ground streams in. A press made then is kept, not lost.
    const was = s.t, veh = p.vehicle, dazed = sim.player.stun > 0;
    interp.before(s); sim.step(STEP, inp); G.acc -= STEP; n++;
    if (s.t === was) input.keep(inp); else if (inp.enter && p.vehicle === veh && (dazed || sim.player.stun > 0)) input.edges.add('enter');
  }
  return n;
}
function frame(dt, now = performance.now()) {
  const c0 = performance.now(); G.dt = dt; input.pollPad(dt); let c1 = c0, c2 = c0;
  if (G.lost || G.mode === 'drop' || G.mode === 'failed') return;
  if (G.mode === 'title') titleCam(dt);
  else {
    if (AT) offline(); const stop = paused() || G.hold || G.offline; G.slow += ((wheel.isOpen ? 0.12 : input.focus ? 0.4 : 1) - G.slow) * Math.min(1, dt * 18); if (wheel.isOpen && G.slow > 0.3) G.slow = 0.25;
    if (!stop) { if (AT) liveStep(S().player); G.playT += dt; advance(dt, G.slow); events(); if (G.wantShop) { G.wantShop = false; if (S().shop) overlay('shop'); } }
    c1 = performance.now(); const s = S(), v = G.view = interp.view(s, stop ? 1 : clamp(G.acc / STEP, 0, 1)), p = v.player, car = p.vehicle != null ? v.vehicles.find(q => q.id === p.vehicle) : null, inCar = !!car; input.vehicle = inCar;
    const look = input.takeLook(); if (wheel.isOpen) { if (input.locked) wheel.move(look.x, look.y); look.x = look.y = 0; }
    const T = car && G.types?.[car.type];
    if (G.overlay === 'photo') photoCam(p); else if (!stop || rig.first || rig.busy) rig.update(dt, { p: car ? { ...car, speed: car.speed } : p, inCar, aim: p.aiming || G.carAim, crouch: p.crouch, cover: inCar ? null : p.cover, look, lookBack: input.lookBack, lastLook: input.lastLook, zoom: input.zoom, colliders: G.world.colliders, groundAt, carLen: T?.length, carHeight: T?.height }); input.zoom = 0;
    camera.updateMatrixWorld(); G.carAim = inCar && input.aiming && armedInCar(p); if (!inCar && p.aiming || G.carAim || inCar && input.firing) G.aimP = aimPoint(p); else { G.aimP = undefined; G.hot = false; }
    G.world.entities?.hide?.(inCar && rig.view === 2 && G.overlay !== 'photo' && !rig.busy ? car.id : null);
    const k = Math.min(1, dt * 6); vel.x += ((rig.pos.x - focus.x) / Math.max(dt, 0.004) - vel.x) * k; vel.z += ((rig.pos.z - focus.z) / Math.max(dt, 0.004) - vel.z) * k; focus = G.hold ? { x: p.x, z: p.z, y: p.y, vx: 0, vz: 0 } : rig.busy && rig.move && rig.move.t > 0.3 ? { x: rig.move.target.x, z: rig.move.target.z, y: rig.pos.y, vx: 0, vz: 0 } : rig.busy ? { x: rig.pos.x, z: rig.pos.z, y: rig.pos.y, vx: 0, vz: 0 } : { x: rig.pos.x, z: rig.pos.z, y: rig.pos.y, vx: clamp(vel.x, -90, 90), vz: clamp(vel.z, -90, 90) };
    if (G.hold && rig.move?.drop) { if (mayDraw()) { G.world.render(); fences.mark(); if (G.drawn != null) G.drawn++; } G.frame++; return; } // build() does the rest
    if (!stop && !rig.busy) { if (drawnAt) perf.gaps[perf.n++ % perf.gaps.length] = now - drawnAt; stats.controlAt ??= performance.now(); }
    G.world.options.budgetMs = dt < 0.1 ? clamp(dt * 150, 2, 4) : clamp(dt * 150, 4, 30); // small while the game runs well; at 3 frames a second the queue must still drain
    const gap = drawnAt ? now - drawnAt : 0, show = !stop || shows(); drawnAt = now; if (show || G.world.stats.queued) try { G.world.update(stop ? 0 : dt * G.slow, focus, v); } catch (e) { if ((G.bad = (G.bad || 0) + 1) < 5) console.error(e); } /* whatever fails there, the picture goes on */
    if (show) { gpu.begin(); G.world.render(); gpu.end(); fences.mark(); stats.frames++; if (G.drawn != null) G.drawn++; } c2 = performance.now(); if (gap) govern(gap, G.cpuWas || 0);
    // GPS follows the waypoint, or the job when there is none
    const m = s.mission; nav.setTarget(m?.state === 'active' && m.target ? { x: m.target.x, z: m.target.z } : null); if (!stop) { nav.update(dt, p, inCar); if (nav.arrived) { nav.arrived = null; hud.toast('You have arrived.', 1800); } } else if (map.open) nav.update(0, p, inCar); // a route appears while the map is open and the game waits
    hud.update(model(v, dt), dt); hud.coach(coach(p, inCar), input.device); map.frame(dt); if (map.open && map.cr && G.frame % 90 === 0) map.cr.replaceChildren(...credit());
    if (!G.hold && !G.overlay) { const f = Math.round(Math.max(rig.busy ? 0 : s.fade || 0, 0) * 50) / 50; if (f !== G.fadeV) { G.fadeV = f; fade.style.opacity = f; } } if (s.flash > 0.02) hud.hurt(s.flash * dt * 8);
    if (G.cardT > 0 && (G.cardT -= dt) <= 0) hud.result(null);
    touch.update(inCar, { enter: s.prompt?.key === 'enter', interact: retryOn(s) || !!s.prompt && s.prompt.key !== 'enter' && s.prompt.key !== 'aim', weapon: iconOf(p.weapons[p.slot]) }); if (phone.open && (G.frame % 30 === 0)) phone.tick();
    sound(v, p, car, dt, stop); if (performance.now() - G.saveAt > 30000 && !stop && s.wanted.state === 'clear') save();
  }
  const c3 = performance.now(); G.frame++; G.cpuWas = c3 - c0; stats.cpu += (c3 - c0 - stats.cpu) * 0.05; stats.simMs += (c1 - c0 - stats.simMs) * 0.05; stats.worldMs += (c2 - c1 - stats.worldMs) * 0.05; stats.uiMs += (c3 - c2 - stats.uiMs) * 0.05; stats.fps += (1 / Math.max(dt, 1e-3) - stats.fps) * 0.05; stats.hist[stats.n++ % 600] = c3 - c0;
}
/** While the game waits: draw only what looks different from the last picture. */
function shows() { if (G.hold || G.overlay !== 'photo' && G.overlay !== 'pause' && G.overlay !== 'shop' && G.overlay !== 'map') return true; if (performance.now() - (G.wake || 0) < 700 && G.overlay === 'photo') return true; const n = performance.now(); if (n - (G.stillAt || 0) < 250) return false; G.stillAt = n; return true; }
const groundAt = (x, z, y) => G.world.ground?.height?.(x, z, 0, y + 0.5) ?? 0;
function photoCam(p) { const cp = Math.cos(PH.pitch), a = PH.yaw, y0 = p.y + 1.2, tx = p.x - Math.sin(a) * cp * PH.dist, tz = p.z + Math.cos(a) * cp * PH.dist, ty = y0 + Math.sin(PH.pitch) * PH.dist, f = wallHit(G.world.colliders, p.x, y0, p.z, tx, ty, tz); const y = Math.max(groundAt(tx, tz, p.y) + 0.25, y0 + (ty - y0) * f); camera.position.set(p.x + (tx - p.x) * f, y, p.z + (tz - p.z) * f); camera.lookAt(p.x, y0, p.z); camera.fov = PH.fov; camera.updateProjectionMatrix(); }
const TC = { x: 1700, z: 2500, y: 25, yaw: -1.2, drift: 26, time: 7.2, dy: 0 }; let ta = 0; function titleCam(dt) { // from the bay, looking at the Brickell shore
  if (!settings.reducedMotion) ta += dt * 0.05; const v = G.view, x = TC.x + Math.sin(ta) * TC.drift, z = TC.z + Math.cos(ta * 0.7) * TC.drift * 2, y = TC.y + Math.sin(ta * 0.5) * 5, yaw = TC.yaw + Math.sin(ta * 0.6) * 0.05; camera.position.set(x, y, z); G.titleYaw = yaw; camera.lookAt(x + Math.sin(yaw) * 100, y - (TC.dy ?? 4), z - Math.cos(yaw) * 100); camera.fov = TC.fov || 46; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  if (!G.titleT) { G.titleT = 1; G.world.setTimeOfDay?.(TC.time * 3600); } G.world.update(dt, { x: v.player.x, z: v.player.z, y, vx: 0, vz: 0 }, { ...v, time: TC.time * 3600, weather: 'clear', peds: [], projectiles: [] }); G.world.render(); fences.mark();
}
const ECLS = { compact: 'compact', sedan: 'sedan', taxi: 'sedan', police: 'muscle', sports: 'sport', super: 'sport', suv: 'muscle', pickup: 'muscle', van: 'van', truck: 'van', bus: 'van', armored: 'van', moto: 'bike', scooter: 'bike', boat: 'muscle' };
function sound(v, p, car, dt, stop) {
  if (!audio.ctx) return; const s = v, yaw = rig.yawNow || 0; if (stop && !G.overlay) return;
  const V = o => ({ id: o.id, x: o.x, z: o.z, cls: ECLS[o.type] || 'sedan', speed: Math.abs(o.speed), vx: Math.sin(o.heading) * o.speed, vz: -Math.cos(o.heading) * o.speed });
  let cs = car && { cls: ECLS[car.type] || 'sedan', rpm: 750 + car.rpm * 5800, load: car.reversing ? 0.4 : input.held('forward') || input.pad?.rt > 0.1 || input.held('gas') || G.bot?.on ? 1 : 0.1, skid: clamp((car.slip - 0.25) * 1.5, 0, 1) * (car.surface === 'road' || car.surface === 'sidewalk' ? 1 : 0.2), speed: Math.abs(car.speed) };
  if (stop) cs = cs && { ...cs, load: 0, skid: 0, speed: 0 };
  if (G.frame % 6 === 0) { const L = []; for (const o of s.vehicles) { if (o.id === p.vehicle || o.wreck || !o.driver) continue; const d = dist(o, p); if (d < 70 || (o.siren && d < 400)) L.push([d, o]); } L.sort((a, b) => a[0] - b[0]); G.nearCars = L.filter(q => q[0] < 70).slice(0, 5).map(q => q[1].id); G.sirens = L.filter(q => q[1].siren).slice(0, 4).map(q => q[1].id); let coast = 0; for (let i = 0; i < 8; i++) { const a = i * 0.785; for (const r of [40, 110, 200]) if (G.world.water?.isWater?.(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r)) { coast += r === 40 ? 0.2 : 0.07; } } G.coast = Math.min(1, coast); }
  const by = ids => (ids || []).map(id => s.vehicles.find(q => q.id === id)).filter(Boolean).map(V);
  audio.frame({ ear: { x: rig.pos.x, z: rig.pos.z, yaw, vx: car ? Math.sin(car.heading) * car.speed : 0, vz: car ? -Math.cos(car.heading) * car.speed : 0 }, car: cs, near: stop ? [] : by(G.nearCars), sirens: stop ? [] : by(G.sirens), rain: s.weather === 'storm' ? 1 : s.weather === 'rain' ? 0.65 : 0, coast: G.coast || 0, city: 0.55, heli: stop ? null : s.heli, night: s.time < 23000 || s.time > 70000 }, dt);
  if (!car && !stop && p.speed > 0.6 && p.mode === 'foot') { stepFoot += p.speed * dt; const L = p.speed > 3.5 ? 1.5 : 0.8; if (stepFoot > L) { stepFoot = 0; audio.step(G.world.ground?.surface?.(p.x, p.z, p.y) === 'sand' ? 'sand' : 'hard', p.speed > 3.5); } }
  if (car && input.held('horn')) audio.horn(null); if (G.alarm && G.frame % 50 === 0) audio.alarm(G.alarm);
  // the car radio comes on with the car and stays with it
  const want = (!!car && !G.radioOff) || !!G.phoneRadio; if (want !== radio.on && !stop) { if (want) { radio.play(true); if (car && radio.info) radioToast(); } else radio.play(false); }
}
if (typeof window !== 'undefined') import('./sim/vehicles.js').then(m => { G.types = m.TYPES; G.names = Object.fromEntries(Object.entries(m.TYPES).map(([k, t]) => [k, t.name])); }).catch(() => {});

// ------------------------------------------------------------------ performance report: text for the player to copy, sent nowhere
const perf = { gaps: new Float32Array(1800), n: 0, long: [], stalls: [], from: performance.now() };
try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (perf.long.length < 400) perf.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch {}
function report() {
  const p = stats.probe, a = [...perf.gaps.slice(0, Math.min(perf.n, perf.gaps.length))].sort((x, y) => x - y), n = a.length, avg = a.reduce((x, y) => x + y, 0) / (n || 1), slow = a.slice(-Math.max(1, Math.ceil(n / 100))), low = slow.reduce((x, y) => x + y, 0) / slow.length, b = stats.boot, L = perf.long, ready = b.ready || 0, late = L.filter(x => x[0] > (stats.controlAt || 0)), w = G.world?.stats || {}, sz = renderer.getDrawingBufferSize(new THREE.Vector2()), f = x => (Number.isFinite(x) ? x.toFixed(1) : '-');
  return ['Performance report, free of personal data and of your position', `Graphics: ${chip}`, `Window ${innerWidth}x${innerHeight}, drawn at ${sz.x}x${sz.y}, inner scale ${f(w.scale)}, pixel ratio ${devicePixelRatio}`, `Quality ${settings.quality === 'auto' ? `automatic, now step ${auto.level} (${auto.now.q}), changes [second, step, frame ms, graphics ms]: ${JSON.stringify(auto.log)}` : settings.quality}, resolution ${settings.resScale}`, `Graphics time per frame: ${gpu.ms == null ? 'not told by this browser' : f(gpu.ms) + ' ms'}; from handing over to finished ${f(fences.ms ?? NaN)} ms`,
    `Machine test: ${p ? `${p.aborted ? 'stopped as too slow' : `${f(p.fixed)} ms and ${f(p.per)} ms a megapixel`}, ${p.n} pictures in ${p.took} ms` : software ? 'not needed, no graphics chip in use' : 'not finished'}; first step ${stats.start ?? auto.log[0]?.[1] ?? auto.level}, step that held ${auto.held ?? '-'}`, `Last visit: ${{ stall: 'the picture got stuck', unfinished: 'was never ended properly' }[before.trouble] || 'fine or none'}`,
    `Pace: screen ${f(pacer.hz)} a second, asked for ${f(1000 / pacer.want)}, setting ${settings.frameRate}, ${stats.frames} drawn, ${fences.skipped} held back because the graphics chip was behind${fences.forced ? `, ${fences.forced} drawn without waiting longer` : ''}${fences.lost ? `, ${fences.lost} took over a second` : ''}${fences.broken ? ', no answer from the chip, so not waited for' : ''}${G.simple ? ', simplest picture chosen' : ''}`, `Cars and people: ${Math.round((G.sim?.load ?? 1) * 100)}% of the usual`, `Stuck for a second or more: ${perf.stalls.length ? perf.stalls.map(([t, g]) => `${g} ms at ${(t / 1000).toFixed(0)} s`).join(', ') : 'never'}`,
    `Frames per second: ${f(1000 / avg)} on average, ${f(1000 / low)} in the slowest 1% (last ${n} frames)`, `Work per frame on the processor: ${f(stats.cpu)} ms (game ${f(stats.simMs)}, city ${f(stats.worldMs)}, interface ${f(stats.uiMs)})`, `Last frame: ${w.drawCalls ?? '-'} draw calls, ${w.triangles ?? '-'} triangles, ${f((w.bytes || 0) / 1e6)} MB of city, ${w.queued ?? '-'} blocks waiting`,
    `Start: ${Object.entries(b).map(([k, v]) => `${k} ${v}`).join(', ')}; in control after ${Math.round(stats.controlAt || 0)} ms`, `Long tasks: ${L.length - late.length} before control (longest ${Math.max(0, ...L.filter(x => !late.includes(x)).map(x => x[1]))} ms), ${late.length} after (longest ${Math.max(0, ...late.map(x => x[1]))} ms), last ones [second, ms]: ${JSON.stringify(late.slice(-12).map(([t, d]) => [Math.round(t / 1000), d]))}`, `Processor cores ${navigator.hardwareConcurrency || '-'}, ${touch.on ? 'touch' : 'keys'}, ${AT ? 'free roam' : 'story'}, city built by ${G.world?.pool?.mode || 'workers'}`].join('\n');
}
// ------------------------------------------------------------------ debug and tests
window.__city = {
  get sim() { return G.sim; }, get world() { return G.world; }, get fps() { return stats.fps; }, get frameCpu() { return stats.cpu; }, stats, G, input, nav, rig, hud, phone, map, radio, audio, mapStats, settings, setSetting, STATIONS, renderer, camera, TC,
  teleport(lonlat, heading = 0) { const [e, n] = toLocal(lonlat[0], lonlat[1]); G.sim.teleport(e, -n, heading); rig.snap(S().player); return G.world.whenReady?.(e, -n, 250); }, setTime: s => G.sim.setTime(s), setWeather: w => G.sim.setWeather(w), setWanted: n => G.sim.police.setStars(n), autopilot: on => (on ? G.bot.start() : G.bot.stop()),
  /** Runs the sim without drawing. Used by tests, because software rendering is far slower than real time. */
  fast(seconds) { G.fastRun = true; const n = Math.round(seconds * 60), t = performance.now(); for (let i = 0; i < n; i++) { advance(STEP + 1e-9); if (i % 6 === 5) { if (AT) liveStep(S().player); events(); const m = S().mission; nav.setTarget(m?.state === 'active' && m.target ? { x: m.target.x, z: m.target.z } : null); nav.update(0.1, S().player, S().player.mode === 'car'); } } rig.first = true; G.fastRun = false; return (performance.now() - t) / n; },
  auto, pacer, fences, health, setPicture, start, overlay, save, report, enter, reframe, here, drop,
};
boot().catch(e => { console.error(e); title.fail('The city could not be loaded. Check your connection and reload the page.'); });

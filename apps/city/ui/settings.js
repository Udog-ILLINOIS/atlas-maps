// Settings and saves. localStorage may be blocked in an embedded frame, so everything also lives in memory.
export const ACTIONS = {
  forward: ['Walk or accelerate', ['KeyW', 'ArrowUp']], back: ['Walk back or brake', ['KeyS', 'ArrowDown']],
  left: ['Left', ['KeyA', 'ArrowLeft']], right: ['Right', ['KeyD', 'ArrowRight']],
  sprint: ['Sprint', ['ShiftLeft', 'ShiftRight']], jump: ['Jump, dodge while aiming, handbrake in a car', ['Space']], crouch: ['Crouch', ['KeyC']],
  enter: ['Get in or out of a car', ['KeyF']], interact: ['Interact', ['KeyE']],
  attack: ['Attack (also left mouse)', ['KeyJ']], aim: ['Aim (also right mouse)', ['KeyK']], reload: ['Reload', ['KeyR']], holster: ['Put the weapon away, or draw it again', ['KeyL']],
  wheel: ['Weapon wheel (hold)', ['Tab']], horn: ['Horn', ['KeyH']], radio: ['Take cover on foot, next radio station in a car', ['KeyQ']],
  switchChar: ['Switch between Marisol and Dex', ['KeyT']], camera: ['Change camera', ['KeyV']], lookBack: ['Look back (hold)', ['KeyB']],
  greet: ['Greet someone', ['KeyG']], antagonize: ['Provoke someone', ['KeyZ']], mask: ['Mask on or off', ['KeyN']], surrender: ['Give yourself up', ['KeyU']],
  phone: ['Phone', ['KeyP']], map: ['Map', ['KeyM']], focus: ['Slow time (hold)', ['KeyX']],
};
const DEF = {
  quality: 'auto', keyAsked: false, /* the card about real shopfronts was answered */ photoKey: '', /* Mapillary client token, typed in by the player; stays on this device */ resScale: 1, frameRate: 'auto', slowOk: false, // slowOk: the player chose to play on although this computer is too slow
  sensitivity: 1, invertY: false, subtitles: true, spokenDispatch: false, reducedMotion: false, difficulty: 'normal',
  colourSafe: false, units: 'mph', minimap: 'on', turnHints: true, autoSignal: true, dayMinutes: 48,
  volMaster: 0.8, volFx: 0.9, volMusic: 0.6, muted: false, station: 0, touch: 'auto',
  keys: Object.fromEntries(Object.entries(ACTIONS).map(([k, v]) => [k, v[1]])),
};
const mem = {};
const read = k => { try { const v = localStorage.getItem(k); if (v != null) return v; } catch {} return mem[k] ?? null; };
const write = (k, v) => { mem[k] = v; try { localStorage.setItem(k, v); return true; } catch { return false; } };
const listeners = new Set();
let first = true;
export const settings = structuredClone(DEF);
export function loadSettings() {
  try { const s = JSON.parse(read('biscayne.settings') || '{}'); first = !read('biscayne.settings');
    for (const k in DEF) if (typeof s[k] === typeof DEF[k]) settings[k] = k === 'keys' ? { ...DEF.keys, ...s.keys } : s[k];
  } catch {}
  if (first && matchMedia('(prefers-reduced-motion: reduce)').matches) settings.reducedMotion = true;
}
export function setSetting(k, v) { settings[k] = v; write('biscayne.settings', JSON.stringify(settings)); for (const f of listeners) f(k, v); }
export function resetKeys() { setSetting('keys', structuredClone(DEF.keys)); }
export const onSetting = f => (listeners.add(f), () => listeners.delete(f));

// Saves: one JSON object. The save code is "BSC1." + base64url(JSON) + "." + checksum, so a damaged paste is rejected.
const sum = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
export function writeSave(obj) { return write('biscayne.save', JSON.stringify(obj)); }
export const writeFree = o => write('biscayne.free', JSON.stringify(o)), readFree = () => { try { return JSON.parse(read('biscayne.free')); } catch { return null; } }; // free roam keeps its own belongings
export function readSave() { try { return JSON.parse(read('biscayne.save')); } catch { return null; } }
export function saveCode(obj) { const b = btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); return `BSC1.${b}.${sum(b)}`; }
export function parseSaveCode(code) {
  const m = /^BSC1\.([\w-]+)\.(\w+)$/.exec(code.replace(/\s+/g, ''));
  if (!m || sum(m[1]) !== m[2]) return null;
  try { return JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch { return null; }
}

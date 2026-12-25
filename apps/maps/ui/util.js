import { svg, GROUP, CAT, iconFor } from '../engine/icons.js';
export { svg };
export const $ = s => document.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === null || v === undefined || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c); return e;
}
export const ic = (n, s, w) => h('span', { class: 'i', style: 'display:grid;place-items:center', html: svg(n, s, w) });
export const badge = (icon, dark, s = 20) => h('span', { class: 'badge', style: `background:${GROUP[CAT[icon] || 'civic'][dark ? 1 : 0]}`, html: svg(icon, s, 2) });
export { iconFor };
export const dist = m => { const ft = m * 3.28084; return ft < 950 ? `${Math.max(0, Math.round(ft / (ft < 200 ? 10 : 50)) * (ft < 200 ? 10 : 50))} ft` : `${(m / 1609.344).toFixed(m < 16093 ? 1 : 0)} mi`; };
export const dur = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? m % 60 + ' min' : ''}`.trim(); };
export const clock = d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const coords = p => `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`;
export const hav = (a, b) => { const r = Math.PI / 180, x = (b[0] - a[0]) * r * Math.cos((a[1] + b[1]) / 2 * r), y = (b[1] - a[1]) * r; return Math.hypot(x, y) * 6371008.8; };
const A = { Northwest: 'NW', Northeast: 'NE', Southwest: 'SW', Southeast: 'SE', Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Road: 'Rd', Drive: 'Dr', Court: 'Ct', Place: 'Pl', Terrace: 'Ter', Lane: 'Ln', Expressway: 'Expy', Causeway: 'Cswy', Parkway: 'Pkwy', Highway: 'Hwy' };
export const short = s => (s || '').replace(/ · /g, ', ').replace(/\b(Northwest|Northeast|Southwest|Southeast|Street|Avenue|Boulevard|Road|Drive|Court|Place|Terrace|Lane|Expressway|Causeway|Parkway|Highway)\b/g, w => A[w]);
export function man(step) { // manoeuvre icon
  const t = step.type, m = step.modifier || ''; if (t === 'arrive') return 'arrive'; if (/round|rotary/.test(t)) return 'round'; if (/merge/.test(t)) return 'merge'; if (t === 'depart') return 'straight'; if (/uturn|u-turn/.test(m)) return 'uturn';
  const s = /left/.test(m) ? 'left' : /right/.test(m) ? 'right' : ''; if (!s) return 'straight'; return /sharp/.test(m) ? 'sh' + s : /slight/.test(m) || /fork|ramp/.test(t) ? 's' + s : s;
}
/** offsets [start, end) in text that match the words typed. Accents and case are ignored. */
export function matches(text, q) {
  const fold = s => { let o = ''; const map = []; for (let i = 0; i < s.length; i++) { const f = s[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); for (const c of f) { o += c; map.push(i); } } map.push(s.length); return [o, map]; };
  const [T, map] = fold(text), out = []; for (const w of new Set(fold(q)[0].split(/[^a-z0-9]+/).filter(Boolean))) { const re = new RegExp(`(^|[^a-z0-9])${w}`, 'g'); let m; while ((m = re.exec(T))) { const a = m.index + m[1].length; out.push([map[a], map[a + w.length - 1] + 1]); re.lastIndex = a + w.length; } }
  out.sort((a, b) => a[0] - b[0]); const r = []; for (const x of out) { const l = r[r.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else r.push([...x]); } return r;
}
export function marked(text, q) { const f = document.createDocumentFragment(); let p = 0; for (const [a, b] of matches(text, q)) { f.append(text.slice(p, a), h('mark', {}, text.slice(a, b))); p = b; } f.append(text.slice(p)); return f; }
let tt; export function toast(t, ms = 3200) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), ms); }
export async function copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch { const a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = t; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { } a.remove(); return ok; } }
export const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('atlas.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('atlas.' + k, JSON.stringify(v)); } catch { } } };

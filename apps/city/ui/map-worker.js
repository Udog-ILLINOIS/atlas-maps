import { renderTile, allPlaces, setBase, setLive, around } from './maptiles.js';
onmessage = async e => {
  const m = e.data;
  if (m.base) { setBase(m.base); if (m.live) setLive(m.live); postMessage({ ready: 1 }); return; }
  if (m.live) { setLive(m.live); return; }
  try {
    if (m.around) { postMessage({ id: m.id, ...await around(...m.around) }); return; }
    if (m.places) { postMessage({ id: m.id, places: await allPlaces() }); return; }
    const { canvas, labels } = await renderTile(m.z, m.x, m.y, (w, h) => new OffscreenCanvas(w, h));
    const bmp = canvas.transferToImageBitmap(); postMessage({ id: m.id, bmp, labels }, [bmp]);
  } catch (err) { postMessage({ id: m.id, error: String(err) }); }
};

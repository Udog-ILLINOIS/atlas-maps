import { renderTile, allPlaces, setBase } from './maptiles.js';
onmessage = async e => {
  const m = e.data;
  if (m.base) { setBase(m.base); postMessage({ ready: 1 }); return; }
  try {
    if (m.places) { postMessage({ id: m.id, places: await allPlaces() }); return; }
    const { canvas, labels } = await renderTile(m.z, m.x, m.y, (w, h) => new OffscreenCanvas(w, h));
    const bmp = canvas.transferToImageBitmap(); postMessage({ id: m.id, bmp, labels }, [bmp]);
  } catch (err) { postMessage({ id: m.id, error: String(err) }); }
};

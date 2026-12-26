// The one worker that looks at the real world for the player: laser scans (shapes) and aerial photos (ground). Two parts, one thread: they read the same map tiles,
// and every worker more would hold its own copy of them and compile the same code again.
import './shapes/scan-worker.js';
import './ground/ground-worker.js';
const { scan, ground } = self.parts;
self.onmessage = e => { const m = e.data; if (m.init) { m.init.share = true; m.init.lane = 'detail'; ground(e); scan(e); } else if (m.scan) scan({ data: m.scan }); else ground(e); };

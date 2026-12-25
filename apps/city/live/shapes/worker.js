// Plugs real footprints and measured shapes into the mesh workers. Imported by world/jobs.js.
import { hooks } from '../hooks.js';
import { overtureTile, late, stats } from './overture.js';
import { drawShape } from './draw.js';
hooks.buildings = overtureTile; hooks.late = late; hooks.buildingStats = stats; hooks.draw = drawShape;
export const shapesReady = true;

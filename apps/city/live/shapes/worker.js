// Plugs real footprints and measured shapes into the mesh workers. Imported by world/jobs.js.
import { hooks } from '../hooks.js';
import { overtureTile } from './overture.js';
import { drawShape } from './draw.js';
hooks.buildings = overtureTile; hooks.draw = drawShape;
export const shapesReady = true;

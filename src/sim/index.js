// Huoltolinja – simulaation julkinen rajapinta (ks. ARKKITEHTUURI.md).
export {
  MAP_W, MAP_H, TICK, T, TERRAIN_NAMES, PLAYER_NAMES, INFANTRY, TRUCK, STRUCT, REINFORCE, CARGO, CARGO_NAMES,
  RESOURCES, COVER, TRENCH, DEPOT, ROUTE,
} from './config.js';
export { createGame, step, applyCommand, canBuildDepot } from './game.js';
export { getView } from './view.js';
export { trenchLine } from './trench.js';

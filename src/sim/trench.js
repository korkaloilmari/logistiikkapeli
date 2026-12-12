// Juoksuhaudat: hautaviiva, suojakaava ja hautakerroksen vaikutus liikkumisen hintaan.

import { T, COVER, TRENCH, INFANTRY, TRUCK } from './config.js';
import { costTable } from './pathfind.js';

/**
 * 4-suuntaisesti yhtenäinen ruutuviiva pisteiden (floor(x1), floor(y1)) ja (floor(x2), floor(y2)) välillä.
 * Alkaa alkupisteen ruudusta. Viiva katkaistaan TRENCH.maxLine ruutuun (alusta lukien).
 * Ei tunne karttaa: joki-, silta- ja valmiit hautaruudut ohittaa vasta komento kaivaHauta.
 * Palauttaa [{ x, y }, ...] kokonaislukuruutuina, tai [] jos koordinaatit eivät ole lukuja.
 */
export function trenchLine(x1, y1, x2, y2) {
  if (![x1, y1, x2, y2].every((v) => typeof v === 'number' && Number.isFinite(v))) return [];
  let x = Math.floor(x1), y = Math.floor(y1);
  const bx = Math.floor(x2), by = Math.floor(y2);
  const nx = Math.abs(bx - x), ny = Math.abs(by - y);
  const sx = bx > x ? 1 : -1, sy = by > y ? 1 : -1;
  const out = [{ x, y }];
  let ix = 0, iy = 0;
  while ((ix < nx || iy < ny) && out.length < TRENCH.maxLine) {
    // Askel sille akselille, jonka seuraava ruudun reuna ylittyy ensin (tasapelissä y).
    if ((0.5 + ix) * ny < (0.5 + iy) * nx) { x += sx; ix++; } else { y += sy; iy++; }
    out.push({ x, y });
  }
  return out;
}

/** Voiko ruutuun kaivaa hautaa (ei joki eikä silta). */
export function diggable(terrain) {
  return terrain !== T.JOKI && terrain !== T.SILTA;
}

/**
 * Jalkaväkikohteen vahinkokerroin.
 * terrain = kohteen ruudun maasto, trench = kohteen ruudun hautataso 0..1,
 * shooterDist = ampujan etäisyys, moving = liikkuuko kohde.
 */
export function damageMult(terrain, trench, shooterDist, moving) {
  const base = COVER[terrain];
  let c = base + (TRENCH.cover - base) * trench;
  if (shooterDist <= TRENCH.closeRange) c = Math.max(c, TRENCH.closeMin);
  if (moving && trench < TRENCH.openThreshold) c *= TRENCH.openMoveMult;
  return c;
}

/** Luo pelitilan liikkumishintataulut (kopiot kartan staattisista tauluista). */
export function makeMoveCost(map) {
  const out = {};
  for (const mode of ['jalkavaki', 'kuormaauto']) {
    const base = costTable(map, mode);
    let minCost = base.minCost;
    if (mode === 'jalkavaki') minCost = Math.min(minCost, 1 / TRENCH.infantrySpeed);
    out[mode] = { cost: new Float32Array(base.cost), minCost };
  }
  return out;
}

/** Päivittää ruudun i liikkumishinnat hautatason mukaan. */
export function refreshTileCost(state, i) {
  const { map, trench, moveCost } = state;
  const terr = map.terrain[i];
  const inf = INFANTRY.speed[terr];
  moveCost.jalkavaki.cost[i] = trench[i] >= 1 ? 1 / TRENCH.infantrySpeed : 1 / inf;
  const tr = TRUCK.speed[terr];
  const blocked = trench[i] >= TRENCH.truckBlock && terr !== T.TIE;
  moveCost.kuormaauto.cost[i] = tr > 0 && !blocked ? 1 / tr : Infinity;
}

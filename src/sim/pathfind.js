// A*-reitinhaku ruudukossa. Binäärikeko, uudelleenkäytettävät typed array -puskurit.
// 8-suuntainen haku ei oikaise kulmia läpäisemättömien ruutujen kautta.
// Hinta on kulkuaika (s/ruutu), joten maasto vaikuttaa hintaan.

import { INFANTRY, TRUCK } from './config.js';

const SQRT2 = Math.SQRT2;

// --- Puskurit kokoa kohden -------------------------------------------------
const bufferCache = new Map();
function buffers(w, h) {
  const key = w + 'x' + h;
  let b = bufferCache.get(key);
  if (!b) {
    const n = w * h;
    const cap = n * 8 + 16;
    b = {
      gen: 0,
      g: new Float64Array(n),
      parent: new Int32Array(n),
      seen: new Uint32Array(n),
      closed: new Uint32Array(n),
      heapI: new Int32Array(cap),
      heapF: new Float64Array(cap),
    };
    bufferCache.set(key, b);
  }
  b.gen = (b.gen + 1) >>> 0;
  if (b.gen === 0) { b.seen.fill(0); b.closed.fill(0); b.gen = 1; }
  return b;
}

// --- Liikkumistapakohtaiset hintataulut (s/ruutu, Infinity = ei pääse) ------
const costCache = new WeakMap();

/** Palauttaa hintataulun kartalle ja liikkumistavalle ('jalkavaki' | 'kuormaauto'). */
export function costTable(map, mode) {
  let entry = costCache.get(map);
  if (!entry) { entry = {}; costCache.set(map, entry); }
  if (!entry[mode]) {
    const speeds = mode === 'kuormaauto' ? TRUCK.speed : INFANTRY.speed;
    const n = map.w * map.h;
    const c = new Float32Array(n);
    let minC = Infinity;
    for (let i = 0; i < n; i++) {
      const s = speeds[map.terrain[i]];
      c[i] = s > 0 ? 1 / s : Infinity;
      if (c[i] < minC) minC = c[i];
    }
    entry[mode] = { cost: c, minCost: minC };
  }
  return entry[mode];
}

export function passable(map, mode, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return false;
  return Number.isFinite(costTable(map, mode).cost[ty * map.w + tx]);
}

/**
 * Yleinen A*. cost: Float32Array (Infinity = este). diag: 8- vai 4-suuntainen.
 * Palauttaa { nodes: number[] (alusta loppuun), reached } tai null, jos alku on kartan ulkopuolella.
 * Jos maaliin ei päästä, polku johtaa tutkituista ruuduista maalia lähimpään.
 */
export function astarGrid(w, h, cost, start, goal, diag, minCost) {
  const B = buffers(w, h);
  const { g, parent, seen, closed, heapI, heapF } = B;
  const gen = B.gen;
  let hs = 0;
  const gxT = goal % w, gyT = (goal / w) | 0;
  const heur = (i) => {
    const dx = Math.abs((i % w) - gxT), dy = Math.abs(((i / w) | 0) - gyT);
    return diag ? (Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy)) * minCost : (dx + dy) * minCost;
  };
  const push = (node, f) => {
    let k = hs++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p] <= f) break;
      heapI[k] = heapI[p]; heapF[k] = heapF[p]; k = p;
    }
    heapI[k] = node; heapF[k] = f;
  };
  const pop = () => {
    const top = heapI[0];
    hs--;
    if (hs > 0) {
      const ni = heapI[hs], nf = heapF[hs];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= hs) break;
        if (c + 1 < hs && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= nf) break;
        heapI[k] = heapI[c]; heapF[k] = heapF[c]; k = c;
      }
      heapI[k] = ni; heapF[k] = nf;
    }
    return top;
  };

  g[start] = 0; parent[start] = -1; seen[start] = gen;
  let best = start, bestH = heur(start), reached = false;
  push(start, bestH);
  while (hs > 0) {
    const cur = pop();
    if (closed[cur] === gen) continue;
    closed[cur] = gen;
    if (cur === goal) { best = cur; reached = true; break; }
    const hc = heur(cur);
    if (hc < bestH) { bestH = hc; best = cur; }
    const cx = cur % w, cy = (cur / w) | 0;
    const cc = cost[cur];
    const gc = g[cur];
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const isDiag = dx !== 0 && dy !== 0;
        if (isDiag && !diag) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= w) continue;
        const n = ny * w + nx;
        const cn = cost[n];
        if (cn === Infinity || closed[n] === gen) continue;
        if (isDiag && (cost[cy * w + nx] === Infinity || cost[ny * w + cx] === Infinity)) continue;
        const base = cc === Infinity ? cn : 0.5 * (cc + cn);
        const ng = gc + (isDiag ? SQRT2 : 1) * base;
        if (seen[n] !== gen || ng < g[n]) {
          seen[n] = gen; g[n] = ng; parent[n] = cur;
          push(n, ng + heur(n));
        }
      }
    }
  }
  const nodes = [];
  for (let i = best; i !== -1; i = parent[i]) nodes.push(i);
  nodes.reverse();
  return { nodes, reached };
}

/** Lähin läpäisevä ruutu pisteelle (x, y), haku renkaittain. Palauttaa indeksin tai -1. */
export function nearestPassable(map, cost, x, y, maxR = 40) {
  const { w, h } = map;
  const tx = Math.min(w - 1, Math.max(0, Math.floor(x)));
  const ty = Math.min(h - 1, Math.max(0, Math.floor(y)));
  if (cost[ty * w + tx] !== Infinity) return ty * w + tx;
  for (let r = 1; r <= maxR; r++) {
    let best = -1, bestD = Infinity;
    for (let yy = ty - r; yy <= ty + r; yy++) {
      if (yy < 0 || yy >= h) continue;
      const edge = yy === ty - r || yy === ty + r;
      for (let xx = tx - r; xx <= tx + r; xx += edge ? 1 : 2 * r) {
        if (xx < 0 || xx >= w) continue;
        const i = yy * w + xx;
        if (cost[i] === Infinity) continue;
        const d = (xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

/**
 * Hakee polun pisteestä (sx, sy) pisteeseen (gx, gy) liikkumistavalla mode.
 * table = { cost, minCost } korvaa kartan staattisen hintataulun (pelitilan hautakerroksen huomioiva taulu).
 * Palauttaa { points: [x, y, x, y, ...] (ei sisällä alkupistettä), reached, endX, endY } tai null.
 * reached = päästiinkö pyydettyyn (tai sitä lähimpään läpäisevään) ruutuun.
 */
export function findPath(map, sx, sy, gx, gy, mode, table) {
  const { w, h } = map;
  const { cost, minCost } = table || costTable(map, mode);
  const stx = Math.min(w - 1, Math.max(0, Math.floor(sx)));
  const sty = Math.min(h - 1, Math.max(0, Math.floor(sy)));
  const start = sty * w + stx;
  const goal = nearestPassable(map, cost, gx, gy);
  if (goal < 0) return null;
  const goalExact = goal === Math.floor(gy) * w + Math.floor(gx) && gx >= 0 && gy >= 0 && gx < w && gy < h;
  const { nodes, reached } = astarGrid(w, h, cost, start, goal, true, minCost);
  const points = [];
  for (let k = 1; k < nodes.length; k++) {
    points.push((nodes[k] % w) + 0.5, ((nodes[k] / w) | 0) + 0.5);
  }
  if (reached && goalExact) {
    if (points.length === 0) points.push(gx, gy);
    else { points[points.length - 2] = gx; points[points.length - 1] = gy; }
  }
  if (points.length === 0 && !reached) return null;
  const endX = points.length ? points[points.length - 2] : sx;
  const endY = points.length ? points[points.length - 1] : sy;
  return { points, reached, endX, endY };
}

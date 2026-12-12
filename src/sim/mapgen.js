// Karttageneraattori: joet, metsä, kotiasemat, tuotantopaikat ja tiet siemenestä.

import { MAP_W, MAP_H, T, MAPGEN } from './config.js';
import { makeRng } from './rng.js';
import { fbm } from './noise.js';
import { astarGrid } from './pathfind.js';

// Kylännimet nominatiivissa; genetiivi = nimi + 'n'.
const VILLAGES = [
  'Koivula', 'Mäkelä', 'Rantala', 'Niemelä', 'Harjula', 'Kivelä', 'Hakala', 'Peltola',
  'Ojala', 'Saarela', 'Honkala', 'Vuorela', 'Mattila', 'Jokela', 'Heikkilä', 'Kuusela',
  'Lehtola', 'Haapala', 'Salmela', 'Myllylä',
];

export const SITE_LABEL = { maatila: 'maatila', tehdas: 'ammustehdas', saha: 'saha' };
const SITE_TYPES = ['maatila', 'tehdas', 'saha'];

/**
 * Luo kartan. Palauttaa { map, sites }, missä map on sopimuksen mukainen staattinen kartta
 * ja sites = [{ x, y, type: 'maatila'|'tehdas'|'saha', name }] (ruutukoordinaatit, kokonaisluvut).
 */
export function generateMap(seed, w = MAP_W, h = MAP_H) {
  seed = seed >>> 0;
  const rng = makeRng(seed);
  const n = w * h;
  const terrain = new Uint8Array(n); // kaikki PELTO
  const idx = (x, y) => y * w + x;
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const setRiver = (x, y) => { if (inb(x, y)) terrain[idx(x, y)] = T.JOKI; };

  // --- Pääjoki pohjoisesta etelään -----------------------------------------
  const rseed = rng.int(1, 1e9);
  const x0 = w / 2 + rng.range(-0.1 * w, 0.1 * w);
  const riverX = new Int32Array(h);
  const riverW = new Int32Array(h);
  let prev = -1;
  for (let y = 0; y < h; y++) {
    const cx = Math.round(x0 + (fbm(y * 0.035, 0.5, rseed, 3) - 0.5) * MAPGEN.riverMeander);
    const width = 2 + (fbm(y * 0.09, 7.5, rseed + 1, 2) > 0.62 ? 1 : 0);
    riverX[y] = cx; riverW[y] = width;
    const a = prev < 0 ? cx : Math.min(prev, cx);
    const b = prev < 0 ? cx : Math.max(prev, cx);
    for (let x = a; x <= b + width - 1; x++) setRiver(x, y);
    prev = cx;
  }

  // --- Sivujoki (50 %) länsi- tai itäreunalta ------------------------------
  let trib = null; // { side, ys: Map x->y }
  if (rng() < 0.5) {
    const side = rng() < 0.5 ? 0 : 1; // 0 = länsi, 1 = itä
    const tseed = rng.int(1, 1e9);
    const y0 = rng.int(Math.floor(0.2 * h), Math.floor(0.8 * h));
    const ys = new Map();
    let py = -1;
    for (let k = 0; k < w; k++) {
      const x = side === 0 ? k : w - 1 - k;
      const y = Math.max(2, Math.min(h - 3, Math.round(y0 + (fbm(k * 0.05, 3.3, tseed, 3) - 0.5) * MAPGEN.tribMeander)));
      const reached = side === 0 ? x >= riverX[y] : x <= riverX[y] + riverW[y] - 1;
      if (reached) break;
      const a = py < 0 ? y : Math.min(py, y), b = py < 0 ? y : Math.max(py, y);
      for (let yy = a; yy <= b; yy++) setRiver(x, yy);
      if (fbm(k * 0.12, 9.1, tseed + 7, 2) > 0.55) setRiver(x, y + 1);
      ys.set(x, y);
      py = y;
    }
    trib = { side, ys };
  }

  // --- Kotiasemat ------------------------------------------------------------
  const riverInBox = (x0b, x1b, y0b, y1b) => {
    let c = 0;
    for (let y = y0b; y <= y1b; y++) for (let x = x0b; x <= x1b; x++) if (inb(x, y) && terrain[idx(x, y)] === T.JOKI) c++;
    return c;
  };
  const stations = [];
  for (let p = 0; p < 2; p++) {
    const sx = p === 0 ? 2 : w - 3;
    const bx0 = p === 0 ? 0 : w - 15, bx1 = p === 0 ? 14 : w - 1;
    let bestY = -1, bestC = Infinity;
    for (let tries = 0; tries < 200; tries++) {
      const y = rng.int(Math.floor(0.25 * h), Math.floor(0.75 * h));
      const c = riverInBox(bx0, bx1, y - 7, y + 7);
      if (c < bestC) { bestC = c; bestY = y; }
      if (c === 0) break;
    }
    stations.push({ x: sx, y: bestY });
  }

  // --- Metsä persentiilikynnyksellä ----------------------------------------
  const fseed = rng.int(1, 1e9);
  const fv = new Float32Array(n);
  const vals = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = idx(x, y);
    const v = fbm(x * 0.075, y * 0.075, fseed, 4);
    fv[i] = v;
    if (terrain[i] !== T.JOKI) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const thr = vals[Math.floor((1 - MAPGEN.forestFraction) * vals.length)];
  for (let i = 0; i < n; i++) if (terrain[i] !== T.JOKI && fv[i] >= thr) terrain[i] = T.METSA;

  // --- Tuotantopaikat ----------------------------------------------------------
  const count = rng.int(MAPGEN.sitesMin, MAPGEN.sitesMax);
  const sites = [];
  let minDist = MAPGEN.siteMinDist, stDist = MAPGEN.siteStationMinDist;
  for (let attempt = 0; sites.length < count && attempt < 5000; attempt++) {
    if (attempt > 0 && attempt % 600 === 0) { minDist *= 0.8; stDist *= 0.85; }
    const x = rng.int(14, w - 15), y = rng.int(5, h - 6);
    if (riverInBox(x - 2, x + 2, y - 2, y + 2) > 0) continue;
    if (stations.some((s) => Math.hypot(s.x - x, s.y - y) < stDist)) continue;
    if (sites.some((s) => Math.hypot(s.x - x, s.y - y) < minDist)) continue;
    // Ensimmäiset kolme ovat eri tyyppejä, joten jokaista tyyppiä on vähintään yksi.
    const type = sites.length < SITE_TYPES.length ? SITE_TYPES[sites.length] : rng.pick(SITE_TYPES);
    sites.push({ x, y, type, name: '' });
  }
  const names = rng.shuffle(VILLAGES.slice());
  sites.forEach((s, k) => { s.name = `${names[k]}n ${SITE_LABEL[s.type]}`; });

  // Raivataan metsä asemien ja tuotantopaikkojen ympäriltä.
  const clear = (cx, cy, r) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (inb(x, y) && terrain[idx(x, y)] === T.METSA) terrain[idx(x, y)] = T.PELTO;
    }
  };
  for (const s of stations) clear(s.x, s.y, 3);
  for (const s of sites) clear(s.x, s.y, 1);

  // --- Tiet: pienin virittävä puu (Prim) ja 4-suuntainen A* -----------------
  const nodes = [...stations, ...sites];
  const inTree = new Array(nodes.length).fill(false);
  const edges = [];
  inTree[0] = true;
  for (let added = 1; added < nodes.length; added++) {
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      if (!inTree[i]) continue;
      for (let j = 0; j < nodes.length; j++) {
        if (inTree[j]) continue;
        const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        if (d < bd) { bd = d; bi = i; bj = j; }
      }
    }
    inTree[bj] = true;
    edges.push([bi, bj]);
  }
  const ROAD_COST = [1, 2.5, 7, 0.35, 0.35];
  const roadCost = new Float32Array(n);
  for (const [a, b] of edges) {
    for (let i = 0; i < n; i++) roadCost[i] = ROAD_COST[terrain[i]];
    const res = astarGrid(w, h, roadCost, idx(nodes[a].x, nodes[a].y), idx(nodes[b].x, nodes[b].y), false, 0.35);
    for (const i of res.nodes) {
      const t = terrain[i];
      terrain[i] = t === T.JOKI || t === T.SILTA ? T.SILTA : T.TIE;
    }
  }

  // --- Koristeellinen rautatie kotiasemalta reunaan -------------------------
  const rails = [];
  for (let x = 0; x <= 2; x++) rails.push({ x, y: stations[0].y });
  for (let x = w - 3; x <= w - 1; x++) rails.push({ x, y: stations[1].y });

  const map = { w, h, seed, terrain, stations, rails };
  return { map, sites, trib };
}

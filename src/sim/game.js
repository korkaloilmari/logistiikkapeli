// Huoltolinja – pelitila ja simulaatioaskel. Ei DOMia, ei window-oliota, ei Math.randomia.

import {
  T, TICK, TERRAIN_DAMAGE, STATION_NAMES, INFANTRY, TRUCK, STRUCT, DEPOT, REINFORCE,
  CARGO, START, ROUTE, VIEW,
} from './config.js';
import { rand, randRange } from './rng.js';
import { generateMap } from './mapgen.js';
import { findPath, costTable, nearestPassable } from './pathfind.js';

const EPS = 1e-6;

// ---------------------------------------------------------------------------
// Apufunktiot
// ---------------------------------------------------------------------------

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function newId(state) { return state.nextId++; }

export function addMessage(state, player, text) {
  const pl = state.players[player];
  pl.msgN++;
  pl.messages.push({ n: pl.msgN, time: state.time, text });
  if (pl.messages.length > VIEW.maxMessages) pl.messages.splice(0, pl.messages.length - VIEW.maxMessages);
}

function addEffect(state, type, x1, y1, x2, y2, owner) {
  state.effects.push({ id: newId(state), time: state.time, type, x1, y1, x2, y2, owner });
}

export function terrainAt(map, x, y) {
  const tx = Math.min(map.w - 1, Math.max(0, Math.floor(x)));
  const ty = Math.min(map.h - 1, Math.max(0, Math.floor(y)));
  return map.terrain[ty * map.w + tx];
}

function tileIndex(map, x, y) {
  const tx = Math.min(map.w - 1, Math.max(0, Math.floor(x)));
  const ty = Math.min(map.h - 1, Math.max(0, Math.floor(y)));
  return ty * map.w + tx;
}

export function structById(state, id) {
  for (const s of state.structures) if (s.id === id) return s;
  return null;
}
function routeById(state, id) {
  for (const r of state.routes) if (r.id === id) return r;
  return null;
}

/** Näkeekö pelaaja pisteen (x, y): vis-ruutu ja metsäsääntö. */
export function canSee(state, player, x, y) {
  const pl = state.players[player];
  const i = tileIndex(state.map, x, y);
  if (!pl.vis[i]) return false;
  if (state.map.terrain[i] === T.METSA && !pl.near[i]) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Luonti
// ---------------------------------------------------------------------------

function makePlayer(n) {
  return {
    messages: [],
    msgN: 0,
    counters: { komppania: 0, auto: 0, varikko: 0 },
    known: {},                       // structId -> { owner, built } viimeksi nähty
    vis: new Uint8Array(n),
    near: new Uint8Array(n),         // metsäsääntö: oma havainnoija enintään 3 ruudun päässä
  };
}

function makeStructure(state, type, tx, ty, owner, name) {
  const def = STRUCT[type];
  const s = {
    id: newId(state), type, name, tx, ty, x: tx + 0.5, y: ty + 0.5, owner,
    built: 1, capacity: def.capacity, stock: { ruoka: 0, ammukset: 0 }, capture: null,
  };
  state.structures.push(s);
  return s;
}

function spawnInfantry(state, owner, x, y) {
  const pl = state.players[owner];
  const num = ++pl.counters.komppania;
  const u = {
    id: newId(state), kind: 'jalkavaki', owner, name: `${num}. komppania`,
    x, y, heading: owner === 0 ? 0 : Math.PI,
    men: INFANTRY.men, morale: INFANTRY.moraleStart, food: INFANTRY.maxFood, ammo: INFANTRY.maxAmmo,
    state: 'valmiina', path: null, pathI: 0, stillTime: 0, entrenched: false,
    cooldown: randRange(state, 0, INFANTRY.fireInterval), lastFire: -999, lastHit: -999, fleeRetry: 0,
  };
  state.units.push(u);
  return u;
}

function spawnTruck(state, owner, x, y) {
  const pl = state.players[owner];
  const num = ++pl.counters.auto;
  const tr = {
    id: newId(state), owner, name: `Kuorma-auto ${num}`, x, y, heading: owner === 0 ? 0 : Math.PI,
    hp: TRUCK.hp, cargo: { ruoka: 0, ammukset: 0 }, route: null, phase: 'vapaa',
    path: null, pathI: 0, stall: 0, retry: 0,
  };
  state.trucks.push(tr);
  return tr;
}

/** Lähin läpäisevä piste (maa, ei joki) annetusta pisteestä. */
function landPoint(map, x, y) {
  const { cost } = costTable(map, 'kuormaauto');
  const i = nearestPassable(map, cost, x, y);
  if (i < 0) return { x, y };
  const tx = i % map.w, ty = (i / map.w) | 0;
  if (tx === Math.floor(x) && ty === Math.floor(y)) return { x, y };
  return { x: tx + 0.5, y: ty + 0.5 };
}

function clampToMap(map, x, y) {
  return { x: Math.min(map.w - 0.5, Math.max(0.5, x)), y: Math.min(map.h - 0.5, Math.max(0.5, y)) };
}

export function createGame(seed) {
  seed = (Number(seed) >>> 0);
  const { map, sites } = generateMap(seed);
  const n = map.w * map.h;
  const state = {
    seed,
    rng: (seed ^ 0xA5F1523D) >>> 0,
    time: 0,
    nextId: 1,
    winner: null,
    map,
    players: [makePlayer(n), makePlayer(n)],
    units: [],
    trucks: [],
    structures: [],
    routes: [],
    queue: [],
    effects: [],
  };

  for (let p = 0; p < 2; p++) {
    const st = map.stations[p];
    const s = makeStructure(state, 'kotiasema', st.x, st.y, p, STATION_NAMES[p]);
    s.stock.ruoka = START.stationStock.ruoka;
    s.stock.ammukset = START.stationStock.ammukset;
  }
  for (const site of sites) {
    const s = makeStructure(state, site.type, site.x, site.y, null, site.name);
    s.stock.ruoka = START.siteStock.ruoka;
    s.stock.ammukset = START.siteStock.ammukset;
  }

  for (let p = 0; p < 2; p++) {
    const st = map.stations[p];
    const dir = p === 0 ? 1 : -1;
    const cx = st.x + 0.5 + dir * START.companyOffset;
    for (let k = 0; k < START.companies; k++) {
      const oy = (k - (START.companies - 1) / 2) * 3;
      const pt = landPoint(map, cx, Math.min(map.h - 0.5, Math.max(0.5, st.y + 0.5 + oy)));
      spawnInfantry(state, p, pt.x, pt.y);
    }
    for (let k = 0; k < START.trucks; k++) {
      const pt = landPoint(map, st.x + 0.5 + dir * 1.2, st.y + 0.5 + (k - 1) * 1.2);
      spawnTruck(state, p, pt.x, pt.y);
    }
  }

  // Kotiasemat ja tuotantopaikat tunnetaan alusta asti.
  for (let p = 0; p < 2; p++) {
    for (const s of state.structures) state.players[p].known[s.id] = { owner: s.owner, built: s.built };
  }
  computeVisibility(state);
  return state;
}

// ---------------------------------------------------------------------------
// Näkyvyys
// ---------------------------------------------------------------------------

function stamp(map, arr, x, y, r) {
  const { w, h } = map;
  const r2 = r * r;
  const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(h - 1, Math.floor(y + r));
  const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(w - 1, Math.floor(x + r));
  for (let ty = y0; ty <= y1; ty++) {
    const dy = ty + 0.5 - y;
    const row = ty * w;
    for (let tx = x0; tx <= x1; tx++) {
      const dx = tx + 0.5 - x;
      if (dx * dx + dy * dy <= r2) arr[row + tx] = 1;
    }
  }
}

export function computeVisibility(state) {
  const { map } = state;
  const fr = INFANTRY.forestSpotRange;
  for (let p = 0; p < 2; p++) {
    const pl = state.players[p];
    pl.vis.fill(0);
    pl.near.fill(0);
    for (const u of state.units) {
      if (u.owner !== p) continue;
      stamp(map, pl.vis, u.x, u.y, INFANTRY.sight);
      stamp(map, pl.near, u.x, u.y, fr);
    }
    for (const t of state.trucks) {
      if (t.owner !== p) continue;
      stamp(map, pl.vis, t.x, t.y, TRUCK.sight);
      stamp(map, pl.near, t.x, t.y, fr);
    }
    for (const s of state.structures) {
      if (s.owner !== p) continue;
      stamp(map, pl.vis, s.x, s.y, STRUCT[s.type].sight * (s.built >= 1 ? 1 : 0.5));
      stamp(map, pl.near, s.x, s.y, fr);
    }
  }
}

// ---------------------------------------------------------------------------
// Liike
// ---------------------------------------------------------------------------

/** Liikuttaa oliota polkua pitkin dt sekunnin ajan. Palauttaa true, jos liikkui. */
function advance(map, ent, speeds, dt) {
  if (!ent.path) return false;
  let budget = dt;
  let moved = false;
  while (budget > EPS && ent.path) {
    const tx = ent.path[ent.pathI], ty = ent.path[ent.pathI + 1];
    let sp = speeds[terrainAt(map, ent.x, ent.y)];
    if (!(sp > 0)) sp = 0.25; // ei pitäisi tapahtua; varmistetaan ettei jumiuduta
    const dx = tx - ent.x, dy = ty - ent.y;
    const d = Math.hypot(dx, dy);
    if (d > EPS) ent.heading = Math.atan2(dy, dx);
    const maxMove = sp * budget;
    if (d <= maxMove) {
      ent.x = tx; ent.y = ty;
      budget -= d / sp;
      ent.pathI += 2;
      if (ent.pathI >= ent.path.length) { ent.path = null; ent.pathI = 0; }
    } else {
      ent.x += (dx / d) * maxMove;
      ent.y += (dy / d) * maxMove;
      budget = 0;
    }
    moved = true;
  }
  return moved;
}

function setPath(state, ent, gx, gy, mode) {
  const res = findPath(state.map, ent.x, ent.y, gx, gy, mode);
  if (!res || res.points.length === 0) { ent.path = null; ent.pathI = 0; return res; }
  ent.path = res.points;
  ent.pathI = 0;
  return res;
}

// ---------------------------------------------------------------------------
// Askel
// ---------------------------------------------------------------------------

export function step(state, dt = TICK) {
  if (!(dt > 0)) return;
  state.time += dt;
  if (state.winner !== null) { pruneEffects(state); return; }

  stepQueue(state);
  stepProduction(state, dt);
  assignRoutes(state);
  stepTrucks(state, dt);
  stepInfantry(state, dt);
  computeVisibility(state);
  stepCombat(state, dt);
  stepCasualties(state);
  stepCapture(state, dt);
  stepConstruction(state, dt);
  updateKnowledge(state);
  pruneEffects(state);
}

function pruneEffects(state) {
  const limit = state.time - VIEW.effectAge;
  let k = 0;
  while (k < state.effects.length && state.effects[k].time < limit) k++;
  if (k > 0) state.effects.splice(0, k);
}

function stepQueue(state) {
  if (!state.queue.length) return;
  const keep = [];
  for (const q of state.queue) {
    if (q.eta > state.time + EPS) { keep.push(q); continue; }
    const station = state.structures.find((s) => s.type === 'kotiasema' && s.owner === q.owner);
    if (!station) continue;
    const dir = q.owner === 0 ? 1 : -1;
    if (q.tyyppi === 'jalkavaki') {
      const pt = landPoint(state.map, station.x + dir * 3, station.y + randRange(state, -2, 2));
      const u = spawnInfantry(state, q.owner, pt.x, pt.y);
      addMessage(state, q.owner, `${u.name} saapui kotiasemalle`);
    } else {
      const pt = landPoint(state.map, station.x + dir * 1.2, station.y + randRange(state, -1.2, 1.2));
      const tr = spawnTruck(state, q.owner, pt.x, pt.y);
      addMessage(state, q.owner, `${tr.name} saapui kotiasemalle`);
    }
  }
  state.queue = keep;
}

function stepProduction(state, dt) {
  for (const s of state.structures) {
    if (s.owner === null || s.built < 1) continue;
    const prod = STRUCT[s.type].prod;
    s.stock.ruoka = Math.min(s.capacity, s.stock.ruoka + prod.ruoka * dt);
    s.stock.ammukset = Math.min(s.capacity, s.stock.ammukset + prod.ammukset * dt);
  }
}

// --- Reitit ja kuorma-autot --------------------------------------------------

function truckIsFree(tr) { return tr.route === null && !tr.path; }

function releaseTruck(tr) {
  tr.route = null; tr.phase = 'vapaa'; tr.path = null; tr.pathI = 0; tr.stall = 0; tr.retry = 0;
}

function assignRoutes(state) {
  for (const r of state.routes) {
    const assigned = [];
    for (const tr of state.trucks) if (tr.route === r.id) assigned.push(tr);
    while (assigned.length > r.autoja) releaseTruck(assigned.pop());
    if (assigned.length < r.autoja) {
      const src = structById(state, r.mista);
      while (assigned.length < r.autoja) {
        let best = null, bd = Infinity;
        for (const tr of state.trucks) {
          if (tr.owner !== r.owner || !truckIsFree(tr)) continue;
          const d = dist(tr.x, tr.y, src.x, src.y);
          if (d < bd) { bd = d; best = tr; }
        }
        if (!best) break;
        best.route = r.id; best.phase = 'lastaamaan'; best.path = null; best.stall = 0; best.retry = 0;
        assigned.push(best);
      }
    }
    r.kaytossa = assigned.length;
  }
}

/** Ohjaa auton rakennukselle. Palauttaa true, kun auto on perillä. */
function truckGoTo(state, tr, r, s, dt) {
  if (tr.path) {
    advance(state.map, tr, TRUCK.speed, dt);
    if (tr.path) return false;
  }
  if (dist(tr.x, tr.y, s.x, s.y) <= TRUCK.maxEndpointGap) return true;
  if (tr.retry > 0) { tr.retry -= dt; return false; }
  const res = setPath(state, tr, s.x, s.y, 'kuormaauto');
  if (!res || dist(res.endX, res.endY, s.x, s.y) > TRUCK.maxEndpointGap) {
    tr.path = null;
    r.blocked = true;
    tr.retry = TRUCK.blockedRetry;
    return false;
  }
  r.blocked = false;
  return !tr.path && dist(tr.x, tr.y, s.x, s.y) <= TRUCK.maxEndpointGap;
}

function loadTruck(tr, src, lasti, dt) {
  const cap = TRUCK.capacity;
  const budget = TRUCK.loadRate * dt;
  const c = tr.cargo;
  let free = cap - c.ruoka - c.ammukset;
  let loaded = 0;
  const take = (key, want) => {
    const a = Math.max(0, Math.min(want, free, src.stock[key]));
    if (a > 0) { src.stock[key] -= a; c[key] += a; free -= a; loaded += a; }
  };
  let full;
  if (lasti === 'molemmat') {
    const half = cap / 2;
    take('ruoka', Math.min(budget / 2, half - c.ruoka));
    take('ammukset', Math.min(budget / 2, half - c.ammukset));
    full = free <= EPS || (c.ruoka >= half - EPS && c.ammukset >= half - EPS);
  } else {
    take(lasti, budget);
    full = free <= EPS;
  }
  return { loaded, full };
}

function unloadTruck(tr, dst, dt) {
  let budget = TRUCK.loadRate * dt;
  let moved = 0;
  for (const key of ['ruoka', 'ammukset']) {
    const room = dst.capacity - dst.stock[key];
    const a = Math.max(0, Math.min(budget, tr.cargo[key], room));
    if (a > 0) { tr.cargo[key] -= a; dst.stock[key] += a; budget -= a; moved += a; }
    if (tr.cargo[key] < EPS) tr.cargo[key] = 0;
  }
  return moved;
}

function stepTrucks(state, dt) {
  for (const tr of state.trucks) {
    let r = tr.route !== null ? routeById(state, tr.route) : null;
    if (tr.route !== null && !r) { releaseTruck(tr); }
    if (!r) {
      if (tr.path) advance(state.map, tr, TRUCK.speed, dt);
      continue;
    }
    const src = structById(state, r.mista);
    const dst = structById(state, r.minne);
    switch (tr.phase) {
      case 'vapaa':
        tr.phase = 'lastaamaan';
        break;
      case 'lastaamaan':
        if (truckGoTo(state, tr, r, src, dt)) { tr.phase = 'lastaa'; tr.stall = 0; }
        break;
      case 'lastaa': {
        let res = { loaded: 0, full: false };
        if (src.built >= 1) res = loadTruck(tr, src, r.lasti, dt);
        const total = tr.cargo.ruoka + tr.cargo.ammukset;
        if (res.loaded > EPS) tr.stall = 0; else tr.stall += dt;
        if (res.full || (tr.stall >= TRUCK.partialWait && total > EPS)) {
          tr.phase = 'viemassa'; tr.stall = 0; tr.path = null; tr.retry = 0;
        }
        break;
      }
      case 'viemassa':
        if (truckGoTo(state, tr, r, dst, dt)) { tr.phase = 'purkaa'; tr.stall = 0; }
        break;
      case 'purkaa': {
        let moved = 0;
        if (dst.built >= 1) moved = unloadTruck(tr, dst, dt);
        const total = tr.cargo.ruoka + tr.cargo.ammukset;
        if (moved > EPS) tr.stall = 0; else tr.stall += dt;
        if (total <= EPS || tr.stall >= TRUCK.partialWait) {
          tr.phase = 'lastaamaan'; tr.stall = 0; tr.path = null; tr.retry = 0;
        }
        break;
      }
      default:
        tr.phase = 'lastaamaan';
    }
  }
}

// --- Jalkaväki ---------------------------------------------------------------

function nearestOwnStructure(state, owner, x, y, needBuilt) {
  let best = null, bd = Infinity;
  for (const s of state.structures) {
    if (s.owner !== owner) continue;
    if (needBuilt && s.built < 1) continue;
    const d = dist(x, y, s.x, s.y);
    if (d < bd) { bd = d; best = s; }
  }
  return best ? { s: best, d: bd } : null;
}

function resupply(state, u, dt) {
  const needF = INFANTRY.maxFood - u.food, needA = INFANTRY.maxAmmo - u.ammo;
  if (needF <= EPS && needA <= EPS) return;
  let best = null, bd = Infinity;
  for (const s of state.structures) {
    if (s.owner !== u.owner || s.built < 1) continue;
    if (s.stock.ruoka <= EPS && s.stock.ammukset <= EPS) continue;
    const d = dist(u.x, u.y, s.x, s.y);
    if (d <= INFANTRY.resupplyRange && d < bd) { bd = d; best = s; }
  }
  if (!best) return;
  const rate = INFANTRY.resupplyRate * dt;
  const f = Math.max(0, Math.min(rate, needF, best.stock.ruoka));
  const a = Math.max(0, Math.min(rate, needA, best.stock.ammukset));
  best.stock.ruoka -= f; u.food += f;
  best.stock.ammukset -= a; u.ammo += a;
}

function startFlee(state, u) {
  const ns = nearestOwnStructure(state, u.owner, u.x, u.y, false);
  u.fleeRetry = 3;
  if (!ns) { u.path = null; return; }
  if (ns.d <= INFANTRY.resupplyRange * 0.8) { u.path = null; return; }
  const gx = ns.s.x + randRange(state, -1.2, 1.2), gy = ns.s.y + randRange(state, -1.2, 1.2);
  const c = clampToMap(state.map, gx, gy);
  setPath(state, u, c.x, c.y, 'jalkavaki');
}

function stepInfantry(state, dt) {
  for (const u of state.units) {
    resupply(state, u, dt);
    const strength = u.men / INFANTRY.men;
    u.food -= INFANTRY.foodPerSec * strength * dt;
    if (u.food <= 0) {
      u.food = 0;
      u.morale -= INFANTRY.moraleStarve * dt;
    } else if (state.time - u.lastHit >= INFANTRY.moraleRegenDelay) {
      u.morale = Math.min(INFANTRY.moraleMax, u.morale + INFANTRY.moraleRegen * dt);
    }

    if (u.state === 'pakenee' && !u.path) {
      u.fleeRetry -= dt;
      if (u.fleeRetry <= 0) startFlee(state, u);
    }

    const moved = advance(state.map, u, INFANTRY.speed, dt);
    if (moved || u.path) { u.stillTime = 0; u.entrenched = false; }
    else {
      u.stillTime += dt;
      if (u.stillTime >= INFANTRY.entrenchTime) u.entrenched = true;
    }
    if (u.state !== 'pakenee') {
      if (u.path) u.state = 'liikkuu';
      else if (state.time - u.lastFire < INFANTRY.combatStateTime) u.state = 'taistelee';
      else u.state = 'valmiina';
    }
  }
}

// --- Taistelu ----------------------------------------------------------------

function stepCombat(state, dt) {
  const range2 = INFANTRY.range * INFANTRY.range;
  for (const u of state.units) {
    if (u.cooldown > 0) u.cooldown -= dt;
    if (u.state === 'pakenee' || u.men < 1) continue;
    if (u.cooldown > 0 || u.ammo < INFANTRY.ammoPerShot - EPS) continue;

    let target = null, isTruck = false, bd = Infinity;
    for (const e of state.units) {
      if (e.owner === u.owner || e.men < 1) continue;
      const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2;
      if (d2 > range2 || d2 >= bd) continue;
      if (!canSee(state, u.owner, e.x, e.y)) continue;
      bd = d2; target = e; isTruck = false;
    }
    for (const e of state.trucks) {
      if (e.owner === u.owner || e.hp <= 0) continue;
      const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2;
      if (d2 > range2 || d2 >= bd) continue;
      if (!canSee(state, u.owner, e.x, e.y)) continue;
      bd = d2; target = e; isTruck = true;
    }
    if (!target) continue;

    const moraleMul = 0.4 + 0.6 * Math.max(0, u.morale) / 100;
    let kills = INFANTRY.killsPerShot * (u.men / INFANTRY.men) * moraleMul;
    if (u.path) kills *= INFANTRY.movingFireMult;
    kills *= TERRAIN_DAMAGE[terrainAt(state.map, target.x, target.y)];
    if (!isTruck && target.entrenched) kills *= INFANTRY.entrenchedMult;
    kills *= randRange(state, INFANTRY.randMin, INFANTRY.randMax);

    u.ammo = Math.max(0, u.ammo - INFANTRY.ammoPerShot);
    u.cooldown += INFANTRY.fireInterval;
    if (u.cooldown <= 0) u.cooldown = INFANTRY.fireInterval;
    u.lastFire = state.time;
    addEffect(state, 'laukaus', u.x, u.y, target.x, target.y, u.owner);

    if (isTruck) {
      target.hp -= kills;
    } else {
      const lost = Math.min(kills, target.men);
      target.men -= lost;
      target.morale -= INFANTRY.moralePerMan * lost;
      target.lastHit = state.time;
    }
  }
}

function stepCasualties(state) {
  // Autot
  let anyDead = false;
  for (const tr of state.trucks) {
    if (tr.hp > 0) continue;
    anyDead = true;
    addEffect(state, 'rajahdys', tr.x, tr.y, tr.x, tr.y, tr.owner);
    addMessage(state, tr.owner, `${tr.name} tuhottiin`);
    if (canSee(state, 1 - tr.owner, tr.x, tr.y)) addMessage(state, 1 - tr.owner, 'Vihollisen kuorma-auto tuhottiin');
  }
  if (anyDead) state.trucks = state.trucks.filter((t) => t.hp > 0);

  // Jalkaväki
  anyDead = false;
  for (const u of state.units) {
    if (u.men < 1) {
      anyDead = true; u.dead = true;
      addMessage(state, u.owner, `${u.name} tuhoutui`);
      if (canSee(state, 1 - u.owner, u.x, u.y)) addMessage(state, 1 - u.owner, 'Vihollisen komppania tuhottiin');
      continue;
    }
    if (u.morale <= 0) {
      anyDead = true; u.dead = true;
      addMessage(state, u.owner, `${u.name} antautui`);
      // Vastapuoli saa tiedon vain, jos se näkee yksikön (ei vuotoa sumun alta).
      if (canSee(state, 1 - u.owner, u.x, u.y)) addMessage(state, 1 - u.owner, 'Vihollisen komppania antautui');
      continue;
    }
    if (u.state !== 'pakenee' && u.morale < INFANTRY.routMorale) {
      u.state = 'pakenee';
      u.entrenched = false; u.stillTime = 0;
      addMessage(state, u.owner, `${u.name} pakenee`);
      startFlee(state, u);
    } else if (u.state === 'pakenee' && u.morale >= INFANTRY.recoverMorale) {
      u.state = 'valmiina';
      u.path = null;
      addMessage(state, u.owner, `${u.name} toipui`);
    }
  }
  if (anyDead) state.units = state.units.filter((u) => !u.dead);
}

// --- Valtaus ja rakentaminen ---------------------------------------------------

function removeRoute(state, r, announce) {
  state.routes = state.routes.filter((x) => x !== r);
  for (const tr of state.trucks) if (tr.route === r.id) releaseTruck(tr);
  if (announce) {
    const a = structById(state, r.mista), b = structById(state, r.minne);
    addMessage(state, r.owner, `Reitti ${a ? a.name : '?'} → ${b ? b.name : '?'} poistettiin`);
  }
}

function captureStructure(state, s, by) {
  const prev = s.owner;
  s.owner = by;
  s.capture = null;
  addMessage(state, by, `${s.name} vallattiin`);
  if (prev !== null) {
    addMessage(state, prev, `${s.name} menetettiin`);
    for (const r of state.routes.slice()) {
      if (r.owner === prev && (r.mista === s.id || r.minne === s.id)) removeRoute(state, r, true);
    }
  }
  if (s.type === 'kotiasema' && prev !== null) {
    state.winner = by;
    addMessage(state, by, 'Vihollisen kotiasema vallattu – voitto!');
    addMessage(state, prev, 'Kotiasema menetetty – tappio');
  }
}

function stepCapture(state, dt) {
  const r2 = INFANTRY.captureRange * INFANTRY.captureRange;
  for (const s of state.structures) {
    let p0 = false, p1 = false;
    for (const u of state.units) {
      if (u.state === 'pakenee') continue;
      if ((u.x - s.x) ** 2 + (u.y - s.y) ** 2 > r2) continue;
      if (u.owner === 0) p0 = true; else p1 = true;
    }
    let capturer = null;
    if (s.owner === null) {
      if (p0 && !p1) capturer = 0; else if (p1 && !p0) capturer = 1;
    } else {
      const enemy = 1 - s.owner;
      const enemyHere = enemy === 0 ? p0 : p1;
      const ownHere = s.owner === 0 ? p0 : p1;
      if (enemyHere && !ownHere) capturer = enemy;
    }
    const rate = dt / STRUCT[s.type].captureTime;
    if (capturer !== null) {
      if (s.capture && s.capture.by !== capturer) {
        s.capture.progress -= 2 * rate;
        if (s.capture.progress <= 0) s.capture = { by: capturer, progress: 0 };
      } else {
        if (!s.capture) s.capture = { by: capturer, progress: 0 };
        s.capture.progress += rate;
        if (s.capture.progress >= 1) captureStructure(state, s, capturer);
      }
    } else if (s.capture) {
      s.capture.progress -= 2 * rate;
      if (s.capture.progress <= 0) s.capture = null;
    }
    if (state.winner !== null) return;
  }
}

function stepConstruction(state, dt) {
  const r2 = DEPOT.infantryRange * DEPOT.infantryRange;
  for (const s of state.structures) {
    if (s.built >= 1 || s.owner === null) continue;
    let ok = false;
    for (const u of state.units) {
      if (u.owner === s.owner && (u.x - s.x) ** 2 + (u.y - s.y) ** 2 <= r2) { ok = true; break; }
    }
    if (!ok) continue;
    s.built = Math.min(1, s.built + dt / STRUCT.varikko.buildTime);
    if (s.built >= 1) addMessage(state, s.owner, `${s.name} valmistui`);
  }
}

function updateKnowledge(state) {
  for (let p = 0; p < 2; p++) {
    const pl = state.players[p];
    for (const s of state.structures) {
      if (s.owner === p || pl.vis[tileIndex(state.map, s.x, s.y)]) {
        const k = pl.known[s.id];
        if (k) { k.owner = s.owner; k.built = s.built; }
        else pl.known[s.id] = { owner: s.owner, built: s.built };
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Komennot
// ---------------------------------------------------------------------------

export function canBuildDepot(state, player, x, y) {
  if (state.winner !== null) return { ok: false, error: 'Peli on päättynyt' };
  if (!isNum(x) || !isNum(y)) return { ok: false, error: 'Virheellinen sijainti' };
  const { map } = state;
  if (x < 0 || y < 0 || x >= map.w || y >= map.h) return { ok: false, error: 'Sijainti on kartan ulkopuolella' };
  const tx = Math.floor(x), ty = Math.floor(y);
  const cx = tx + 0.5, cy = ty + 0.5;
  const t = map.terrain[ty * map.w + tx];
  if (t === T.JOKI || t === T.SILTA) return { ok: false, error: 'Varikkoa ei voi rakentaa jokeen tai sillalle' };
  for (const s of state.structures) {
    if (dist(cx, cy, s.x, s.y) < DEPOT.minStructDist) return { ok: false, error: 'Liian lähellä toista rakennusta' };
  }
  let near = false;
  for (const u of state.units) {
    if (u.owner === player && dist(cx, cy, u.x, u.y) <= DEPOT.infantryRange) { near = true; break; }
  }
  if (!near) return { ok: false, error: `Oman jalkaväen on oltava enintään ${DEPOT.infantryRange} ruudun päässä` };
  return { ok: true };
}

function lookupOwned(state, player, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return { error: 'Ei valittuja yksiköitä' };
  const units = [], trucks = [];
  for (const id of ids) {
    const u = state.units.find((e) => e.id === id);
    if (u) {
      if (u.owner !== player) return { error: 'Yksikkö ei ole sinun' };
      units.push(u);
      continue;
    }
    const tr = state.trucks.find((e) => e.id === id);
    if (tr) {
      if (tr.owner !== player) return { error: 'Kuorma-auto ei ole sinun' };
      trucks.push(tr);
      continue;
    }
    // Tuntematon tunniste (esim. juuri tuhoutunut) ohitetaan.
  }
  if (!units.length && !trucks.length) return { error: 'Ei valittuja yksiköitä' };
  return { units, trucks };
}

function detachTruck(state, tr) {
  if (tr.route === null) return;
  const r = routeById(state, tr.route);
  if (r) r.autoja = Math.max(0, r.autoja - 1);
  releaseTruck(tr);
}

/** Muodostelman paikat pisteen (x, y) ympärille. */
function formationSlots(n, x, y, spacing) {
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const out = [];
  for (let k = 0; k < n; k++) {
    const c = k % cols, r = Math.floor(k / cols);
    out.push({ x: x + (c - (cols - 1) / 2) * spacing, y: y + (r - (rows - 1) / 2) * spacing });
  }
  return out;
}

function assignSlots(ents, slots) {
  const free = slots.slice();
  const res = [];
  for (const e of ents) {
    let bi = 0, bd = Infinity;
    for (let k = 0; k < free.length; k++) {
      const d = dist(e.x, e.y, free[k].x, free[k].y);
      if (d < bd) { bd = d; bi = k; }
    }
    res.push([e, free[bi]]);
    free.splice(bi, 1);
  }
  return res;
}

export function applyCommand(state, player, cmd) {
  if (player !== 0 && player !== 1) return { ok: false, error: 'Tuntematon pelaaja' };
  if (!cmd || typeof cmd !== 'object' || typeof cmd.t !== 'string') return { ok: false, error: 'Virheellinen komento' };
  if (state.winner !== null) return { ok: false, error: 'Peli on päättynyt' };
  const { map } = state;

  switch (cmd.t) {
    case 'liiku': {
      if (!isNum(cmd.x) || !isNum(cmd.y)) return { ok: false, error: 'Virheellinen kohde' };
      const found = lookupOwned(state, player, cmd.ids);
      if (found.error) return { ok: false, error: found.error };
      const units = found.units.filter((u) => u.state !== 'pakenee');
      if (!units.length && !found.trucks.length) return { ok: false, error: 'Pakenevat yksiköt eivät tottele' };
      const c = clampToMap(map, cmd.x, cmd.y);
      for (const [u, slot] of assignSlots(units, formationSlots(units.length, c.x, c.y, 1.6))) {
        const p = clampToMap(map, slot.x, slot.y);
        setPath(state, u, p.x, p.y, 'jalkavaki');
        if (u.path) u.state = 'liikkuu';
      }
      for (const [tr, slot] of assignSlots(found.trucks, formationSlots(found.trucks.length, c.x, c.y, 1.2))) {
        detachTruck(state, tr);
        const p = clampToMap(map, slot.x, slot.y);
        setPath(state, tr, p.x, p.y, 'kuormaauto');
      }
      return { ok: true };
    }
    case 'pysahdy': {
      const found = lookupOwned(state, player, cmd.ids);
      if (found.error) return { ok: false, error: found.error };
      for (const u of found.units) {
        if (u.state === 'pakenee') continue;
        u.path = null; u.pathI = 0; u.state = 'valmiina';
      }
      for (const tr of found.trucks) { detachTruck(state, tr); tr.path = null; tr.pathI = 0; }
      return { ok: true };
    }
    case 'rakennaVarikko': {
      const chk = canBuildDepot(state, player, cmd.x, cmd.y);
      if (!chk.ok) return chk;
      const pl = state.players[player];
      const num = ++pl.counters.varikko;
      const s = makeStructure(state, 'varikko', Math.floor(cmd.x), Math.floor(cmd.y), player, `Varikko ${num}`);
      s.built = 0;
      pl.known[s.id] = { owner: player, built: 0 };
      return { ok: true, id: s.id };
    }
    case 'pyyda': {
      if (cmd.tyyppi !== 'jalkavaki' && cmd.tyyppi !== 'kuormaauto') return { ok: false, error: 'Tuntematon joukkotyyppi' };
      const q = { id: newId(state), owner: player, tyyppi: cmd.tyyppi, eta: state.time + REINFORCE[cmd.tyyppi] };
      state.queue.push(q);
      return { ok: true, id: q.id };
    }
    case 'uusiReitti': {
      const a = structById(state, cmd.mista), b = structById(state, cmd.minne);
      if (!a || !b) return { ok: false, error: 'Tuntematon rakennus' };
      if (a.owner !== player || b.owner !== player) return { ok: false, error: 'Reitin päätepisteiden on oltava omia rakennuksia' };
      if (a === b) return { ok: false, error: 'Lähtö ja kohde ovat sama rakennus' };
      const lasti = cmd.lasti === undefined ? 'molemmat' : cmd.lasti;
      if (!CARGO.includes(lasti)) return { ok: false, error: 'Tuntematon lasti' };
      const r = { id: newId(state), owner: player, mista: a.id, minne: b.id, lasti, autoja: 1, kaytossa: 0, blocked: false };
      state.routes.push(r);
      return { ok: true, id: r.id };
    }
    case 'muutaReitti': {
      const r = routeById(state, cmd.reitti);
      if (!r) return { ok: false, error: 'Tuntematon reitti' };
      if (r.owner !== player) return { ok: false, error: 'Reitti ei ole sinun' };
      if (cmd.lasti !== undefined && !CARGO.includes(cmd.lasti)) return { ok: false, error: 'Tuntematon lasti' };
      if (cmd.autoja !== undefined) {
        if (!isNum(cmd.autoja) || cmd.autoja < 0 || cmd.autoja > ROUTE.maxTrucks) return { ok: false, error: `Autoja on oltava 0–${ROUTE.maxTrucks}` };
      }
      if (cmd.lasti !== undefined) r.lasti = cmd.lasti;
      if (cmd.autoja !== undefined) r.autoja = Math.round(cmd.autoja);
      return { ok: true };
    }
    case 'poistaReitti': {
      const r = routeById(state, cmd.reitti);
      if (!r) return { ok: false, error: 'Tuntematon reitti' };
      if (r.owner !== player) return { ok: false, error: 'Reitti ei ole sinun' };
      removeRoute(state, r, false);
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Tuntematon komento' };
  }
}

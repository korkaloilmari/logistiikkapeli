// Pelaajakohtainen näkymä. Ei vuoda vihollisen huoltotietoja eikä sumun alla olevia yksiköitä.

import { INFANTRY, VIEW, TRENCH, RESOURCES } from './config.js';
import { canSee } from './game.js';

const RES = RESOURCES.keys;
function copyRes(o) {
  const c = {};
  for (const k of RES) c[k] = o[k];
  return c;
}

const allVisCache = new Map();
function allVisible(n) {
  let a = allVisCache.get(n);
  if (!a) { a = new Uint8Array(n).fill(1); allVisCache.set(n, a); }
  return a;
}

export function getView(state, player, opts) {
  const revealAll = !!(opts && opts.revealAll);
  const { map, time } = state;
  const pl = state.players[player];
  const n = map.w * map.h;
  const see = revealAll ? () => true : (x, y) => canSee(state, player, x, y);
  const tileVis = revealAll
    ? () => true
    : (x, y) => pl.vis[Math.min(map.h - 1, Math.max(0, Math.floor(y))) * map.w + Math.min(map.w - 1, Math.max(0, Math.floor(x)))] === 1;

  const trenchAt = (x, y) => state.trench[Math.min(map.h - 1, Math.max(0, Math.floor(y))) * map.w + Math.min(map.w - 1, Math.max(0, Math.floor(x)))];

  const units = [];
  for (const u of state.units) {
    if (u.owner === player) {
      units.push({
        id: u.id, kind: u.kind, owner: u.owner, name: u.name, x: u.x, y: u.y, men: Math.ceil(u.men), heading: u.heading,
        inTrench: trenchAt(u.x, u.y) >= TRENCH.inTrench,
        morale: u.morale, food: u.food, ammo: u.ammo, supplies: u.supplies, state: u.state,
        firing: time - u.lastFire < INFANTRY.firingFlash, digging: u.digging,
      });
    } else if (see(u.x, u.y)) {
      units.push({
        id: u.id, kind: u.kind, owner: u.owner, name: 'Vihollisen joukkue', x: u.x, y: u.y,
        men: Math.ceil(u.men), heading: u.heading, inTrench: trenchAt(u.x, u.y) >= TRENCH.inTrench,
      });
    }
  }

  const trucks = [];
  for (const t of state.trucks) {
    if (t.owner === player) {
      trucks.push({
        id: t.id, owner: t.owner, name: t.name, x: t.x, y: t.y, heading: t.heading, hp: t.hp,
        cargo: copyRes(t.cargo), route: t.route, phase: t.phase,
      });
    } else if (see(t.x, t.y)) {
      trucks.push({ id: t.id, owner: t.owner, name: 'Vihollisen kuorma-auto', x: t.x, y: t.y, heading: t.heading, hp: t.hp });
    }
  }

  const structures = [];
  for (const s of state.structures) {
    if (s.owner === player) {
      structures.push({
        id: s.id, type: s.type, name: s.name, x: s.x, y: s.y, owner: s.owner, visible: true, built: s.built,
        capture: s.capture ? { by: s.capture.by, progress: s.capture.progress } : null,
        stock: copyRes(s.stock), capacity: s.capacity,
      });
      continue;
    }
    if (tileVis(s.x, s.y)) {
      structures.push({
        id: s.id, type: s.type, name: s.name, x: s.x, y: s.y, owner: s.owner, visible: true, built: s.built,
        capture: s.capture ? { by: s.capture.by, progress: s.capture.progress } : null,
      });
      continue;
    }
    const k = pl.known[s.id];
    if (!k) continue;
    structures.push({
      id: s.id, type: s.type, name: s.name, x: s.x, y: s.y, owner: k.owner, visible: false, built: k.built, capture: null,
    });
  }

  const routes = [];
  for (const r of state.routes) {
    if (r.owner !== player) continue;
    routes.push({ id: r.id, mista: r.mista, minne: r.minne, lasti: r.lasti, autoja: r.autoja, kaytossa: r.kaytossa, blocked: r.blocked });
  }

  const queue = [];
  for (const q of state.queue) if (q.owner === player) queue.push({ id: q.id, tyyppi: q.tyyppi, eta: q.eta });

  const effects = [];
  const minT = time - VIEW.effectAge;
  for (const e of state.effects) {
    if (e.time < minT) continue;
    if (e.owner === player || see(e.x1, e.y1)) {
      effects.push({ id: e.id, time: e.time, type: e.type, x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, owner: e.owner });
    }
  }

  let trench;
  if (revealAll) {
    trench = new Uint8Array(n);
    for (let i = 0; i < n; i++) trench[i] = Math.round(state.trench[i] * 255);
  } else {
    trench = new Uint8Array(pl.trenchSeen);
  }

  return {
    time,
    me: player,
    winner: state.winner,
    vis: revealAll ? new Uint8Array(allVisible(n)) : new Uint8Array(pl.vis),
    trench,                                  // viimeksi nähty hautataso 0–255 (255 = valmis)
    plan: new Uint8Array(state.plan[player]),// vain omat suunnitelmat
    units,
    trucks,
    structures,
    routes,
    queue,
    effects,
    messages: pl.messages.slice(),
  };
}

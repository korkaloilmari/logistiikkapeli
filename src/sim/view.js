// Pelaajakohtainen näkymä. Ei vuoda vihollisen huoltotietoja eikä sumun alla olevia yksiköitä.

import { INFANTRY, VIEW } from './config.js';
import { canSee } from './game.js';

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

  const units = [];
  for (const u of state.units) {
    if (u.owner === player) {
      units.push({
        id: u.id, kind: u.kind, owner: u.owner, name: u.name, x: u.x, y: u.y, men: Math.ceil(u.men), heading: u.heading,
        morale: u.morale, food: u.food, ammo: u.ammo, state: u.state, entrenched: u.entrenched,
        firing: time - u.lastFire < INFANTRY.firingFlash,
      });
    } else if (see(u.x, u.y)) {
      units.push({
        id: u.id, kind: u.kind, owner: u.owner, name: 'Vihollisen komppania', x: u.x, y: u.y,
        men: Math.ceil(u.men), heading: u.heading,
      });
    }
  }

  const trucks = [];
  for (const t of state.trucks) {
    if (t.owner === player) {
      trucks.push({
        id: t.id, owner: t.owner, name: t.name, x: t.x, y: t.y, heading: t.heading, hp: t.hp,
        cargo: { ruoka: t.cargo.ruoka, ammukset: t.cargo.ammukset }, route: t.route, phase: t.phase,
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
        stock: { ruoka: s.stock.ruoka, ammukset: s.stock.ammukset }, capacity: s.capacity,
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

  return {
    time,
    me: player,
    winner: state.winner,
    vis: revealAll ? new Uint8Array(allVisible(n)) : new Uint8Array(pl.vis),
    units,
    trucks,
    structures,
    routes,
    queue,
    effects,
    messages: pl.messages.slice(),
  };
}

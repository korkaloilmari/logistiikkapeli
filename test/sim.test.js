import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createGame, step, applyCommand, getView, canBuildDepot, trenchLine, TICK, T, MAP_W, MAP_H,
  INFANTRY, TRUCK, TRENCH, DEPOT, REINFORCE, RESOURCES, CARGO, STRUCT,
} from '../src/sim/index.js';
import { findPath, costTable } from '../src/sim/pathfind.js';
import { generateMap } from '../src/sim/mapgen.js';
import { makeMoveCost, refreshTileCost } from '../src/sim/trench.js';

// ---------------------------------------------------------------------------
// Apufunktiot
// ---------------------------------------------------------------------------

function run(state, seconds) {
  const n = Math.round(seconds / TICK);
  for (let i = 0; i < n; i++) step(state, TICK);
}

function station(state, p) {
  return state.structures.find((s) => s.type === 'kotiasema' && Math.floor(s.x) === state.map.stations[p].x);
}

/** Pakottaa alueen maastoksi (vain testejä varten). Päivittää myös liikkumisen hintataulut. */
function paint(state, cx, cy, r, terrain = T.PELTO) {
  const { map } = state;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (x >= 0 && y >= 0 && x < map.w && y < map.h) {
      map.terrain[y * map.w + x] = terrain;
      if (state.moveCost) refreshTileCost(state, y * map.w + x);
    }
  }
}

/** Asettaa ruudun hautatason suoraan (vain testejä varten). */
function setTrench(state, tx, ty, v) {
  const i = ty * state.map.w + tx;
  state.trench[i] = v;
  refreshTileCost(state, i);
}

function minStructDist(state, x, y) {
  let m = Infinity;
  for (const s of state.structures) m = Math.min(m, Math.hypot(s.x - x, s.y - y));
  return m;
}

/** Etsii maaruudun (ei joki eikä silta), joka on kaukana rakennuksista. */
function findLand(state, x0, x1, minDist) {
  const { map } = state;
  for (let y = 10; y < map.h - 10; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.terrain[y * map.w + x];
      if (t === T.JOKI || t === T.SILTA) continue;
      if (minStructDist(state, x + 0.5, y + 0.5) < minDist) continue;
      return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error('maaruutua ei löytynyt');
}

function findNaN(obj, path = 'state', seen = new Set()) {
  if (obj === null || typeof obj !== 'object' || seen.has(obj)) return null;
  if (ArrayBuffer.isView(obj)) return null;
  seen.add(obj);
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number' && Number.isNaN(v)) return `${path}.${k}`;
    if (typeof v === 'number' && !Number.isFinite(v) && k !== 'lastFire' && k !== 'lastHit') return `${path}.${k} = ${v}`;
    if (v && typeof v === 'object') {
      const r = findNaN(v, `${path}.${k}`, seen);
      if (r) return r;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Kartta ja reitinhaku
// ---------------------------------------------------------------------------

test('kartta on deterministinen siemenen perusteella', () => {
  const a = createGame(12345), b = createGame(12345), c = createGame(54321);
  assert.equal(a.map.w, MAP_W);
  assert.equal(a.map.h, MAP_H);
  assert.deepEqual(Array.from(a.map.terrain), Array.from(b.map.terrain));
  assert.deepEqual(a.map.stations, b.map.stations);
  assert.deepEqual(a.map.rails, b.map.rails);
  assert.deepEqual(a.structures, b.structures);
  assert.notDeepEqual(Array.from(a.map.terrain), Array.from(c.map.terrain));

  // Myös simulaatio on deterministinen samoilla komennoilla.
  for (const s of [a, b]) {
    const ids = s.units.filter((u) => u.owner === 0).map((u) => u.id);
    applyCommand(s, 0, { t: 'liiku', ids, x: 60, y: 32 });
    applyCommand(s, 0, { t: 'kaivaHauta', x1: s.units[0].x + 1, y1: s.units[0].y - 3, x2: s.units[0].x + 1, y2: s.units[0].y + 3 });
    run(s, 30);
  }
  assert.equal(JSON.stringify(a.units), JSON.stringify(b.units));
  assert.deepEqual(Array.from(a.trench), Array.from(b.trench));
  assert.equal(a.rng, b.rng);
});

test('kartan rakenne: kotiasemat, metsää noin 30 %, tuotantopaikat (myös saha) ja joki', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { map, sites } = generateMap(seed);
    assert.equal(map.stations[0].x, 2);
    assert.equal(map.stations[1].x, map.w - 3);
    let forest = 0, river = 0, bridge = 0;
    for (const t of map.terrain) { if (t === T.METSA) forest++; if (t === T.JOKI) river++; if (t === T.SILTA) bridge++; }
    const f = forest / map.terrain.length;
    assert.ok(f > 0.2 && f < 0.35, `metsää ${f}`);
    assert.ok(river > map.h * 2, 'pääjoki puuttuu');
    assert.ok(bridge >= 1, 'siltaa ei ole');
    assert.ok(sites.length >= 3 && sites.length <= 5, `tuotantopaikkoja ${sites.length}`);
    assert.ok(sites.some((s) => s.type === 'maatila'));
    assert.ok(sites.some((s) => s.type === 'tehdas'));
    assert.ok(sites.some((s) => s.type === 'saha'));
    for (const s of sites) assert.match(s.name, /^\S+n (maatila|ammustehdas|saha)$/);
  }
  const g = createGame(3);
  assert.equal(g.map.w, 120);
  assert.equal(g.map.h, 64);
  const saha = g.structures.find((s) => s.type === 'saha');
  assert.deepEqual(Object.keys(saha.stock), RESOURCES.keys);
  // Saha tuottaa vain tarvikkeita, kun se on omistettu.
  saha.owner = 0;
  const before = { ...saha.stock };
  run(g, 10);
  assert.ok(Math.abs(saha.stock.tarvikkeet - before.tarvikkeet - 10 * STRUCT.saha.prod.tarvikkeet) < 1e-6);
  assert.equal(saha.stock.ruoka, before.ruoka);
  assert.equal(saha.stock.ammukset, before.ammukset);
});

test('kuorma-autolla on reitti kotiasemalta toiselle 50 siemenellä', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { map } = generateMap(seed * 7919);
    const [a, b] = map.stations;
    const res = findPath(map, a.x + 0.5, a.y + 0.5, b.x + 0.5, b.y + 0.5, 'kuormaauto');
    assert.ok(res && res.reached, `siemen ${seed * 7919}: ei autoyhteyttä`);
    for (let k = 0; k < res.points.length; k += 2) {
      const t = map.terrain[Math.floor(res.points[k + 1]) * map.w + Math.floor(res.points[k])];
      assert.notEqual(t, T.JOKI, 'auto ajoi jokeen');
    }
  }
});

test('A* kiertää esteet eikä oikaise kulmia', () => {
  const w = 20, h = 12;
  const terrain = new Uint8Array(w * h);
  // Joki x=10, aukko (silta) vain kohdassa y=10.
  for (let y = 0; y < h; y++) terrain[y * w + 10] = T.JOKI;
  terrain[10 * w + 10] = T.SILTA;
  const map = { w, h, seed: 0, terrain, stations: [], rails: [] };
  const res = findPath(map, 2.5, 2.5, 17.5, 2.5, 'kuormaauto');
  assert.ok(res.reached);
  const { cost } = costTable(map, 'kuormaauto');
  let px = 2, py = 2, usedBridge = false;
  for (let k = 0; k < res.points.length; k += 2) {
    const x = Math.floor(res.points[k]), y = Math.floor(res.points[k + 1]);
    assert.notEqual(terrain[y * w + x], T.JOKI);
    if (x === 10 && y === 10) usedBridge = true;
    assert.ok(Math.abs(x - px) <= 1 && Math.abs(y - py) <= 1, 'hyppy polussa');
    if (x !== px && y !== py) {
      assert.ok(Number.isFinite(cost[py * w + x]) && Number.isFinite(cost[y * w + px]), 'kulman oikaisu');
    }
    px = x; py = y;
  }
  assert.ok(usedBridge, 'polku ei käyttänyt siltaa');
  assert.equal(res.endX, 17.5);
  assert.equal(res.endY, 2.5);

  // Diagonaalinen silta: kulmaa ei voi oikaista, joten ilman 4-suuntaista yhteyttä ei päästä yli.
  const t2 = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { t2[y * w + 10] = T.JOKI; t2[y * w + 11] = T.JOKI; }
  t2[5 * w + 10] = T.SILTA; t2[6 * w + 11] = T.SILTA;
  const map2 = { w, h, seed: 0, terrain: t2, stations: [], rails: [] };
  const r2 = findPath(map2, 2.5, 2.5, 17.5, 2.5, 'kuormaauto');
  assert.equal(r2.reached, false, 'diagonaalinen kulman oikaisu sallittiin');

  // Läpäisemätön kohde: haetaan lähin läpäisevä ruutu.
  const r3 = findPath(map, 2.5, 2.5, 10.5, 3.5, 'kuormaauto');
  assert.ok(r3.reached);
  assert.ok(Math.abs(r3.endX - 10.5) <= 1.01 && Math.abs(r3.endY - 3.5) <= 1.01);
  assert.notEqual(terrain[Math.floor(r3.endY) * w + Math.floor(r3.endX)], T.JOKI);

  // Jalkaväki kahlaa joen, mutta maasto vaikuttaa hintaan: metsäseinä kierretään.
  const t4 = new Uint8Array(w * h);
  for (let y = 0; y < h - 2; y++) t4[y * w + 10] = T.METSA;
  const map4 = { w, h, seed: 0, terrain: t4, stations: [], rails: [] };
  const r4 = findPath(map4, 5.5, 2.5, 15.5, 2.5, 'jalkavaki');
  assert.ok(r4.reached);
  // Metsä hidastaa (0.35 vs 0.55), mutta kierto on pitkä: suora läpimeno on halvempi.
  // Pitkä kalliimpi este (joki 0.12) kierretään sen sijaan.
  const t5 = new Uint8Array(w * h);
  for (let y = 0; y < 6; y++) t5[y * w + 10] = T.JOKI;
  const map5 = { w, h, seed: 0, terrain: t5, stations: [], rails: [] };
  const r5 = findPath(map5, 5.5, 2.5, 15.5, 2.5, 'jalkavaki');
  for (let k = 0; k < r5.points.length; k += 2) {
    assert.notEqual(t5[Math.floor(r5.points[k + 1]) * w + Math.floor(r5.points[k])], T.JOKI, 'jalkaväki kahlasi vaikka kierto oli halvempi');
  }
});

// ---------------------------------------------------------------------------
// Huolto ja moraali
// ---------------------------------------------------------------------------

test('ruuan loppuminen laskee moraalia, yksikkö pakenee ja lopulta antautuu', () => {
  const s = createGame(777);
  const home = station(s, 0);
  const u = s.units.find((x) => x.owner === 0);
  s.units = [u];
  const pos = findLand(s, home.x + 40, home.x + 60, 10);
  u.x = pos.x; u.y = pos.y;
  u.food = 0; u.morale = 30;
  const startDist = Math.hypot(u.x - home.x, u.y - home.y);

  let prevMorale = u.morale, fledAt = null, fleeDist = null;
  for (let i = 0; i < 2000 && s.units.length; i++) {
    step(s, TICK);
    if (!s.units.length) break;
    assert.ok(u.morale <= prevMorale + 1e-9, 'moraali nousi ilman ruokaa');
    prevMorale = u.morale;
    if (u.state === 'pakenee' && fledAt === null) fledAt = s.time;
    fleeDist = Math.hypot(u.x - home.x, u.y - home.y);
  }
  assert.ok(fledAt !== null, 'yksikkö ei paennut');
  assert.equal(s.units.length, 0, 'yksikkö ei antautunut');
  assert.ok(fleeDist < startDist - 3, 'pakeneva yksikkö ei liikkunut kohti omaa rakennusta');
  const texts = s.players[0].messages.map((m) => m.text);
  assert.ok(texts.includes('1. joukkue pakenee'), texts.join(' | '));
  assert.ok(texts.includes('1. joukkue antautui'), texts.join(' | '));
  assert.ok(texts.indexOf('1. joukkue pakenee') < texts.indexOf('1. joukkue antautui'));
  // Vihollinen ei näe yksikköä, joten se ei saa tietoa antautumisesta.
  assert.ok(!s.players[1].messages.some((m) => m.text.includes('antautui')));
});

test('pakeneva yksikkö ei tottele ja toipuu, kun moraali nousee', () => {
  const s = createGame(778);
  const home = station(s, 0);
  const u = s.units.find((x) => x.owner === 0);
  s.units = [u];
  u.x = home.x + 1.5; u.y = home.y;
  u.morale = 14;
  step(s, TICK);
  assert.equal(u.state, 'pakenee');
  const r = applyCommand(s, 0, { t: 'liiku', ids: [u.id], x: 50, y: 50 });
  assert.equal(r.ok, false);
  run(s, 120);
  assert.equal(u.state, 'valmiina');
  assert.ok(s.players[0].messages.some((m) => m.text === '1. joukkue toipui'));
});

test('yksikkö täydentää itsensä varikolta', () => {
  const s = createGame(31);
  const home = station(s, 0);
  // Kolme joukkuetta kantaa yhteensä 30 tarviketta, mikä riittää varikkoon.
  const [u, v, w] = s.units.filter((x) => x.owner === 0);
  s.units = [u, v, w];
  let depot = null;
  for (let dx = -6; dx <= 6 && !depot; dx++) for (let dy = -6; dy <= 6 && !depot; dy++) {
    const r = applyCommand(s, 0, { t: 'rakennaVarikko', x: u.x + dx, y: u.y + dy });
    if (r.ok) depot = s.structures.find((x) => x.id === r.id);
  }
  assert.ok(depot, 'varikkoa ei voitu rakentaa');
  assert.equal(depot.built, 0);
  assert.equal(depot.name, 'Varikko 1');
  for (const x of [u, v, w]) { x.x = depot.x + 2; x.y = depot.y; }
  run(s, 30.05);
  assert.equal(depot.built, 1);
  assert.ok(s.players[0].messages.some((m) => m.text === 'Varikko 1 valmistui'));
  s.units = [u];

  depot.stock.ruoka = 100; depot.stock.ammukset = 100; depot.stock.tarvikkeet = 100;
  u.x = depot.x + 1; u.y = depot.y; u.path = null;
  u.food = 0; u.ammo = 0; u.supplies = 0;
  run(s, 5);
  // 1/s kutakin resurssia (ruokaa myös kuluu vähän).
  assert.ok(u.food > 4.7 && u.food <= 5 + 1e-9, `ruoka ${u.food}`);
  assert.ok(u.ammo > 4.9 && u.ammo <= 5 + 1e-9, `ammukset ${u.ammo}`);
  assert.ok(u.supplies > 4.9 && u.supplies <= 5 + 1e-9, `tarvikkeet ${u.supplies}`);
  assert.ok(Math.abs(depot.stock.ammukset - (100 - u.ammo)) < 1e-6);
  run(s, 12);
  assert.ok(Math.abs(u.ammo - INFANTRY.maxAmmo) < 1e-6, 'ammukset eivät täyttyneet');
  assert.ok(Math.abs(u.supplies - INFANTRY.maxSupplies) < 1e-6, 'tarvikkeet eivät täyttyneet');
  // Kotiasema ei täydennä yksikköä yli 3 ruudun päästä.
  u.x = home.x + 6; u.y = home.y; u.food = 0;
  depot.stock.ruoka = 0;
  run(s, 2);
  assert.equal(u.food, 0);
});

test('reitillä kulkeva auto siirtää tavaraa varastosta toiseen', () => {
  const s = createGame(99);
  const home = station(s, 0);
  s.units = s.units.filter((u) => u.owner === 0);
  const u = s.units[0];
  let depot = null;
  for (let dx = 0; dx <= 6 && !depot; dx++) for (let dy = -6; dy <= 6 && !depot; dy++) {
    const r = applyCommand(s, 0, { t: 'rakennaVarikko', x: u.x + dx, y: u.y + dy });
    if (r.ok) depot = s.structures.find((x) => x.id === r.id);
  }
  assert.ok(depot);
  depot.built = 1;
  s.units = []; // ei kulutusta varikolta
  const r = applyCommand(s, 0, { t: 'uusiReitti', mista: home.id, minne: depot.id, lasti: 'kaikki' });
  assert.ok(r.ok);
  assert.ok(applyCommand(s, 0, { t: 'muutaReitti', reitti: r.id, autoja: 2 }).ok);
  const phases = new Set();
  for (let i = 0; i < 900; i++) {
    step(s, TICK);
    for (const tr of s.trucks) if (tr.route === r.id) phases.add(tr.phase);
  }
  const route = s.routes.find((x) => x.id === r.id);
  assert.equal(route.kaytossa, 2);
  assert.equal(route.blocked, false);
  for (const ph of ['lastaamaan', 'lastaa', 'viemassa', 'purkaa']) assert.ok(phases.has(ph), `vaihe ${ph} puuttuu`);
  // Lasti 'kaikki': kolmasosa kutakin resurssia.
  for (const k of RESOURCES.keys) assert.ok(depot.stock[k] >= TRUCK.capacity / 3 - 1e-6, `${k} varikolla ${depot.stock[k]}`);
  for (const t of s.trucks) for (const k of RESOURCES.keys) assert.ok(t.cargo[k] <= TRUCK.capacity / 3 + 1e-6);
  // Kokonaismäärä säilyy: kotiaseman tuotanto = varastot + lastit.
  for (const k of RESOURCES.keys) {
    const total = home.stock[k] + depot.stock[k] + s.trucks.reduce((a, t) => a + t.cargo[k], 0);
    const expect = Math.min(STRUCT.kotiasema.capacity, { ruoka: 300, ammukset: 200, tarvikkeet: 150 }[k] + STRUCT.kotiasema.prod[k] * s.time);
    assert.ok(Math.abs(total - expect) < 0.5, `${k} hävisi tai syntyi: ${total} vs ${expect}`);
  }

  // Lasti vain ammuksia.
  assert.ok(applyCommand(s, 0, { t: 'muutaReitti', reitti: r.id, lasti: 'ammukset', autoja: 1 }).ok);
  const food0 = depot.stock.ruoka;
  run(s, 120);
  assert.ok(depot.stock.ruoka <= food0 + TRUCK.capacity + 0.01, 'ruokaa kuljetettiin vaikka lasti oli ammukset');
  assert.equal(s.routes[0].kaytossa, 1);

  // Reitin poisto vapauttaa autot.
  assert.ok(applyCommand(s, 0, { t: 'poistaReitti', reitti: r.id }).ok);
  step(s, TICK);
  assert.ok(s.trucks.filter((t) => t.owner === 0).every((t) => t.route === null && t.phase === 'vapaa'));
});

test('lasti kaikki: auto tuo vain tarvittavaa, eikä ylijäämä estä seuraavaa kierrosta', () => {
  const s = createGame(99);
  const home = station(s, 0);
  const u = s.units.find((x) => x.owner === 0);
  let depot = null;
  for (let dx = 0; dx <= 6 && !depot; dx++) for (let dy = -6; dy <= 6 && !depot; dy++) {
    const r = applyCommand(s, 0, { t: 'rakennaVarikko', x: u.x + dx, y: u.y + dy });
    if (r.ok) depot = s.structures.find((x) => x.id === r.id);
  }
  assert.ok(depot);
  depot.built = 1;
  s.units = [];
  // Ruokaa ja tarvikkeita täynnä, ammukset lopussa.
  depot.stock.ruoka = depot.capacity; depot.stock.ammukset = 0; depot.stock.tarvikkeet = depot.capacity;
  const r = applyCommand(s, 0, { t: 'uusiReitti', mista: home.id, minne: depot.id });
  assert.ok(r.ok);
  assert.equal(s.routes[0].lasti, 'kaikki');
  step(s, TICK);
  const tr = s.trucks.find((t) => t.route === r.id);
  assert.ok(tr);
  const food0 = home.stock.ruoka;
  let maxFood = 0, maxSup = 0, maxAmmo = 0;
  for (let i = 0; i < 900; i++) {
    step(s, TICK);
    for (const t of s.trucks) { maxFood = Math.max(maxFood, t.cargo.ruoka); maxSup = Math.max(maxSup, t.cargo.tarvikkeet); }
    maxAmmo = Math.max(maxAmmo, tr.cargo.ammukset);
  }
  assert.equal(maxFood, 0, 'ruokaa kuljetettiin turhaan');
  assert.equal(maxSup, 0, 'tarvikkeita kuljetettiin turhaan');
  assert.ok(maxAmmo > TRUCK.capacity - 1e-6, `ammuksia kuormassa enintään ${maxAmmo}, ei koko lastitilaa`);
  assert.ok(depot.stock.ammukset >= TRUCK.capacity - 1e-6, `ammuksia varikolla ${depot.stock.ammukset}`);
  assert.ok(home.stock.ruoka >= food0, 'kotiaseman ruokaa otettiin');

  // Kyytiin jäänyt ylijäämä: auto purkaa mahtuvan, lähtee heti ja lastaa vapaaseen tilaan tarvittavaa.
  depot.stock.ammukset = 0;
  tr.cargo.ruoka = 8; tr.cargo.ammukset = 4; tr.cargo.tarvikkeet = 0;
  tr.x = depot.x; tr.y = depot.y; tr.path = null; tr.phase = 'purkaa'; tr.stall = 0;
  let ticks = 0;
  while (tr.phase === 'purkaa' && ticks < 100) { step(s, TICK); ticks++; }
  assert.ok(ticks <= 6, `purku ja lähtö kesti ${ticks} askelta (auto jäi odottamaan, vaikka mitään ei mahtunut)`);
  assert.equal(tr.phase, 'lastaamaan');
  assert.equal(tr.cargo.ammukset, 0);
  assert.equal(tr.cargo.ruoka, 8);
  for (let i = 0; i < 600 && tr.phase !== 'viemassa'; i++) step(s, TICK);
  assert.equal(tr.phase, 'viemassa');
  assert.equal(tr.cargo.ruoka, 8, 'ruokaa lastattiin lisää');
  assert.ok(Math.abs(tr.cargo.ammukset - (TRUCK.capacity - 8)) < 1e-6, `ammuksia ${tr.cargo.ammukset}`);
});

// ---------------------------------------------------------------------------
// Taistelu ja valtaus
// ---------------------------------------------------------------------------

function duel(seed) {
  const s = createGame(seed);
  const a = s.units.find((x) => x.owner === 0);
  const b = s.units.find((x) => x.owner === 1);
  s.units = [a, b];
  // Paikka kaukana rakennuksista, jottei täydennys tai valtaus sotke laskuja.
  let cx = 40, cy = 20;
  outer: for (cy = 10; cy < s.map.h - 10; cy += 3) for (cx = 20; cx < 100; cx += 3) if (minStructDist(s, cx, cy) > 12) break outer;
  paint(s, cx, cy, 6);
  a.x = cx - 1.5; a.y = cy + 0.5; b.x = cx + 2.5; b.y = cy + 0.5;
  assert.ok(minStructDist(s, a.x, a.y) > 5 && minStructDist(s, b.x, b.y) > 5);
  return { s, a, b, cx, cy };
}

test('tulitaistelu kuluttaa ammuksia ja aiheuttaa tappioita', () => {
  const { s, a, b } = duel(5);
  let shots = 0;
  for (let i = 0; i < 150; i++) {
    step(s, TICK);
    shots += s.effects.filter((e) => e.type === 'laukaus' && e.time === s.time).length;
  }
  assert.ok(a.ammo < 15 && b.ammo < 15, `ammukset ${a.ammo} ${b.ammo}`);
  assert.ok(a.men < 30 && b.men < 30, `miehet ${a.men} ${b.men}`);
  assert.ok(shots >= 16, `laukauksia ${shots}`);
  // 15 s / 1.5 s ≈ 10 laukausta kumpikin, 0.15 ammusta kukin.
  const used = 15 - a.ammo;
  assert.ok(Math.abs(used - 0.15 * Math.round(used / 0.15)) < 1e-9, `ammuksia kului ${used}`);
  assert.ok(a.morale < 80 || b.morale < 80);
  assert.ok(a.state === 'taistelee' || a.state === 'pakenee');
  const v = getView(s, 0);
  assert.ok(v.units.find((x) => x.id === a.id).firing !== undefined);
});

test('ammukseton yksikkö ei ammu', () => {
  const { s, a, b } = duel(6);
  a.ammo = 0;
  run(s, 15);
  assert.equal(b.men, 30, 'ammukseton yksikkö ampui');
  assert.ok(a.men < 30, 'vihollinen ei ampunut');
  assert.equal(a.ammo, 0);
  assert.ok(!s.effects.some((e) => e.owner === 0 && e.type === 'laukaus'));
});

test('tulitaistelu tuhoaa kuorma-auton', () => {
  const { s, a, cx, cy } = duel(8);
  s.units = [a];
  const tr = s.trucks.find((t) => t.owner === 1);
  tr.x = cx + 1.5; tr.y = cy + 1.5; tr.path = null;
  run(s, 30);
  assert.ok(!s.trucks.includes(tr), 'auto ei tuhoutunut');
  assert.ok(s.players[1].messages.some((m) => m.text === `${tr.name} tuhottiin`));
});

test('valtaus vie varaston ja kotiaseman valtaus ratkaisee pelin', () => {
  const s = createGame(2024);
  const u = s.units.find((x) => x.owner === 0);
  s.units = [u];
  const site = s.structures.find((x) => x.owner === null);
  const stock0 = site.stock.ruoka + site.stock.ammukset;
  u.x = site.x + 1; u.y = site.y; u.path = null;
  run(s, 5);
  assert.ok(site.capture && site.capture.by === 0 && site.capture.progress > 0.4);
  assert.equal(site.owner, null);
  run(s, 5.5);
  assert.equal(site.owner, 0);
  // Varasto jää valtaajalle (komppania voi täydentää siitä jo pienen määrän).
  assert.ok(site.stock.ruoka + site.stock.ammukset >= stock0 - 2, 'sotasaalis hävisi');
  assert.ok(getView(s, 0).structures.find((x) => x.id === site.id).stock, 'vallatun rakennuksen varasto ei näy');
  assert.ok(s.players[0].messages.some((m) => m.text === `${site.name} vallattiin`));

  // Puolustaja estää valtauksen.
  const enemyHome = station(s, 1);
  const d = { ...u, id: 9999, owner: 1, name: 'testi', x: enemyHome.x, y: enemyHome.y - 1, ammo: 0 };
  u.ammo = 0;
  s.units.push(d);
  u.x = enemyHome.x - 1; u.y = enemyHome.y;
  run(s, 30);
  assert.equal(enemyHome.owner, 1);
  assert.equal(s.winner, null);

  // Ilman puolustajaa kotiasema vallataan 25 sekunnissa.
  s.units = [u];
  run(s, 20);
  assert.equal(s.winner, null);
  run(s, 6);
  assert.equal(enemyHome.owner, 0);
  assert.equal(s.winner, 0);
  assert.equal(getView(s, 1).winner, 0);
  assert.equal(applyCommand(s, 1, { t: 'pyyda', tyyppi: 'jalkavaki' }).ok, false);
});

test('valtaus poistaa menetetyn rakennuksen reitit', () => {
  const s = createGame(4040);
  const site = s.structures.find((x) => x.owner === null);
  site.owner = 1;
  const r = applyCommand(s, 1, { t: 'uusiReitti', mista: station(s, 1).id, minne: site.id, lasti: 'ruoka' });
  assert.ok(r.ok);
  const u = s.units.find((x) => x.owner === 0);
  s.units = [u];
  u.x = site.x; u.y = site.y + 1;
  run(s, 11);
  assert.equal(site.owner, 0);
  assert.equal(s.routes.length, 0);
  assert.ok(s.players[1].messages.some((m) => m.text.startsWith('Reitti ') && m.text.endsWith('poistettiin')));
  assert.ok(s.players[1].messages.some((m) => m.text === `${site.name} menetettiin`));
});

// ---------------------------------------------------------------------------
// Näkymä ja komennot
// ---------------------------------------------------------------------------

test('getView piilottaa sumun alla olevat viholliset ja vihollisen varastot', () => {
  const s = createGame(321);
  step(s, TICK);
  let v = getView(s, 0);
  assert.equal(v.me, 0);
  assert.equal(v.vis.length, s.map.w * s.map.h);
  assert.ok(v.units.every((u) => u.owner === 0), 'sumun alla oleva vihollinen näkyi');
  assert.ok(v.trucks.every((t) => t.owner === 0));
  const own = v.units[0];
  for (const k of ['morale', 'food', 'ammo', 'supplies', 'state', 'inTrench', 'firing', 'name']) assert.ok(k in own, k);
  assert.ok(!('entrenched' in own));
  assert.equal(own.name, '1. joukkue');
  for (const k of RESOURCES.keys) assert.ok(k in v.trucks[0].cargo, k);
  const ownTruck = v.trucks[0];
  for (const k of ['cargo', 'route', 'phase', 'name']) assert.ok(k in ownTruck, k);

  const enemyHome = v.structures.find((x) => x.type === 'kotiasema' && x.owner === 1);
  assert.ok(enemyHome, 'vihollisen kotiaseman sijainti puuttuu');
  assert.equal(enemyHome.visible, false);
  assert.ok(!('stock' in enemyHome) && !('capacity' in enemyHome), 'vihollisen varasto vuoti');
  const ownHome = v.structures.find((x) => x.type === 'kotiasema' && x.owner === 0);
  assert.equal(ownHome.stock.ruoka, s.structures.find((x) => x.id === ownHome.id).stock.ruoka);
  for (const st of v.structures) if (st.owner !== 0) assert.ok(!('stock' in st));
  assert.ok(v.routes.every((r) => s.routes.find((x) => x.id === r.id).owner === 0));

  // Vihollinen näkyvissä pellolla: ei huoltotietoja.
  const a = s.units.find((x) => x.owner === 0);
  const b = s.units.find((x) => x.owner === 1);
  s.units = [a, b];
  paint(s, 40, 20, 8);
  a.x = 36.5; a.y = 20.5; a.ammo = 0; b.ammo = 0;
  b.x = 42.5; b.y = 20.5; // 6 ruutua, näkyvyys 7
  step(s, TICK);
  v = getView(s, 0);
  const eb = v.units.find((x) => x.id === b.id);
  assert.ok(eb, 'näkyvä vihollinen puuttui');
  for (const k of ['morale', 'food', 'ammo', 'supplies', 'state', 'firing', 'digging']) assert.ok(!(k in eb), `vuoti ${k}`);
  assert.equal(eb.name, 'Vihollisen joukkue');
  assert.equal(eb.inTrench, false);
  // inTrench näkyy myös vihollisesta.
  setTrench(s, 42, 20, 0.5);
  assert.equal(getView(s, 0).units.find((x) => x.id === b.id).inTrench, true);
  setTrench(s, 42, 20, 0);

  // Metsäsääntö: metsässä 6 ruudun päässä ei näy, 2 ruudun päässä näkyy.
  paint(s, 42, 20, 1, T.METSA);
  step(s, TICK);
  v = getView(s, 0);
  assert.equal(v.vis[20 * s.map.w + 42], 1);
  assert.ok(!v.units.some((x) => x.id === b.id), 'metsässä oleva vihollinen näkyi kaukaa');
  a.x = 40.5;
  step(s, TICK);
  v = getView(s, 0);
  assert.ok(v.units.some((x) => x.id === b.id), 'metsässä oleva vihollinen ei näkynyt läheltä');

  // Vihollisen auto: ei lastia eikä reittiä.
  const tr = s.trucks.find((t) => t.owner === 1);
  tr.x = 39.5; tr.y = 21.5; tr.path = null; tr.cargo.ruoka = 20;
  step(s, TICK);
  v = getView(s, 0);
  const et = v.trucks.find((t) => t.id === tr.id);
  assert.ok(et);
  for (const k of ['cargo', 'route', 'phase']) assert.ok(!(k in et), `vuoti ${k}`);

  // Viestit ovat omia; revealAll näyttää kaiken, mutta ei huoltotietoja.
  s.players[1].messages.push({ n: 999, time: 0, text: 'salainen' });
  assert.ok(!getView(s, 0).messages.some((m) => m.text === 'salainen'));
  const all = getView(s, 0, { revealAll: true });
  assert.ok(all.units.some((x) => x.owner === 1));
  assert.ok(all.vis.every((x) => x === 1));
  for (const st of all.structures) if (st.owner !== 0) assert.ok(!('stock' in st));
  // Näkymä on kopio: muokkaus ei vaikuta tilaan.
  all.vis[0] = 0;
  assert.equal(getView(s, 0, { revealAll: true }).vis[0], 1);
});

test('viholliset kaukana sumun alla ja efektit karsitaan', () => {
  const { s, a, b } = duel(11);
  run(s, 5);
  const v = getView(s, 0);
  assert.ok(v.effects.length > 0);
  assert.ok(v.effects.every((e) => e.time >= s.time - 1.0 - 1e-9));
  // Siirretään vihollinen kauas: sen laukaukset eivät enää näy.
  b.x = 110.5; b.y = 58.5;
  a.x = 10.5;
  run(s, 1.2);
  const v2 = getView(s, 0);
  assert.ok(!v2.units.some((x) => x.id === b.id));
  assert.ok(v2.effects.every((e) => e.owner === 0));
});

test('applyCommand hylkää vieraan yksikön komennot', () => {
  const s = createGame(55);
  const mine = s.units.find((x) => x.owner === 0);
  const theirs = s.units.find((x) => x.owner === 1);
  const theirTruck = s.trucks.find((x) => x.owner === 1);
  const r1 = applyCommand(s, 0, { t: 'liiku', ids: [theirs.id], x: 50, y: 50 });
  assert.equal(r1.ok, false);
  assert.equal(typeof r1.error, 'string');
  assert.equal(applyCommand(s, 0, { t: 'liiku', ids: [mine.id, theirs.id], x: 50, y: 50 }).ok, false);
  assert.equal(mine.path, null, 'hylätty komento liikutti omaa yksikköä');
  assert.equal(applyCommand(s, 0, { t: 'pysahdy', ids: [theirTruck.id] }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'liiku', ids: [theirTruck.id], x: 50, y: 50 }).ok, false);
  const r = applyCommand(s, 1, { t: 'uusiReitti', mista: station(s, 1).id, minne: s.structures.find((x) => x.owner === null).id, lasti: 'ruoka' });
  assert.equal(r.ok, false, 'reitti neutraaliin rakennukseen hyväksyttiin');
  const site = s.structures.find((x) => x.owner === null);
  site.owner = 1;
  const r2 = applyCommand(s, 1, { t: 'uusiReitti', mista: station(s, 1).id, minne: site.id, lasti: 'ruoka' });
  assert.ok(r2.ok);
  assert.equal(applyCommand(s, 0, { t: 'muutaReitti', reitti: r2.id, autoja: 5 }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'poistaReitti', reitti: r2.id }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'uusiReitti', mista: station(s, 1).id, minne: station(s, 0).id, lasti: 'ruoka' }).ok, false);
  assert.equal(applyCommand(s, 1, { t: 'muutaReitti', reitti: r2.id, autoja: 21 }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'eiOle' }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'pyyda', tyyppi: 'panssari' }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'rakennaVarikko', x: theirs.x, y: theirs.y }).ok, false);
  assert.equal(canBuildDepot(s, 0, theirs.x, theirs.y).ok, false);
  // Kelvolliset komennot toimivat.
  assert.ok(applyCommand(s, 0, { t: 'liiku', ids: [mine.id], x: 30, y: 30 }).ok);
  assert.ok(mine.path);
  assert.ok(applyCommand(s, 0, { t: 'pysahdy', ids: [mine.id] }).ok);
  assert.equal(mine.path, null);
});

test('täydennyspyyntö saapuu kotiasemalle', () => {
  const s = createGame(66);
  const r = applyCommand(s, 0, { t: 'pyyda', tyyppi: 'kuormaauto' });
  assert.ok(r.ok);
  const r2 = applyCommand(s, 0, { t: 'pyyda', tyyppi: 'jalkavaki' });
  assert.ok(r2.ok);
  const v = getView(s, 0);
  assert.equal(v.queue.length, 2);
  assert.equal(getView(s, 1).queue.length, 0);
  const trucks0 = s.trucks.length, units0 = s.units.length;
  assert.equal(REINFORCE.kuormaauto, 25);
  assert.equal(REINFORCE.jalkavaki, 30);
  run(s, 25.05);
  assert.equal(s.trucks.length, trucks0 + 1);
  assert.equal(s.units.length, units0);
  run(s, 5.05);
  assert.equal(s.units.length, units0 + 1);
  const texts = s.players[0].messages.map((m) => m.text);
  assert.ok(texts.includes('Kuorma-auto 4 saapui kotiasemalle'), texts.join('|'));
  assert.ok(texts.includes('7. joukkue saapui kotiasemalle'), texts.join('|'));
  assert.ok(s.players[0].messages.every((m, i, arr) => i === 0 || m.n > arr[i - 1].n));
});

// ---------------------------------------------------------------------------
// Juoksuhaudat
// ---------------------------------------------------------------------------

test('trenchLine on 4-yhtenäinen, katkeaa 30 ruutuun ja kaivaHauta ohittaa joen', () => {
  const cases = [[0, 0, 5, 3], [10.7, 4.2, 3.1, 9.9], [5, 5, 5, 5], [2, 9, 2, 1], [0, 0, 12, 0], [3, 3, -4, -6]];
  for (const [x1, y1, x2, y2] of cases) {
    const line = trenchLine(x1, y1, x2, y2);
    assert.deepEqual(line[0], { x: Math.floor(x1), y: Math.floor(y1) });
    assert.deepEqual(line[line.length - 1], { x: Math.floor(x2), y: Math.floor(y2) });
    assert.equal(line.length, Math.abs(Math.floor(x2) - Math.floor(x1)) + Math.abs(Math.floor(y2) - Math.floor(y1)) + 1);
    for (let k = 1; k < line.length; k++) {
      assert.equal(Math.abs(line[k].x - line[k - 1].x) + Math.abs(line[k].y - line[k - 1].y), 1, `ei 4-yhtenäinen: ${JSON.stringify(line)}`);
    }
    assert.equal(new Set(line.map((c) => c.x + ',' + c.y)).size, line.length, 'sama ruutu kahdesti');
  }
  // Pitkä viiva katkaistaan 30 ruutuun alusta lukien.
  const long = trenchLine(0, 0, 40, 30);
  assert.equal(long.length, TRENCH.maxLine);
  assert.deepEqual(long[0], { x: 0, y: 0 });
  assert.deepEqual(trenchLine(NaN, 0, 1, 1), []);

  // Komento: joki- ja siltaruudut ohitetaan, muut viivan ruudut suunnitellaan.
  const s = createGame(42);
  const { map } = s;
  const y = 20;
  let rx = -1;
  for (let x = 0; x < map.w; x++) if (map.terrain[y * map.w + x] === T.JOKI) { rx = x; break; }
  assert.ok(rx > 0, 'jokea ei löytynyt');
  map.terrain[y * map.w + rx + 1] = T.SILTA;
  const r = applyCommand(s, 0, { t: 'kaivaHauta', x1: rx - 5.5, y1: y + 0.5, x2: rx + 8.5, y2: y + 0.5 });
  assert.ok(r.ok, r.error);
  const line = trenchLine(rx - 5.5, y + 0.5, rx + 8.5, y + 0.5);
  let planned = 0, skipped = 0;
  for (const c of line) {
    const i = c.y * map.w + c.x;
    const t = map.terrain[i];
    if (t === T.JOKI || t === T.SILTA) { assert.equal(s.plan[0][i], 0, 'joki tai silta suunniteltiin'); skipped++; }
    else { assert.equal(s.plan[0][i], 1); planned++; }
  }
  assert.ok(skipped >= 2 && planned >= 10, `${planned} / ${skipped}`);
  assert.equal(s.plan[1].reduce((a, v) => a + v, 0), 0, 'suunnitelma vuoti toiselle pelaajalle');
  // Näkymässä vain omat suunnitelmat.
  assert.equal(getView(s, 0).plan.reduce((a, v) => a + v, 0), planned);
  assert.equal(getView(s, 1).plan.reduce((a, v) => a + v, 0), 0);

  // Valmis hautaruutu ohitetaan; pelkkää jokea sisältävä viiva hylätään.
  const done = line.find((c) => map.terrain[c.y * map.w + c.x] === T.PELTO || map.terrain[c.y * map.w + c.x] === T.METSA);
  applyCommand(s, 1, { t: 'peruHauta', x1: 0, y1: 0, x2: 0, y2: 0 });
  setTrench(s, done.x, done.y, 1);
  assert.ok(applyCommand(s, 1, { t: 'kaivaHauta', x1: done.x, y1: done.y, x2: done.x + 1, y2: done.y }).ok);
  assert.equal(s.plan[1][done.y * map.w + done.x], 0, 'valmis ruutu suunniteltiin');
  const rv = applyCommand(s, 1, { t: 'kaivaHauta', x1: rx + 0.5, y1: y + 0.5, x2: rx + 0.5, y2: y + 0.5 });
  assert.equal(rv.ok, false);
  assert.equal(typeof rv.error, 'string');

  // peruHauta poistaa vain omat suunnitelmat samalta viivalta.
  applyCommand(s, 1, { t: 'kaivaHauta', x1: rx - 5.5, y1: y + 0.5, x2: rx - 2.5, y2: y + 0.5 });
  assert.ok(applyCommand(s, 0, { t: 'peruHauta', x1: rx - 5.5, y1: y + 0.5, x2: rx + 8.5, y2: y + 0.5 }).ok);
  assert.equal(s.plan[0].reduce((a, v) => a + v, 0), 0);
  assert.ok(s.plan[1].reduce((a, v) => a + v, 0) >= 3, 'peruHauta poisti vastapuolen suunnitelmat');

  // Virheelliset komennot.
  assert.equal(applyCommand(s, 0, { t: 'kaivaHauta', x1: 'a', y1: 0, x2: 1, y2: 1 }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'kaivaHauta', x1: -1, y1: 0, x2: 1, y2: 1 }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'kaivaHauta', x1: 1, y1: 1, x2: map.w, y2: 1 }).ok, false);
  assert.equal(applyCommand(s, 0, { t: 'peruHauta', x1: 1, y1: 1 }).ok, false);
});

test('kaivaminen etenee, kuluttaa tarvikkeita ja pysähtyy ilman niitä', () => {
  const { s, a, cx, cy } = duel(21);
  s.units = [a];
  a.x = cx + 0.5; a.y = cy + 0.5; a.path = null;
  const { w } = s.map;
  const t1 = cy * w + cx + 1, t2 = cy * w + cx + 2, t3 = cy * w + cx + 3;
  assert.ok(applyCommand(s, 0, { t: 'kaivaHauta', x1: cx + 1.5, y1: cy + 0.5, x2: cx + 3.5, y2: cy + 0.5 }).ok);
  assert.equal(a.supplies, INFANTRY.maxSupplies);
  run(s, 10);
  // Lähin ruutu ensin: täysi joukkue tekee 0.05/s.
  assert.ok(Math.abs(s.trench[t1] - 0.5) < 1e-3, `edistyminen ${s.trench[t1]}`);
  assert.equal(s.trench[t2], 0);
  assert.ok(Math.abs(a.supplies - (INFANTRY.maxSupplies - 1)) < 1e-3, `tarvikkeet ${a.supplies}`);
  assert.equal(a.state, 'kaivaa');
  assert.equal(getView(s, 0).units[0].state, 'kaivaa');
  assert.equal(getView(s, 0).units[0].digging, true);
  run(s, 10.5);
  assert.equal(s.trench[t1], 1, 'ruutu ei valmistunut 20 sekunnissa');
  assert.equal(s.plan[0][t1], 0, 'valmiin ruudun suunnitelmabitti jäi');
  assert.ok(s.trench[t2] > 0, 'kaivu ei siirtynyt seuraavaan ruutuun');
  run(s, 20);
  assert.equal(s.trench[t2], 1);
  assert.ok(Math.abs(a.supplies - (INFANTRY.maxSupplies - 2 * TRENCH.suppliesPerTile)) < 1e-3, `tarvikkeet ${a.supplies}`);
  // Kolmas ruutu on yli 2.5 ruudun päässä.
  run(s, 5);
  assert.equal(s.trench[t3], 0);
  assert.equal(s.plan[0][t3], 1);
  assert.equal(a.state, 'valmiina');

  // Ilman tarvikkeita ei kaiveta.
  a.x = cx + 2.5; a.supplies = 0;
  run(s, 5);
  assert.equal(s.trench[t3], 0, 'kaivettiin ilman tarvikkeita');
  // Puolivahvuinen joukkue kaivaa puolella nopeudella, ja tarvikkeiden loppuminen pysäyttää kaivun.
  a.men = 15; a.supplies = 0.5;
  run(s, 10);
  assert.ok(Math.abs(s.trench[t3] - 0.25) < 1e-3, `puolivahvuinen ${s.trench[t3]}`);
  assert.ok(a.supplies < 1e-9);
  run(s, 5);
  assert.ok(Math.abs(s.trench[t3] - 0.25) < 1e-3, 'kaivu jatkui tarvikkeiden loputtua');
  // Liikkuva joukkue ei kaiva.
  a.supplies = 10;
  applyCommand(s, 0, { t: 'liiku', ids: [a.id], x: cx - 4.5, y: cy + 0.5 });
  const before = s.trench[t3];
  run(s, 2);
  assert.equal(s.trench[t3], before);
});

/** Yksi laukaus a → b samalla satunnaisluvulla. Palauttaa b:n menetykset. */
function oneShot(setup) {
  const d = duel(31);
  const { s, a, b } = d;
  b.ammo = 0; b.cooldown = 99; a.cooldown = 0;
  setup(d);
  step(s, TICK);
  return 30 - b.men;
}

test('hauta vähentää otettua vahinkoa ja liike avomaalla lisää sitä', () => {
  const base = oneShot(() => {});
  assert.ok(base > 0.3, `perusvahinko ${base}`);
  const tb = (d) => setTrench(d.s, Math.floor(d.b.x), Math.floor(d.b.y), 1);
  const move = (d) => { d.b.path = [d.b.x + 3, d.b.y]; d.b.pathI = 0; };
  const near = (r, x, msg) => assert.ok(Math.abs(r - x) < 1e-6, `${msg}: ${r} vs ${x}`);
  near(oneShot(tb) / base, TRENCH.cover, 'valmis hauta');
  near(oneShot((d) => setTrench(d.s, Math.floor(d.b.x), Math.floor(d.b.y), 0.5)) / base, 1 + (TRENCH.cover - 1) * 0.5, 'puolivalmis hauta');
  near(oneShot(move) / base, TRENCH.openMoveMult, 'liike avomaalla');
  near(oneShot((d) => { tb(d); move(d); }) / base, TRENCH.cover, 'liike haudassa');
  near(oneShot((d) => { setTrench(d.s, Math.floor(d.b.x), Math.floor(d.b.y), 0.4); move(d); }) / base, (1 - 0.75 * 0.4) * 2, 'liike matalassa haudassa');
  // Metsä ja hauta: lerp metsän suojasta haudan suojaan.
  // Metsässä oleva kohde näkyy vain 3 ruudun päästä; etäisyys ei muuten vaikuta vahinkoon.
  const forest = (d) => { paint(d.s, Math.floor(d.b.x), Math.floor(d.b.y), 0, T.METSA); d.a.x = d.b.x - 2.5; };
  near(oneShot(forest) / base, 0.6, 'metsä');
  near(oneShot((d) => { forest(d); tb(d); }) / base, TRENCH.cover, 'metsä ja hauta');
  // Näkymä kertoo inTrench-tiedon omasta yksiköstä.
  const d = duel(31);
  tb(d);
  d.a.x = d.b.x; d.a.y = d.b.y;
  assert.equal(getView(d.s, 0).units.find((x) => x.id === d.a.id).inTrench, true);
});

test('lähitaistelu ohittaa osan haudan suojasta', () => {
  const close = (d) => { d.a.x = d.b.x - 1.0; };
  const base = oneShot(close);
  const tb = (d) => setTrench(d.s, Math.floor(d.b.x), Math.floor(d.b.y), 1);
  const far = oneShot(tb) / oneShot(() => {});
  const near = oneShot((d) => { close(d); tb(d); }) / base;
  assert.ok(Math.abs(far - TRENCH.cover) < 1e-9);
  assert.ok(Math.abs(near - TRENCH.closeMin) < 1e-9, `lähitaistelu haudassa ${near}`);
  // Avomaalla lähitaistelun alaraja ei muuta mitään (1.0 > 0.6).
  assert.ok(base > 0);
});

test('auto ei pääse hautaruudun yli, mutta tiellä olevan haudan yli pääsee', () => {
  const w = 20, h = 12;
  const mk = (road) => {
    const terrain = new Uint8Array(w * h);
    if (road) for (let x = 0; x < w; x++) terrain[6 * w + x] = T.TIE;
    const map = { w, h, seed: 0, terrain, stations: [], rails: [] };
    const st = { map, trench: new Float32Array(w * h), moveCost: makeMoveCost(map) };
    for (let y = 0; y < h; y++) { st.trench[y * w + 10] = 1; refreshTileCost(st, y * w + 10); }
    return st;
  };
  const a = mk(true);
  const ra = findPath(a.map, 2.5, 2.5, 17.5, 2.5, 'kuormaauto', a.moveCost.kuormaauto);
  assert.ok(ra.reached, 'auto ei päässyt tiellä olevan haudan yli');
  for (let k = 0; k < ra.points.length; k += 2) {
    const x = Math.floor(ra.points[k]), y = Math.floor(ra.points[k + 1]);
    if (x === 10) assert.equal(y, 6, 'auto ajoi hautaruutuun muualla kuin tiellä');
  }
  const b = mk(false);
  const rb = findPath(b.map, 2.5, 2.5, 17.5, 2.5, 'kuormaauto', b.moveCost.kuormaauto);
  assert.equal(rb.reached, false, 'auto pääsi haudan yli');
  // Matala (< 0.5) hauta ei estä.
  for (let y = 0; y < h; y++) { b.trench[y * w + 10] = 0.4; refreshTileCost(b, y * w + 10); }
  assert.ok(findPath(b.map, 2.5, 2.5, 17.5, 2.5, 'kuormaauto', b.moveCost.kuormaauto).reached);
  // Jalkaväki pääsee aina yli, ja valmis hauta on sille 0.7 ruutua/s.
  for (let y = 0; y < h; y++) { b.trench[y * w + 10] = 1; refreshTileCost(b, y * w + 10); }
  assert.ok(findPath(b.map, 2.5, 2.5, 17.5, 2.5, 'jalkavaki', b.moveCost.jalkavaki).reached);
  assert.ok(Math.abs(b.moveCost.jalkavaki.cost[10] - 1 / TRENCH.infantrySpeed) < 1e-6);

  // Pelissä: auton eteen kaivettu hauta pysäyttää sen, eikä auto aja hautaan.
  const { s, cx, cy } = duel(41);
  s.units = [];
  paint(s, cx, cy, 8);
  const tr = s.trucks.find((t) => t.owner === 0);
  tr.x = cx - 4.5; tr.y = cy + 0.5; tr.route = null;
  assert.ok(applyCommand(s, 0, { t: 'liiku', ids: [tr.id], x: cx + 6.5, y: cy + 0.5 }).ok);
  assert.ok(tr.path);
  for (let y = cy - 8; y <= cy + 8; y++) setTrench(s, cx, y, 1);
  for (let i = 0; i < 100; i++) {
    step(s, TICK);
    assert.notEqual(Math.floor(tr.x), cx, 'auto ajoi hautaruutuun');
  }
  assert.ok(tr.x < cx, 'auto ylitti haudan');
  assert.equal(tr.path, null);

  // Jalkaväki liikkuu valmiissa haudassa nopeudella 0.7.
  const { s: s2, a: u, cx: x2, cy: y2 } = duel(41);
  s2.units = [u];
  for (let x = x2 - 6; x <= x2 + 6; x++) setTrench(s2, x, y2, 1);
  u.x = x2 - 5.5; u.y = y2 + 0.5;
  applyCommand(s2, 0, { t: 'liiku', ids: [u.id], x: x2 + 5.5, y: y2 + 0.5 });
  run(s2, 5);
  assert.ok(Math.abs(u.x - (x2 - 5.5) - 5 * TRENCH.infantrySpeed) < 0.02, `liikkui ${u.x - (x2 - 5.5)}`);
});

test('vihollisen haudat näkyvät vasta nähtyinä ja muistetaan sumun alla', () => {
  const s = createGame(77);
  const { map } = s;
  const e = s.units.find((u) => u.owner === 1);
  const me = s.units.find((u) => u.owner === 0);
  const tx = Math.floor(e.x) + 1, ty = Math.floor(e.y);
  const i = ty * map.w + tx;
  if (map.terrain[i] === T.JOKI || map.terrain[i] === T.SILTA) paint(s, tx, ty, 0);
  setTrench(s, tx, ty, 1);
  step(s, TICK);
  assert.equal(getView(s, 0).vis[i], 0);
  assert.equal(getView(s, 0).trench[i], 0, 'sumun alla oleva hauta näkyi');
  assert.equal(getView(s, 1).trench[i], 255, 'oma hauta ei näkynyt');
  assert.equal(getView(s, 0, { revealAll: true }).trench[i], 255);
  // Nähdään.
  const home = { x: me.x, y: me.y };
  me.x = tx - 2.5; me.y = ty + 0.5;
  step(s, TICK);
  assert.equal(getView(s, 0).trench[i], 255);
  // Poistutaan: tieto muistetaan, vaikka todellinen tilanne muuttuu sumun alla.
  me.x = home.x; me.y = home.y;
  step(s, TICK);
  assert.equal(getView(s, 0).vis[i], 0);
  setTrench(s, tx, ty, 0.5);
  step(s, TICK);
  assert.equal(getView(s, 0).trench[i], 255, 'muistettu tieto päivittyi sumun alla');
  assert.equal(getView(s, 1).trench[i], 128);
  // Näkymän taulukot ovat kopioita.
  const v = getView(s, 0);
  v.trench[i] = 0; v.plan[i] = 1;
  assert.equal(getView(s, 0).trench[i], 255);
  assert.equal(s.plan[0][i], 0);
});

test('varikko kuluttaa rakentajien tarvikkeita eikä etene ilman niitä', () => {
  const s = createGame(31);
  const u = s.units.find((x) => x.owner === 0);
  s.units = [u];
  let depot = null;
  for (let dx = -4; dx <= 4 && !depot; dx++) for (let dy = -4; dy <= 4 && !depot; dy++) {
    const r = applyCommand(s, 0, { t: 'rakennaVarikko', x: u.x + dx, y: u.y + dy });
    if (r.ok) depot = s.structures.find((x) => x.id === r.id);
  }
  assert.ok(depot);
  assert.equal(DEPOT.cost, 30);
  u.x = depot.x + 2; u.y = depot.y;
  // Yksi joukkue kantaa 10 tarviketta: kolmasosa varikosta.
  run(s, 5);
  assert.ok(Math.abs(u.supplies - 5) < 1e-6, `tarvikkeet ${u.supplies}`);
  assert.ok(Math.abs(depot.built - 5 / 30) < 1e-6, `rakennettu ${depot.built}`);
  run(s, 25);
  assert.ok(u.supplies < 1e-9, `tarvikkeita jäi ${u.supplies}`);
  assert.ok(Math.abs(depot.built - 10 / 30) < 1e-6, `rakennettu ${depot.built}`);
  run(s, 10);
  assert.ok(Math.abs(depot.built - 10 / 30) < 1e-6, 'rakentaminen eteni ilman tarvikkeita');
  // Kauempana oleva joukkue ei rakenna.
  u.supplies = 10; u.x = depot.x + DEPOT.infantryRange + 1;
  run(s, 5);
  assert.ok(Math.abs(depot.built - 10 / 30) < 1e-6);
  assert.equal(u.supplies, 10);
  // Lisää tarvikkeita: 1/s, valmis 20 sekunnissa.
  u.x = depot.x + 2; u.supplies = 25;
  run(s, 10);
  assert.ok(Math.abs(u.supplies - 15) < 1e-6, `tarvikkeet ${u.supplies}`);
  assert.ok(depot.built < 1);
  run(s, 10.2);
  assert.equal(depot.built, 1);
  assert.ok(Math.abs(u.supplies - 5) < 1e-6, `yhteensä kului ${30 - u.supplies}`);
  assert.ok(s.players[0].messages.some((m) => m.text === `${depot.name} valmistui`));
});

// ---------------------------------------------------------------------------
// Savutesti
// ---------------------------------------------------------------------------

function simpleAI(s, p, depotState) {
  const home = s.structures.find((x) => x.type === 'kotiasema' && Math.floor(x.x) === s.map.stations[p].x);
  const enemy = s.structures.find((x) => x.type === 'kotiasema' && Math.floor(x.x) === s.map.stations[1 - p].x);
  const ids = s.units.filter((u) => u.owner === p && u.state !== 'pakenee').map((u) => u.id);
  if (ids.length) applyCommand(s, p, { t: 'liiku', ids, x: enemy.x, y: enemy.y });
  if (!depotState.id) {
    const dir = p === 0 ? 1 : -1;
    outer: for (let dx = 10; dx < 30; dx++) for (let dy = -6; dy <= 6; dy++) {
      const r = applyCommand(s, p, { t: 'rakennaVarikko', x: home.x + dir * dx, y: home.y + dy });
      if (r.ok) { depotState.id = r.id; break outer; }
    }
    if (depotState.id) {
      const r = applyCommand(s, p, { t: 'uusiReitti', mista: home.id, minne: depotState.id, lasti: 'kaikki' });
      if (r.ok) applyCommand(s, p, { t: 'muutaReitti', reitti: r.id, autoja: 2 });
    }
  }
}

/** Tekoäly, joka kaivaa hautalinjan joukkueidensa eteen ja pysyy siinä. */
function trenchAI(s, p, st) {
  const home = s.structures.find((x) => x.type === 'kotiasema' && Math.floor(x.x) === s.map.stations[p].x);
  const dir = p === 0 ? 1 : -1;
  if (!st.lineX) {
    st.lineX = home.x + dir * 22;
    applyCommand(s, p, { t: 'kaivaHauta', x1: st.lineX, y1: home.y - 12, x2: st.lineX, y2: home.y + 12 });
    const ids = s.units.filter((u) => u.owner === p).map((u) => u.id);
    applyCommand(s, p, { t: 'liiku', ids, x: st.lineX - dir * 1, y: home.y });
  }
  // Täydennykset hautaan.
  const idle = s.units.filter((u) => u.owner === p && u.state === 'valmiina' && Math.abs(u.x - st.lineX) > 3).map((u) => u.id);
  if (idle.length) applyCommand(s, p, { t: 'liiku', ids: idle, x: st.lineX, y: home.y });
}

test('savutesti: kaksi tekoälyä 20 min peliaikaa, ei NaN-arvoja, askel keskimäärin alle 2 ms', () => {
  // Pelit ratkeavat usein jo muutamassa minuutissa, joten pelataan peräkkäisiä pelejä,
  // kunnes aktiivista (ratkaisematonta) peliaikaa on kertynyt 20 minuuttia.
  for (const firstSeed of [1, 100]) {
    let seed = firstSeed, activeSteps = 0, stepMs = 0, viewMs = 0, views = 0, cmdMs = 0, games = 0, maxUnits = 0, dug = 0;
    const target = Math.round(20 * 60 / TICK);
    while (activeSteps < target) {
      const s = createGame(seed++);
      games++;
      const depots = [{}, {}];
      // Joka toisessa pelissä toinen puoli kaivautuu ja toinen hyökkää.
      const digger = games % 2 === 0 ? 1 : -1;
      for (let k = 0; s.winner === null && activeSteps < target; k++) {
        if (k % 100 === 0) {
          const c0 = performance.now();
          for (const p of [0, 1]) {
            if (p === digger) trenchAI(s, p, depots[p]);
            else simpleAI(s, p, depots[p]);
          }
          if (k % 600 === 0) {
            for (const p of [0, 1]) {
              applyCommand(s, p, { t: 'pyyda', tyyppi: 'jalkavaki' });
              if (k % 1800 === 0) applyCommand(s, p, { t: 'pyyda', tyyppi: 'kuormaauto' });
            }
          }
          cmdMs += performance.now() - c0;
        }
        const t0 = performance.now();
        step(s, TICK);
        stepMs += performance.now() - t0;
        activeSteps++;
        maxUnits = Math.max(maxUnits, s.units.length);
        if (k % 10 === 0) {
          const v0 = performance.now();
          getView(s, 0); getView(s, 1);
          viewMs += performance.now() - v0; views += 2;
        }
        if (k % 1000 === 0) {
          const bad = findNaN(s);
          assert.equal(bad, null, `NaN/Infinity: ${bad} (siemen ${seed - 1}, t=${s.time})`);
        }
      }
      assert.equal(findNaN(s), null);
      for (const v of s.trench) assert.ok(v >= 0 && v <= 1, `hautataso ${v}`);
      if (digger >= 0) dug += s.trench.reduce((a, v) => a + (v >= 1 ? 1 : 0), 0);
    }
    const avg = stepMs / activeSteps;
    console.log(`  siemenet ${firstSeed}–${seed - 1}: ${games} peliä, ${(activeSteps * TICK).toFixed(0)} s aktiivista peliaikaa, `
      + `askel ${avg.toFixed(3)} ms, getView ${(viewMs / views).toFixed(3)} ms, tekoälyn komennot yht. ${cmdMs.toFixed(0)} ms, yksiköitä enintään ${maxUnits}, `
      + `valmiita hautaruutuja ${dug}`);
    assert.ok(avg < 2, `askel kesti keskimäärin ${avg} ms`);
    assert.ok(dug > 0, 'kaivava tekoäly ei saanut yhtään hautaruutua valmiiksi');
  }
});

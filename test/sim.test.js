import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createGame, step, applyCommand, getView, canBuildDepot, TICK, T, MAP_W, MAP_H,
} from '../src/sim/index.js';
import { findPath, costTable } from '../src/sim/pathfind.js';
import { generateMap } from '../src/sim/mapgen.js';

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

/** Pakottaa alueen pelloksi (vain testejä varten, ei reitinhakua tämän jälkeen). */
function paint(state, cx, cy, r, terrain = T.PELTO) {
  const { map } = state;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (x >= 0 && y >= 0 && x < map.w && y < map.h) map.terrain[y * map.w + x] = terrain;
  }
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
    applyCommand(s, 0, { t: 'liiku', ids, x: 80, y: 48 });
    run(s, 30);
  }
  assert.equal(JSON.stringify(a.units), JSON.stringify(b.units));
  assert.equal(a.rng, b.rng);
});

test('kartan rakenne: kotiasemat, metsää noin 30 %, tuotantopaikat ja joki', () => {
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
    assert.ok(sites.length >= 4 && sites.length <= 6, `tuotantopaikkoja ${sites.length}`);
    assert.ok(sites.some((s) => s.type === 'maatila'));
    assert.ok(sites.some((s) => s.type === 'tehdas'));
    for (const s of sites) assert.match(s.name, /^\S+n (maatila|ammustehdas)$/);
  }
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
  assert.ok(texts.includes('1. komppania pakenee'), texts.join(' | '));
  assert.ok(texts.includes('1. komppania antautui'), texts.join(' | '));
  assert.ok(texts.indexOf('1. komppania pakenee') < texts.indexOf('1. komppania antautui'));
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
  assert.ok(s.players[0].messages.some((m) => m.text === '1. komppania toipui'));
});

test('yksikkö täydentää itsensä varikolta', () => {
  const s = createGame(31);
  const home = station(s, 0);
  const u = s.units.find((x) => x.owner === 0);
  s.units = [u];
  // Rakennetaan varikko komppanian viereen ja merkitään valmiiksi.
  let depot = null;
  for (let dx = -6; dx <= 6 && !depot; dx++) for (let dy = -6; dy <= 6 && !depot; dy++) {
    const r = applyCommand(s, 0, { t: 'rakennaVarikko', x: u.x + dx, y: u.y + dy });
    if (r.ok) depot = s.structures.find((x) => x.id === r.id);
  }
  assert.ok(depot, 'varikkoa ei voitu rakentaa');
  assert.equal(depot.built, 0);
  assert.equal(depot.name, 'Varikko 1');
  run(s, 31);
  assert.equal(depot.built, 1);
  assert.ok(s.players[0].messages.some((m) => m.text === 'Varikko 1 valmistui'));

  depot.stock.ruoka = 100; depot.stock.ammukset = 100;
  u.x = depot.x + 1; u.y = depot.y; u.path = null;
  u.food = 0; u.ammo = 0;
  run(s, 5);
  assert.ok(u.food > 13 && u.food <= 15 + 1e-9, `ruoka ${u.food}`);
  assert.ok(u.ammo > 14 && u.ammo <= 15 + 1e-9, `ammukset ${u.ammo}`);
  assert.ok(Math.abs(depot.stock.ammukset - (100 - u.ammo)) < 1e-6);
  run(s, 20);
  assert.ok(Math.abs(u.ammo - 40) < 1e-6, 'ammukset eivät täyttyneet');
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
  const r = applyCommand(s, 0, { t: 'uusiReitti', mista: home.id, minne: depot.id, lasti: 'molemmat' });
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
  assert.ok(depot.stock.ruoka >= 40, `ruokaa varikolla ${depot.stock.ruoka}`);
  assert.ok(depot.stock.ammukset >= 40, `ammuksia varikolla ${depot.stock.ammukset}`);
  // Kokonaismäärä säilyy: kotiaseman tuotanto = varastot + lastit.
  const total = home.stock.ruoka + depot.stock.ruoka + s.trucks.reduce((a, t) => a + t.cargo.ruoka, 0);
  assert.ok(Math.abs(total - (300 + 1.2 * s.time)) < 0.5, `ruokaa hävisi tai syntyi: ${total}`);

  // Lasti vain ammuksia.
  assert.ok(applyCommand(s, 0, { t: 'muutaReitti', reitti: r.id, lasti: 'ammukset', autoja: 1 }).ok);
  const food0 = depot.stock.ruoka;
  run(s, 120);
  assert.ok(depot.stock.ruoka <= food0 + 40.01, 'ruokaa kuljetettiin vaikka lasti oli ammukset');
  assert.equal(s.routes[0].kaytossa, 1);

  // Reitin poisto vapauttaa autot.
  assert.ok(applyCommand(s, 0, { t: 'poistaReitti', reitti: r.id }).ok);
  step(s, TICK);
  assert.ok(s.trucks.filter((t) => t.owner === 0).every((t) => t.route === null && t.phase === 'vapaa'));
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
  outer: for (cy = 12; cy < s.map.h - 12; cy += 3) for (cx = 25; cx < 70; cx += 3) if (minStructDist(s, cx, cy) > 12) break outer;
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
  assert.ok(a.ammo < 40 && b.ammo < 40, `ammukset ${a.ammo} ${b.ammo}`);
  assert.ok(a.men < 100 && b.men < 100, `miehet ${a.men} ${b.men}`);
  assert.ok(shots >= 16, `laukauksia ${shots}`);
  // 15 s / 1.5 s ≈ 10 laukausta kumpikin, 0.5 ammusta kukin.
  assert.ok(Math.abs((40 - a.ammo) - 0.5 * Math.round((40 - a.ammo) / 0.5)) < 1e-9);
  assert.ok(a.morale < 80 || b.morale < 80);
  assert.ok(a.state === 'taistelee' || a.state === 'pakenee');
  const v = getView(s, 0);
  assert.ok(v.units.find((x) => x.id === a.id).firing !== undefined);
});

test('ammukseton yksikkö ei ammu', () => {
  const { s, a, b } = duel(6);
  a.ammo = 0;
  run(s, 15);
  assert.equal(b.men, 100, 'ammukseton yksikkö ampui');
  assert.ok(a.men < 100, 'vihollinen ei ampunut');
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
  for (const k of ['morale', 'food', 'ammo', 'state', 'entrenched', 'firing', 'name']) assert.ok(k in own, k);
  assert.equal(own.name, '1. komppania');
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
  for (const k of ['morale', 'food', 'ammo', 'state', 'entrenched', 'firing']) assert.ok(!(k in eb), `vuoti ${k}`);
  assert.notEqual(eb.name, b.name);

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
  b.x = 140.5; b.y = 80.5;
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
  run(s, 25.05);
  assert.equal(s.trucks.length, trucks0 + 1);
  run(s, 15.05);
  assert.equal(s.units.length, units0 + 1);
  const texts = s.players[0].messages.map((m) => m.text);
  assert.ok(texts.includes('Kuorma-auto 4 saapui kotiasemalle'), texts.join('|'));
  assert.ok(texts.includes('5. komppania saapui kotiasemalle'), texts.join('|'));
  assert.ok(s.players[0].messages.every((m, i, arr) => i === 0 || m.n > arr[i - 1].n));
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
      const r = applyCommand(s, p, { t: 'uusiReitti', mista: home.id, minne: depotState.id, lasti: 'molemmat' });
      if (r.ok) applyCommand(s, p, { t: 'muutaReitti', reitti: r.id, autoja: 2 });
    }
  }
}

test('savutesti: kaksi tekoälyä 20 min peliaikaa, ei NaN-arvoja, askel keskimäärin alle 2 ms', () => {
  // Pelit ratkeavat usein jo muutamassa minuutissa, joten pelataan peräkkäisiä pelejä,
  // kunnes aktiivista (ratkaisematonta) peliaikaa on kertynyt 20 minuuttia.
  for (const firstSeed of [1, 100]) {
    let seed = firstSeed, activeSteps = 0, stepMs = 0, viewMs = 0, views = 0, cmdMs = 0, games = 0, maxUnits = 0;
    const target = Math.round(20 * 60 / TICK);
    while (activeSteps < target) {
      const s = createGame(seed++);
      games++;
      const depots = [{}, {}];
      for (let k = 0; s.winner === null && activeSteps < target; k++) {
        if (k % 100 === 0) {
          const c0 = performance.now();
          simpleAI(s, 0, depots[0]);
          simpleAI(s, 1, depots[1]);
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
    }
    const avg = stepMs / activeSteps;
    console.log(`  siemenet ${firstSeed}–${seed - 1}: ${games} peliä, ${(activeSteps * TICK).toFixed(0)} s aktiivista peliaikaa, `
      + `askel ${avg.toFixed(3)} ms, getView ${(viewMs / views).toFixed(3)} ms, tekoälyn komennot yht. ${cmdMs.toFixed(0)} ms, yksiköitä enintään ${maxUnits}`);
    assert.ok(avg < 2, `askel kesti keskimäärin ${avg} ms`);
  }
});

// Phaser-scene: piirtää aktiivisen pelaajan näkymän, hoitaa syötteen, kameran ja tilat.

import { TILE, TER, SIDES, CARGO_ORDER, LIMITS } from './theme.js';
import { bakeTerrain, FogLayer } from './terrain.js';
import { TrenchLayer, trenchLine, trenchInfo } from './trench.js';
import * as D from './draw.js';

const DRAG_PX = 5;          // tätä pidempi veto on laatikkovalinta
const EDGE_PX = 14;         // reunavierityksen vyöhyke
const PAN_SPEED = 900;      // näytön pikseliä sekunnissa
const ZOOM_MIN = 0.45, ZOOM_MAX = 3.2;
const START_ZOOM = 2;

export class GameScene extends Phaser.Scene {
  constructor(ctx) {
    super({ key: 'peli' });
    this.session = ctx.session;
    this.hud = ctx.hud;
    this.onNewGame = ctx.newGame;
  }

  create() {
    const map = this.session.map;
    this.W = map.w; this.H = map.h;
    this.PW = map.w * TILE; this.PH = map.h * TILE;

    bakeTerrain(this, map, 'maasto');
    this.add.image(0, 0, 'maasto').setOrigin(0, 0).setDepth(0);
    this.trenches = new TrenchLayer(this, map, 0.5);
    this.gRoutes = this.add.graphics().setDepth(1);
    this.gStruct = this.add.graphics().setDepth(2);
    this.gUnits = this.add.graphics().setDepth(3);
    this.gFx = this.add.graphics().setDepth(4);
    this.fog = new FogLayer(this, map, 5);
    this.gOver = this.add.graphics().setDepth(6);
    this.labels = new Map();

    // Käyttöliittymän tila (ei osa simulaatiota)
    this.ui = {
      sel: null,          // { kind:'own', ids:Set } | { kind:'struct', id } | { kind:'enemy', id }
      mode: null,         // null | 'rakenna' | 'reitti' | 'kaiva'
      routeFrom: null,    // reittitilan lähtörakennus
      selRoute: null,
      modeText: '',
      notes: [[], []],    // paikalliset ilmoitukset lokiin pelaajittain
    };
    this.disp = new Map();     // id -> pehmennetty piirtosijainti
    this.markers = [];
    this.keys = new Set();
    this.ptr = { sx: -1, sy: -1, inside: false };
    this.drag = null;          // { kind:'box'|'pan'|'line', sx, sy, ... }
    this.camMem = [null, null];
    this.lastBuildCheck = { key: '', res: { ok: false } };

    const cam = this.cameras.main;
    cam.setBackgroundColor('#1a1d14');
    cam.setBounds(-TILE * 4, -TILE * 4, this.PW + TILE * 8, this.PH + TILE * 8);
    this.applyCam(this.defaultCam(this.session.activePlayer));

    this.scale.on('resize', (size) => { this.cameras.resize(size.width, size.height); });

    this.setupInput();
    this.hud.attach(this);
    this.hud.banner('Vuorossa: ' + SIDES[this.session.activePlayer].name, this.session.activePlayer);
  }

  // ------------------------------------------------------------------
  // Kamera
  // ------------------------------------------------------------------

  defaultCam(player) {
    const st = this.session.map.stations[player];
    const dir = player === 0 ? 1 : -1;
    const cx = (st.x + 0.5 + dir * 11) * TILE, cy = (st.y + 0.5) * TILE;
    const cam = this.cameras.main;
    return { cx, cy, zoom: Math.max(this.minZoom(), Math.min(START_ZOOM, cam.width / (26 * TILE))) };
  }

  minZoom() {
    const cam = this.cameras.main;
    return Math.max(ZOOM_MIN, Math.min(cam.width / (this.PW + TILE * 8), cam.height / (this.PH + TILE * 8)));
  }

  applyCam(c) {
    const cam = this.cameras.main;
    cam.setZoom(c.zoom);
    cam.centerOn(c.cx, c.cy);
  }

  saveCam() {
    const cam = this.cameras.main;
    return { cx: cam.scrollX + cam.width / 2, cy: cam.scrollY + cam.height / 2, zoom: cam.zoom };
  }

  /** Näytön piste (kanvaasin pikseleinä) maailman pikseleiksi. */
  toWorldPx(sx, sy) {
    const cam = this.cameras.main;
    return {
      x: cam.scrollX + cam.width / 2 + (sx - cam.width / 2) / cam.zoom,
      y: cam.scrollY + cam.height / 2 + (sy - cam.height / 2) / cam.zoom,
    };
  }
  toTile(sx, sy) {
    const p = this.toWorldPx(sx, sy);
    return { x: p.x / TILE, y: p.y / TILE };
  }

  zoomAt(sx, sy, factor) {
    const cam = this.cameras.main;
    const before = this.toWorldPx(sx, sy);
    const z = Math.max(this.minZoom(), Math.min(ZOOM_MAX, cam.zoom * factor));
    cam.setZoom(z);
    cam.scrollX = before.x - cam.width / 2 - (sx - cam.width / 2) / z;
    cam.scrollY = before.y - cam.height / 2 - (sy - cam.height / 2) / z;
  }

  // ------------------------------------------------------------------
  // Syöte
  // ------------------------------------------------------------------

  setupInput() {
    const canvas = this.game.canvas;
    const local = (e) => {
      const r = canvas.getBoundingClientRect();
      return { sx: (e.clientX - r.left) * (this.cameras.main.width / r.width), sy: (e.clientY - r.top) * (this.cameras.main.height / r.height) };
    };
    this._handlers = [];
    const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); this._handlers.push([target, type, fn, opts]); };

    on(document, 'contextmenu', (e) => e.preventDefault());

    on(canvas, 'pointerdown', (e) => {
      const p = local(e);
      this.ptr.sx = p.sx; this.ptr.sy = p.sy; this.ptr.inside = true;
      if (this.ui.mode === 'kaiva' && (e.button === 0 || e.button === 2)) {
        // kaivutila: vasen veto = hautalinja, oikea veto = suunnitelman peruutus
        this.drag = { kind: 'line', op: e.button === 0 ? 'kaiva' : 'peru', button: e.button, sx: p.sx, sy: p.sy, ex: p.sx, ey: p.sy };
        try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synteettinen osoitin */ }
      } else if (e.button === 0) {
        this.drag = { kind: 'box', sx: p.sx, sy: p.sy, ex: p.sx, ey: p.sy, shift: e.shiftKey };
        try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synteettinen osoitin */ }
      } else if (e.button === 1) {
        e.preventDefault();
        const cam = this.cameras.main;
        this.drag = { kind: 'pan', sx: p.sx, sy: p.sy, scrollX: cam.scrollX, scrollY: cam.scrollY };
        try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synteettinen osoitin */ }
      } else if (e.button === 2) {
        this.rightClick(p.sx, p.sy);
      }
    });
    on(window, 'pointermove', (e) => {
      const p = local(e);
      this.ptr.sx = p.sx; this.ptr.sy = p.sy;
      if (e.target === canvas) this.ptr.inside = true;
      if (!this.drag) return;
      if (this.drag.kind === 'box' || this.drag.kind === 'line') { this.drag.ex = p.sx; this.drag.ey = p.sy; }
      else if (this.drag.kind === 'pan') {
        const cam = this.cameras.main;
        cam.scrollX = this.drag.scrollX - (p.sx - this.drag.sx) / cam.zoom;
        cam.scrollY = this.drag.scrollY - (p.sy - this.drag.sy) / cam.zoom;
      }
    });
    on(window, 'pointerup', (e) => {
      if (!this.drag) return;
      const d = this.drag;
      if (d.kind === 'line') {
        if (e.button !== d.button) return;
        this.drag = null;
        const p = local(e);
        d.ex = p.sx; d.ey = p.sy;
        this.commitLine(d);
        this.hud.dirty();
        return;
      }
      this.drag = null;
      if (d.kind === 'box' && e.button === 0) {
        const p = local(e);
        if (Math.hypot(p.sx - d.sx, p.sy - d.sy) < DRAG_PX) this.leftClick(d.sx, d.sy, e.shiftKey);
        else this.boxSelect(d.sx, d.sy, p.sx, p.sy, e.shiftKey);
        this.hud.dirty();
      }
    });
    // keskinapin automaattivieritys ja oikean napin aux-klikkaus pois
    on(canvas, 'mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    on(canvas, 'auxclick', (e) => e.preventDefault());
    on(canvas, 'pointerleave', () => { this.ptr.inside = false; });
    on(canvas, 'pointerenter', () => { this.ptr.inside = true; });
    on(canvas, 'wheel', (e) => {
      e.preventDefault();
      const p = local(e);
      this.zoomAt(p.sx, p.sy, Math.pow(1.0015, -e.deltaY));
    }, { passive: false });
    on(window, 'blur', () => { this.keys.clear(); this.ptr.inside = false; });

    on(window, 'keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(k)) e.preventDefault();
      this.keys.add(k);
      if (e.repeat) return;
      this.keyCommand(k);
    });
    on(window, 'keyup', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
    });

    this.events.once('shutdown', () => {
      for (const [t, type, fn, opts] of this._handlers) t.removeEventListener(type, fn, opts);
    });
  }

  keyCommand(k) {
    const s = this.session;
    switch (k) {
      case 'Tab': this.switchPlayer(); break;
      case 'p': s.togglePause(); break;
      case '1': s.setSpeed(1); s.paused = false; break;
      case '2': s.setSpeed(2); s.paused = false; break;
      case '3': s.setSpeed(4); s.paused = false; break;
      case 'b': this.action('rakenna'); break;
      case 'j': this.action('pyyda', { v: 'jalkavaki' }); break;
      case 'k': this.action('pyyda', { v: 'kuormaauto' }); break;
      case 'r': this.action('uusi-reitti'); break;
      case 't': this.action('kaiva'); break;
      case 'f': s.setRevealAll(!s.revealAll); this.fog.reset(); break;
      case 'h': this.hud.toggleHelp(); break;
      case 'Escape':
        if (this.drag && this.drag.kind === 'line') this.drag = null;
        else if (this.ui.mode) this.setMode(null);
        else if (this.hud.helpOpen) this.hud.toggleHelp(false);
        else { this.ui.sel = null; this.ui.selRoute = null; }
        break;
      default: return;
    }
    this.hud.dirty();
  }

  /** HUDin ja näppäinten yhteinen toimintojen käsittelijä. */
  action(act, data = {}) {
    const s = this.session, v = s.view(), ui = this.ui;
    const routeById = (id) => v.routes.find((r) => r.id === Number(id));
    switch (act) {
      case 'tauko': s.togglePause(); break;
      case 'nopeus': s.setSpeed(Number(data.v) || 1); s.paused = false; break;
      case 'vaihda': this.switchPlayer(); break;
      case 'sumu': s.setRevealAll(!s.revealAll); this.fog.reset(); break;
      case 'ohje': this.hud.toggleHelp(); break;
      case 'uusi-peli': this.onNewGame && this.onNewGame(); break;
      case 'rakenna':
        this.setMode(ui.mode === 'rakenna' ? null : 'rakenna');
        break;
      case 'kaiva':
        this.setMode(ui.mode === 'kaiva' ? null : 'kaiva');
        break;
      case 'pyyda': {
        const r = this.send({ t: 'pyyda', tyyppi: data.v });
        if (r.ok) this.note(data.v === 'jalkavaki' ? 'Kiväärijoukkue pyydetty kotiasemalle.' : 'Kuorma-auto pyydetty kotiasemalle.');
        break;
      }
      case 'uusi-reitti': {
        const st = ui.sel && ui.sel.kind === 'struct' ? v.structures.find((x) => x.id === ui.sel.id) : null;
        if (!st || st.owner !== v.me) { this.hud.toast('Valitse ensin oma rakennus, josta reitti lähtee.'); break; }
        if (ui.mode === 'reitti') { this.setMode(null); break; }
        ui.routeFrom = st.id;
        this.setMode('reitti');
        break;
      }
      case 'pysahdy': {
        if (ui.sel && ui.sel.kind === 'own' && ui.sel.ids.size) this.send({ t: 'pysahdy', ids: [...ui.sel.ids] });
        break;
      }
      case 'valitse': ui.sel = { kind: 'own', ids: new Set([Number(data.id)]) }; break;
      case 'reitti-valitse': ui.selRoute = ui.selRoute === Number(data.id) ? null : Number(data.id); break;
      case 'reitti-lasti': {
        const r = routeById(data.id);
        if (!r) break;
        const next = CARGO_ORDER[(CARGO_ORDER.indexOf(r.lasti) + 1) % CARGO_ORDER.length];
        this.send({ t: 'muutaReitti', reitti: r.id, lasti: next });
        ui.selRoute = r.id;
        break;
      }
      case 'reitti-autot': {
        const r = routeById(data.id);
        if (!r) break;
        const n = Math.max(0, Math.min(20, r.autoja + Number(data.d)));
        if (n !== r.autoja) this.send({ t: 'muutaReitti', reitti: r.id, autoja: n });
        ui.selRoute = r.id;
        break;
      }
      case 'reitti-poista': {
        const r = routeById(data.id);
        if (r && this.send({ t: 'poistaReitti', reitti: r.id }).ok) {
          if (ui.selRoute === r.id) ui.selRoute = null;
          this.note('Reitti poistettu.');
        }
        break;
      }
      default: break;
    }
    this.hud.dirty();
  }

  send(cmd) {
    const r = this.session.send(cmd);
    if (!r.ok) this.hud.toast(r.error || 'Komento epäonnistui');
    return r;
  }

  note(text) {
    const p = this.session.activePlayer;
    this.ui.notes[p].push({ time: this.session.view().time, text });
    if (this.ui.notes[p].length > 20) this.ui.notes[p].shift();
  }

  setMode(mode) {
    this.ui.mode = mode;
    if (this.drag && this.drag.kind === 'line') this.drag = null;
    this.ui.lastLine = null;
    if (mode !== 'reitti') this.ui.routeFrom = null;
    this.ui.modeText = '';
  }

  // --- Kaivutila ---

  /** Vedon päätepisteet ruutujen keskipisteinä (simulaatio käyttää floor-ruutuja). */
  lineEnds(d) {
    const a = this.toTile(d.sx, d.sy), b = this.toTile(d.ex, d.ey);
    const c = (v, max) => Math.max(0, Math.min(max - 1, Math.floor(v))) + 0.5;
    return { x1: c(a.x, this.W), y1: c(a.y, this.H), x2: c(b.x, this.W), y2: c(b.y, this.H) };
  }

  /** Esikatselun ruudut luokiteltuina: 'uusi' | 'suunniteltu' | 'valmis' | 'este'. */
  linePreview(d, v) {
    const e = this.lineEnds(d);
    const key = `${d.op}|${e.x1},${e.y1},${e.x2},${e.y2}|${v.time}|${v.me}`;
    if (this.linePrev && this.linePrev.key === key) return this.linePrev;
    const terr = this.session.map.terrain, W = this.W;
    const tiles = trenchLine(e.x1, e.y1, e.x2, e.y2).map((p) => {
      const i = p.y * W + p.x;
      const t = terr[i];
      let cls;
      if (t === TER.JOKI || t === TER.SILTA) cls = 'este';
      else if (v.trench && v.trench[i] >= 255) cls = 'valmis';
      else if (v.plan && v.plan[i]) cls = 'suunniteltu';
      else cls = 'uusi';
      return { x: p.x, y: p.y, cls };
    });
    const last = tiles[tiles.length - 1];
    const cut = !last || last.x !== Math.floor(e.x2) || last.y !== Math.floor(e.y2);
    this.linePrev = { key, ends: e, tiles, cut };
    return this.linePrev;
  }

  commitLine(d) {
    const e = this.lineEnds(d);
    if (d.op === 'kaiva') {
      const r = this.send({ t: 'kaivaHauta', ...e });
      if (r.ok) this.ui.lastLine = 'Hautalinja merkitty. Lähellä olevat joukkueet kaivavat sen tarvikkeillaan.';
    } else {
      const r = this.send({ t: 'peruHauta', ...e });
      if (r.ok) this.ui.lastLine = 'Suunnitelma peruttu. Jo kaivettu osa jää paikalleen.';
    }
    this.linePrev = null;
  }

  switchPlayer() {
    const s = this.session;
    this.camMem[s.activePlayer] = this.saveCam();
    s.switchPlayer();
    const p = s.activePlayer;
    this.applyCam(this.camMem[p] || this.defaultCam(p));
    this.ui.sel = null;
    this.ui.selRoute = null;
    this.setMode(null);
    this.disp.clear();
    this.markers = [];
    this.fog.reset();
    this.drag = null;
    this.hud.banner('Vuorossa: ' + SIDES[p].name, p);
    this.hud.dirty();
  }

  // --- Osuman haku piirtosijainneista ---
  pick(tx, ty) {
    const v = this.session.view(), me = v.me;
    let best = null, bd = 1.0;
    const consider = (e, kind) => {
      const d = this.disp.get(e.id) || e;
      const dist = Math.hypot(d.x - tx, d.y - ty);
      if (dist < bd) { bd = dist; best = { e, kind }; }
    };
    for (const u of v.units) if (u.owner === me) consider(u, 'own');
    for (const t of v.trucks) if (t.owner === me) consider(t, 'own');
    if (best) return best;
    bd = 1.0;
    for (const u of v.units) if (u.owner !== me) consider(u, 'enemy');
    for (const t of v.trucks) if (t.owner !== me) consider(t, 'enemy');
    if (best) return best;
    return this.pickStruct(tx, ty);
  }

  /** Hiiren alla oleva oma joukkue (tunniste) tai null. */
  hoverUnit(v) {
    if (!this.ptr.inside || (this.drag && this.drag.kind !== 'box')) return null;
    const w = this.toTile(this.ptr.sx, this.ptr.sy);
    let best = null, bd = 1.0;
    for (const u of v.units) {
      if (u.owner !== v.me) continue;
      const d = this.disp.get(u.id) || u;
      const dist = Math.hypot(d.x - w.x, d.y - w.y);
      if (dist < bd) { bd = dist; best = u.id; }
    }
    return best;
  }

  pickStruct(tx, ty) {
    let best = null, bd = Infinity;
    for (const s of this.session.view().structures) {
      const dx = Math.abs(s.x - tx), dy = Math.abs(s.y - ty);
      if (dx < 1.6 && dy < 1.4 && dx + dy < bd) { bd = dx + dy; best = { e: s, kind: 'struct' }; }
    }
    return best;
  }

  leftClick(sx, sy, shift) {
    const ui = this.ui, v = this.session.view();
    const w = this.toTile(sx, sy);
    if (ui.mode === 'rakenna') {
      const x = Math.floor(w.x) + 0.5, y = Math.floor(w.y) + 0.5;
      const r = this.send({ t: 'rakennaVarikko', x, y });
      if (r.ok) {
        this.note('Varikon rakentaminen aloitettu.');
        if (!shift) this.setMode(null);
      }
      return;
    }
    if (ui.mode === 'reitti') {
      const hit = this.pickStruct(w.x, w.y);
      if (!hit || hit.e.owner !== v.me) {
        this.hud.toast('Klikkaa toista omaa rakennusta (Esc peruu).');
        return;
      }
      if (hit.e.id === ui.routeFrom) { this.hud.toast('Valitse eri rakennus kuin lähtöpaikka.'); return; }
      const r = this.send({ t: 'uusiReitti', mista: ui.routeFrom, minne: hit.e.id, lasti: CARGO_ORDER[0] });
      if (r.ok) {
        if (r.id !== undefined) ui.selRoute = r.id;
        this.note('Uusi reitti luotu.');
        this.setMode(null);
      }
      return;
    }
    const hit = this.pick(w.x, w.y);
    if (!hit) { if (!shift) ui.sel = null; return; }
    if (hit.kind === 'own') {
      if (shift && ui.sel && ui.sel.kind === 'own') {
        if (ui.sel.ids.has(hit.e.id)) ui.sel.ids.delete(hit.e.id); else ui.sel.ids.add(hit.e.id);
        if (!ui.sel.ids.size) ui.sel = null;
      } else {
        ui.sel = { kind: 'own', ids: new Set([hit.e.id]) };
      }
    } else if (hit.kind === 'enemy') {
      ui.sel = { kind: 'enemy', id: hit.e.id };
    } else {
      ui.sel = { kind: 'struct', id: hit.e.id };
    }
  }

  boxSelect(sx0, sy0, sx1, sy1, shift) {
    if (this.ui.mode) return;
    const a = this.toTile(Math.min(sx0, sx1), Math.min(sy0, sy1));
    const b = this.toTile(Math.max(sx0, sx1), Math.max(sy0, sy1));
    const v = this.session.view(), me = v.me;
    const ids = shift && this.ui.sel && this.ui.sel.kind === 'own' ? new Set(this.ui.sel.ids) : new Set();
    const inBox = (e) => {
      const d = this.disp.get(e.id) || e;
      return d.x >= a.x && d.x <= b.x && d.y >= a.y && d.y <= b.y;
    };
    // jalkaväki ensisijaisesti: autot mukaan vain, jos laatikossa ei ole jalkaväkeä
    const units = v.units.filter((u) => u.owner === me && inBox(u));
    const trucks = v.trucks.filter((t) => t.owner === me && inBox(t));
    for (const u of units) ids.add(u.id);
    if (!units.length || shift) for (const t of trucks) ids.add(t.id);
    this.ui.sel = ids.size ? { kind: 'own', ids } : (shift ? this.ui.sel : null);
  }

  rightClick(sx, sy) {
    const ui = this.ui;
    if (ui.mode) { this.setMode(null); this.hud.dirty(); return; }
    if (!ui.sel || ui.sel.kind !== 'own' || !ui.sel.ids.size) return;
    const w = this.toTile(sx, sy);
    const x = Math.max(0.5, Math.min(this.W - 0.5, w.x)), y = Math.max(0.5, Math.min(this.H - 0.5, w.y));
    const r = this.send({ t: 'liiku', ids: [...ui.sel.ids], x, y });
    this.markers.push({ x, y, t0: this.time.now / 1000, color: r.ok ? 0xc8f0a0 : 0xf0503c });
  }

  // ------------------------------------------------------------------
  // Päivitys ja piirto
  // ------------------------------------------------------------------

  update(time) {
    // Oma kello: Phaserin delta on tasoitettu, eikä se seuraa todellista aikaa matalalla ruudunpäivityksellä.
    const nowMs = performance.now();
    const realDt = this.lastMs === undefined ? 0 : (nowMs - this.lastMs) / 1000;
    this.lastMs = nowMs;
    const dt = Math.min(0.1, realDt);
    const t = time / 1000;
    const s = this.session;

    this.scrollCamera(dt);
    s.update(realDt);
    const v = s.view();
    const now = s.renderTime();
    const me = v.me;

    this.pruneSelection(v);
    this.smooth(v, dt);

    const structById = new Map();
    for (const st of v.structures) structById.set(st.id, st);

    // juoksuhaudat: piirretään vain, kun data muuttuu
    this.trenches.update(v, nowMs);

    // reitit
    const gR = this.gRoutes;
    gR.clear();
    D.drawRoutes(gR, v.routes, structById, t, this.ui.selRoute);

    // rakennukset
    const gS = this.gStruct;
    gS.clear();
    const sel = this.ui.sel;
    for (const st of v.structures) {
      D.drawStructure(gS, st, t, {
        selected: sel && sel.kind === 'struct' && sel.id === st.id,
        own: st.owner === me,
        highlight: this.ui.mode === 'reitti' && st.owner === me && st.id !== this.ui.routeFrom,
      });
    }
    this.updateLabels(v);

    // autot ja yksiköt (pohjoisesta etelään, jotta päällekkäisyys näyttää luontevalta)
    const gU = this.gUnits;
    gU.clear();
    const ents = [];
    for (const tr of v.trucks) ents.push([tr, 1]);
    for (const u of v.units) ents.push([u, 0]);
    ents.sort((a, b) => (this.disp.get(a[0].id)?.y ?? a[0].y) - (this.disp.get(b[0].id)?.y ?? b[0].y));
    for (const [e, isTruck] of ents) {
      const d = this.disp.get(e.id);
      if (!d) continue;
      const selected = sel && ((sel.kind === 'own' && sel.ids.has(e.id)) || (sel.kind === 'enemy' && sel.id === e.id));
      const opts = { selected, own: e.owner === me, trench: !isTruck && e.inTrench ? trenchInfo(v, this.W, this.H, d.x, d.y) : null };
      if (isTruck) D.drawTruck(gU, e, d, t, opts);
      else D.drawUnit(gU, e, d, t, opts);
    }

    // efektit
    this.gFx.clear();
    D.drawEffects(this.gFx, v.effects, now);

    // sumu
    this.fog.update(v.vis);

    // päällyskerros: palkit, merkit, tilat, laatikko
    const gO = this.gOver;
    gO.clear();
    // täydet palkit valituille ja hiiren alla olevalle omalle yksikölle, muille vain varoitusmerkki
    const hover = this.hoverUnit(v);
    for (const u of v.units) {
      if (u.owner !== me || u.food === undefined) continue;
      const d = this.disp.get(u.id);
      if (!d) continue;
      const full = u.id === hover || (sel && sel.kind === 'own' && sel.ids.has(u.id));
      if (full) D.drawUnitBars(gO, u, d);
      else D.drawUnitWarning(gO, u, d, t);
    }
    this.markers = this.markers.filter((m) => D.drawMoveMarker(gO, m, t));
    this.drawModes(gO, v, structById, t);
    if (this.drag && this.drag.kind === 'box' && Math.hypot(this.drag.ex - this.drag.sx, this.drag.ey - this.drag.sy) >= DRAG_PX) {
      const a = this.toWorldPx(Math.min(this.drag.sx, this.drag.ex), Math.min(this.drag.sy, this.drag.ey));
      const b = this.toWorldPx(Math.max(this.drag.sx, this.drag.ex), Math.max(this.drag.sy, this.drag.ey));
      gO.fillStyle(0xfff2b0, 0.08);
      gO.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      gO.lineStyle(1 / this.cameras.main.zoom, 0xfff2b0, 0.9);
      gO.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }

    this.hud.update(performance.now());
  }

  drawModes(g, v, structById, t) {
    const ui = this.ui;
    if (ui.mode === 'rakenna') {
      D.drawExclusion(g, v.structures);
      if (this.ptr.inside) {
        const w = this.toTile(this.ptr.sx, this.ptr.sy);
        const x = Math.floor(w.x) + 0.5, y = Math.floor(w.y) + 0.5;
        const key = `${x},${y},${v.time}`;
        if (this.lastBuildCheck.key !== key) this.lastBuildCheck = { key, res: this.session.canBuildDepot(x, y) };
        const res = this.lastBuildCheck.res;
        D.drawGhostDepot(g, x, y, res.ok, t);
        ui.modeText = res.ok
          ? `Rakennustila: klikkaa rakentaaksesi varikon tähän (${LIMITS.depotCost} tarviketta lähellä olevilta joukkueilta) &middot; <kbd>Esc</kbd> peruu`
          : `Rakennustila: <span class="vaara-teksti">${res.error || 'ei sallittu'}</span> &middot; <kbd>Esc</kbd> peruu`;
      } else {
        ui.modeText = 'Rakennustila: vie osoitin kartalle &middot; <kbd>Esc</kbd> peruu';
      }
    } else if (ui.mode === 'kaiva') {
      this.drawDigMode(g, v, t);
    } else if (ui.mode === 'reitti') {
      const from = structById.get(ui.routeFrom);
      if (!from || from.owner !== v.me) { this.setMode(null); return; }
      ui.modeText = `Reittitila: ${from.name} &rarr; klikkaa kohderakennusta &middot; <kbd>Esc</kbd> peruu`;
      if (this.ptr.inside) {
        const p = this.toWorldPx(this.ptr.sx, this.ptr.sy);
        const x0 = from.x * TILE, y0 = from.y * TILE;
        const len = Math.hypot(p.x - x0, p.y - y0);
        if (len > 4) {
          const ux = (p.x - x0) / len, uy = (p.y - y0) / len;
          for (let d = 0; d < len; d += 10) {
            const e = Math.min(len, d + 6);
            g.lineStyle(2.5, 0xfff2b0, 0.85);
            g.lineBetween(x0 + ux * d, y0 + uy * d, x0 + ux * e, y0 + uy * e);
          }
        }
      }
    }
  }

  drawDigMode(g, v, t) {
    const ui = this.ui;
    const d = this.drag && this.drag.kind === 'line' ? this.drag : null;
    const help = 'vasen veto = hautalinja, oikea veto = peru suunnitelma &middot; <kbd>Esc</kbd> poistuu';
    if (!d) {
      ui.modeText = `Kaivutila: ${help}` + (ui.lastLine ? ` <span class="himmea">&middot; ${ui.lastLine}</span>` : '');
      if (this.ptr.inside) {
        const w = this.toTile(this.ptr.sx, this.ptr.sy);
        const x = Math.floor(w.x) * TILE, y = Math.floor(w.y) * TILE;
        g.lineStyle(1.5, 0xfff2b0, 0.6 + 0.3 * Math.sin(t * 6));
        g.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
      }
      return;
    }
    const prev = this.linePreview(d, v);
    const dig = d.op === 'kaiva';
    const own = SIDES[v.me].light;
    const COL = dig
      ? { uusi: own, suunniteltu: own, valmis: 0x9a9a8a, este: 0xf0503c }
      : { uusi: 0x9a9a8a, suunniteltu: 0xf0503c, valmis: 0x9a9a8a, este: 0x9a9a8a };
    const counts = { uusi: 0, suunniteltu: 0, valmis: 0, este: 0 };
    // yhdysviiva ruutujen keskipisteiden kautta
    if (prev.tiles.length > 1) {
      g.lineStyle(4, 0x14140c, 0.45);
      g.beginPath();
      prev.tiles.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, (p.x + 0.5) * TILE, (p.y + 0.5) * TILE));
      g.strokePath();
    }
    for (const p of prev.tiles) {
      counts[p.cls]++;
      const x = p.x * TILE, y = p.y * TILE, col = COL[p.cls];
      const active = dig ? (p.cls === 'uusi' || p.cls === 'suunniteltu') : p.cls === 'suunniteltu';
      g.fillStyle(col, active ? 0.38 : 0.14);
      g.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
      g.lineStyle(1.2, col, active ? 0.95 : 0.45);
      g.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
      if (p.cls === 'este' || (!dig && !active)) {
        // ohitettava ruutu: risti
        g.lineStyle(1.2, col, 0.8);
        g.lineBetween(x + 4, y + 4, x + TILE - 4, y + TILE - 4);
        g.lineBetween(x + TILE - 4, y + 4, x + 4, y + TILE - 4);
      }
    }
    const parts = [];
    if (dig) {
      parts.push(`Hautalinja: <b>${counts.uusi}</b> uutta ruutua`);
      if (counts.suunniteltu) parts.push(`${counts.suunniteltu} jo suunniteltu`);
      if (counts.valmis) parts.push(`${counts.valmis} valmiina`);
      if (counts.este) parts.push(`<span class="vaara-teksti">${counts.este} joessa tai sillalla (ohitetaan)</span>`);
    } else {
      parts.push(`Peru suunnitelma: <b>${counts.suunniteltu}</b> ruutua`);
    }
    if (prev.cut) parts.push(`<span class="vaara-teksti">enintään ${LIMITS.lineMax} ruutua</span>`);
    ui.modeText = parts.join(' &middot; ') + ' &middot; päästä irti hyväksyäksesi, <kbd>Esc</kbd> peruu';
  }

  scrollCamera(dt) {
    const cam = this.cameras.main;
    let dx = 0, dy = 0;
    const k = this.keys;
    if (k.has('a') || k.has('ArrowLeft')) dx -= 1;
    if (k.has('d') || k.has('ArrowRight')) dx += 1;
    if (k.has('w') || k.has('ArrowUp')) dy -= 1;
    if (k.has('s') || k.has('ArrowDown')) dy += 1;
    if (this.ptr.inside && !this.drag && document.hasFocus()) {
      if (this.ptr.sx >= 0 && this.ptr.sx < EDGE_PX) dx -= 1;
      if (this.ptr.sx > cam.width - EDGE_PX) dx += 1;
      if (this.ptr.sy >= 0 && this.ptr.sy < EDGE_PX) dy -= 1;
      if (this.ptr.sy > cam.height - EDGE_PX) dy += 1;
    }
    if (dx || dy) {
      cam.scrollX += Math.sign(dx) * PAN_SPEED * dt / cam.zoom;
      cam.scrollY += Math.sign(dy) * PAN_SPEED * dt / cam.zoom;
    }
  }

  /** Pehmentää piirtosijainnit simulaation askelittaisista sijainneista. */
  smooth(v, dt) {
    const rate = 10 + 6 * this.session.speed;
    const kPos = 1 - Math.exp(-dt * rate);
    const kAng = 1 - Math.exp(-dt * 12);
    const seen = new Set();
    const upd = (e) => {
      seen.add(e.id);
      const h = e.heading ?? 0;
      let d = this.disp.get(e.id);
      if (!d || Math.hypot(d.x - e.x, d.y - e.y) > 4) {
        this.disp.set(e.id, { x: e.x, y: e.y, heading: h });
        return;
      }
      d.x += (e.x - d.x) * kPos;
      d.y += (e.y - d.y) * kPos;
      let da = h - d.heading;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      d.heading += da * kAng;
    };
    for (const u of v.units) upd(u);
    for (const t of v.trucks) upd(t);
    for (const id of this.disp.keys()) if (!seen.has(id)) this.disp.delete(id);
  }

  pruneSelection(v) {
    const sel = this.ui.sel;
    if (!sel) return;
    if (sel.kind === 'own') {
      const alive = new Set();
      for (const u of v.units) if (u.owner === v.me) alive.add(u.id);
      for (const t of v.trucks) if (t.owner === v.me) alive.add(t.id);
      for (const id of [...sel.ids]) if (!alive.has(id)) sel.ids.delete(id);
      if (!sel.ids.size) this.ui.sel = null;
    } else if (sel.kind === 'enemy') {
      if (!v.units.some((u) => u.id === sel.id) && !v.trucks.some((t) => t.id === sel.id)) this.ui.sel = null;
    } else if (sel.kind === 'struct') {
      if (!v.structures.some((s) => s.id === sel.id)) this.ui.sel = null;
    }
    if (this.ui.selRoute !== null && !v.routes.some((r) => r.id === this.ui.selRoute)) this.ui.selRoute = null;
  }

  updateLabels(v) {
    const zoomOk = this.cameras.main.zoom >= 0.9;
    const seen = new Set();
    for (const st of v.structures) {
      seen.add(st.id);
      let lab = this.labels.get(st.id);
      if (!lab) {
        lab = this.add.text(0, 0, '', {
          fontFamily: 'Georgia, serif', fontSize: '9px', color: '#f4ecd0',
          stroke: '#1a1a10', strokeThickness: 3,
        }).setOrigin(0.5, 0).setDepth(2.5).setResolution(3);
        this.labels.set(st.id, lab);
      }
      const text = st.name || '';
      if (lab.text !== text) lab.setText(text);
      const y = st.y * TILE + (st.type === 'kotiasema' ? 16 : 14) + ((st.built ?? 1) < 1 ? 6 : 0);
      lab.setPosition(st.x * TILE, y);
      lab.setVisible(zoomOk);
      lab.setAlpha(st.visible === false ? 0.6 : 1);
    }
    for (const [id, lab] of this.labels) if (!seen.has(id)) { lab.destroy(); this.labels.delete(id); }
  }
}


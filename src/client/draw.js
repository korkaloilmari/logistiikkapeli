// Dynaamisten kohteiden piirto Phaserin Graphics-olioilla: yksiköt, autot, rakennukset, reitit ja efektit.
// Kaikki koordinaatit sisään ruutuina, piirto pikseleinä (TILE px / ruutu).

import { TILE, SIDES, NEUTRAL, sideOf, CARGO_COLOR, LIMITS, RES_KEYS, cargoKeys, unitRes, UNIT_MAX } from './theme.js';

const TAU = Math.PI * 2;
let A = 1; // nykyinen läpinäkyvyyskerroin (esim. sumun alla muistetut rakennukset)

function fs(g, color, alpha = 1) { g.fillStyle(color, alpha * A); }
function ls(g, w, color, alpha = 1) { g.lineStyle(w, color, alpha * A); }

/** Täyttää paikallisissa koordinaateissa (x eteen, y oikealle) annetun monikulmion kierrettynä. */
function polyRot(g, cx, cy, ang, pts) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const out = new Array(pts.length);
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    out[i] = { x: cx + x * c - y * s, y: cy + x * s + y * c };
  }
  g.fillPoints(out, true);
}
function rectRot(g, cx, cy, ang, x0, y0, x1, y1) {
  polyRot(g, cx, cy, ang, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
}

function hashi(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------
// Jalkaväki: joukko pieniä sotilaita
// ---------------------------------------------------------------------------

export function soldierCount(men) {
  // noin 10 hahmoa täysvahvuisessa joukkueessa
  const per = Math.max(1, LIMITS.men / 10);
  return Math.max(1, Math.min(10, Math.ceil((men || 0) / per)));
}

/** Sotilaiden paikat pikseleinä (käytetään piirtoon ja valintarenkaan kokoon). */
function formation(u, px, py, h, t) {
  const n = soldierCount(u.men);
  const cols = n <= 3 ? n : n <= 6 ? 3 : n <= 8 ? 4 : 5;
  const rows = Math.ceil(n / cols);
  const fleeing = u.state === 'pakenee';
  const sp = fleeing ? 7.5 : 5.2;
  const fx = Math.cos(h), fy = Math.sin(h), rx = -fy, ry = fx;
  const moving = u.state === 'liikkuu' || fleeing;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const lat = (col - (inRow - 1) / 2) * sp + (row % 2 ? sp * 0.25 : 0);
    const lon = -(row - (rows - 1) / 2) * sp * 0.95;
    const j1 = (hashi(u.id, i) - 0.5) * (fleeing ? 4 : 1.6);
    const j2 = (hashi(i, u.id + 7) - 0.5) * (fleeing ? 4 : 1.6);
    const bob = moving ? Math.sin(t * 11 + i * 1.7) * 0.6 : 0;
    pts.push({
      x: px + rx * (lat + j1) + fx * (lon + j2 + bob),
      y: py + ry * (lat + j1) + fy * (lon + j2 + bob),
    });
  }
  return pts;
}

/**
 * Haudassa sotilaat asettuvat jonoon haudan suuntaisesti ja haudan pohjalle (ruudun keskilinjalle).
 * tr = trenchInfo(...) näkymän hautatiedosta; ruudut, joissa ei ole hautaa, ohitetaan.
 */
function trenchFormation(u, px, py, h, tr) {
  const n = soldierCount(u.men);
  let ax, ay;
  if (tr.horiz && !tr.vert) { ax = 1; ay = 0; }
  else if (tr.vert && !tr.horiz) { ax = 0; ay = 1; }
  else { ax = Math.abs(Math.sin(h)) > Math.abs(Math.cos(h)) ? 1 : 0; ay = 1 - ax; } // poikittain katseeseen nähden
  // haudan keskilinja: kohtisuora koordinaatti ruudun keskelle
  const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
  const bx = ay ? (tx + 0.5) * TILE : px, by = ax ? (ty + 0.5) * TILE : py;
  const sp = 3.4;
  const pts = [];
  for (let j = 0; pts.length < n && j < 30; j++) {
    const m = j === 0 ? 0 : (j % 2 ? 1 : -1) * Math.ceil(j / 2);
    const x = bx + ax * m * sp, y = by + ay * m * sp;
    if (tr.at(Math.floor(x / TILE), Math.floor(y / TILE)) >= 128) pts.push({ x, y });
  }
  // lyhyessä haudassa loput ahtautuvat väleihin
  for (let i = 0; pts.length < n; i++) {
    const p = pts[i % Math.max(1, pts.length)] || { x: bx, y: by };
    const off = (i % 2 ? -1 : 1) * 1.2;
    pts.push({ x: p.x + ax * sp * 0.5 + ay * off, y: p.y + ay * sp * 0.5 + ax * off });
  }
  return pts;
}

export function drawUnit(g, u, d, t, opts) {
  const px = d.x * TILE, py = d.y * TILE, h = d.heading;
  const side = sideOf(u.owner);
  const crouch = !!u.inTrench && !!opts.trench;
  const pts = crouch ? trenchFormation(u, px, py, h, opts.trench) : formation(u, px, py, h, t);
  // sotilaiden yläreuna: palkit ja varoitusmerkit piirretään tämän yläpuolelle
  let top = py;
  for (const p of pts) if (p.y < top) top = p.y;
  d.top = top - 3;
  const fx = Math.cos(h), fy = Math.sin(h), rx = -fy, ry = fx;

  // valintarengas maahan
  if (opts.selected) {
    const rel = (u.men || 0) / LIMITS.men;
    const rad = rel > 0.6 ? 19 : rel > 0.25 ? 15 : 11;
    ls(g, 1.5, opts.own ? 0xfff2b0 : 0xff6a50, 0.95);
    g.strokeEllipse(px, py, rad * 2.1, rad * 1.6);
    fs(g, opts.own ? 0xfff2b0 : 0xff6a50, 0.12);
    g.fillEllipse(px, py, rad * 2.1, rad * 1.6);
  }

  if (crouch) {
    drawCrouched(g, u, pts, fx, fy, rx, ry, side, t);
  } else {
    // varjot
    fs(g, 0x000000, 0.28);
    for (const p of pts) g.fillEllipse(p.x + 0.9, p.y + 1.1, 5.2, 4.2);

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      // kivääri
      const sx = p.x + rx * 1.4 - fx * 0.6, sy = p.y + ry * 1.4 - fy * 0.6;
      const ex = sx + fx * 4.2, ey = sy + fy * 4.2;
      ls(g, 1, 0x3a2a18, 1);
      g.lineBetween(sx, sy, ex, ey);
      // reppu, hartiat, kypärä
      fs(g, 0x4a4330, 1);
      g.fillCircle(p.x - fx * 1.3, p.y - fy * 1.3, 1.25);
      fs(g, side.uniform, 1);
      g.fillCircle(p.x, p.y, 2.1);
      fs(g, side.helmet, 1);
      g.fillCircle(p.x + fx * 0.35, p.y + fy * 0.35, 1.45);
      fs(g, 0xffffff, 0.25);
      g.fillCircle(p.x + fx * 0.35 - 0.5, p.y + fy * 0.35 - 0.5, 0.55);
      muzzle(g, u, i, ex, ey, fx, fy, t);
    }
  }

  // kaivaminen: multaa lentää lapioista
  if (u.digging || u.state === 'kaivaa') {
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const k = (t * 1.6 + i * 0.37) % 1;
      const side2 = (i & 2) ? 1 : -1;
      fs(g, 0x7a6040, 0.9 * (1 - k));
      g.fillCircle(p.x + rx * side2 * (1.5 + k * 3), p.y + ry * side2 * (1.5 + k * 3) - Math.sin(k * Math.PI) * 3, 0.9);
    }
  }

  // pakeneva: valkoinen liina näkyviin
  if (u.state === 'pakenee' && pts.length) {
    const p = pts[0];
    fs(g, 0xf4f1e6, 0.9 * (0.6 + 0.4 * Math.sin(t * 8)));
    g.fillRect(p.x - 1.5, p.y - 6, 3, 2);
  }
}

function muzzle(g, u, i, ex, ey, fx, fy, t) {
  if (u.firing && ((Math.floor(t * 14) + i * 3) % 5 === 0)) {
    fs(g, 0xffd36a, 0.95);
    g.fillCircle(ex + fx * 0.8, ey + fy * 0.8, 1.4);
    fs(g, 0xffffff, 0.9);
    g.fillCircle(ex + fx * 0.6, ey + fy * 0.6, 0.6);
  }
}

/** Kyyryssä haudassa: vain kypärä ja hartiat näkyvät, edessä rintavarustuksen säkit peittävät. */
function drawCrouched(g, u, pts, fx, fy, rx, ry, side, t) {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    // kivääri lepää rintavarustuksen päällä
    const sx = p.x + rx * 1.0, sy = p.y + ry * 1.0;
    const ex = sx + fx * 3.8, ey = sy + fy * 3.8;
    ls(g, 0.9, 0x3a2a18, 1);
    g.lineBetween(sx, sy, ex, ey);
    // hartiat varjossa ja kypärä
    fs(g, side.dark, 1);
    g.fillCircle(p.x - fx * 0.3, p.y - fy * 0.3, 1.6);
    fs(g, side.helmet, 1);
    g.fillCircle(p.x + fx * 0.2, p.y + fy * 0.2, 1.35);
    fs(g, 0xffffff, 0.22);
    g.fillCircle(p.x + fx * 0.2 - 0.45, p.y + fy * 0.2 - 0.45, 0.45);
    muzzle(g, u, i, ex, ey, fx, fy, t);
  }
  // rintavarustus sotilaiden edessä peittää vartalot osittain
  for (const p of pts) {
    const cx = p.x + fx * 2.0, cy = p.y + fy * 2.0;
    fs(g, 0x6d5f3c, 1);
    polyRot(g, cx, cy, Math.atan2(fy, fx), [[-0.9, -2.4], [0.9, -2.4], [0.9, 2.4], [-0.9, 2.4]]);
    fs(g, 0xc0ac76, 1);
    polyRot(g, cx, cy, Math.atan2(fy, fx), [[-0.6, -2.1], [0.6, -2.1], [0.6, -0.2], [-0.6, -0.2]]);
    polyRot(g, cx, cy, Math.atan2(fy, fx), [[-0.6, 0.2], [0.6, 0.2], [0.6, 2.1], [-0.6, 2.1]]);
  }
}

/** Yksikön resurssit ja moraali osuuksina 0..1 piirtojärjestyksessä: [osuus, väri]. */
function unitLevels(u) {
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const vals = [];
  for (const k of RES_KEYS) {
    const val = unitRes(u, k);
    if (val === undefined || !UNIT_MAX[k]) continue;
    vals.push([clamp(val / UNIT_MAX[k]), CARGO_COLOR[k] ?? 0xcccccc]);
  }
  vals.push([clamp((u.morale ?? 0) / LIMITS.morale), 0xd9d4f2]);
  return vals;
}

export const LOW_LEVEL = 0.3;   // alle tämän osuuden resurssi tai moraali on vähissä

/** Täydet palkit (valittu tai hiiren alla oleva oma yksikkö) sotilaiden yläpuolelle. */
export function drawUnitBars(g, u, d) {
  const vals = unitLevels(u);
  const w = 20, rowH = 2.5, hgt = vals.length * rowH;
  const x0 = d.x * TILE - w / 2;
  const y0 = (d.top ?? d.y * TILE - 12) - hgt - 1;
  A = 1;
  fs(g, 0x111008, 0.75);
  g.fillRect(x0 - 1, y0 - 1, w + 2, hgt + 1);
  vals.forEach(([v, col], i) => {
    fs(g, v < LOW_LEVEL ? 0xe0533f : col, 1);
    g.fillRect(x0, y0 + i * rowH, Math.max(0.5, w * v), 1.7);
  });
}

/** Pieni varoitusmerkki muille omille yksiköille: pallo kunkin vähissä olevan resurssin värillä. */
export function drawUnitWarning(g, u, d, t) {
  const low = unitLevels(u).filter(([v]) => v < LOW_LEVEL);
  if (!low.length) return;
  A = 1;
  const r = 2.1, gap = 1.2, n = low.length;
  const x0 = d.x * TILE - (n * 2 * r + (n - 1) * gap) / 2 + r;
  const y = (d.top ?? d.y * TILE - 12) - r - 1;
  const pulse = 0.75 + 0.25 * Math.sin(t * 5);
  low.forEach(([, col], i) => {
    const x = x0 + i * (2 * r + gap);
    fs(g, 0x111008, 0.85);
    g.fillCircle(x, y, r + 0.9);
    fs(g, col, pulse);
    g.fillCircle(x, y, r);
    // huutomerkki
    fs(g, 0x111008, 0.9);
    g.fillRect(x - 0.35, y - 1.4, 0.7, 1.7);
    g.fillRect(x - 0.35, y + 0.7, 0.7, 0.6);
  });
}

// ---------------------------------------------------------------------------
// Kuorma-auto: suunnattu ajoneuvo, lastin väri näkyy lavalla
// ---------------------------------------------------------------------------

export function drawTruck(g, tr, d, t, opts) {
  const px = d.x * TILE, py = d.y * TILE, h = d.heading;
  const side = sideOf(tr.owner);
  if (opts.selected) {
    ls(g, 1.5, opts.own ? 0xfff2b0 : 0xff6a50, 0.95);
    g.strokeCircle(px, py, 9.5);
  }
  // varjo
  fs(g, 0x000000, 0.3);
  rectRot(g, px + 1.2, py + 1.6, h, -6, -3.2, 6, 3.2);
  // pyörät
  fs(g, 0x1c1a16, 1);
  for (const [wx, wy] of [[-4, -3.3], [-4, 2.1], [3.4, -3.3], [3.4, 2.1]]) rectRot(g, px, py, h, wx - 1.2, wy, wx + 1.2, wy + 1.2);
  // lava
  fs(g, 0x6b5637, 1);
  rectRot(g, px, py, h, -6, -2.8, 1.6, 2.8);
  const cargo = tr.cargo;
  if (cargo) {
    let tot = 0;
    for (const k of RES_KEYS) tot += cargo[k] || 0;
    if (tot > 0.01) {
      const fill = Math.max(0.25, Math.min(1, tot / LIMITS.truckCap));
      const len = 7 * fill, x0 = -5.6;
      let x = x0;
      for (const k of RES_KEYS) {
        const l = len * ((cargo[k] || 0) / tot);
        if (l > 0.05) { fs(g, CARGO_COLOR[k] ?? 0xcccccc, 1); rectRot(g, px, py, h, x, -2.3, x + l, 2.3); }
        x += l;
      }
      // laatikoiden saumat
      fs(g, 0x000000, 0.25);
      for (let x = x0 + 1.75; x < x0 + len; x += 1.75) rectRot(g, px, py, h, x, -2.3, x + 0.3, 2.3);
    } else {
      // tyhjä lava: laudat
      fs(g, 0x8a7048, 1);
      for (let x = -5.4; x < 1.2; x += 1.6) rectRot(g, px, py, h, x, -2.4, x + 1, 2.4);
    }
  } else {
    // vihollisen auto: pressu, lasti ei näy
    fs(g, 0x7d7656, 1);
    rectRot(g, px, py, h, -5.8, -2.6, 1.4, 2.6);
    fs(g, 0x000000, 0.18);
    for (let x = -4.4; x < 1; x += 2) rectRot(g, px, py, h, x, -2.6, x + 0.4, 2.6);
  }
  // ohjaamo
  fs(g, side.dark, 1);
  rectRot(g, px, py, h, 1.8, -2.9, 6.2, 2.9);
  fs(g, side.main, 1);
  rectRot(g, px, py, h, 2.0, -2.5, 4.2, 2.5);
  fs(g, 0xcfe2ea, 0.9);
  rectRot(g, px, py, h, 4.3, -2.2, 5.0, 2.2);
  fs(g, side.main, 1);
  rectRot(g, px, py, h, 5.0, -2.5, 6.0, 2.5); // konepelti
  // vauriot: savua
  const hp = tr.hp ?? LIMITS.truckHp;
  if (hp < LIMITS.truckHp * 0.5) {
    for (let i = 0; i < 3; i++) {
      const k = ((t * 0.8 + i / 3) % 1);
      fs(g, 0x3a3a3a, 0.45 * (1 - k));
      g.fillCircle(px - Math.cos(h) * (3 + k * 6) + k * 3, py - Math.sin(h) * (3 + k * 6) - k * 5, 1.5 + k * 3);
    }
  }
}

// ---------------------------------------------------------------------------
// Rakennukset: ylhäältä kuvattuja taloja, omistajan lippu ja valtausrengas
// ---------------------------------------------------------------------------

function roofGable(g, x, y, w, h, c1, c2, horizontal = true) {
  // harjakatto ylhäältä: kaksi lappeen sävyä ja harja
  fs(g, 0x000000, 0.3);
  g.fillRect(x + 2, y + 2.5, w, h);
  if (horizontal) {
    fs(g, c1, 1); g.fillRect(x, y, w, h / 2);
    fs(g, c2, 1); g.fillRect(x, y + h / 2, w, h / 2);
    ls(g, 1, 0x000000, 0.35); g.lineBetween(x, y + h / 2, x + w, y + h / 2);
  } else {
    fs(g, c1, 1); g.fillRect(x, y, w / 2, h);
    fs(g, c2, 1); g.fillRect(x + w / 2, y, w / 2, h);
    ls(g, 1, 0x000000, 0.35); g.lineBetween(x + w / 2, y, x + w / 2, y + h);
  }
  ls(g, 1, 0x000000, 0.45);
  g.strokeRect(x, y, w, h);
}

function drawFlag(g, x, y, owner, t) {
  const side = sideOf(owner);
  ls(g, 1.2, 0x2a2418, 1);
  g.lineBetween(x, y, x, y - 15);
  fs(g, 0x000000, 0.25);
  g.fillEllipse(x + 1.5, y + 0.8, 4, 2);
  const pts = [];
  const W = 9, H = 5.5, top = y - 15;
  for (let i = 0; i <= 4; i++) {
    const fx = x + (W * i) / 4;
    pts.push({ x: fx, y: top + Math.sin(t * 5 + i * 0.9) * 0.9 * (i / 4) });
  }
  for (let i = 4; i >= 0; i--) {
    const fx = x + (W * i) / 4;
    pts.push({ x: fx, y: top + H + Math.sin(t * 5 + i * 0.9) * 0.9 * (i / 4) });
  }
  fs(g, side.main, 1);
  g.fillPoints(pts, true);
  ls(g, 0.8, side.dark, 1);
  g.strokePoints(pts, true);
  if (owner === null || owner === undefined) {
    // neutraali: valkoinen lippu ilman tunnusta
  } else {
    fs(g, 0xffffff, 0.55);
    g.fillRect(x + 3, top + 2, 3, 1.4);
  }
}

function drawCapture(g, cx, cy, cap, r) {
  if (!cap) return;
  const side = sideOf(cap.by);
  ls(g, 4, 0x000000, 0.45);
  g.strokeCircle(cx, cy, r);
  ls(g, 3, side.main, 0.95);
  g.beginPath();
  g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.001, Math.min(1, cap.progress)), false);
  g.strokePath();
}

function drawStation(g, cx, cy) {
  // laituri ja katos
  fs(g, 0x9b9282, 1); g.fillRect(cx - 24, cy + 7, 48, 7);
  fs(g, 0x6e5a44, 1); g.fillRect(cx - 20, cy + 8, 40, 4);
  ls(g, 0.8, 0x000000, 0.3); for (let x = -18; x < 20; x += 5) g.lineBetween(cx + x, cy + 8, cx + x, cy + 12);
  // asemarakennus
  roofGable(g, cx - 20, cy - 12, 40, 18, 0x6f747c, 0x585d65);
  // kellotorni
  roofGable(g, cx - 5, cy - 16, 10, 10, 0x8a5a3a, 0x6d452b, false);
  fs(g, 0xe8e0c8, 1); g.fillCircle(cx, cy - 11, 1.8);
  // savupiiput
  fs(g, 0x4a3a30, 1); g.fillRect(cx - 15, cy - 10, 3, 3); g.fillRect(cx + 12, cy - 10, 3, 3);
}

function drawDepot(g, cx, cy, built) {
  // aidattu piha
  fs(g, 0x9c8a62, 0.9); g.fillRect(cx - 15, cy - 12, 30, 25);
  ls(g, 1, 0x4a3a24, 0.9); g.strokeRect(cx - 15, cy - 12, 30, 25);
  fs(g, 0x4a3a24, 1);
  for (let x = -15; x <= 15; x += 5) { g.fillRect(cx + x - 0.6, cy - 12.6, 1.2, 1.2); g.fillRect(cx + x - 0.6, cy + 12.4, 1.2, 1.2); }
  if (built < 1) {
    // rakenteilla: telineet ja osittainen katto
    const k = Math.max(0, Math.min(1, built));
    ls(g, 1, 0x5a4428, 0.9);
    for (let i = 0; i < 4; i++) g.lineBetween(cx - 12 + i * 4, cy - 9, cx - 12 + i * 4, cy + 2);
    g.lineBetween(cx - 12, cy - 9, cx + 2, cy - 9);
    g.lineBetween(cx - 12, cy + 2, cx + 2, cy + 2);
    if (k > 0.05) { fs(g, 0x6f7048, 1); g.fillRect(cx - 12, cy - 9, 14 * k, 11); }
    // lankkupino
    fs(g, 0xa3804f, 1); g.fillRect(cx + 5, cy + 3, 7, 6);
    ls(g, 0.6, 0x5a4428, 1); g.lineBetween(cx + 5, cy + 5, cx + 12, cy + 5); g.lineBetween(cx + 5, cy + 7, cx + 12, cy + 7);
    return;
  }
  // varastoteltat
  roofGable(g, cx - 13, cy - 10, 14, 10, 0x77784e, 0x5f603e, false);
  roofGable(g, cx + 2, cy - 10, 11, 8, 0x77784e, 0x5f603e, false);
  // laatikkopinot ja tynnyrit
  const crates = [[-12, 3], [-8, 3], [-12, 7], [-4, 5]];
  for (const [x, y] of crates) {
    fs(g, 0x8f6c3c, 1); g.fillRect(cx + x, cy + y, 3.6, 3.6);
    ls(g, 0.5, 0x3d2c16, 1); g.strokeRect(cx + x, cy + y, 3.6, 3.6);
  }
  fs(g, 0x3c4232, 1);
  for (const [x, y] of [[4, 4], [7, 4], [10, 4], [5.5, 7], [8.5, 7]]) g.fillCircle(cx + x, cy + y, 1.4);
}

function drawFarm(g, cx, cy) {
  // piha ja kasvimaa
  fs(g, 0xa69468, 0.9); g.fillRect(cx - 14, cy - 10, 26, 22);
  fs(g, 0x6c7d3e, 1); g.fillRect(cx + 4, cy + 3, 9, 8);
  ls(g, 0.6, 0x4c5a2a, 1); for (let y = 4; y < 11; y += 2) g.lineBetween(cx + 4, cy + y, cx + 13, cy + y);
  // päärakennus (punainen tiilikatto) ja navetta
  roofGable(g, cx - 13, cy - 9, 15, 9, 0xb2513f, 0x8f3d2f);
  roofGable(g, cx + 3, cy - 12, 10, 13, 0x7d6c58, 0x655645, false);
  roofGable(g, cx - 13, cy + 1, 7, 9, 0x8a7a64, 0x716350, false);
  // heinäsuovat
  fs(g, 0xd9bf6a, 1); g.fillCircle(cx - 2, cy + 7, 2.4); g.fillCircle(cx + 1.5, cy + 9.5, 2);
  fs(g, 0xa58f45, 1); g.fillCircle(cx - 2, cy + 7, 1); g.fillCircle(cx + 1.5, cy + 9.5, 0.8);
}

function drawFactory(g, cx, cy, t, producing) {
  fs(g, 0x8a8170, 0.9); g.fillRect(cx - 16, cy - 12, 32, 25);
  // sahakatto
  fs(g, 0x000000, 0.3); g.fillRect(cx - 14, cy - 9.5, 24, 16);
  for (let i = 0; i < 5; i++) {
    fs(g, 0x6b6a68, 1); g.fillRect(cx - 16 + i * 4.8, cy - 12, 3.2, 16);
    fs(g, 0x9fb3b8, 1); g.fillRect(cx - 16 + i * 4.8 + 3.2, cy - 12, 1.6, 16);
  }
  ls(g, 1, 0x000000, 0.45); g.strokeRect(cx - 16, cy - 12, 24, 16);
  // varastokatos ja ammuslaatikot
  roofGable(g, cx + 9, cy - 11, 7, 12, 0x5e5a52, 0x4c4842, false);
  fs(g, 0x6d6a3a, 1); for (let x = -14; x < 6; x += 4) g.fillRect(cx + x, cy + 7, 3, 3);
  // savupiippu ja savu
  fs(g, 0x5a3328, 1); g.fillCircle(cx + 12, cy + 7, 2.6);
  fs(g, 0x1e1a18, 1); g.fillCircle(cx + 12, cy + 7, 1.4);
  if (producing) {
    for (let i = 0; i < 4; i++) {
      const k = (t * 0.35 + i / 4) % 1;
      fs(g, 0x55524c, 0.45 * (1 - k));
      g.fillCircle(cx + 12 + k * 10, cy + 7 - k * 14, 1.8 + k * 4);
    }
  }
}

function drawSawmill(g, cx, cy, t, producing) {
  // tukkipiha ja sahahalli
  fs(g, 0xa08c66, 0.9); g.fillRect(cx - 16, cy - 11, 31, 24);
  // purupaljo
  fs(g, 0xd8c08a, 1); g.fillEllipse(cx + 9, cy + 8, 9, 6);
  fs(g, 0xc4aa72, 1); g.fillEllipse(cx + 9.5, cy + 8.5, 5, 3);
  // pitkä sahahalli
  roofGable(g, cx - 14, cy - 10, 22, 9, 0x8c7a5e, 0x725f45);
  // tukkipinot: päätypuut ympyröinä
  for (const [ox, oy] of [[-14, 2], [-7, 2]]) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3 - (r === 2 ? 1 : 0); c++) {
        const x = cx + ox + c * 2.4 + (r === 2 ? 1.2 : 0), y = cy + oy + r * 2.2 + 1.2;
        fs(g, 0x6e4a2a, 1); g.fillCircle(x, y, 1.2);
        fs(g, 0xc9a26a, 1); g.fillCircle(x, y, 0.7);
      }
    }
  }
  // lautatapulit
  fs(g, 0xb78f5c, 1); g.fillRect(cx + 1, cy + 1, 4, 9);
  ls(g, 0.5, 0x5a4428, 1); for (let y = 3; y < 10; y += 2) g.lineBetween(cx + 1, cy + y, cx + 5, cy + y);
  // höyrykoneen piippu
  fs(g, 0x4a3328, 1); g.fillCircle(cx + 11, cy - 6, 2.2);
  fs(g, 0x1e1a18, 1); g.fillCircle(cx + 11, cy - 6, 1.1);
  if (producing) {
    for (let i = 0; i < 3; i++) {
      const k = (t * 0.3 + i / 3) % 1;
      fs(g, 0x6a6660, 0.4 * (1 - k));
      g.fillCircle(cx + 11 + k * 8, cy - 6 - k * 12, 1.6 + k * 3.5);
    }
  }
}

export function drawStructure(g, s, t, opts) {
  const cx = s.x * TILE, cy = s.y * TILE;
  A = s.visible === false ? 0.7 : 1;
  if (opts.highlight) {
    ls(g, 2, 0xfff2b0, 0.5 + 0.4 * Math.sin(t * 6));
    g.strokeCircle(cx, cy, 25);
  }
  if (opts.selected) {
    ls(g, 2, opts.own ? 0xfff2b0 : 0xff6a50, 0.95);
    g.strokeRect(cx - 24, cy - 21, 48, 40);
  }
  switch (s.type) {
    case 'kotiasema': drawStation(g, cx, cy); break;
    case 'varikko': drawDepot(g, cx, cy, s.built ?? 1); break;
    case 'maatila': drawFarm(g, cx, cy); break;
    case 'tehdas': drawFactory(g, cx, cy, t, s.owner === 0 || s.owner === 1); break;
    case 'saha': drawSawmill(g, cx, cy, t, s.owner === 0 || s.owner === 1); break;
    default: roofGable(g, cx - 8, cy - 8, 16, 16, 0x888888, 0x666666);
  }
  drawFlag(g, cx + 14, cy - 8, s.owner, t);
  if ((s.built ?? 1) < 1) {
    // rakennusedistyminen
    fs(g, 0x000000, 0.6); g.fillRect(cx - 14, cy + 15, 28, 4);
    fs(g, 0xd8c890, 1); g.fillRect(cx - 13, cy + 16, 26 * Math.max(0, Math.min(1, s.built)), 2);
  }
  if (s.visible !== false) drawCapture(g, cx, cy, s.capture, s.type === 'kotiasema' ? 30 : 23);
  A = 1;
}

// ---------------------------------------------------------------------------
// Reitit: katkoviivat, joiden väri kertoo lastin
// ---------------------------------------------------------------------------

function dashedLine(g, x0, y0, x1, y1, dash, gap, offset, colors, width, alpha) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 1) return;
  const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
  const period = dash + gap;
  let d = -((offset % period) + period) % period;
  let k = 0;
  // värivuorottelu: viivan tunniste = k + floor(offset/period), jotta värit kulkevat viivojen mukana
  const idx = Math.floor(offset / period);
  for (; d < len; d += period, k++) {
    const a = Math.max(0, d), b = Math.min(len, d + dash);
    if (b <= a) continue;
    const col = colors[((k + idx) % colors.length + colors.length) % colors.length];
    g.lineStyle(width, col, alpha);
    g.lineBetween(x0 + ux * a, y0 + uy * a, x0 + ux * b, y0 + uy * b);
  }
}

export function drawRoutes(g, routes, structById, t, selRoute) {
  for (const r of routes) {
    const a = structById.get(r.mista), b = structById.get(r.minne);
    if (!a || !b) continue;
    let x0 = a.x * TILE, y0 = a.y * TILE, x1 = b.x * TILE, y1 = b.y * TILE;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 2) continue;
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    // siirretään vähän sivuun, ettei meno- ja paluureitti peity
    const nx = -uy * 3.5, ny = ux * 3.5;
    x0 += nx + ux * 14; y0 += ny + uy * 14; x1 += nx - ux * 14; y1 += ny - uy * 14;
    const sel = r.id === selRoute;
    const w = sel ? 3 : 2;
    const colors = r.blocked ? [0xe0533f] : cargoKeys(r.lasti).map((k) => CARGO_COLOR[k] ?? 0xcccccc);
    g.lineStyle(w + 2.5, 0x14140c, sel ? 0.55 : 0.35);
    g.lineBetween(x0, y0, x1, y1);
    const speed = r.blocked ? 0 : (r.kaytossa > 0 ? 14 : 4);
    dashedLine(g, x0, y0, x1, y1, 7, 4, -t * speed, colors, w, sel ? 1 : 0.85);
    // nuolenkärki puolivälissä
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    g.fillStyle(colors[0], 1);
    g.fillTriangle(mx + ux * 5, my + uy * 5, mx - ux * 3 - uy * 4, my - uy * 3 + ux * 4, mx - ux * 3 + uy * 4, my - uy * 3 - ux * 4);
    if (r.blocked) {
      g.lineStyle(2.5, 0xe0533f, 1);
      g.lineBetween(mx - 5, my - 5 + 10, mx + 5, my + 5 + 10);
      g.lineBetween(mx - 5, my + 5 + 10, mx + 5, my - 5 + 10);
    }
  }
}

// ---------------------------------------------------------------------------
// Efektit: laukaukset haalistuvina vanoina, räjähdykset renkaina
// ---------------------------------------------------------------------------

export function drawEffects(g, effects, now) {
  for (const e of effects) {
    const age = Math.max(0, now - e.time);
    if (age > 1) continue;
    const k = 1 - age;
    if (e.type === 'laukaus') {
      const x0 = e.x1 * TILE, y0 = e.y1 * TILE, x1 = e.x2 * TILE, y1 = e.y2 * TILE;
      const side = sideOf(e.owner);
      // haalistuva vana
      g.lineStyle(2.2, 0x1a1408, 0.25 * k);
      g.lineBetween(x0, y0, x1, y1);
      g.lineStyle(1.3, 0xfff3c4, 0.8 * k);
      g.lineBetween(x0, y0, x1, y1);
      g.lineStyle(0.6, side.light, 0.9 * k);
      g.lineBetween(x0, y0, x1, y1);
      // valojuova kulkee kohteeseen
      if (age < 0.18) {
        const p = age / 0.18, q = Math.max(0, p - 0.25);
        g.lineStyle(1.6, 0xffe9a0, 0.95);
        g.lineBetween(x0 + (x1 - x0) * q, y0 + (y1 - y0) * q, x0 + (x1 - x0) * p, y0 + (y1 - y0) * p);
      }
      if (age < 0.08) {
        g.fillStyle(0xffd36a, 0.9);
        g.fillCircle(x0, y0, 2.2);
      }
      // pölypöllähdys kohteessa
      if (age > 0.12 && age < 0.6) {
        const p = (age - 0.12) / 0.48;
        g.fillStyle(0xb8a888, 0.45 * (1 - p));
        g.fillCircle(x1 + Math.sin(e.id) * 2, y1 + Math.cos(e.id) * 2, 1.5 + p * 3.5);
      }
    } else if (e.type === 'rajahdys') {
      const x = (e.x2 ?? e.x1) * TILE, y = (e.y2 ?? e.y1) * TILE;
      if (age < 0.15) {
        g.fillStyle(0xffe6a0, 0.9 * (1 - age / 0.15));
        g.fillCircle(x, y, 5 + age * 30);
      }
      g.fillStyle(0x3a332a, 0.35 * k);
      g.fillCircle(x + age * 4, y - age * 6, 4 + age * 10);
      g.lineStyle(3 * k + 0.5, 0xffb060, 0.9 * k);
      g.strokeCircle(x, y, 4 + age * 24);
      g.lineStyle(1.2, 0xfff0c0, 0.7 * k);
      g.strokeCircle(x, y, 2 + age * 14);
    }
  }
}

// ---------------------------------------------------------------------------
// Apukuviot: haamuvarikko, siirtomerkki, valintalaatikko
// ---------------------------------------------------------------------------

export function drawGhostDepot(g, x, y, ok, t) {
  const cx = x * TILE, cy = y * TILE;
  const col = ok ? 0x6fe06a : 0xf0503c;
  A = 0.55;
  drawDepot(g, cx, cy, 1);
  A = 1;
  g.fillStyle(col, 0.28);
  g.fillRect(cx - 16, cy - 13, 32, 27);
  g.lineStyle(2, col, 0.9);
  g.strokeRect(cx - 16, cy - 13, 32, 27);
  // rakentajan etäisyys 6 ruutua
  g.lineStyle(1, col, 0.35 + 0.15 * Math.sin(t * 4));
  g.strokeCircle(cx, cy, 6 * TILE);
}

export function drawExclusion(g, structures) {
  // rakennusten 4 ruudun suojaetäisyys rakennustilassa
  g.lineStyle(1, 0xf0e0a0, 0.25);
  for (const s of structures) g.strokeCircle(s.x * TILE, s.y * TILE, 4 * TILE);
}

export function drawMoveMarker(g, m, now) {
  const age = now - m.t0;
  if (age > 0.8) return false;
  const k = 1 - age / 0.8;
  const x = m.x * TILE, y = m.y * TILE;
  g.lineStyle(1.5, m.color, k);
  g.strokeCircle(x, y, 3 + 9 * k);
  g.lineStyle(1, m.color, k);
  g.lineBetween(x - 3, y, x + 3, y);
  g.lineBetween(x, y - 3, x, y + 3);
  return true;
}

export { SIDES, NEUTRAL };

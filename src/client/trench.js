// Juoksuhautojen piirto ja kaivuuviivan apufunktiot.
// Hautakerros piirretään omalle kanvaasilleen (yksi Phaser-tekstuuri), ja vain muuttunut alue
// piirretään uudelleen, kun näkymän trench- tai plan-tieto muuttuu.

import * as SIM from '../sim/index.js';
import { TILE, SIDES, LIMITS } from './theme.js';

/** Onko simulaatiolla oma trenchLine (esikatselu täsmälleen samoista ruuduista). */
export const HAS_SIM_LINE = typeof SIM.trenchLine === 'function';

/**
 * Hautaviivan ruudut. Käyttää simulaation trenchLine-funktiota, jos se on olemassa.
 * Varmistuksena sopimuksen mukainen 4-suuntaisesti yhtenäinen viiva floor-ruutujen välillä, enintään 30 ruutua.
 */
export function trenchLine(x1, y1, x2, y2) {
  if (HAS_SIM_LINE) return SIM.trenchLine(x1, y1, x2, y2) || [];
  let x = Math.floor(x1), y = Math.floor(y1);
  const ex = Math.floor(x2), ey = Math.floor(y2);
  const nx = Math.abs(ex - x), ny = Math.abs(ey - y);
  const sx = ex > x ? 1 : -1, sy = ey > y ? 1 : -1;
  const out = [{ x, y }];
  // 4-suuntainen viiva: askel sille akselille, jonka seuraava rajanylitys tulee ensin
  for (let ix = 0, iy = 0; (ix < nx || iy < ny) && out.length < LIMITS.lineMax;) {
    if ((0.5 + ix) * ny < (0.5 + iy) * nx) { x += sx; ix++; } else { y += sy; iy++; }
    out.push({ x, y });
  }
  return out;
}

// --- Väritys ---
const SPOIL = [143, 122, 85];      // kaivettu multa pengerryksessä
const FLOOR_DONE = [44, 33, 22];   // valmiin haudan pohja
const FLOOR_NEW = [150, 124, 86];  // juuri aloitettu kaivanto
const mix = (a, b, k) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`;

function hash(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Kaivuun taso 0..16 (0 = ei hautaa, 16 = valmis). Piirto päivittyy vain tason vaihtuessa. */
function level(v) { return v <= 0 ? 0 : v >= 255 ? 16 : 1 + Math.floor((v * 15) / 255); }

const LEVELS = 16;
const PLAN_BIT = 0x40;

export class TrenchLayer {
  constructor(scene, map, depth) {
    this.W = map.w; this.H = map.h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W * TILE;
    this.canvas.height = this.H * TILE;
    this.ctx = this.canvas.getContext('2d');
    if (scene.textures.exists('haudat')) scene.textures.remove('haudat');
    this.tex = scene.textures.addCanvas('haudat', this.canvas);
    this.image = scene.add.image(0, 0, 'haudat').setOrigin(0, 0).setDepth(depth);
    this.codes = new Uint8Array(this.W * this.H);   // piirretty tila: taso | suunnitelmabitti
    this.me = -1;
    this.lastDraw = -1e9;
    this.redraws = 0;                                // testejä varten
    this.bagPattern = this.makeBagPattern();
  }

  /** Hiekkasäkkikuvio: vuorottelevat säkkirivit. */
  makeBagPattern() {
    const c = document.createElement('canvas');
    c.width = 8; c.height = 6;
    const g = c.getContext('2d');
    g.fillStyle = '#6d5f3c';
    g.fillRect(0, 0, 8, 6);
    const bag = (x, y, col) => {
      g.fillStyle = col;
      g.beginPath();
      g.roundRect ? g.roundRect(x + 0.3, y + 0.3, 3.4, 2.4, 1.1) : g.rect(x + 0.3, y + 0.3, 3.4, 2.4);
      g.fill();
    };
    bag(0, 0, '#c4b07a'); bag(4, 0, '#b39f69');
    bag(-2, 3, '#b8a46e'); bag(2, 3, '#cbb884'); bag(6, 3, '#b39f69');
    return this.ctx.createPattern(c, 'repeat');
  }

  /** Kutsutaan joka ruudunpäivityksellä; piirtää uudelleen vain muuttuneen alueen. */
  update(view, nowMs, minIntervalMs = 120) {
    const tr = view.trench;
    if (!tr) return false;
    const pl = view.plan;
    const W = this.W, H = this.H, codes = this.codes;
    const full = view.me !== this.me;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let i = 0; i < codes.length; i++) {
      const c = level(tr[i]) | (pl && pl[i] ? PLAN_BIT : 0);
      if (c !== codes[i] || full) {
        const x = i % W, y = (i / W) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return false;
    if (!full && nowMs - this.lastDraw < minIntervalMs) return false; // kuristus: piirretään myöhemmin
    for (let i = 0; i < codes.length; i++) codes[i] = level(tr[i]) | (pl && pl[i] ? PLAN_BIT : 0);
    this.me = view.me;
    this.lastDraw = nowMs;
    this.redraws++;
    // naapurien haarat muuttuvat myös: alue +1 ruutu
    this.drawRegion(Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(W - 1, x1 + 1), Math.min(H - 1, y1 + 1));
    this.tex.refresh();
    return true;
  }

  reset() { this.me = -1; }

  lvl(x, y) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return 0;
    return this.codes[y * this.W + x] & 0x1f;
  }
  planned(x, y) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
    const c = this.codes[y * this.W + x];
    return (c & PLAN_BIT) !== 0 && (c & 0x1f) < LEVELS;
  }

  /** Ruudun haudan muoto pikseleinä: lattia, haarat naapureihin ja ampumapengerryksen sakara. */
  shape(x, y) {
    const L = this.lvl(x, y);
    if (!L) return null;
    const k = L / LEVELS;
    const cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE;
    const hw = 1.4 + 2.2 * k;                          // lattian puolileveys
    const n = this.lvl(x, y - 1) > 0, s = this.lvl(x, y + 1) > 0;
    const w = this.lvl(x - 1, y) > 0, e = this.lvl(x + 1, y) > 0;
    const half = TILE / 2 + 0.6;
    const rects = [[cx - hw, cy - hw, 2 * hw, 2 * hw]];
    if (n) rects.push([cx - hw, cy - half, 2 * hw, half]);
    if (s) rects.push([cx - hw, cy, 2 * hw, half]);
    if (w) rects.push([cx - half, cy - hw, half, 2 * hw]);
    if (e) rects.push([cx, cy - hw, half, 2 * hw]);
    // sakarat: suoralla osuudella ampumapengerrys vuorotellen kummallekin puolelle
    let bay = null;
    if (k >= 0.5) {
      const bd = 2.6 * k + 0.6, bw = 6.5;
      if ((w || e) && !n && !s) {
        bay = (x & 1) ? [cx - bw / 2, cy + hw - 0.5, bw, bd + 0.5] : [cx - bw / 2, cy - hw - bd, bw, bd + 0.5];
      } else if ((n || s) && !w && !e) {
        bay = (y & 1) ? [cx + hw - 0.5, cy - bw / 2, bd + 0.5, bw] : [cx - hw - bd, cy - bw / 2, bd + 0.5, bw];
      } else if (!n && !s && !w && !e) {
        bay = [cx - bw / 2, cy - hw - bd, bw, bd + 0.5];
      }
      if (bay) rects.push(bay);
    }
    return { k, L, cx, cy, hw, rects, bay, n, s, w, e };
  }

  drawRegion(x0, y0, x1, y1) {
    const ctx = this.ctx;
    const px0 = x0 * TILE, py0 = y0 * TILE, pw = (x1 - x0 + 1) * TILE, ph = (y1 - y0 + 1) * TILE;
    ctx.save();
    ctx.clearRect(px0, py0, pw, ph);
    ctx.beginPath();
    ctx.rect(px0, py0, pw, ph);
    ctx.clip();
    // ruudut, joiden piirros voi ulottua alueelle (pengerrys ylittää ruudun rajan)
    const shapes = [];
    const plans = [];
    for (let y = Math.max(0, y0 - 1); y <= Math.min(this.H - 1, y1 + 1); y++) {
      for (let x = Math.max(0, x0 - 1); x <= Math.min(this.W - 1, x1 + 1); x++) {
        const sh = this.shape(x, y);
        if (sh) shapes.push(sh);
        if (this.planned(x, y)) plans.push([x, y]);
      }
    }
    const fillRects = (rects, grow, dx = 0, dy = 0, r = 0) => {
      for (const q of rects) {
        ctx.beginPath();
        if (r > 0 && ctx.roundRect) ctx.roundRect(q[0] - grow + dx, q[1] - grow + dy, q[2] + 2 * grow, q[3] + 2 * grow, r);
        else ctx.rect(q[0] - grow + dx, q[1] - grow + dy, q[2] + 2 * grow, q[3] + 2 * grow);
        ctx.fill();
      }
    };

    // 1. Pengerrys: kaivettu maa haudan molemmin puolin, varjo kaakkoon
    for (const sh of shapes) {
      const g = 2.2 + 2.6 * sh.k;
      ctx.fillStyle = `rgba(30,24,12,${0.18 + 0.12 * sh.k})`;
      fillRects(sh.rects, g, 1.4, 1.6, g);
      ctx.fillStyle = mix(SPOIL, [120, 100, 68], sh.k * 0.5);
      ctx.globalAlpha = 0.55 + 0.4 * sh.k;
      fillRects(sh.rects, g, 0, 0, g);
      ctx.globalAlpha = 1;
      // keskeneräisen haudan multakasat
      if (sh.k < 1) {
        ctx.fillStyle = 'rgba(160,136,96,0.9)';
        for (let i = 0; i < 3; i++) {
          const a = hash(sh.cx + i, sh.cy - i) * Math.PI * 2;
          const rr = sh.hw + 2.5 + hash(sh.cy, sh.cx + i * 7) * 1.5;
          ctx.beginPath();
          ctx.arc(sh.cx + Math.cos(a) * rr, sh.cy + Math.sin(a) * rr, 0.9 + sh.k * 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // 2. Hiekkasäkit reunoilla (vain lähes valmis tai valmis hauta)
    ctx.fillStyle = this.bagPattern;
    for (const sh of shapes) if (sh.k >= 0.75) fillRects(sh.rects, 2.3, 0, 0, 1.2);
    // 3. Lattia: tumma maa, keskeneräinen vaaleampi
    for (const sh of shapes) {
      ctx.fillStyle = mix(FLOOR_NEW, FLOOR_DONE, Math.pow(sh.k, 0.8));
      fillRects(sh.rects, 0);
    }
    // 4. Varjo luoteisseinämällä: valaistu osa siirretään kaakkoon
    for (const sh of shapes) {
      if (sh.k < 0.3) continue;
      ctx.fillStyle = mix([175, 150, 110], [70, 54, 36], Math.pow(sh.k, 0.8));
      const inner = sh.rects.map((q) => [q[0] + 1.1, q[1] + 1.1, Math.max(0, q[2] - 1.1), Math.max(0, q[3] - 1.1)]);
      fillRects(inner, 0);
    }
    // 5. Ampumapengerrys (vaaleampi askelma) ja pitkospuut valmiissa haudassa
    for (const sh of shapes) {
      if (sh.bay) {
        ctx.fillStyle = mix([170, 145, 105], [92, 74, 50], sh.k);
        const b = sh.bay;
        const horiz = b[2] > b[3];
        const inset = 0.9;
        ctx.fillRect(b[0] + (horiz ? inset : 0), b[1] + (horiz ? 0 : inset), b[2] - (horiz ? 2 * inset : 0), b[3] - (horiz ? 0 : 2 * inset));
      }
      if (sh.L === LEVELS) {
        ctx.strokeStyle = 'rgba(126,98,62,0.85)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        const plank = (ax, ay, bx, by) => {
          const len = Math.hypot(bx - ax, by - ay);
          const ux = (bx - ax) / len, uy = (by - ay) / len;
          for (let d = 1; d < len; d += 1.8) {
            const mx = ax + ux * d, my = ay + uy * d;
            ctx.moveTo(mx - uy * (sh.hw - 0.9), my + ux * (sh.hw - 0.9));
            ctx.lineTo(mx + uy * (sh.hw - 0.9), my - ux * (sh.hw - 0.9));
          }
        };
        const h = TILE / 2;
        if (sh.n) plank(sh.cx, sh.cy, sh.cx, sh.cy - h);
        if (sh.s) plank(sh.cx, sh.cy, sh.cx, sh.cy + h);
        if (sh.w) plank(sh.cx, sh.cy, sh.cx - h, sh.cy);
        if (sh.e) plank(sh.cx, sh.cy, sh.cx + h, sh.cy);
        if (!sh.n && !sh.s && !sh.w && !sh.e) plank(sh.cx - sh.hw, sh.cy, sh.cx + sh.hw, sh.cy);
        ctx.stroke();
      }
    }
    // 6. Oma suunnitelma katkoviivana omalla värillä
    if (plans.length && this.me >= 0) {
      const col = SIDES[this.me].light;
      const css = `rgb(${(col >> 16) & 255},${(col >> 8) & 255},${col & 255})`;
      const segs = [];
      for (const [x, y] of plans) {
        const cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE, h = TILE / 2;
        // viiva jatkuu ruudun reunaan asti kohti suunniteltua tai jo kaivettua naapuria
        const link = (a, b) => this.planned(a, b) || this.lvl(a, b) > 0;
        let any = false;
        if (link(x + 1, y)) { segs.push([cx, cy, cx + h, cy]); any = true; }
        if (link(x - 1, y)) { segs.push([cx, cy, cx - h, cy]); any = true; }
        if (link(x, y + 1)) { segs.push([cx, cy, cx, cy + h]); any = true; }
        if (link(x, y - 1)) { segs.push([cx, cy, cx, cy - h]); any = true; }
        if (!any) segs.push([cx - 4, cy, cx + 4, cy]);
      }
      const stroke = (style, width, dash) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        for (const s of segs) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }
        ctx.stroke();
      };
      // suunniteltujen ruutujen kevyt sävytys
      ctx.fillStyle = css;
      ctx.globalAlpha = 0.16;
      for (const [x, y] of plans) ctx.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2);
      ctx.globalAlpha = 1;
      ctx.lineCap = 'butt';
      ctx.lineDashOffset = 0;
      stroke('rgba(10,10,6,0.6)', 4.4, [5, 3]);
      stroke(css, 2.4, [5, 3]);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
}

/** Tiedot ruudun haudasta yksikön piirtoa varten (näkymän trench-taulusta). */
export function trenchInfo(view, w, h, x, y) {
  const tr = view.trench;
  if (!tr) return null;
  const tx = Math.floor(x), ty = Math.floor(y);
  const at = (a, b) => (a < 0 || b < 0 || a >= w || b >= h) ? 0 : tr[b * w + a];
  return {
    v: at(tx, ty),
    horiz: at(tx - 1, ty) >= 128 || at(tx + 1, ty) >= 128,
    vert: at(tx, ty - 1) >= 128 || at(tx, ty + 1) >= 128,
    at,
  };
}


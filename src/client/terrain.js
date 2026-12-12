// Maaston leivonta: koko kartta piirretään kerran kanvaasille, joka rekisteröidään Phaserin tekstuuriksi.
// Pellot tilkkutäkkinä vakoineen, metsä latvuksina ja varjoina, joki rantaviivoineen,
// tiet viivoina tieruutujen keskipisteiden välillä, lankkusillat ja rautatie ratapölkkyineen.

import { TILE, TER } from './theme.js';

// --- Satunnaisuus ja kohina (deterministinen kartan siemenestä) ---

function hash2(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function makeNoise(seed) {
  const sm = (t) => t * t * (3 - 2 * t);
  function vnoise(x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = sm(x - x0), fy = sm(y - y0);
    const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed);
    const c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
  }
  function fbm(x, y) {
    return vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 17.3, y * 2.1 - 5.1) * 0.3 + vnoise(x * 4.3 - 9.7, y * 4.3 + 3.3) * 0.15;
  }
  return { vnoise, fbm };
}

// Peltojen värit (RGB): vilja, kypsä vilja, oras, niitty, kynnös, olki, oliivi.
const FIELD_COLORS = [
  [201, 182, 108], [214, 186, 96], [146, 170, 88], [124, 156, 80],
  [141, 113, 78], [186, 166, 108], [158, 164, 96], [172, 150, 90],
];

export function bakeTerrain(scene, map, key = 'maasto') {
  const W = map.w, H = map.h;
  const PW = W * TILE, PH = H * TILE;
  const seed = (map.seed | 0) ^ 0x5bd1e995;
  const { vnoise, fbm } = makeNoise(seed);
  const terr = map.terrain;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? -1 : terr[y * W + x];
  const isWater = (t) => t === TER.JOKI || t === TER.SILTA;
  const isRoad = (t) => t === TER.TIE || t === TER.SILTA;

  const canvas = document.createElement('canvas');
  canvas.width = PW;
  canvas.height = PH;
  const ctx = canvas.getContext('2d');

  // Apukentät: vesi ja metsä liukulukuina tilekeskipisteissä, jotta reunat saadaan pehmeiksi.
  const water = new Float32Array(W * H);
  const forest = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    water[i] = isWater(terr[i]) ? 1 : 0;
    forest[i] = terr[i] === TER.METSA ? 1 : 0;
  }
  // Kevyt [1,2,1]-sumennus pyöristää porrasmaiset rantaviivat ja metsänreunat.
  const blur = (src) => {
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const l = src[y * W + Math.max(0, x - 1)], c = src[y * W + x], r = src[y * W + Math.min(W - 1, x + 1)];
      tmp[y * W + x] = (l + 2 * c + r) / 4;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = tmp[Math.max(0, y - 1) * W + x], c = tmp[y * W + x], d = tmp[Math.min(H - 1, y + 1) * W + x];
      out[y * W + x] = (u + 2 * c + d) / 4;
    }
    return out;
  };
  const waterS = blur(water), forestS = blur(forest);
  const bilin = (arr, fx, fy) => {
    let gx = fx - 0.5, gy = fy - 0.5;
    if (gx < 0) gx = 0; if (gy < 0) gy = 0;
    if (gx > W - 1) gx = W - 1; if (gy > H - 1) gy = H - 1;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const x1 = Math.min(x0 + 1, W - 1), y1 = Math.min(y0 + 1, H - 1);
    const tx = gx - x0, ty = gy - y0;
    const a = arr[y0 * W + x0], b = arr[y0 * W + x1], c = arr[y1 * W + x0], d = arr[y1 * W + x1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };

  // --- 1. Pikselikerros: pellot, metsänpohja, vesi ja rantatörmä ---
  const img = ctx.createImageData(PW, PH);
  const data = img.data;
  const CELL = 4.2; // peltolohkon koko ruutuina
  const cellPts = new Map();
  const cellPoint = (cx, cy) => {
    const k = cx * 10007 + cy;
    let p = cellPts.get(k);
    if (!p) {
      const r1 = hash2(cx, cy, seed + 11), r2 = hash2(cx, cy, seed + 23), r3 = hash2(cx, cy, seed + 37);
      const r4 = hash2(cx, cy, seed + 41);
      const ang = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4, 0, Math.PI / 2][Math.floor(r4 * 6)] + (r3 - 0.5) * 0.25;
      p = {
        x: (cx + 0.15 + r1 * 0.7) * CELL,
        y: (cy + 0.15 + r2 * 0.7) * CELL,
        col: FIELD_COLORS[Math.floor(r3 * FIELD_COLORS.length)],
        ca: Math.cos(ang), sa: Math.sin(ang),
        furrow: r4 < 0.15 ? 0.015 : 0.05 + r1 * 0.05, // niityllä ei juuri vakoja
        period: 2.6 + r2 * 1.4,
      };
      cellPts.set(k, p);
    }
    return p;
  };

  for (let py = 0; py < PH; py++) {
    const fy = (py + 0.5) / TILE;
    const ty = py >> 4;
    for (let px = 0; px < PW; px++) {
      const fx = (px + 0.5) / TILE;
      const tx = px >> 4;
      let r, g, b;
      const wv = bilin(waterS, fx, fy);
      const wthr = 0.3 + (wv > 0.1 ? (vnoise(fx * 1.3, fy * 1.3) - 0.5) * 0.1 : 0);
      const n = fbm(fx * 0.6, fy * 0.6);
      if (wv > wthr) {
        // Vesi: matalikko rannassa, syvempi keskellä, kevyt väreily.
        const depth = Math.min(1, (wv - wthr) / (1 - wthr) * 1.4);
        const ripple = Math.sin((fx * 3.1 + fy * 1.3 + vnoise(fx * 2, fy * 2) * 3) * 6.0) * 0.5 + 0.5;
        r = 104 - depth * 42 + ripple * 6;
        g = 140 - depth * 38 + ripple * 7;
        b = 150 - depth * 22 + ripple * 8;
        if (wv - wthr < 0.03) { r += 26; g += 26; b += 20; } // vaalea rantaviiva
      } else {
        const fv = bilin(forestS, fx, fy);
        if (fv > 0.36 + (vnoise(fx * 1.7 + 50, fy * 1.7) - 0.5) * 0.16) {
          // Metsänpohja: tumma sammal ja varjo.
          const m = 0.85 + n * 0.3;
          r = 52 * m; g = 72 * m; b = 38 * m;
        } else {
          // Pelto: Voronoi-tilkut, joiden rajoilla pientareet.
          const cx = Math.floor(fx / CELL), cy = Math.floor(fy / CELL);
          let d1 = 1e9, d2 = 1e9, best = null;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const p = cellPoint(cx + ox, cy + oy);
              const dx = fx - p.x, dy = fy - p.y;
              const d = dx * dx + dy * dy;
              if (d < d1) { d2 = d1; d1 = d; best = p; } else if (d < d2) d2 = d;
            }
          }
          const edge = Math.sqrt(d2) - Math.sqrt(d1);
          const col = best.col;
          const fur = Math.sin((px * best.ca + py * best.sa) * (6.2832 / best.period));
          const m = (0.9 + n * 0.2) * (1 + fur * best.furrow);
          r = col[0] * m; g = col[1] * m; b = col[2] * m;
          if (edge < 0.16) {
            // Piennar/pensasaita
            const k = 1 - edge / 0.16;
            const hedge = vnoise(fx * 3, fy * 3);
            r = r + (88 - r) * k * (0.55 + hedge * 0.35);
            g = g + (104 - g) * k * (0.55 + hedge * 0.35);
            b = b + (58 - b) * k * (0.55 + hedge * 0.35);
          }
        }
        // Rantatörmä: hiekka-/savikaistale veden reunalla.
        if (wv > wthr - 0.09) {
          const k = (wv - (wthr - 0.09)) / 0.09;
          const sr = 176, sg = 160, sb = 118;
          const kk = Math.min(1, k * 1.4);
          r = r + (sr - r) * kk; g = g + (sg - g) * kk; b = b + (sb - b) * kk;
          if (k > 0.8) { r *= 0.82; g *= 0.82; b *= 0.8; } // törmän tumma reuna
        }
      }
      const o = (py * PW + px) * 4;
      data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const cxp = (x) => (x + 0.5) * TILE;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // --- 2. Tiet: viivat viereisten tieruutujen keskipisteiden välillä ---
  const roadSegs = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isRoad(at(x, y))) continue;
      let any = false;
      if (isRoad(at(x + 1, y))) { roadSegs.push([x, y, x + 1, y]); any = true; }
      if (isRoad(at(x, y + 1))) { roadSegs.push([x, y, x, y + 1]); any = true; }
      if (!any && !isRoad(at(x - 1, y)) && !isRoad(at(x, y - 1))) roadSegs.push([x, y, x, y]);
    }
  }
  const strokeSegs = (segs, style, width, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const s of segs) {
      ctx.moveTo(cxp(s[0]), cxp(s[1]));
      ctx.lineTo(cxp(s[2]) + (s[0] === s[2] && s[1] === s[3] ? 0.01 : 0), cxp(s[3]));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  strokeSegs(roadSegs, 'rgba(40,32,18,0.25)', 11);   // pientareen varjo
  strokeSegs(roadSegs, '#6f5d3e', 8.5);              // tien reuna
  strokeSegs(roadSegs, '#b8a27a', 6);                // sorapinta
  // Pyöränurat
  ctx.save();
  ctx.setLineDash([5, 3]);
  strokeSegs(roadSegs, '#9a845d', 1, 0.8);
  ctx.restore();

  // --- 3. Sillat: lankkuja ---
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (at(x, y) !== TER.SILTA) continue;
      const horiz = isRoad(at(x - 1, y)) || isRoad(at(x + 1, y)) || !(isRoad(at(x, y - 1)) || isRoad(at(x, y + 1)));
      const contL = at(x - 1, y) === TER.SILTA, contR = at(x + 1, y) === TER.SILTA;
      const contU = at(x, y - 1) === TER.SILTA, contD = at(x, y + 1) === TER.SILTA;
      ctx.save();
      ctx.translate(cxp(x), cxp(y));
      if (!horiz) ctx.rotate(Math.PI / 2);
      const a0 = (horiz ? contL : contU) ? -8 : -10.5;
      const a1 = (horiz ? contR : contD) ? 8 : 10.5;
      const hw = 5.5;
      // varjo vedessä
      ctx.fillStyle = 'rgba(15,25,30,0.35)';
      ctx.fillRect(a0 + 2, -hw + 3, a1 - a0, hw * 2);
      // kansi
      ctx.fillStyle = '#7d5f3b';
      ctx.fillRect(a0, -hw, a1 - a0, hw * 2);
      for (let p = a0; p < a1; p += 2.2) {
        const k = hash2(Math.round(p * 10) + x * 31, y, seed);
        ctx.fillStyle = k < 0.33 ? '#9a774a' : k < 0.66 ? '#8a6a42' : '#a6845a';
        ctx.fillRect(p, -hw + 0.4 + (k - 0.5) * 0.6, 1.6, hw * 2 - 0.8);
      }
      // kaiteet ja tolpat
      ctx.fillStyle = '#4a3720';
      ctx.fillRect(a0, -hw - 0.6, a1 - a0, 1.4);
      ctx.fillRect(a0, hw - 0.8, a1 - a0, 1.4);
      for (const p of [a0, (a0 + a1) / 2, a1 - 1.5]) {
        ctx.fillRect(p, -hw - 1.2, 1.6, 2.2);
        ctx.fillRect(p, hw - 1, 1.6, 2.2);
      }
      ctx.restore();
    }
  }

  // --- 4. Rautatie: sepeli, ratapölkyt ja kaksi kiskoa ---
  const rails = Array.isArray(map.rails) ? map.rails : [];
  if (rails.length) {
    const rset = new Set(rails.map((p) => (p.y | 0) * W + (p.x | 0)));
    const hasR = (x, y) => x >= 0 && y >= 0 && x < W && y < H && rset.has(y * W + x);
    const railSegs = [];
    for (const p of rails) {
      const x = p.x | 0, y = p.y | 0;
      if (hasR(x + 1, y)) railSegs.push([x, y, x + 1, y]);
      if (hasR(x, y + 1)) railSegs.push([x, y, x, y + 1]);
      // vinot yhteydet vain, jos ortogonaalista kulmaa ei ole
      if (hasR(x + 1, y + 1) && !hasR(x + 1, y) && !hasR(x, y + 1)) railSegs.push([x, y, x + 1, y + 1]);
      if (hasR(x - 1, y + 1) && !hasR(x - 1, y) && !hasR(x, y + 1)) railSegs.push([x, y, x - 1, y + 1]);
    }
    // Rata jatkuu kartan reunan yli: lisätään reunaruuduista jatke ulos.
    for (const p of rails) {
      const x = p.x | 0, y = p.y | 0;
      if (x === 0) railSegs.push([x, y, x - 1, y]);
      if (x === W - 1) railSegs.push([x, y, x + 1, y]);
      if (y === 0) railSegs.push([x, y, x, y - 1]);
      if (y === H - 1) railSegs.push([x, y, x, y + 1]);
    }
    strokeSegs(railSegs, 'rgba(40,36,30,0.3)', 12);
    strokeSegs(railSegs, '#80786a', 10);
    strokeSegs(railSegs, '#958d7d', 7);
    // ratapölkyt
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#5a4128';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (const s of railSegs) {
      const x0 = cxp(s[0]), y0 = cxp(s[1]), x1 = cxp(s[2]), y1 = cxp(s[3]);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 0.1) continue;
      const ux = (x1 - x0) / len, uy = (y1 - y0) / len, nx = -uy, ny = ux;
      for (let d = 2; d < len; d += 4) {
        const mx = x0 + ux * d, my = y0 + uy * d;
        ctx.moveTo(mx - nx * 4.6, my - ny * 4.6);
        ctx.lineTo(mx + nx * 4.6, my + ny * 4.6);
      }
    }
    ctx.stroke();
    // kiskot
    for (const [style, w] of [['#2e2d2a', 1.7], ['#c9c6bd', 0.9]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const s of railSegs) {
        const x0 = cxp(s[0]), y0 = cxp(s[1]), x1 = cxp(s[2]), y1 = cxp(s[3]);
        const len = Math.hypot(x1 - x0, y1 - y0);
        if (len < 0.1) continue;
        const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
        for (const o of [-2.6, 2.6]) {
          ctx.moveTo(x0 + nx * o, y0 + ny * o);
          ctx.lineTo(x1 + nx * o, y1 + ny * o);
        }
      }
      ctx.stroke();
    }
  }

  // --- 5. Metsä: puiden latvukset ja varjot ---
  const trees = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = at(x, y);
      if (t === TER.METSA) {
        const k = 3 + (hash2(x, y, seed + 5) < 0.45 ? 1 : 0);
        for (let i = 0; i < k; i++) {
          const hx = hash2(x * 7 + i, y * 3 - i, seed + 101), hy = hash2(x * 5 - i, y * 11 + i, seed + 202);
          const hr = hash2(x + i * 13, y - i * 7, seed + 303);
          trees.push({
            x: (x + 0.12 + hx * 0.76) * TILE,
            y: (y + 0.12 + hy * 0.76) * TILE,
            r: 4.4 + hr * 2.8,
            con: hash2(x - i, y + i * 5, seed + 404) < 0.35,
            v: hash2(x + i, y + i, seed + 505),
          });
        }
      } else if (t === TER.PELTO && hash2(x, y, seed + 606) < 0.025) {
        // yksinäinen puu pellon pientareella
        trees.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE, r: 4 + hash2(x, y, seed + 707) * 2, con: false, v: hash2(y, x, seed) });
      }
    }
  }
  trees.sort((a, b) => a.y - b.y);
  // varjot ensin (valo luoteesta)
  ctx.fillStyle = 'rgba(12,22,8,0.38)';
  for (const t of trees) {
    ctx.beginPath();
    ctx.ellipse(t.x + t.r * 0.55, t.y + t.r * 0.65, t.r * 1.05, t.r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const t of trees) {
    if (t.con) {
      // havupuu: tähtimäinen latvus kerroksittain
      const layers = [[1.0, '#22381d'], [0.72, '#2d4a25'], [0.45, '#3b5e2f']];
      for (const [s, col] of layers) {
        ctx.fillStyle = col;
        ctx.beginPath();
        const R = t.r * s, spikes = 8;
        for (let i = 0; i < spikes * 2; i++) {
          const a = (i / (spikes * 2)) * Math.PI * 2 + t.v;
          const rr = i % 2 === 0 ? R : R * 0.62;
          const px = t.x + Math.cos(a) * rr - (1 - s) * 1.2, py = t.y + Math.sin(a) * rr - (1 - s) * 1.2;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // lehtipuu: pyöreitä lohkoja, valoisampi luoteessa
      const base = t.v < 0.5 ? [66, 98, 44] : [78, 108, 46];
      ctx.fillStyle = `rgb(${base[0] - 18},${base[1] - 22},${base[2] - 12})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 5; i++) {
        const a = t.v * 6 + i * 1.256;
        const lx = t.x + Math.cos(a) * t.r * 0.45 - 0.6, ly = t.y + Math.sin(a) * t.r * 0.45 - 0.6;
        ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
        ctx.beginPath(); ctx.arc(lx, ly, t.r * 0.55, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = `rgba(${base[0] + 50},${base[1] + 50},${base[2] + 26},0.55)`;
      ctx.beginPath(); ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.35, t.r * 0.38, 0, Math.PI * 2); ctx.fill();
    }
  }

  // --- 6. Kartan reunus ---
  ctx.strokeStyle = 'rgba(20,18,10,0.6)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, PW - 3, PH - 3);

  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, canvas);
  return key;
}

/** Sumutekstuuri: W×H-kanvaasi (yksi pikseli ruutua kohden), joka skaalataan lineaarisella suodatuksella. */
export class FogLayer {
  constructor(scene, map, depth) {
    this.W = map.w; this.H = map.h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(this.W, this.H);
    if (scene.textures.exists('sumu')) scene.textures.remove('sumu');
    this.tex = scene.textures.addCanvas('sumu', this.canvas);
    this.tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.image = scene.add.image(0, 0, 'sumu').setOrigin(0, 0).setDepth(depth);
    this.image.setDisplaySize(this.W * TILE, this.H * TILE);
    this.last = null;
  }

  update(vis) {
    if (!vis) return;
    if (this.last && this.last.length === vis.length) {
      let same = true;
      for (let i = 0; i < vis.length; i++) if (this.last[i] !== vis[i]) { same = false; break; }
      if (same) return;
    }
    this.last = Uint8Array.from(vis);
    const d = this.img.data;
    for (let i = 0; i < vis.length; i++) {
      const o = i * 4;
      d[o] = 16; d[o + 1] = 20; d[o + 2] = 28;
      d[o + 3] = vis[i] ? 0 : 172;
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.refresh();
  }

  reset() { this.last = null; }
}

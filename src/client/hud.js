// DOM-HUD kanvaasin päällä. Napit käsitellään yhdellä delegoidulla pointerdown-kuuntelijalla.
// HTML rakennetaan uudelleen noin 4 Hz:n tahdilla ja kirjoitetaan DOMiin vain, jos se on muuttunut.

import {
  SIDES, sideOf, CARGO_LABEL, STRUCT_LABEL, UNIT_STATE_LABEL, PHASE_LABEL, LIMITS,
  RES_KEYS, RES_NAME, RES_SHORT, RES_ICON, UNIT_MAX, unitRes, productionOf, fmtTime,
} from './theme.js';

const REBUILD_MS = 250;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (v) => Math.floor(v ?? 0);
const pct = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100);

function bar(cls, value, max) {
  const w = max > 0 ? pct(value / max) : 0;
  return `<div class="palkki ${cls}"><i style="width:${w}%"></i></div>`;
}
function row(label, barHtml, val) {
  return `<tr><td>${label}</td><td>${barHtml}</td><td class="luku">${val}</td></tr>`;
}
function sideTag(owner) {
  if (owner !== 0 && owner !== 1) return '<span class="himmea">neutraali</span>';
  return `<span class="vari${owner}">${esc(SIDES[owner].name)}</span>`;
}
function cargoDot(lasti) { return `<span class="lastipallo ${lasti}"></span>`; }
const resLabel = (k) => `<span title="${esc(RES_NAME[k] || k)}">${esc(RES_SHORT[k] || RES_NAME[k] || k)}</span>`;
// taivutusmuodot tuotantoriville
const PER_SEC = { ruoka: 'ruokaa/s', ammukset: 'ammusta/s', tarvikkeet: 'tarviketta/s' };

export class Hud {
  constructor(root) {
    this.root = root;
    this.el = {};
    for (const id of ['ylapalkki', 'tilarivi', 'valinta', 'reitit', 'loki', 'toast', 'ilmoitus', 'ohje', 'voitto']) {
      this.el[id] = root.querySelector('#' + id);
    }
    this.cache = new Map();
    this.lastBuild = -1e9;
    this.ctl = null;
    this.toastTimer = null;
    this.bannerTimer = null;
    this.helpOpen = false;

    root.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || !this.ctl) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.button !== 0) return;
      this.ctl.action(b.dataset.act, b.dataset);
      this.dirty();
    });
    // HUDin päällä ei avata kontekstivalikkoa eikä rullalla zoomata karttaa
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    this.el.ohje.innerHTML = this.helpHtml();
  }

  attach(ctl) { this.ctl = ctl; this.dirty(); }
  dirty() { this.lastBuild = -1e9; }

  set(id, html) {
    if (this.cache.get(id) === html) return;
    this.cache.set(id, html);
    this.el[id].innerHTML = html;
  }

  update(nowMs) {
    if (!this.ctl || nowMs - this.lastBuild < REBUILD_MS) return;
    this.lastBuild = nowMs;
    const s = this.ctl.session, v = s.view(), ui = this.ctl.ui;
    this.set('ylapalkki', this.topBar(v, s));
    this.set('tilarivi', ui.modeText || '');
    this.set('valinta', this.selectionPanel(v, ui));
    this.set('reitit', this.routesPanel(v, ui));
    this.set('loki', this.logPanel(v, ui));
    this.updateWinner(v);
  }

  // --- Yläpalkki ---
  topBar(v, s) {
    const me = v.me;
    const home = v.structures.find((st) => st.type === 'kotiasema' && st.owner === me && st.stock);
    const stock = home
      ? `<span class="ryhma"><span class="tarra">Kotiasema</span>
           ${RES_KEYS.map((k) => `<span class="arvo ${k}" title="${esc(RES_NAME[k] || k)}">${RES_ICON[k] || '&#9679;'} ${num(home.stock[k])}</span>`).join('\n           ')}
           <span class="himmea">/ ${num(home.capacity)}</span></span>`
      : `<span class="ryhma vaara-teksti">Kotiasema menetetty</span>`;
    const speeds = [1, 2, 4].map((k, i) =>
      `<button class="pieni ${s.speed === k && !s.paused ? 'paalla' : ''}" data-act="nopeus" data-v="${k}" title="Näppäin ${i + 1}">${k}×</button>`).join('');
    return `
      <span class="otsikko">HUOLTOLINJA</span>
      <span class="ryhma"><span class="tarra">Vuorossa</span>
        <span class="puoli p${me}">${esc(SIDES[me].name)}</span>
        <button class="pieni" data-act="vaihda" title="Vaihda pelaajaa (Tab)">Vaihda <kbd>Tab</kbd></button></span>
      <span class="ryhma"><span class="tarra">Aika</span><span class="arvo">${fmtTime(v.time)}</span></span>
      ${stock}
      <span class="vali"></span>
      <span class="ryhma"><span class="tarra">Nopeus</span>${speeds}
        <button class="pieni ${s.paused ? 'paalla' : ''}" data-act="tauko" title="Tauko (P)">${s.paused ? 'Jatka' : 'Tauko'} <kbd>P</kbd></button></span>
      <span class="ryhma">
        <button class="pieni ${s.revealAll ? 'paalla' : ''}" data-act="sumu" title="Sumu pois testausta varten (F)">Sumu ${s.revealAll ? 'pois' : 'päällä'} <kbd>F</kbd></button>
        <button class="pieni" data-act="ohje" title="Ohje (H)">Ohje <kbd>H</kbd></button>
      </span>`;
  }

  // --- Valintapaneeli ---
  selectionPanel(v, ui) {
    const sel = ui.sel;
    const me = v.me;
    if (sel && sel.kind === 'own') {
      const units = v.units.filter((u) => sel.ids.has(u.id));
      const trucks = v.trucks.filter((t) => sel.ids.has(t.id));
      if (units.length + trucks.length === 1) {
        return units.length ? this.unitPanel(units[0], v) : this.truckPanel(trucks[0], v);
      }
      if (units.length + trucks.length > 1) return this.multiPanel(units, trucks);
    }
    if (sel && sel.kind === 'struct') {
      const st = v.structures.find((x) => x.id === sel.id);
      if (st) return this.structPanel(st, v, ui);
    }
    if (sel && sel.kind === 'enemy') {
      const u = v.units.find((x) => x.id === sel.id);
      if (u) return this.enemyUnitPanel(u);
      const t = v.trucks.find((x) => x.id === sel.id);
      if (t) return this.enemyTruckPanel(t);
    }
    return `<h3>Komennot <span class="pieni">– ${esc(SIDES[me].name)}</span></h3>
      <div class="napit">
        <button data-act="kaiva" class="${ui.mode === 'kaiva' ? 'paalla' : ''}">Kaiva juoksuhauta <kbd>T</kbd></button>
        <button data-act="rakenna" class="${ui.mode === 'rakenna' ? 'paalla' : ''}">Rakenna varikko <kbd>B</kbd></button>
        <button data-act="pyyda" data-v="jalkavaki">Pyydä joukkue <kbd>J</kbd></button>
        <button data-act="pyyda" data-v="kuormaauto">Pyydä kuorma-auto <kbd>K</kbd></button>
      </div>
      <div class="vihje">${ui.mode === 'kaiva'
        ? 'Kaivutila: vedä vasemmalla hiirellä hautalinja, oikealla perut suunnitelman. Joukkueet kaivavat lähellä olevat suunnitellut ruudut tarvikkeillaan.'
        : 'Vasen klikkaus tai laatikko valitsee, oikea klikkaus liikuttaa. Avomaa on tappava – taistele haudoista. Valitse oma rakennus ja paina <kbd>R</kbd> luodaksesi kuljetusreitin.'}</div>`;
  }

  unitPanel(u, v) {
    const st = UNIT_STATE_LABEL[u.state] || u.state || '';
    const extra = [u.inTrench ? 'haudassa' : 'avomaalla', u.digging && u.state !== 'kaivaa' ? 'kaivaa' : '', u.firing ? 'ampuu' : ''].filter(Boolean).join(', ');
    const warn = [];
    if ((u.food ?? 1) <= 0.01) warn.push('Ruoka loppu – moraali laskee!');
    if ((u.ammo ?? 1) < 0.5) warn.push('Ammukset loppu – ei voi ampua!');
    const sup = unitRes(u, 'tarvikkeet');
    if (sup !== undefined && sup < 0.05) warn.push('Tarvikkeet loppu – ei voi kaivaa eikä rakentaa.');
    const resRows = RES_KEYS.filter((k) => unitRes(u, k) !== undefined && UNIT_MAX[k]).map((k) =>
      row(resLabel(k), bar(k, unitRes(u, k), UNIT_MAX[k]), `${num(unitRes(u, k))}/${UNIT_MAX[k]}`)).join('');
    return `<h3>${esc(u.name || 'Kiväärijoukkue')} <span class="pieni">Kiväärijoukkue</span></h3>
      <table class="tiedot">
        ${row('Vahvuus', bar('vahvuus', u.men, LIMITS.men), `${Math.ceil(u.men)}/${LIMITS.men}`)}
        ${row('Moraali', bar('moraali', u.morale, LIMITS.morale), num(u.morale))}
        ${resRows}
        <tr><td>Tila</td><td colspan="2">${u.state === 'pakenee' ? `<span class="vaara-teksti">${st}</span>` : esc(st)}${extra ? ` <span class="himmea">(${extra})</span>` : ''}</td></tr>
      </table>
      ${warn.map((w) => `<div class="vaara-teksti">${w}</div>`).join('')}
      <div class="napit"><button data-act="pysahdy">Pysähdy</button><button data-act="kaiva">Kaivutila <kbd>T</kbd></button></div>`;
  }

  truckPanel(t, v) {
    const route = t.route != null ? v.routes.find((r) => r.id === t.route) : null;
    const routeName = route ? this.routeName(route, v) : '<span class="himmea">ei reittiä</span>';
    const c = t.cargo || {};
    return `<h3>${esc(t.name || 'Kuorma-auto')} <span class="pieni">Kuorma-auto</span></h3>
      <table class="tiedot">
        ${row('Kesto', bar('kesto', t.hp, LIMITS.truckHp), `${Math.ceil(t.hp)}/${LIMITS.truckHp}`)}
        ${RES_KEYS.map((k) => row(resLabel(k), bar(k, c[k], LIMITS.truckCap), num(c[k]))).join('')}
        <tr><td>Vaihe</td><td colspan="2">${esc(PHASE_LABEL[t.phase] || t.phase || '')}</td></tr>
        <tr><td>Reitti</td><td colspan="2">${routeName}</td></tr>
      </table>
      <div class="napit"><button data-act="pysahdy">Pysähdy</button></div>
      <div class="vihje">Oikea klikkaus irrottaa auton reitiltä ja ajaa sen kohteeseen.</div>`;
  }

  multiPanel(units, trucks) {
    const rows = [];
    for (const u of units) {
      const res = RES_KEYS.filter((k) => UNIT_MAX[k] && unitRes(u, k) !== undefined)
        .map((k) => `<span class="mini">${bar(k, unitRes(u, k), UNIT_MAX[k])}</span>`).join('');
      rows.push(`<div class="rivi"><span class="nimi"><a data-act="valitse" data-id="${u.id}">${esc(u.name || 'Joukkue')}</a>${u.inTrench ? ' <span class="haudassa" title="Haudassa">&#9634;</span>' : ''}</span>
        <span class="mini">${bar('vahvuus', u.men, LIMITS.men)}</span>
        ${res}
        <span class="mini">${bar('moraali', u.morale, LIMITS.morale)}</span></div>`);
    }
    for (const t of trucks) {
      const c = t.cargo || {};
      rows.push(`<div class="rivi"><span class="nimi"><a data-act="valitse" data-id="${t.id}">${esc(t.name || 'Kuorma-auto')}</a></span>
        <span class="himmea">${esc(PHASE_LABEL[t.phase] || '')}</span>
        ${RES_KEYS.map((k) => `<span class="${k}">${num(c[k])}</span>`).join('/')}</div>`);
    }
    const men = units.reduce((a, u) => a + u.men, 0);
    const legend = ['vahvuus', ...RES_KEYS.map((k) => `<span class="${k}">${(RES_SHORT[k] || k).toLowerCase()}</span>`), 'moraali'].join(', ');
    return `<h3>Valittuna ${units.length + trucks.length} <span class="pieni">${units.length} joukkuetta, ${trucks.length} autoa</span></h3>
      <div class="lista">${rows.join('')}</div>
      <div class="vihje">Yhteensä ${Math.ceil(men)} miestä. Palkit: ${legend}. Klikkaa nimeä valitaksesi yhden.</div>
      <div class="napit"><button data-act="pysahdy">Pysähdy</button><button data-act="kaiva">Kaivutila <kbd>T</kbd></button></div>`;
  }

  structPanel(st, v, ui) {
    const me = v.me;
    const own = st.owner === me;
    const type = STRUCT_LABEL[st.type] || st.type;
    const parts = [`<h3>${esc(st.name || type)} <span class="pieni">${esc(type)} · ${sideTag(st.owner)}</span></h3>`];
    if (st.visible === false) parts.push('<div class="himmea">Viimeisin tieto – rakennus on sumun peitossa.</div>');
    const rows = [];
    if ((st.built ?? 1) < 1) rows.push(row('Rakenteilla', bar('rakennus', st.built, 1), `${pct(st.built)} %`));
    if (own && st.stock) {
      for (const k of RES_KEYS) rows.push(row(resLabel(k), bar(k, st.stock[k], st.capacity), `${num(st.stock[k])}/${num(st.capacity)}`));
      const p = productionOf(st.type);
      const prod = RES_KEYS.filter((k) => p[k]).map((k) => `<span class="${k}">+${p[k]} ${PER_SEC[k] || k + '/s'}</span>`);
      rows.push(`<tr><td>Tuotanto</td><td colspan="2">${(st.built ?? 1) < 1 ? '<span class="himmea">ei vielä</span>' : prod.join(', ') || '<span class="himmea">ei tuota (varasto)</span>'}</td></tr>`);
    } else if (st.owner == null && (st.type === 'maatila' || st.type === 'tehdas' || st.type === 'saha')) {
      rows.push('<tr><td>Tuotanto</td><td colspan="2"><span class="himmea">Neutraali – tuottaa vasta vallattuna</span></td></tr>');
    }
    if (st.capture) {
      const mine = st.capture.by === me;
      rows.push(row(mine ? 'Valtaamme' : 'Vihollinen valtaa', bar('valtaus', st.capture.progress, 1), `${pct(st.capture.progress)} %`));
    }
    if (rows.length) parts.push(`<table class="tiedot">${rows.join('')}</table>`);
    if (st.capture && !(st.capture.by === me) && own) parts.push('<div class="vaara-teksti">Rakennusta vallataan! Tuo puolustajia paikalle.</div>');
    if (own) {
      const btns = [`<button data-act="uusi-reitti" class="${ui.mode === 'reitti' ? 'paalla' : ''}">Uusi reitti tästä <kbd>R</kbd></button>`];
      if (st.type === 'kotiasema') {
        btns.push('<button data-act="pyyda" data-v="jalkavaki">Pyydä kiväärijoukkue <kbd>J</kbd></button>');
        btns.push('<button data-act="pyyda" data-v="kuormaauto">Pyydä kuorma-auto <kbd>K</kbd></button>');
      }
      parts.push(`<div class="napit">${btns.join('')}</div>`);
      const linked = v.routes.filter((r) => r.mista === st.id || r.minne === st.id).length;
      if (linked) parts.push(`<div class="vihje">Reittejä tähän rakennukseen: ${linked}</div>`);
    }
    return parts.join('');
  }

  enemyUnitPanel(u) {
    const side = sideOf(u.owner);
    const step = Math.max(1, Math.round(LIMITS.men / 6));
    return `<h3>${esc(u.name || 'Vihollisen joukkue')} <span class="pieni">${u.owner === undefined ? '' : esc(side.name)} · vihollinen</span></h3>
      <table class="tiedot">
        ${row('Vahvuus (arvio)', bar('vahvuus', u.men, LIMITS.men), `~${Math.max(step, Math.round(u.men / step) * step)}`)}
        <tr><td>Asema</td><td colspan="2">${u.inTrench ? 'haudassa – hyvässä suojassa' : '<span class="ok-teksti">avomaalla</span>'}</td></tr>
      </table>
      <div class="vihje">Vihollisen moraalia ja varastoja ei tunneta.</div>`;
  }

  enemyTruckPanel(t) {
    return `<h3>${esc(t.name || 'Kuorma-auto')} <span class="pieni">${esc(sideOf(t.owner).name)} · vihollinen</span></h3>
      <div class="vihje">Lasti pressun alla. Tuhoa vihollisen huolto ampumalla autoja.</div>`;
  }

  routeName(r, v) {
    const a = v.structures.find((s) => s.id === r.mista), b = v.structures.find((s) => s.id === r.minne);
    return `${esc(a ? a.name : '?')} &rarr; ${esc(b ? b.name : '?')}`;
  }

  // --- Reittipaneeli ja täydennysjono ---
  routesPanel(v, ui) {
    const parts = [`<h3>Reitit <span class="pieni">(${v.routes.length})</span></h3>`];
    if (!v.routes.length) {
      parts.push('<div class="vihje">Ei reittejä. Valitse oma rakennus ja paina <kbd>R</kbd>, sitten klikkaa toista omaa rakennusta.</div>');
    }
    for (const r of v.routes) {
      let state;
      if (r.blocked) state = '<span class="vaara-teksti">ei yhteyttä</span>';
      else if (r.autoja === 0) state = '<span class="himmea">pysäytetty</span>';
      else if (r.kaytossa < r.autoja) state = '<span class="himmea">odottaa autoja</span>';
      else state = '<span class="ok-teksti">ajossa</span>';
      parts.push(`<div class="reitti ${ui.selRoute === r.id ? 'valittu' : ''}" data-act="reitti-valitse" data-id="${r.id}">
        <div class="ylarivi"><span class="nimi">${this.routeName(r, v)}</span>${state}</div>
        <div class="alarivi">
          <button class="pieni" data-act="reitti-lasti" data-id="${r.id}" title="Vaihda lastia">${cargoDot(r.lasti)}${esc(CARGO_LABEL[r.lasti] || r.lasti)}</button>
          <button class="pieni" data-act="reitti-autot" data-id="${r.id}" data-d="-1" title="Vähemmän autoja">&minus;</button>
          <span class="autot" title="käytössä / tavoite">${r.kaytossa}/${r.autoja} autoa</span>
          <button class="pieni" data-act="reitti-autot" data-id="${r.id}" data-d="1" title="Lisää autoja">+</button>
          <button class="pieni vaara" data-act="reitti-poista" data-id="${r.id}">Poista</button>
        </div></div>`);
    }
    const freeTrucks = v.trucks.filter((t) => t.owner === v.me && t.route == null).length;
    parts.push(`<div class="vihje">Vapaita autoja: ${freeTrucks}</div>`);
    if (v.queue && v.queue.length) {
      parts.push('<h3 style="margin-top:8px">Täydennykset</h3><div class="lista jono">');
      for (const q of v.queue.slice().sort((a, b) => a.eta - b.eta)) {
        const name = q.tyyppi === 'jalkavaki' ? 'Kiväärijoukkue' : 'Kuorma-auto';
        parts.push(`<div class="rivi"><span class="nimi">${name}</span><span class="aika">saapuu ${fmtTime(Math.ceil(q.eta - v.time))}</span></div>`);
      }
      parts.push('</div>');
    }
    return parts.join('');
  }

  // --- Viestiloki ---
  logPanel(v, ui) {
    const notes = (ui.notes[v.me] || []).map((n) => ({ time: n.time, text: n.text, local: true }));
    const all = v.messages.map((m) => ({ time: m.time, text: m.text, local: false })).concat(notes);
    all.sort((a, b) => a.time - b.time);
    const last = all.slice(-9);
    if (!last.length) return '<h3>Viestit</h3><div class="himmea">Ei viestejä.</div>';
    return '<h3>Viestit</h3>' + last.map((m) =>
      `<div class="viesti ${m.local ? 'oma' : ''} ${v.time - m.time < 6 ? 'uusi' : ''}"><span class="aika">${fmtTime(m.time)}</span>${esc(m.text)}</div>`).join('');
  }

  // --- Voittoruutu ---
  updateWinner(v) {
    const el = this.el.voitto;
    if (v.winner === null || v.winner === undefined) {
      if (!el.hidden) { el.hidden = true; this.cache.delete('voitto'); }
      return;
    }
    const w = SIDES[v.winner];
    const html = `<h2>Sota on ratkennut</h2>
      <div class="suuri vari${v.winner}">${esc(w.name)} voitti!</div>
      <p>${esc(SIDES[1 - v.winner].name)} menetti kotiasemansa ${fmtTime(v.time)} kohdalla.</p>
      <button data-act="uusi-peli">Uusi peli</button>`;
    this.set('voitto', html);
    el.hidden = false;
  }

  // --- Ohje ---
  helpHtml() {
    const rows = [
      ['Vasen klikkaus / laatikko', 'Valitse omia yksiköitä (Vaihto lisää). Vihollisen voi valita katsottavaksi.'],
      ['Oikea klikkaus', 'Liiku valituilla yksiköillä ja autoilla'],
      ['T', 'Kaivutila: vedä vasemmalla hiirellä hautalinja (enintään ' + LIMITS.lineMax + ' ruutua), oikealla vedolla perut suunnitelman. Esc poistuu.'],
      ['WASD, nuolet, reuna, keskinappi', 'Vieritä karttaa'],
      ['Rulla', 'Zoomaa'],
      ['Tab', 'Vaihda pelaajaa (hotseat)'],
      ['P', 'Tauko'],
      ['1, 2, 3', 'Nopeus 1×, 2×, 4×'],
      ['B', 'Rakenna varikko (' + LIMITS.depotCost + ' tarviketta; vihreä haamu = sallittu paikka)'],
      ['J / K', 'Pyydä kiväärijoukkue / kuorma-auto kotiasemalle'],
      ['R', 'Uusi reitti valitusta rakennuksesta, sitten klikkaa kohdetta'],
      ['Esc', 'Peru tila tai valinta'],
      ['F', 'Sumu pois (testaus)'],
      ['H', 'Tämä ohje'],
    ];
    return `<h2>Ohje</h2>
      <p>Valtaa vastustajan kotiasema. Tämä on asemasotaa: avomaalla, varsinkin liikkeessä, joukkueet kaatuvat nopeasti.
      Merkitse juoksuhaudat kaivutilassa (<kbd>T</kbd>), ja lähellä seisovat joukkueet kaivavat ne rakennustarvikkeillaan.
      Haudassa joukkue on hyvässä suojassa ja liikkuu haudan suuntaan turvallisesti.</p>
      <p>Joukot kuluttavat ruokaa ja ammuksia jatkuvasti – ilman ruokaa moraali romahtaa, ilman ammuksia ei voi ampua,
      ilman tarvikkeita ei voi kaivaa eikä rakentaa. Kuljeta tavaraa kuorma-autoilla reittejä pitkin kotiasemalta varikoille rintaman taakse.</p>
      <table>${rows.map(([k, t]) => `<tr><td><kbd>${k}</kbd></td><td>${t}</td></tr>`).join('')}</table>
      <p class="himmea">Yksikön palkit: <span class="ruoka">ruoka</span>, <span class="ammukset">ammukset</span>, <span class="tarvikkeet">tarvikkeet</span>, moraali.
      Reitin väri kertoo lastin: <span class="ruoka">vihreä ruoka</span>, <span class="ammukset">oranssi ammukset</span>, <span class="tarvikkeet">turkoosi tarvikkeet</span>, vuorottelu kaikki, punainen = ei yhteyttä.
      Oma hautasuunnitelma näkyy katkoviivana.</p>
      <div style="text-align:right"><button data-act="ohje">Sulje <kbd>H</kbd></button></div>`;
  }

  toggleHelp(force) {
    this.helpOpen = force === undefined ? !this.helpOpen : !!force;
    this.el.ohje.hidden = !this.helpOpen;
  }

  toast(text) {
    const el = this.el.toast;
    el.textContent = text;
    el.classList.add('nakyy');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('nakyy'), 2200);
  }

  banner(text, player) {
    const el = this.el.ilmoitus;
    el.textContent = text;
    el.className = 'nakyy p' + player;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { el.className = 'p' + player; }, 1400);
  }
}

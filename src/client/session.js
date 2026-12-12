// LocalSession: pitää simulaation tilan selaimessa (hotseat).
// Rajapinta: { map, activePlayer, paused, speed, revealAll, update(realDt), view(), send(cmd), switchPlayer() }
// NetSession tulee myöhemmin samalla rajapinnalla. Asiakas ei lue tilaa muualta kuin tämän kautta.

import { createGame, step, applyCommand, getView, canBuildDepot, TICK } from '../sim/index.js';

const MAX_STEPS_PER_FRAME = 40; // estää "kuolemanspiraalin", jos välilehti on ollut taustalla

export class LocalSession {
  constructor(seed) {
    this.seed = seed;
    this.state = createGame(seed);
    this.map = this.state.map;       // staattinen kartta, saa lukea suoraan
    this.activePlayer = 0;
    this.paused = false;
    this.speed = 1;                  // 1, 2 tai 4
    this.revealAll = false;
    this._acc = 0;                   // kertynyt simulaatioaika, jota ei ole vielä askellettu
    this._view = null;
    this._dirty = true;
  }

  /** Ajaa simulaatiota kiinteällä TICK-askeleella. realDt sekunteina. */
  update(realDt) {
    if (this.paused) return;
    const v = this.view();
    if (v.winner !== null && v.winner !== undefined) return; // peli on ratkennut
    this._acc += Math.min(Math.max(realDt, 0), 0.25) * this.speed;
    let n = 0;
    while (this._acc >= TICK && n < MAX_STEPS_PER_FRAME) {
      step(this.state, TICK);
      this._acc -= TICK;
      n++;
    }
    if (n === MAX_STEPS_PER_FRAME) this._acc = 0;
    if (n > 0) this._dirty = true;
  }

  /** Aktiivisen pelaajan näkymä. Lasketaan uudelleen vain askeleen tai komennon jälkeen. */
  view() {
    if (this._dirty || !this._view) {
      this._view = getView(this.state, this.activePlayer, { revealAll: this.revealAll });
      this._dirty = false;
    }
    return this._view;
  }

  /** Arvioitu "nyt"-hetki simulaatioajassa piirtämistä varten (näkymän aika + kertymä). */
  renderTime() {
    return this.view().time + (this.paused ? 0 : this._acc);
  }

  /** Lähettää komennon aktiivisen pelaajan nimissä. Palauttaa { ok, error? }. */
  send(cmd) {
    const r = applyCommand(this.state, this.activePlayer, cmd) || { ok: false, error: 'Tuntematon virhe' };
    this._dirty = true;
    return r;
  }

  /** Rakennuspaikan esikatselu aktiiviselle pelaajalle. */
  canBuildDepot(x, y) {
    return canBuildDepot(this.state, this.activePlayer, x, y);
  }

  switchPlayer() {
    this.activePlayer = this.activePlayer === 0 ? 1 : 0;
    this._dirty = true;
  }

  setRevealAll(on) {
    this.revealAll = !!on;
    this._dirty = true;
  }

  setSpeed(s) {
    this.speed = s;
  }

  togglePause() {
    this.paused = !this.paused;
  }
}

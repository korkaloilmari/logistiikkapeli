// Käynnistää pelin. Siemen URL-parametrista ?siemen=123 tai satunnaisesti.

import { LocalSession } from './session.js';
import { GameScene } from './scene.js';
import { Hud } from './hud.js';

function readSeed() {
  const p = new URLSearchParams(location.search).get('siemen');
  const n = p !== null ? parseInt(p, 10) : NaN;
  return Number.isFinite(n) ? n : Math.floor(Math.random() * 1e9);
}

function newGame() {
  const url = new URL(location.href);
  url.searchParams.set('siemen', String(Math.floor(Math.random() * 1e9)));
  location.href = url.toString();
}

const seed = readSeed();
const session = new LocalSession(seed);
const hud = new Hud(document.getElementById('hud'));

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'peli',
  backgroundColor: '#1a1d14',
  antialias: true,
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  input: { mouse: { preventDefaultWheel: true }, keyboard: false },
  disableContextMenu: true,
  banner: false,
  scene: [new GameScene({ session, hud, newGame })],
});

// Konsolista tarkastelua varten (ei pelilogiikan käyttöön).
window.huoltolinja = { game, session, seed };
console.info('Huoltolinja käynnissä, siemen', seed);

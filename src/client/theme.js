// Asiakkaan yhteiset vakiot: ruudun koko, värit ja suomenkieliset nimet.
import * as SIM from '../sim/index.js';

export const TILE = 16; // pikseliä ruutua kohden (asiakkaan vakio)

// Maastokoodit sopimuksen mukaan, simulaation T-olio ensisijaisena.
const T = SIM.T || {};
export const TER = {
  PELTO: T.PELTO ?? 0,
  METSA: T.METSA ?? 1,
  JOKI: T.JOKI ?? 2,
  TIE: T.TIE ?? 3,
  SILTA: T.SILTA ?? 4,
};

export const SIDES = [
  {
    name: 'Länsi', // = SIM.PLAYER_NAMES[0]
    main: 0x4f78b8, dark: 0x2a3f63, light: 0xa9c4f2,
    uniform: 0x4a6b9e, helmet: 0x2f4468, css: '#5b82c4',
  },
  {
    name: 'Itä',
    main: 0xc0453a, dark: 0x5e221c, light: 0xf29a8c,
    uniform: 0x95392f, helmet: 0x5a231d, css: '#c8493c',
  },
];
export const NEUTRAL = { name: 'Neutraali', main: 0xe8e2cc, dark: 0x6d6852, light: 0xffffff };

export function sideOf(owner) {
  return owner === 0 || owner === 1 ? SIDES[owner] : NEUTRAL;
}

export const CARGO_COLOR = { ruoka: 0x8cc152, ammukset: 0xe3a33a };
export const CARGO_ORDER = ['molemmat', 'ruoka', 'ammukset'];
export const CARGO_LABEL = { molemmat: 'Molemmat', ruoka: 'Ruoka', ammukset: 'Ammukset' };

export const STRUCT_LABEL = { kotiasema: 'Kotiasema', varikko: 'Varikko', maatila: 'Maatila', tehdas: 'Ammustehdas' };
export const UNIT_STATE_LABEL = { valmiina: 'Valmiina', liikkuu: 'Liikkuu', taistelee: 'Taistelee', pakenee: 'Pakenee' };
export const PHASE_LABEL = {
  vapaa: 'Vapaa', lastaamaan: 'Matkalla lastaamaan', lastaa: 'Lastaa',
  viemassa: 'Viemässä kuormaa', purkaa: 'Purkaa',
};

// Simulaation vakioita varmistusarvoineen (sopimuksen luvut).
const INF = SIM.INFANTRY || {};
const TRK = SIM.TRUCK || {};
export const LIMITS = {
  men: INF.men ?? INF.maxMen ?? 100,
  food: INF.maxFood ?? INF.foodMax ?? INF.food ?? 30,
  ammo: INF.maxAmmo ?? INF.ammoMax ?? INF.ammo ?? 40,
  morale: INF.maxMorale ?? INF.moraleMax ?? 100,
  truckHp: TRK.hp ?? TRK.maxHp ?? 8,
  truckCap: TRK.capacity ?? TRK.cap ?? 40,
  maxTrucks: (SIM.ROUTE && SIM.ROUTE.maxTrucks) ?? 20,
};

export function capacityOf(type) {
  return (SIM.STRUCT && SIM.STRUCT[type] && SIM.STRUCT[type].capacity) || 0;
}

// Tuotanto sekunnissa rakennustyypeittäin (vain näyttöä varten).
export function productionOf(type) {
  const S = SIM.STRUCT && SIM.STRUCT[type];
  if (S && S.prod) return { ruoka: S.prod.ruoka || 0, ammukset: S.prod.ammukset || 0 };
  return ({
    kotiasema: { ruoka: 1.2, ammukset: 0.9 },
    maatila: { ruoka: 0.5, ammukset: 0 },
    tehdas: { ruoka: 0, ammukset: 0.35 },
    varikko: { ruoka: 0, ammukset: 0 },
  })[type] || { ruoka: 0, ammukset: 0 };
}

export function fmtTime(t) {
  t = Math.max(0, Math.floor(t));
  const m = Math.floor(t / 60), s = t % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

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

// Resurssit: avaimet simulaatiosta, värit ja lyhyet nimet asiakkaan.
const RES = SIM.RESOURCES || {};
export const RES_KEYS = (RES.keys && RES.keys.length) ? [...RES.keys] : ['ruoka', 'ammukset', 'tarvikkeet'];
export const RES_NAME = { ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Rakennustarvikkeet', ...(RES.names || {}) };
export const RES_SHORT = { ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Tarvikkeet' };
export const RES_ICON = { ruoka: '&#9632;', ammukset: '&#9650;', tarvikkeet: '&#9670;' };
export const CARGO_COLOR = { ruoka: 0x8cc152, ammukset: 0xe3a33a, tarvikkeet: 0x5fbcc4 };

// Lastivaihtoehdot: simulaation CARGO-taulukko, varmistuksena sopimuksen arvot.
export const CARGO_ORDER = (SIM.CARGO && SIM.CARGO.length) ? [...SIM.CARGO] : ['kaikki', 'ruoka', 'ammukset', 'tarvikkeet'];
export const CARGO_LABEL = { kaikki: 'Kaikki', molemmat: 'Molemmat', ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Tarvikkeet' };
/** Lastin osuudet piirtoa varten: mitkä resurssit kulkevat reitillä. */
export function cargoKeys(lasti) {
  return RES_KEYS.includes(lasti) ? [lasti] : RES_KEYS;
}

export const STRUCT_LABEL = { kotiasema: 'Kotiasema', varikko: 'Varikko', maatila: 'Maatila', tehdas: 'Ammustehdas', saha: 'Saha' };
export const UNIT_STATE_LABEL = { valmiina: 'Valmiina', liikkuu: 'Liikkuu', taistelee: 'Taistelee', pakenee: 'Pakenee', kaivaa: 'Kaivaa' };
export const PHASE_LABEL = {
  vapaa: 'Vapaa', lastaamaan: 'Matkalla lastaamaan', lastaa: 'Lastaa',
  viemassa: 'Viemässä kuormaa', purkaa: 'Purkaa',
};

// Simulaation vakioita varmistusarvoineen (sopimuksen luvut, Muutos 2).
const INF = SIM.INFANTRY || {};
const TRK = SIM.TRUCK || {};
const DEP = SIM.DEPOT || {};
export const LIMITS = {
  men: INF.men ?? INF.maxMen ?? 30,
  food: INF.maxFood ?? INF.foodMax ?? 10,
  ammo: INF.maxAmmo ?? INF.ammoMax ?? 15,
  supplies: INF.maxSupplies ?? INF.maxTarvikkeet ?? INF.suppliesMax ?? INF.maxSupply ?? 10,
  morale: INF.maxMorale ?? INF.moraleMax ?? 100,
  truckHp: TRK.hp ?? TRK.maxHp ?? 8,
  truckCap: TRK.capacity ?? TRK.cap ?? 40,
  maxTrucks: (SIM.ROUTE && SIM.ROUTE.maxTrucks) ?? 20,
  depotCost: DEP.cost ?? DEP.supplies ?? DEP.tarvikkeet ?? (SIM.STRUCT && SIM.STRUCT.varikko && SIM.STRUCT.varikko.cost) ?? 30,
  lineMax: (SIM.TRENCH && (SIM.TRENCH.maxLine ?? SIM.TRENCH.maxLength ?? SIM.TRENCH.lineMax)) ?? 30,
};

/** Yksikön kantamat resurssit avaimittain (kenttien nimet näkymässä). */
export function unitRes(u, k) {
  if (k === 'ruoka') return u.food;
  if (k === 'ammukset') return u.ammo;
  if (k === 'tarvikkeet') return u.supplies ?? u.tarvikkeet;
  return u[k];
}
export const UNIT_MAX = { ruoka: LIMITS.food, ammukset: LIMITS.ammo, tarvikkeet: LIMITS.supplies };

export function capacityOf(type) {
  return (SIM.STRUCT && SIM.STRUCT[type] && SIM.STRUCT[type].capacity) || 0;
}

// Tuotanto sekunnissa rakennustyypeittäin (vain näyttöä varten).
const PROD_FALLBACK = {
  kotiasema: { ruoka: 1.2, ammukset: 0.9, tarvikkeet: 0.5 },
  maatila: { ruoka: 0.5 },
  tehdas: { ammukset: 0.35 },
  saha: { tarvikkeet: 0.35 },
  varikko: {},
};
export function productionOf(type) {
  const S = SIM.STRUCT && SIM.STRUCT[type];
  const src = (S && S.prod) || PROD_FALLBACK[type] || {};
  const out = {};
  for (const k of RES_KEYS) out[k] = src[k] || 0;
  return out;
}

export function fmtTime(t) {
  t = Math.max(0, Math.floor(t));
  const m = Math.floor(t / 60), s = t % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

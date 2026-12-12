// Huoltolinja – simulaation säädettävät arvot (ks. ARKKITEHTUURI.md).
// Kaikki ajat ovat sekunteja, etäisyydet ruutuja ja nopeudet ruutua/s.

export const MAP_W = 160;
export const MAP_H = 96;

/** Kiinteä aika-askel sekunteina. step(state, TICK). */
export const TICK = 0.1;

/** Maastotyypit (map.terrain-arvot). */
export const T = Object.freeze({ PELTO: 0, METSA: 1, JOKI: 2, TIE: 3, SILTA: 4 });
export const TERRAIN_NAMES = Object.freeze(['Pelto', 'Metsä', 'Joki', 'Tie', 'Silta']);

/** Otetun vahingon kerroin maaston mukaan, indeksinä T-arvo. */
export const TERRAIN_DAMAGE = Object.freeze([1.0, 0.6, 1.4, 1.1, 1.2]);

export const PLAYER_NAMES = Object.freeze(['Länsi', 'Itä']);
/** Kotiasemien nimet pelaajittain. */
export const STATION_NAMES = Object.freeze(['Lännen kotiasema', 'Idän kotiasema']);

/** Kiväärikomppania. speed-taulukon indeksinä T-arvo. */
export const INFANTRY = Object.freeze({
  name: 'Kiväärikomppania',
  men: 100,
  sight: 7,
  range: 5,
  fireInterval: 1.5,
  killsPerShot: 2.2,        // × vahvuus (men/100) × kertoimet
  movingFireMult: 0.6,
  entrenchedMult: 0.6,
  randMin: 0.8,
  randMax: 1.2,
  ammoPerShot: 0.5,
  foodPerSec: 0.1,          // täysvahvuisena, skaalautuu men/100
  maxFood: 30,
  maxAmmo: 40,
  entrenchTime: 15,
  speed: Object.freeze([0.55, 0.35, 0.12, 0.75, 0.75]),
  moraleStart: 80,
  moraleMax: 100,
  moralePerMan: 0.9,
  moraleStarve: 0.4,        // /s kun ruoka on loppu
  moraleRegen: 0.25,        // /s kun ruokaa on eikä osumia 6 s:iin
  moraleRegenDelay: 6,
  routMorale: 15,
  recoverMorale: 40,
  resupplyRange: 3,
  resupplyRate: 3,          // /s kumpaakin resurssia
  captureRange: 2.5,
  firingFlash: 0.5,         // firing = ampui viimeisen 0.5 s aikana
  combatStateTime: 2,       // 'taistelee' näytetään näin kauan viimeisestä laukauksesta
  forestSpotRange: 3,       // metsässä oleva vihollinen näkyy vain näin läheltä
});

export const TRUCK = Object.freeze({
  name: 'Kuorma-auto',
  hp: 8,
  capacity: 40,
  sight: 4,
  speed: Object.freeze([1.0, 0.25, 0, 3.0, 3.0]),   // 0 = ei pääse
  loadRate: 10,             // /s lastaus ja purku
  partialWait: 5,           // vajaan kuorman odotus s
  arriveRange: 1.0,         // näin lähellä rakennuksen keskipistettä auto on perillä
  maxEndpointGap: 3,        // jos polku päättyy kauemmas rakennuksesta, reitti on 'blocked'
  blockedRetry: 3,          // estyneen polun uusintayritys s
});

/** Rakennustyypit. prod = tuotanto /s omistetussa, valmiissa rakennuksessa. */
export const STRUCT = Object.freeze({
  kotiasema: Object.freeze({ name: 'Kotiasema', capacity: 2000, prod: Object.freeze({ ruoka: 1.2, ammukset: 0.9 }), captureTime: 25, sight: 6 }),
  varikko:   Object.freeze({ name: 'Varikko', capacity: 400, prod: Object.freeze({ ruoka: 0, ammukset: 0 }), captureTime: 10, sight: 4, buildTime: 30 }),
  maatila:   Object.freeze({ name: 'Maatila', capacity: 200, prod: Object.freeze({ ruoka: 0.5, ammukset: 0 }), captureTime: 10, sight: 3 }),
  tehdas:    Object.freeze({ name: 'Ammustehdas', capacity: 200, prod: Object.freeze({ ruoka: 0, ammukset: 0.35 }), captureTime: 10, sight: 3 }),
});

/** Varikon rakentamisen ehdot. */
export const DEPOT = Object.freeze({
  infantryRange: 6,         // oma jalkaväki enintään näin kaukana (rakentaminen ja eteneminen)
  minStructDist: 4,         // mikään rakennus ei saa olla tätä lähempänä
});

/** Täydennysten saapumisviive s. */
export const REINFORCE = Object.freeze({ jalkavaki: 40, kuormaauto: 25 });

/** Reittien lastivaihtoehdot. */
export const CARGO = Object.freeze(['molemmat', 'ruoka', 'ammukset']);
export const CARGO_NAMES = Object.freeze({ molemmat: 'Ruoka ja ammukset', ruoka: 'Ruoka', ammukset: 'Ammukset' });

/** Resurssit: avaimet ja näyttönimet. */
export const RESOURCES = Object.freeze({ keys: Object.freeze(['ruoka', 'ammukset']), names: Object.freeze({ ruoka: 'Ruoka', ammukset: 'Ammukset' }) });

/** Alkutilanne. */
export const START = Object.freeze({
  stationStock: Object.freeze({ ruoka: 300, ammukset: 200 }),
  siteStock: Object.freeze({ ruoka: 40, ammukset: 40 }),
  companies: 4,
  companyOffset: 8,         // ruutua kotiasemalta kohti keskustaa
  trucks: 3,
});

/** Reittien rajat. */
export const ROUTE = Object.freeze({ maxTrucks: 20 });

/** Karttageneraattori. */
export const MAPGEN = Object.freeze({
  forestFraction: 0.30,
  sitesMin: 4,
  sitesMax: 6,
  siteMinDist: 14,
  siteStationMinDist: 20,
});

/** Näkymän karsinta. */
export const VIEW = Object.freeze({ effectAge: 1.0, maxMessages: 40 });

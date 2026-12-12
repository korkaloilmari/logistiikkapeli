// Huoltolinja – simulaation säädettävät arvot (ks. ARKKITEHTUURI.md).
// Kaikki ajat ovat sekunteja, etäisyydet ruutuja ja nopeudet ruutua/s.

export const MAP_W = 120;
export const MAP_H = 64;

/** Kiinteä aika-askel sekunteina. step(state, TICK). */
export const TICK = 0.1;

/** Maastotyypit (map.terrain-arvot). */
export const T = Object.freeze({ PELTO: 0, METSA: 1, JOKI: 2, TIE: 3, SILTA: 4 });
export const TERRAIN_NAMES = Object.freeze(['Pelto', 'Metsä', 'Joki', 'Tie', 'Silta']);

/** Otetun vahingon kerroin maaston mukaan (suoja ilman hautaa), indeksinä T-arvo. */
export const COVER = Object.freeze([1.0, 0.6, 1.4, 1.1, 1.2]);

export const PLAYER_NAMES = Object.freeze(['Länsi', 'Itä']);
/** Kotiasemien nimet pelaajittain. */
export const STATION_NAMES = Object.freeze(['Lännen kotiasema', 'Idän kotiasema']);

/** Kiväärijoukkue (kind 'jalkavaki'). speed-taulukon indeksinä T-arvo. */
export const INFANTRY = Object.freeze({
  name: 'Kiväärijoukkue',
  men: 30,
  sight: 7,
  range: 5,
  fireInterval: 1.5,
  killsPerShot: 0.66,       // × vahvuus (men/30) × kertoimet
  movingFireMult: 0.6,      // ampuja liikkuu
  randMin: 0.8,
  randMax: 1.2,
  ammoPerShot: 0.15,
  foodPerSec: 0.03,         // täysvahvuisena, skaalautuu men/30
  maxFood: 10,
  maxAmmo: 15,
  maxSupplies: 10,
  speed: Object.freeze([0.55, 0.35, 0.12, 0.75, 0.75]),
  moraleStart: 80,
  moraleMax: 100,
  moralePerMan: 3.0,
  moraleStarve: 0.4,        // /s kun ruoka on loppu
  moraleRegen: 0.25,        // /s kun ruokaa on eikä osumia 6 s:iin
  moraleRegenDelay: 6,
  routMorale: 15,
  recoverMorale: 40,
  resupplyRange: 3,
  resupplyRate: 1,          // /s kutakin resurssia
  captureRange: 2.5,
  firingFlash: 0.5,         // firing = ampui viimeisen 0.5 s aikana
  combatStateTime: 2,       // 'taistelee' näytetään näin kauan viimeisestä laukauksesta
  forestSpotRange: 3,       // metsässä oleva vihollinen näkyy vain näin läheltä
});

/** Juoksuhaudat. */
export const TRENCH = Object.freeze({
  maxLine: 30,              // ruutua yhdellä kaivaHauta/peruHauta-viivalla
  digRate: 0.05,            // edistyminen /s täysvahvuisella joukkueella (× men/30)
  digRange: 2.5,            // joukkue kaivaa enintään näin kaukana olevaa ruutua (keskipisteeseen)
  suppliesPerTile: 2,       // tarvikkeita yhteen valmiiseen ruutuun
  cover: 0.25,              // vahinkokerroin valmiissa haudassa
  closeRange: 1.5,          // lähitaistelu: ampuja enintään näin lähellä
  closeMin: 0.6,            // lähitaistelussa kerroin on vähintään tämä
  openMoveMult: 2.0,        // kohde liikkuu ja trench < openThreshold
  openThreshold: 0.5,
  inTrench: 0.5,            // inTrench = trench ≥ tämä
  infantrySpeed: 0.7,       // jalkaväki valmiissa haudassa (trench ≥ 1)
  truckBlock: 0.5,          // auto ei pääse ruutuun, jonka trench ≥ tämä (paitsi tie)
});

export const TRUCK = Object.freeze({
  name: 'Kuorma-auto',
  hp: 3,
  capacity: 20,
  sight: 4,
  speed: Object.freeze([1.0, 0.25, 0, 3.0, 3.0]),   // 0 = ei pääse
  loadRate: 10,             // /s lastaus ja purku
  partialWait: 5,           // vajaan kuorman odotus s
  arriveRange: 1.0,         // näin lähellä rakennuksen keskipistettä auto on perillä
  maxEndpointGap: 3,        // jos polku päättyy kauemmas rakennuksesta, reitti on 'blocked'
  blockedRetry: 3,          // estyneen polun uusintayritys s
});

/** Rakennustyypit. prod = tuotanto /s omistetussa, valmiissa rakennuksessa. capacity on resurssikohtainen. */
export const STRUCT = Object.freeze({
  kotiasema: Object.freeze({ name: 'Kotiasema', capacity: 600, prod: Object.freeze({ ruoka: 0.2, ammukset: 0.2, tarvikkeet: 0.12 }), captureTime: 25, sight: 6 }),
  varikko:   Object.freeze({ name: 'Varikko', capacity: 150, prod: Object.freeze({ ruoka: 0, ammukset: 0, tarvikkeet: 0 }), captureTime: 10, sight: 4 }),
  maatila:   Object.freeze({ name: 'Maatila', capacity: 120, prod: Object.freeze({ ruoka: 0.12, ammukset: 0, tarvikkeet: 0 }), captureTime: 10, sight: 3 }),
  tehdas:    Object.freeze({ name: 'Ammustehdas', capacity: 120, prod: Object.freeze({ ruoka: 0, ammukset: 0.1, tarvikkeet: 0 }), captureTime: 10, sight: 3 }),
  saha:      Object.freeze({ name: 'Saha', capacity: 120, prod: Object.freeze({ ruoka: 0, ammukset: 0, tarvikkeet: 0.1 }), captureTime: 10, sight: 3 }),
});

/** Varikon rakentamisen ehdot. */
export const DEPOT = Object.freeze({
  infantryRange: 6,         // oma jalkaväki enintään näin kaukana (sijoitus, rakentajat)
  minStructDist: 4,         // mikään rakennus ei saa olla tätä lähempänä
  cost: 30,                 // tarvikkeita, kulutetaan rakentajilta rakentamisen edetessä
  buildTime: 30,            // s, eli kulutus cost/buildTime = 1/s
});

/** Täydennysten saapumisviive s. */
export const REINFORCE = Object.freeze({ jalkavaki: 30, kuormaauto: 25 });

/** Resurssit: avaimet ja näyttönimet. */
export const RESOURCES = Object.freeze({
  keys: Object.freeze(['ruoka', 'ammukset', 'tarvikkeet']),
  names: Object.freeze({ ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Rakennustarvikkeet' }),
});

/** Reittien lastivaihtoehdot. 'kaikki' = kolmasosa kutakin. */
export const CARGO = Object.freeze(['kaikki', 'ruoka', 'ammukset', 'tarvikkeet']);
export const CARGO_NAMES = Object.freeze({ kaikki: 'Kaikki', ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Rakennustarvikkeet' });

/** Alkutilanne. */
export const START = Object.freeze({
  stationStock: Object.freeze({ ruoka: 300, ammukset: 200, tarvikkeet: 150 }),
  siteStock: Object.freeze({ ruoka: 30, ammukset: 30, tarvikkeet: 30 }),
  squads: 6,
  squadOffset: 8,           // ruutua kotiasemalta kohti keskustaa
  squadSpacing: 2.5,
  trucks: 3,
});

/** Reittien rajat. */
export const ROUTE = Object.freeze({ maxTrucks: 20 });

/** Karttageneraattori. */
export const MAPGEN = Object.freeze({
  forestFraction: 0.30,
  sitesMin: 3,
  sitesMax: 5,
  siteMinDist: 11,
  siteStationMinDist: 15,
  riverMeander: 33,         // pääjoen mutkittelun amplitudi (ruutua, kohinan kerroin)
  tribMeander: 18,
});

/** Näkymän karsinta. */
export const VIEW = Object.freeze({ effectAge: 1.0, maxMessages: 40 });

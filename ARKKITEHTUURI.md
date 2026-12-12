# Huoltolinja – prototyypin arkkitehtuuri ja rajapintasopimus

Tämä tiedosto sitoo yhteen simulaation (`src/sim/`) ja selainasiakkaan (`src/client/`). Kumpikin puoli tehdään tätä sopimusta vastaan. Jos sopimusta on pakko muuttaa, muutos kirjataan tähän.

Laajuus on suunnitelman (SUUNNITELMA.md) kohdan 9 prototyyppi. Molemmat pelaajat pelaavat samassa selainikkunassa (hotseat). Verkkopeli tehdään myöhemmin.

## Päätökset

- **Voitto:** Vastustajan kotiaseman valtaus.
- **Grafiikka:** Phaser 3.90.0 CDN:stä (`https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.min.js`) globaalina `Phaser`-muuttujana. Ei npm:ää eikä käännösvaihetta.
- **Moduulit:** Kaikki koodi on ES-moduuleja. Ajetaan komennolla `./aja.sh` (python3 -m http.server).
- **Testit:** `node --test test/*.test.js` (`npm test`). Node 22 ei hyväksy pelkkää hakemistoa `test/` argumentiksi.
- **Palvelinvalmius:** `src/sim/` on puhdasta JavaScriptiä, joka ei käytä DOMia, Phaseria eikä `window`-oliota. Sen on toimittava sellaisenaan Node.js:ssä. Kaikki satunnaisuus tulee siemennetystä satunnaislukugeneraattorista, joten ajo on deterministinen.
- **Sodan sumu:** Asiakas piirtää **vain** `getView()`-funktion palauttamaa näkymää eikä koskaan lue `state`-oliota suoraan. Ainoa poikkeus on staattinen kartta `state.map`. Verkkoversiossa palvelin lähettää saman näkymän.
- **Kieli:** Käyttöliittymän tekstit ovat suomeksi. Tunnisteet ovat englanniksi tai suomeksi sen mukaan, mikä alla on sovittu.

## Muutos 2: asemasota (2026-12-12) – toteutettu

Käyttäjä tarkensi, että peli on juoksuhautasotaa: pelaaja kaivattaa juoksuhautoja ja taistelee niistä. Liikkuminen on vapaata, mutta avomaa on tappava. Muutos on viety alla oleviin osioihin, jotka ovat sitovia. Lyhyesti:

- Kartta on 120 × 64, ja kolmas tuotantopaikkatyyppi on `saha`.
- Kolmas resurssi on `tarvikkeet` (rakennustarvikkeet). Lasti `molemmat` korvattiin lastilla `kaikki`.
- Yksikkö on 30 miehen kiväärijoukkue. Automaattinen kaivautuminen (`entrenched`) poistettiin, ja tilalle tulivat juoksuhaudat (`state.trench`, `state.plan`, komennot `kaivaHauta` ja `peruHauta`, vienti `trenchLine`, näkymän `trench`, `plan` ja `inTrench`).
- Kaivaminen ja varikon rakentaminen kuluttavat joukkueiden kantamia tarvikkeita.
- Talous on säädetty niin, että kotiasema ylläpitää noin 7 joukkuetta ja yksi maatila lisää noin 4. Tasapainomittaukset ovat kohdassa "Tasapaino".

## Koordinaatit

- Simulaatio käyttää **ruutukoordinaatteja** liukulukuina. Ruudun (tx, ty) keskipiste on (tx+0.5, ty+0.5).
- Kartta on `MAP_W = 120` × `MAP_H = 64` ruutua. Asiakas piirtää yhden ruudun `TILE = 16` pikselin kokoisena (vakio on asiakkaan, ei simulaation).
- Ruudun indeksi lasketaan kaavalla `i = ty * w + tx`. Samaa indeksiä käyttävät `vis`, `trench` ja `plan`.

## Maasto (`T`)

`PELTO 0, METSA 1, JOKI 2, TIE 3, SILTA 4`. `map.terrain` on `Uint8Array(w*h)`.

| | Pelto | Metsä | Joki | Tie | Silta |
|---|---|---|---|---|---|
| Jalkaväki (ruutua/s) | 0.55 | 0.35 | 0.12 (kahlaa) | 0.75 | 0.75 |
| Kuorma-auto (ruutua/s) | 1.0 | 0.25 | ei pääse | 3.0 | 3.0 |
| Otetun vahingon kerroin `COVER` | 1.0 | 0.6 | 1.4 | 1.1 | 1.2 |

Hautakerros muuttaa taulukon arvoja ruutukohtaisesti:
- Jalkaväki liikkuu valmiissa haudassa (`trench ≥ 1`) nopeudella 0.7 maastosta riippumatta.
- Kuorma-auto ei pääse ruutuun, jonka `trench ≥ 0.5`, paitsi jos ruutu on tie. Joki- ja siltaruutuihin ei voi kaivaa.
- Vahinkokerroin, ks. "Suojakaava".

## Simulaation julkinen rajapinta (`src/sim/index.js`)

```js
export { MAP_W, MAP_H, TICK, T, TERRAIN_NAMES, PLAYER_NAMES, INFANTRY, TRUCK, STRUCT, REINFORCE, CARGO, CARGO_NAMES,
         RESOURCES, COVER, TRENCH, DEPOT, ROUTE } from './config.js';
export function createGame(seed: number): State
export function step(state: State, dt: number): void            // dt on aina TICK, ja kutsuja hoitaa kertymän
export function applyCommand(state: State, player: 0|1, cmd: Command): { ok: boolean, error?: string }
export function getView(state: State, player: 0|1, opts?: { revealAll?: boolean }): View
export function canBuildDepot(state: State, player: 0|1, x: number, y: number): { ok: boolean, error?: string }  // asiakas käyttää sijoitusesikatseluun
export function trenchLine(x1, y1, x2, y2): [{ x, y }, ...]     // hautaviivan ruudut esikatselua varten, ks. Komennot
```

#### Vakioiden muoto (`src/sim/config.js`, toteutettu)

```js
MAP_W = 120, MAP_H = 64
TICK = 0.1                                   // s; step(state, TICK)
T = { PELTO: 0, METSA: 1, JOKI: 2, TIE: 3, SILTA: 4 }
TERRAIN_NAMES = ['Pelto', 'Metsä', 'Joki', 'Tie', 'Silta']
COVER = [1.0, 0.6, 1.4, 1.1, 1.2]            // otetun vahingon kerroin ilman hautaa, indeksinä T-arvo
PLAYER_NAMES = ['Länsi', 'Itä']              // kotiasemat: 'Lännen kotiasema', 'Idän kotiasema'
INFANTRY = { name: 'Kiväärijoukkue', men: 30, sight: 7, range: 5, fireInterval: 1.5, killsPerShot: 0.66,
             movingFireMult: 0.6, ammoPerShot: 0.15, foodPerSec: 0.03, maxFood: 10, maxAmmo: 15, maxSupplies: 10,
             speed: [0.55, 0.35, 0.12, 0.75, 0.75],   // indeksinä T-arvo
             moraleStart: 80, moraleMax: 100, moralePerMan: 3.0, routMorale: 15, recoverMorale: 40,
             resupplyRange: 3, resupplyRate: 1, captureRange: 2.5, ... }
TRENCH = { maxLine: 30, digRate: 0.05, digRange: 2.5, suppliesPerTile: 2, cover: 0.25,
           closeRange: 1.5, closeMin: 0.6, openMoveMult: 2.0, openThreshold: 0.5,
           inTrench: 0.5, infantrySpeed: 0.7, truckBlock: 0.5 }
TRUCK = { name: 'Kuorma-auto', hp: 3, capacity: 20, sight: 4, speed: [1.0, 0.25, 0, 3.0, 3.0], loadRate: 10, partialWait: 5, ... }
STRUCT = { kotiasema: { name, capacity: 600, prod: { ruoka: 0.2, ammukset: 0.2, tarvikkeet: 0.12 }, captureTime: 25, sight: 6 },
           varikko:   { name, capacity: 150, prod: { ruoka: 0, ammukset: 0, tarvikkeet: 0 },       captureTime: 10, sight: 4 },
           maatila:   { name, capacity: 120, prod: { ruoka: 0.12, ammukset: 0, tarvikkeet: 0 },    captureTime: 10, sight: 3 },
           tehdas:    { name, capacity: 120, prod: { ruoka: 0, ammukset: 0.1, tarvikkeet: 0 },     captureTime: 10, sight: 3 },
           saha:      { name, capacity: 120, prod: { ruoka: 0, ammukset: 0, tarvikkeet: 0.1 },     captureTime: 10, sight: 3 } }
                                             // capacity on resurssikohtainen
DEPOT = { infantryRange: 6, minStructDist: 4, cost: 30, buildTime: 30 }
REINFORCE = { jalkavaki: 30, kuormaauto: 25 }   // saapumisviive s
ROUTE = { maxTrucks: 20 }
CARGO = ['kaikki', 'ruoka', 'ammukset', 'tarvikkeet']
CARGO_NAMES = { kaikki: 'Kaikki', ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Rakennustarvikkeet' }
RESOURCES = { keys: ['ruoka', 'ammukset', 'tarvikkeet'],
              names: { ruoka: 'Ruoka', ammukset: 'Ammukset', tarvikkeet: 'Rakennustarvikkeet' } }
```

Pelitilassa on lisäksi hautakerros, jota asiakas ei lue suoraan vaan näkymän kautta:
- `state.trench: Float32Array(w*h)` on kaivuun edistyminen 0..1. Haudat eivät ole kenenkään omia: suojan saa jokainen, joka on haudassa.
- `state.plan[p]: Uint8Array(w*h)` sisältää pelaajan `p` suunnittelemat ruudut.

`applyCommand` palauttaa luovissa komennoissa (`rakennaVarikko`, `pyyda`, `uusiReitti`) myös luodun olion tunnisteen: `{ ok: true, id }`.

### Kartta `state.map` (staattinen, saa lukea suoraan)

```js
{
  w, h, seed,
  terrain: Uint8Array,
  stations: [{ x, y }, { x, y }],     // kotiasemien ruudut: pelaaja 0 länsireunalla, pelaaja 1 itäreunalla
  rails: [{ x, y }, ...],              // koristeellinen rautatie kotiasemalta kartan reunaan (vain piirtoa varten)
}
```

### Komennot `Command`

Kaikki koordinaatit ovat ruutukoordinaatteja (liukulukuja). `applyCommand` tarkistaa omistajuuden ja kelpoisuuden ja palauttaa virheen suomeksi.

```js
{ t: 'liiku', ids: [id...], x, y }          // jalkaväki ja/tai kuorma-autot. Ryhmä levitetään muodostelmaan pisteen ympärille.
                                             // Kuorma-auto irrotetaan reitiltään. Pakenevat yksiköt eivät tottele.
{ t: 'pysahdy', ids: [id...] }
{ t: 'rakennaVarikko', x, y }
{ t: 'pyyda', tyyppi: 'jalkavaki' | 'kuormaauto' }
{ t: 'uusiReitti', mista: structId, minne: structId, lasti?: 'kaikki'|'ruoka'|'ammukset'|'tarvikkeet' }   // aluksi 1 auto, oletuslasti 'kaikki'
{ t: 'muutaReitti', reitti: routeId, lasti?: ..., autoja?: number }                            // autoja 0–20
{ t: 'poistaReitti', reitti: routeId }
{ t: 'kaivaHauta', x1, y1, x2, y2 }          // merkitsee trenchLine-viivan ruudut omiksi suunnitelmiksi
{ t: 'peruHauta', x1, y1, x2, y2 }           // poistaa omat suunnitelmat samalta viivalta, kaivettu osa jää
```

Tarkennukset (toteutus):
- `liiku` ja `pysahdy`: jos `ids` sisältää vastapuolen yksikön tai auton, koko komento hylätään. Tuntemattomat tunnisteet (esim. juuri tuhoutuneet) ohitetaan.
- Kun auto irrotetaan reitiltä komennolla `liiku` tai `pysahdy`, reitin `autoja` pienenee yhdellä, jottei reitti heti ota vapautunutta autoa takaisin.
- `rakennaVarikko`: varikko sijoitetaan ruudun `(floor(x), floor(y))` keskelle. Varikot numeroidaan pelaajakohtaisesti: "Varikko 1", "Varikko 2" …
- Pelin päätyttyä (`winner !== null`) kaikki komennot hylätään.
- `trenchLine(x1, y1, x2, y2)` palauttaa 4-suuntaisesti yhtenäisen ruutuviivan ruudusta `(floor(x1), floor(y1))` ruutuun `(floor(x2), floor(y2))` alkupiste mukaan lukien. Askel otetaan sille akselille, jonka seuraava ruudun reuna ylittyy ensin, ja tasapelissä y-akselille. Viiva katkaistaan 30 ruutuun alusta lukien (`TRENCH.maxLine`). Funktio ei tunne karttaa, ja virheellisillä koordinaateilla se palauttaa `[]`.
- `kaivaHauta` ja `peruHauta` käyttävät täsmälleen `trenchLine`-funktion ruutuja. Molempien päätepisteiden on oltava kartalla, muuten komento hylätään.
  - `kaivaHauta` ohittaa joki- ja siltaruudut sekä valmiit hautaruudut (`trench ≥ 1`). Jos viivalla ei ole yhtään kaivettavaa ruutua, komento hylätään virheellä "Viivalla ei ole kaivettavia ruutuja". Asiakkaan esikatselu voi suodattaa nämä ruudut itse kartasta `state.map.terrain` ja näkymän kentästä `trench`.
  - `peruHauta` nollaa vain komennon antajan suunnitelmabitit eikä ohita mitään.

### Näkymä `View` (mitä pelaaja saa tietää)

```js
{
  time, me, winner,                      // winner: null | 0 | 1
  vis: Uint8Array(w*h),                  // 1 = näkyy nyt
  trench: Uint8Array(w*h),               // pelaajan viimeksi näkemä kaivuutilanne 0–255 (255 = valmis hauta)
  plan: Uint8Array(w*h),                 // 1 = oma suunniteltu hautaruutu (vain omat suunnitelmat)
  units: [{ id, kind: 'jalkavaki', owner, name, x, y, men, heading,   // name: omille "1. joukkue", vihollisille "Vihollisen joukkue"
            inTrench,                    // ruudun trench ≥ 0.5; näkyy myös vihollisista
            // vain omille:
            morale, food, ammo, supplies, state, firing, digging }],
            // state: 'valmiina'|'liikkuu'|'taistelee'|'kaivaa'|'pakenee'; firing = ampui viimeisen 0.5 s aikana
            // digging = kaivoi tällä askeleella (voi olla tosi myös tilassa 'taistelee')
  trucks: [{ id, owner, name, x, y, heading, hp,              // name: omille "Kuorma-auto 1", vihollisille "Vihollisen kuorma-auto"
             // vain omille:
             cargo: { ruoka, ammukset, tarvikkeet }, route, phase }],
             // phase: 'vapaa'|'lastaamaan'|'lastaa'|'viemassa'|'purkaa'
  structures: [{ id, type, name, x, y, owner,          // type: 'kotiasema'|'varikko'|'maatila'|'tehdas'|'saha'; owner null = neutraali
                 visible,                               // false = viimeisin tieto sumun alta (owner = viimeksi nähty)
                 built,                                 // 0..1, 1 = valmis
                 capture,                               // null | { by, progress 0..1 }  (vain jos visible)
                 // vain omille:
                 stock: { ruoka, ammukset, tarvikkeet }, capacity }],   // capacity on resurssikohtainen
  routes: [{ id, mista, minne, lasti, autoja, kaytossa, blocked }],   // vain omat
  queue: [{ id, tyyppi, eta }],                                         // vain omat täydennykset, eta = saapumisaika
  effects: [{ id, time, type: 'laukaus'|'rajahdys', x1, y1, x2, y2, owner }],   // vain näkyvät, viimeisen 1 s ajalta
  messages: [{ n, time, text }],                                        // omat viestit, n kasvaa monotonisesti
}
```

Toteutuksen tarkennukset: `men` pyöristetään ylöspäin kokonaisluvuksi. Tilan `state` etusijajärjestys on pakenee > liikkuu > taistelee (ampui viimeisen 2 s aikana) > kaivaa > valmiina. `trench` päivittyy askeleen lopussa niissä ruuduissa, joissa `vis` on 1 (metsäsääntö ei koske hautoja), ja muistetaan sumun alla. Omat haudat näkyvät samalla säännöllä, eli myös ne näytetään viimeksi nähdyn mukaan. `revealAll` näyttää todellisen hautatilanteen. Rakennusten `x, y` on ruudun keskipiste (`tx + 0.5`). `vis` ja muut kentät ovat kopioita, joten asiakas ei voi muuttaa tilaa niiden kautta. Viesteistä säilytetään 40 viimeisintä. Efekti näytetään, jos se on oma tai sen lähtöpiste (ampuja) näkyy metsäsäännön mukaan. Tuotantopaikat ja kotiasemat tunnetaan alusta asti (omistaja = viimeksi nähty), vihollisen varikot vasta kun ne on nähty. Vastapuoli saa viestin vihollisyksikön tuhoutumisesta tai antautumisesta vain, jos se näkee yksikön.

Vihollisen yksikkö tai auto näkyy, kun sen ruutu on `vis`-taulussa. Jos se on metsäruudussa, lisäksi jonkin oman havainnoijan on oltava enintään 3 ruudun päässä. Omat rakennukset näkyvät aina. Kotiasemien sijainnit tunnetaan aina, ja pelaaja muistaa rakennuksen viimeksi nähdyn omistajan.

## Pelisäännöt (prototyyppi)

- **Kartta:** Kartta luodaan siemenestä. Metsää on noin 30 % (kohinasta, persentiilikynnys). Kartan halki kulkee pohjoisesta etelään pääjoki, ja 50 %:n todennäköisyydellä siihen laskee sivujoki länsi- tai itäreunalta. Kotiasemat sijaitsevat kohdissa x=2 ja x=w-3. Kartalla on 3–5 tuotantopaikkaa: kolme ensimmäistä ovat maatila, ammustehdas ja saha, ja loput arvotaan näistä. Tiet tehdään 4-suuntaisella A*-haulla pienimmän virittävän puun mukaan kotiasemien ja tuotantopaikkojen välille. Kun tie ylittää joen, ruudusta tulee silta. Kuorma-autolla on aina reitti kotiasemalta toiselle.
- **Resurssit:** Ruoka, ammukset ja rakennustarvikkeet (`tarvikkeet`). Tuotanto ja varastot ovat taulukossa alla. Varastokapasiteetti on resurssikohtainen. Neutraali tuotantopaikka ei tuota.

  | Rakennus | Ruoka /s | Ammukset /s | Tarvikkeet /s | Varasto (kutakin) |
  |---|---|---|---|---|
  | Kotiasema | 0.2 | 0.2 | 0.12 | 600 |
  | Maatila | 0.12 | – | – | 120 |
  | Ammustehdas | – | 0.1 | – | 120 |
  | Saha | – | – | 0.1 | 120 |
  | Varikko | – | – | – | 150 |

- **Kiväärijoukkue:** 30 miestä, näkyvyys 7, kantama 5 ja laukaisu 1.5 sekunnin välein. Laukaus tappaa 0.66 × vahvuus (miehet/30) × moraalikerroin (0.4 + 0.6·moraali/100) × 0.6, jos ampuja liikkuu, × kohteen vahinkokerroin (ks. Suojakaava) × satunnaiskerroin 0.8–1.2. Laukaus kuluttaa 0.15 ammusta. Ruokaa kuluu 0.03/s täysvahvuisena (skaalautuu vahvuuden mukaan). Joukkue kantaa enintään 10 ruokaa, 15 ammusta ja 10 tarviketta.
- **Suojakaava:** Jalkaväkikohteen vahinkokerroin on `lerp(COVER[maasto], 0.25, trench[ruutu])`.
  - Jos ampuja on enintään 1.5 ruudun päässä, kerroin on vähintään 0.6 (lähitaistelu haudassa).
  - Jos kohde liikkuu (sillä on polku) ja ruudun `trench < 0.5`, kerroin kerrotaan vielä 2.0:lla (avomaa on tappava).
  - Kuorma-autoon sovelletaan vain maaston kerrointa `COVER[maasto]`.
- **Juoksuhaudat:**
  - Pelaaja suunnittelee ruutuja komennolla `kaivaHauta` (ks. Komennot).
  - Kaivaa oma joukkue, joka ei liiku eikä pakene. Joka askeleella se kaivaa lähintä keskeneräistä omaa suunniteltua ruutua, jonka keskipiste on enintään 2.5 ruudun päässä. Kaivaminen jatkuu myös tulitaistelun aikana.
  - Edistyminen on 0.05/s × (miehet/30), joten täysi joukkue kaivaa yhden ruudun 20 sekunnissa. Useampi joukkue voi kaivaa samaa ruutua.
  - Kaivaminen kuluttaa joukkueen kantamia tarvikkeita 2 ruutua kohden suhteessa edistymiseen. Ilman tarvikkeita ei kaiveta, ja vajaat tarvikkeet riittävät vastaavaan osaan ruudusta.
  - Kun ruutu valmistuu (`trench = 1`), sen suunnitelmabitti poistuu molemmilta pelaajilta.
  - Hauta ei kulu eikä sitä voi täyttää.
- **Täydennys:** Yksikkö ottaa resursseja omasta valmiista rakennuksesta, jonka varastossa niitä on, kun etäisyys on enintään 3 ruutua. Nopeus on 1/s kutakin resurssia (ruoka, ammukset ja tarvikkeet).
- **Moraali:** Lähtöarvo on 80 ja enimmäisarvo 100. Moraali laskee 3.0 jokaista menetettyä miestä kohden ja 0.4/s, kun ruoka on loppu. Kun ruokaa on eikä yksikköön ole osuttu 6 sekuntiin, moraali nousee 0.25/s. Alle 15:n moraalilla yksikkö pakenee lähimmälle omalle rakennukselle eikä tottele, ja se toipuu, kun moraali nousee 40:een. Kun moraali on 0, yksikkö antautuu ja poistuu pelistä. Pakeneva yksikkö ei ammu eikä kaiva.
- **Huoltopula:** Ammuksitta yksikkö ei voi ampua. Ruuatta yksikön moraali laskee, ja lopulta se pakenee tai antautuu (ks. SUUNNITELMA.md kohta 4). Tarvikkeitta ei voi kaivaa eikä rakentaa.
- **Kuorma-auto:** Kestävyys on 3 (laukaus vähentää sitä yhtä paljon kuin se tappaisi miehiä), kapasiteetti 20 ja näkyvyys 4. Reitillä auto toistaa kiertoa: lastaamaan → lastaa → viemassa → purkaa. Lastaus ja purku tapahtuvat nopeudella 10/s. Lastissa `kaikki` auto lastaa tarpeen mukaan (ks. alla). Jos lähde on tyhjä, auto lähtee vajaalla kuormalla odotettuaan 5 sekuntia, ja täysin tyhjänä se odottaa. Reitti, jolle polkua ei löydy, merkitään tilaan `blocked`. Jos reitin päätepiste menetetään, reitti poistetaan. Reitti ottaa käyttöön vapaita omia autoja lähimmästä alkaen, kunnes niitä on `autoja` kappaletta. Jos auton eteen kaivetaan hauta (≥ 0.5, ei tie), auto pysähtyy ennen ruutua ja reitillä oleva auto hakee uuden polun.
- **Taistelu:** Taistelu on automaattista. Yksikkö ampuu lähintä vihollisen yksikköä tai kuorma-autoa, joka on kantamalla ja jonka sen omistaja näkee. Kun miehiä on alle 1 tai autosta kestävyys on loppu, kohde tuhoutuu.
- **Valtaus:** Jalkaväki, joka ei pakene, valtaa rakennuksen ollessaan enintään 2.5 ruudun päässä, kun puolustajia ei ole paikalla. Valtausaika on 10 sekuntia ja kotiasemalla 25 sekuntia. Jos puolustaja on paikalla tai paikalla ei ole ketään, edistyminen hupenee kaksinkertaisella nopeudella. Vallatun rakennuksen varasto siirtyy valtaajalle sotasaaliiksi. Kotiaseman valtaus ratkaisee pelin (`winner`).
- **Varikko:** Varikon saa sijoittaa, kun oma jalkaväki on enintään 6 ruudun päässä, mikään rakennus ei ole 4 ruutua lähempänä eikä ruutu ole joki tai silta. Sijoitus ei vaadi tarvikkeita. Varikko maksaa 30 tarviketta, jotka kulutetaan rakentajien kantamista tarvikkeista rakentamisen edetessä nopeudella 1/s. Rakentajia ovat omat joukkueet, jotka ovat enintään 6 ruudun päässä. Tarvikkeet otetaan rakentajilta yksikkölistan järjestyksessä. Rakennus etenee suhteessa käytettyihin tarvikkeisiin, joten rakennusaika on 30 sekuntia, jos tarvikkeita riittää. Ilman tarvikkeita rakentaminen seisoo.
- **Täydennyspyynnöt:** Joukkoja voi pyytää rajattomasti ja maksutta. Kiväärijoukkue saapuu kotiasemalle 30 sekunnin ja kuorma-auto 25 sekunnin kuluttua. Ylläpito on niiden kulutus.
- **Alkutilanne:** Kotiasemalla on 300 ruokaa, 200 ammusta ja 150 tarviketta. Pelaajalla on 6 kiväärijoukkuetta 8 ruudun päässä kotiasemasta kohti keskustaa (2.5 ruudun välein pohjois–eteläsuunnassa) sekä 3 kuorma-autoa kotiasemalla. Kaikki yksiköt ovat aluksi täysin varustettuja, myös tarvikkeiden osalta. Hautoja ei ole valmiina. Tuotantopaikoilla on aluksi 30 kutakin resurssia.
- **Viestit:** Pelaaja saa viestin näistä: yksikkö tuhoutui, antautui, pakenee tai toipui; auto tuhottiin; rakennus vallattiin tai menetettiin; varikko valmistui; täydennys saapui; reitti poistettiin.
- **Nimet:** Joukkueet numeroidaan pelaajakohtaisesti ("1. joukkue"), samoin autot ("Kuorma-auto 1") ja varikot ("Varikko 1"). Tuotantopaikat saavat kylännimen ("Koivulan maatila", "Rantalan ammustehdas", "Mäkelän saha"). Viestit ovat esim. "3. joukkue pakenee", "Vihollisen joukkue tuhottiin", "Varikko 2 valmistui", "Koivulan maatila vallattiin", "Reitti Lännen kotiasema → Varikko 1 poistettiin".
- **Toteutuksen tarkennukset** (kohdat, joita säännöt eivät määrää):
  - Rakennusten näkyvyys: kotiasema 6, varikko 4 (keskeneräinen puolet), tuotantopaikka 3 ruutua.
  - Pakeneva jalkaväki ei valtaa eikä puolusta. Jos neutraalin rakennuksen luona on molempien jalkaväkeä, edistyminen hupenee.
  - **Lasti `kaikki`:** Kutakin resurssia lastataan enintään sen verran kuin kohdevarastoon mahtuu: `capacity − stock[k] − cargo[k]`. Lisäksi määrää rajaa lähteen varasto. Lastitila jaetaan tasoittaen: kyydissä jo olevan lastin päälle nostetaan matalinta resurssia, kunnes määrät ovat tasan tai tila on käytetty. Jos jotakin resurssia ei tarvita tai lähteessä ei ole sitä, sen osuus käytetään muihin. Kun kaikki resurssit tyhjästä kohteesta tarvitaan, kuorma on kolmasosa kutakin. Auto lähtee, kun lastitila on täynnä tai kohteen tarve on katettu. Jos lähteestä puuttuu tarvittavaa, auto lähtee vajaalla kuormalla 5 s jälkeen. Kohteen tarve lasketaan lastaushetken varastosta.
  - Purettaessa auto jättää kaiken, mikä mahtuu (10/s yhteensä). Jos mitään ei enää mahdu, se lähtee heti lastaamaan, ja ylijäämä jää kyytiin. Ylijäämä vie lastitilaa mutta ei estä seuraavaa kierrosta: auto lastaa vapaaseen tilaan vain tarvittavaa. Keskeneräiselle varikolle auto ei pura, vaan lähtee 5 s odotuksen jälkeen.
  - Yksittäinen lasti (`ruoka`, `ammukset`, `tarvikkeet`) täyttää koko lastitilan kohteen tarpeesta riippumatta.
  - Auto lastaa ja purkaa, kun se on enintään 3 ruudun päässä rakennuksesta, ja vain valmiissa rakennuksessa. Estynyttä polkua yritetään uudelleen 3 s välein.
  - Pakeneva yksikkö hakeutuu lähimmälle omalle rakennukselle ja yrittää uudelleen 3 s välein, jos polkua ei ole.
  - Kotiaseman valtauksen jälkeen `step` vain kasvattaa aikaa.
  - Reitinhaku käyttää pelitilan hintatauluja (`state.moveCost`), joita kaivaminen päivittää ruutu kerrallaan. Jalkaväen A* suosii siksi valmiita hautoja (0.7 vs. pellon 0.55). Liikkeen nopeus luetaan samasta taulusta.

### Tasapaino (mitattu 2026-12-12)

**Talous** (`sim` ilman taistelua, varikko 31 ruudun päässä, 3 autoa reitillä `kaikki`, 30 min):
- Kotiasema yksin ylläpitää noin 7 joukkuetta (0.2 / 0.03). 6 joukkueella ruokaa jää yli, 8 joukkueella varasto hupenee hitaasti.
- 11 joukkueella ilman maatilaa kotiaseman ruoka loppuu noin 20 minuutissa.
- Kun maatila on vallattu ja sillä on oma ruokareitti (0.32/s), 11–12 joukkuetta pysyy juuri ja juuri tasapainossa. Kotiaseman ruokavarasto laskee 30 minuutissa 300:sta 115:een (11 joukkuetta) tai 59:ään (12 joukkuetta).
- 14 joukkueella ja yhdellä maatilalla varasto hupenee. 16 joukkueella ilman maatilaa joukkueet näkevät nälkää noin 20 minuutissa, ja 30 minuutissa 6 joukkuetta on antautunut.
- Yksi auto ei riitä 11 joukkueelle 31 ruudun päässä: alussa joukkueet näkevät nälkää, vaikka kotiasemalla on ruokaa, ja yksi joukkue antautuu.
- Ammuksia kuluu tulitaistelussa 0.1/s joukkuetta kohden, joten kotiaseman tuotanto riittää noin kahden joukkueen jatkuvaan tuleen. Kantamus riittää 150 sekunnin tuleen.
- Yksi hautaruutu maksaa 2 tarviketta. Kotiaseman tarviketuotanto riittää yhteen ruutuun 17 sekunnissa.

**Hautataistelu** (pelto, kolme puolustajaa valmiissa haudassa 2 ruudun välein, hyökkääjät lähtevät 11 ruudun päästä, 40 siementä, enintään 300 s):

| Tilanne | Hyökkäys onnistui | Tappiot, hyökkääjä / puolustaja (ka. miehiä) |
|---|---|---|
| 4 vs 3 haudassa, ryhmänä keskelle | 0/40 (kaikki torjuttiin) | 100 / 29 |
| 4 vs 3 haudassa, jokaiseen asemaan erikseen | 0/40 (linja pysyi, ammukset loppuivat molemmilta) | 61 / 59 |
| 4 vs 3 haudassa, tulitaistelu avomaalta 4 ruudun päästä | 0/40 | 50 / 3 |
| 4 vs 3 ilman hautaa, ryhmänä | 40/40 | 76 / 81 |
| 4 vs 3 ilman hautaa, erikseen | 40/40 | 69 / 80 |
| 6 vs 3 haudassa (2:1) | 40/40 | 46 / 73 |
| 9 vs 3 haudassa (3:1) | 40/40 | 37–48 / 79 |
| 4 vs 3 haudassa, puolustajilla ei ammuksia | 40/40 | 0 / 75–78 |
| 4 vs 3 haudassa, puolustajilla 2 ammusta | 40/40 | 33 / 80 |

## Asiakkaan rakenne (`src/client/`)

- `session.js` – `LocalSession`: pitää tilan, ajaa askeleita kiinteällä aika-askeleella (nopeus 1×/2×/4× ja tauko), vaihtaa aktiivisen pelaajan ja välittää komennot `applyCommand(state, activePlayer, cmd)`. Rajapinta on `{ map, activePlayer, paused, speed, revealAll, update(realDt), view(), send(cmd), switchPlayer() }`. Verkkoversiossa tilalle tulee `NetSession`, jolla on sama rajapinta.
- `main.js` – Käynnistää pelin. Siemen tulee URL-parametrista `?siemen=123` tai satunnaisesti.
- Phaser-scene piirtää näkymän: maasto leivotaan kerran tekstuuriksi, ja rakennukset, reitit, yksiköt, efektit ja sumu piirretään joka ruudunpäivityksellä. Pikkusotilastyylissä joukkue on joukko pieniä sotilaita, auto on suunnattu pieni ajoneuvo ja rakennukset ovat ylhäältä kuvattuja taloja.
- Haudat piirretään näkymän kentistä `trench` ja `plan` pikkusotilastyyliin: kaivettu maa on tummaa, ampumapengerrykset ovat sakaroina ja hiekkasäkit ovat reunoilla. Viereiset hautaruudut yhdistetään toisiinsa. Kesken oleva hauta on matalampi ja vaaleampi, ja suunniteltu hauta näkyy omana katkoviivana. Haudassa olevat sotilaat (`inTrench`) piirretään kyyryyn ja osittain piiloon.
- HUD on DOM-kerros kanvaasin päällä. Napit käsitellään delegoidusti `pointerdown`-tapahtumalla, ja HTML rakennetaan uudelleen vain, jos se on muuttunut. HUD näyttää kolme resurssia, lastinvalitsin kiertää neljä vaihtoehtoa ja yksikköpaneelissa näkyvät tarvikkeet.

### Ohjaimet

| Toiminto | Ohjain |
|---|---|
| Valitse | Vasen klikkaus tai laatikkovalinta (omat yksiköt) |
| Liiku | Oikea klikkaus |
| Vieritä | WASD, nuolet, ruudun reuna tai keskinapilla vetäminen |
| Zoomaa | Rulla |
| Vaihda pelaajaa (hotseat) | Tab |
| Tauko | P |
| Nopeus | 1, 2, 3 (= 1×, 2×, 4×) |
| Rakenna varikko | B |
| Kaivutila: vasen veto = hautaviiva (esikatselu `trenchLine`), oikea veto = peruutusviiva, Esc poistuu | T |
| Pyydä kiväärijoukkue | J |
| Pyydä kuorma-auto | K |
| Uusi reitti valitusta rakennuksesta | R ja sitten klikkaus kohteeseen |
| Peru tila tai valinta | Esc |
| Sumu pois testausta varten | F |
| Ohje | H |

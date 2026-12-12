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

## Muutos 2: asemasota (2026-12-12) – kumoaa ristiriitaiset kohdat alempana

Käyttäjä tarkensi, että peli on juoksuhautasotaa eikä vapaata rynnistystä vihollista päin. Tämä osio on sitova. Toteuttajat päivittävät alempana olevat osiot vastaamaan sitä, ja nykyinen koodi muutetaan, ei kirjoiteta alusta.

**Kartta:** `MAP_W = 120`, `MAP_H = 64`. Kartalla on 3–5 tuotantopaikkaa, ja jokaista tyyppiä (`maatila`, `tehdas`, `saha`) on vähintään yksi. Muuten kartan luonti toimii kuten ennen.

**Kolmas resurssi: rakennustarvikkeet** (avain `tarvikkeet`, nimi "Rakennustarvikkeet").
- `RESOURCES.keys = ['ruoka', 'ammukset', 'tarvikkeet']`.
- Kotiasema tuottaa tarvikkeita, ja uusi tuotantopaikkatyyppi `saha` ("Mäkelän saha") tuottaa vain niitä.
- Lastivaihtoehdot ovat `CARGO = ['kaikki', 'ruoka', 'ammukset', 'tarvikkeet']`. `kaikki` korvaa vaihtoehdon `molemmat`, ja auto lastaa siinä kolmasosan kutakin.
- Kaikkien varastojen `stock` ja autojen `cargo` sisältävät kolme avainta.

**Yksikkö on kiväärijoukkue** (tyyppi on edelleen `kind: 'jalkavaki'`, nimi "1. joukkue", vihollisen "Vihollisen joukkue").
- Joukkueessa on 30 miestä.
- Täysvahvuisen joukkueen laukaus tappaa noin 0.66 miestä (sama suhde vahvuuteen kuin ennen).
- Ampuminen kuluttaa 0.15 ammusta laukaukselta ja ruokaa kuluu 0.03/s.
- Joukkue kantaa enintään 10 ruokaa, 15 ammusta ja 10 tarviketta.
- Moraali laskee 3.0 jokaista menetettyä miestä kohden.
- Täydennys varikolta tapahtuu nopeudella 1/s kutakin resurssia.
- Kantama on 5 ja näkyvyys 7.
- Automaattinen kaivautuminen (`entrenched`) poistetaan, ja sen tilalle tulevat juoksuhaudat.

**Juoksuhaudat**
- Simulaation tilassa on `trench: Float32Array(w*h)`, jonka arvo on kaivuun edistyminen 0..1. Haudat eivät ole kenenkään omia: suojan saa jokainen, joka on haudassa.
- `plan[p]: Uint8Array(w*h)` sisältää pelaajan suunnittelemat ruudut.
- Komento `{ t: 'kaivaHauta', x1, y1, x2, y2 }` merkitsee suunnitelluiksi ruudut, jotka ovat 4-suuntaisesti yhtenäisellä viivalla pisteiden `floor`-ruutujen välillä.
  - Viivan pituus on enintään 30 ruutua.
  - Joki- ja siltaruudut sekä valmiit hautaruudut ohitetaan.
- Komento `{ t: 'peruHauta', x1, y1, x2, y2 }` poistaa pelaajan omat suunnitelmat samalta viivalta. Jo kaivettu osa jää paikalleen.
- `index.js` vie myös funktion `trenchLine(x1, y1, x2, y2) → [{x, y}...]`, jotta asiakas voi näyttää esikatselun täsmälleen samoista ruuduista.
- **Kaivaminen:**
  - Kaivaa oma joukkue, joka ei liiku eikä pakene. Se kaivaa lähintä keskeneräistä omaa suunniteltua ruutua, joka on enintään 2.5 ruudun päässä.
  - Edistyminen on +0.05/s × (miehet/30), joten täysi joukkue kaivaa yhden ruudun 20 sekunnissa.
  - Kaivaminen kuluttaa joukkueen kantamia tarvikkeita 2 ruutua kohden suhteessa edistymiseen. Ilman tarvikkeita ei voi kaivaa.
  - Kun ruutu valmistuu, sen suunnitelmabitti poistuu.
- **Suoja:** Kohteen vahinkokerroin = `lerp(COVER[maasto], 0.25, trench[ruutu])`.
  - Jos ampuja on enintään 1.5 ruudun päässä, kerroin on vähintään 0.6, koska kyse on lähitaistelusta haudassa.
  - Jos kohde liikkuu ja `trench < 0.5`, kerroin kerrotaan vielä 2.0:lla, koska avomaa on tappava.
- **Liikkuminen:**
  - Jalkaväki liikkuu valmiissa haudassa (≥ 1) nopeudella 0.7.
  - Kuorma-auto ei pääse hautaruutuun, jonka arvo on ≥ 0.5, paitsi jos ruutu on tie.
  - A* ottaa hautakerroksen huomioon.
- `getView` lisää näkymään:
  - `trench: Uint8Array(w*h)`, jossa on pelaajan viimeksi näkemä kaivuutilanne arvoina 0–255. Tieto päivittyy `vis`-ruuduissa, ja kartta muistetaan sumun alla.
  - `plan: Uint8Array(w*h)`, jossa on vain pelaajan omat suunnitelmat.
- Yksikön näkymäkenttä `entrenched` korvataan kentällä `inTrench`, joka on tosi, kun ruudun `trench` on ≥ 0.5. Kenttä näytetään myös vihollisen yksiköistä, koska se näkyy ulospäin.

**Varikko maksaa** 30 tarviketta.
- Tarvikkeet kulutetaan rakentajien kantamista tarvikkeista rakentamisen edetessä 1/s.
- Rakentajia ovat omat joukkueet, jotka ovat enintään 6 ruudun päässä.
- Rakennusaika on 30 sekuntia.

**Alkutilanne ja täydennys:**
- Kummallakin pelaajalla on 6 joukkuetta ja 3 kuorma-autoa. Joukkueet ovat täysin varustettuja, myös tarvikkeiden osalta.
- Hautoja ei ole valmiina.
- Kotiaseman varastossa on 300 ruokaa, 200 ammusta ja 150 tarviketta.
- Joukkue saapuu täydennyksenä 30 sekunnissa ja kuorma-auto 25 sekunnissa.
- Taloutta säädetään mittakaavaan niin, että 10–12 joukkueen ylläpito on tiukkaa ja huolto ratkaisee. Lopulliset tuotantoarvot kirjataan tähän.

**Asiakas:**
- T on kaivutila. Siinä vasemmalla vedetään hautaviiva (esikatselu `trenchLine`-funktiolla) ja oikealla vedetään peruutusviiva. Esc poistuu tilasta.
- Haudat piirretään pikkusotilastyyliin: kaivettu maa on tummaa, ampumapengerrykset ovat sakaroina ja hiekkasäkit ovat reunoilla. Viereiset hautaruudut yhdistetään toisiinsa. Kesken oleva hauta on matalampi ja vaaleampi, ja suunniteltu hauta näkyy omana katkoviivana.
- Haudassa olevat sotilaat piirretään kyyryyn ja osittain piiloon.
- HUD näyttää kolme resurssia, lastinvalitsin kiertää neljä vaihtoehtoa ja yksikköpaneelissa näkyvät tarvikkeet.

## Koordinaatit

- Simulaatio käyttää **ruutukoordinaatteja** liukulukuina. Ruudun (tx, ty) keskipiste on (tx+0.5, ty+0.5).
- Kartta on `MAP_W = 160` × `MAP_H = 96` ruutua. Asiakas piirtää yhden ruudun `TILE = 16` pikselin kokoisena (vakio on asiakkaan, ei simulaation).
- Ruudun indeksi lasketaan kaavalla `i = ty * w + tx`.

## Maasto (`T`)

`PELTO 0, METSA 1, JOKI 2, TIE 3, SILTA 4`. `map.terrain` on `Uint8Array(w*h)`.

| | Pelto | Metsä | Joki | Tie | Silta |
|---|---|---|---|---|---|
| Jalkaväki (ruutua/s) | 0.55 | 0.35 | 0.12 (kahlaa) | 0.75 | 0.75 |
| Kuorma-auto (ruutua/s) | 1.0 | 0.25 | ei pääse | 3.0 | 3.0 |
| Otetun vahingon kerroin | 1.0 | 0.6 | 1.4 | 1.1 | 1.2 |

## Simulaation julkinen rajapinta (`src/sim/index.js`)

```js
export { MAP_W, MAP_H, TICK, T, TERRAIN_NAMES, PLAYER_NAMES, INFANTRY, TRUCK, STRUCT, REINFORCE, CARGO, CARGO_NAMES, RESOURCES } from './config.js';
export function createGame(seed: number): State
export function step(state: State, dt: number): void            // dt on aina TICK, ja kutsuja hoitaa kertymän
export function applyCommand(state: State, player: 0|1, cmd: Command): { ok: boolean, error?: string }
export function getView(state: State, player: 0|1, opts?: { revealAll?: boolean }): View
export function canBuildDepot(state: State, player: 0|1, x: number, y: number): { ok: boolean, error?: string }  // asiakas käyttää sijoitusesikatseluun
```

#### Vakioiden muoto (`src/sim/config.js`, toteutettu)

```js
TICK = 0.1                                   // s; step(state, TICK)
T = { PELTO: 0, METSA: 1, JOKI: 2, TIE: 3, SILTA: 4 }
TERRAIN_NAMES = ['Pelto', 'Metsä', 'Joki', 'Tie', 'Silta']
PLAYER_NAMES = ['Länsi', 'Itä']              // kotiasemat: 'Lännen kotiasema', 'Idän kotiasema'
INFANTRY = { name: 'Kiväärikomppania', men: 100, sight: 7, range: 5, fireInterval: 1.5, killsPerShot: 2.2,
             ammoPerShot: 0.5, foodPerSec: 0.1, maxFood: 30, maxAmmo: 40, entrenchTime: 15,
             speed: [0.55, 0.35, 0.12, 0.75, 0.75],   // indeksinä T-arvo
             moraleStart: 80, moraleMax: 100, routMorale: 15, recoverMorale: 40,
             resupplyRange: 3, resupplyRate: 3, captureRange: 2.5, ... }
TRUCK = { name: 'Kuorma-auto', hp: 8, capacity: 40, sight: 4, speed: [1.0, 0.25, 0, 3.0, 3.0], loadRate: 10, partialWait: 5, ... }
STRUCT = { kotiasema: { name, capacity: 2000, prod: { ruoka: 1.2, ammukset: 0.9 }, captureTime: 25, sight: 6 },
           varikko:   { name, capacity: 400,  prod: { ruoka: 0, ammukset: 0 },     captureTime: 10, sight: 4, buildTime: 30 },
           maatila:   { name, capacity: 200,  prod: { ruoka: 0.5, ammukset: 0 },   captureTime: 10, sight: 3 },
           tehdas:    { name, capacity: 200,  prod: { ruoka: 0, ammukset: 0.35 },  captureTime: 10, sight: 3 } }
REINFORCE = { jalkavaki: 40, kuormaauto: 25 }   // saapumisviive s
CARGO = ['molemmat', 'ruoka', 'ammukset']
CARGO_NAMES = { molemmat: 'Ruoka ja ammukset', ruoka: 'Ruoka', ammukset: 'Ammukset' }
RESOURCES = { keys: ['ruoka', 'ammukset'], names: { ruoka: 'Ruoka', ammukset: 'Ammukset' } }
```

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
{ t: 'uusiReitti', mista: structId, minne: structId, lasti: 'molemmat'|'ruoka'|'ammukset' }   // aluksi 1 auto
{ t: 'muutaReitti', reitti: routeId, lasti?: ..., autoja?: number }                            // autoja 0–20
{ t: 'poistaReitti', reitti: routeId }
```

Tarkennukset (toteutus):
- `liiku` ja `pysahdy`: jos `ids` sisältää vastapuolen yksikön tai auton, koko komento hylätään. Tuntemattomat tunnisteet (esim. juuri tuhoutuneet) ohitetaan.
- Kun auto irrotetaan reitiltä komennolla `liiku` tai `pysahdy`, reitin `autoja` pienenee yhdellä, jottei reitti heti ota vapautunutta autoa takaisin.
- `rakennaVarikko`: varikko sijoitetaan ruudun `(floor(x), floor(y))` keskelle. Varikot numeroidaan pelaajakohtaisesti: "Varikko 1", "Varikko 2" …
- Pelin päätyttyä (`winner !== null`) kaikki komennot hylätään.

### Näkymä `View` (mitä pelaaja saa tietää)

```js
{
  time, me, winner,                      // winner: null | 0 | 1
  vis: Uint8Array(w*h),                  // 1 = näkyy nyt
  units: [{ id, kind: 'jalkavaki', owner, name, x, y, men, heading,   // name: omille "1. komppania", vihollisille "Vihollisen komppania"
            // vain omille:
            morale, food, ammo, state, entrenched, firing }],
            // state: 'valmiina'|'liikkuu'|'taistelee'|'pakenee'; firing = ampui viimeisen 0.5 s aikana
  trucks: [{ id, owner, name, x, y, heading, hp,              // name: omille "Kuorma-auto 1", vihollisille "Vihollisen kuorma-auto"
             // vain omille:
             cargo: { ruoka, ammukset }, route, phase }],
             // phase: 'vapaa'|'lastaamaan'|'lastaa'|'viemassa'|'purkaa'
  structures: [{ id, type, name, x, y, owner,          // type: 'kotiasema'|'varikko'|'maatila'|'tehdas'; owner null = neutraali
                 visible,                               // false = viimeisin tieto sumun alta (owner = viimeksi nähty)
                 built,                                 // 0..1, 1 = valmis
                 capture,                               // null | { by, progress 0..1 }  (vain jos visible)
                 // vain omille:
                 stock: { ruoka, ammukset }, capacity }],
  routes: [{ id, mista, minne, lasti, autoja, kaytossa, blocked }],   // vain omat
  queue: [{ id, tyyppi, eta }],                                         // vain omat täydennykset, eta = saapumisaika
  effects: [{ id, time, type: 'laukaus'|'rajahdys', x1, y1, x2, y2, owner }],   // vain näkyvät, viimeisen 1 s ajalta
  messages: [{ n, time, text }],                                        // omat viestit, n kasvaa monotonisesti
}
```

Toteutuksen tarkennukset: `men` pyöristetään ylöspäin kokonaisluvuksi. Rakennusten `x, y` on ruudun keskipiste (`tx + 0.5`). `vis` ja muut kentät ovat kopioita, joten asiakas ei voi muuttaa tilaa niiden kautta. Viesteistä säilytetään 40 viimeisintä. Efekti näytetään, jos se on oma tai sen lähtöpiste (ampuja) näkyy metsäsäännön mukaan. Tuotantopaikat ja kotiasemat tunnetaan alusta asti (omistaja = viimeksi nähty), vihollisen varikot vasta kun ne on nähty. Vastapuoli saa viestin vihollisyksikön tuhoutumisesta tai antautumisesta vain, jos se näkee yksikön.

Vihollisen yksikkö tai auto näkyy, kun sen ruutu on `vis`-taulussa. Jos se on metsäruudussa, lisäksi jonkin oman havainnoijan on oltava enintään 3 ruudun päässä. Omat rakennukset näkyvät aina. Kotiasemien sijainnit tunnetaan aina, ja pelaaja muistaa rakennuksen viimeksi nähdyn omistajan.

## Pelisäännöt (prototyyppi)

- **Kartta:** Kartta luodaan siemenestä. Metsää on noin 30 % (kohinasta, persentiilikynnys). Kartan halki kulkee pohjoisesta etelään pääjoki, ja 50 %:n todennäköisyydellä siihen laskee sivujoki länsi- tai itäreunalta. Kotiasemat sijaitsevat kohdissa x=2 ja x=w-3. Kartalla on 4–6 tuotantopaikkaa (maatiloja ja ammustehtaita) ja vähintään yksi kumpaakin tyyppiä. Tiet tehdään 4-suuntaisella A*-haulla pienimmän virittävän puun mukaan kotiasemien ja tuotantopaikkojen välille. Kun tie ylittää joen, ruudusta tulee silta. Kuorma-autolla on aina reitti kotiasemalta toiselle.
- **Resurssit:** Ruoka ja ammukset. Kotiasema tuottaa ruokaa 1.2/s ja ammuksia 0.9/s, ja sen varastoon mahtuu 2000. Maatila tuottaa ruokaa 0.5/s ja tehdas ammuksia 0.35/s, ja kummankin varastoon mahtuu 200. Neutraali tuotantopaikka ei tuota. Varikon varastoon mahtuu 400.
- **Kiväärikomppania:** 100 miestä, näkyvyys 7, kantama 5 ja laukaisu 1.5 sekunnin välein. Laukaus tappaa noin 2.2 × vahvuus × moraalikerroin (0.4 + 0.6·moraali/100) × 0.6, jos ampuja liikkuu, × kohteen maastokerroin × 0.6, jos kohde on kaivautunut, × satunnaiskerroin 0.8–1.2. Laukaus kuluttaa 0.5 ammusta. Ruokaa kuluu 0.1/s täysvahvuisena. Yksikkö kantaa enintään 30 ruokaa ja 40 ammusta. Kun yksikkö on ollut paikallaan 15 sekuntia, se on kaivautunut.
- **Täydennys:** Yksikkö ottaa resursseja omasta valmiista rakennuksesta, jonka varastossa niitä on, kun etäisyys on enintään 3 ruutua. Nopeus on 3/s kumpaakin resurssia.
- **Moraali:** Lähtöarvo on 80 ja enimmäisarvo 100. Moraali laskee 0.9 jokaista menetettyä miestä kohden ja 0.4/s, kun ruoka on loppu. Kun ruokaa on eikä yksikköön ole osuttu 6 sekuntiin, moraali nousee 0.25/s. Alle 15:n moraalilla yksikkö pakenee lähimmälle omalle rakennukselle eikä tottele, ja se toipuu, kun moraali nousee 40:een. Kun moraali on 0, yksikkö antautuu ja poistuu pelistä. Pakeneva yksikkö ei ammu.
- **Huoltopula:** Ammuksitta yksikkö ei voi ampua. Ruuatta yksikön moraali laskee, ja lopulta se pakenee tai antautuu (ks. SUUNNITELMA.md kohta 4).
- **Kuorma-auto:** Kestävyys on 8 (laukaus vähentää sitä yhtä paljon kuin se tappaisi miehiä), kapasiteetti 40 ja näkyvyys 4. Reitillä auto toistaa kiertoa: lastaamaan → lastaa → viemassa → purkaa. Lastaus ja purku tapahtuvat nopeudella 10/s. Lasti `molemmat` jaetaan puoliksi. Jos lähde on tyhjä, auto lähtee vajaalla kuormalla odotettuaan 5 sekuntia, ja täysin tyhjänä se odottaa. Reitti, jolle polkua ei löydy, merkitään tilaan `blocked`. Jos reitin päätepiste menetetään, reitti poistetaan. Reitti ottaa käyttöön vapaita omia autoja lähimmästä alkaen, kunnes niitä on `autoja` kappaletta.
- **Taistelu:** Taistelu on automaattista. Yksikkö ampuu lähintä vihollisen yksikköä tai kuorma-autoa, joka on kantamalla ja jonka sen omistaja näkee. Kun miehiä on alle 1 tai autosta kestävyys on loppu, kohde tuhoutuu.
- **Valtaus:** Jalkaväki, joka ei pakene, valtaa rakennuksen ollessaan enintään 2.5 ruudun päässä, kun puolustajia ei ole paikalla. Valtausaika on 10 sekuntia ja kotiasemalla 25 sekuntia. Jos puolustaja on paikalla tai paikalla ei ole ketään, edistyminen hupenee kaksinkertaisella nopeudella. Vallatun rakennuksen varasto siirtyy valtaajalle sotasaaliiksi. Kotiaseman valtaus ratkaisee pelin (`winner`).
- **Varikko:** Varikon saa rakentaa, kun oma jalkaväki on enintään 6 ruudun päässä, mikään rakennus ei ole 4 ruutua lähempänä eikä ruutu ole joki tai silta. Rakentaminen kestää 30 sekuntia, ja se etenee vain, kun oma jalkaväki on enintään 6 ruudun päässä. Prototyypissä rakentaminen ei vielä maksa mitään, koska rakennustarvikkeita ei ole.
- **Täydennyspyynnöt:** Joukkoja voi pyytää rajattomasti ja maksutta. Kiväärikomppania saapuu kotiasemalle 40 sekunnin ja kuorma-auto 25 sekunnin kuluttua. Ylläpito on niiden kulutus.
- **Alkutilanne:** Kotiasemalla on 300 ruokaa ja 200 ammusta. Pelaajalla on 4 kiväärikomppaniaa noin 8 ruudun päässä kotiasemasta kohti keskustaa sekä 3 kuorma-autoa kotiasemalla. Kaikki yksiköt ovat aluksi täysin varustettuja. Tuotantopaikoilla on aluksi 40 kumpaakin resurssia.
- **Viestit:** Pelaaja saa viestin näistä: yksikkö tuhoutui, antautui, pakenee tai toipui; auto tuhottiin; rakennus vallattiin tai menetettiin; varikko valmistui; täydennys saapui; reitti poistettiin.
- **Nimet:** Komppaniat numeroidaan pelaajakohtaisesti ("1. komppania"), samoin autot ("Kuorma-auto 1") ja varikot ("Varikko 1"). Tuotantopaikat saavat kylännimen ("Koivulan maatila", "Rantalan ammustehdas"). Viestit ovat esim. "3. komppania pakenee", "Varikko 2 valmistui", "Koivulan maatila vallattiin", "Reitti Lännen kotiasema → Varikko 1 poistettiin".
- **Toteutuksen tarkennukset** (kohdat, joita säännöt eivät määrää):
  - Rakennusten näkyvyys: kotiasema 6, varikko 4 (keskeneräinen puolet), tuotantopaikka 3 ruutua.
  - Pakeneva jalkaväki ei valtaa eikä puolusta. Jos neutraalin rakennuksen luona on molempien jalkaväkeä, edistyminen hupenee.
  - Lasti `molemmat` lastataan 5/s kumpaakin. Jos kohteen varasto on täynnä, auto odottaa 5 s ja palaa lastaamaan loput kyydissä.
  - Auto lastaa ja purkaa, kun se on enintään 3 ruudun päässä rakennuksesta, ja vain valmiissa rakennuksessa. Estynyttä polkua yritetään uudelleen 3 s välein.
  - Pakeneva yksikkö hakeutuu lähimmälle omalle rakennukselle ja yrittää uudelleen 3 s välein, jos polkua ei ole.
  - Kotiaseman valtauksen jälkeen `step` vain kasvattaa aikaa.

## Asiakkaan rakenne (`src/client/`)

- `session.js` – `LocalSession`: pitää tilan, ajaa askeleita kiinteällä aika-askeleella (nopeus 1×/2×/4× ja tauko), vaihtaa aktiivisen pelaajan ja välittää komennot `applyCommand(state, activePlayer, cmd)`. Rajapinta on `{ map, activePlayer, paused, speed, revealAll, update(realDt), view(), send(cmd), switchPlayer() }`. Verkkoversiossa tilalle tulee `NetSession`, jolla on sama rajapinta.
- `main.js` – Käynnistää pelin. Siemen tulee URL-parametrista `?siemen=123` tai satunnaisesti.
- Phaser-scene piirtää näkymän: maasto leivotaan kerran tekstuuriksi, ja rakennukset, reitit, yksiköt, efektit ja sumu piirretään joka ruudunpäivityksellä. Pikkusotilastyylissä komppania on joukko pieniä sotilaita, auto on suunnattu pieni ajoneuvo ja rakennukset ovat ylhäältä kuvattuja taloja.
- HUD on DOM-kerros kanvaasin päällä. Napit käsitellään delegoidusti `pointerdown`-tapahtumalla, ja HTML rakennetaan uudelleen vain, jos se on muuttunut.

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
| Pyydä kiväärikomppania | J |
| Pyydä kuorma-auto | K |
| Uusi reitti valitusta rakennuksesta | R ja sitten klikkaus kohteeseen |
| Peru tila tai valinta | Esc |
| Sumu pois testausta varten | F |
| Ohje | H |

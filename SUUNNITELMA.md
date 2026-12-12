# Huoltolinja – pelisuunnitelma

*Työnimi. Selaimessa toimiva reaaliaikainen sotastrategiapeli, jossa painotetaan logistiikkaa.*

---

## 1. Peli lyhyesti

Pelaaja on **yksi rintamalohkon komentaja** maailmansotien aikakaudella. Hän johtaa omalla lohkollaan sekä **taisteluja** että **huoltoa**. Kaksi pelaajaa johtaa vastakkaisia puolia samalla lohkolla verkon yli.

Sota ratkeaa ennen kaikkea huollolla. Hyvin huollettu rintama kestää ja etenee. Rintama, jonka huolto katkeaa, romahtaa nopeasti.

---

## 2. Päätetyt asiat

| Aihe | Päätös |
|---|---|
| **Aikakausi** | Maailmansodat |
| **Ajankulku** | Reaaliaikainen |
| **Pelaajat** | Kaksinpeli verkossa, vastakkaiset puolet samalla rintamalohkolla |
| **Pelaajan rooli** | Lohkon komentaja, joka hoitaa sekä taistelut että huollon |
| **Päätösvalta** | Pelaaja päättää kaikesta itse, ylempää esikuntaa ei ole |
| **Pelin kesto** | 30–60 minuuttia |
| **Joukot** | Noin 10–20 kiväärijoukkuetta (noin 30 miestä kussakin) |
| **Taistelutyyli** | Asemasota: pelaaja kaivattaa juoksuhautoja ja taistelee niistä. Liikkuminen on vapaata, mutta avomaalla, varsinkin liikkeessä, joukot ovat erittäin haavoittuvia. |
| **Moraali** | Kyllä. Kokemusta ei ole. |
| **Taistelu** | Automaattinen, mutta pelaaja ohjaa sijoittelua ja käskyjä ja käyttää erikoiskykyjä |
| **Täydennys** | Joukkoja voi pyytää rajattomasti, mutta ne saapuvat viiveellä ja niiden ylläpito kuluttaa resursseja |
| **Huoltopula** | Ankara (ks. kohta 4) |
| **Resurssit** | Ruoka, ammukset, polttoaine ja rakennustarvikkeet |
| **Resurssien lähteet** | Kotimaan rautatieasema kartan reunalla sekä vallattavat tuotantopaikat |
| **Huolto kartalla** | Konkreettinen: autot ja junat ajavat kartalla, ja ne voi tuhota |
| **Kuljetusten ohjaus** | Pelaaja luo reittejä (esim. varikko A → rintama B), joita kuljetukset ajavat automaattisesti |
| **Rakentaminen** | Juoksuhaudat piirretään hiirellä, ja lähellä olevat omat sotilaat kaivavat ne rakennustarvikkeilla. Lisäksi tiet, rautatiet, sillat, varikot, juoksuhaudat, piikkilankaesteet, kenttäsairaalat ja lentokentät |
| **Häirintä** | Tykistö, lentokoneet, sabotaasi, tiedustelu, siltojen räjäytys ja miinat |
| **Ilmavoimat** | Lentokentältä tilataan tehtäviä (pommitus, tiedustelu, saattueisku), ja koneet lentävät ja palaavat itse |
| **Sotasaalis** | Kyllä. Vallatun varikon tai saattueen tavarat saa omaan käyttöön. |
| **Kartta** | Satunnaisesti luotu, 120 × 64 ruutua (vieritettävä) |
| **Reiluus** | Karttaa ei tasapainoteta eikä epäreiluutta hyvitetä: pelaajan on sopeuduttava |
| **Maasto ja sää** | Maasto, sää ja vuorokaudenaika vaikuttavat liikkumiseen, taisteluun ja huoltoon |
| **Näkyvyys** | Sodan sumu |
| **Grafiikka** | Ylhäältä päin kuvattu pikkusotilastyyli |
| **Voitto** | Ensisijaisesti vastustajan rintaman romahtaminen ja läpimurto sen takalinjoille |

---

## 3. Ydinsilmukka

1. **Resurssit saapuvat** kotiasemalle ja vallatuista tuotantopaikoista.
2. **Kuljetukset** vievät niitä reittejä pitkin varikoille ja edelleen rintamalle.
3. **Joukot kuluttavat** resursseja jatkuvasti, ja taistelu kuluttaa niitä eniten.
4. **Vastustaja häiritsee** huoltoa, ja pelaaja häiritsee vastustajan huoltoa.
5. **Rintama liikkuu** sen mukaan, kumman huolto ja taktiikka toimii paremmin.

### Keskeiset jännitteet
- **Etäisyyden hinta:** Mitä pidemmälle edetään, sitä pidempi ja haavoittuvampi huoltolinja on.
- **Armeijan koko vastaan ylläpito:** Lisää joukkoja saa aina, mutta jokainen sotilas on ruokittava ja varustettava.
- **Pullonkaulat:** Silloilla, risteyksillä ja rautateillä on rajallinen kapasiteetti, ja niiden menetys voi ratkaista pelin.
- **Sopeutuminen:** Satunnainen kartta, sää ja vuorokaudenaika pakottavat muuttamaan suunnitelmia.

---

## 4. Huoltopulan vaikutukset (ankara malli)

| Puute | Vaikutus |
|---|---|
| Ammukset loppuvat | Yksikkö ei voi ampua |
| Ruoka loppuu | Moraali laskee, ja lopulta yksikkö antautuu tai pakenee |
| Polttoaine loppuu | Panssarit, autot ja lentokoneet pysähtyvät paikoilleen |
| Rakennustarvikkeet loppuvat | Rakentaminen ja korjaaminen pysähtyy |

---

## 5. Resurssit

| Resurssi | Käyttö |
|---|---|
| **Ruoka** | Jokainen sotilas ja hevonen kuluttaa sitä. Pitää moraalin yllä. |
| **Ammukset** | Kaikki ampuminen. Tykistö kuluttaa eniten. |
| **Polttoaine** | Panssarit, kuorma-autot ja lentokoneet |
| **Rakennustarvikkeet** | Tiet, rautatiet, sillat, varikot, linnoitteet ja korjaukset |

---

## 6. Yksiköt – EHDOTUS (ei vielä hyväksytty)

**Jalkaväki**
- Kiväärikomppania: perusyksikkö, joka pitää ja valtaa maastoa
- Konekiväärikomppania: vahva puolustuksessa, kuluttaa paljon ammuksia
- Kranaatinheitinkomppania: lyhyen kantaman epäsuora tuli
- Panssarintorjuntakomppania: pysäyttää panssarit
- Pioneerikomppania: rakentaa, korjaa, raivaa ja asettaa miinoja ja räjäyttää siltoja
- Jääkäri- tai sissiosasto: liikkuu huomaamatta ja tekee sabotaasia vihollisen takalinjoilla
- Tiedusteluosasto: näkee kauas ja paljastaa vihollisen sodan sumun alta

**Panssarit ja ajoneuvot**
- Panssariautot: nopeita tiedustelijoita
- Kevyet panssarit: nopeita ja halpoja
- Raskaat panssarit: vahvoja, mutta kuluttavat valtavasti polttoainetta

**Tykistö**
- Kenttätykistö: pitkän kantaman tuli
- Raskas tykistö: tuhoaa linnoitteita ja siltoja, mutta on hidas ja kuluttaa paljon ammuksia
- Ilmatorjunta: suojaa varikoita ja siltoja lentokoneilta

**Huolto**
- Hevoskolonnat: halpoja, toimivat mudassa ja kuluttavat ruokaa
- Kuorma-autot: nopeita, mutta kuluttavat polttoainetta ja juuttuvat mutaan
- Junat: kuljettavat valtavia määriä, mutta vain kiskoilla
- Lääkintäyksikkö: kuljettaa haavoittuneita kenttäsairaalaan

**Ilmavoimat** (tilataan tehtävinä lentokentältä)
- Hävittäjät, pommikoneet ja tiedustelukoneet

---

## 7. Avoimet kysymykset

- [ ] Hyväksytäänkö yksikkölista sellaisenaan, karsitaanko sitä vai muutetaanko sitä?
- [ ] Miten haavoittuneet käsitellään (kuljetus kenttäsairaalaan, automaattinen toipuminen vai ei lainkaan)?
- [ ] Miten ottelu alkaa (valmisteluvaihe, suoraan käyntiin vai tyhjältä pöydältä)?
- [ ] Kuinka pitkä on pelin vuorokausi?
- [ ] Mitä maastotyyppejä kartalla on (metsä, suo, joki, kaupunki, kukkula…), ja miten ne vaikuttavat?
- [ ] Mitä säätiloja on (sade, lumi, sumu…), ja miten ne vaikuttavat?
- [ ] Mitä erikoiskykyjä yksiköillä on?
- [ ] Miten moraali tarkalleen toimii, ja mikä sitä nostaa ja laskee?
- [ ] Miten "rintaman romahdus" ja "läpimurto takalinjoille" määritellään säännöissä tarkasti?

---

## 8. Tekniset huomiot

- **Verkkopeli on pakollinen.** Sodan sumu ja reaaliaikaisuus eivät toimi samalla koneella, koska pelaajat näkisivät toistensa ruudut.
- **Palvelin päättää pelitilanteen** (esim. Node.js ja WebSocket). Näin kumpikin pelaaja saa vain sen tiedon, minkä hänen yksikkönsä näkevät, eikä sodan sumua voi ohittaa huijaamalla.
- **Grafiikka:** HTML5 Canvas, esim. kirjastolla **Phaser** tai **PixiJS**
- **Kieli:** JavaScript tai TypeScript (sama kieli sekä selaimessa että palvelimella)
- **Reitinhaku** (esim. A*) tarvitaan kuljetuksille ja yksiköille, ja maaston on vaikutettava reittien hintaan.
- **Satunnainen kartta** voidaan luoda esim. kohinafunktiolla (Perlin/Simplex noise): ensin korkeus ja kosteus, ja niistä maastotyypit, joet ja tiet.

---

## 9. Ehdotettu ensimmäinen versio (prototyyppi)

Pidetään ensimmäinen versio pienenä, jotta peli saadaan nopeasti testattavaksi:

1. Satunnainen kartta, jossa on muutama maastotyyppi (pelto, metsä, joki ja tie)
2. Kotiasema kummallekin pelaajalle
3. Kaksi resurssia: ruoka ja ammukset
4. Kaksi yksikkötyyppiä: kiväärikomppania ja kuorma-autot
5. Kuljetusreittien luonti ja varikon rakentaminen
6. Yksinkertainen automaattinen taistelu ja huoltopulan vaikutukset
7. Sodan sumu
8. Aluksi molemmat pelaajat samassa selainikkunassa testausta varten, ja verkkopeli heti sen jälkeen

Kun tämä toimii ja tuntuu hauskalta, lisätään loput resurssit, yksiköt, rakennukset, sää ja häirintäkeinot.

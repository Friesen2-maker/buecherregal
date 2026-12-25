# Bücherregal-App

Virtuelles Bücherregal für Android (läuft auch am PC im Browser): ISBN scannen, Rücken, Farbschnitt, Cover und Rückseite fotografieren, Bücher in echten Maßen in Regale einsortieren, Leseprobe bei Thalia/Amazon öffnen.

## Veröffentlichen mit GitHub Pages (einmalig, am PC, ca. 5 Minuten)

1. Auf github.com einloggen → **New repository** → Name z. B. `buecherregal` → **Public** → Repository erstellen.
   (Bei kostenlosen Konten ist GitHub Pages nur für öffentliche Repositories verfügbar. Im Repository liegt nur der Programmcode, nie deine Bücherdaten.)
2. **uploading an existing file** wählen, die entpackten Dateien und Ordner (`index.html`, `style.css`, `sw.js`, `manifest.webmanifest`, `js`, `icons`) per Drag & Drop hineinziehen → **Commit changes**.
3. **Settings → Pages** → Branch `main`, Ordner `/ (root)` → **Save**. Nach 1–2 Minuten steht oben die Adresse, z. B. `https://DEINNAME.github.io/buecherregal/`.
4. Adresse auf dem Android-Handy in **Chrome** öffnen → Menü ⋮ → **App installieren** (oder „Zum Startbildschirm hinzufügen"). Beim ersten Fotografieren/Scannen die Kamera erlauben.

## Benutzung

- **+** → ISBN scannen (Barcode auf der Buchrückseite). Titel, Autor:in, Seiten und Cover werden online geholt. Mit **Speichern + nächstes** scannst du viele Bücher hintereinander.
- Im Buch-Dialog zuerst die **Seite wählen** (Rücken, Farbschnitt, Cover, Rückseite) und fotografieren (📷) oder aus der Galerie nehmen (🖼). Die App erkennt das Buch automatisch und schneidet es zu. Die gelben Eckpunkte kannst du verschieben. Aus dem Rückenfoto wird die Buchdicke berechnet, aus dem Cover die Breite.
- **Regale**: Maße der Fächer (Innenmaße) eintragen oder Vorlage wählen. Pro Fach wird angezeigt, wie viel Platz noch frei ist.
- **Sortieren**: Buch mit dem Finger ziehen und ablegen (zwischen zwei Bücher, ans Ende, in ein anderes Fach/Regal oder auf den Stapel; am Rand scrollt es automatisch). Auch ohne Sortiermodus: Buch ca. 0,5 s gedrückt halten, dann ziehen. Alternativ: Buch antippen, dann Ziel antippen. **⚡ Auto** verteilt alle Bücher nach Genre → Autor:in/Reihe → Band.
- **Leseprobe**: im Buch-Dialog öffnet der Button die Seite bei Thalia oder Amazon zur ISBN. Dort die Leseprobe antippen.

## Wichtig

- **Alle Daten liegen nur auf dem Handy.** Unter *Mehr → Backup erstellen* eine Sicherungsdatei erzeugen und zusätzlich in der Cloud ablegen. Beim Löschen der Browserdaten oder Deinstallieren der App sind die Daten sonst weg.
- Zuschnitt: Der Rahmen bleibt ein Rechteck. Ecken ziehen (Gegenecke bleibt stehen), weiße Balken verschieben eine Seite, im Rahmen ziehen verschiebt alles, „Neigung“ dreht fein, die Lupe zeigt die Stelle unter dem Finger. ✨ Auto setzt den Rahmen neu, ↶ holt den vorigen zurück. „Perspektive (frei)“ erlaubt vier freie Ecken für schräge Fotos.
- Gute Zuschnitte: einfarbige, kontrastreiche Unterlage (helles Blatt für dunkle Bücher), von oben fotografieren, kein Blitz.
- Updates: geänderte Dateien im Repository ersetzen. In `sw.js` die Zeile `CACHE = 'buecherregal-v1.0.0'` hochzählen, damit Handys die neue Version laden.
- Buchdaten kommen von Google Books bzw. Open Library; nicht jedes Buch ist dort gelistet (dann Daten von Hand eintragen).

## Bücherliste importieren (ab 1.3.0)
Mehr → „Bücherliste importieren“ fügt Bücher aus einer .json-Datei hinzu (ersetzt nichts, doppelte werden übersprungen). Format: `{"books":[{"title":"…","authors":"…","isbn":"…","series":"…","seriesNo":1,"genre":"…"}]}`. Fehlende ISBNs, Seitenzahlen und Cover sucht die App online (Google Books / Open Library).

## Links und rechts im Fach (ab 1.4.0)
Im Sortiermodus entscheidet die Position beim Ablegen: In der linken Hälfte des freien Platzes stehen Bücher links, in der rechten Hälfte rechtsbündig am Fachende. So lassen sich z. B. eine Reihe links und eine andere rechts im selben Fach aufstellen.

## Wunschzettel (ab 1.5.0)
Tab „Wunsch“: ISBN scannen, ISBN/Titel fotografieren (Strichcode im Foto wird erkannt) oder Titel eintippen. Jeder Eintrag hat Links zur Suche bei Thalia und Amazon. „Gekauft“ übernimmt das Buch auf den Stapel. Der Wunschzettel ist im Backup enthalten.

## ISBN aus Buchtext (ab 1.6.0)
„+“ → „🔢 ISBN aus Buchtext lesen (Foto)“ (bei Büchern und im Wunschzettel): Foto einer Buchseite mit gedruckten ISBNs, z. B. „Weitere Titel der Reihe“. Die Texterkennung (Tesseract, liegt lokal in `vendor/ocr`, ca. 11 MB, läuft ohne Internet) liest alle gültigen ISBNs; du wählst, ob sie auf den Wunschzettel oder als Bücher auf den Stapel kommen. Der Ordner `vendor` muss mit auf GitHub hochgeladen werden.

## Start-Animation (v1.7.0)
Beim Start (einmal pro Sitzung) wird das CLYDS-Logo zum Bücherregal. Sie dauert ca. 5 Sekunden (Logo wird zum Regal, danach bleibt der Titel stehen). Antippen überspringt sie. Bei reduzierter Bewegung (Systemeinstellung) entfällt sie.

## Regal aus Link / Treppenregal (v1.8.0)
Unter *Regale → + Regal hinzufügen* kann ein Shop-Link eingefügt werden. Aus der Adresse werden Name und Außenmaße gelesen (z. B. „…106x107x33cm…“); die Seite selbst wird nicht abgerufen. Bei „Stufenregal“ wird eine 3-stufige Treppe angelegt. Fächer ohne Inhalt (Treppe) werden mit „kein Fach“ markiert. Vorlage: POCO Stufenregal Max Step.

## Rezension, Statistik, Serien, Verleih (v1.9.0)
Im Buch-Dialog: Gelesen-Datum, Sterne (1–5), ausführliche Rezension, „Verliehen an“. Bücher-Liste: Filter (ungelesen/gelesen/bewertet/verliehen) und Sortierung nach Bewertung. Mehr-Tab: Lesestatistik pro Jahr und Serien-Übersicht mit fehlenden Bänden (Tipp auf „+ 2“ setzt den Band auf den Wunschzettel). Backup-Erinnerung nach 14 Tagen, Backup lässt sich direkt teilen. Verliehene Bücher sind im Regal gestrichelt markiert.

Wunschzettel (v1.9.1): „⭐ Rezensionen“-Buttons öffnen die Bewertungen bei Amazon, Thalia und Goodreads (mit ISBN direkt beim Buch).

## v1.10.0
Formate pro Buch (gedruckt / E-Book mit Reader / Hörbuch / nur digital) mit Übersicht im Mehr-Tab; Zufallsbuch („Was lese ich als Nächstes?“); Leseziel pro Jahr; Mehrfach-Auswahl und gesammeltes Verschieben in der Bücher-Liste; Autor:innen-Übersicht mit Online-Suche nach weiteren Titeln (→ Wunschzettel); Notiz pro Regal.

## v1.11.0
ISBN-Abruf holt jetzt auch den Klappentext und wählt das erste Cover, hinter dem wirklich ein Bild liegt (Google Books, Open Library, DNB). Im Buch-Dialog: „🖼 Cover aus dem Internet wählen“ zeigt mehrere Ausgaben zur Auswahl.

## v1.12.0
Im Buch-Dialog zeigt der Abschnitt „Reihe“ vorhandene und fehlende Bände (mit „+ Wunsch“) und kann online nach weiteren Bänden suchen.

## v1.13.0 – Datensparen
App-Dateien aus dem Cache (Update nur bei neuer Version), Texterkennung (ca. 7 MB) und Cover-Bilder in eigenem Cache. Bei Mobilfunk fragt die App vor jedem Internetzugriff nach (abschaltbar im Mehr-Tab, Karte „Datenverbrauch“).

## v1.13.1
Bücherlisten-Import erkennt vorhandene Bücher jetzt auch ohne ISBN (Titel + Autor:in). Mehr-Tab: „Doppelte Bücher“ findet und führt Doppelte zusammen.

## v1.14.0
Regal: Schalter „📏 Maße“ zeigt Höhe × Dicke an jedem Buch und ein cm-Lineal im Fach. Bücher-Tab: „📏 Maße erfassen“ führt durch alle Bücher (Format-Tasten, Höhe/Breite/Dicke).

## v1.14.1 – Größe anpassen
Regal-Tab: „📐 Größe anpassen“ – Buch antippen, Höhe (▲▼) und Dicke (◀▶) so verändern, bis es dem echten Buch im Regal entspricht. Das Regal zeigt die Änderung sofort, ohne Zahlen. Pfeil gedrückt halten wiederholt.

## v1.15.0 – Maße automatisch
ISBN-Abruf holt Maße und Einband zusätzlich von Open Library (wenn Google keine Maße hat) und übernimmt sie; Mehr-Tab: „Fehlende Maße ergänzen“ für alle Bücher mit ISBN. Ohne Angaben bleibt das Standardmaß des Formats.

## v1.15.1
Neues Feld „Verlag“ im Buch-Dialog (wird beim ISBN-Abruf und bei „Fehlende Maße ergänzen“ gefüllt, auch durchsuchbar).

## v1.15.2
- ISBN-Suche robuster: Google Books mit mehreren Suchvarianten (ISBN-13, Freitext, ISBN-10), danach Open Library (Daten + Suche) und Deutsche Nationalbibliothek als letzte Quelle (Zugriff vom Browser nicht garantiert).
- Klarere Meldung, wenn nichts gefunden wird (abgelehnte Mobilfunk-Abfrage / Datenbank nicht erreichbar / ISBN unbekannt) inkl. Link zu Amazon.

## v1.15.3
- Fehler behoben: Listen-Import brach seit v1.15.1 ab („info is not defined“).
- Listen-Import (Mehr → Bücherliste) kennt jetzt `audio`, `ebook`, `print` (false = nur digital), `reader`, `read`. Ist ein Buch schon vorhanden, wird nur „Hörbuch“/„E-Book“ ergänzt (kein Duplikat).

## v1.16.0
- Regal-Editor als Tabelle: Zeilen × Spalten, Felder ausgrauen („kein Fach“), Felder nach rechts/unten verbinden (Zwischenwand entfällt) und wieder trennen. Breite je Spalte, Höhe je Zeile.
- Neue Vorlage „Wandregal versetzt (wie Foto)“.
- Bücher in ausgegrauten/verbundenen Feldern kommen beim Speichern auf den Stapel.

## v1.17.0
- Profile (Mehr → Profile): je Profil eigene Datenbank (Bücher, Regale, Fotos). Das bisherige Profil heißt „Standard“ und behält alle Daten. Wechseln lädt die App neu; Backups gelten nur für das aktive Profil. Profile lassen sich umbenennen und (nicht das aktive) löschen.
- Listen-Import kann Bücher direkt einsortieren: je Buch `"shelf": "weiß"` (Teil des Regalnamens), `"fach": 1` (ab 1, Zeile von oben), Reihenfolge = Reihenfolge in der Liste, optional `"anchor": "r"`. Auch bereits vorhandene Bücher werden umsortiert.

## v1.18.0
- Kopfzeile zeigt „Bibliothek von <Profilname>“.
- Buch-Dialog: „In anderes Profil geben / zurückgeben“. Quellprofil: Buch bleibt in der Statistik, ist „dauerhaft verliehen“ und belegt keinen Regalplatz/Stapel. Zielprofil: Buch ist „aufbewahrt für <Name>“, zählt nur bei „gelesen“ (nicht bei Bücher gesamt, Stapel, Sortierung). Rückgabe an den Besitzer löscht es beim Verwahrer.
- Neues Feld „Aufbewahrt für“ im Buch-Dialog.

## v1.18.1
- Mehrfachauswahl (Bücher → ☑ Auswählen → „👤 In Profil geben“) verschiebt viele Bücher auf einmal in ein anderes Profil. Mit Suche/Filter und „Alle gezeigten“ lassen sich z. B. alle Bücher einer Autorin auf einmal wählen.

## v1.18.2
- Fehler behoben: Im Bücher-Tab (und in der Lesestatistik) erschien der Text „null“ neben den Knöpfen.

## v1.18.3
- Bücher-Filter: neuer Eintrag „📕 Bücher (gedruckt)“ (ohne nur-digitale und ohne dauerhaft verliehene/aufbewahrte).
- Regal-Tab: neben den Regalen die Schnellfilter „🎧 Hörbücher (n)“ und „📱 E-Books (n)“; sie öffnen die Bücherliste mit dem passenden Filter.

## v1.19.0
- Regal-Suche im Regal-Tab: Suchfeld über den Regalen. Treffer leuchten im Regal, die übrigen werden abgedunkelt. Ergebnisliste mit „Regal · Reihe · Position n von m“, ähnliche Schreibweisen werden gefunden. Antippen springt zum Buch, mit „‹ Links / Rechts ›“ zu den Nachbarn.

## v1.19.1
- Untere Leiste: neue Tabs „🎧 Hörbuch“ und „📱 E-Book“ (öffnen die Bücherliste mit dem passenden Filter). Die entsprechenden Knöpfe im Regal-Tab entfallen.

## v1.19.2
- Bücher, die über den Regalrahmen hinausragen, sind rot gestrichelt markiert, das Fach hat einen roten Rand. Tipp auf „⚠ x / y cm“ öffnet eine Liste mit Aktionen (Öffnen, ins nächste freie Fach, auf den Stapel).
- Kopfzeile: „LYDS“ näher am C.

## v1.20.0
- Regal-Tab: Regale einzeln an-/abwählbar (☑/☐), es werden nur die gewählten angezeigt. „Alle“ wählt alle. Die Auswahl bleibt gespeichert; mindestens ein Regal bleibt sichtbar.

## v1.21.0
- Liegende Bücher: im Buch-Dialog „▬ Liegend (gestapelt)“. Direkt aufeinanderfolgende liegende Bücher eines Fachs bilden einen Stapel (Reihenfolge von unten nach oben); der Stapel braucht Fachbreite = längstes Buch und Höhe = Summe der Dicken. Zu hoher Stapel wird rot gestrichelt markiert. Die Auto-Sortierung lässt liegende Bücher aus. Im Listen-Import: `"flat": true`.

## v1.21.1
- Ziehen im Sortiermodus ändert die Lage: Ablegen auf dem Regalboden oder auf einem liegenden Buch macht das Buch liegend (waagerechter Strich zeigt die Stelle), Ablegen neben einem stehenden Buch oder an der Wand macht es wieder stehend.

## v1.22.0
- **Fach nach Foto sortieren** („📷 Foto" im Regal-Tab): Regal und Fach wählen, Foto vom Fach auswählen (Kamera/Galerie) und die Bücher in der Reihenfolge des Fotos antippen. „Übernehmen" speichert die Reihenfolge. Das Foto wird nicht gespeichert, es gibt keine automatische Texterkennung.
- Kopfzeile: C näher am „LYDS", „LYDS Bücherregal" bricht nicht mehr um.

## v1.22.1
- **Fehler im Listen-Import behoben:** Standen Bücher schon im Regal (z. B. nach „Auto" oder einem früheren Import) und die Liste wies ihnen ein anderes Fach zu, blieben sie am alten Platz. Jetzt werden sie wirklich umgesetzt.
- Der Button „📷 Foto" ist wieder entfernt (Sortierung nach Foto läuft über den Import mit Regal, Fach und Position, siehe Chat).

## v1.22.2
- ISBN-Suche: Die Meldung „Buchdatenbanken nicht erreichbar" erschien auch, wenn nur eine der Datenbanken nicht antwortete (z. B. die Nationalbibliothek, die der Browser oft sperrt). Jetzt kommt sie nur noch, wenn keine Datenbank geantwortet hat; sonst heißt es „keine Angaben gefunden".
- ISBN-Nummern mit 979 (z. B. Selfpublisher bei Amazon) haben keine ISBN-10. Der Amazon-Link führt dafür jetzt auf die Amazon-Suche statt auf eine nicht vorhandene Produktseite.

## v1.22.3
- Buch-Dialog: unter der ISBN stehen Links „AbeBooks / Thalia / Goodreads / Amazon". Sie öffnen die Buchseite zur ISBN im Browser (die App liest dort nichts aus). Auch in der Meldung „keine Angaben gefunden" statt des einzelnen Amazon-Links.

## v1.23.0
- **Autor:innen-Suche erweitert** (Bücher → Autor:innen → Name): Sprachauswahl Deutsch / Englisch / Alle, Haken „auch Bücher anzeigen, die ich schon habe" (vorhandene sind mit „✓ im Bestand" markiert, andere Ausgaben eines vorhandenen Titels – z. B. die deutsche – mit „gleicher Titel im Bestand"), Anzeige mit Sprache, Jahr und ISBN. Bis zu 60 Treffer statt 8.
- Pro Buch im Bestand: „🇩🇪 Deutsche Ausgabe suchen" (Google Books, gleicher Titel). Übersetzungen mit anderem Titel findet das nicht – dafür die Sprache „Deutsch" in der Autor:innen-Suche nutzen.
- Shop-Links (Amazon, Thalia, AbeBooks, Goodreads) für die Autor:in. Die App liest die Shops nicht aus, sie öffnen im Browser.

## v1.23.1
- Suche im Bücher-Tab und Autor:innen-Liste unabhängig von der Schreibweise der Initialen: „H.D. Carlton", „H. D. Carlton" und „hd carlton" werden gleich behandelt. Vorher fand die Suche nach „h.d." nur die Bücher, bei denen der Name genau so geschrieben war, und die Autor:innen-Liste führte beide Schreibweisen getrennt.

## v1.23.2 (Gesamttest)
- **Kopfzeile auf schmalen Handys (360 px und kleiner) repariert:** Seit v1.22.0 war die Seite im Regal-Tab um ca. 20 px zu breit (wackelte seitlich, Tab „Regal" angeschnitten). „Bibliothek von …" bricht jetzt in zwei Zeilen um und wird bei Platzmangel gekürzt. Geprüft bei 320, 360 und 412 px.
- **ISBN-Suche offline:** Ohne Netz kam fälschlich „Mobilfunk-Abfrage abgelehnt, bitte im WLAN". Jetzt: „Die Buchdatenbanken sind gerade nicht erreichbar (kein Netz …)".
- Geprüft (PC, Handy-Viewport mit Touch-Ereignissen): Buch anlegen/bearbeiten/löschen, Import (Datei), Backup (Download und Einspielen), Profile und „In Profil geben", Doppelte zusammenführen, Wunschzettel, Fotos aus der Galerie, Verleihen, Suche, Filter, Sortieren per Antippen und per Ziehen, Offline-Betrieb mit Service Worker, Mobilfunk-Nachfrage, Zurück-Taste bei Dialogen, kein seitliches Überlaufen in allen Tabs und Dialogen.

## v1.24.0
- **Genres:** Groß-/Kleinschreibung und doppelte Leerzeichen spielen keine Rolle mehr („Dark romance“ = „Dark Romance“). Beim Speichern, Importieren und beim App-Start werden alle Schreibweisen auf die häufigste (bzw. vorgegebene) vereinheitlicht. Filter, Vorschlagsliste, Statistik und Auto-Sortierung zählen sie zusammen.
- **Genres verwalten** (Mehr → 🏷️ Genres): umbenennen, mit einem anderen Genre zusammenlegen (Namen des anderen eintippen) oder entfernen (leer lassen). Wirkt auf alle Bücher des aktiven Profils. Genres gelten pro Profil, es gibt keine profilübergreifende Liste.
- **Serien (Mehr):** pro Reihe „🔎 Fehlende Bände suchen“ (Google Books, Deutsch): zeigt zu jedem fehlenden Band den Treffer samt ISBN, Shop-Links (AbeBooks, Thalia, Goodreads, Amazon) und „+ Wunsch“; bei keinem Treffer Shop-Suche nach „Reihe Band N“. Dazu Titel ab dem höchsten Band bzw. ohne erkennbare Bandnummer. Neu: Liste der Bücher mit Reihe, aber ohne Bandnummer (dort sind Lücken nicht erkennbar). Reihen werden unabhängig von Schreibweise (Punkte, Groß-/Kleinschreibung) zusammengefasst.
- **Platzhalter prüfen** (Mehr → Doppelte Bücher): listet Einträge wie „Band 2 (Titel unleserlich)“ oder ohne Titel zum Öffnen oder Löschen.
- Schon vorhanden und unverändert: Backup-Hinweis nach 14 Tagen mit Teilen-Knopf, Lesestatistik mit Jahresziel.

## v1.24.1
- Kopfzeile: „CLYDS Bücherregal“ und „Bibliothek von …“ stehen jetzt auf einer gemeinsamen Grundlinie; der Titel sitzt 1 px höher zum C. Gemessen mit Roboto (Android-Schrift) und Inter am PC, nicht auf dem Handy.

## v1.24.2
- Update-Sicherheit: Der Service Worker lädt neue App-Dateien jetzt am Browser-Zwischenspeicher vorbei (sonst konnten bis zu 10 Min. alte Dateien von GitHub Pages unter dem neuen Versionsnamen landen). „Update erzwingen“ wartet jetzt, bis Cache und Service Worker wirklich gelöscht sind, und holt die Dateien frisch, bevor es neu lädt.

## v1.24.3
- **Eigene Regal-Vorlagen, profilübergreifend:** Im Regal-Dialog (Regale → Bearbeiten, oder beim Anlegen) gibt es den Knopf „Als Vorlage“. Die Vorlage (Name, Farbe, Spalten, Fachmaße, Tiefe) erscheint in jedem Profil unter „+ Regal hinzufügen → Meine Vorlagen“ und lässt sich dort mit 🗑 löschen. Gleicher Name überschreibt die alte Vorlage. Die Vorlagen liegen im Browser-Speicher des Handys (nicht im Backup); ein neu angelegtes Regal ist eine Kopie, spätere Änderungen an der Vorlage ändern bestehende Regale nicht.

## v1.25.0
- **Backup mit allen Profilen:** Gibt es mehrere Profile, fragt „Backup erstellen/teilen“, ob nur das aktive oder alle Profile gesichert werden. Das Backup „Alle Profile“ (Format 2) enthält je Profil Name, Regale, Bücher mit Platzierung, Fotos, Wunschzettel und Einstellungen sowie die eigenen Regal-Vorlagen. Beim Einspielen wählst du die Profile aus; vorhandene Profile (gleiche Kennung oder gleicher Name) werden ersetzt, fehlende neu angelegt, nicht gewählte bleiben unverändert. Danach lädt die App neu. Alte Backups (nur ein Profil) lassen sich weiter einspielen und ersetzen das aktive Profil; enthalten sie Vorlagen, werden diese übernommen.
- Nach einem Backup „Alle Profile“ gilt der Backup-Hinweis für jedes Profil als erledigt.

## v1.25.1
- Regal-Beschriftung auf dem Handy (Bildschirm ≤ 700 px): Name und Zähler („36 Bücher, 0 gelesen“) stehen jetzt in zwei Zeilen hochkant links neben jedem Regal (Handy zum Lesen drehen), damit sich die Beschriftungen nebeneinanderstehender Regale nicht mehr überlappen. Am PC/breit bleibt die Zeile über dem Regal.

## v1.25.2
- Zähler: „Bücher gesamt“ zählt jetzt auch Bücher, die dauerhaft bei einem anderen Profil stehen, mit dem Zusatz „(davon N bei <Name>)“. „Gelesen“ (Regal-Kopfzeile, Lesestatistik, Leseziel) zählt diese Bücher weiter mit; es ändert sich erst, wenn das Buch gelöscht wird. Nur zur Aufbewahrung erhaltene Bücher anderer Profile („aufbewahrt für andere“) zählen nicht mehr als eigene gelesene Bücher. „Im Regal“ und „auf dem Stapel“ gelten weiter nur für Bücher, die hier stehen.

## v1.25.3
- Aufbewahrte Bücher (gehören einem anderen Profil): Markierst du sie hier als gelesen, zählen sie in deiner Gelesen-Zahl, Lesestatistik und im Leseziel mit. Damit der Lesestand des Besitzers nicht fälschlich mitzählt, wird er beim Übergeben nicht mehr in die Aufbewahrungs-Kopie übernommen; bei bereits aufbewahrten Büchern wird er einmalig beim Start zurückgesetzt (gelesen/„Gelesen am“ der Kopie, nicht der Original-Eintrag beim Besitzer).

## v1.25.4
- Rückgabe aufbewahrter Bücher: Beim Zurückgeben an den Besitzer bleiben dessen Lesestand, „Gelesen am“, Bewertung und Rezension erhalten (die Kopie überschreibt sie nicht mehr). Im Aufbewahrer-Profil verschwindet das Buch und zählt dort nicht mehr. (Ohne diese Korrektur hätte v1.25.3 beim Zurückgeben „gelesen“ beim Besitzer gelöscht.)

## v1.26.0
- **Lesejournal „📖 Außerdem gelesen“** (Mehr → Lesestatistik): Liste gelesener Bücher, die nicht (mehr) im Bestand sind – nur Titel, optional Autor:in, und „Fertig gelesen am“. Einträge von Hand mit „+ Gelesenes Buch eintragen“ (z. B. geliehene Bücher), änderbar (✎) und löschbar (🗑). Gibst du ein aufbewahrtes Buch zurück, das du als gelesen markiert hattest, trägt die App es automatisch ein (mit „Gelesen am“, falls gesetzt). Angezeigt wird auch „Jemals gelesen insgesamt“ (gelesene Bücher im Bestand + Liste). Die bisherigen Zahlen, Jahresbalken und das Leseziel zählen nur den Bestand. Die Liste liegt in den Profil-Einstellungen und ist im Backup enthalten.

## v1.26.1
- Lesestatistik: aufklappbare „Liste der gelesenen Bücher“ (Titel, Datum „Fertig gelesen“, Autor:in; neueste zuerst, ohne Datum zuletzt). Enthält gelesene Bücher im Bestand (Antippen öffnet das Buch) und die Einträge aus „Außerdem gelesen“. Standardmäßig zugeklappt; ebenso die Einträge unter „Außerdem gelesen“.

## v1.27.0
- **Gehört (Hörbuch):** Neben „Gelesen“ gibt es im Buch-Dialog „🎧 Gehört (Hörbuch)“ mit „Gehört am“. Ein Buch kann gelesen, gehört oder beides sein. In der Bücherliste erscheint „✓ gelesen“ bzw. „🎧 gehört“, neuer Filter „🎧 Gehört“, in der Regal-Kopfzeile „N gehört“.
- **Lesestatistik:** Sobald es gehörte Bücher gibt, schaltest du mit „Alles / 📖 Gelesen / 🎧 Gehört“ um, was Jahresbalken, Zahlen, Durchschnitt und Leseziel zählen („Alles“ = gelesen oder gehört, jedes Buch nur einmal). Darüber steht „N gelesen · N gehört · davon N beides · N verschiedene Bücher“. Die aufklappbare Liste zeigt je Buch 📖/🎧/📖🎧 und die Daten („gelesen … · gehört …“).
- **Außerdem gelesen:** Einträge haben eine Art (gelesen / gehört / beides). Beim Zurückgeben aufbewahrter Bücher wird sie automatisch gesetzt.
- Aufbewahrte Bücher: „Gehört“ wird wie „Gelesen“ nicht vom Besitzer übernommen und bei der Rückgabe nicht überschrieben.

## v1.27.1
- **Liegende Bücher:** Der Text steht jetzt immer linksbündig am Anfang des Buchrückens; zu lange Titel werden hinten mit „…“ gekürzt, statt links und rechts abgeschnitten zu werden.

## v1.27.2
- **Regalwand mit der Maus ziehen:** Am PC lässt sich die Wand jetzt mit gedrückter linken Maustaste greifen und verschieben (seitlich zu anderen Regalen, auch nach oben/unten), ohne den Scrollbalken unten zu benutzen. Auch auf einem Buch gedrückt halten und ziehen verschiebt die Wand; Bücher umsortieren geht weiterhin per langem Druck (halten, dann ziehen). Auf dem Handy ändert sich nichts.

## v1.28.0
- **Auto-Sortierung: Regale und Fächer ausnehmen.** Abgewählte Regale werden nicht mehr angefasst (ihre Bücher bleiben stehen, es kommt nichts dazu). Zusätzlich gibt es unter den gewählten Regalen eine Fächerliste (Fach · Anzahl Bücher): Antippen setzt 🔒 = „perfekt sortiert, nicht anfassen“. Fixierte Fächer behalten ihre Bücher und werden nicht aufgefüllt. Die Fixierung wird gemerkt (pro Profil, im Backup enthalten); sie hängt an der Fachnummer – ändert man den Regalaufbau, sollte man sie prüfen. Die Vorschau zeigt, wie viele Bücher stehen bleiben.

## v1.29.0
- **Regalboden:** zeigt jetzt „Fach N · Breite cm“ (🔒 bei fixiertem Fach) statt der belegten cm; die belegten cm stehen im Tooltip. Bei zu vollem Fach bleibt die Warnung.
- **Auto-Sortierung als schwebendes Fenster:** am Kopf verschiebbar (Maus/Finger), ▾ klappt es ein, der Hintergrund (Regale ansehen, scrollen, ziehen) bleibt bedienbar.
- **Fixierte Fächer 🔒 werden sofort gespeichert** (kein erneutes Sperren nötig), dazu „Alle belegten fixieren“ / „Alle lösen“ pro Regal.
- **Auto-Sortierung beachtet jetzt Höhe und liegende Bücher:** ein Buch kommt nur in ein Fach, in das es nach Höhe passt; liegende Bücher bleiben im Fach (am Ende) und ihre Breite wird mitgerechnet – so stehen keine Bücher mehr über die Regalwand hinaus.
- **Aufstellen eines liegenden Buchs:** die Ablage-Markierung zeigte bisher auf die Position rechts vom Stapel, obwohl das Buch direkt hinter das linke Buch kam. Sie zeigt jetzt die tatsächliche Position.

## v1.30.0
- **Drei Zustände pro Regalfeld** (Regal bearbeiten): „Fach für Bücher“, „Fach, nicht für Bücher“ und „Nicht vorhanden“. Ein Fach „nicht für Bücher“ bleibt im Regal sichtbar (schraffiert, Beschriftung „Fach N · nicht für Bücher“), nimmt aber keine Bücher an: Auto-Sortierung, Ziehen/Ablegen, Import und Fixierung überspringen es, die Fachnummern bleiben gleich. „Nicht vorhanden“ ist die bisherige Leerfläche (z. B. oberes Dreieck der Stufe). Bisher ausgegraute Felder bleiben „Nicht vorhanden“ – echte, nur nicht genutzte Fächer bitte einmal auf „nicht für Bücher“ umstellen. Bücher, die noch in einem so umgestellten Fach stehen, kommen beim Speichern auf den Stapel.

## v1.30.1
- **Regalboden-Beschriftung:** „Fach N“ steht links, 🔒 / ⚠ rechts, ohne Zeilenumbruch und ohne Breitenangabe (die steht im Tooltip und im Editor). Bei sehr schmalen Fächern bleibt nur die Nummer.
- **Regalnamen bei Zoom:** Passt ein Name nicht mehr über sein Regal (z. B. kleiner Zoom), stehen alle Namen automatisch hochkant links neben dem Regal wie auf dem Handy, damit sie sich nicht überlappen.

## v1.30.2
- **Fachbeschriftung skaliert mit dem Zoom:** Die Schriftgröße am Regalboden folgt jetzt dem Zoom (ca. 6–11 px), dadurch gibt es auch bei kleinem Zoom keinen Zeilenumbruch mehr. Ab einer schmalen Fachbreite (relativ zur Schrift) bleibt nur die Nummer stehen.

## v1.31.0
- **„Mehr“ heißt jetzt „Optionen“** (Tab unten und Titel).
- **Neu: Optionen → 🎨 Anzeige & Beschriftung:** Schriftgröße der Beschriftungen (Fachbeschriftung am Regalboden und Regalnamen) per Schieberegler (ganz links = automatisch, folgt dem Zoom; Regalboden wird bei großer Schrift höher). Regalnamen: automatisch / immer oben / immer seitlich. Für seitliche Namen: Leserichtung (von unten nach oben oder von oben nach unten) und Ausrichtung (unten oder oben bündig). Die Einstellungen sind Teil der Profil-Einstellungen (im Backup).
- **Seitliche Regalnamen** stehen jetzt in einer Zeile („Name · Anzahl“) und brechen nur um, wenn das Regal dafür zu niedrig ist. Am Handy (schmaler Bildschirm) bleiben die Namen im Automatik-Modus seitlich.

## v1.31.1
- **LICENSE-Datei** im Hauptordner (Alle Rechte vorbehalten, © 2026 Daniel Wiese; kein Kopieren/Verkaufen/kommerzielle Nutzung und keine Nutzung des Namens CLYDS ohne Erlaubnis; persönliche Nutzung der App erlaubt). Beim Hochladen auf GitHub mit in den Hauptordner legen. Keine Änderung an der App selbst.

## v1.32.0
- **Lese gerade:** Im Buch „▶ Ich lese es jetzt“ (setzt Startdatum), dann aktuelle Seite eintragen – mit Fortschrittsbalken (braucht die Seitenzahl) und „✔ Fertig gelesen“ (setzt gelesen + heutiges Datum) oder „✕ Nicht mehr lesen“. In der Bücherliste steht oben eine Karte „📖 Lese gerade“ mit Balken, Seitenfeld zum schnellen Ändern und „✔ Fertig“; dazu der Filter „📖 Lese gerade“.
- **Zitate:** Im Buch Abschnitt „❝ Zitate“ (Text, Seite, Datum; kopieren/löschen). Unter Optionen → „❝ Zitate“ alle Zitate aller Bücher mit Suche, „Buch“ öffnet das Buch, ⧉ kopiert das Zitat mit Autor:in und Titel.
- **Mehr Statistik** (Optionen → Lesestatistik → „▸ Mehr Statistik“): pro Jahr oder gesamt Bücher, Seiten, Ø Seiten pro Buch, dickstes Buch, Balken pro Monat, meistgelesene Genres und Autor:innen.
- Neue Buchfelder (reading, readStart, page, quotes) sind im Backup enthalten; beim Weitergeben in ein anderes Profil wird „lese gerade“ der Aufbewahrungskopie zurückgesetzt.

## v1.33.0
- **Lesejahr mit Covern** (Optionen → Lesestatistik → „Mehr Statistik“, bei gewähltem Jahr): pro Monat die Cover der gelesenen Bücher (Tippen öffnet das Buch).
- **Monats- und Wochenziel** neben dem Jahresziel (eigene Fortschrittsbalken; Woche = Montag bis heute) und ein **Plan-Hinweis** beim Jahresziel („X Bücher hinter/vor dem Plan“).
- **Karte teilen:** im Buch „🖼 Karte teilen“ (Cover, Titel, Sterne, Rezensions-Auszug) bzw. 🖼 am einzelnen Zitat (Karte mit diesem Zitat) erzeugt ein PNG und öffnet das Teilen-Menü (sonst wird es heruntergeladen). Hat das Buch kein einbettbares Cover (Online-Cover blockieren oft das Einbetten), entsteht die Karte ohne Cover; mit eigenem Cover-Foto erscheint das Cover.

## v1.34.0
- Doppelte Bücher werden besser erkannt: gleiche ISBN **oder** gleicher Titel (mit gleicher erster Autor:in) – also auch andere Ausgaben und Bücher ohne ISBN.
- Beim Eintragen auf den Wunschzettel kommt eine Warnung, wenn du das Buch schon hast (mit Regal und Fach) oder es schon auf dem Wunschzettel steht.
- Wird ein neues Buch gespeichert, das noch auf dem Wunschzettel steht, fragt die App, ob der Wunsch entfernt werden soll.

## v1.35.0
- **Erkunden nach Genre:** Im Reiter „Wunsch“ gibt es oben den Knopf „🧭 Erkunden nach Genre“. Genre per Chip wählen (Liebesroman, Dark Romance, Romantasy, Fantasy, Thriller, Krimi, Jugendbuch, Science Fiction, Sport-Romance, Horror) oder ein eigenes Stichwort eintippen und jederzeit wechseln. Sprache Deutsch/Englisch/Alle, neueste Bücher zuerst, „Mehr laden“.
- Treffer zeigen Cover, Titel, Autor:in, Jahr. „+ Wunsch“ setzt das Buch auf den Wunschzettel; Bücher im Regal oder schon auf dem Wunschzettel sind markiert.
- Daten kommen aus Google Books (Internet nötig, kein Schlüssel). Die Genre-Zuordnung dort ist nicht immer sauber; „BookTok“-Listen gibt es nicht.

## v1.35.1
- Erkunden: Antwortet Google Books mit „HTTP 429“ (Tageslimit ohne Schlüssel), nutzt die App automatisch Open Library als Ersatz. Die Fehlermeldung ist genauer (Mobilfunk-Sperre/kein Internet vs. Datenbank antwortet nicht), unter den Treffern steht die Quelle.

## v1.36.0
- Erkunden: Antippen eines Buchs öffnet eine Detailansicht mit größerem Cover und Links zur Quellseite (Google Books, Open Library), Thalia, Amazon und Goodreads.
- Fehlende Cover: Die App probiert automatisch ein zweites Cover (Open Library per ISBN) und zeigt sonst den Titel als Platzhalter.

## v1.36.1
- Autorensuche („Bücher von … suchen“): Liefert Google Books nichts (z. B. HTTP 429 = Tageslimit), nutzt die App Open Library als Ersatz. Die Meldung unterscheidet jetzt „Datenbank antwortet nicht“ von „nichts gefunden“; über den Treffern steht die Quelle.

## v1.37.0
- **Google-Books-Schlüssel (optional):** In den Optionen neue Karte „🔑 Google-Books-Schlüssel“ mit Anleitung (Google Cloud Console). Der eigene, kostenlose Schlüssel erhöht das Tageslimit; Erkunden, Autorensuche, ISBN-Suche und Cover nutzen ihn automatisch. „Speichern & testen“ zeigt, ob er funktioniert. Der Schlüssel wird nur auf dem Gerät gespeichert (nicht im Code, nicht in Backups).

## v1.38.1
- Autorensuche: Der Titel ist wieder normaler Text. Unter jedem Treffer stehen Knöpfe wie im Wunschzettel: Google Books bzw. Open Library, Thalia, Amazon, Goodreads und „+ Wunsch“.
- Fehlerbehebung „Suche läuft …“ bleibt hängen: Jede Internetanfrage hat jetzt ein Zeitlimit von 10 Sekunden, die Mobilfunk-Rückfrage fällt nach 60 Sekunden von selbst zu, und die Suchknöpfe werden bei Fehlern wieder frei. Gilt für alle Online-Suchen.

## v1.38.2
- Autorensuche: Die Meldung unterscheidet jetzt „Google gesperrt (HTTP 429) und Open Library kennt die Autorin nicht“ von „Datenbanken antworten nicht“. Open Library wird zusätzlich mit freier Namenssuche versucht (Schreibweise „D.C.“ / „D. C.“). Hinweis: Der Google-Schlüssel gilt nur auf dem Gerät, auf dem er eingetragen wurde.

## v1.39.0
- **Startseite einstellbar:** Optionen → „🏠 Startseite“: „Immer das Regal“ oder „Zuletzt geöffnete Seite“ (bisheriges Verhalten, bleibt Standard).
- Trefferlisten (Autorensuche, Deutsche Ausgabe): Jeder Treffer ist ein eigener umrandeter Block, damit klar ist, zu welchem Buch die Knöpfe gehören.

## v1.40.0
- **Serien** sind aus den Optionen in den Reiter „Bücher“ umgezogen: neuer Knopf „📚 Serien“ neben „👤 Autor:innen“ (zeigt, wie viele Serien Lücken haben). Inhalt unverändert: Serien mit fehlenden Bänden (online suchen, auf den Wunschzettel) und Bücher mit Reihe, aber ohne Bandnummer.

## v1.40.1
- Logo in der Kopfzeile (Reiter „Regal“) wie im Startbild: C oben, darunter der volle Name „CLYDS Bücherregal“ (vorher stand das C seitlich und es las sich wie „LYDS“).

## v1.40.2
- Startanimation: Endbild mit C oben und darunter zentriert „CLYDS Bücherregal“ (vorher C links neben „LYDS Bücherregal“). Kopfzeile im Reiter „Regal“ linksbündig.

## v1.40.3
- Kopfzeile (Reiter „Regal“): Logo-Block (C oben mittig, Name darunter) sitzt am linken Rand; die Versionsnummer bleibt rechts.

## v1.40.4
- Sicherheit (nach automatischer Code-Prüfung): Backup-Wiederherstellung prüft und lädt zuerst alles und löscht erst danach, damit eine kaputte Sicherung keine Daten zerstört. Fremde Links und Cover-Adressen werden nur noch als http(s) akzeptiert (kein `javascript:`). Fotos in Sicherungen müssen echte Bilddaten sein. Backup-Download gibt den Zwischenspeicher wieder frei.

## v1.41.0
- **Startseite** mit Titelbild (Hochformat am Handy, Querformat am PC) und Kacheln: Regal, Bücher, Hörbuch, E-Book, Regale, Wunsch, Optionen. Die untere Reiterleiste entfällt (zu eng am Handy).
- Auf jeder anderen Seite oben links „‹ Startseite“; die Android-Zurück-Taste führt ebenfalls zur Startseite. Die App startet immer auf der Startseite; die Option „Startseite“ aus v1.39.0 entfällt. Das Logo steht nur noch auf der Startseite.

## v1.42.0
- **Titelbild nach Tageszeit:** von 18 bis 6 Uhr das Abendbild (dunkel, Rosen, Mond), sonst das Tagbild; je Hoch- und Querformat. Umschalten auch, wenn die App über 18 Uhr hinaus auf der Startseite offen bleibt. Neue Optionen-Karte „🌗 Titelbild“: Automatisch / Immer Tag / Immer Abend.
- Neue Titelbilder (neue Figur mit Brille); alte Bilder entfernt.

## v1.42.1
- Startseite am Handy: Kacheln als Spalte am rechten Rand unter dem Logo (sitzende Person bleibt frei); Titelbild an der unteren Kante ausgerichtet (bei kürzeren Handys wird oben abgeschnitten). Am PC nur Bild unten ausgerichtet, Anordnung unverändert.

## v1.42.2
- Fehler behoben: Beim Schließen eines Fensters (Buch, Regal usw.) sprang die App zum Titelbild zurück. Jetzt wird nur das Fenster geschlossen; die Seite bleibt, bis man „‹ Startseite" tippt oder die Zurück-Taste nutzt.
- Neue Titelbilder (Tag/Abend, Hoch-/Querformat) ersetzt.

## v1.43.0
- PC: Auf den Unterseiten (Regal, Bücher, Regale, Wunsch, Optionen usw.) stehen bei Fenstern ab 1600 px Breite links das Handy-Titelbild und rechts dasselbe gespiegelt neben dem Inhalt. Tag/Abend folgt der Einstellung „Titelbild". Auf der Startseite und bei schmaleren Fenstern keine Änderung.

## v1.44.0
- PC-Seitenwände haben jetzt eigene Bilddateien: `assets/wand-links-tag|abend.jpg` und `assets/wand-rechts-tag|abend.jpg` (rechts ist nicht mehr per CSS gespiegelt, sondern eine eigene Datei). Dadurch kann rechts ein anderes Bild stehen.
- Feste Dateinamen in `assets/`: Mobil = `titel-hoch-*`, Desktop = `titel-quer-*`, Desktop links = `wand-links-*`, Desktop rechts = `wand-rechts-*` (jeweils `tag` und `abend`). Das Werkzeug `Bilder-Umwandler.html` erzeugt diese Dateien aus beliebigen Bildern.

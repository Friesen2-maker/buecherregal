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

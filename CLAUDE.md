# Crack: Übergabe für die nächste Sitzung

Koch- und Einkaufs-App (PWA) für zwei Personen. Der Besitzer ist kein Profi-Entwickler: Antworten auf Deutsch und
verständlich, alles Mögliche selbst im Terminal erledigen. Dieses Repository ist **öffentlich**.

## Wo alles liegt

- **App:** https://joernsvw.github.io/crack/ (GitHub Pages, jeder Push auf `main` baut und veröffentlicht automatisch)
- **Repository:** https://github.com/joernsvw/crack
- **Supabase-Projekt:** Referenz `evivnwegejuylkpwgcfb`, Region Frankfurt
- **Edge Function:** eine einzige, `import-recipe`, mit mehreren Aktionen: Link-Import, `recipe_id` (Anpassen),
  `action: screenshots`, `action: suggest`, `action: leftovers`
- **Secrets:** `ANTHROPIC_API_KEY` liegt bei Supabase, `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` bei GitHub. Lokal
  ist kein Geheimnis nötig. Den API-Key nie in den Chat oder ins Repository.

## Einrichtung auf einem neuen Rechner

```bash
npm install
```

GitHub CLI installieren und anmelden (`gh auth login`), dann bei Supabase anmelden und verknüpfen:

```bash
npx.cmd supabase login
```

```bash
npx.cmd supabase link --project-ref evivnwegejuylkpwgcfb
```

Nach einem frischen `git clone` außerdem die anonyme Autor-Adresse setzen, damit keine private E-Mail in öffentlichen
Commits landet. Die Adresse steht als Autor im letzten Commit (`git log -1 --format=%ae`):

```bash
git config user.name joernsvw
```

```bash
git config user.email "ADRESSE-AUS-DEM-LETZTEN-COMMIT"
```

```bash
git config core.autocrlf false
```

Unter Windows-PowerShell `npx.cmd` und `npm.cmd` statt `npx` und `npm` nutzen, Skripte sind dort gesperrt. Das Projekt
nicht in einem Google-Drive-Ordner bearbeiten.

## Arbeiten auf zwei Rechnern

Der Besitzer arbeitet abwechselnd an zwei PCs. Der Abgleich läuft nur über GitHub, nie über Google Drive. Chat-Verläufe
wandern nicht mit, deshalb ist diese Datei die Übergabe.

- **Zu Beginn jeder Sitzung** `git status` prüfen und mit `git pull` den neuesten Stand holen, bevor etwas geändert wird.
  Liegen lokal ungepushte Änderungen, erst nachfragen.
- **Am Ende** alles committen und pushen (nach dem OK zum Veröffentlichen), damit der andere PC weitermachen kann.
  Nichts Ungepushtes liegen lassen, ohne den Besitzer darauf hinzuweisen.
- **Neuen Stand hier festhalten:** Was fertig ist, was offen ist und was entschieden wurde, gehört in „Stand“ weiter
  unten, nicht nur in den Chat.
- **Neuer Rechner:** Projekt nach `C:\App\` klonen und die Einrichtung oben durchgehen. Supabase-Login und
  `supabase link` braucht jeder Rechner einmal, die Secrets liegen bei Supabase und GitHub und müssen nicht kopiert werden.

## Arbeitsweise, die sich bewährt hat

- **Veröffentlichen nur nach ausdrücklichem OK.** Die Supabase-CLI und die Sicherheitsprüfung verlangen das für jede
  Änderung am Live-Projekt. „Bauen“ allein reichte nicht, also am Ende konkret fragen.
- **Reihenfolge:** erst `npx.cmd supabase db push --linked --yes`, dann
  `npx.cmd supabase functions deploy import-recipe --use-api --yes --project-ref evivnwegejuylkpwgcfb`, dann `git push`.
- **Vor jedem Commit** nach Geheimnissen und persönlichen Namen suchen. Keine echten Vornamen ins Repository.
- **Commit-Texte** in PowerShell ohne doppelte Anführungszeichen, sie zerlegen sonst den Befehl.
- **Nur `.env.local` für lokale Tests** nutzen und danach löschen, sie ist per `.gitignore` ausgeschlossen. Secrets mit
  `gh secret set NAME --body "$wert"` setzen, nicht über die Standardeingabe: PowerShell setzt dort ein unsichtbares Zeichen davor.
- **API-Schlüssel auslesen:** Die Ausgabe von `supabase projects api-keys -o json` enthält auch die geheimen Schlüssel. Nie
  ausgeben, und in PowerShell 5.1 das JSON-Array erst mit `ForEach-Object { $_ }` auflösen.
- **Modell:** `claude-opus-5-5` (änderbar über das Secret `ANTHROPIC_MODEL`). Die Claude-API-Referenz vor Änderungen an den
  KI-Aufrufen neu laden.

## Tests

```bash
npm.cmd test
```

- `scripts/dev/test-rls.mjs` prüft Migrationen und Zugriffsregeln gegen ein Postgres im Speicher. Vorher einmalig
  `npm.cmd i --no-save @electric-sql/pglite`, Aufruf mit dem Migrationsordner als Parameter.
- `scripts/dev/mock-supabase.mjs` ist eine Attrappe von Supabase auf Port 54399 für Browser-Tests. Dazu `.env.local` mit
  `VITE_SUPABASE_URL=http://localhost:54399` und einem beliebigen Schlüssel, Login-Passwort `testpass`.
- Die Attrappe prüft weder echte KI noch Realtime, und sie füllt keine Datenbank-Standardwerte. Echte KI-Tests laufen nur
  mit dem Login der beiden Nutzer: `consume_ai_call` und die Rechte brauchen ein echtes Konto.

## Stand

Fertig und online: Einkaufsliste mit Offline-Warteschlange, Notizen, Rezepte, Link-Import (TikTok, Pinterest samt
Originalrezept, Blogs), Screenshot-Import, Anpassen mit KI, Bewertungen mit Anpassungen, Entdecken (Vorschläge, Reste,
Geschmacksprofil), Zutaten auf die Einkaufsliste, Glücksrad, Umrechnung von Cups und Unzen.
Gemeinsame Bewertung 0–5 Sterne mit Rhythmus (`recipes.rating`, `recipe_ratings` nur noch Altbestand), Übersicht
„Gekocht & gespeichert“, Vorschläge mit Bildern (Pexels, sobald `PEXELS_API_KEY` gesetzt ist, dann Openverse ohne Schlüssel, dann Wikimedia;
Pexels vergibt derzeit keine neuen Schlüssel, Unsplash scheiterte an der Cloudflare-Prüfung). Darüber hinaus holt die App
Fotos live über `action: 'images'` aus der Brave-Bildersuche (`BRAVE_API_KEY`, Plan „Search“). Braves Bedingungen
verbieten dauerhaftes Speichern: nichts davon in die Datenbank, auf dem Handy höchstens 24 Stunden (`liveImages.ts`) und
„Mal wieder fällig“. Angebote (`/angebote`): Prospekt-PDFs hochladen, das Handy teilt sie mit pdf-lib in Stücke
(max. 3 Seiten, 30 Teile). `action: 'prospect'` startet drei Ketten, jeder Teil läuft als eigener Aufruf
(`action: 'prospect_chunk'`, ruft sich selbst mit dem Token der Person auf), speichert sofort und zählt mit
`prospect_chunk_done` hoch; der letzte Teil räumt auf. Grund: Ein Aufruf darf im Gratis-Plan nur ~150 s laufen, ein
erster Versuch mit allen Teilen in einem Hintergrundprozess blieb hängen. 1 KI-Aufruf je Teil.
Jede Kette bekommt eine Liste von Teilen (`queue`); fertige Teile stehen in `chunks_finished`, Angebote tragen `chunk`.
Ein Neustart setzt nur fehlende Teile fort; `updated_at` als Bedingung lässt nur einen Start zählen. `ProspectWatchdog`
(in TabLayout und auf der Angebote-Seite) setzt nach 5 Minuten ohne Fortschritt automatisch fort, solange jemand die App offen hat.
Bilder in Notizen: TipTap-Knoten `noteImage` speichert nur den Pfad im privaten Bucket `note-images`
(`<household>/<note>/<zufall>.jpg`), angezeigt über signierte Links (`useImageUrl(path, NOTE_BUCKET)`). Entfernte Bilder
werden beim Verlassen nach 1 Stunde Karenz gelöscht, beim Löschen der Notiz sofort. Abgleich mit gekochten Rezepten und Einkaufsliste in `src/features/offers/match.ts`, Wochenplan
als Test-Knopf ohne KI (`weekPlan.ts`, Kochtage je Handy gemerkt).

Raumplaner (`/raumplaner`, Einstieg über das Mehr-Menü oben rechts auf allen Tabs, `PageHeader` mit `settings`):
3D-Ansicht mit three.js über react-three-fiber (`Scene3D.tsx`) und 2D-Draufsicht als SVG (`Plan2D.tsx`), beide über
dieselbe Schnittstelle (`view.ts`). Die Seite wird erst beim Öffnen nachgeladen. Alle Regeln (Wände, 2 cm Fußleiste,
Raster, Einrasten, Kollisionen, Türschwenk, Steckdosen) stehen als reine Logik in `geometry.ts` mit Tests.
Startwerte für Raumform und Ist-Zustand liegen in `src/features/room/roomData.ts` (der Besitzer hat entschieden, dass
sie im öffentlichen Repository stehen dürfen). Die App kopiert sie beim ersten Öffnen in die Tabellen `rooms`,
`room_versions`, `room_items`; spätere Änderungen an der Datei greifen erst über „Auf Werte aus der Datei zurücksetzen“
(Raum) bzw. „Ist-Zustand aus Datei laden“ (Version „Aktuell“, nach dem Entsperren). Die Trennwand ist als Einschnitt in
der Raumform enthalten, nicht als eigenes Objekt. Sync in `usePlanner.ts`: Möbel kommen direkt aus dem Realtime-Ereignis,
eigene Änderungen werden über `client_id` übersprungen, beim Ziehen wird höchstens alle 250 ms geschrieben.
Rückgängig/Wiederholen gilt je Gerät und Version und wird beim Versionswechsel geleert.
Weitwinkel in 3D (Knopf „0,5×“, `wide` in den Einstellungen je Handy): Blickwinkel 100 statt 45 Grad, Kamera rückt auf
den 0,4-fachen Abstand und darf bis 25 cm heran (`Rig` in `Scene3D.tsx`). Die geschätzte Steckdose „Südwand oben“
wurde aus `roomData.ts` entfernt; im gespeicherten Raum verschwindet sie erst über „Auf Werte aus der Datei zurücksetzen“.
Die Kleiderstangen stehen bündig an der grünen Westwand (x 0 bis 255), zur Ostseite sind ca. 31 frei.
Bedienung in 3D (`Gestures` in `Scene3D.tsx`, angelehnt an Karten-Apps): ein Finger schiebt die Ansicht oder zieht das
ausgewählte Möbel, zwei Finger zoomen, drehen (Ansicht oder ausgewähltes Bodenmöbel, rastet bei 90-Grad-Schritten ein)
und kippen. OrbitControls ist nur noch für die Maus da. Die Greif-Fläche des Betts reicht nur bis zur Matratze, sonst
verdeckt sie den Nachttisch. Möbel docken bündig an Nachbarn an (`snapToItems`, 6 cm, nur gerade stehende). Knopf
„Fertig“ hebt die Auswahl auf, Knopf „Möbel“ zeigt Stücke aus `baseItems()`, die in der Version fehlen (`missingItems`).
Favoriten im Katalog (`favorite: true` in `CATALOG`) stehen ganz oben. Erster Favorit: Boxbett 200 x 200 als eigener
3D-Typ `boxbed` (224 x 227, Liegehöhe 65, Kopfteil 112, Maße von der Produktseite des Händlers).

Kalender (`/kalender`, fünfter Tab): Monatsansicht mit Markern und Tagesliste, Agenda, Termine mit Wiederholung
(`rrule` als iCalendar-Regel) und Zuordnung über zwei Häkchen (`owner_id` leer = gemeinsam). Logik ohne React in
`src/features/calendar/`: `time.ts` (immer Europe/Berlin, Sommer-/Winterzeit), `recurrence.ts` (eigene Auflösung von
RRULE, bewusst ohne Bibliothek; unbekannte Sonderregeln wie BYSETPOS zeigen nur den ersten Termin), `ics.ts` (Einlesen),
`model.ts` (Vorkommen je Tag, Abgleich beim Import). Import: Jede Person hinterlegt Lese-Links in `calendar_sources`
(nur für sie selbst lesbar). Der Knopf ruft sie über `action: 'calendar'` der Edge Function ab (wegen CORS, ohne KI und
ohne Tageslimit), zeigt „X neu, Y geändert, Z gelöscht“ und übernimmt nach Bestätigung nach `calendar_events`.
Abgleich über UID und Inhalts-Prüfsumme (`ext_hash`), ein eindeutiger Index verhindert Duplikate. Importierte Termine
sind in der App nur lesbar. Termine außerhalb des gewählten Zeitraums werden beim Import aufgeräumt.
Ausnahmen eigener Serien stehen in `exdates`: Im Termin-Dialog als Liste von Tagen, beim Löschen eines Serientermins
fragt der Dialog „nur dieser Termin“ oder „alle“. Die Zeitpunkte werden bei jedem Speichern aus Tag und Uhrzeit der Serie
neu berechnet, damit sie nach einer geänderten Uhrzeit weiter passen.

Bewegung und Knöpfe (zentral in `src/index.css` und `src/components/ui.tsx`): Kurven als CSS-Variablen
(`--ease-out`, `--ease-in`, `--ease-in-out`), Blatt (`Sheet`) schließt über X, Hintergrund und Escape mit Animation,
Listen blenden nur kurz nach dem Öffnen versetzt ein (`useStagger`). Bausteine: `ActionButton` (Ladekreis im Knopf),
`HoldButton` (Halten zum Bestätigen, bisher nur „Erledigte löschen“), `DisabledReason`, `shake()`, `buzz()` (Vibrieren,
nur Android), CSS-Klasse `switch` für Ja/Nein. „Bewegung reduzieren“ schaltet alles ab. Dazu Fortschritt und Zähler
auf der Einkaufsliste, „Heute/Morgen“ im Kalender, Notizen nach Alter gruppiert.

TikTok-Werkzeug (`tools/tt2prompt.py`, Ablauf in `tools/tiktok.md`, Einrichtung per `einrichten.bat`): macht aus
einem TikTok-Link Standbilder und Text unter `tiktok/<id>/` (nicht im Repository) und daraus einen Umsetzungs-Prompt.
Braucht ffmpeg, yt-dlp und faster-whisper. Die Sprach-Erkennung scheitert unter Python 3.14, die Untertitel von
TikTok reichen meist. Mobbin und Refero bieten ihre Claude-Verbindung nur im Bezahl-Tarif an (abgelehnt), die
Mobbin-Website zeigt Screens auch kostenlos.

Offen, jeweils noch zu beobachten:
- Neue Animationen und Knöpfe: nur am PC mit der Attrappe geprüft, nicht am Handy. Nicht gesehen: Stern-Effekt,
  Hinweise unter grauen Knöpfen, Ladekreis in Aktion, Notiz-Gruppen.
- Raumplaner: Am Handy war der Boden einmal schwarz, am PC nicht nachstellbar. Vorsorglich wird der Boden ohne
  Lichtberechnung gezeichnet (`meshBasicMaterial`). Ob das die Ursache war, ist nicht bestätigt.
- Kalender-Import: nur mit der Attrappe geprüft. Mit echten Links von iCloud und Google ausprobieren, ebenso das
  Wischen zwischen Monaten am Handy.
- Raumplaner: Echtzeit zwischen zwei Geräten und die Geschwindigkeit auf iPhone und Android sind nur lokal mit der
  Attrappe geprüft (die kann kein Realtime). Mit beiden Handys ausprobieren.
- Am iPhone kam bei einem TikTok-Link einmal „0“ heraus. Vermutete Ursache behoben (leere Seite ging an die KI, keine
  Wiederholungen), aber nicht am iPhone bestätigt. Die Funktion protokolliert seitdem Zahlen je Import.
- Wie gut die KI Cups schätzt, ist mit echten Rezepten noch nicht geprüft.
- Prospekte: Qualität, Dauer und Kosten (geschätzt 0,50–1 € je Prospekt) mit echten PDFs noch nicht geprüft. Ob das
  Auslesen im Hintergrund in das Zeitlimit des Gratis-Plans passt, ebenfalls nicht.
- marktguru: Die AGB verbieten automatisches Auslesen. Der Besitzer hat per E-Mail um Erlaubnis gefragt, Antwort offen.
  Bis dahin nur PDF-Upload, kein Abruf von marktguru.
- TikTok und Pinterest übernehmen den Suchbegriff aus Links in der App nicht zuverlässig. Workaround: Begriff wird in die
  Zwischenablage kopiert. In den nativen Apps nicht bestätigt.

Bewusste Entscheidungen, die nicht neu aufgerollt werden sollten:
- **Login bleibt** und läuft nur über E-Mail und Passwort. Die Registrierung ist gesperrt, es gibt keine Einladungslinks.
- **Android:** Chrome meldet unter `joernsvw.github.io` „bereits installiert“, obwohl Crack laut `chrome://webapks` fehlt.
  Es betrifft die ganze Adresse. Der Besitzer nutzt eine Verknüpfung und will nichts Weiteres. Option, falls er es doch
  möchte: eigene Adresse über eine kostenlose GitHub-Organisation. Website-Daten dort nie löschen lassen, andere Apps
  (Training) speichern ihre Daten im selben Bereich.
- **Kalender ohne Export** (entschieden am 17.12.2026): Der Kalender-Tab holt Termine per Button über einen Lese-Link aus
  dem Handy-Kalender (am Samsung nur für Google-Kalender). In den Handy-Kalender zurückschreiben gibt es bewusst nicht:
  Als Web-App ginge das nur per .ics-Datei oder als abonnierter Kalender (Google holt den nur alle 12 bis 24 Stunden ab),
  eine native App bräuchte am iPhone einen Mac und ein Entwicklerkonto. Der Besitzer will nur, was mit einem Button geht,
  keine Dateien. Deshalb auch keine Erinnerungen: Die Web-App kann nicht selbst klingeln.
- **Keine Bildbearbeitung per KI:** Claude erzeugt keine Bilder, ein zweiter Dienst wäre kostenpflichtig, das wurde abgelehnt.
- **Rezeptmengen** bleiben im Original, die Umrechnung steht daneben. Erfunden wird nichts, außer jemand wünscht es
  ausdrücklich unter „Mit KI anpassen“.

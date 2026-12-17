---
description: TikTok-Link in einen Umsetzungs-Prompt fuer diese App umwandeln
argument-hint: <TikTok-URL oder Pfad zu einer Videodatei>
---

Wandle dieses TikTok-Video in einen Umsetzungs-Prompt fuer diese App um: $ARGUMENTS

1. Fuehre im Projektordner aus: `python tools/tt2prompt.py "$ARGUMENTS"`
   (unter Windows ggf. `py` statt `python`). Schlaegt der Download fehl, sag mir das kurz und bitte
   mich, das Video selbst zu speichern und den Dateipfad zu nennen. Keine anderen Downloader probieren.
2. Lies die erzeugte `tiktok/<id>/AUFTRAG.md` und sieh dir alle dort gelisteten Bilder unter
   `tiktok/<id>/frames/` an.
3. Sieh dir die Projektstruktur an, damit der Prompt zu den vorhandenen Tabs und Bausteinen passt.
4. Schreibe `tiktok/<id>/PROMPT.md` genau nach dem Abschnitt "Auftrag an Claude" in der AUFTRAG.md.
5. Zeig mir den Prompt und frag, ob du ihn umsetzen sollst. Vorher nichts am App-Code aendern.

#!/usr/bin/env python3
"""tt2prompt - TikTok-Link (oder lokale Videodatei) -> Material fuer einen Umsetzungs-Prompt.

Aufruf:
    python tt2prompt.py "<TikTok-URL>"
    python tt2prompt.py pfad/zum/video.mp4        (Fallback: selbst gespeichertes Video)

Ergebnis: Ordner tiktok/<id>/ mit
    video.mp4, video.info.json   Video + Metadaten (nur bei URL)
    transcript.txt               gesprochener Text mit Zeitmarken (Whisper, lokal)
    frames/f_001.jpg ...         Keyframes (Szenenwechsel + mind. alle 2 s, max. 24)
    AUFTRAG.md                   alles gebuendelt + Anweisung, daraus den Prompt zu schreiben

Voraussetzungen (alles kostenlos): ffmpeg, pip install -U "yt-dlp[default,curl-cffi]" faster-whisper
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

MAX_FRAMES = 24


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)


def download(url: str, out: Path) -> bool:
    base = [sys.executable, "-m", "yt_dlp", "-f", "b", "--no-playlist", "--write-info-json",
            "--write-subs", "--sub-langs", "all", "-o", str(out / "video.%(ext)s"), url]
    # erst mit Browser-Imitation, dann ohne (falls curl-cffi fehlt)
    for extra in (["--impersonate", "chrome"], []):
        r = run(base[:3] + extra + base[3:])
        if r.returncode == 0 and any(out.glob("video.*")):
            return True
        err = r.stderr.strip().splitlines()[-1:] or ["unbekannter Fehler"]
        print(f"  yt-dlp {'mit' if extra else 'ohne'} Impersonation fehlgeschlagen: {err[0]}")
    return False


def find_video(out: Path):
    for p in sorted(out.glob("video.*")):
        if p.suffix.lower() in (".mp4", ".mov", ".webm", ".mkv", ".m4v"):
            return p
    return None


def extract_frames(video: Path, out: Path) -> list:
    frames = out / "frames"
    if frames.exists():
        shutil.rmtree(frames)
    frames.mkdir()
    vf = ("select='eq(n,0)+gt(scene,0.2)+isnan(prev_selected_t)+gte(t-prev_selected_t,2)',"
          "scale=-2:960")
    r = run(["ffmpeg", "-y", "-i", str(video), "-vf", vf, "-fps_mode", "vfr", "-q:v", "3",
             str(frames / "f_%03d.jpg")])
    files = sorted(frames.glob("f_*.jpg"))
    if not files:
        print("  Keine Frames extrahiert:", r.stderr.strip().splitlines()[-1:] or "")
        return []
    if len(files) > MAX_FRAMES:  # gleichmaessig ausduennen
        keep = {files[round(i * (len(files) - 1) / (MAX_FRAMES - 1))] for i in range(MAX_FRAMES)}
        for f in files:
            if f not in keep:
                f.unlink()
        files = sorted(keep)
    return files


def transcribe(video: Path, out: Path, model: str) -> str:
    wav = out / "audio.wav"
    r = run(["ffmpeg", "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", str(wav)])
    if r.returncode != 0 or not wav.exists():
        return "(keine Tonspur gefunden)"
    try:
        from faster_whisper import WhisperModel
        segs, info = WhisperModel(model, device="cpu", compute_type="int8").transcribe(
            str(wav), vad_filter=True)
        lines = [f"[{s.start:.0f}s] {s.text.strip()}" for s in segs]
        text = "\n".join(lines) or "(kein gesprochener Text erkannt - vermutlich nur Musik)"
        text = f"(Sprache erkannt: {info.language})\n" + text
    except Exception as e:  # Whisper fehlt oder Modell nicht ladbar
        text = f"(Transkription nicht moeglich: {type(e).__name__}: {e})"
    finally:
        wav.unlink(missing_ok=True)
    return text


def subtitles(out: Path) -> str:
    parts = []
    for p in sorted(out.glob("video.*.vtt")) + sorted(out.glob("video.*.srt")):
        txt = [l.strip() for l in p.read_text(encoding="utf-8", errors="replace").splitlines()
               if l.strip() and "-->" not in l and not l.strip().isdigit() and l.strip() != "WEBVTT"]
        dedup = [l for i, l in enumerate(txt) if i == 0 or l != txt[i - 1]]
        parts.append(f"[{p.name}]\n" + "\n".join(dedup))
    return "\n\n".join(parts)


def main():
    ap = argparse.ArgumentParser(description="TikTok-Link -> Material fuer einen Umsetzungs-Prompt")
    ap.add_argument("quelle", help="TikTok-URL oder Pfad zu einer Videodatei")
    ap.add_argument("--out", default="tiktok", help="Zielordner (Standard: ./tiktok)")
    ap.add_argument("--model", default="small", help="Whisper-Modell (small, medium, large-v3-turbo)")
    a = ap.parse_args()

    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg fehlt. Windows: winget install Gyan.FFmpeg | macOS: brew install ffmpeg")

    is_url = a.quelle.startswith("http")
    if is_url:
        m = re.search(r"/(?:video|photo)/(\d+)", a.quelle)
        name = m.group(1) if m else re.sub(r"\W+", "_", a.quelle.split("//", 1)[1])[:40].strip("_")
    else:
        name = re.sub(r"\W+", "_", Path(a.quelle).stem)[:40] or "video"
    out = Path(a.out) / name
    out.mkdir(parents=True, exist_ok=True)

    print(f"[1/4] Video holen -> {out}")
    if is_url:
        if not download(a.quelle, out):
            sys.exit("\nDownload fehlgeschlagen. Erst `pip install -U yt-dlp` versuchen. Sonst Video in der "
                     "TikTok-App speichern und so aufrufen:\n    python tt2prompt.py pfad/zum/video.mp4")
    else:
        src = Path(a.quelle)
        if not src.is_file():
            sys.exit(f"Datei nicht gefunden: {src}")
        shutil.copy2(src, out / ("video" + src.suffix.lower()))
    video = find_video(out)
    if not video:
        sys.exit("Kein Video im Zielordner (Foto-Slideshow? Dann Bildschirmaufnahme als Datei uebergeben).")

    meta = {}
    info = out / "video.info.json"
    if info.exists():
        j = json.loads(info.read_text(encoding="utf-8"))
        meta = {"Titel": j.get("title"), "Beschreibung": j.get("description"),
                "Autor": j.get("uploader") or j.get("creator"), "Dauer (s)": j.get("duration"),
                "Hashtags": ", ".join(j.get("tags") or [])}

    print("[2/4] Keyframes extrahieren")
    frames = extract_frames(video, out)
    print(f"      {len(frames)} Frames")

    print("[3/4] Transkribieren (erster Lauf laedt das Whisper-Modell, ca. 0,5 GB)")
    transcript = transcribe(video, out, a.model)
    (out / "transcript.txt").write_text(transcript, encoding="utf-8")

    print("[4/4] AUFTRAG.md schreiben")
    subs = subtitles(out)
    md = [f"# TikTok-Auswertung {name}", "",
          f"Quelle: {a.quelle}", ""]
    if meta:
        md += ["## Metadaten"] + [f"- **{k}:** {v}" for k, v in meta.items() if v] + [""]
    md += ["## Transkript (gesprochen)", "```", transcript, "```", ""]
    if subs:
        md += ["## Untertitel aus TikTok", "```", subs, "```", ""]
    md += ["## Keyframes (bitte ALLE ansehen, in dieser Reihenfolge)"]
    md += [f"- frames/{f.name}" for f in frames] + [""]
    md += [AUFTRAG]
    (out / "AUFTRAG.md").write_text("\n".join(md), encoding="utf-8")
    print(f"\nFertig: {out / 'AUFTRAG.md'}")


AUFTRAG = """## Auftrag an Claude

Lies die Metadaten und das Transkript oben und sieh dir alle Keyframes an. Schreibe daraus EINEN
Umsetzungs-Prompt fuer meine App und speichere ihn als `PROMPT.md` in diesem Ordner. Noch nichts
umsetzen, nur den Prompt schreiben.

Der Prompt hat genau diese Abschnitte:

1. **Ziel** - was soll in meiner App entstehen, in 1-2 Saetzen
2. **Was das Video zeigt** - Ablauf Schritt fuer Schritt (Funktion, Rezept, Uebung ... je nach Inhalt)
3. **Umsetzung in meiner App** - in welchen Tab/Screen es gehoert, welche bestehenden Bausteine
   wiederverwendet werden (dazu vorher die Projektstruktur ansehen)
4. **UI-Details** - Aufbau, Elemente, Interaktionen, Zustaende; an MEIN bestehendes Design angepasst
5. **Daten** - welche Felder/Strukturen noetig sind, was synchronisiert wird
6. **Akzeptanzkriterien** - pruefbare Punkte, wann es fertig ist
7. **Offene Fragen** - alles, was aus dem Video nicht eindeutig hervorgeht

Regeln: Nur die Idee und Funktionsweise uebernehmen, kein fremdes Design, keine Texte, Bilder oder
Namen 1:1 kopieren. Unsicheres als Annahme kennzeichnen, nichts dazuerfinden.
"""

if __name__ == "__main__":
    main()

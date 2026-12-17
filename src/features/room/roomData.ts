// ZENTRALE RAUMDATEN des Raumplaners.
//
// Hier stehen die Startwerte: Raumform, Türen, Fenster, Steckdosen und der Ist-Zustand der Möbel ("Aktuell").
// Die App kopiert sie beim ersten Öffnen in die Datenbank. Spätere Änderungen an dieser Datei kommen erst an,
// wenn man in der App "Raum bearbeiten > Auf Datei-Stand zurücksetzen" bzw. bei der Version "Aktuell"
// "Ist-Zustand aus Datei laden" wählt. Kleine Korrekturen gehen einfacher direkt in der App.
//
// Koordinaten: Draufsicht, Ursprung in der Nordwest-Ecke (Ecke am Bett-Kopfteil). x läuft nach Osten, y nach Süden.
// Alle Maße in cm. Mit "ca." markierte Werte sind geschätzt.
import type { ItemProps, NewItem, RoomLayout } from './types'

const GREEN = '#3f5746'
const WHITE = '#f3f1ec'

export const DEFAULT_LAYOUT: RoomLayout = {
  // Eckpunkte der freien Bodenfläche im Uhrzeigersinn. Der Raum ist 404 breit und 415 lang.
  outline: [
    { x: 0, y: 0 }, //       1  Nordwest-Ecke am Bett
    { x: 238, y: 0 }, //     2  Trennwand, Bettseite. Die Trennwand ist ca. 10 dick (238 bis 248).
    { x: 238, y: 93 }, //    3  freies Ende der Trennwand, Bettseite
    { x: 248, y: 93 }, //    4  freies Ende der Trennwand, Eingangsseite
    { x: 248, y: -17 }, //   5  Trennwand an der Nordwand des Eingangsbereichs (liegt 17 weiter nördlich)
    { x: 404, y: -17 }, //   6  Nordost-Ecke
    { x: 404, y: 253 }, //   7  Ostwand trifft die Wand zum Nebenraum
    { x: 286, y: 253 }, //   8  Ecke des ausgesparten Blocks (118 x 162)
    { x: 286, y: 415 }, //   9  Südwand, rechtes Ende
    { x: 0, y: 415 }, //    10  Südwest-Ecke
  ],
  ceiling: 250, // ca., nicht gemessen
  wallThickness: 10,
  baseboard: { thickness: 2, height: 6 }, // Höhe ca.
  wallColor: WHITE,
  // Wand 0 = Nordwand der Bettnische (Eckpunkt 1 nach 2), Wand 9 = Westwand (Eckpunkt 10 nach 1).
  wallColors: { '0': GREEN, '9': GREEN },
  floorColor: '#d8c4a5',
  doors: [
    // Eingangstür: 50 Abstand zur Ostwand, Bänder auf der Ostseite, öffnet nach innen.
    { id: 'door-entry', name: 'Eingangstür', x1: 268, y1: -17, x2: 354, y2: -17, hinge: 'end', opensIn: true, maxAngle: 90, height: 200 },
    // Zweite Tür zum Nebenraum: nach dem 18 breiten Wandstück, mit Zarge ca. 100. Bänder auf der Ostseite (laut Foto).
    { id: 'door-side', name: 'Tür zum Nebenraum', x1: 304, y1: 253, x2: 404, y2: 253, hinge: 'end', opensIn: true, maxAngle: 90, height: 200 },
  ],
  windows: [
    // Breite ca. 136 (errechnet), Fensterbank auf ca. 90.
    { id: 'window-east', name: 'Fenster', x1: 404, y1: 68, x2: 404, y2: 204, sill: 90, height: 125 },
  ],
  radiators: [
    // Heizkörper unter dem Fenster, ca. 12 tief.
    { id: 'radiator-east', name: 'Heizkörper', x1: 404, y1: 68, x2: 404, y2: 204, depth: 12, bottom: 15, height: 62 },
  ],
  outlets: [
    { id: 'outlet-sw', name: 'Südwand links', x: 45, y: 415, height: 30 }, // ca.
    { id: 'outlet-desk', name: 'Südwand beim Schreibtisch', x: 262, y: 415, height: 30 }, // ca.
    { id: 'outlet-partition', name: 'Trennwand', x: 238, y: 70, height: 30 }, // ca.
  ],
  switches: [
    { id: 'switch-entry-1', name: 'Lichtschalter Eingang', x: 255, y: -17, height: 105 }, // ca.
    { id: 'switch-entry-2', name: 'Lichtschalter Eingang 2', x: 263, y: -17, height: 105 }, // ca.
    { id: 'switch-side', name: 'Lichtschalter Nebenraum-Tür', x: 295, y: 253, height: 105 }, // ca.
  ],
}

/** Möbel über ihren Bereich in der Draufsicht anlegen. rot: 0 = Rückseite im Norden, 90 = Osten, 180 = Süden, 270 = Westen. */
function floor(
  name: string,
  type: string,
  range: { x: [number, number]; y: [number, number] },
  h: number,
  color: string,
  rot = 0,
  props: ItemProps = {},
): NewItem {
  const spanX = range.x[1] - range.x[0]
  const spanY = range.y[1] - range.y[0]
  const turned = rot % 180 !== 0
  return {
    kind: 'floor',
    type,
    name,
    x: (range.x[0] + range.x[1]) / 2,
    y: (range.y[0] + range.y[1]) / 2,
    w: turned ? spanY : spanX,
    d: turned ? spanX : spanY,
    h,
    z: 0,
    rot,
    color,
    props,
  }
}

/** Ein Element der Kleiderstange an der Südwand: 85 breit, Kleidung ragt ca. 50 in den Raum, von ca. 95 bis 190 Höhe. */
function rail(x1: number): NewItem {
  return {
    kind: 'wall',
    type: 'rail',
    name: 'Kleiderstange',
    x: x1 + 42.5,
    y: 415 - 25,
    w: 85,
    d: 50,
    h: 95,
    z: 95,
    rot: 180,
    color: '#8d93a6',
    // clear 100 statt 95: Die Kommoden (100 hoch) stehen heute darunter, die Kleidung liegt dort auf.
    props: { railH: 185, railOff: 30, clear: 100, group: 'garderobe' },
  }
}

/** Ist-Zustand des Raums, wird als Version "Aktuell" angelegt. Bodenmöbel halten 2 cm Abstand zur Wand (Fußleiste). */
export function baseItems(): NewItem[] {
  return [
    floor('Bett', 'bed', { x: [2, 158], y: [2, 211] }, 38, '#33261f', 0, { headH: 100 }),
    floor('Nachttisch', 'box', { x: [185, 233], y: [2, 42] }, 67, WHITE),
    floor('Kommode links', 'dresser', { x: [22, 102], y: [365, 413] }, 100, WHITE, 180),
    floor('Kommode rechts', 'dresser', { x: [102, 182], y: [365, 413] }, 100, WHITE, 180),
    // clear: unter der Tischplatte ist Platz, zum Beispiel für den Mülleimer (ca.).
    floor('Schreibtisch', 'desk', { x: [236, 284], y: [275, 375] }, 76, WHITE, 90, { clear: 60 }),
    floor('Stuhl', 'chair', { x: [188, 233], y: [300, 345] }, 80, '#e7e2d8', 270), // ca.
    floor('Wäschesack', 'box', { x: [187, 232], y: [366, 411] }, 60, '#35534a'), // ca.
    // Mitte laut Maß bei x 50, mit 100 Breite stünde sie in der Wand: an die Fußleiste gerückt.
    floor('Monstera', 'plant', { x: [2, 102], y: [242, 327] }, 95, '#3d7a45'), // ca.
    floor('Mülleimer', 'box', { x: [254, 279], y: [280, 305] }, 35, '#2c2c2c'), // ca., unter dem Schreibtisch
    floor('Standventilator', 'fan', { x: [360, 400], y: [-10, 30] }, 120, '#d9d9d9'), // ca.
    {
      kind: 'wall',
      type: 'wall_mirror',
      name: 'Wandspiegel',
      x: 284,
      y: 325,
      w: 60,
      d: 4,
      h: 50,
      z: 100, // ca.
      rot: 90,
      color: '#bcd3dc',
      props: {},
    },
    // Garderobe: drei Elemente je 85, zusammen x 0 bis 255. Bündig an der grünen Westwand, zur Wand mit der
    // Nebenraum-Tür bleiben ca. 31 frei (laut Foto aus der Eingangstür).
    rail(0),
    rail(85),
    rail(170),
    {
      kind: 'ceiling',
      type: 'hanging_plant',
      name: 'Hängepflanze',
      x: 245, // ca., 37 vor dem Ende der Trennwand
      y: 130,
      w: 50,
      d: 50,
      h: 75, // Topf auf ca. 155
      z: 80, // Ranken hängen bis ca. 80 über dem Boden
      rot: 0,
      color: '#5c9a4f',
      props: { clear: 75 },
    },
  ]
}

export interface CatalogEntry extends Omit<NewItem, 'x' | 'y' | 'rot'> {
  key: string
  /** Favoriten stehen im Katalog ganz oben, zum Beispiel konkrete Möbel, die ihr kaufen wollt. */
  favorite?: boolean
  /** Kurze Zusatzzeile im Katalog. */
  note?: string
}

const entry = (
  key: string,
  name: string,
  type: string,
  w: number,
  d: number,
  h: number,
  color: string,
  extra: Partial<CatalogEntry> = {},
): CatalogEntry => ({ key, name, type, kind: 'floor', w, d, h, z: 0, color, props: {}, ...extra })

/** Vorgefertigte Möbel mit Standardmaßen. Alle Maße lassen sich nach dem Hinzufügen ändern. */
export const CATALOG: CatalogEntry[] = [
  // Boxbett mit gepolstertem Kopfteil und Bettkasten, Maße laut Produktseite des Händlers (Stand 17.12.2026):
  // gesamt ca. 224 x 227 x 112 (B x L x H), Liegefläche 200 x 200, Liegehöhe ca. 65, Kopfteil ca. 112.
  entry('boxbed-200', 'Boxbett 200 x 200 (Anthrazit)', 'boxbed', 224, 227, 65, '#4a4f58', {
    props: { headH: 112 },
    favorite: true,
    note: 'Gesamt 224 × 227, Kopfteil 112 hoch',
  }),
  entry('bed-140', 'Bett 140 x 200', 'bed', 150, 210, 40, '#6b5847', { props: { headH: 95 } }),
  entry('bed-160', 'Bett 160 x 200', 'bed', 170, 210, 40, '#6b5847', { props: { headH: 95 } }),
  entry('bed-180', 'Bett 180 x 200', 'bed', 190, 210, 40, '#6b5847', { props: { headH: 95 } }),
  entry('nightstand', 'Nachttisch', 'box', 45, 40, 55, WHITE),
  entry('wardrobe', 'Kleiderschrank', 'box', 150, 60, 200, WHITE),
  entry('dresser', 'Kommode', 'dresser', 80, 48, 100, WHITE),
  entry('desk', 'Schreibtisch', 'desk', 120, 60, 75, WHITE, { props: { clear: 60 } }),
  entry('chair', 'Stuhl', 'chair', 45, 45, 85, '#e7e2d8'),
  entry('shelf', 'Regal', 'box', 80, 30, 180, WHITE),
  entry('armchair', 'Sessel', 'armchair', 80, 85, 90, '#9aa58f'),
  entry('mirror', 'Standspiegel', 'box', 50, 35, 160, '#bcd3dc'),
  entry('wall-mirror', 'Wandspiegel', 'wall_mirror', 60, 4, 90, '#bcd3dc', { kind: 'wall', z: 80 }),
  entry('rug', 'Teppich', 'rug', 160, 230, 1, '#c9b79c'),
  entry('plant', 'Pflanze', 'plant', 50, 50, 120, '#3d7a45'),
  entry('lamp', 'Stehlampe', 'lamp', 35, 35, 150, '#e9d9a6'),
  entry('rail', 'Kleiderstangen-Element', 'rail', 85, 50, 95, '#8d93a6', {
    kind: 'wall',
    z: 95,
    props: { railH: 185, railOff: 30, clear: 95, group: 'garderobe' },
  }),
  entry('hanging-plant', 'Hängepflanze', 'hanging_plant', 50, 50, 75, '#5c9a4f', { kind: 'ceiling', z: 80, props: { clear: 75 } }),
]

export const COLORS = [WHITE, '#d9d9d9', '#8d93a6', '#2c2c2c', '#33261f', '#6b5847', '#c9b79c', '#e9d9a6', '#9aa58f', '#3d7a45', '#35534a', '#bcd3dc', '#b3564a']

// Alle Maße in cm. Draufsicht: x läuft nach Osten, y nach Süden.

export interface Pt {
  x: number
  y: number
}

export interface Door {
  id: string
  name: string
  x1: number
  y1: number
  x2: number
  y2: number
  /** An welchem Ende die Bänder sitzen: 'start' = (x1,y1), 'end' = (x2,y2). */
  hinge: 'start' | 'end'
  /** true: Die Tür schwenkt in dieses Zimmer und sperrt dort Fläche. */
  opensIn: boolean
  maxAngle: number
  height: number
}

export interface WindowDef {
  id: string
  name: string
  x1: number
  y1: number
  x2: number
  y2: number
  /** Höhe der Fensterbank über dem Boden. */
  sill: number
  height: number
}

export interface Radiator {
  id: string
  name: string
  x1: number
  y1: number
  x2: number
  y2: number
  depth: number
  bottom: number
  height: number
}

/** Steckdose oder Lichtschalter: ein Punkt an der Wand. */
export interface WallMark {
  id: string
  name: string
  x: number
  y: number
  height: number
}

export interface RoomLayout {
  /** Eckpunkte der freien Bodenfläche im Uhrzeigersinn. Die Trennwand ist als Einschnitt enthalten. */
  outline: Pt[]
  ceiling: number
  wallThickness: number
  baseboard: { thickness: number; height: number }
  wallColor: string
  /** Abweichende Wandfarben, Schlüssel = Nummer der Wand (0 = von Eckpunkt 1 zu Eckpunkt 2). */
  wallColors: Record<string, string>
  floorColor: string
  doors: Door[]
  windows: WindowDef[]
  radiators: Radiator[]
  outlets: WallMark[]
  switches: WallMark[]
}

export type ItemKind = 'floor' | 'wall' | 'ceiling'

export interface ItemProps {
  /** Bis zu dieser Höhe dürfen andere Möbel darunter stehen. */
  clear?: number
  /** Bett: Höhe des Kopfteils. */
  headH?: number
  /** Kleiderstange: Höhe der Stange und Abstand der Stange zur Wand. */
  railH?: number
  railOff?: number
  /** Elemente mit derselben Gruppe lassen sich gemeinsam verschieben. */
  group?: string
}

export interface RoomItem {
  id: string
  household_id: string
  version_id: string
  kind: ItemKind
  /** Bestimmt die Form in 3D, zum Beispiel 'bed', 'rail' oder 'box'. */
  type: string
  name: string
  /** Mitte der Grundfläche. */
  x: number
  y: number
  /** Breite, Tiefe, Höhe. Die Rückseite zeigt bei Drehung 0 nach Norden. */
  w: number
  d: number
  h: number
  /** Unterkante über dem Boden (nur Wand- und Deckenobjekte). */
  z: number
  /** Drehung in Grad, im Uhrzeigersinn. */
  rot: number
  color: string
  props: ItemProps
  sort_order: number
}

export type NewItem = Omit<RoomItem, 'id' | 'household_id' | 'version_id' | 'sort_order'>

export interface RoomVersion {
  id: string
  household_id: string
  name: string
  is_base: boolean
  sort_order: number
  created_at: string
}

export type ItemStatus = 'collision' | 'warn'

export interface MoveOptions {
  /** Rasterweite in cm, 0 = aus. */
  grid: number
  snapWalls: boolean
}

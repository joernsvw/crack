import type { RoomGeo, WallDistance } from './geometry'
import type { ItemStatus, RoomItem } from './types'

/** Gemeinsame Schnittstelle der 3D-Ansicht und der 2D-Draufsicht. */
export interface ViewProps {
  room: RoomGeo
  items: RoomItem[]
  selectedId: string | null
  status: Record<string, ItemStatus>
  coveredOutlets: string[]
  /** Abstände des ausgewählten Möbels zu den Wänden. */
  distances: WallDistance[]
  canEdit: boolean
  labels: boolean
  /** Weitwinkel wie die 0,5x-Linse am Handy: Man steht nah dran und sieht trotzdem die ganze Wand. Nur in 3D. */
  wide: boolean
  onSelect: (id: string | null) => void
  onDragStart: (id: string) => void
  /** Gewünschte neue Mitte des Möbels in cm. Die Regeln (Wände, Raster) wendet der Planer an. */
  onDrag: (id: string, x: number, y: number) => void
  onDragEnd: () => void
  /** Drehen des ausgewählten Bodenmöbels mit zwei Fingern (nur 3D). Winkel in Grad. */
  onRotateStart?: (id: string) => void
  onRotate?: (id: string, rot: number) => void
  onRotateEnd?: () => void
}

export const STATUS_COLOR = { collision: '#d9382b', warn: '#e08a2b', selected: '#3f7d58' }

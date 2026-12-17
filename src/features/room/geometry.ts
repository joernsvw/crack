// Reine Rechenlogik des Raumplaners: Wände, Abstände, Einrasten, Kollisionen. Ohne React, damit sie testbar bleibt.
import type { Door, ItemStatus, MoveOptions, Pt, Radiator, RoomItem, RoomLayout, WallMark, WindowDef } from './types'

type Box = Pick<RoomItem, 'x' | 'y' | 'w' | 'd' | 'rot'>

const EPS = 1e-6
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const along = (a: Pt, dir: Pt, k: number): Pt => ({ x: a.x + dir.x * k, y: a.y + dir.y * k })
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x
const rad = (deg: number) => (deg * Math.PI) / 180

export interface Edge {
  i: number
  a: Pt
  b: Pt
  len: number
  dir: Pt
  /** Zeigt ins Zimmer. */
  nIn: Pt
  /** Wand, hinter der wieder Zimmer liegt (Trennwand). */
  inner: boolean
  /** Stirnseite einer Trennwand: bekommt keinen eigenen Wandkörper. */
  cap: boolean
  thickness: number
  extA: number
  extB: number
  color: string
}

export interface Placed<T> {
  def: T
  edge: number
  t1: number
  t2: number
}

export interface PlacedDoor extends Placed<Door> {
  hinge: Pt
  free: Pt
  /** Ecke der Tür bei voller Öffnung, null wenn sie nach außen aufgeht. */
  open: Pt | null
}

export interface PlacedMark {
  def: WallMark
  edge: number
  t: number
  at: Pt
}

export interface Zone {
  id: string
  kind: 'door' | 'radiator'
  name: string
  poly: Pt[]
}

export interface RoomGeo {
  layout: RoomLayout
  outline: Pt[]
  edges: Edge[]
  doors: PlacedDoor[]
  windows: Placed<WindowDef>[]
  radiators: Placed<Radiator>[]
  outlets: PlacedMark[]
  switches: PlacedMark[]
  zones: Zone[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  /** Mindestabstand der Möbel zur Wand (Dicke der Fußleiste). */
  gap: number
}

export interface WallDistance {
  from: Pt
  to: Pt
  dist: number
  label: string
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function segHit(p: Pt, p2: Pt, q: Pt, q2: Pt): boolean {
  const r = sub(p2, p)
  const s = sub(q2, q)
  const den = cross(r, s)
  if (Math.abs(den) < 1e-9) return false
  const qp = sub(q, p)
  const t = cross(qp, s) / den
  const u = cross(qp, r) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
}

function distPointSeg(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2))
  return Math.hypot(p.x - (a.x + ab.x * t), p.y - (a.y + ab.y * t))
}

function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segHit(a, b, c, d)) return 0
  return Math.min(distPointSeg(a, c, d), distPointSeg(b, c, d), distPointSeg(c, a, b), distPointSeg(d, a, b))
}

/** Abstand eines Rechtecks (vier Ecken) zu einer Strecke, 0 bei Berührung oder Überdeckung. */
function rectSegDist(rect: Pt[], a: Pt, b: Pt): number {
  if (pointInPolygon(a, rect) || pointInPolygon(b, rect)) return 0
  let best = Infinity
  for (let i = 0; i < rect.length; i++) best = Math.min(best, segSegDist(rect[i], rect[(i + 1) % rect.length], a, b))
  return best
}

function distPointRect(p: Pt, rect: Pt[]): number {
  if (pointInPolygon(p, rect)) return 0
  let best = Infinity
  for (let i = 0; i < rect.length; i++) best = Math.min(best, distPointSeg(p, rect[i], rect[(i + 1) % rect.length]))
  return best
}

/** Strahl ab o in Richtung d: Entfernung bis zur Strecke a-b oder null. */
function raySeg(o: Pt, d: Pt, a: Pt, b: Pt): number | null {
  const s = sub(b, a)
  const den = cross(d, s)
  if (Math.abs(den) < 1e-9) return null
  const ao = sub(a, o)
  const t = cross(ao, s) / den
  const u = cross(ao, d) / den
  return t > EPS && u >= -1e-9 && u <= 1 + 1e-9 ? t : null
}

function rayToWalls(edges: { a: Pt; b: Pt }[], o: Pt, d: Pt, skip = -1): number | null {
  let best: number | null = null
  edges.forEach((edge, i) => {
    if (i === skip) return
    const t = raySeg(o, d, edge.a, edge.b)
    if (t !== null && (best === null || t < best)) best = t
  })
  return best
}

export function axes(rot: number): { ux: Pt; uy: Pt } {
  const r = rad(rot)
  const c = Math.cos(r)
  const s = Math.sin(r)
  return { ux: { x: c, y: s }, uy: { x: -s, y: c } }
}

/** Ecken der Grundfläche: hinten links, hinten rechts, vorn rechts, vorn links. */
export function corners(item: Box, at: Pt = item): Pt[] {
  const { ux, uy } = axes(item.rot)
  const hw = item.w / 2
  const hd = item.d / 2
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, ly]) => ({ x: at.x + ux.x * lx + uy.x * ly, y: at.y + ux.y * lx + uy.y * ly }))
}

/** Überlappen sich zwei konvexe Flächen um mehr als eps? Bloßes Berühren zählt nicht. */
export function convexOverlap(a: Pt[], b: Pt[], eps = 0.5): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length], poly[i])
      const axis = { x: -e.y, y: e.x }
      const l = Math.hypot(axis.x, axis.y)
      if (l < 1e-9) continue
      const pa = a.map((p) => dot(p, axis) / l)
      const pb = b.map((p) => dot(p, axis) / l)
      if (Math.max(...pa) - Math.min(...pb) < eps || Math.max(...pb) - Math.min(...pa) < eps) return false
    }
  }
  return true
}

function nearestEdge(edges: Edge[], p: Pt, minLen = 0): Edge {
  let best = edges[0]
  let bestDist = Infinity
  for (const edge of edges) {
    if (edge.len < minLen) continue
    const dist = distPointSeg(p, edge.a, edge.b)
    if (dist < bestDist) {
      best = edge
      bestDist = dist
    }
  }
  return best
}

export function buildRoom(layout: RoomLayout): RoomGeo {
  let outline = layout.outline.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }))
  // Die Logik erwartet den Uhrzeigersinn (auf dem Bildschirm, y nach unten).
  const area = outline.reduce((sum, p, i) => sum + cross(p, outline[(i + 1) % outline.length]), 0)
  if (area < 0) outline = [...outline].reverse()

  const n = outline.length
  const T = layout.wallThickness
  const edges: Edge[] = outline.map((a, i) => {
    const b = outline[(i + 1) % n]
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
    return {
      i,
      a,
      b,
      len,
      dir,
      nIn: { x: -dir.y, y: dir.x },
      inner: false,
      cap: false,
      thickness: T,
      extA: 0,
      extB: 0,
      color: layout.wallColors[String(i)] ?? layout.wallColor,
    }
  })

  for (const edge of edges) {
    const mid = along(edge.a, edge.dir, edge.len / 2)
    const out = { x: -edge.nIn.x, y: -edge.nIn.y }
    if (pointInPolygon(along(mid, out, T + 1), outline)) {
      edge.inner = true
      const hit = rayToWalls(edges, mid, out, edge.i)
      edge.thickness = hit ? hit / 2 : T
    }
  }
  for (const edge of edges) {
    const prev = edges[(edge.i + n - 1) % n]
    const next = edges[(edge.i + 1) % n]
    edge.cap = !edge.inner && prev.inner && next.inner
    // An Außenecken die Wand verlängern, damit keine Lücke bleibt.
    const convexA = cross(prev.dir, edge.dir) > 0
    const convexB = cross(edge.dir, next.dir) > 0
    edge.extA = convexA && (edge.inner || !prev.inner) ? T : 0
    edge.extB = convexB && (edge.inner || !next.inner) ? T : 0
  }

  const span = <D extends { x1: number; y1: number; x2: number; y2: number }>(def: D): Placed<D> => {
    const edge = nearestEdge(edges, { x: (def.x1 + def.x2) / 2, y: (def.y1 + def.y2) / 2 })
    const ta = dot(sub({ x: def.x1, y: def.y1 }, edge.a), edge.dir)
    const tb = dot(sub({ x: def.x2, y: def.y2 }, edge.a), edge.dir)
    return { def, edge: edge.i, t1: Math.min(ta, tb), t2: Math.max(ta, tb) }
  }
  const mark = (def: WallMark): PlacedMark => {
    const edge = nearestEdge(edges, def)
    const t = Math.max(0, Math.min(edge.len, dot(sub(def, edge.a), edge.dir)))
    return { def, edge: edge.i, t, at: along(edge.a, edge.dir, t) }
  }

  const zones: Zone[] = []
  const doors: PlacedDoor[] = layout.doors.map((def) => {
    const placed = span(def)
    const edge = edges[placed.edge]
    const p1 = { x: def.x1, y: def.y1 }
    const p2 = { x: def.x2, y: def.y2 }
    const hinge = def.hinge === 'start' ? p1 : p2
    const free = def.hinge === 'start' ? p2 : p1
    const radius = Math.hypot(free.x - hinge.x, free.y - hinge.y) || 1
    const closed = { x: (free.x - hinge.x) / radius, y: (free.y - hinge.y) / radius }
    const at = (deg: number): Pt => {
      const c = Math.cos(rad(deg)) * radius
      const s = Math.sin(rad(deg)) * radius
      return { x: hinge.x + closed.x * c + edge.nIn.x * s, y: hinge.y + closed.y * c + edge.nIn.y * s }
    }
    let open: Pt | null = null
    if (def.opensIn && def.maxAngle > 0) {
      const max = Math.min(def.maxAngle, 180)
      const poly = [hinge]
      for (let deg = 0; deg < max; deg += 10) poly.push(at(deg))
      poly.push(at(max))
      open = at(max)
      zones.push({ id: def.id, kind: 'door', name: def.name, poly })
    }
    return { ...placed, hinge, free, open }
  })
  const radiators = layout.radiators.map((def) => {
    const placed = span(def)
    const edge = edges[placed.edge]
    const a = along(edge.a, edge.dir, placed.t1)
    const b = along(edge.a, edge.dir, placed.t2)
    zones.push({ id: def.id, kind: 'radiator', name: def.name, poly: [a, b, along(b, edge.nIn, def.depth), along(a, edge.nIn, def.depth)] })
    return placed
  })

  const xs = outline.map((p) => p.x)
  const ys = outline.map((p) => p.y)
  return {
    layout,
    outline,
    edges,
    doors,
    windows: layout.windows.map(span),
    radiators,
    outlets: layout.outlets.map(mark),
    switches: layout.switches.map(mark),
    zones,
    bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
    gap: layout.baseboard.thickness,
  }
}

/** Steht die Grundfläche ganz im Zimmer und hält den Abstand zu allen Wänden ein? */
export function fitsRoom(room: RoomGeo, rect: Pt[], gap = room.gap): boolean {
  if (!rect.every((p) => pointInPolygon(p, room.outline))) return false
  return room.edges.every((edge) => rectSegDist(rect, edge.a, edge.b) >= gap - EPS)
}

function shiftToWalls(room: RoomGeo, item: Box, center: Pt, threshold: number | null): Pt {
  let c = center
  for (let pass = 0; pass < 3; pass++) {
    for (const edge of room.edges) {
      const rect = corners(item, c)
      const t = rect.map((p) => dot(sub(p, edge.a), edge.dir))
      if (Math.max(...t) < 0 || Math.min(...t) > edge.len) continue
      const dist = Math.min(...rect.map((p) => dot(sub(p, edge.a), edge.nIn)))
      // threshold null: nur herausschieben, was in der Wand steckt.
      const move = threshold === null ? dist < room.gap && dist > -Math.max(item.w, item.d) : Math.abs(dist - room.gap) <= threshold
      if (move) c = along(c, edge.nIn, room.gap - dist)
    }
  }
  return c
}

/** Schiebt ein Möbel, das nach dem Drehen oder Vergrößern in der Wand steckt, zurück ins Zimmer. */
export function pushInside(room: RoomGeo, item: Box): Pt {
  return shiftToWalls(room, item, item, null)
}

const WALL_SNAP = 7
const ITEM_SNAP = 6

const straight = (rot: number) => Math.abs((((rot % 90) + 90) % 90)) < 0.5 || Math.abs((((rot % 90) + 90) % 90) - 90) < 0.5

function span(rect: Pt[]) {
  const xs = rect.map((p) => p.x)
  const ys = rect.map((p) => p.y)
  return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) }
}

/**
 * Andocken an andere Möbel: Liegt eine Kante höchstens ein paar cm neben der Kante eines Nachbarn, rückt das Möbel
 * bündig heran. Dazu richtet es sich an dessen Vorder- oder Hinterkante aus, wenn die fast auf einer Linie liegen.
 * Gilt nur für gerade stehende Möbel (0, 90, 180, 270 Grad).
 */
export function snapToItems(item: Box, center: Pt, others: Box[], threshold = ITEM_SNAP): Pt {
  if (!straight(item.rot)) return center
  const own = span(corners(item, center))
  let dx: number | null = null
  let dy: number | null = null
  const closer = (current: number | null, next: number) => (Math.abs(next) <= threshold && (current === null || Math.abs(next) < Math.abs(current)) ? next : current)
  for (const other of others) {
    if (!straight(other.rot)) continue
    const o = span(corners(other))
    const overlapY = own.y1 < o.y2 + threshold && own.y2 > o.y1 - threshold
    const overlapX = own.x1 < o.x2 + threshold && own.x2 > o.x1 - threshold
    if (overlapY) {
      // Seite an Seite
      dx = closer(dx, o.x2 - own.x1)
      dx = closer(dx, o.x1 - own.x2)
    }
    if (overlapX) {
      dy = closer(dy, o.y2 - own.y1)
      dy = closer(dy, o.y1 - own.y2)
    }
    // Stehen sie nebeneinander, auch die Kanten quer dazu auf eine Linie bringen.
    if (overlapY && Math.abs(Math.min(Math.abs(o.x2 - own.x1), Math.abs(o.x1 - own.x2))) <= threshold) {
      dy = closer(dy, o.y1 - own.y1)
      dy = closer(dy, o.y2 - own.y2)
    }
    if (overlapX && Math.abs(Math.min(Math.abs(o.y2 - own.y1), Math.abs(o.y1 - own.y2))) <= threshold) {
      dx = closer(dx, o.x1 - own.x1)
      dx = closer(dx, o.x2 - own.x2)
    }
  }
  return { x: center.x + (dx ?? 0), y: center.y + (dy ?? 0) }
}

/** Neue Mitte eines Bodenmöbels beim Ziehen: Raster, Einrasten an Wänden und Möbeln, nie durch die Wand. */
export function moveFloor(room: RoomGeo, item: Box, desired: Pt, options: MoveOptions, others: Box[] = []): Pt {
  const last = { x: item.x, y: item.y }
  let c = desired
  if (options.grid > 0) {
    const rect = corners(item, c)
    const minX = Math.min(...rect.map((p) => p.x))
    const minY = Math.min(...rect.map((p) => p.y))
    c = {
      x: c.x + Math.round(minX / options.grid) * options.grid - minX,
      y: c.y + Math.round(minY / options.grid) * options.grid - minY,
    }
  }
  if (options.snapWalls) c = shiftToWalls(room, item, c, WALL_SNAP)
  if (others.length > 0) c = snapToItems(item, c, others)
  const fits = (p: Pt) => fitsRoom(room, corners(item, p))
  if (fits(c)) return c
  // Steht das Möbel schon ungültig, darf es frei bewegt werden, sonst ließe es sich nicht retten.
  if (!fits(last)) return c
  // In kleinen Schritten zum Ziel gehen und an Wänden entlanggleiten, statt hängen zu bleiben.
  let p = last
  const steps = Math.max(1, Math.ceil(Math.hypot(c.x - last.x, c.y - last.y) / 4))
  for (let i = 1; i <= steps; i++) {
    const target = { x: last.x + ((c.x - last.x) * i) / steps, y: last.y + ((c.y - last.y) * i) / steps }
    const next = [target, { x: target.x, y: p.y }, { x: p.x, y: target.y }].find(fits)
    if (next) p = next
  }
  // Das letzte Stück bis an die Fußleiste.
  const flush = shiftToWalls(room, item, p, 5)
  return fits(flush) ? flush : p
}

/** Deckenobjekte: frei verschiebbar, die Mitte bleibt im Zimmer. */
export function moveCeiling(room: RoomGeo, item: Box, desired: Pt, options: MoveOptions): Pt {
  const c =
    options.grid > 0
      ? { x: Math.round(desired.x / options.grid) * options.grid, y: Math.round(desired.y / options.grid) * options.grid }
      : desired
  return pointInPolygon(c, room.outline) ? c : { x: item.x, y: item.y }
}

/** Wo ein Wandobjekt hängt: Wand und Position seiner Mitte entlang der Wand. */
export function wallPos(room: RoomGeo, item: Box): { edge: number; t: number } {
  const { uy } = axes(item.rot)
  const back = along(item, uy, -item.d / 2)
  const edge = nearestEdge(room.edges, back)
  return { edge: edge.i, t: dot(sub(back, edge.a), edge.dir) }
}

function onWall(edge: Edge, t: number, item: Box): Pt & { rot: number } {
  const p = along(along(edge.a, edge.dir, t), edge.nIn, item.d / 2)
  const rot = (Math.round((Math.atan2(-edge.nIn.x, edge.nIn.y) * 180) / Math.PI) + 360) % 360
  return { x: p.x, y: p.y, rot }
}

export interface WallMember<T extends Box> {
  item: T
  /** Versatz entlang der Wand gegenüber dem gezogenen Element. */
  offset: number
}

/**
 * Wandobjekte gleiten nur an Wänden entlang. members enthält das gezogene Element (offset 0) und alles, was mitwandert.
 * stops sind Kanten anderer Wandobjekte, an denen das gezogene Element andockt.
 */
export function moveWall<T extends Box>(room: RoomGeo, members: WallMember<T>[], desired: Pt, neighbours: Box[] = []): T[] {
  const before = Math.max(...members.map((m) => m.item.w / 2 - m.offset))
  const after = Math.max(...members.map((m) => m.item.w / 2 + m.offset))
  const lead = members.find((m) => m.offset === 0) ?? members[0]
  const edge = nearestEdge(room.edges, along(desired, axes(lead.item.rot).uy, -lead.item.d / 2), before + after)
  if (edge.len < before + after - EPS) return members.map((m) => m.item)
  let t = dot(sub(desired, edge.a), edge.dir)
  for (const other of neighbours) {
    const pos = wallPos(room, other)
    if (pos.edge !== edge.i) continue
    for (const stop of [pos.t - other.w / 2 - after, pos.t + other.w / 2 + before]) {
      if (Math.abs(stop - t) <= WALL_SNAP) t = stop
    }
  }
  t = Math.max(before, Math.min(edge.len - after, t))
  return members.map((m) => ({ ...m.item, ...onWall(edge, t + m.offset, m.item) }))
}

/** Hängt ein Wandobjekt an die nächstgelegene Wand (nach dem Anlegen oder einer Maßänderung). */
export function attachToWall<T extends Box>(room: RoomGeo, item: T): T {
  return moveWall(room, [{ item, offset: 0 }], item)[0]
}

const clearOf = (item: RoomItem) => item.props.clear ?? (item.kind === 'floor' ? 0 : item.z)
const isFlat = (item: RoomItem) => item.kind === 'floor' && (item.type === 'rug' || item.h <= 3)

export interface Analysis {
  status: Record<string, ItemStatus>
  hints: string[]
  coveredOutlets: string[]
}

/** Prüft eine Version: Kollisionen (rot) und Hinweise (Türschwenk, Heizkörper, verdeckte Steckdosen). */
export function analyze(room: RoomGeo, items: RoomItem[]): Analysis {
  const status: Record<string, ItemStatus> = {}
  const hints: string[] = []
  const coveredOutlets: string[] = []
  const rects = new Map(items.map((item) => [item.id, corners(item)]))
  const collide = (item: RoomItem) => (status[item.id] = 'collision')
  const warn = (item: RoomItem) => (status[item.id] ??= 'warn')

  for (const item of items) {
    if (item.kind === 'floor' && !fitsRoom(room, rects.get(item.id)!)) {
      collide(item)
      hints.push(`${item.name} steht in der Wand oder zu dicht daran.`)
    }
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]
      const b = items[j]
      if (a.kind !== 'floor' && b.kind !== 'floor') continue
      if (isFlat(a) || isFlat(b)) continue
      if (a.h <= clearOf(b) || b.h <= clearOf(a)) continue
      if (!convexOverlap(rects.get(a.id)!, rects.get(b.id)!)) continue
      collide(a)
      collide(b)
      hints.push(
        a.kind === 'floor' && b.kind === 'floor'
          ? `${a.name} und ${b.name} überlappen sich.`
          : `${a.kind === 'floor' ? a.name : b.name} ist zu hoch für den Platz unter ${a.kind === 'floor' ? b.name : a.name}.`,
      )
    }
  }
  for (const item of items) {
    if (item.kind !== 'floor' || isFlat(item)) continue
    const rect = rects.get(item.id)!
    for (const zone of room.zones) {
      if (!convexOverlap(rect, zone.poly)) continue
      warn(item)
      hints.push(zone.kind === 'door' ? `${item.name} steht im Schwenkbereich: ${zone.name}.` : `${item.name} steht vor dem Heizkörper.`)
    }
  }
  for (const outlet of room.outlets) {
    const blocker = items
      .filter(
        (item) =>
          !isFlat(item) &&
          (item.kind === 'floor' ? item.h >= outlet.def.height : item.z <= outlet.def.height && item.z + item.h >= outlet.def.height),
      )
      .map((item) => ({ item, dist: distPointRect(outlet.at, rects.get(item.id)!) }))
      .filter((entry) => entry.dist <= 8)
      .sort((a, b) => a.dist - b.dist)[0]?.item
    if (!blocker) continue
    coveredOutlets.push(outlet.def.id)
    warn(blocker)
    hints.push(`${blocker.name} verdeckt die Steckdose „${outlet.def.name}“.`)
  }
  return { status, hints, coveredOutlets }
}

const COMPASS = ['O', 'S', 'W', 'N']

/** Abstand jeder Seite des Möbels zur nächsten Wand, gemessen ab der Seitenmitte. */
export function wallDistances(room: RoomGeo, item: Box): WallDistance[] {
  const { ux, uy } = axes(item.rot)
  const sides = [
    { n: { x: -uy.x, y: -uy.y }, half: item.d / 2 },
    { n: ux, half: item.w / 2 },
    { n: uy, half: item.d / 2 },
    { n: { x: -ux.x, y: -ux.y }, half: item.w / 2 },
  ]
  const result: WallDistance[] = []
  for (const side of sides) {
    const from = along(item, side.n, side.half)
    // Ein Punkt knapp innerhalb, damit ein Möbel direkt an der Wand trotzdem 0 liefert.
    const start = along(from, side.n, -0.01)
    if (!pointInPolygon(start, room.outline)) continue
    const hit = rayToWalls(room.edges, start, side.n)
    if (hit === null) continue
    const dist = Math.max(0, hit - 0.01)
    const angle = (Math.atan2(side.n.y, side.n.x) * 180) / Math.PI
    result.push({ from, to: along(from, side.n, dist), dist: Math.round(dist), label: COMPASS[((Math.round(angle / 90) % 4) + 4) % 4] })
  }
  return result
}

/** Freier Platz für ein neues Möbel: möglichst nah an der Raummitte, ohne Überlappung. */
export function findFreeSpot(room: RoomGeo, item: Box, others: Box[]): Pt {
  const { minX, minY, maxX, maxY } = room.bounds
  const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
  const taken = others.map((other) => corners(other))
  let best: Pt | null = null
  let bestDist = Infinity
  for (let x = minX; x <= maxX; x += 10) {
    for (let y = minY; y <= maxY; y += 10) {
      const dist = Math.hypot(x - center.x, y - center.y)
      if (dist >= bestDist) continue
      const rect = corners(item, { x, y })
      if (!fitsRoom(room, rect) || taken.some((other) => convexOverlap(rect, other))) continue
      if (room.zones.some((zone) => convexOverlap(rect, zone.poly))) continue
      best = { x, y }
      bestDist = dist
    }
  }
  return best ?? center
}

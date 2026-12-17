import { describe, expect, it } from 'vitest'
import {
  analyze,
  attachToWall,
  buildRoom,
  corners,
  findFreeSpot,
  fitsRoom,
  moveCeiling,
  moveFloor,
  moveWall,
  pointInPolygon,
  pushInside,
  wallDistances,
  wallPos,
  snapToItems,
} from './geometry'
import { baseItems, CATALOG, DEFAULT_LAYOUT } from './roomData'
import type { RoomItem } from './types'

const room = buildRoom(DEFAULT_LAYOUT)
const items: RoomItem[] = baseItems().map((item, i) => ({ ...item, id: `i${i}`, household_id: 'h', version_id: 'v', sort_order: i }))
const byName = (name: string) => items.find((item) => item.name === name)!
const free = { grid: 0, snapWalls: false }

describe('Raumform', () => {
  it('kennt Nebenraum und Trennwand als nicht begehbar', () => {
    expect(pointInPolygon({ x: 100, y: 100 }, room.outline)).toBe(true)
    expect(pointInPolygon({ x: 300, y: -10 }, room.outline)).toBe(true)
    expect(pointInPolygon({ x: 350, y: 300 }, room.outline)).toBe(false)
    expect(pointInPolygon({ x: 243, y: 50 }, room.outline)).toBe(false)
    expect(pointInPolygon({ x: 243, y: 100 }, room.outline)).toBe(true)
  })

  it('erkennt die Trennwand als Innenwand mit halber Dicke je Seite', () => {
    expect(room.edges.map((edge) => edge.inner)).toEqual([false, true, false, true, false, false, false, false, false, false])
    expect(room.edges[2].cap).toBe(true)
    expect(room.edges[1].thickness).toBeCloseTo(5)
    expect(room.edges[3].thickness).toBeCloseTo(5)
  })

  it('dreht eine gegen den Uhrzeigersinn eingegebene Form um', () => {
    const reversed = buildRoom({ ...DEFAULT_LAYOUT, outline: [...DEFAULT_LAYOUT.outline].reverse() })
    expect(reversed.edges.every((edge) => pointInPolygon({ x: (edge.a.x + edge.b.x) / 2 + edge.nIn.x, y: (edge.a.y + edge.b.y) / 2 + edge.nIn.y }, reversed.outline))).toBe(true)
  })

  it('legt Türen, Fenster und Sperrflächen an die richtigen Wände', () => {
    expect(room.doors.map((door) => door.edge)).toEqual([4, 6])
    expect(room.windows[0].edge).toBe(5)
    const entry = room.zones.find((zone) => zone.id === 'door-entry')!
    // Bänder im Osten: Die Tür steht geöffnet bei x = 354 und reicht 86 in den Raum.
    expect(room.doors[0].open).toEqual({ x: expect.closeTo(354), y: expect.closeTo(69) })
    expect(pointInPolygon({ x: 320, y: 20 }, entry.poly)).toBe(true)
    expect(pointInPolygon({ x: 380, y: 10 }, entry.poly)).toBe(false)
  })
})

describe('Ist-Zustand', () => {
  it('steht vollständig im Raum und hält 2 cm Abstand zu den Wänden', () => {
    for (const item of items.filter((entry) => entry.kind === 'floor')) {
      expect(fitsRoom(room, corners(item)), item.name).toBe(true)
    }
  })

  it('hat keine Kollisionen, nur die verdeckte Steckdose hinter der Kommode', () => {
    const result = analyze(room, items)
    expect(Object.values(result.status).filter((status) => status === 'collision')).toEqual([])
    expect(result.coveredOutlets).toEqual(['outlet-sw'])
    expect(result.status[byName('Kommode links').id]).toBe('warn')
  })

  it('übernimmt die Maße aus der Beschreibung', () => {
    expect(byName('Bett')).toMatchObject({ x: 80, y: 106.5, w: 156, d: 209 })
    expect(byName('Schreibtisch')).toMatchObject({ x: 260, y: 325, w: 100, d: 48, rot: 90 })
    const rails = items.filter((item) => item.type === 'rail')
    expect(rails.map((item) => wallPos(room, item))).toEqual([
      { edge: 8, t: expect.closeTo(243.5) },
      { edge: 8, t: expect.closeTo(158.5) },
      { edge: 8, t: expect.closeTo(73.5) },
    ])
  })
})

describe('Verschieben', () => {
  const bed = byName('Bett')

  it('lässt Möbel nicht durch Wände und hält die Fußleiste frei', () => {
    const pos = moveFloor(room, bed, { x: -60, y: 106.5 }, free)
    expect(pos.x).toBeCloseTo(80)
    const intoPartition = moveFloor(room, bed, { x: 200, y: 106.5 }, free)
    expect(intoPartition.x).toBeCloseTo(238 - 2 - 78)
  })

  it('rastet in Wandnähe an der Fußleiste ein', () => {
    const chair = { ...byName('Stuhl'), x: 100, y: 300 }
    expect(moveFloor(room, chair, { x: 29, y: 300 }, { grid: 0, snapWalls: true }).x).toBeCloseTo(24.5)
    expect(moveFloor(room, chair, { x: 60, y: 300 }, { grid: 0, snapWalls: true }).x).toBeCloseTo(60)
  })

  it('rastet am 5-cm-Raster ein', () => {
    const chair = { ...byName('Stuhl'), x: 100, y: 300 }
    const pos = moveFloor(room, chair, { x: 131.3, y: 248.9 }, { grid: 5, snapWalls: false })
    expect(Math.abs(Math.round((pos.x - 22.5) / 5) * 5 - (pos.x - 22.5))).toBeCloseTo(0)
    expect(Math.abs(Math.round((pos.y - 22.5) / 5) * 5 - (pos.y - 22.5))).toBeCloseTo(0)
  })

  it('gleitet an der Wand entlang, statt hängen zu bleiben', () => {
    const chair = { ...byName('Stuhl'), x: 100, y: 300 }
    const pos = moveFloor(room, chair, { x: -40, y: 260 }, free)
    expect(pos).toEqual({ x: expect.closeTo(24.5), y: expect.closeTo(260) })
  })

  it('schiebt ein gedrehtes Möbel zurück in den Raum', () => {
    const turned = { ...bed, rot: 90 }
    expect(fitsRoom(room, corners(turned))).toBe(false)
    const pos = pushInside(room, turned)
    expect(fitsRoom(room, corners(turned, pos))).toBe(true)
  })

  it('hält Deckenobjekte im Raum', () => {
    const plant = byName('Hängepflanze')
    expect(moveCeiling(room, plant, { x: 100, y: 200 }, free)).toEqual({ x: 100, y: 200 })
    expect(moveCeiling(room, plant, { x: 350, y: 350 }, free)).toEqual({ x: 245, y: 130 })
  })

  it('findet einen freien Platz für neue Möbel', () => {
    const wardrobe = { ...CATALOG.find((entry) => entry.key === 'wardrobe')!, x: 0, y: 0, rot: 0 }
    const spot = findFreeSpot(room, wardrobe, items.filter((item) => item.kind === 'floor'))
    const placed = { ...wardrobe, ...spot, id: 'neu', household_id: 'h', version_id: 'v', sort_order: 99 }
    expect(fitsRoom(room, corners(placed))).toBe(true)
    expect(analyze(room, [...items, placed]).status.neu).toBeUndefined()
  })
})

describe('Wandobjekte', () => {
  const rails = items.filter((item) => item.type === 'rail')

  it('hängt Objekte mit der Rückseite an die Wand', () => {
    const mirror = attachToWall(room, { ...byName('Wandspiegel'), x: 20, y: 200, rot: 0 })
    expect(mirror).toMatchObject({ x: 2, y: 200, rot: 270 })
    const south = attachToWall(room, { ...rails[0], x: 150, y: 400 })
    expect(south).toMatchObject({ x: 150, y: 390, rot: 180 })
  })

  it('verschiebt die ganze Garderobe gemeinsam und stoppt am Wandende', () => {
    const lead = rails[1]
    const t0 = wallPos(room, lead).t
    const members = rails.map((item) => ({ item, offset: wallPos(room, item).t - t0 }))
    // Südwand: Die Garderobe steht bündig an der Westwand, zur Ostseite sind 31 cm frei.
    const moved = moveWall(room, members, { x: lead.x + 100, y: lead.y })
    expect(moved.map((item) => item.x)).toEqual([73.5, 158.5, 243.5].map((x) => expect.closeTo(x)))
    const other = moveWall(room, members, { x: 2, y: 150 })
    expect(other.every((item) => item.rot === 270 && Math.abs(item.x - 25) < 1e-6)).toBe(true)
  })

  it('dockt ein einzelnes Element an das Nachbarelement an', () => {
    const single = { ...rails[0], x: 400, y: 100, rot: 90 }
    const [moved] = moveWall(room, [{ item: rails[0], offset: 0 }], { x: 46, y: 390 }, [rails[1], rails[2]])
    expect(moved.x).toBeCloseTo(42.5)
    expect(attachToWall(room, single).rot).toBe(90)
  })
})

describe('Kollisionen und Hinweise', () => {
  const add = (patch: Partial<RoomItem>): RoomItem => ({ ...byName('Nachttisch'), id: 'neu', name: 'Testmöbel', ...patch })

  it('markiert überlappende Möbel', () => {
    const result = analyze(room, [...items, add({ x: 100, y: 100 })])
    expect(result.status.neu).toBe('collision')
    expect(result.status[byName('Bett').id]).toBe('collision')
  })

  it('erlaubt niedrige Möbel unter Garderobe, Schreibtisch und Hängepflanze, hohe nicht', () => {
    const underRail = add({ x: 209, y: 300, w: 40, d: 40 })
    expect(analyze(room, [...items.filter((item) => item.name !== 'Stuhl' && item.name !== 'Wäschesack'), { ...underRail, y: 390, h: 100 }]).status.neu).toBeUndefined()
    expect(analyze(room, [...items.filter((item) => item.name !== 'Stuhl' && item.name !== 'Wäschesack'), { ...underRail, y: 390, h: 180 }]).status.neu).toBe('collision')
    expect(analyze(room, [...items, add({ x: 245, y: 130, w: 30, d: 30, h: 75 })]).status.neu).toBeUndefined()
    expect(analyze(room, [...items, add({ x: 245, y: 130, w: 30, d: 30, h: 120 })]).status.neu).toBe('collision')
    expect(analyze(room, [...items, add({ x: 262, y: 350, w: 20, d: 20, h: 70 })]).status.neu).toBe('collision')
  })

  it('ignoriert Teppiche', () => {
    expect(analyze(room, [...items, add({ type: 'rug', x: 100, y: 250, w: 150, d: 100, h: 1 })]).status.neu).toBeUndefined()
  })

  it('weist auf Türschwenk und Heizkörper hin', () => {
    const inDoor = analyze(room, [...items, add({ x: 320, y: 30, w: 40, d: 40 })])
    expect(inDoor.status.neu).toBe('warn')
    expect(inDoor.hints.some((hint) => hint.includes('Eingangstür'))).toBe(true)
    const atRadiator = analyze(room, [...items, add({ x: 380, y: 120, w: 40, d: 40 })])
    expect(atRadiator.hints.some((hint) => hint.includes('Heizkörper'))).toBe(true)
  })

  it('meldet Möbel in der Wand', () => {
    expect(analyze(room, [...items, add({ x: 340, y: 330 })]).status.neu).toBe('collision')
  })
})

describe('Abstände', () => {
  it('misst von jeder Seite bis zur nächsten Wand', () => {
    const result = wallDistances(room, byName('Bett'))
    expect(Object.fromEntries(result.map((entry) => [entry.label, entry.dist]))).toEqual({ N: 2, O: 246, S: 204, W: 2 })
    // Der Nachttisch steht neben der Trennwand: 238 - 233 = 5.
    const nightstand = wallDistances(room, byName('Nachttisch'))
    expect(nightstand.find((entry) => entry.label === 'O')!.dist).toBe(5)
  })
})

describe('Andocken an Möbel', () => {
  const box = (x: number, y: number, w: number, d: number, rot = 0) => ({ x, y, w, d, rot })
  const bed = box(80, 100, 160, 200)

  it('rückt bündig neben ein Möbel und richtet die Kante aus', () => {
    // 4 cm neben dem Bett, Hinterkante 3 cm versetzt: beides rastet ein.
    const moved = snapToItems(box(0, 0, 40, 40), { x: 184, y: 23 }, [bed])
    expect(moved).toEqual({ x: 180, y: 20 })
  })

  it('lässt weiter entfernte Möbel in Ruhe', () => {
    expect(snapToItems(box(0, 0, 40, 40), { x: 200, y: 60 }, [bed])).toEqual({ x: 200, y: 60 })
  })

  it('dockt schräg gedrehte Möbel nicht an', () => {
    expect(snapToItems(box(0, 0, 40, 40, 30), { x: 184, y: 23 }, [bed])).toEqual({ x: 184, y: 23 })
  })
})

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { readCache, writeCache } from '../../lib/cache'
import { supabase } from '../../lib/supabase'
import * as db from './data'
import {
  analyze,
  attachToWall,
  buildRoom,
  convexOverlap,
  corners,
  findFreeSpot,
  fitsRoom,
  moveCeiling,
  moveFloor,
  moveWall,
  pushInside,
  wallPos,
  type WallMember,
} from './geometry'
import { baseItems, DEFAULT_LAYOUT } from './roomData'
import type { MoveOptions, NewItem, RoomItem, RoomLayout, RoomVersion } from './types'

interface Change {
  before: RoomItem | null
  after: RoomItem | null
}

interface LiveSession {
  before: Map<string, RoomItem>
  now: Map<string, RoomItem>
  /** Wandelemente, die gemeinsam wandern (ganze Garderobe). */
  members: { id: string; offset: number }[] | null
  neighbours: RoomItem[]
  /** Bodenmöbel, an die das gezogene Möbel andocken kann. */
  beside: RoomItem[]
}

type ItemPatch = Partial<Omit<RoomItem, 'props'>> & { props?: RoomItem['props'] }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Zustand des Raumplaners: laden, in Echtzeit abgleichen, ändern, rückgängig machen. */
export function usePlanner(householdId: string, options: MoveOptions) {
  const cacheKey = `${householdId}:room`
  const [data, setData] = useState<db.PlannerData | null>(() => {
    const cached = readCache<db.PlannerData>(cacheKey)
    return cached?.layout ? { ...cached, layout: db.completeLayout(cached.layout) } : null
  })
  const [loading, setLoading] = useState(data === null)
  const [error, setError] = useState<string | null>(null)
  const [versionId, setVersionId] = useState<string | null>(() => readCache<string>(`${cacheKey}-version`))
  const [history, setHistory] = useState({ undo: 0, redo: 0 })

  const optionsRef = useRef(options)
  optionsRef.current = options
  const dataRef = useRef(data)
  dataRef.current = data
  const liveIds = useRef(new Set<string>())
  const session = useRef<LiveSession | null>(null)
  const undoStack = useRef<Change[][]>([])
  const redoStack = useRef<Change[][]>([])
  const writeChain = useRef<Promise<unknown>>(Promise.resolve())
  const writeCount = useRef(0)
  const pending = useRef(new Map<string, RoomItem>())
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestId = useRef(0)
  const refreshRef = useRef<() => Promise<void>>(async () => {})

  const refresh = useCallback(async () => {
    const id = ++requestId.current
    try {
      // Erst eigene Schreibvorgänge abwarten, sonst überschreibt ein alter Stand die frische Änderung.
      await writeChain.current
      const writesBefore = writeCount.current
      let next = await db.fetchPlanner(householdId)
      if (await db.seedIfNeeded(householdId, next)) next = await db.fetchPlanner(householdId)
      if (id !== requestId.current) return
      if (writesBefore !== writeCount.current && liveIds.current.size === 0) {
        void refreshRef.current()
        return
      }
      setData((prev) => {
        if (!prev || liveIds.current.size === 0) return next
        // Was gerade gezogen wird, behält seinen lokalen Stand.
        const local = new Map(prev.items.filter((item) => liveIds.current.has(item.id)).map((item) => [item.id, item]))
        return { ...next, items: next.items.map((item) => local.get(item.id) ?? item) }
      })
      setError(null)
    } catch (err) {
      if (id !== requestId.current) return
      setError(navigator.onLine ? (err as Error).message : null)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [householdId])
  refreshRef.current = refresh

  // Realtime: Möbel werden direkt aus dem Ereignis übernommen, damit das Verschieben beim anderen flüssig ankommt.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const trigger = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void refreshRef.current(), 150)
    }
    const filter = `household_id=eq.${householdId}`
    const onItem = (payload: { eventType: string; new: Record<string, unknown> }) => {
      const row = payload.new
      const id = row.id as string
      if (liveIds.current.has(id)) return
      const known = dataRef.current?.items.some((item) => item.id === id)
      // Das eigene Echo überspringen: Es ist älter als der lokale Stand.
      if (row.client_id === db.CLIENT_ID && known) return
      const item = db.fromRow(row)
      setData((prev) => {
        if (!prev) return prev
        const exists = prev.items.some((entry) => entry.id === id)
        return { ...prev, items: exists ? prev.items.map((entry) => (entry.id === id ? item : entry)) : [...prev.items, item] }
      })
    }
    const onItemDelete = (payload: { old: Record<string, unknown> }) => {
      const id = payload.old.id as string
      setData((prev) => (prev && prev.items.some((item) => item.id === id) ? { ...prev, items: prev.items.filter((item) => item.id !== id) } : prev))
    }
    let channel = supabase
      .channel(`room:${householdId}:${db.CLIENT_ID}:${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_items', filter }, onItem)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'room_items', filter }, onItem)
      // DELETE-Ereignisse lassen sich bei Supabase nicht filtern.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'room_items' }, onItemDelete)
    for (const table of ['rooms', 'room_versions']) {
      channel = channel
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, trigger)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, trigger)
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, trigger)
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') trigger()
    })
    trigger()

    const onVisible = () => {
      if (document.visibilityState === 'visible') trigger()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', trigger)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', trigger)
      void supabase.removeChannel(channel)
    }
  }, [householdId])

  useEffect(() => {
    if (!data) return
    const timer = setTimeout(() => writeCache(cacheKey, data), 500)
    return () => clearTimeout(timer)
  }, [data, cacheKey])

  const layout = data?.layout ?? null
  const room = useMemo(() => (layout ? buildRoom(layout) : null), [layout])
  const versions = data?.versions ?? []
  const version: RoomVersion | null = versions.find((entry) => entry.id === versionId) ?? versions.find((entry) => entry.is_base) ?? null
  const currentId = version?.id ?? null
  const allItems = data?.items
  const items = useMemo(() => (allItems ?? []).filter((item) => item.version_id === currentId), [allItems, currentId])
  const itemsRef = useRef(items)
  itemsRef.current = items
  const analysis = useMemo(() => (room ? analyze(room, items) : { status: {}, hints: [], coveredOutlets: [] }), [room, items])

  /** Schreibvorgänge laufen nacheinander, damit der letzte Stand auch als letzter ankommt. */
  const write = useCallback((task: () => Promise<{ code?: string; message: string } | null>) => {
    writeCount.current++
    writeChain.current = writeChain.current.then(async () => {
      const failure = await task().catch((err: Error) => ({ message: err.message }))
      if (!failure) return
      setError(navigator.onLine ? failure.message : 'Keine Verbindung: Die letzte Änderung wurde nicht gespeichert.')
      void refreshRef.current()
    })
  }, [])

  const setItems = useCallback((update: (items: RoomItem[]) => RoomItem[]) => {
    setData((prev) => (prev ? { ...prev, items: update(prev.items) } : prev))
  }, [])

  const clearHistory = useCallback(() => {
    undoStack.current = []
    redoStack.current = []
    setHistory({ undo: 0, redo: 0 })
  }, [])

  const syncHistory = () => setHistory({ undo: undoStack.current.length, redo: redoStack.current.length })

  const apply = useCallback(
    (changes: Change[]) => {
      const removed = changes.filter((change) => !change.after).map((change) => change.before!.id)
      const saved = changes.filter((change) => change.after).map((change) => change.after!)
      const byId = new Map(saved.map((item) => [item.id, item]))
      setItems((list) => {
        const kept = list.filter((item) => !removed.includes(item.id)).map((item) => byId.get(item.id) ?? item)
        const added = saved.filter((item) => !list.some((entry) => entry.id === item.id))
        return [...kept, ...added]
      })
      write(async () => (await db.upsertItems(saved)) ?? (await db.deleteItems(removed)))
    },
    [setItems, write],
  )

  const commit = useCallback(
    (changes: Change[]) => {
      const real = changes.filter((change) => !same(change.before, change.after))
      if (real.length === 0) return
      apply(real)
      undoStack.current.push(real)
      redoStack.current = []
      syncHistory()
    },
    [apply],
  )

  const undo = useCallback(() => {
    const changes = undoStack.current.pop()
    if (!changes) return
    apply(changes.map((change) => ({ before: change.after, after: change.before })))
    redoStack.current.push(changes)
    syncHistory()
  }, [apply])

  const redo = useCallback(() => {
    const changes = redoStack.current.pop()
    if (!changes) return
    apply(changes)
    undoStack.current.push(changes)
    syncHistory()
  }, [apply])

  const find = (id: string) => itemsRef.current.find((item) => item.id === id) ?? null

  // --- Laufende Änderungen (Ziehen, freies Drehen): lokal sofort, in die Datenbank gedrosselt ---

  const flushPending = useCallback(() => {
    clearTimeout(pendingTimer.current)
    pendingTimer.current = undefined
    const batch = [...pending.current.values()]
    pending.current.clear()
    if (batch.length > 0) write(() => db.upsertItems(batch))
  }, [write])

  const applyLive = useCallback(
    (updated: RoomItem[]) => {
      const live = session.current
      if (!live) return
      const byId = new Map(updated.map((item) => [item.id, item]))
      updated.forEach((item) => {
        live.now.set(item.id, item)
        pending.current.set(item.id, item)
      })
      setItems((list) => list.map((item) => byId.get(item.id) ?? item))
      pendingTimer.current ??= setTimeout(flushPending, 250)
    },
    [flushPending, setItems],
  )

  const beginLive = useCallback(
    (id: string, whole = false) => {
      const item = find(id)
      if (!item || !room) return
      let involved = [item]
      let members: LiveSession['members'] = null
      if (item.kind === 'wall') {
        const own = wallPos(room, item)
        if (whole && item.props.group) {
          const mates = itemsRef.current.filter(
            (other) => other.kind === 'wall' && other.props.group === item.props.group && wallPos(room, other).edge === own.edge,
          )
          involved = mates
          members = mates.map((mate) => ({ id: mate.id, offset: mate.id === id ? 0 : wallPos(room, mate).t - own.t }))
        }
      }
      const ids = new Set(involved.map((entry) => entry.id))
      session.current = {
        before: new Map(involved.map((entry) => [entry.id, entry])),
        now: new Map(involved.map((entry) => [entry.id, entry])),
        members,
        neighbours: itemsRef.current.filter((other) => other.kind === 'wall' && other.type === item.type && !ids.has(other.id)),
        // Bodenmöbel docken an andere Bodenmöbel an (Teppiche zählen nicht).
        beside: item.kind === 'floor' ? itemsRef.current.filter((other) => other.kind === 'floor' && other.type !== 'rug' && other.h > 3 && !ids.has(other.id)) : [],
      }
      ids.forEach((entry) => liveIds.current.add(entry))
    },
    [room],
  )

  const dragTo = useCallback(
    (id: string, x: number, y: number) => {
      const live = session.current
      const item = live?.now.get(id)
      if (!live || !item || !room) return
      const desired = { x, y }
      if (item.kind === 'floor') {
        applyLive([{ ...item, ...moveFloor(room, item, desired, optionsRef.current, live.beside) }])
      } else if (item.kind === 'ceiling') {
        applyLive([{ ...item, ...moveCeiling(room, item, desired, optionsRef.current) }])
      } else {
        const members: WallMember<RoomItem>[] = (live.members ?? [{ id, offset: 0 }]).map((member) => ({
          item: live.now.get(member.id)!,
          offset: member.offset,
        }))
        applyLive(moveWall(room, members, desired, live.neighbours))
      }
    },
    [applyLive, room],
  )

  const rotateLive = useCallback(
    (id: string, rot: number) => {
      const item = session.current?.now.get(id)
      if (!item || !room) return
      const turned = { ...item, rot }
      const pos = fitsRoom(room, corners(turned)) ? turned : pushInside(room, turned)
      if (fitsRoom(room, corners(turned, pos))) applyLive([{ ...turned, x: pos.x, y: pos.y }])
    },
    [applyLive, room],
  )

  const endLive = useCallback(() => {
    const live = session.current
    if (!live) return
    session.current = null
    const changes = [...live.before.values()].map((before) => ({ before, after: live.now.get(before.id)! }))
    const real = changes.filter((change) => !same(change.before, change.after))
    // Zum Abschluss immer den Endstand schreiben, unabhängig von der Drosselung.
    real.forEach((change) => pending.current.set(change.after.id, change.after))
    flushPending()
    liveIds.current.clear()
    if (real.length > 0) {
      undoStack.current.push(real)
      redoStack.current = []
      syncHistory()
    }
  }, [flushPending])

  // --- Einzelne Änderungen ---

  const place = (item: RoomItem): RoomItem => {
    if (!room) return item
    if (item.kind === 'wall') return attachToWall(room, item)
    if (item.kind === 'floor' && !fitsRoom(room, corners(item))) {
      const pos = pushInside(room, item)
      if (fitsRoom(room, corners(item, pos))) return { ...item, ...pos }
    }
    return item
  }

  /** Legt ein Möbel wieder an seinen festen Platz, z. B. ein gelöschtes Stück aus dem Ist-Zustand. */
  const restoreItem = (entry: NewItem): string | null => {
    if (!room || !currentId) return null
    const sortOrder = Math.max(0, ...itemsRef.current.map((item) => item.sort_order)) + 1
    const item = db.makeItem(householdId, currentId, entry, sortOrder)
    commit([{ before: null, after: item }])
    return item.id
  }

  const addItem = (entry: Omit<NewItem, 'x' | 'y' | 'rot'>): string | null => {
    if (!room || !currentId) return null
    const { minX, minY, maxX, maxY } = room.bounds
    const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
    const sortOrder = Math.max(0, ...itemsRef.current.map((item) => item.sort_order)) + 1
    let item = db.makeItem(householdId, currentId, { ...entry, ...center, rot: 0 }, sortOrder)
    if (item.kind === 'floor') {
      // Auch den Platz unter Garderobe und Hängepflanze meiden, wenn das Möbel dafür zu hoch ist.
      const height = item.h
      const blocking = itemsRef.current.filter((other) => (other.kind === 'floor' ? other.type !== 'rug' : (other.props.clear ?? other.z) < height))
      item = { ...item, ...findFreeSpot(room, item, blocking) }
    } else if (item.kind === 'wall') {
      item = attachToWall(room, item)
    }
    commit([{ before: null, after: item }])
    return item.id
  }

  const updateItem = (id: string, patch: ItemPatch) => {
    const item = find(id)
    if (!item) return
    commit([{ before: item, after: place({ ...item, ...patch, props: { ...item.props, ...patch.props } }) }])
  }

  const removeItem = (id: string) => {
    const item = find(id)
    if (item) commit([{ before: item, after: null }])
  }

  const duplicateItem = (id: string): string | null => {
    const item = find(id)
    if (!item || !room) return null
    const sortOrder = Math.max(0, ...itemsRef.current.map((entry) => entry.sort_order)) + 1
    let copy: RoomItem = { ...item, id: crypto.randomUUID(), sort_order: sortOrder }
    if (item.kind === 'floor') {
      const others = itemsRef.current.filter((other) => other.kind === 'floor')
      const beside = { x: item.x + 20, y: item.y + 20 }
      const rect = corners(copy, beside)
      const free = fitsRoom(room, rect) && !others.some((other) => convexOverlap(rect, corners(other)))
      copy = { ...copy, ...(free ? beside : findFreeSpot(room, copy, others)) }
    } else if (item.kind === 'wall') {
      // Neben das Original an dieselbe Wand, erst rechts, sonst links.
      const dir = room.edges[wallPos(room, item).edge].dir
      const mates = itemsRef.current.filter((other) => other.kind === 'wall' && other.type === item.type)
      for (const side of [1, -1]) {
        copy = moveWall(room, [{ item: copy, offset: 0 }], { x: item.x + dir.x * item.w * side, y: item.y + dir.y * item.w * side }, mates)[0]
        if (Math.hypot(copy.x - item.x, copy.y - item.y) >= item.w - 1) break
      }
    } else {
      copy = { ...copy, ...moveCeiling(room, copy, { x: item.x + 40, y: item.y + 40 }, { grid: 0, snapWalls: false }) }
    }
    commit([{ before: null, after: copy }])
    return copy.id
  }

  /** Dreht in festen Schritten. false, wenn an dieser Stelle kein Platz dafür ist. */
  const rotateBy = (id: string, delta: number): boolean => {
    const item = find(id)
    if (!item || !room || item.kind !== 'floor') return false
    const turned = { ...item, rot: (((item.rot + delta) % 360) + 360) % 360 }
    const pos = fitsRoom(room, corners(turned)) ? turned : pushInside(room, turned)
    if (!fitsRoom(room, corners(turned, pos))) return false
    commit([{ before: item, after: { ...turned, x: pos.x, y: pos.y } }])
    return true
  }

  // --- Versionen und Raum ---

  const selectVersion = (id: string) => {
    setVersionId(id)
    writeCache(`${cacheKey}-version`, id)
    clearHistory()
  }

  const createVersion = (sourceId: string): string => {
    const numbers = versions.map((entry) => Number(/^Version (\d+)$/.exec(entry.name)?.[1] ?? 0))
    const created: RoomVersion = {
      id: crypto.randomUUID(),
      household_id: householdId,
      name: `Version ${Math.max(0, ...numbers) + 1}`,
      is_base: false,
      sort_order: versions.length,
      created_at: new Date().toISOString(),
    }
    const copies = (dataRef.current?.items ?? [])
      .filter((item) => item.version_id === sourceId)
      .map((item) => ({ ...item, id: crypto.randomUUID(), version_id: created.id }))
    setData((prev) => (prev ? { ...prev, versions: db.sortVersions([...prev.versions, created]), items: [...prev.items, ...copies] } : prev))
    write(() => db.insertVersion(created, copies))
    selectVersion(created.id)
    return created.id
  }

  const renameVersion = (id: string, name: string) => {
    setData((prev) => (prev ? { ...prev, versions: prev.versions.map((entry) => (entry.id === id ? { ...entry, name } : entry)) } : prev))
    write(() => db.renameVersion(id, name))
  }

  const deleteVersion = (id: string) => {
    setData((prev) =>
      prev ? { ...prev, versions: prev.versions.filter((entry) => entry.id !== id), items: prev.items.filter((item) => item.version_id !== id) } : prev,
    )
    write(() => db.deleteVersion(id))
    const base = versions.find((entry) => entry.is_base)
    if (base) selectVersion(base.id)
  }

  /** Setzt "Aktuell" auf den Ist-Zustand aus roomData.ts zurück. */
  const resetBase = () => {
    const base = versions.find((entry) => entry.is_base)
    if (!base) return
    const fresh = baseItems().map((item, index) => db.makeItem(householdId, base.id, item, index))
    setItems((list) => [...list.filter((item) => item.version_id !== base.id), ...fresh])
    write(() => db.replaceVersionItems(base.id, fresh))
    clearHistory()
  }

  const saveLayout = (next: RoomLayout) => {
    setData((prev) => (prev ? { ...prev, layout: next } : prev))
    write(() => db.saveLayout(householdId, next))
  }

  return {
    loading,
    error,
    clearError: () => setError(null),
    refresh,
    layout,
    room,
    versions,
    version,
    items,
    analysis,
    canUndo: history.undo > 0,
    canRedo: history.redo > 0,
    undo,
    redo,
    beginLive,
    dragTo,
    rotateLive,
    endLive,
    addItem,
    restoreItem,
    updateItem,
    removeItem,
    duplicateItem,
    rotateBy,
    selectVersion,
    createVersion,
    renameVersion,
    deleteVersion,
    resetBase,
    saveLayout,
    resetLayout: () => saveLayout(DEFAULT_LAYOUT),
  }
}

export type Planner = ReturnType<typeof usePlanner>

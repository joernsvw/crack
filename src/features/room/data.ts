// Laden und Speichern des Raumplaners in Supabase.
import { supabase } from '../../lib/supabase'
import { baseItems, DEFAULT_LAYOUT } from './roomData'
import type { NewItem, RoomItem, RoomLayout, RoomVersion } from './types'

/** Kennung dieses Geräts für diese Sitzung: Eigene Änderungen kommen über Realtime zurück und werden übersprungen. */
export const CLIENT_ID = crypto.randomUUID()

export interface PlannerData {
  layout: RoomLayout | null
  versions: RoomVersion[]
  items: RoomItem[]
}

type DbError = { code?: string; message: string } | null

const ITEM_COLUMNS = 'id, household_id, version_id, kind, type, name, x, y, w, d, h, z, rot, color, props, sort_order'

/** Ältere gespeicherte Raumdaten um neu hinzugekommene Felder ergänzen. */
export function completeLayout(layout: Partial<RoomLayout>): RoomLayout {
  return { ...DEFAULT_LAYOUT, ...layout, baseboard: { ...DEFAULT_LAYOUT.baseboard, ...layout.baseboard } }
}

export function fromRow(row: Record<string, unknown>): RoomItem {
  const item = row as unknown as RoomItem
  return {
    id: item.id,
    household_id: item.household_id,
    version_id: item.version_id,
    kind: item.kind,
    type: item.type,
    name: item.name,
    x: Number(item.x),
    y: Number(item.y),
    w: Number(item.w),
    d: Number(item.d),
    h: Number(item.h),
    z: Number(item.z ?? 0),
    rot: Number(item.rot ?? 0),
    color: item.color,
    props: item.props ?? {},
    sort_order: item.sort_order ?? 0,
  }
}

const toRow = (item: RoomItem) => ({ ...item, client_id: CLIENT_ID, updated_at: new Date().toISOString() })

export function makeItem(householdId: string, versionId: string, item: NewItem, sortOrder: number): RoomItem {
  return { ...item, id: crypto.randomUUID(), household_id: householdId, version_id: versionId, sort_order: sortOrder }
}

export async function fetchPlanner(householdId: string): Promise<PlannerData> {
  const [room, versions, items] = await Promise.all([
    supabase.from('rooms').select('layout').eq('household_id', householdId).maybeSingle(),
    supabase.from('room_versions').select('*').eq('household_id', householdId).order('created_at'),
    supabase.from('room_items').select(ITEM_COLUMNS).eq('household_id', householdId).order('sort_order'),
  ])
  if (room.error) throw room.error
  if (versions.error) throw versions.error
  if (items.error) throw items.error
  return {
    layout: room.data ? completeLayout(room.data.layout as Partial<RoomLayout>) : null,
    versions: sortVersions(versions.data as RoomVersion[]),
    items: (items.data as Record<string, unknown>[]).map(fromRow),
  }
}

export function sortVersions(versions: RoomVersion[]): RoomVersion[] {
  return [...versions].sort((a, b) => Number(b.is_base) - Number(a.is_base) || a.created_at.localeCompare(b.created_at))
}

/**
 * Legt beim ersten Öffnen den Raum und die Version "Aktuell" aus roomData.ts an.
 * Öffnen beide gleichzeitig, gewinnt eine Person: Der Raum und die Basisversion sind je Haushalt eindeutig.
 */
export async function seedIfNeeded(householdId: string, data: PlannerData): Promise<boolean> {
  let changed = false
  if (!data.layout) {
    const { error } = await supabase.from('rooms').insert({ household_id: householdId, layout: DEFAULT_LAYOUT, client_id: CLIENT_ID })
    if (error && error.code !== '23505') throw error
    changed = true
  }
  if (!data.versions.some((version) => version.is_base)) {
    const id = crypto.randomUUID()
    const { error } = await supabase
      .from('room_versions')
      .insert({ id, household_id: householdId, name: 'Aktuell', is_base: true, sort_order: 0 })
    if (error) {
      if (error.code === '23505') return true
      throw error
    }
    const rows = baseItems().map((item, index) => toRow(makeItem(householdId, id, item, index)))
    const { error: itemError } = await supabase.from('room_items').insert(rows)
    if (itemError) throw itemError
    changed = true
  }
  return changed
}

export async function upsertItems(items: RoomItem[]): Promise<DbError> {
  if (items.length === 0) return null
  const { error } = await supabase.from('room_items').upsert(items.map(toRow))
  return error
}

export async function deleteItems(ids: string[]): Promise<DbError> {
  if (ids.length === 0) return null
  const { error } = await supabase.from('room_items').delete().in('id', ids)
  return error
}

export async function insertVersion(version: RoomVersion, items: RoomItem[]): Promise<DbError> {
  const { error } = await supabase.from('room_versions').insert(version)
  return error ?? upsertItems(items)
}

export async function renameVersion(id: string, name: string): Promise<DbError> {
  const { error } = await supabase.from('room_versions').update({ name }).eq('id', id)
  return error
}

/** Die Möbel der Version verschwinden über die Fremdschlüssel-Regel mit. */
export async function deleteVersion(id: string): Promise<DbError> {
  const { error } = await supabase.from('room_versions').delete().eq('id', id)
  return error
}

export async function replaceVersionItems(versionId: string, items: RoomItem[]): Promise<DbError> {
  const { error } = await supabase.from('room_items').delete().eq('version_id', versionId)
  return error ?? upsertItems(items)
}

export async function saveLayout(householdId: string, layout: RoomLayout): Promise<DbError> {
  const { error } = await supabase
    .from('rooms')
    .update({ layout, client_id: CLIENT_ID, updated_at: new Date().toISOString() })
    .eq('household_id', householdId)
  return error
}

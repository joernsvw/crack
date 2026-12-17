import { useLiveQuery } from '../../hooks/useLiveQuery'
import { supabase } from '../../lib/supabase'
import type { Member } from '../../lib/types'
import { invokeAiFunction } from '../recipes/importLink'
import { parseIcs } from './ics'
import { planImport, type CalEvent, type CalSource, type ImportPlan } from './model'

const EVENT_COLUMNS =
  'id, household_id, owner_id, title, location, note, all_day, start_at, end_at, tz, rrule, exdates, color, source, source_id, ext_uid, ext_recurrence_id, ext_hash'

/** Farben der beiden Personen (in der Reihenfolge des Beitritts) und für gemeinsame Termine. */
export const PERSON_COLORS = ['#3f7d58', '#c2683f']
export const SHARED_COLOR = '#5a6fb0'
export const EVENT_COLORS = ['#3f7d58', '#c2683f', '#5a6fb0', '#b0457a', '#c49a1c', '#6b6f76']

export function eventColor(event: CalEvent, members: Member[]): string {
  if (event.color) return event.color
  if (!event.owner_id) return SHARED_COLOR
  const index = members.findIndex((member) => member.user_id === event.owner_id)
  return PERSON_COLORS[index] ?? PERSON_COLORS[0]
}

function normalize(row: CalEvent): CalEvent {
  // Die Datenbank liefert Zeitpunkte als "+00:00", die Logik vergleicht einheitliche ISO-Texte.
  const iso = (value: string) => new Date(value).toISOString()
  return {
    ...row,
    start_at: iso(row.start_at),
    end_at: iso(row.end_at),
    exdates: (row.exdates ?? []).map(iso),
    ext_recurrence_id: row.ext_recurrence_id ? iso(row.ext_recurrence_id) : null,
  }
}

export function useCalendarEvents(householdId: string) {
  return useLiveQuery<CalEvent[]>({
    householdId,
    key: 'calendar',
    tables: ['calendar_events'],
    fetcher: async () => {
      const { data, error } = await supabase.from('calendar_events').select(EVENT_COLUMNS).eq('household_id', householdId).order('start_at')
      if (error) throw error
      return (data as CalEvent[]).map(normalize)
    },
  })
}

const offlineMessage = (message: string) => (navigator.onLine ? message : 'Dafür brauchst du eine Internetverbindung.')

export async function saveEvent(event: CalEvent): Promise<void> {
  const { error } = await supabase.from('calendar_events').upsert({ ...event, updated_at: new Date().toISOString() })
  if (error) throw new Error(offlineMessage(error.message))
}

export async function deleteEvent(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_events').delete().eq('id', id)
  if (error) throw new Error(offlineMessage(error.message))
}

export async function loadSources(userId: string): Promise<CalSource[]> {
  const { data, error } = await supabase.from('calendar_sources').select('*').eq('user_id', userId).order('created_at')
  if (error) throw new Error(offlineMessage(error.message))
  return data as CalSource[]
}

/** Macht aus dem kopierten Link eine abrufbare Adresse. iCloud liefert "webcal://", gemeint ist "https://". */
export function normalizeFeedUrl(raw: string): string | null {
  const text = raw.trim().replace(/^webcal:\/\//i, 'https://')
  try {
    const url = new URL(text)
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export async function addSource(source: Omit<CalSource, 'last_import_at'>): Promise<void> {
  const { error } = await supabase.from('calendar_sources').insert({ ...source, last_import_at: null })
  if (error) throw new Error(offlineMessage(error.message))
}

/** Entfernt den Link. Die daraus geholten Termine verschwinden mit. */
export async function removeSource(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_sources').delete().eq('id', id)
  if (error) throw new Error(offlineMessage(error.message))
}

export interface SourcePlan {
  source: CalSource
  plan: ImportPlan | null
  error: string | null
}

/** Ruft einen Handy-Kalender ab und vergleicht ihn mit dem, was schon in der App liegt. Ändert noch nichts. */
export async function previewImport(source: CalSource, events: CalEvent[]): Promise<SourcePlan> {
  try {
    const { ics } = await invokeAiFunction<{ ics: string }>({ action: 'calendar', source_id: source.id })
    const plan = planImport(
      events.filter((event) => event.source_id === source.id),
      parseIcs(ics).events,
      {
        householdId: source.household_id,
        ownerId: source.user_id,
        sourceId: source.id,
        now: Date.now(),
        monthsBack: source.months_back,
        monthsAhead: source.months_ahead,
      },
    )
    return { source, plan, error: null }
  } catch (err) {
    return { source, plan: null, error: (err as Error).message }
  }
}

function chunks<T>(list: T[], size: number): T[][] {
  const result: T[][] = []
  for (let i = 0; i < list.length; i += size) result.push(list.slice(i, i + size))
  return result
}

export async function applyImport({ source, plan }: SourcePlan): Promise<void> {
  if (!plan) return
  const now = new Date().toISOString()
  for (const rows of chunks([...plan.create, ...plan.update], 200)) {
    const { error } = await supabase.from('calendar_events').upsert(rows.map((row) => ({ ...row, updated_at: now })))
    if (error) throw new Error(offlineMessage(error.message))
  }
  for (const ids of chunks([...plan.remove, ...plan.expired], 100)) {
    const { error } = await supabase.from('calendar_events').delete().in('id', ids)
    if (error) throw new Error(offlineMessage(error.message))
  }
  const { error } = await supabase.from('calendar_sources').update({ last_import_at: now }).eq('id', source.id)
  if (error) throw new Error(offlineMessage(error.message))
}

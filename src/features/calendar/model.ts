// Termine, ihre einzelnen Vorkommen und der Abgleich beim Import. Reine Logik ohne React.
import type { ParsedEvent } from './ics'
import { expand, parseRule, type Series } from './recurrence'
import { addDays, DAY_MS, dayKey, dayMs, msDay, toWall, ZONE, type Day } from './time'

export interface CalEvent {
  id: string
  household_id: string
  /** null = gemeinsamer Termin, sonst die Person, der er gehört. */
  owner_id: string | null
  title: string
  location: string | null
  note: string | null
  all_day: boolean
  /** Ganztägig: Mitternacht UTC des Datums, Ende exklusiv. */
  start_at: string
  end_at: string
  tz: string
  rrule: string | null
  exdates: string[]
  /** Eigene Farbe, sonst die Farbe der Person. */
  color: string | null
  source: 'app' | 'import'
  source_id: string | null
  ext_uid: string | null
  ext_recurrence_id: string | null
  ext_hash: string | null
}

export interface CalSource {
  id: string
  household_id: string
  user_id: string
  name: string
  url: string
  months_back: number
  months_ahead: number
  last_import_at: string | null
}

export interface Occurrence {
  event: CalEvent
  start: number
  end: number
}

const ms = (iso: string) => Date.parse(iso)

export function eventSeries(event: CalEvent): Series | null {
  const rule = parseRule(event.rrule)
  if (!rule) return null
  const start = event.all_day ? { ...msDay(ms(event.start_at)), h: 0, mi: 0 } : toWall(ms(event.start_at), event.tz || ZONE)
  return { start, allDay: event.all_day, tz: event.tz || ZONE, rule }
}

/** Alle Vorkommen, die den Zeitraum berühren, nach Beginn sortiert. Serien werden aufgelöst. */
export function occurrencesInRange(events: CalEvent[], from: number, to: number): Occurrence[] {
  // Einzeln verschobene Termine einer importierten Serie ersetzen dort das reguläre Vorkommen.
  const moved = new Map<string, Set<number>>()
  for (const event of events) {
    if (!event.ext_recurrence_id || !event.ext_uid) continue
    const key = `${event.source_id}|${event.ext_uid}`
    if (!moved.has(key)) moved.set(key, new Set())
    moved.get(key)!.add(ms(event.ext_recurrence_id))
  }

  const result: Occurrence[] = []
  for (const event of events) {
    const start = ms(event.start_at)
    const duration = Math.max(0, ms(event.end_at) - start)
    const series = event.ext_recurrence_id ? null : eventSeries(event)
    if (!series) {
      if (start < to && start + Math.max(duration, 1) > from) result.push({ event, start, end: start + duration })
      continue
    }
    const excluded = new Set(event.exdates.map(ms))
    moved.get(`${event.source_id}|${event.ext_uid}`)?.forEach((at) => excluded.add(at))
    for (const at of expand(series, from - duration, to, excluded)) {
      if (at + Math.max(duration, 1) > from) result.push({ event, start: at, end: at + duration })
    }
  }
  return result.sort((a, b) => a.start - b.start || Number(b.event.all_day) - Number(a.event.all_day))
}

/** Die Kalendertage (deutsche Zeit), an denen ein Vorkommen stattfindet. */
export function occurrenceDays(occurrence: Occurrence): Day[] {
  let first: Day
  let last: Day
  if (occurrence.event.all_day) {
    first = msDay(occurrence.start)
    last = msDay(Math.max(occurrence.start, occurrence.end - DAY_MS))
  } else {
    first = toWall(occurrence.start)
    // Ein Termin bis genau Mitternacht gehört nicht mehr zum Folgetag.
    last = toWall(Math.max(occurrence.start, occurrence.end - 1))
  }
  const days: Day[] = []
  for (let day = { y: first.y, m: first.m, d: first.d }; dayMs(day) <= dayMs(last) && days.length < 400; day = addDays(day, 1)) days.push(day)
  return days
}

export function groupByDay(occurrences: Occurrence[]): Map<string, Occurrence[]> {
  const map = new Map<string, Occurrence[]>()
  for (const occurrence of occurrences) {
    for (const day of occurrenceDays(occurrence)) {
      const key = dayKey(day)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(occurrence)
    }
  }
  for (const list of map.values()) list.sort((a, b) => Number(b.event.all_day) - Number(a.event.all_day) || a.start - b.start)
  return map
}

// --- Import ---

function hash(value: unknown): string {
  const text = JSON.stringify(value)
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

export interface ImportContext {
  householdId: string
  ownerId: string
  sourceId: string
  now: number
  monthsBack: number
  monthsAhead: number
}

export interface ImportPlan {
  create: CalEvent[]
  update: CalEvent[]
  /** Im Handy-Kalender gelöscht. */
  remove: string[]
  /** Noch im Handy-Kalender, aber inzwischen außerhalb des Zeitraums. */
  expired: string[]
}

function shiftMonths(at: number, months: number): number {
  const date = new Date(at)
  date.setUTCMonth(date.getUTCMonth() + months)
  return date.getTime()
}

const keyOf = (uid: string | null, recurrenceId: string | null) => `${uid}|${recurrenceId ? ms(recurrenceId) : ''}`

function toEvent(parsed: ParsedEvent, context: ImportContext, id: string): CalEvent {
  const content = [parsed.title, parsed.location, parsed.note, parsed.allDay, parsed.start, parsed.end, parsed.tz, parsed.rrule, parsed.exdates]
  return {
    id,
    household_id: context.householdId,
    owner_id: context.ownerId,
    title: parsed.title.slice(0, 200),
    location: parsed.location?.slice(0, 300) ?? null,
    note: parsed.note?.slice(0, 4000) ?? null,
    all_day: parsed.allDay,
    start_at: parsed.start,
    end_at: parsed.end,
    tz: parsed.tz,
    rrule: parsed.rrule,
    exdates: parsed.exdates,
    color: null,
    source: 'import',
    source_id: context.sourceId,
    ext_uid: parsed.uid,
    ext_recurrence_id: parsed.recurrenceId,
    ext_hash: hash(content),
  }
}

/**
 * Vergleicht den abgerufenen Handy-Kalender mit dem, was aus dieser Quelle schon in der App liegt.
 * Abgeglichen wird über die feste Kennung (UID) des Termins, Änderungen fallen über den Inhalt auf.
 */
export function planImport(existing: CalEvent[], parsed: ParsedEvent[], context: ImportContext, newId: () => string = () => crypto.randomUUID()): ImportPlan {
  const from = shiftMonths(context.now, -context.monthsBack)
  const to = shiftMonths(context.now, context.monthsAhead)
  const inWindow = (event: CalEvent) => occurrencesInRange([{ ...event, ext_recurrence_id: null }], from, to).length > 0

  const feed = new Map<string, ParsedEvent>()
  for (const event of parsed) if (!event.cancelled) feed.set(keyOf(event.uid, event.recurrenceId), event)
  const known = new Map(existing.map((event) => [keyOf(event.ext_uid, event.ext_recurrence_id), event]))

  const plan: ImportPlan = { create: [], update: [], remove: [], expired: [] }
  for (const [key, entry] of feed) {
    const old = known.get(key)
    const next = toEvent(entry, context, old?.id ?? newId())
    if (!inWindow(next)) continue
    if (!old) plan.create.push(next)
    else if (old.ext_hash !== next.ext_hash) plan.update.push({ ...next, color: old.color })
  }
  for (const [key, old] of known) {
    const entry = feed.get(key)
    if (!entry) plan.remove.push(old.id)
    else if (!inWindow(toEvent(entry, context, old.id))) plan.expired.push(old.id)
  }
  return plan
}

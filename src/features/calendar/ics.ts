// Liest iCalendar-Daten (RFC 5545), wie sie iCloud und Google unter einem Lese-Link ausliefern.
import { dayMs, fromWall, isValidZone, ZONE } from './time'

export interface ParsedEvent {
  uid: string
  /** Bei einem einzeln verschobenen Termin einer Serie: der ursprüngliche Zeitpunkt (ISO). */
  recurrenceId: string | null
  title: string
  location: string | null
  note: string | null
  allDay: boolean
  /** ISO-Zeitpunkte. Ganztägig: Mitternacht UTC des Datums, Ende exklusiv. */
  start: string
  end: string
  /** Zeitzone, in der die Serie ihre Uhrzeit behält. */
  tz: string
  rrule: string | null
  exdates: string[]
  cancelled: boolean
}

export interface ParsedCalendar {
  name: string | null
  events: ParsedEvent[]
}

interface Line {
  name: string
  params: Record<string, string>
  value: string
}

interface DateValue {
  ms: number
  allDay: boolean
  tz: string
}

function parseLine(raw: string): Line | null {
  let quoted = false
  let colon = -1
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') quoted = !quoted
    else if (raw[i] === ':' && !quoted) {
      colon = i
      break
    }
  }
  if (colon < 0) return null
  const head: string[] = []
  let current = ''
  quoted = false
  for (const char of raw.slice(0, colon)) {
    if (char === '"') quoted = !quoted
    else if (char === ';' && !quoted) {
      head.push(current)
      current = ''
    } else current += char
  }
  head.push(current)
  const params: Record<string, string> = {}
  for (const part of head.slice(1)) {
    const equals = part.indexOf('=')
    if (equals > 0) params[part.slice(0, equals).toUpperCase()] = part.slice(equals + 1)
  }
  return { name: head[0].toUpperCase(), params, value: raw.slice(colon + 1) }
}

const unescapeText = (value: string) =>
  value
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim()

function parseDate(value: string, params: Record<string, string>, fallbackZone: string): DateValue | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim())
  if (!match) return null
  const day = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
  if (!match[4]) return { ms: dayMs(day), allDay: true, tz: fallbackZone }
  const h = Number(match[4])
  const mi = Number(match[5])
  if (match[7]) return { ms: Date.UTC(day.y, day.m - 1, day.d, h, mi), allDay: false, tz: 'UTC' }
  const tz = params.TZID && isValidZone(params.TZID) ? params.TZID : fallbackZone
  return { ms: fromWall({ ...day, h, mi }, tz), allDay: false, tz }
}

function parseDuration(value: string): number | null {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim())
  if (!match) return null
  const [weeks, days, hours, minutes, seconds] = match.slice(2).map((part) => Number(part ?? 0))
  const ms = (((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60_000 + seconds * 1000
  return match[1] === '-' ? -ms : ms
}

export function parseIcs(text: string): ParsedCalendar {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Unter diesem Link liegt kein Kalender.')
  // Lange Zeilen sind umgebrochen: Eine Fortsetzung beginnt mit Leerzeichen oder Tab.
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')

  let name: string | null = null
  let zone = ZONE
  for (const raw of lines) {
    if (/^X-WR-CALNAME[;:]/i.test(raw)) name = unescapeText(parseLine(raw)?.value ?? '') || null
    if (/^X-WR-TIMEZONE[;:]/i.test(raw)) {
      const value = parseLine(raw)?.value.trim() ?? ''
      if (isValidZone(value)) zone = value
    }
  }

  const events: ParsedEvent[] = []
  const stack: string[] = []
  let props: Line[] = []
  for (const raw of lines) {
    const line = parseLine(raw)
    if (!line) continue
    if (line.name === 'BEGIN') {
      stack.push(line.value.trim().toUpperCase())
      if (stack[stack.length - 1] === 'VEVENT') props = []
      continue
    }
    if (line.name === 'END') {
      const closed = stack.pop()
      if (closed === 'VEVENT') {
        const event = buildEvent(props, zone)
        if (event) events.push(event)
      }
      continue
    }
    // Eigenschaften von Erinnerungen (VALARM) im Termin gehören nicht zum Termin selbst.
    if (stack[stack.length - 1] === 'VEVENT') props.push(line)
  }
  return { name, events }
}

function buildEvent(props: Line[], zone: string): ParsedEvent | null {
  const get = (name: string) => props.find((line) => line.name === name)
  const uid = get('UID')?.value.trim()
  const startLine = get('DTSTART')
  const start = startLine ? parseDate(startLine.value, startLine.params, zone) : null
  if (!uid || !start) return null

  const endLine = get('DTEND')
  const duration = get('DURATION') ? parseDuration(get('DURATION')!.value) : null
  let endMs = endLine ? parseDate(endLine.value, endLine.params, start.tz === 'UTC' ? zone : start.tz)?.ms : undefined
  if (endMs === undefined && duration !== null) endMs = start.ms + duration
  if (endMs === undefined || endMs < start.ms) endMs = start.allDay ? start.ms + 86_400_000 : start.ms
  if (start.allDay && endMs === start.ms) endMs = start.ms + 86_400_000

  const seriesZone = start.tz === 'UTC' ? zone : start.tz
  const exdates = props
    .filter((line) => line.name === 'EXDATE')
    .flatMap((line) => line.value.split(',').map((value) => parseDate(value, line.params, seriesZone)))
    .filter((value): value is DateValue => value !== null)
    .map((value) => new Date(value.ms).toISOString())
  const recurrenceLine = get('RECURRENCE-ID')
  const recurrence = recurrenceLine ? parseDate(recurrenceLine.value, recurrenceLine.params, start.tz === 'UTC' ? zone : start.tz) : null
  const text = (name: string) => {
    const value = unescapeText(get(name)?.value ?? '')
    return value || null
  }

  return {
    uid,
    recurrenceId: recurrence ? new Date(recurrence.ms).toISOString() : null,
    title: text('SUMMARY') ?? 'Ohne Titel',
    location: text('LOCATION'),
    note: text('DESCRIPTION'),
    allDay: start.allDay,
    start: new Date(start.ms).toISOString(),
    end: new Date(endMs).toISOString(),
    tz: start.tz,
    rrule: get('RRULE')?.value.trim().toUpperCase() || null,
    exdates,

    cancelled: (get('STATUS')?.value.trim().toUpperCase() ?? '') === 'CANCELLED',
  }
}

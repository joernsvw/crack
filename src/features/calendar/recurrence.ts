// Wiederholungen nach iCalendar (RFC 5545, RRULE). Gerechnet wird in Wanduhrzeit:
// Ein Termin um 18 Uhr bleibt auch nach der Zeitumstellung um 18 Uhr.
import { addDays, DAY_MS, dayMs, daysInMonth, fromWall, weekday, type Day, type Wall } from './time'

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'

export interface Rule {
  freq: Freq
  interval: number
  count: number | null
  /** Rohwert von UNTIL: "20270131" oder "20270131T225959Z". */
  until: string | null
  /** ord 0 = jeder dieser Wochentage, 2 = der zweite, -1 = der letzte. wd: Montag = 0. */
  byDay: { ord: number; wd: number }[]
  byMonthDay: number[]
  byMonth: number[]
  /** false: Die Regel nutzt Teile, die hier nicht berechnet werden. Dann zählt nur der erste Termin. */
  supported: boolean
}

const WEEKDAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
const FREQS: Freq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']
const MAX_OCCURRENCES = 3000

export function parseRule(text: string | null | undefined): Rule | null {
  if (!text) return null
  const parts = new Map<string, string>()
  for (const part of text.replace(/^RRULE:/i, '').split(';')) {
    const [key, value] = part.split('=')
    if (key && value) parts.set(key.trim().toUpperCase(), value.trim().toUpperCase())
  }
  const freq = parts.get('FREQ') as Freq | undefined
  if (!freq) return null
  const numbers = (key: string) =>
    (parts.get(key) ?? '')
      .split(',')
      .map(Number)
      .filter((value) => Number.isInteger(value) && value !== 0)
  const byDay = (parts.get('BYDAY') ?? '')
    .split(',')
    .filter(Boolean)
    .map((entry) => {
      const match = /^([+-]?\d+)?([A-Z]{2})$/.exec(entry)
      return match ? { ord: Number(match[1] ?? 0), wd: WEEKDAY_CODES.indexOf(match[2]) } : { ord: 0, wd: -1 }
    })
  const known = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'WKST']
  const supported =
    FREQS.includes(freq) &&
    [...parts.keys()].every((key) => known.includes(key)) &&
    byDay.every((entry) => entry.wd >= 0) &&
    // Die Woche beginnt hier immer montags, wie in Deutschland üblich.
    (parts.get('WKST') ?? 'MO') === 'MO'
  return {
    freq,
    interval: Math.max(1, Number(parts.get('INTERVAL') ?? 1) || 1),
    count: parts.has('COUNT') ? Math.max(1, Number(parts.get('COUNT')) || 1) : null,
    until: parts.get('UNTIL') ?? null,
    byDay,
    byMonthDay: numbers('BYMONTHDAY'),
    byMonth: numbers('BYMONTH'),
    supported,
  }
}

/** Regel für Termine, die in der App angelegt werden. until ist der letzte Tag als "YYYY-MM-DD". */
export function buildRule(freq: Freq, until: string | null): string {
  return `FREQ=${freq}${until ? `;UNTIL=${until.replaceAll('-', '')}` : ''}`
}

/** Die Tage eines Monats, auf die die Regel fällt. */
function monthDays(y: number, m: number, rule: Rule, fallback: number): number[] {
  const total = daysInMonth(y, m)
  let days: number[]
  if (rule.byMonthDay.length > 0) {
    days = rule.byMonthDay.map((value) => (value < 0 ? total + 1 + value : value))
    if (rule.byDay.length > 0) days = days.filter((d) => rule.byDay.some((entry) => entry.wd === weekday({ y, m, d })))
  } else if (rule.byDay.length > 0) {
    days = []
    for (const { ord, wd } of rule.byDay) {
      const matching: number[] = []
      for (let d = 1; d <= total; d++) if (weekday({ y, m, d }) === wd) matching.push(d)
      if (ord === 0) days.push(...matching)
      else {
        const pick = ord > 0 ? matching[ord - 1] : matching[matching.length + ord]
        if (pick) days.push(pick)
      }
    }
  } else {
    days = [fallback]
  }
  return [...new Set(days)].filter((d) => d >= 1 && d <= total).sort((a, b) => a - b)
}

/** Kandidaten-Tage der n-ten Periode (Tag, Woche, Monat oder Jahr) ab dem Starttermin. */
function periodDays(start: Day, rule: Rule, n: number): Day[] {
  const step = n * rule.interval
  if (rule.freq === 'DAILY') {
    const day = addDays(start, step)
    const fits =
      (rule.byDay.length === 0 || rule.byDay.some((entry) => entry.wd === weekday(day))) &&
      (rule.byMonthDay.length === 0 || monthDays(day.y, day.m, { ...rule, byDay: [] }, day.d).includes(day.d))
    return fits ? [day] : []
  }
  if (rule.freq === 'WEEKLY') {
    const monday = addDays(start, -weekday(start) + step * 7)
    const days = rule.byDay.length > 0 ? rule.byDay.map((entry) => entry.wd) : [weekday(start)]
    return [...new Set(days)].sort((a, b) => a - b).map((wd) => addDays(monday, wd))
  }
  if (rule.freq === 'MONTHLY') {
    const index = start.y * 12 + (start.m - 1) + step
    const y = Math.floor(index / 12)
    const m = (index % 12) + 1
    return monthDays(y, m, rule, start.d).map((d) => ({ y, m, d }))
  }
  const y = start.y + step
  const months = rule.byMonth.length > 0 ? [...rule.byMonth].sort((a, b) => a - b) : [start.m]
  return months.flatMap((m) => monthDays(y, m, rule, start.d).map((d) => ({ y, m, d })))
}

const PERIOD_DAYS: Record<Freq, number> = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }

export interface Series {
  /** Erster Termin als Wanduhrzeit in tz. Bei ganztägigen Terminen zählt nur das Datum. */
  start: Wall
  allDay: boolean
  tz: string
  rule: Rule
}

/**
 * Alle Startzeitpunkte der Serie zwischen from und to (in ms).
 * Ausgelassene Termine (EXDATE) zählen bei COUNT mit, werden aber nicht geliefert.
 */
export function expand(series: Series, from: number, to: number, excluded: ReadonlySet<number> = new Set()): number[] {
  const { start, allDay, tz, rule } = series
  const instant = (day: Day) => (allDay ? dayMs(day) : fromWall({ ...day, h: start.h, mi: start.mi }, tz))
  const first = instant(start)
  if (!rule.supported) return first >= from && first < to && !excluded.has(first) ? [first] : []

  let until = Infinity
  if (rule.until) {
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(rule.until)
    if (match) {
      const day = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
      if (!match[4]) until = allDay ? dayMs(day) : fromWall({ ...day, h: 23, mi: 59 }, tz)
      else if (match[7]) until = Date.UTC(day.y, day.m - 1, day.d, Number(match[4]), Number(match[5]))
      else until = fromWall({ ...day, h: Number(match[4]), mi: Number(match[5]) }, tz)
    }
  }

  const startDay = dayMs(start)
  // Ohne COUNT lange Serien nicht von Anfang an durchzählen, sondern kurz vor den gesuchten Zeitraum springen.
  let n = rule.count === null ? Math.max(0, Math.floor((from - first) / (PERIOD_DAYS[rule.freq] * rule.interval * DAY_MS)) - 1) : 0
  const result: number[] = []
  let seen = 0
  for (let guard = 0; guard < 20_000; guard++, n++) {
    for (const day of periodDays(start, rule, n)) {
      if (dayMs(day) < startDay) continue
      if (rule.byMonth.length > 0 && rule.freq !== 'YEARLY' && !rule.byMonth.includes(day.m)) continue
      const at = instant(day)
      if (at > until || at >= to) return result
      seen++
      if (at >= from && !excluded.has(at)) result.push(at)
      if ((rule.count !== null && seen >= rule.count) || result.length >= MAX_OCCURRENCES) return result
    }
    // Abbruch, sobald die ganze Periode hinter dem gesuchten Zeitraum liegt.
    const periodStart = rule.freq === 'DAILY' ? dayMs(addDays(start, n * rule.interval)) : null
    if (periodStart !== null && periodStart >= to) return result
  }
  return result
}

/** Kurzer deutscher Text zur Regel, zum Beispiel "Wöchentlich bis 31.01.2027". */
export function describeRule(text: string | null): string | null {
  const rule = parseRule(text)
  if (!rule) return null
  const names: Record<Freq, [string, string]> = {
    DAILY: ['Täglich', 'Tage'],
    WEEKLY: ['Wöchentlich', 'Wochen'],
    MONTHLY: ['Monatlich', 'Monate'],
    YEARLY: ['Jährlich', 'Jahre'],
  }
  let label = rule.interval === 1 ? names[rule.freq][0] : `Alle ${rule.interval} ${names[rule.freq][1]}`
  const match = rule.until ? /^(\d{4})(\d{2})(\d{2})/.exec(rule.until) : null
  if (match) label += ` bis ${match[3]}.${match[2]}.${match[1]}`
  else if (rule.count) label += `, ${rule.count}-mal`
  return rule.supported ? label : `${label} (Sonderregel, nur der erste Termin wird gezeigt)`
}

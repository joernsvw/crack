// Zeitrechnung des Kalenders. Angezeigt und eingegeben wird immer in deutscher Zeit, egal wo das Handy gerade ist.

export const ZONE = 'Europe/Berlin'

/** Uhrzeit "an der Wand" in einer Zeitzone. Monat 1 bis 12. */
export interface Wall {
  y: number
  m: number
  d: number
  h: number
  mi: number
}

export interface Day {
  y: number
  m: number
  d: number
}

const DAY_MS = 86_400_000
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(tz: string): Intl.DateTimeFormat {
  let found = formatters.get(tz)
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
    formatters.set(tz, found)
  }
  return found
}

export function isValidZone(tz: string): boolean {
  try {
    formatter(tz)
    return true
  } catch {
    return false
  }
}

/** Zeitpunkt als Wanduhrzeit in der Zeitzone. */
export function toWall(ms: number, tz = ZONE): Wall {
  const wall = { y: 0, m: 0, d: 0, h: 0, mi: 0 }
  for (const part of formatter(tz).formatToParts(ms)) {
    if (part.type === 'year') wall.y = Number(part.value)
    else if (part.type === 'month') wall.m = Number(part.value)
    else if (part.type === 'day') wall.d = Number(part.value)
    else if (part.type === 'hour') wall.h = Number(part.value) % 24
    else if (part.type === 'minute') wall.mi = Number(part.value)
  }
  return wall
}

function offset(ms: number, tz: string): number {
  const wall = toWall(ms, tz)
  return Date.UTC(wall.y, wall.m - 1, wall.d, wall.h, wall.mi) - Math.floor(ms / 60_000) * 60_000
}

/** Wanduhrzeit in der Zeitzone als Zeitpunkt. Beachtet Sommer- und Winterzeit. */
export function fromWall(wall: Wall, tz = ZONE): number {
  const guess = Date.UTC(wall.y, wall.m - 1, wall.d, wall.h, wall.mi)
  // Zweiter Durchgang: Rund um die Zeitumstellung stimmt der erste Versatz noch nicht.
  const first = guess - offset(guess, tz)
  return guess - offset(first, tz)
}

export const dayMs = (day: Day) => Date.UTC(day.y, day.m - 1, day.d)

export function msDay(ms: number): Day {
  const date = new Date(ms)
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() }
}

export const addDays = (day: Day, count: number): Day => msDay(dayMs(day) + count * DAY_MS)

/** Wochentag, Montag = 0. */
export const weekday = (day: Day) => (new Date(dayMs(day)).getUTCDay() + 6) % 7

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

const two = (value: number) => String(value).padStart(2, '0')

/** Schlüssel eines Tages, zugleich der Wert von <input type="date">. */
export const dayKey = (day: Day) => `${day.y}-${two(day.m)}-${two(day.d)}`

export function parseDayKey(key: string): Day {
  const [y, m, d] = key.split('-').map(Number)
  return { y, m, d }
}

export const timeKey = (wall: Wall) => `${two(wall.h)}:${two(wall.mi)}`

export const today = (now = Date.now()): Day => {
  const wall = toWall(now)
  return { y: wall.y, m: wall.m, d: wall.d }
}

const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

export const monthTitle = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`

/** Zum Beispiel "Donnerstag, 24. Dezember". */
export const dayTitle = (day: Day, withYear = false) =>
  `${WEEKDAYS[weekday(day)]}, ${day.d}. ${MONTHS[day.m - 1]}${withYear ? ` ${day.y}` : ''}`

export const shortDate = (day: Day) => `${two(day.d)}.${two(day.m)}.${day.y}`

export function formatDateTime(ms: number): string {
  const wall = toWall(ms)
  return `${shortDate(wall)}, ${timeKey(wall)} Uhr`
}

export { DAY_MS }

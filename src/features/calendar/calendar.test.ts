import { describe, expect, it } from 'vitest'
import { parseIcs } from './ics'
import { groupByDay, occurrencesInRange, planImport, type CalEvent, type ImportContext } from './model'
import { buildRule, describeRule, expand, parseRule, type Series } from './recurrence'
import { dayKey, dayTitle, fromWall, toWall, weekday } from './time'

const utc = (text: string) => Date.parse(text)
const berlin = (y: number, m: number, d: number, h = 0, mi = 0) => fromWall({ y, m, d, h, mi })
const iso = (ms: number) => new Date(ms).toISOString()

describe('Zeit', () => {
  it('rechnet deutsche Zeit in Winter- und Sommerzeit um', () => {
    expect(iso(berlin(2026, 12, 24, 18))).toBe('2026-12-24T17:00:00.000Z')
    expect(iso(berlin(2026, 7, 1, 18))).toBe('2026-07-01T16:00:00.000Z')
    expect(toWall(utc('2026-07-01T16:00:00Z'))).toEqual({ y: 2026, m: 7, d: 1, h: 18, mi: 0 })
    // Mitternacht darf nicht als Stunde 24 erscheinen.
    expect(toWall(utc('2026-12-24T23:00:00Z'))).toEqual({ y: 2026, m: 12, d: 25, h: 0, mi: 0 })
  })

  it('trifft die Stunden direkt um die Zeitumstellung', () => {
    // 29. März 2026: Um 2 Uhr springt die Uhr auf 3 Uhr.
    expect(iso(berlin(2026, 3, 29, 1, 30))).toBe('2026-03-29T00:30:00.000Z')
    expect(iso(berlin(2026, 3, 29, 3, 30))).toBe('2026-03-29T01:30:00.000Z')
    // 25. Oktober 2026: zurück auf Winterzeit.
    expect(iso(berlin(2026, 10, 25, 12))).toBe('2026-10-25T11:00:00.000Z')
  })

  it('kennt Wochentage und deutsche Datumstexte', () => {
    expect(weekday({ y: 2026, m: 12, d: 17 })).toBe(3)
    expect(dayTitle({ y: 2026, m: 12, d: 24 })).toBe('Donnerstag, 24. Dezember')
    expect(dayKey({ y: 2027, m: 1, d: 5 })).toBe('2027-01-05')
  })
})

describe('Wiederholungen', () => {
  const series = (rule: string, start = { y: 2026, m: 3, d: 5, h: 18, mi: 0 }, allDay = false): Series => ({
    start,
    allDay,
    tz: 'Europe/Berlin',
    rule: parseRule(rule)!,
  })
  const days = (list: number[]) => list.map((at) => dayKey(toWall(at)))
  const all = [utc('2020-01-01T00:00:00Z'), utc('2040-01-01T00:00:00Z')] as const

  it('wiederholt jeden Donnerstag und behält 18 Uhr über die Zeitumstellung', () => {
    const result = expand(series('FREQ=WEEKLY'), utc('2026-03-01T00:00:00Z'), utc('2026-04-10T00:00:00Z'))
    expect(days(result)).toEqual(['2026-03-05', '2026-03-12', '2026-03-19', '2026-03-26', '2026-04-02', '2026-04-09'])
    expect(result.map((at) => toWall(at).h)).toEqual([18, 18, 18, 18, 18, 18])
    // Vor der Umstellung 17 Uhr UTC, danach 16 Uhr UTC.
    expect(iso(result[3])).toBe('2026-03-26T17:00:00.000Z')
    expect(iso(result[4])).toBe('2026-04-02T16:00:00.000Z')
  })

  it('endet am Enddatum einschließlich', () => {
    const rule = buildRule('WEEKLY', '2026-03-19')
    expect(rule).toBe('FREQ=WEEKLY;UNTIL=20260319')
    expect(days(expand(series(rule), ...all))).toEqual(['2026-03-05', '2026-03-12', '2026-03-19'])
  })

  it('zählt COUNT ab dem ersten Termin, auch wenn der Zeitraum später beginnt', () => {
    const result = expand(series('FREQ=DAILY;COUNT=5'), utc('2026-03-07T00:00:00Z'), all[1])
    expect(days(result)).toEqual(['2026-03-07', '2026-03-08', '2026-03-09'])
  })

  it('kennt mehrere Wochentage und Abstände', () => {
    const result = expand(series('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;COUNT=5'), ...all)
    expect(days(result)).toEqual(['2026-03-05', '2026-03-16', '2026-03-19', '2026-03-30', '2026-04-02'])
  })

  it('wiederholt monatlich am selben Tag und überspringt zu kurze Monate', () => {
    const result = expand(series('FREQ=MONTHLY;COUNT=4', { y: 2026, m: 1, d: 31, h: 9, mi: 0 }), ...all)
    expect(days(result)).toEqual(['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31'])
  })

  it('kennt den zweiten Dienstag und den letzten Freitag im Monat', () => {
    const second = expand(series('FREQ=MONTHLY;BYDAY=2TU;COUNT=3', { y: 2026, m: 1, d: 13, h: 9, mi: 0 }), ...all)
    expect(days(second)).toEqual(['2026-01-13', '2026-02-10', '2026-03-10'])
    const last = expand(series('FREQ=MONTHLY;BYDAY=-1FR;COUNT=3', { y: 2026, m: 1, d: 30, h: 9, mi: 0 }), ...all)
    expect(days(last)).toEqual(['2026-01-30', '2026-02-27', '2026-03-27'])
  })

  it('wiederholt Geburtstage jährlich als ganztägige Termine', () => {
    const birthday = series('FREQ=YEARLY', { y: 1990, m: 5, d: 17, h: 0, mi: 0 }, true)
    const result = expand(birthday, utc('2026-01-01T00:00:00Z'), utc('2028-01-01T00:00:00Z'))
    expect(result.map(iso)).toEqual(['2026-05-17T00:00:00.000Z', '2027-05-17T00:00:00.000Z'])
  })

  it('springt bei alten Serien direkt in den gesuchten Zeitraum', () => {
    const old = series('FREQ=DAILY', { y: 2010, m: 1, d: 1, h: 7, mi: 30 })
    const result = expand(old, utc('2026-06-01T00:00:00Z'), utc('2026-06-03T00:00:00Z'))
    expect(days(result)).toEqual(['2026-06-01', '2026-06-02'])
  })

  it('lässt ausgenommene Termine weg', () => {
    const skip = new Set([berlin(2026, 3, 12, 18)])
    expect(days(expand(series('FREQ=WEEKLY;COUNT=3'), all[0], all[1], skip))).toEqual(['2026-03-05', '2026-03-19'])
  })

  it('zeigt bei unbekannten Sonderregeln nur den ersten Termin', () => {
    const rule = parseRule('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1')!
    expect(rule.supported).toBe(false)
    expect(expand({ start: { y: 2026, m: 3, d: 31, h: 9, mi: 0 }, allDay: false, tz: 'Europe/Berlin', rule }, ...all)).toHaveLength(1)
  })

  it('beschreibt die Regel auf Deutsch', () => {
    expect(describeRule('FREQ=WEEKLY;UNTIL=20270131')).toBe('Wöchentlich bis 31.01.2027')
    expect(describeRule('FREQ=WEEKLY;INTERVAL=2')).toBe('Alle 2 Wochen')
    expect(describeRule(null)).toBeNull()
  })
})

const FEED = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'X-WR-CALNAME:Privat',
  'X-WR-TIMEZONE:Europe/Berlin',
  'BEGIN:VEVENT',
  'UID:zahnarzt@icloud',
  'DTSTART;TZID=Europe/Berlin:20261221T093000',
  'DTEND;TZID=Europe/Berlin:20261221T101500',
  'SUMMARY:Zahnarzt\\, Kontrolle',
  'LOCATION:Praxis am Markt',
  'DESCRIPTION:Karte mitnehmen\\nund Bonusheft mit einer sehr langen Zeile die im Kalender umgebr',
  ' ochen wird',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'DESCRIPTION:Erinnerung',
  'TRIGGER:-PT30M',
  'END:VALARM',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:sport@google',
  'DTSTART;TZID=Europe/Berlin:20261203T180000',
  'DTEND;TZID=Europe/Berlin:20261203T193000',
  'RRULE:FREQ=WEEKLY;BYDAY=TH',
  'EXDATE;TZID=Europe/Berlin:20261224T180000',
  'SUMMARY:Sport',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:sport@google',
  'RECURRENCE-ID;TZID=Europe/Berlin:20261217T180000',
  'DTSTART;TZID=Europe/Berlin:20261218T170000',
  'DTEND;TZID=Europe/Berlin:20261218T183000',
  'SUMMARY:Sport (verschoben)',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:urlaub@icloud',
  'DTSTART;VALUE=DATE:20261228',
  'DTEND;VALUE=DATE:20270102',
  'SUMMARY:Urlaub',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:flug@google',
  'DTSTART:20270115T063000Z',
  'DURATION:PT2H15M',
  'SUMMARY:Flug',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:abgesagt@google',
  'DTSTART:20261222T100000Z',
  'DTEND:20261222T110000Z',
  'STATUS:CANCELLED',
  'SUMMARY:Abgesagt',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

describe('Handy-Kalender einlesen', () => {
  const calendar = parseIcs(FEED)
  const find = (uid: string, moved = false) => calendar.events.find((event) => event.uid === uid && Boolean(event.recurrenceId) === moved)!

  it('liest Namen, Texte und umgebrochene Zeilen', () => {
    expect(calendar.name).toBe('Privat')
    expect(calendar.events).toHaveLength(6)
    expect(find('zahnarzt@icloud')).toMatchObject({
      title: 'Zahnarzt, Kontrolle',
      location: 'Praxis am Markt',
      note: 'Karte mitnehmen\nund Bonusheft mit einer sehr langen Zeile die im Kalender umgebrochen wird',
      allDay: false,
      start: '2026-12-21T08:30:00.000Z',
      end: '2026-12-21T09:15:00.000Z',
    })
  })

  it('liest Serien mit Ausnahme und einzeln verschobenem Termin', () => {
    expect(find('sport@google')).toMatchObject({ rrule: 'FREQ=WEEKLY;BYDAY=TH', exdates: ['2026-12-24T17:00:00.000Z'], tz: 'Europe/Berlin' })
    expect(find('sport@google', true)).toMatchObject({ recurrenceId: '2026-12-17T17:00:00.000Z', start: '2026-12-18T16:00:00.000Z' })
  })

  it('liest ganztägige Termine als Datum und UTC-Termine mit Dauer', () => {
    expect(find('urlaub@icloud')).toMatchObject({ allDay: true, start: '2026-12-28T00:00:00.000Z', end: '2027-01-02T00:00:00.000Z' })
    expect(find('flug@google')).toMatchObject({ allDay: false, start: '2027-01-15T06:30:00.000Z', end: '2027-01-15T08:45:00.000Z', tz: 'UTC' })
    expect(find('abgesagt@google').cancelled).toBe(true)
  })

  it('lehnt alles ab, was kein Kalender ist', () => {
    expect(() => parseIcs('<html>Anmelden</html>')).toThrow('kein Kalender')
  })
})

describe('Import ohne Duplikate', () => {
  const context: ImportContext = { householdId: 'h', ownerId: 'u1', sourceId: 's1', now: utc('2026-12-17T10:00:00Z'), monthsBack: 1, monthsAhead: 12 }
  let counter = 0
  const id = () => `neu-${++counter}`
  const first = planImport([], parseIcs(FEED).events, context, id)

  it('übernimmt beim ersten Mal alle Termine im Zeitraum, abgesagte nicht', () => {
    expect(first.create.map((event) => event.title).sort()).toEqual(['Flug', 'Sport', 'Sport (verschoben)', 'Urlaub', 'Zahnarzt, Kontrolle'])
    expect(first.create.every((event) => event.source === 'import' && event.owner_id === 'u1' && event.source_id === 's1')).toBe(true)
    expect(first.update).toEqual([])
    expect(first.remove).toEqual([])
  })

  it('erzeugt beim zweiten Import nichts doppelt', () => {
    const again = planImport(first.create, parseIcs(FEED).events, context, id)
    expect(again).toEqual({ create: [], update: [], remove: [], expired: [] })
  })

  it('erkennt geänderte und gelöschte Termine', () => {
    const changed = FEED.replace('20261221T093000', '20261221T110000').replace('20261221T101500', '20261221T114500')
    const withoutFlight = changed.replace(/BEGIN:VEVENT\r\nUID:flug@google[\s\S]*?END:VEVENT\r\n/, '')
    const plan = planImport(first.create, parseIcs(withoutFlight).events, context, id)
    expect(plan.create).toEqual([])
    expect(plan.update.map((event) => [event.title, event.start_at])).toEqual([['Zahnarzt, Kontrolle', '2026-12-21T10:00:00.000Z']])
    expect(plan.update[0].id).toBe(first.create.find((event) => event.title.startsWith('Zahnarzt'))!.id)
    expect(plan.remove).toEqual([first.create.find((event) => event.title === 'Flug')!.id])
  })

  it('lässt Termine außerhalb des Zeitraums weg und räumt abgelaufene auf', () => {
    const later = { ...context, now: utc('2027-03-01T10:00:00Z') }
    const plan = planImport(first.create, parseIcs(FEED).events, later, id)
    // Zahnarzt, Urlaub, Flug und der verschobene Termin liegen jetzt mehr als einen Monat zurück, die Serie läuft weiter.
    expect(plan.expired).toHaveLength(4)
    expect(plan.remove).toEqual([])
    const short = planImport([], parseIcs(FEED).events, { ...context, monthsAhead: 0, monthsBack: 0 }, id)
    expect(short.create).toEqual([])
  })
})

describe('Termine im Kalender', () => {
  const context: ImportContext = { householdId: 'h', ownerId: 'u1', sourceId: 's1', now: utc('2026-12-17T10:00:00Z'), monthsBack: 1, monthsAhead: 12 }
  const imported = planImport([], parseIcs(FEED).events, context, () => crypto.randomUUID()).create
  const own: CalEvent = {
    id: 'eigen',
    household_id: 'h',
    owner_id: null,
    title: 'Silvester',
    location: null,
    note: null,
    all_day: false,
    start_at: iso(berlin(2026, 12, 31, 20)),
    end_at: iso(berlin(2027, 1, 1, 2)),
    tz: 'Europe/Berlin',
    rrule: null,
    exdates: [],
    color: null,
    source: 'app',
    source_id: null,
    ext_uid: null,
    ext_recurrence_id: null,
    ext_hash: null,
  }
  const byDay = groupByDay(occurrencesInRange([...imported, own], berlin(2026, 12, 1), berlin(2027, 1, 12)))
  const titles = (key: string) => (byDay.get(key) ?? []).map((occurrence) => occurrence.event.title)

  it('zeigt die Serie jeden Donnerstag, ohne Ausnahme und ohne den verschobenen Termin', () => {
    expect(titles('2026-12-03')).toEqual(['Sport'])
    expect(titles('2026-12-10')).toEqual(['Sport'])
    expect(titles('2026-12-17')).toEqual([])
    expect(titles('2026-12-18')).toEqual(['Sport (verschoben)'])
    expect(titles('2026-12-24')).toEqual([])
    expect(titles('2027-01-07')).toEqual(['Sport'])
  })

  it('verteilt mehrtägige Termine auf ihre Tage, ganztägige zuerst', () => {
    expect(titles('2026-12-27')).toEqual([])
    expect(titles('2026-12-28')).toEqual(['Urlaub'])
    expect(titles('2026-12-31')).toEqual(['Urlaub', 'Sport', 'Silvester'])
    expect(titles('2027-01-01')).toEqual(['Urlaub', 'Silvester'])
    expect(titles('2027-01-02')).toEqual([])
  })
  it('lässt einzelne Termine einer eigenen Serie ausfallen, auch über die Zeitumstellung', () => {
    const weekly: CalEvent = {
      ...own,
      id: 'serie',
      title: 'Chor',
      start_at: iso(berlin(2026, 3, 12, 18)),
      end_at: iso(berlin(2026, 3, 12, 19)),
      rrule: 'FREQ=WEEKLY',
      // Ausnahmen wie im Termin-Dialog: Tag plus Uhrzeit der Serie in deutscher Zeit.
      exdates: [iso(berlin(2026, 3, 19, 18)), iso(berlin(2026, 4, 2, 18))],
    }
    const days = [...groupByDay(occurrencesInRange([weekly], berlin(2026, 3, 1), berlin(2026, 4, 20))).keys()].sort()
    expect(days).toEqual(['2026-03-12', '2026-03-26', '2026-04-09', '2026-04-16'])
  })
})

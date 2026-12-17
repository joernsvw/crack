import { useMemo, useRef, useState, type TouchEvent } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Download, MapPin, Plus, Repeat } from 'lucide-react'
import { EmptyState, ErrorBox, PageHeader, Spinner } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useHousehold } from '../../context/HouseholdContext'
import { readCache, writeCache } from '../../lib/cache'
import type { Member } from '../../lib/types'
import { eventColor, PERSON_COLORS, SHARED_COLOR, useCalendarEvents } from './data'
import { EventSheet } from './EventSheet'
import { ImportSheet } from './ImportSheet'
import { groupByDay, occurrencesInRange, type CalEvent, type Occurrence } from './model'
import { addDays, DAY_MS, dayKey, dayMs, daysInMonth, dayTitle, fromWall, monthTitle, parseDayKey, timeKey, today, toWall, weekday, WEEKDAYS_SHORT, type Day } from './time'

const SHARED = 'shared'
const VIEW_KEY = 'calendar-view'
const AGENDA_DAYS = 120

/** Uhrzeit-Text eines Termins für einen bestimmten Tag, auch wenn er über Mitternacht oder mehrere Tage geht. */
function timeText(occurrence: Occurrence, day: Day): string {
  if (occurrence.event.all_day) return 'Ganztägig'
  const start = toWall(occurrence.start)
  const end = toWall(occurrence.end)
  const startsToday = dayKey(start) === dayKey(day)
  const endsToday = dayKey(toWall(Math.max(occurrence.start, occurrence.end - 1))) === dayKey(day)
  if (startsToday && endsToday) return occurrence.end === occurrence.start ? timeKey(start) : `${timeKey(start)} – ${timeKey(end)}`
  if (startsToday) return `ab ${timeKey(start)}`
  if (endsToday) return `bis ${timeKey(end)}`
  return 'Ganztägig'
}

function EventRow({ occurrence, day, members, onOpen }: { occurrence: Occurrence; day: Day; members: Member[]; onOpen: (occurrence: Occurrence) => void }) {
  const { event } = occurrence
  const owner = members.find((member) => member.user_id === event.owner_id)
  return (
    <li>
      <button className="flex w-full items-stretch gap-3 px-3 py-2.5 text-left active:bg-surface-2" onClick={() => onOpen(occurrence)}>
        <span className="w-1.5 shrink-0 rounded-full" style={{ background: eventColor(event, members) }} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{event.title}</span>
            {event.rrule && <Repeat size={14} className="shrink-0 text-muted" aria-label="Wiederholt sich" />}
          </span>
          <span className="block text-sm text-muted">{timeText(occurrence, day)}</span>
          {event.location && (
            <span className="flex items-center gap-1 text-sm text-muted">
              <MapPin size={13} className="shrink-0" aria-hidden />
              <span className="truncate">{event.location}</span>
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end justify-center gap-1 text-xs text-muted">
          <span>{owner ? owner.display_name : 'Gemeinsam'}</span>
          {event.source === 'import' && <span className="rounded-full bg-surface-2 px-2 py-0.5">extern</span>}
        </span>
      </button>
    </li>
  )
}

export function CalendarPage() {
  const { user } = useAuth()
  const { householdId, members } = useHousehold()
  const { data, loading, error, refresh } = useCalendarEvents(householdId)
  const now = today()

  const [view, setView] = useState<'month' | 'agenda'>(() => readCache<'month' | 'agenda'>(VIEW_KEY) ?? 'month')
  const [month, setMonth] = useState({ y: now.y, m: now.m })
  const [selected, setSelected] = useState<Day>(now)
  const [hidden, setHidden] = useState<string[]>([])
  const [editing, setEditing] = useState<{ event: CalEvent | null; start: number | null } | null>(null)
  const [importing, setImporting] = useState(false)
  const touch = useRef<{ x: number; y: number } | null>(null)

  const events = useMemo(
    () => (data ?? []).filter((event) => !hidden.includes(event.owner_id ?? SHARED)),
    [data, hidden],
  )

  const first = { y: month.y, m: month.m, d: 1 }
  const gridStart = addDays(first, -weekday(first))
  const weeks = Math.ceil((weekday(first) + daysInMonth(month.y, month.m)) / 7)
  const gridKey = dayKey(gridStart)

  const monthDays = useMemo(() => {
    const start = parseDayKey(gridKey)
    // Einen Tag Rand auf beiden Seiten: Ganztägige Termine liegen auf UTC-Mitternacht, nicht auf deutscher.
    return groupByDay(occurrencesInRange(events, dayMs(start) - DAY_MS, dayMs(addDays(start, weeks * 7)) + DAY_MS))
  }, [events, gridKey, weeks])

  const todayKey = dayKey(now)
  const tomorrowKey = dayKey(addDays(now, 1))
  const relative = (key: string) => (key === todayKey ? 'Heute · ' : key === tomorrowKey ? 'Morgen · ' : '')
  const countText = (count: number) => `${count} ${count === 1 ? 'Termin' : 'Termine'}`
  const agenda = useMemo(() => {
    if (view !== 'agenda') return []
    const start = parseDayKey(todayKey)
    const from = fromWall({ ...start, h: 0, mi: 0 })
    const grouped = groupByDay(occurrencesInRange(events, from - DAY_MS, from + AGENDA_DAYS * DAY_MS))
    return [...grouped.entries()].filter(([key]) => key >= todayKey).sort(([a], [b]) => a.localeCompare(b))
  }, [events, todayKey, view])

  const changeView = (next: 'month' | 'agenda') => {
    setView(next)
    writeCache(VIEW_KEY, next)
  }
  const shiftMonth = (delta: number) => {
    const index = month.y * 12 + (month.m - 1) + delta
    const next = { y: Math.floor(index / 12), m: (index % 12) + 1 }
    setMonth(next)
    setSelected(next.y === now.y && next.m === now.m ? now : { ...next, d: 1 })
  }
  const goToday = () => {
    setMonth({ y: now.y, m: now.m })
    setSelected(now)
  }
  const pick = (day: Day) => {
    setSelected(day)
    if (day.m !== month.m || day.y !== month.y) setMonth({ y: day.y, m: day.m })
  }
  const toggle = (key: string) => setHidden((old) => (old.includes(key) ? old.filter((entry) => entry !== key) : [...old, key]))

  const onTouchStart = (event: TouchEvent) => {
    touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
  }
  const onTouchEnd = (event: TouchEvent) => {
    const start = touch.current
    touch.current = null
    if (!start) return
    const dx = event.changedTouches[0].clientX - start.x
    const dy = event.changedTouches[0].clientY - start.y
    // Nur ein klares seitliches Wischen blättert, normales Scrollen nicht.
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftMonth(dx < 0 ? 1 : -1)
  }

  const selectedKey = dayKey(selected)
  const dayList = monthDays.get(selectedKey) ?? []
  const hasImported = (data ?? []).some((event) => event.source === 'import')
  const filters: { key: string; label: string; color: string }[] = [
    ...members.map((member, i) => ({ key: member.user_id, label: member.display_name, color: PERSON_COLORS[i] ?? PERSON_COLORS[0] })),
    ...(members.length > 1 ? [{ key: SHARED, label: 'Gemeinsam', color: SHARED_COLOR }] : []),
  ]

  return (
    <>
      <PageHeader
        title="Kalender"
        settings
        actions={
          <>
            <button className="btn btn-soft h-10 !min-h-0 !px-3 text-sm" onClick={goToday}>
              Heute
            </button>
            <button className="icon-btn text-primary" aria-label="Neuer Termin" onClick={() => setEditing({ event: null, start: null })}>
              <Plus size={26} />
            </button>
          </>
        }
      />
      <main className="mx-auto max-w-2xl px-4">
        <div className="flex items-center gap-2">
          <div className="flex rounded-full bg-surface-2 p-1">
            {(['month', 'agenda'] as const).map((entry) => (
              <button
                key={entry}
                className={`rounded-full px-4 py-1.5 text-sm font-semibold ${view === entry ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
                aria-pressed={view === entry}
                onClick={() => changeView(entry)}
              >
                {entry === 'month' ? 'Monat' : 'Agenda'}
              </button>
            ))}
          </div>
          <button className="btn btn-soft ml-auto h-10 !min-h-0 !px-3 text-sm" onClick={() => setImporting(true)}>
            <Download size={16} aria-hidden /> {hasImported ? 'Importieren' : 'Handy-Kalender importieren'}
          </button>
        </div>

        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
          {filters.map((filter) => {
            const active = !hidden.includes(filter.key)
            return (
              <button key={filter.key} className={`chip ${active ? '' : 'opacity-45'}`} aria-pressed={active} onClick={() => toggle(filter.key)}>
                <span className="h-3 w-3 rounded-full" style={{ background: filter.color }} aria-hidden />
                {filter.label}
              </button>
            )
          })}
        </div>

        {error && (
          <div className="mt-3">
            <ErrorBox message={error} onRetry={() => void refresh()} />
          </div>
        )}

        {loading ? (
          <Spinner />
        ) : view === 'month' ? (
          <>
            <div className="mt-3 flex items-center">
              <button className="icon-btn" aria-label="Vorheriger Monat" onClick={() => shiftMonth(-1)}>
                <ChevronLeft size={22} />
              </button>
              <h2 className="flex-1 text-center text-lg font-bold">{monthTitle(month.y, month.m)}</h2>
              <button className="icon-btn" aria-label="Nächster Monat" onClick={() => shiftMonth(1)}>
                <ChevronRight size={22} />
              </button>
            </div>

            <div className="card mt-1 select-none p-2" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
              <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted">
                {WEEKDAYS_SHORT.map((name) => (
                  <span key={name} className="py-1">
                    {name}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {Array.from({ length: weeks * 7 }, (_, i) => {
                  const day = addDays(gridStart, i)
                  const key = dayKey(day)
                  const list = monthDays.get(key) ?? []
                  const colors = [...new Set(list.map((occurrence) => eventColor(occurrence.event, members)))].slice(0, 3)
                  const isSelected = key === selectedKey
                  const outside = day.m !== month.m
                  return (
                    <button
                      key={key}
                      className="flex h-12 flex-col items-center justify-start pt-1"
                      aria-label={`${dayTitle(day)}${list.length ? `, ${list.length} ${list.length === 1 ? 'Termin' : 'Termine'}` : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => pick(day)}
                    >
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-sm ${
                          isSelected ? 'bg-primary font-bold text-primary-ink' : key === todayKey ? 'font-bold text-primary ring-2 ring-primary' : outside ? 'text-muted opacity-50' : ''
                        }`}
                      >
                        {day.d}
                      </span>
                      <span className="mt-1 flex h-1.5 gap-0.5">
                        {colors.map((color) => (
                          <span key={color} className={`h-1.5 w-1.5 rounded-full ${outside ? 'opacity-40' : ''}`} style={{ background: color }} />
                        ))}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <h3 className={`mb-1 mt-4 flex justify-between px-1 text-sm font-semibold ${selectedKey === todayKey ? 'text-primary' : 'text-muted'}`}>
              <span>
                {relative(selectedKey)}
                {dayTitle(selected, selected.y !== now.y)}
              </span>
              {dayList.length > 0 && <span className="font-normal text-muted">{countText(dayList.length)}</span>}
            </h3>
            {dayList.length === 0 ? (
              <button className="card w-full px-4 py-4 text-left text-muted" onClick={() => setEditing({ event: null, start: null })}>
                Keine Termine. Tippen, um einen anzulegen.
              </button>
            ) : (
              <ul className="card divide-y divide-line overflow-hidden">
                {dayList.map((occurrence) => (
                  <EventRow key={`${occurrence.event.id}-${occurrence.start}`} occurrence={occurrence} day={selected} members={members} onOpen={(opened) => setEditing({ event: opened.event, start: opened.start })} />
                ))}
              </ul>
            )}
          </>
        ) : agenda.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Keine kommenden Termine" text="In den nächsten Monaten steht nichts an.">
            <button className="btn btn-primary" onClick={() => setEditing({ event: null, start: null })}>
              Termin anlegen
            </button>
          </EmptyState>
        ) : (
          <div className="mt-3 space-y-4">
            {agenda.map(([key, list]) => {
              const day = parseDayKey(key)
              return (
                <section key={key}>
                  <h3 className={`mb-1 flex justify-between px-1 text-sm font-semibold ${key === todayKey ? 'text-primary' : 'text-muted'}`}>
                    <span>
                      {relative(key)}
                      {dayTitle(day, day.y !== now.y)}
                    </span>
                    {list.length > 1 && <span className="font-normal text-muted">{countText(list.length)}</span>}
                  </h3>
                  <ul className="card divide-y divide-line overflow-hidden">
                    {list.map((occurrence) => (
                      <EventRow key={`${occurrence.event.id}-${occurrence.start}`} occurrence={occurrence} day={day} members={members} onOpen={(opened) => setEditing({ event: opened.event, start: opened.start })} />
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        )}
      </main>

      {editing && (
        <EventSheet
          event={editing.event}
          occurrenceStart={editing.start}
          day={selected}
          householdId={householdId}
          members={members}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void refresh()
          }}
        />
      )}
      {importing && user && (
        <ImportSheet householdId={householdId} userId={user.id} events={data ?? []} autoStart onClose={() => setImporting(false)} onChanged={() => void refresh()} />
      )}
    </>
  )
}

import { useState, type FormEvent } from 'react'
import { Plus, Repeat, Trash2, X } from 'lucide-react'
import { ActionButton, ErrorBox, Sheet } from '../../components/ui'
import type { Member } from '../../lib/types'
import { deleteEvent, EVENT_COLORS, eventColor, saveEvent } from './data'
import type { CalEvent } from './model'
import { buildRule, describeRule, parseRule, type Freq } from './recurrence'
import { addDays, DAY_MS, dayKey, dayMs, dayTitle, fromWall, msDay, parseDayKey, shortDate, timeKey, toWall, ZONE, type Day } from './time'

interface Draft {
  title: string
  allDay: boolean
  startDay: string
  startTime: string
  endDay: string
  endTime: string
  location: string
  note: string
  repeat: Freq | ''
  until: string
  /** Tage, an denen die Serie ausfällt (als "YYYY-MM-DD"). */
  exceptions: string[]
  owners: string[]
  color: string | null
}

const REPEATS: [Freq | '', string][] = [
  ['', 'Nie'],
  ['DAILY', 'Täglich'],
  ['WEEKLY', 'Wöchentlich'],
  ['MONTHLY', 'Monatlich'],
  ['YEARLY', 'Jährlich'],
]

function toDraft(event: CalEvent | null, day: Day, members: Member[]): Draft {
  if (!event) {
    return {
      title: '',
      allDay: false,
      startDay: dayKey(day),
      startTime: '18:00',
      endDay: dayKey(day),
      endTime: '19:00',
      location: '',
      note: '',
      repeat: '',
      until: '',
      exceptions: [],
      owners: members.map((member) => member.user_id),
      color: null,
    }
  }
  const start = Date.parse(event.start_at)
  const end = Date.parse(event.end_at)
  const rule = parseRule(event.rrule)
  const until = rule?.until ? /^(\d{4})(\d{2})(\d{2})/.exec(rule.until) : null
  return {
    title: event.title,
    allDay: event.all_day,
    startDay: dayKey(event.all_day ? msDay(start) : toWall(start)),
    startTime: event.all_day ? '18:00' : timeKey(toWall(start)),
    // Ganztägig endet in der Datenbank am Folgetag (exklusiv), angezeigt wird der letzte Tag.
    endDay: dayKey(event.all_day ? msDay(Math.max(start, end - DAY_MS)) : toWall(end)),
    endTime: event.all_day ? '19:00' : timeKey(toWall(end)),
    location: event.location ?? '',
    note: event.note ?? '',
    repeat: rule?.freq ?? '',
    until: until ? `${until[1]}-${until[2]}-${until[3]}` : '',
    exceptions: event.exdates.map((value) => dayKey(event.all_day ? msDay(Date.parse(value)) : toWall(Date.parse(value)))).sort(),
    owners: event.owner_id ? [event.owner_id] : members.map((member) => member.user_id),
    color: event.color,
  }
}

const wallOf = (day: string, time: string) => {
  const [h, mi] = time.split(':').map(Number)
  return { ...parseDayKey(day), h: h || 0, mi: mi || 0 }
}

interface Props {
  /** null legt einen neuen Termin an. */
  event: CalEvent | null
  /** Beginn des angetippten Vorkommens, damit sich bei Serien genau dieser Termin löschen lässt. */
  occurrenceStart?: number | null
  day: Day
  householdId: string
  members: Member[]
  onClose: () => void
  onSaved: () => void
}

export function EventSheet({ event, occurrenceStart = null, day, householdId, members, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState(() => toDraft(event, day, members))
  const [newException, setNewException] = useState('')
  const [askDelete, setAskDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft((old) => ({ ...old, ...patch }))
  const nameOf = (userId: string | null) => members.find((member) => member.user_id === userId)?.display_name ?? null

  if (event?.source === 'import') {
    const start = Date.parse(event.start_at)
    const end = Date.parse(event.end_at)
    return (
      <Sheet title="Termin" onClose={onClose}>
        <div className="mt-2 space-y-3">
          <div className="flex items-start gap-3">
            <span className="mt-1.5 h-4 w-4 shrink-0 rounded-full" style={{ background: eventColor(event, members) }} />
            <div className="min-w-0">
              <p className="text-lg font-bold">{event.title}</p>
              <p className="text-muted">
                {event.all_day
                  ? dayTitle(msDay(start), true) + (end - start > DAY_MS ? ` bis ${dayTitle(msDay(end - DAY_MS), true)}` : '')
                  : `${dayTitle(toWall(start), true)}, ${timeKey(toWall(start))} bis ${timeKey(toWall(end))} Uhr`}
              </p>
              {event.rrule && (
                <p className="flex items-center gap-1 text-muted">
                  <Repeat size={15} aria-hidden /> {describeRule(event.rrule)}
                </p>
              )}
              {event.location && <p className="mt-1">{event.location}</p>}
            </div>
          </div>
          {event.note && <p className="whitespace-pre-wrap break-words text-sm">{event.note}</p>}
          <p className="rounded-xl bg-surface-2 p-3 text-sm text-muted">
            Dieser Termin kommt aus dem Handy-Kalender von {nameOf(event.owner_id) ?? 'einem von euch'}. Ändern oder löschen geht dort, danach neu importieren.
          </p>
        </div>
      </Sheet>
    )
  }

  const toggleOwner = (userId: string) =>
    set({ owners: draft.owners.includes(userId) ? draft.owners.filter((id) => id !== userId) : [...draft.owners, userId] })

  const submit = async (formEvent: FormEvent) => {
    formEvent.preventDefault()
    setError(null)
    if (draft.owners.length === 0) return setError('Wähle aus, für wen der Termin ist.')
    let start: number
    let end: number
    if (draft.allDay) {
      start = dayMs(parseDayKey(draft.startDay))
      end = dayMs(addDays(parseDayKey(draft.endDay), 1))
    } else {
      start = fromWall(wallOf(draft.startDay, draft.startTime))
      end = fromWall(wallOf(draft.endDay, draft.endTime))
    }
    if (!Number.isFinite(start) || !Number.isFinite(end)) return setError('Bitte gib Beginn und Ende an.')
    if (end < start || (draft.allDay && end <= start)) return setError('Das Ende liegt vor dem Beginn.')
    if (draft.repeat && draft.until && draft.until < draft.startDay) return setError('Das Ende der Wiederholung liegt vor dem ersten Termin.')

    const next: CalEvent = {
      id: event?.id ?? crypto.randomUUID(),
      household_id: householdId,
      // Beide angehakt (oder nur eine Person im Haushalt und sie ist angehakt) heißt gemeinsam.
      owner_id: draft.owners.length >= members.length && members.length > 1 ? null : draft.owners[0],
      title: draft.title.trim(),
      location: draft.location.trim() || null,
      note: draft.note.trim() || null,
      all_day: draft.allDay,
      start_at: new Date(start).toISOString(),
      end_at: new Date(end).toISOString(),
      tz: ZONE,
      rrule: draft.repeat ? buildRule(draft.repeat, draft.until || null) : null,
      // Ausnahmen hängen an der Uhrzeit der Serie: bei jedem Speichern aus den Tagen neu berechnen.
      exdates: draft.repeat
        ? [...new Set(draft.exceptions)]
            .filter((key) => key >= draft.startDay && (!draft.until || key <= draft.until))
            .map((key) => new Date(draft.allDay ? dayMs(parseDayKey(key)) : fromWall(wallOf(key, draft.startTime))).toISOString())
        : [],
      color: draft.color,
      source: 'app',
      source_id: null,
      ext_uid: null,
      ext_recurrence_id: null,
      ext_hash: null,
    }
    setBusy(true)
    try {
      await saveEvent(next)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  const remove = () => {
    if (!event) return
    // Bei Serien erst fragen, ob nur dieser Termin oder alle gemeint sind.
    if (event.rrule) return setAskDelete(true)
    if (window.confirm(`„${event.title}“ löschen?`)) void run(() => deleteEvent(event.id))
  }

  /** Nimmt nur das angetippte Vorkommen aus der Serie, alle anderen bleiben. */
  const removeOne = () => {
    if (!event || occurrenceStart === null) return
    const skipped = new Date(occurrenceStart).toISOString()
    void run(() => saveEvent({ ...event, exdates: [...new Set([...event.exdates, skipped])] }))
  }

  const addException = () => {
    if (!newException || draft.exceptions.includes(newException)) return
    set({ exceptions: [...draft.exceptions, newException].sort() })
    setNewException('')
  }
  const occurrenceDay = occurrenceStart === null ? null : event?.all_day ? msDay(occurrenceStart) : toWall(occurrenceStart)

  /** Verschiebt das Ende mit, wenn der Beginn geändert wird, damit die Dauer gleich bleibt. */
  const changeStartDay = (value: string) => {
    if (!value) return
    const shift = dayMs(parseDayKey(value)) - dayMs(parseDayKey(draft.startDay))
    set({ startDay: value, endDay: dayKey(msDay(dayMs(parseDayKey(draft.endDay)) + shift)) })
  }

  return (
    <Sheet title={event ? 'Termin bearbeiten' : 'Neuer Termin'} onClose={onClose}>
      <form className="mt-2 space-y-4" onSubmit={submit}>
        <input
          className="input"
          aria-label="Titel"
          placeholder="Titel"
          required
          maxLength={200}
          autoFocus={!event}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
        />

        <fieldset>
          <legend className="label">Für wen?</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {members.map((member) => (
              <label key={member.user_id} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="h-5 w-5 accent-primary" checked={draft.owners.includes(member.user_id)} onChange={() => toggleOwner(member.user_id)} />
                {member.display_name}
              </label>
            ))}
          </div>
          {members.length > 1 && <p className="text-sm text-muted">Beide angehakt heißt: gemeinsamer Termin.</p>}
        </fieldset>

        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" role="switch" className="switch" checked={draft.allDay} onChange={(e) => set({ allDay: e.target.checked })} />
          Ganztägig
        </label>

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="block min-w-0">
            <span className="label">Beginn</span>
            <input className="input" type="date" required value={draft.startDay} onChange={(e) => changeStartDay(e.target.value)} />
          </label>
          {!draft.allDay && (
            <label className="block">
              <span className="label">Uhrzeit</span>
              <input className="input" type="time" required value={draft.startTime} onChange={(e) => set({ startTime: e.target.value })} />
            </label>
          )}
          <label className="block min-w-0">
            <span className="label">Ende</span>
            <input className="input" type="date" required min={draft.startDay} value={draft.endDay} onChange={(e) => set({ endDay: e.target.value })} />
          </label>
          {!draft.allDay && (
            <label className="block">
              <span className="label">Uhrzeit</span>
              <input className="input" type="time" required value={draft.endTime} onChange={(e) => set({ endTime: e.target.value })} />
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="label">Wiederholen</span>
            <select className="input" value={draft.repeat} onChange={(e) => set({ repeat: e.target.value as Freq | '' })}>
              {REPEATS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {draft.repeat && (
            <label className="block min-w-0">
              <span className="label">Bis (optional)</span>
              <input className="input" type="date" min={draft.startDay} value={draft.until} onChange={(e) => set({ until: e.target.value })} />
            </label>
          )}
        </div>
        {event?.rrule && <p className="-mt-2 text-sm text-muted">Änderungen gelten für alle Termine dieser Serie.</p>}

        {draft.repeat && (
          <div>
            <span className="label">Ausnahmen: an diesen Tagen fällt der Termin aus</span>
            {draft.exceptions.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {draft.exceptions.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="chip"
                    aria-label={`Ausnahme ${shortDate(parseDayKey(key))} entfernen`}
                    onClick={() => set({ exceptions: draft.exceptions.filter((entry) => entry !== key) })}
                  >
                    {shortDate(parseDayKey(key))} <X size={14} aria-hidden />
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input className="input" type="date" aria-label="Ausnahme-Tag" min={draft.startDay} max={draft.until || undefined} value={newException} onChange={(e) => setNewException(e.target.value)} />
              <button type="button" className="btn btn-soft" aria-label="Ausnahme hinzufügen" disabled={!newException} onClick={addException}>
                <Plus size={20} />
              </button>
            </div>
          </div>
        )}

        <input className="input" aria-label="Ort" placeholder="Ort" maxLength={300} value={draft.location} onChange={(e) => set({ location: e.target.value })} />
        <textarea className="input" aria-label="Notiz" placeholder="Notiz" rows={3} maxLength={4000} value={draft.note} onChange={(e) => set({ note: e.target.value })} />

        <div>
          <span className="label">Farbe</span>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={`chip ${draft.color === null ? 'chip-active' : ''}`} onClick={() => set({ color: null })}>
              Nach Person
            </button>
            {EVENT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Farbe ${color}`}
                className={`h-9 w-9 rounded-full border ${draft.color === color ? 'border-ink ring-2 ring-ink' : 'border-line'}`}
                style={{ background: color }}
                onClick={() => set({ color })}
              />
            ))}
          </div>
        </div>

        {error && <ErrorBox message={error} />}
        {askDelete && event && (
          <div className="card space-y-2 p-3">
            <p className="font-semibold">Was soll gelöscht werden?</p>
            {occurrenceDay && (
              <button type="button" className="btn btn-danger w-full" disabled={busy} onClick={removeOne}>
                Nur der Termin am {shortDate(occurrenceDay)}
              </button>
            )}
            <button type="button" className="btn btn-danger w-full" disabled={busy} onClick={() => void run(() => deleteEvent(event.id))}>
              Alle Termine der Serie
            </button>
            <button type="button" className="btn btn-soft w-full" disabled={busy} onClick={() => setAskDelete(false)}>
              Abbrechen
            </button>
          </div>
        )}
        <div className="flex gap-2">
          {event && (
            <button type="button" className="btn btn-danger" aria-label="Termin löschen" disabled={busy} onClick={remove}>
              <Trash2 size={20} />
            </button>
          )}
          <ActionButton className="btn-primary flex-1" busy={busy}>
            Speichern
          </ActionButton>
        </div>
      </form>
    </Sheet>
  )
}

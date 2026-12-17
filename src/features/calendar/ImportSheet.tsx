import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Link2, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { ActionButton, ErrorBox, Sheet, Spinner } from '../../components/ui'
import { addSource, applyImport, loadSources, normalizeFeedUrl, previewImport, removeSource, type SourcePlan } from './data'
import type { CalEvent, CalSource } from './model'
import { formatDateTime } from './time'

interface Props {
  householdId: string
  userId: string
  events: CalEvent[]
  /** Direkt nach dem Öffnen abrufen, wenn schon ein Link hinterlegt ist. */
  autoStart: boolean
  onClose: () => void
  onChanged: () => void
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Handy-Kalender verbinden und auf Knopfdruck abrufen: erst Vorschau, dann übernehmen. */
export function ImportSheet({ householdId, userId, events, autoStart, onClose, onChanged }: Props) {
  const [sources, setSources] = useState<CalSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [plans, setPlans] = useState<SourcePlan[] | null>(null)
  const [busy, setBusy] = useState<'fetch' | 'apply' | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', url: '', back: 1, ahead: 12 })
  const started = useRef(false)
  const latestEvents = useRef(events)
  latestEvents.current = events

  const reload = useCallback(async () => {
    try {
      const list = await loadSources(userId)
      setSources(list)
      return list
    } catch (err) {
      setError((err as Error).message)
      setSources([])
      return []
    }
  }, [userId])

  const fetchAll = useCallback(async (list: CalSource[]) => {
    setError(null)
    setDone(null)
    setPlans(null)
    setBusy('fetch')
    setPlans(await Promise.all(list.map((source) => previewImport(source, latestEvents.current))))
    setBusy(null)
  }, [])

  useEffect(() => {
    void reload().then((list) => {
      if (autoStart && list.length > 0 && !started.current) {
        started.current = true
        void fetchAll(list)
      }
    })
  }, [reload, autoStart, fetchAll])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const url = normalizeFeedUrl(form.url)
    if (!url) return setError('Das ist kein gültiger Link. Er beginnt mit https:// oder webcal://.')
    try {
      await addSource({
        id: crypto.randomUUID(),
        household_id: householdId,
        user_id: userId,
        name: form.name.trim() || 'Mein Kalender',
        url,
        months_back: form.back,
        months_ahead: form.ahead,
      })
      setForm({ name: '', url: '', back: 1, ahead: 12 })
      setAdding(false)
      const list = await reload()
      void fetchAll(list)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const remove = async (source: CalSource) => {
    if (!window.confirm(`„${source.name}“ trennen? Die daraus geholten Termine verschwinden aus Crack. Im Handy-Kalender bleibt alles, wie es ist.`)) return
    try {
      await removeSource(source.id)
      setPlans(null)
      await reload()
      onChanged()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const apply = async () => {
    if (!plans) return
    setBusy('apply')
    setError(null)
    try {
      for (const plan of plans) await applyImport(plan)
      setPlans(null)
      setDone('Fertig. Die Termine sind im Kalender.')
      await reload()
      onChanged()
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(null)
  }

  const ready = (plans ?? []).filter((entry) => entry.plan)
  const total = ready.reduce(
    (sum, entry) => ({
      create: sum.create + entry.plan!.create.length,
      update: sum.update + entry.plan!.update.length,
      remove: sum.remove + entry.plan!.remove.length,
      expired: sum.expired + entry.plan!.expired.length,
    }),
    { create: 0, update: 0, remove: 0, expired: 0 },
  )
  const nothing = total.create + total.update + total.remove + total.expired === 0
  const showForm = adding || (sources !== null && sources.length === 0)

  return (
    <Sheet title="Handy-Kalender importieren" onClose={onClose}>
      <div className="mt-2 space-y-4">
        {sources === null ? (
          <Spinner />
        ) : (
          <>
            {sources.length > 0 && (
              <ul className="card divide-y divide-line">
                {sources.map((source) => (
                  <li key={source.id} className="flex items-center gap-2 py-2 pl-4 pr-1">
                    <Link2 size={18} className="shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{source.name}</span>
                      <span className="block text-xs text-muted">
                        {source.last_import_at ? `Zuletzt importiert: ${formatDateTime(Date.parse(source.last_import_at))}` : 'Noch nie importiert'}
                      </span>
                    </span>
                    <button className="icon-btn" aria-label={`${source.name} trennen`} onClick={() => void remove(source)}>
                      <Trash2 size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {busy === 'fetch' && (
              <div className="flex items-center gap-3 text-muted">
                <RefreshCw size={18} className="animate-spin" aria-hidden /> Kalender wird abgerufen …
              </div>
            )}

            {plans?.filter((entry) => entry.error).map((entry) => <ErrorBox key={entry.source.id} message={`${entry.source.name}: ${entry.error}`} />)}

            {plans && ready.length > 0 && (
              <div className="card space-y-3 p-4">
                {nothing ? (
                  <p className="flex items-center gap-2 font-semibold">
                    <Check size={20} className="text-primary" aria-hidden /> Alles aktuell, keine Änderungen.
                  </p>
                ) : (
                  <>
                    <p className="font-semibold">
                      {plural(total.create, 'neuer', 'neue')}, {plural(total.update, 'geänderter', 'geänderte')}, {plural(total.remove, 'gelöschter Termin', 'gelöschte Termine')}
                    </p>
                    {total.expired > 0 && <p className="text-sm text-muted">Außerdem {plural(total.expired, 'alter Termin wird', 'alte Termine werden')} aufgeräumt, weil sie außerhalb des Zeitraums liegen.</p>}
                  </>
                )}
                <div className="flex gap-2">
                  <button className="btn btn-soft flex-1" disabled={busy !== null} onClick={() => setPlans(null)}>
                    {nothing ? 'Schließen' : 'Abbrechen'}
                  </button>
                  {/* Auch ohne Änderungen bestätigen: Das merkt sich den Zeitpunkt des letzten Imports. */}
                  <ActionButton className="btn-primary flex-1" busy={busy === 'apply'} disabled={busy !== null} onClick={() => void apply()}>
                    {nothing ? 'OK' : 'Übernehmen'}
                  </ActionButton>
                </div>
              </div>
            )}

            {done && (
              <p className="flex items-center gap-2 font-semibold text-primary">
                <Check size={20} aria-hidden /> {done}
              </p>
            )}
            {error && <ErrorBox message={error} />}

            {sources.length > 0 && !plans && busy === null && (
              <button className="btn btn-primary w-full" onClick={() => void fetchAll(sources)}>
                <RefreshCw size={18} aria-hidden /> Jetzt abrufen
              </button>
            )}

            {showForm ? (
              <form className="space-y-3" onSubmit={submit}>
                <h3 className="font-bold">Handy-Kalender verbinden</h3>
                <p className="text-sm text-muted">
                  Einmalig den Lese-Link deines Kalenders einfügen. Danach reicht ein Tipp auf „Importieren“. Den Link sieht nur du, die Termine seht ihr beide.
                </p>
                <label className="block">
                  <span className="label">Name</span>
                  <input className="input" maxLength={60} placeholder="z. B. Privat" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label className="block">
                  <span className="label">Lese-Link</span>
                  <input
                    className="input"
                    required
                    inputMode="url"
                    autoCapitalize="off"
                    autoCorrect="off"
                    placeholder="https://… oder webcal://…"
                    value={form.url}
                    onChange={(e) => setForm({ ...form, url: e.target.value })}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="label">Zurück</span>
                    <select className="input" value={form.back} onChange={(e) => setForm({ ...form, back: Number(e.target.value) })}>
                      {[0, 1, 3, 6, 12].map((months) => (
                        <option key={months} value={months}>
                          {months === 0 ? 'Nur ab heute' : `${months} ${months === 1 ? 'Monat' : 'Monate'}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="label">Voraus</span>
                    <select className="input" value={form.ahead} onChange={(e) => setForm({ ...form, ahead: Number(e.target.value) })}>
                      {[3, 6, 12, 24].map((months) => (
                        <option key={months} value={months}>
                          {months} Monate
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <details className="card p-3 text-sm">
                  <summary className="font-semibold">iPhone: So bekommst du den Link</summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
                    <li>Kalender-App öffnen, unten auf „Kalender“ tippen.</li>
                    <li>Beim gewünschten Kalender auf das „i“ tippen.</li>
                    <li>„Öffentlicher Kalender“ einschalten.</li>
                    <li>„Link teilen“ antippen, „Kopieren“ wählen und hier einfügen.</li>
                  </ol>
                  <p className="mt-2 text-muted">Wer diesen Link kennt, kann den Kalender lesen. Gib ihn nicht weiter.</p>
                </details>
                <details className="card p-3 text-sm">
                  <summary className="font-semibold">Samsung: So bekommst du den Link</summary>
                  <p className="mt-2 text-muted">Das geht für Termine, die in deinem Google-Kalender liegen. Einmalig am Computer:</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
                    <li>calendar.google.com öffnen und anmelden.</li>
                    <li>Links beim Kalender auf die drei Punkte, dann „Einstellungen und Freigabe“.</li>
                    <li>Ganz unten „Privatadresse im iCal-Format“ kopieren.</li>
                    <li>Den Link hier einfügen, zum Beispiel per Nachricht an dich selbst.</li>
                  </ol>
                  <p className="mt-2 text-muted">Termine, die nur im Samsung-Kalender selbst gespeichert sind, lassen sich nicht abrufen.</p>
                </details>
                <button className="btn btn-primary w-full">Verbinden und abrufen</button>
              </form>
            ) : (
              <button className="btn btn-soft w-full" onClick={() => setAdding(true)}>
                <Plus size={18} aria-hidden /> Weiteren Kalender verbinden
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

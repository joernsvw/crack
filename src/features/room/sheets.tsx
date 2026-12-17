import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Sheet } from '../../components/ui'
import { baseItems, CATALOG, COLORS, DEFAULT_LAYOUT, type CatalogEntry } from './roomData'
import type { NewItem, RoomItem, RoomLayout } from './types'

/** Zahlenfeld in cm. Negative Werte brauchen die normale Tastatur, der Ziffernblock am iPhone hat kein Minus. */
function Num({ label, value, onChange, min }: { label: string; value: number; onChange: (value: number) => void; min?: number }) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText((old) => (Number(old.replace(',', '.')) === value && old.trim() !== '' ? old : String(value)))
  }, [value])
  return (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      <input
        className="input"
        inputMode={min !== undefined && min >= 0 ? 'decimal' : 'text'}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          const next = Number(event.target.value.replace(',', '.'))
          if (event.target.value.trim() !== '' && Number.isFinite(next) && (min === undefined || next >= min)) onChange(next)
        }}
      />
    </label>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div>
      <span className="label">Farbe</span>
      <div className="flex flex-wrap items-center gap-2">
        {COLORS.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={`Farbe ${color}`}
            className={`h-9 w-9 rounded-full border ${value === color ? 'border-primary ring-2 ring-primary' : 'border-line'}`}
            style={{ background: color }}
            onClick={() => onChange(color)}
          />
        ))}
        <input type="color" aria-label="Eigene Farbe" className="h-9 w-12 rounded-lg border border-line bg-surface" value={value} onChange={(event) => onChange(event.target.value)} />
      </div>
    </div>
  )
}

const dims = (item: { w: number; d: number; h: number }) => `${Math.round(item.w)} × ${Math.round(item.d)} × ${Math.round(item.h)} cm`

/**
 * Möbel aus dem Ist-Zustand, die in dieser Version fehlen (gelöscht oder nie übernommen). Gezählt wird je Name:
 * Von drei Kleiderstangen fehlt eine, wenn nur noch zwei da sind.
 */
export function missingItems(items: RoomItem[]): NewItem[] {
  const left = new Map<string, number>()
  for (const item of items) left.set(item.name, (left.get(item.name) ?? 0) + 1)
  return baseItems().filter((entry) => {
    const count = left.get(entry.name) ?? 0
    if (count > 0) left.set(entry.name, count - 1)
    return count === 0
  })
}

export function CatalogSheet({
  onAdd,
  onRestore,
  missing,
  onClose,
}: {
  onAdd: (entry: Omit<NewItem, 'x' | 'y' | 'rot'>) => void
  onRestore: (entry: NewItem) => void
  missing: NewItem[]
  onClose: () => void
}) {
  const [custom, setCustom] = useState({ name: '', w: 60, d: 40, h: 80, color: COLORS[0] })
  const addCustom = (event: FormEvent) => {
    event.preventDefault()
    onAdd({ kind: 'floor', type: 'box', name: custom.name.trim() || 'Möbel', w: custom.w, d: custom.d, h: custom.h, z: 0, color: custom.color, props: {} })
  }
  const add = ({ key: _key, favorite: _favorite, note: _note, ...entry }: CatalogEntry) => onAdd(entry)
  const favorites = CATALOG.filter((entry) => entry.favorite)
  return (
    <Sheet title="Möbel" onClose={onClose}>
      {missing.length > 0 && (
        <section className="mt-2">
          <h3 className="font-bold">Fehlt in dieser Version</h3>
          <p className="text-sm text-muted">Antippen stellt das Möbel wieder an seinen alten Platz.</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {missing.map((entry, i) => (
              <button key={`${entry.name}-${i}`} className="card flex min-h-14 items-center gap-2 px-3 py-2 text-left active:bg-surface-2" onClick={() => onRestore(entry)}>
                <span className="h-7 w-7 shrink-0 rounded border border-line" style={{ background: entry.color }} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{entry.name}</span>
                  <span className="block text-xs text-muted">{dims(entry)}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {favorites.length > 0 && (
        <section className="mt-2">
          <h3 className="font-bold">Favoriten</h3>
          <div className="mt-2 grid gap-2">
            {favorites.map((entry) => (
              <button key={entry.key} className="card flex min-h-16 items-center gap-3 px-3 py-2 text-left ring-1 ring-primary active:bg-surface-2" onClick={() => add(entry)}>
                <span className="h-9 w-9 shrink-0 rounded-lg border border-line" style={{ background: entry.color }} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{entry.name}</span>
                  <span className="block text-xs text-muted">{entry.note ?? dims(entry)}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <h3 className="mt-5 font-bold">Neues Möbel</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {CATALOG.filter((entry) => !entry.favorite).map((entry) => (
          <button key={entry.key} className="card flex min-h-14 items-center gap-2 px-3 py-2 text-left active:bg-surface-2" onClick={() => add(entry)}>
            <span className="h-7 w-7 shrink-0 rounded border border-line" style={{ background: entry.color }} />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{entry.name}</span>
              <span className="block text-xs text-muted">
                {entry.kind === 'wall' ? 'Wand · ' : entry.kind === 'ceiling' ? 'Decke · ' : ''}
                {dims(entry)}
              </span>
            </span>
          </button>
        ))}
      </div>
      <form className="mt-5 space-y-3" onSubmit={addCustom}>
        <h3 className="font-bold">Eigenes Möbel</h3>
        <label className="block">
          <span className="label">Name</span>
          <input className="input" maxLength={60} placeholder="z. B. Truhe" value={custom.name} onChange={(event) => setCustom({ ...custom, name: event.target.value })} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <Num label="Breite" min={1} value={custom.w} onChange={(w) => setCustom({ ...custom, w })} />
          <Num label="Tiefe" min={1} value={custom.d} onChange={(d) => setCustom({ ...custom, d })} />
          <Num label="Höhe" min={1} value={custom.h} onChange={(h) => setCustom({ ...custom, h })} />
        </div>
        <ColorPicker value={custom.color} onChange={(color) => setCustom({ ...custom, color })} />
        <button className="btn btn-primary w-full">
          <Plus size={20} aria-hidden /> Hinzufügen
        </button>
      </form>
    </Sheet>
  )
}

export function ItemSheet({ item, onSave, onClose }: { item: RoomItem; onSave: (patch: Partial<RoomItem>) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(item)
  const set = (patch: Partial<RoomItem>) => setDraft((old) => ({ ...old, ...patch }))
  const setProp = (patch: RoomItem['props']) => setDraft((old) => ({ ...old, props: { ...old.props, ...patch } }))
  const hanging = item.kind === 'ceiling'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSave({ ...draft, name: draft.name.trim() || item.name })
  }
  return (
    <Sheet title="Möbel bearbeiten" onClose={onClose}>
      <form className="mt-2 space-y-3" onSubmit={submit}>
        <label className="block">
          <span className="label">Name</span>
          <input className="input" maxLength={60} value={draft.name} onChange={(event) => set({ name: event.target.value })} />
        </label>
        {hanging ? (
          <div className="grid grid-cols-3 gap-2">
            <Num label="Durchmesser" min={1} value={draft.w} onChange={(w) => set({ w, d: w })} />
            <Num label="Topf auf Höhe" min={1} value={draft.z + draft.h} onChange={(top) => top > draft.z && set({ h: top - draft.z })} />
            <Num label="Hängt bis" min={0} value={draft.z} onChange={(z) => z < draft.z + draft.h && set({ z, h: draft.z + draft.h - z })} />
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Num label="Breite" min={1} value={draft.w} onChange={(w) => set({ w })} />
            <Num label={item.kind === 'wall' ? 'Tiefe ab Wand' : 'Tiefe'} min={1} value={draft.d} onChange={(d) => set({ d })} />
            <Num label="Höhe" min={1} value={draft.h} onChange={(h) => set({ h })} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {item.kind === 'wall' && <Num label="Unterkante über Boden" min={0} value={draft.z} onChange={(z) => set({ z })} />}
          {item.type === 'rail' && <Num label="Höhe der Stange" min={1} value={draft.props.railH ?? draft.z + draft.h} onChange={(railH) => setProp({ railH })} />}
          {(item.type === 'bed' || item.type === 'boxbed') && <Num label="Höhe Kopfteil" min={0} value={draft.props.headH ?? draft.h} onChange={(headH) => setProp({ headH })} />}
          {(item.kind !== 'floor' || item.type === 'desk') && (
            <Num label="Möbel darunter bis Höhe" min={0} value={draft.props.clear ?? draft.z} onChange={(clear) => setProp({ clear })} />
          )}
        </div>
        <ColorPicker value={draft.color} onChange={(color) => set({ color })} />
        <p className="text-sm text-muted">Alle Maße in cm.</p>
        <button className="btn btn-primary w-full">Übernehmen</button>
      </form>
    </Sheet>
  )
}

function Section({ title, children, onAdd }: { title: string; children: ReactNode; onAdd?: () => void }) {
  return (
    <section>
      <div className="mb-1 flex items-center justify-between">
        <h3 className="font-bold">{title}</h3>
        {onAdd && (
          <button type="button" className="icon-btn text-primary" aria-label={`${title}: hinzufügen`} onClick={onAdd}>
            <Plus size={22} />
          </button>
        )}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  )
}

/** Raumform, Türen, Fenster und Steckdosen korrigieren. Gilt für alle Versionen. */
export function RoomSheet({ layout, onSave, onClose }: { layout: RoomLayout; onSave: (layout: RoomLayout) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<RoomLayout>(() => structuredClone(layout))
  const patchList = <K extends 'outline' | 'doors' | 'windows' | 'radiators' | 'outlets'>(key: K, index: number, patch: Partial<RoomLayout[K][number]>) =>
    setDraft((old) => ({ ...old, [key]: old[key].map((entry, i) => (i === index ? { ...entry, ...patch } : entry)) }))
  const removeFrom = (key: 'outline' | 'outlets', index: number) => setDraft((old) => ({ ...old, [key]: old[key].filter((_, i) => i !== index) }))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft.outline.length < 3) return
    onSave(draft)
  }
  const reset = () => {
    if (window.confirm('Raumform, Türen, Fenster und Steckdosen auf die Werte aus der Datei zurücksetzen?')) setDraft(structuredClone(DEFAULT_LAYOUT))
  }

  return (
    <Sheet title="Raum bearbeiten" onClose={onClose}>
      <form className="mt-2 space-y-6" onSubmit={submit}>
        <p className="text-sm text-muted">
          Alle Maße in cm. x läuft nach Osten, y nach Süden, der Nullpunkt ist die Ecke am Bett-Kopfteil. Die Änderungen gelten für alle Versionen.
        </p>

        <Section title="Raum">
          <div className="grid grid-cols-3 gap-2">
            <Num label="Deckenhöhe" min={100} value={draft.ceiling} onChange={(ceiling) => setDraft({ ...draft, ceiling })} />
            <Num label="Fußleiste dick" min={0} value={draft.baseboard.thickness} onChange={(thickness) => setDraft({ ...draft, baseboard: { ...draft.baseboard, thickness } })} />
            <Num label="Fußleiste hoch" min={0} value={draft.baseboard.height} onChange={(height) => setDraft({ ...draft, baseboard: { ...draft.baseboard, height } })} />
          </div>
        </Section>

        <Section title="Eckpunkte (im Uhrzeigersinn)" onAdd={() => setDraft({ ...draft, outline: [...draft.outline, { ...draft.outline[draft.outline.length - 1] }] })}>
          {draft.outline.map((point, i) => (
            <div key={i} className="flex items-end gap-2">
              <span className="w-6 pb-3 text-sm font-semibold text-muted">{i + 1}</span>
              <Num label="x" value={point.x} onChange={(x) => patchList('outline', i, { x })} />
              <Num label="y" value={point.y} onChange={(y) => patchList('outline', i, { y })} />
              <button type="button" className="icon-btn" aria-label={`Eckpunkt ${i + 1} löschen`} disabled={draft.outline.length <= 3} onClick={() => removeFrom('outline', i)}>
                <Trash2 size={18} />
              </button>
            </div>
          ))}
        </Section>

        <Section title="Türen">
          {draft.doors.map((door, i) => (
            <div key={door.id} className="card space-y-2 p-3">
              <p className="font-semibold">{door.name}</p>
              <div className="grid grid-cols-4 gap-2">
                <Num label="von x" value={door.x1} onChange={(x1) => patchList('doors', i, { x1 })} />
                <Num label="von y" value={door.y1} onChange={(y1) => patchList('doors', i, { y1 })} />
                <Num label="bis x" value={door.x2} onChange={(x2) => patchList('doors', i, { x2 })} />
                <Num label="bis y" value={door.y2} onChange={(y2) => patchList('doors', i, { y2 })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="label">Bänder</span>
                  <select className="input" value={door.hinge} onChange={(event) => patchList('doors', i, { hinge: event.target.value as 'start' | 'end' })}>
                    <option value="start">am „von“-Ende</option>
                    <option value="end">am „bis“-Ende</option>
                  </select>
                </label>
                <Num label="Öffnungswinkel" min={0} value={door.maxAngle} onChange={(maxAngle) => patchList('doors', i, { maxAngle })} />
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" role="switch" className="switch" checked={door.opensIn} onChange={(event) => patchList('doors', i, { opensIn: event.target.checked })} />
                Öffnet in dieses Zimmer
              </label>
            </div>
          ))}
        </Section>

        <Section title="Fenster und Heizkörper">
          {draft.windows.map((entry, i) => (
            <div key={entry.id} className="card space-y-2 p-3">
              <p className="font-semibold">{entry.name}</p>
              <div className="grid grid-cols-4 gap-2">
                <Num label="von x" value={entry.x1} onChange={(x1) => patchList('windows', i, { x1 })} />
                <Num label="von y" value={entry.y1} onChange={(y1) => patchList('windows', i, { y1 })} />
                <Num label="bis x" value={entry.x2} onChange={(x2) => patchList('windows', i, { x2 })} />
                <Num label="bis y" value={entry.y2} onChange={(y2) => patchList('windows', i, { y2 })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Num label="Fensterbank auf" min={0} value={entry.sill} onChange={(sill) => patchList('windows', i, { sill })} />
                <Num label="Fensterhöhe" min={1} value={entry.height} onChange={(height) => patchList('windows', i, { height })} />
              </div>
            </div>
          ))}
          {draft.radiators.map((entry, i) => (
            <div key={entry.id} className="card space-y-2 p-3">
              <p className="font-semibold">{entry.name}</p>
              <div className="grid grid-cols-4 gap-2">
                <Num label="von x" value={entry.x1} onChange={(x1) => patchList('radiators', i, { x1 })} />
                <Num label="von y" value={entry.y1} onChange={(y1) => patchList('radiators', i, { y1 })} />
                <Num label="bis x" value={entry.x2} onChange={(x2) => patchList('radiators', i, { x2 })} />
                <Num label="bis y" value={entry.y2} onChange={(y2) => patchList('radiators', i, { y2 })} />
              </div>
              <Num label="Tiefe" min={1} value={entry.depth} onChange={(depth) => patchList('radiators', i, { depth })} />
            </div>
          ))}
        </Section>

        <Section
          title="Steckdosen"
          onAdd={() => setDraft({ ...draft, outlets: [...draft.outlets, { id: `outlet-${crypto.randomUUID().slice(0, 8)}`, name: 'Steckdose', x: 0, y: 100, height: 30 }] })}
        >
          {draft.outlets.map((outlet, i) => (
            <div key={outlet.id} className="card space-y-2 p-3">
              <div className="flex items-center gap-2">
                <input className="input" aria-label="Name der Steckdose" maxLength={40} value={outlet.name} onChange={(event) => patchList('outlets', i, { name: event.target.value })} />
                <button type="button" className="icon-btn" aria-label={`${outlet.name} löschen`} onClick={() => removeFrom('outlets', i)}>
                  <Trash2 size={18} />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Num label="x" value={outlet.x} onChange={(x) => patchList('outlets', i, { x })} />
                <Num label="y" value={outlet.y} onChange={(y) => patchList('outlets', i, { y })} />
                <Num label="Höhe" min={0} value={outlet.height} onChange={(height) => patchList('outlets', i, { height })} />
              </div>
            </div>
          ))}
          <p className="text-sm text-muted">Die Markierung springt an die nächstgelegene Wand.</p>
        </Section>

        <div className="space-y-2">
          <button className="btn btn-primary w-full">Speichern</button>
          <button type="button" className="btn btn-soft w-full" onClick={reset}>
            Auf Werte aus der Datei zurücksetzen
          </button>
        </div>
      </form>
    </Sheet>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Armchair,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Layers,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react'
import { ErrorBox, PageHeader, Sheet, Spinner } from '../../components/ui'
import { useHousehold } from '../../context/HouseholdContext'
import { readCache, writeCache } from '../../lib/cache'
import { wallDistances } from './geometry'
import { Plan2D } from './Plan2D'
import { Scene3D } from './Scene3D'
import { CatalogSheet, ItemSheet, missingItems, RoomSheet } from './sheets'
import type { RoomItem } from './types'
import { usePlanner } from './usePlanner'
import type { ViewProps } from './view'

interface Prefs {
  view: '3d' | '2d'
  grid: boolean
  snapWalls: boolean
  labels: boolean
  wide: boolean
}

const PREFS_KEY = 'room-prefs'
const DEFAULT_PREFS: Prefs = { view: '3d', grid: true, snapWalls: true, labels: true, wide: false }

function describe(item: RoomItem): string {
  const size = `${Math.round(item.w)} × ${Math.round(item.d)} × ${Math.round(item.h)} cm`
  if (item.kind === 'wall') return `${size} · Unterkante ${Math.round(item.z)} cm`
  if (item.kind === 'ceiling') return `Ø ${Math.round(item.w)} cm · hängt bis ${Math.round(item.z)} cm über dem Boden`
  return size
}

export default function RoomPlannerPage() {
  const { householdId } = useHousehold()
  const [prefs, setPrefs] = useState<Prefs>(() => ({ ...DEFAULT_PREFS, ...readCache<Prefs>(PREFS_KEY) }))
  const planner = usePlanner(householdId, { grid: prefs.grid ? 5 : 0, snapWalls: prefs.snapWalls })
  const { room, version, items, analysis } = planner

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [unlocked, setUnlocked] = useState(false)
  const [wholeGroup, setWholeGroup] = useState(true)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [hintsOpen, setHintsOpen] = useState(false)
  const [turning, setTurning] = useState(false)
  const [sheet, setSheet] = useState<'catalog' | 'item' | 'options' | 'room' | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const sliding = useRef(false)

  const updatePrefs = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    writeCache(PREFS_KEY, next)
  }

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(timer)
  }, [toast])

  const selected = items.find((item) => item.id === selectedId) ?? null
  const canEdit = Boolean(version) && (!version!.is_base || unlocked)
  const distances = useMemo(() => (room && selected?.kind === 'floor' ? wallDistances(room, selected) : []), [room, selected])
  const collisions = Object.values(analysis.status).filter((status) => status === 'collision').length

  const select = (id: string | null) => {
    setSelectedId(id)
    setTurning(false)
  }

  const switchVersion = (id: string) => {
    planner.selectVersion(id)
    select(null)
    setUnlocked(false)
  }

  if (!room || !version) {
    return (
      <div className="min-h-dvh">
        <PageHeader title="Raumplaner" back={true} />
        {planner.error ? (
          <div className="p-4">
            <ErrorBox message={planner.error} onRetry={() => void planner.refresh()} />
          </div>
        ) : planner.loading ? (
          <Spinner />
        ) : (
          <div className="p-4">
            <ErrorBox message="Der Raum konnte nicht geladen werden. Bitte prüfe dein Internet." onRetry={() => void planner.refresh()} />
          </div>
        )}
      </div>
    )
  }

  const viewProps: ViewProps = {
    room,
    items,
    selectedId,
    status: analysis.status,
    coveredOutlets: analysis.coveredOutlets,
    distances,
    canEdit,
    labels: prefs.labels,
    wide: prefs.wide,
    onSelect: select,
    onDragStart: (id) => planner.beginLive(id, wholeGroup),
    onDrag: planner.dragTo,
    onDragEnd: planner.endLive,
    onRotateStart: (id) => planner.beginLive(id),
    onRotate: planner.rotateLive,
    onRotateEnd: planner.endLive,
  }
  const missing = missingItems(items)

  const rename = () => {
    const name = window.prompt('Name der Version', version.name)?.trim()
    if (name) planner.renameVersion(version.id, name.slice(0, 60))
  }
  const remove = () => {
    if (window.confirm(`„${version.name}“ mit allen Möbeln löschen?`)) {
      planner.deleteVersion(version.id)
      select(null)
    }
  }
  const resetBase = () => {
    if (window.confirm('„Aktuell“ auf den Ist-Zustand aus der Datei zurücksetzen? Eure Änderungen an dieser Version gehen verloren.')) {
      planner.resetBase()
      select(null)
    }
  }
  const rotate = (delta: number) => {
    if (selected && !planner.rotateBy(selected.id, delta)) setToast('Hier ist kein Platz zum Drehen.')
  }
  const endSlide = () => {
    if (!sliding.current) return
    sliding.current = false
    planner.endLive()
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <PageHeader
        title="Raumplaner"
        back={true}
        actions={
          <>
            <button className="icon-btn disabled:opacity-35" aria-label="Rückgängig" disabled={!planner.canUndo} onClick={planner.undo}>
              <Undo2 size={21} />
            </button>
            <button className="icon-btn disabled:opacity-35" aria-label="Wiederholen" disabled={!planner.canRedo} onClick={planner.redo}>
              <Redo2 size={21} />
            </button>
            {prefs.view === '3d' && (
              <button
                className={`btn h-10 !min-h-0 !px-2.5 text-sm ${prefs.wide ? 'btn-primary' : 'btn-soft'}`}
                aria-label="Weitwinkel wie die 0,5-fach-Linse"
                aria-pressed={prefs.wide}
                onClick={() => updatePrefs({ wide: !prefs.wide })}
              >
                0,5×
              </button>
            )}
            <button
              className="btn btn-soft h-10 !min-h-0 !px-3 text-sm"
              aria-label={prefs.view === '3d' ? 'Zur 2D-Draufsicht wechseln' : 'Zur 3D-Ansicht wechseln'}
              onClick={() => updatePrefs({ view: prefs.view === '3d' ? '2d' : '3d' })}
            >
              {prefs.view === '3d' ? '2D' : '3D'}
            </button>
            <button className="icon-btn" aria-label="Optionen" onClick={() => setSheet('options')}>
              <SlidersHorizontal size={21} />
            </button>
          </>
        }
      />

      {/* Versionen: ein-/ausklappbare Leiste */}
      <div className="border-b border-line bg-surface">
        <div className="mx-auto max-w-2xl">
          <button className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm" aria-expanded={versionsOpen} onClick={() => setVersionsOpen(!versionsOpen)}>
            <Layers size={17} className="shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-semibold">{version.name}</span>
            {version.is_base && (canEdit ? <LockOpen size={15} className="text-muted" aria-label="Entsperrt" /> : <Lock size={15} className="text-muted" aria-label="Geschützt" />)}
            <span className="text-muted">{planner.versions.length} Versionen</span>
            {versionsOpen ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
          </button>
          {versionsOpen && (
            <div className="fade-in space-y-2 px-4 pb-3">
              <div className="no-scrollbar flex gap-2 overflow-x-auto">
                {planner.versions.map((entry) => (
                  <button key={entry.id} className={`chip ${entry.id === version.id ? 'chip-active' : ''}`} onClick={() => switchVersion(entry.id)}>
                    {entry.is_base && <Lock size={13} aria-hidden />}
                    {entry.name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  className="chip"
                  onClick={() => {
                    planner.createVersion(version.id)
                    select(null)
                    setUnlocked(false)
                  }}
                >
                  <Plus size={15} aria-hidden /> Neue Version als Kopie
                </button>
                {version.is_base ? (
                  <>
                    <button className="chip" onClick={() => setUnlocked(!unlocked)}>
                      {unlocked ? <Lock size={15} aria-hidden /> : <LockOpen size={15} aria-hidden />}
                      {unlocked ? 'Wieder sperren' : 'Entsperren'}
                    </button>
                    {unlocked && (
                      <button className="chip" onClick={resetBase}>
                        Ist-Zustand aus Datei laden
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button className="chip" onClick={rename}>
                      <Pencil size={15} aria-hidden /> Umbenennen
                    </button>
                    <button className="chip" onClick={remove}>
                      <Trash2 size={15} aria-hidden /> Löschen
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <main className="relative min-h-0 flex-1 bg-surface-2">
        {prefs.view === '3d' ? <Scene3D {...viewProps} /> : <Plan2D {...viewProps} />}

        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-2 p-3">
          {planner.error && (
            <div className="pointer-events-auto w-full max-w-md">
              <ErrorBox message={planner.error} onRetry={planner.clearError} />
            </div>
          )}
          {canEdit && (
            <button className="chip pointer-events-auto !min-h-11 !px-4 !text-base shadow" onClick={() => setSheet('catalog')}>
              <Armchair size={18} aria-hidden /> Möbel
              {missing.length > 0 && <span className="rounded-full bg-primary px-2 text-sm font-semibold text-primary-ink">{missing.length} fehlt</span>}
            </button>
          )}
          {analysis.hints.length > 0 && (
            <div className="pointer-events-auto max-w-full">
              <button
                className={`chip shadow ${collisions > 0 ? '!bg-danger-soft !text-danger' : ''}`}
                aria-expanded={hintsOpen}
                onClick={() => setHintsOpen(!hintsOpen)}
              >
                <AlertTriangle size={15} aria-hidden />
                {collisions > 0 ? `${collisions} in Kollision` : `${analysis.hints.length} ${analysis.hints.length === 1 ? 'Hinweis' : 'Hinweise'}`}
              </button>
              {hintsOpen && (
                <ul className="card fade-in mt-2 max-w-sm space-y-1 p-3 text-sm shadow">
                  {analysis.hints.map((hint, i) => (
                    <li key={i}>{hint}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {toast && (
          <div className="fade-in pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
            <span className="rounded-full bg-ink px-4 py-2 text-sm text-bg shadow">{toast}</span>
          </div>
        )}

        {!selected &&
          (canEdit ? (
            <button
              className="btn btn-primary absolute bottom-4 right-4 h-14 w-14 !rounded-full !p-0 shadow-lg"
              style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
              aria-label="Möbel hinzufügen"
              onClick={() => setSheet('catalog')}
            >
              <Plus size={28} />
            </button>
          ) : (
            <button className="btn btn-soft absolute bottom-4 right-4 shadow" style={{ marginBottom: 'env(safe-area-inset-bottom)' }} onClick={() => setUnlocked(true)}>
              <Lock size={18} aria-hidden /> Geschützt · Entsperren
            </button>
          ))}
      </main>

      {selected && (
        <div className="safe-bottom border-t border-line bg-surface">
          <div className="mx-auto max-w-2xl px-3 pb-2 pt-2">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-lg font-bold">{selected.name}</p>
                <p className="text-sm text-muted">{describe(selected)}</p>
                {distances.length > 0 && (
                  <p className="text-sm text-muted">Abstand zur Wand: {distances.map((entry) => `${entry.label} ${entry.dist}`).join(' · ')} cm</p>
                )}
              </div>
              <button className="btn btn-primary shrink-0" onClick={() => select(null)}>
                <Check size={20} aria-hidden /> Fertig
              </button>
            </div>

            {canEdit ? (
              <>
                {selected.type === 'rail' && selected.props.group && (
                  <div className="mt-1 flex gap-2">
                    <button className={`chip ${wholeGroup ? 'chip-active' : ''}`} onClick={() => setWholeGroup(true)}>
                      Ganze Garderobe bewegen
                    </button>
                    <button className={`chip ${wholeGroup ? '' : 'chip-active'}`} onClick={() => setWholeGroup(false)}>
                      Nur dieses Element
                    </button>
                  </div>
                )}
                {turning && selected.kind === 'floor' && (
                  <label className="mt-2 flex items-center gap-3 text-sm">
                    <span className="w-10 tabular-nums">{Math.round(selected.rot)}°</span>
                    <input
                      type="range"
                      min={0}
                      max={359}
                      step={1}
                      className="h-8 flex-1 accent-primary"
                      aria-label="Drehung in Grad"
                      value={Math.round(selected.rot)}
                      onChange={(event) => {
                        if (!sliding.current) {
                          sliding.current = true
                          planner.beginLive(selected.id)
                        }
                        planner.rotateLive(selected.id, Number(event.target.value))
                      }}
                      onPointerUp={endSlide}
                      onKeyUp={endSlide}
                      onBlur={endSlide}
                    />
                  </label>
                )}
                <div className="mt-2 flex items-center justify-between [&_.icon-btn]:h-12 [&_.icon-btn]:w-12 [&_.icon-btn]:bg-surface-2">
                  {selected.kind === 'floor' && (
                    <>
                      <button className="icon-btn text-ink" aria-label="90° nach links drehen" onClick={() => rotate(-90)}>
                        <RotateCcw size={22} />
                      </button>
                      <button className="icon-btn text-ink" aria-label="90° nach rechts drehen" onClick={() => rotate(90)}>
                        <RotateCw size={22} />
                      </button>
                      <button className={`chip !min-h-12 !px-4 ${turning ? 'chip-active' : ''}`} aria-pressed={turning} onClick={() => setTurning(!turning)}>
                        Frei drehen
                      </button>
                    </>
                  )}
                  <button
                    className="icon-btn text-ink"
                    aria-label="Duplizieren"
                    onClick={() => {
                      const id = planner.duplicateItem(selected.id)
                      if (id) select(id)
                    }}
                  >
                    <Copy size={21} />
                  </button>
                  <button className="icon-btn text-ink" aria-label="Maße und Farbe bearbeiten" onClick={() => setSheet('item')}>
                    <Pencil size={21} />
                  </button>
                  <button
                    className="icon-btn text-danger"
                    aria-label="Löschen"
                    onClick={() => {
                      planner.removeItem(selected.id)
                      select(null)
                    }}
                  >
                    <Trash2 size={21} />
                  </button>
                </div>
              </>
            ) : (
              <button className="btn btn-soft mt-2 w-full" onClick={() => setUnlocked(true)}>
                <Lock size={18} aria-hidden /> „Aktuell“ ist geschützt · Entsperren
              </button>
            )}
          </div>
        </div>
      )}

      {sheet === 'catalog' && (
        <CatalogSheet
          onClose={() => setSheet(null)}
          missing={missing}
          onAdd={(entry) => {
            const id = planner.addItem(entry)
            setSheet(null)
            if (id) select(id)
          }}
          onRestore={(entry) => {
            const id = planner.restoreItem(entry)
            setSheet(null)
            if (id) select(id)
          }}
        />
      )}
      {sheet === 'item' && selected && (
        <ItemSheet
          item={selected}
          onClose={() => setSheet(null)}
          onSave={(patch) => {
            planner.updateItem(selected.id, patch)
            setSheet(null)
          }}
        />
      )}
      {sheet === 'room' && (
        <RoomSheet
          layout={room.layout}
          onClose={() => setSheet(null)}
          onSave={(next) => {
            planner.saveLayout(next)
            setSheet(null)
          }}
        />
      )}
      {sheet === 'options' && (
        <Sheet title="Optionen" onClose={() => setSheet(null)}>
          <div className="mt-2 space-y-1">
            {(
              [
                ['grid', 'Am Raster einrasten (5 cm)'],
                ['snapWalls', 'An Wänden einrasten'],
                ['labels', 'Beschriftung anzeigen'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex min-h-11 items-center gap-3">
                <input type="checkbox" role="switch" className="switch" checked={prefs[key]} onChange={(event) => updatePrefs({ [key]: event.target.checked })} />
                {label}
              </label>
            ))}
            <p className="pb-2 text-sm text-muted">
              Möbel halten immer {room.gap} cm Abstand zur Wand (Fußleiste). Erst antippen, dann ziehen. Auf freier Fläche dreht ein Finger die Ansicht, zwei Finger zoomen
              und verschieben.
            </p>
            <button className="btn btn-soft w-full" onClick={() => setSheet('room')}>
              <Pencil size={18} aria-hidden /> Raum bearbeiten
            </button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

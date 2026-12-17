import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ArrowLeft, Box, Check, ChevronRight, Loader2, MoreVertical, Settings, X, type LucideIcon } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

export function Spinner({ fullscreen = false }: { fullscreen?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center text-primary ${fullscreen ? 'min-h-dvh' : 'py-16'}`}
      role="status"
      aria-label="Lädt"
    >
      <Loader2 className="animate-spin" size={32} />
    </div>
  )
}

export function CenteredMessage({ children }: { children: ReactNode }) {
  return (
    <div className="safe-top flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl bg-danger-soft p-4 text-danger" role="alert">
      <p>{message}</p>
      {onRetry && (
        <button className="mt-2 font-semibold underline" onClick={onRetry}>
          Erneut versuchen
        </button>
      )}
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon
  title: string
  text?: string
  children?: ReactNode
}) {
  return (
    <div className="fade-in flex flex-col items-center px-6 py-16 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft text-primary-soft-ink">
        <Icon size={30} />
      </span>
      <h2 className="mt-4 text-lg font-semibold">{title}</h2>
      {text && <p className="mt-1 max-w-xs text-muted">{text}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  )
}

/** Eintraege des Mehr-Menues oben rechts auf allen Tabs. */
const MORE_LINKS = [
  { to: '/raumplaner', label: 'Raumplaner', icon: Box },
  { to: '/einstellungen', label: 'Einstellungen', icon: Settings },
]

export function PageHeader({
  title,
  back,
  actions,
  settings = false,
}: {
  title: string
  /** Ziel des Zurueck-Pfeils; true geht einen Schritt in der Historie zurueck. */
  back?: string | true
  actions?: ReactNode
  /** Zeigt oben rechts das Mehr-Menue (Raumplaner, Einstellungen). */
  settings?: boolean
}) {
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <>
    <header className="safe-top sticky top-0 z-20 bg-bg/95 backdrop-blur">
      <div className="mx-auto flex min-h-14 max-w-2xl items-center gap-1 px-2">
        {back && (
          <button
            className="icon-btn text-ink"
            aria-label="Zurück"
            onClick={() => (back === true ? navigate(-1) : navigate(back))}
          >
            <ArrowLeft size={24} />
          </button>
        )}
        <h1 className={`min-w-0 flex-1 truncate font-bold ${back ? 'text-lg' : 'pl-2 text-2xl'}`}>{title}</h1>
        {actions}
        {settings && (
          <button className="icon-btn" aria-label="Mehr" aria-haspopup="dialog" onClick={() => setMenuOpen(true)}>
            <MoreVertical size={22} />
          </button>
        )}
      </div>
    </header>
      {/* Ausserhalb der Kopfzeile: Deren Weichzeichner wuerde das Blatt sonst in die Kopfzeile sperren. */}
      {menuOpen && (
        <Sheet title="Mehr" onClose={() => setMenuOpen(false)}>
          <nav className="card mt-2 divide-y divide-line">
            {MORE_LINKS.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className="flex min-h-14 items-center gap-3 px-4 active:bg-surface-2">
                <Icon size={22} className="text-primary" aria-hidden />
                <span className="flex-1 font-semibold">{label}</span>
                <ChevronRight size={18} className="text-muted" aria-hidden />
              </Link>
            ))}
          </nav>
        </Sheet>
      )}
    </>
  )
}

/** Dauer der Schliess-Animation des Blatts, passend zu .sheet-out in index.css. */
const SHEET_OUT_MS = 200

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [closing, setClosing] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // Erst ausblenden, dann wirklich schliessen. Ohne Bewegung (Einstellung am Handy) sofort.
  const close = useCallback(() => {
    if (timer.current !== undefined) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onCloseRef.current()
      return
    }
    setClosing(true)
    timer.current = window.setTimeout(() => onCloseRef.current(), SHEET_OUT_MS)
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [close])

  return (
    <div
      className={`${closing ? 'fade-out' : 'fade-in'} fixed inset-0 z-40 flex items-end justify-center bg-black/40`}
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`${closing ? 'sheet-out' : 'sheet-in'} safe-bottom max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-surface`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 pt-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="icon-btn" aria-label="Schließen" onClick={close}>
            <X size={22} />
          </button>
        </div>
        <div className="px-4 pb-4">{children}</div>
      </div>
    </div>
  )
}

/**
 * Liefert kurz nach dem Oeffnen einer Seite die Klasse "stagger" (Zeilen blenden nacheinander ein), danach nichts
 * mehr: Spaeter abgehakte oder neue Zeilen sollen sofort erscheinen.
 */
export function useStagger(): string {
  const [active, setActive] = useState(true)
  useEffect(() => {
    const id = window.setTimeout(() => setActive(false), 700)
    return () => window.clearTimeout(id)
  }, [])
  return active ? 'stagger' : ''
}

/** Laesst ein Element einmal kurz wackeln, z. B. ein Formular nach einer falschen Eingabe. */
export function shake(element: HTMLElement | null) {
  if (!element) return
  element.classList.remove('shake')
  // Neu berechnen lassen, damit die Animation auch beim zweiten Fehler wieder startet.
  void element.offsetWidth
  element.classList.add('shake')
}

/** Kurzes Vibrieren, wo das Geraet es kann (Android). Am iPhone passiert nichts. */
export function buzz(ms = 10) {
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Manche Browser verbieten Vibrieren ohne vorheriges Antippen.
  }
}

/**
 * Knopf, der selbst zeigt, was passiert: Beim Laden steht ein Ladekreis an der Stelle des Textes, danach kurz ein
 * Haken. Die Breite bleibt gleich, und waehrenddessen laesst er sich nicht noch einmal antippen.
 */
export function ActionButton({
  busy = false,
  done = false,
  className = '',
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; done?: boolean }) {
  const covered = busy || done
  return (
    <button {...rest} className={`btn relative ${className}`} disabled={disabled || busy} aria-busy={busy}>
      <span className={`inline-flex items-center justify-center gap-2 ${covered ? 'invisible' : ''}`}>{children}</span>
      {covered && (
        <span className="absolute inset-0 flex items-center justify-center" role="status" aria-label={busy ? 'Lädt' : 'Fertig'}>
          {busy ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <Check size={22} strokeWidth={3} className="icon-in" aria-hidden />}
        </span>
      )}
    </button>
  )
}

/** Dauer, die der Halteknopf gedrueckt bleiben muss. */
const HOLD_MS = 800

/**
 * Knopf zum Bestaetigen durch Halten: Er fuellt sich, solange man drueckt, und loest erst am Ende aus. Loslassen
 * bricht ab. Ein kurzes Antippen zeigt nur den Hinweis. Mit Tastatur: Leertaste oder Eingabe halten.
 */
export function HoldButton({ onConfirm, className = '', children }: { onConfirm: () => void; className?: string; children: ReactNode }) {
  const [holding, setHolding] = useState(false)
  const [hint, setHint] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const hintTimer = useRef<number | undefined>(undefined)
  const confirmRef = useRef(onConfirm)
  useEffect(() => {
    confirmRef.current = onConfirm
  })
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      window.clearTimeout(hintTimer.current)
    },
    [],
  )

  const start = () => {
    if (timer.current !== undefined) return
    setHolding(true)
    setHint(false)
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      setHolding(false)
      buzz(15)
      confirmRef.current()
    }, HOLD_MS)
  }
  const cancel = () => {
    if (timer.current === undefined) return
    window.clearTimeout(timer.current)
    timer.current = undefined
    setHolding(false)
    setHint(true)
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setHint(false), 1800)
  }
  const isHoldKey = (key: string) => key === ' ' || key === 'Enter'

  return (
    <button
      type="button"
      className={`relative touch-none select-none overflow-hidden ${className}`}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (isHoldKey(event.key) && !event.repeat) start()
      }}
      onKeyUp={(event) => {
        if (isHoldKey(event.key)) cancel()
      }}
      onBlur={cancel}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-danger/25"
        style={{ width: holding ? '100%' : '0%', transition: `width ${holding ? HOLD_MS : 150}ms linear` }}
      />
      <span className="relative inline-flex items-center gap-1">{hint ? 'Gedrückt halten' : children}</span>
    </button>
  )
}

/** Kleine Zeile unter einem gesperrten Knopf: sagt, was noch fehlt. */
export function DisabledReason({ children }: { children: ReactNode }) {
  if (!children) return null
  return <p className="mt-1 text-center text-xs text-muted">{children}</p>
}

export function MemberInitial({ name }: { name: string | null }) {
  if (!name) return null
  return (
    <span
      title={`Von ${name}`}
      aria-label={`Von ${name}`}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary-soft-ink"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

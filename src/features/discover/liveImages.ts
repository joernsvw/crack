import { useEffect, useState } from 'react'
import type { Suggestion } from '../../lib/types'
import { invokeAiFunction } from '../recipes/importLink'

type SuggestionImage = NonNullable<Suggestion['image']>

// Brave erlaubt kein dauerhaftes Speichern der Suchergebnisse. Das Handy merkt sie sich deshalb nur kurz.
const KEEP_MS = 24 * 60 * 60 * 1000
const BATCH_DELAY_MS = 60
const STORAGE_PREFIX = 'brave-img:'

interface Entry {
  image: SuggestionImage | null
  at: number
}

function readEntry(name: string): Entry | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + name)
    if (!raw) return undefined
    const entry = JSON.parse(raw) as Entry
    if (Date.now() - entry.at > KEEP_MS) {
      localStorage.removeItem(STORAGE_PREFIX + name)
      return undefined
    }
    return entry
  } catch {
    return undefined
  }
}

function writeEntry(name: string, image: SuggestionImage | null) {
  try {
    localStorage.setItem(STORAGE_PREFIX + name, JSON.stringify({ image, at: Date.now() }))
  } catch {
    // Speicher voll oder gesperrt: dann eben ohne Merken.
  }
}

/** Alte Eintraege wegraeumen, damit nichts laenger als einen Tag liegen bleibt. */
export function pruneLiveImages() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(STORAGE_PREFIX)) readEntry(key.slice(STORAGE_PREFIX.length))
  } catch {
    // egal
  }
}

// Alle Karten, die gleichzeitig erscheinen, fragen zusammen in einem Aufruf.
let queue = new Map<string, ((image: SuggestionImage | null | undefined) => void)[]>()
let timer: ReturnType<typeof setTimeout> | undefined

function flush() {
  const batch = queue
  queue = new Map()
  timer = undefined
  const names = [...batch.keys()]
  invokeAiFunction<{ enabled: boolean; images: { name: string; image: SuggestionImage | null }[] }>({ action: 'images', names })
    .then(({ enabled, images }) => {
      const found = new Map(images.map((entry) => [entry.name, entry.image]))
      for (const [name, waiting] of batch) {
        // Ohne Schluessel nichts merken, sonst fehlten die Bilder noch einen Tag, nachdem er eingetragen wurde.
        const image = enabled ? found.get(name) ?? null : undefined
        if (enabled) writeEntry(name, image ?? null)
        waiting.forEach((resolve) => resolve(image))
      }
    })
    .catch(() => {
      for (const waiting of batch.values()) waiting.forEach((resolve) => resolve(undefined))
    })
}

function requestImage(name: string): Promise<SuggestionImage | null | undefined> {
  return new Promise((resolve) => {
    queue.set(name, [...(queue.get(name) ?? []), resolve])
    if (queue.size >= 10) {
      clearTimeout(timer)
      flush()
    } else if (!timer) {
      timer = setTimeout(flush, BATCH_DELAY_MS)
    }
  })
}

/**
 * Das Foto fuer einen Vorschlag: zuerst live aus der Brave-Bildersuche, sonst das mitgespeicherte Ersatzbild
 * (Openverse oder Wikimedia). undefined heisst: wird noch geladen.
 */
export function useSuggestionImage(suggestion: Suggestion): SuggestionImage | null | undefined {
  const fallback = suggestion.image ?? null
  const [live, setLive] = useState<SuggestionImage | null | undefined>(() => readEntry(suggestion.name)?.image)
  const [loading, setLoading] = useState(() => readEntry(suggestion.name) === undefined && navigator.onLine)

  useEffect(() => {
    const cached = readEntry(suggestion.name)
    if (cached) {
      setLive(cached.image)
      setLoading(false)
      return
    }
    if (!navigator.onLine) {
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    void requestImage(suggestion.name).then((image) => {
      if (!active) return
      setLive(image ?? null)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [suggestion.name])

  if (live) return live
  return loading ? undefined : fallback
}

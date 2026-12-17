import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent } from 'react'
import { axes, corners } from './geometry'
import type { RoomItem } from './types'
import { STATUS_COLOR, type ViewProps } from './view'

interface View {
  cx: number
  cy: number
  /** Bildschirm-Pixel je cm. */
  scale: number
}

type Gesture =
  | { mode: 'pan'; lastX: number; lastY: number }
  | { mode: 'drag'; id: string; offsetX: number; offsetY: number }
  | { mode: 'pinch'; dist: number; midX: number; midY: number }
  | null

const path = (points: { x: number; y: number }[]) => points.map((p) => `${p.x},${p.y}`).join(' ')

/** Maßstabsgetreue Draufsicht. Ein Finger auf freier Fläche verschiebt, zwei Finger zoomen. */
export function Plan2D(props: ViewProps) {
  const { room, items, selectedId, status, canEdit } = props
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture>(null)
  const tap = useRef<{ x: number; y: number; id: string | null; moved: boolean } | null>(null)

  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ w: element.clientWidth, h: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const { minX, minY, maxX, maxY } = room.bounds
  const fit = (): View => ({
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    scale: Math.min(size.w / (maxX - minX + 60), size.h / (maxY - minY + 60)),
  })
  const current = view ?? (size.w > 0 ? fit() : null)

  if (!current) return <div ref={box} className="h-full w-full" />

  const toPlan = (clientX: number, clientY: number) => {
    const rect = box.current!.getBoundingClientRect()
    return {
      x: current.cx + (clientX - rect.left - size.w / 2) / current.scale,
      y: current.cy + (clientY - rect.top - size.h / 2) / current.scale,
    }
  }

  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()]
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 }
  }

  const endDrag = () => {
    if (gesture.current?.mode === 'drag') props.onDragEnd()
    gesture.current = null
  }

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2) {
      endDrag()
      tap.current = null
      gesture.current = { mode: 'pinch', ...twoFingers() }
      return
    }
    if (pointers.current.size > 2) return
    const id = (event.target as Element).closest('[data-item]')?.getAttribute('data-item') ?? null
    tap.current = { x: event.clientX, y: event.clientY, id, moved: false }
    const item = items.find((entry) => entry.id === id)
    if (item && id === selectedId && canEdit) {
      const p = toPlan(event.clientX, event.clientY)
      gesture.current = { mode: 'drag', id: item.id, offsetX: item.x - p.x, offsetY: item.y - p.y }
      props.onDragStart(item.id)
    } else {
      gesture.current = { mode: 'pan', lastX: event.clientX, lastY: event.clientY }
    }
  }

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const active = gesture.current
    if (tap.current && Math.hypot(event.clientX - tap.current.x, event.clientY - tap.current.y) > 6) tap.current.moved = true
    if (!active) return
    if (active.mode === 'drag') {
      if (!tap.current?.moved) return
      const p = toPlan(event.clientX, event.clientY)
      props.onDrag(active.id, p.x + active.offsetX, p.y + active.offsetY)
    } else if (active.mode === 'pan') {
      const dx = event.clientX - active.lastX
      const dy = event.clientY - active.lastY
      gesture.current = { mode: 'pan', lastX: event.clientX, lastY: event.clientY }
      setView({ ...current, cx: current.cx - dx / current.scale, cy: current.cy - dy / current.scale })
    } else if (pointers.current.size === 2) {
      const next = twoFingers()
      const scale = Math.max(0.3, Math.min(8, (current.scale * next.dist) / active.dist))
      gesture.current = { mode: 'pinch', ...next }
      setView({
        scale,
        cx: current.cx - (next.midX - active.midX) / scale,
        cy: current.cy - (next.midY - active.midY) / scale,
      })
    }
  }

  const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(event.pointerId)) return
    const wasTap = tap.current && !tap.current.moved && pointers.current.size === 0
    const id = tap.current?.id ?? null
    endDrag()
    tap.current = null
    if (wasTap && event.type === 'pointerup') props.onSelect(id)
    if (pointers.current.size === 1) {
      const [rest] = [...pointers.current.values()]
      gesture.current = { mode: 'pan', lastX: rest.x, lastY: rest.y }
    }
  }

  const onWheel = (event: WheelEvent<SVGSVGElement>) => {
    const scale = Math.max(0.3, Math.min(8, current.scale * (event.deltaY < 0 ? 1.12 : 1 / 1.12)))
    setView({ ...current, scale })
  }

  const w = size.w / current.scale
  const h = size.h / current.scale
  const px = 1 / current.scale
  const board = room.layout.baseboard.thickness
  // Wandobjekte und Deckenobjekte liegen über den Bodenmöbeln, damit man sie antippen kann.
  const order = { floor: 0, wall: 1, ceiling: 2 }
  const sorted = [...items].sort(
    (a, b) => Number(b.type === 'rug') - Number(a.type === 'rug') || order[a.kind] - order[b.kind] || Number(a.id === selectedId) - Number(b.id === selectedId),
  )

  const itemShape = (item: RoomItem) => {
    const selected = item.id === selectedId
    const state = status[item.id]
    const stroke = state === 'collision' ? STATUS_COLOR.collision : selected ? STATUS_COLOR.selected : state === 'warn' ? STATUS_COLOR.warn : 'rgba(31,42,34,0.55)'
    const strokeWidth = (selected || state ? 3 : 1.2) * px
    const rect = corners(item)
    const { uy } = axes(item.rot)
    const common = { stroke, strokeWidth, 'data-item': item.id, style: { cursor: selected && canEdit ? 'grab' : 'pointer' } }
    let body
    if (item.type === 'plant') {
      body = <ellipse cx={item.x} cy={item.y} rx={item.w / 2} ry={item.d / 2} transform={`rotate(${item.rot} ${item.x} ${item.y})`} fill={item.color} {...common} />
    } else if (item.type === 'hanging_plant') {
      body = <ellipse cx={item.x} cy={item.y} rx={item.w / 2} ry={item.d / 2} fill={item.color} fillOpacity={0.3} strokeDasharray={`${6 * px} ${4 * px}`} {...common} />
    } else if (item.type === 'rail') {
      body = (
        <>
          <polygon points={path(rect)} fill={item.color} fillOpacity={0.22} {...common} />
          <polygon points={path(rect)} fill="url(#room-hatch)" pointerEvents="none" />
        </>
      )
    } else {
      body = <polygon points={path(rect)} fill={item.color} fillOpacity={item.kind === 'floor' ? 1 : 0.85} {...common} />
    }
    return (
      <g key={item.id}>
        {body}
        {(item.type === 'bed' || item.type === 'boxbed') && (
          <polygon
            points={path([rect[0], rect[1], { x: rect[1].x + uy.x * 6, y: rect[1].y + uy.y * 6 }, { x: rect[0].x + uy.x * 6, y: rect[0].y + uy.y * 6 }])}
            fill="rgba(0,0,0,0.35)"
            pointerEvents="none"
          />
        )}
        {state === 'collision' && <polygon points={path(rect)} fill={STATUS_COLOR.collision} fillOpacity={0.35} pointerEvents="none" />}
      </g>
    )
  }

  return (
    <div ref={box} className="relative h-full w-full">
      {view && (
        <button className="chip absolute right-3 top-3 shadow" onClick={() => setView(null)}>
          Ansicht zentrieren
        </button>
      )}
      <svg
        width={size.w}
        height={size.h}
        viewBox={`${current.cx - w / 2} ${current.cy - h / 2} ${w} ${h}`}
        style={{ touchAction: 'none', display: 'block', userSelect: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <defs>
          <pattern id="room-hatch" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={8} stroke="rgba(31,42,34,0.55)" strokeWidth={1.2} />
          </pattern>
        </defs>

        <polygon points={path(room.outline)} fill={room.layout.floorColor} />

        {room.zones.map((zone) => (
          <polygon key={zone.id} points={path(zone.poly)} fill={STATUS_COLOR.warn} fillOpacity={zone.kind === 'door' ? 0.16 : 0.3} />
        ))}

        {room.edges.map((edge) => {
          const out = { x: -edge.nIn.x, y: -edge.nIn.y }
          const a = { x: edge.a.x - edge.dir.x * edge.extA, y: edge.a.y - edge.dir.y * edge.extA }
          const b = { x: edge.b.x + edge.dir.x * edge.extB, y: edge.b.y + edge.dir.y * edge.extB }
          const t = edge.thickness
          const inward = (p: { x: number; y: number }, k: number) => ({ x: p.x + edge.nIn.x * k, y: p.y + edge.nIn.y * k })
          return (
            <g key={edge.i}>
              {!edge.cap && (
                <polygon
                  points={path([a, b, { x: b.x + out.x * t, y: b.y + out.y * t }, { x: a.x + out.x * t, y: a.y + out.y * t }])}
                  fill={edge.color}
                  stroke="rgba(31,42,34,0.5)"
                  strokeWidth={px}
                />
              )}
              {/* Fußleiste: 2 cm, zeigt den Mindestabstand der Möbel zur Wand. */}
              <polygon points={path([edge.a, edge.b, inward(edge.b, board), inward(edge.a, board)])} fill="#ffffff" stroke="rgba(31,42,34,0.35)" strokeWidth={0.6 * px} />
            </g>
          )
        })}

        {room.doors.map((door) => {
          const edge = room.edges[door.edge]
          const t = edge.thickness
          const outer = (p: { x: number; y: number }) => ({ x: p.x - edge.nIn.x * t, y: p.y - edge.nIn.y * t })
          const inner = (p: { x: number; y: number }) => ({ x: p.x + edge.nIn.x * board, y: p.y + edge.nIn.y * board })
          const radius = Math.hypot(door.free.x - door.hinge.x, door.free.y - door.hinge.y)
          const cross = (door.free.x - door.hinge.x) * edge.nIn.y - (door.free.y - door.hinge.y) * edge.nIn.x
          return (
            <g key={door.def.id}>
              <polygon points={path([outer(door.hinge), outer(door.free), inner(door.free), inner(door.hinge)])} fill="#fbfaf7" stroke="rgba(31,42,34,0.4)" strokeWidth={px} />
              {door.open && (
                <>
                  <line x1={door.hinge.x} y1={door.hinge.y} x2={door.open.x} y2={door.open.y} stroke="rgba(31,42,34,0.75)" strokeWidth={2.5 * px} />
                  <path
                    d={`M ${door.free.x} ${door.free.y} A ${radius} ${radius} 0 0 ${cross > 0 ? 1 : 0} ${door.open.x} ${door.open.y}`}
                    fill="none"
                    stroke="rgba(31,42,34,0.5)"
                    strokeWidth={px}
                    strokeDasharray={`${5 * px} ${4 * px}`}
                  />
                </>
              )}
            </g>
          )
        })}

        {room.windows.map((entry) => {
          const edge = room.edges[entry.edge]
          const at = (t: number, k: number) => ({ x: edge.a.x + edge.dir.x * t - edge.nIn.x * k, y: edge.a.y + edge.dir.y * t - edge.nIn.y * k })
          return (
            <polygon
              key={entry.def.id}
              points={path([at(entry.t1, 0), at(entry.t2, 0), at(entry.t2, edge.thickness), at(entry.t1, edge.thickness)])}
              fill="#a7c6dc"
              stroke="rgba(31,42,34,0.5)"
              strokeWidth={px}
            />
          )
        })}

        {room.zones
          .filter((zone) => zone.kind === 'radiator')
          .map((zone) => (
            <polygon key={zone.id} points={path(zone.poly)} fill="#f2f2f2" stroke="rgba(31,42,34,0.6)" strokeWidth={px} />
          ))}

        {sorted.map(itemShape)}

        {props.distances
          .filter((entry) => entry.dist >= 1)
          .map((entry) => (
            <g key={entry.label} pointerEvents="none">
              <line x1={entry.from.x} y1={entry.from.y} x2={entry.to.x} y2={entry.to.y} stroke="#1f2a22" strokeWidth={1.5 * px} strokeDasharray={`${4 * px} ${3 * px}`} />
              <text
                x={(entry.from.x + entry.to.x) / 2}
                y={(entry.from.y + entry.to.y) / 2}
                fontSize={12 * px}
                fontWeight={700}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#1f2a22"
                stroke="#ffffff"
                strokeWidth={3.5 * px}
                paintOrder="stroke"
              >
                {entry.dist}
              </text>
            </g>
          ))}

        {props.labels &&
          sorted
            .filter((item) => item.type !== 'rail' || item.id === selectedId)
            .map((item) => (
            <text
              key={item.id}
              x={item.x}
              y={item.y}
              fontSize={11 * px}
              fontWeight={600}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#1f2a22"
              stroke="rgba(255,255,255,0.85)"
              strokeWidth={3 * px}
              paintOrder="stroke"
              pointerEvents="none"
            >
              {item.name}
            </text>
          ))}

        {room.switches.map((entry) => (
          <rect key={entry.def.id} x={entry.at.x - 3} y={entry.at.y - 3} width={6} height={6} fill="#e4e1da" stroke="#1f2a22" strokeWidth={px} pointerEvents="none" />
        ))}
        {/* Steckdosen zuletzt: Sie bleiben sichtbar, auch wenn ein Möbel davor steht. */}
        {room.outlets.map((outlet) => (
          <g key={outlet.def.id} pointerEvents="none">
            <circle
              cx={outlet.at.x}
              cy={outlet.at.y}
              r={6 * px}
              fill={props.coveredOutlets.includes(outlet.def.id) ? STATUS_COLOR.warn : '#f4c542'}
              stroke="#1f2a22"
              strokeWidth={1.5 * px}
            />
            <circle cx={outlet.at.x - 2 * px} cy={outlet.at.y} r={px} fill="#1f2a22" />
            <circle cx={outlet.at.x + 2 * px} cy={outlet.at.y} r={px} fill="#1f2a22" />
          </g>
        ))}
      </svg>
    </div>
  )
}

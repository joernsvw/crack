import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { segHit, type Edge, type RoomGeo } from './geometry'
import type { ItemStatus, RoomItem } from './types'
import { STATUS_COLOR, type ViewProps } from './view'

// Einheit der Szene ist cm. Draufsicht-x bleibt x, Draufsicht-y wird zur Tiefe (z), die Höhe ist y.
// Alle Körper teilen sich wenige Grundformen und werden nur skaliert: Das hält die Szene auf dem Handy leicht.
const BOX = new THREE.BoxGeometry(1, 1, 1)
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 20)
const TAPER = new THREE.CylinderGeometry(0.75, 1, 1, 20)
const CONE = new THREE.ConeGeometry(1, 1, 20)
const SPHERE = new THREE.SphereGeometry(1, 20, 14)

type V3 = [number, number, number]
type Controls = RefObject<OrbitControls | null>

/** Ein angefasstes, ausgewähltes Möbel: Daraus wird ein Ziehen, sobald sich der Finger ein Stück bewegt. */
interface Grab {
  id: string
  pointerId: number
  plane: THREE.Plane
  offset: { x: number; y: number }
  startX: number
  startY: number
}
type GrabRef = RefObject<Grab | null>

function Box({ p, s, c, o, r }: { p: V3; s: V3; c: string; o?: number; r?: V3 }) {
  return (
    <mesh geometry={BOX} position={p} scale={s} rotation={r}>
      <meshLambertMaterial color={c} transparent={o !== undefined} opacity={o ?? 1} depthWrite={o === undefined} />
    </mesh>
  )
}

function Round({ p, radius, h, c, r, geometry = CYLINDER }: { p: V3; radius: number; h: number; c: string; r?: V3; geometry?: THREE.BufferGeometry }) {
  return (
    <mesh geometry={geometry} position={p} scale={[radius, h, radius]} rotation={r}>
      <meshLambertMaterial color={c} />
    </mesh>
  )
}

function Blob({ p, s, c }: { p: V3; s: V3; c: string }) {
  return (
    <mesh geometry={SPHERE} position={p} scale={s}>
      <meshLambertMaterial color={c} />
    </mesh>
  )
}

function shade(color: string, amount: number): string {
  const c = new THREE.Color(color)
  return '#' + c.lerp(new THREE.Color(amount < 0 ? '#000000' : '#ffffff'), Math.abs(amount)).getHexString()
}

function tint(color: string, status: ItemStatus | undefined): string {
  if (status !== 'collision') return color
  return '#' + new THREE.Color(color).lerp(new THREE.Color(STATUS_COLOR.collision), 0.6).getHexString()
}

function makeLabel(text: string, background: string, foreground: string) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const font = '600 44px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  ctx.font = font
  canvas.width = Math.ceil(ctx.measureText(text).width) + 40
  canvas.height = 68
  ctx.font = font
  ctx.fillStyle = background
  if (ctx.roundRect) {
    ctx.beginPath()
    ctx.roundRect(0, 0, canvas.width, canvas.height, 18)
    ctx.fill()
  } else {
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.fillStyle = foreground
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 3)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return { texture, aspect: canvas.width / canvas.height }
}

function Label({ text, position, height = 0.024, background = 'rgba(31,42,34,0.8)' }: { text: string; position: V3; height?: number; background?: string }) {
  const { texture, aspect } = useMemo(() => makeLabel(text, background, '#ffffff'), [text, background])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <sprite position={position} scale={[height * aspect, height, 1]} renderOrder={20}>
      {/* Feste Bildschirmgroesse: Die Schrift bleibt lesbar, egal wie weit die Kamera weg ist. */}
      <spriteMaterial map={texture} depthTest={false} transparent sizeAttenuation={false} />
    </sprite>
  )
}

/** Steckdosen-Symbol: bleibt sichtbar, auch wenn ein Möbel davor steht. */
function makeOutletTexture(covered: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = covered ? STATUS_COLOR.warn : '#f4c542'
  ctx.strokeStyle = '#1f2a22'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(32, 32, 27, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#1f2a22'
  for (const x of [22, 42]) {
    ctx.beginPath()
    ctx.arc(x, 32, 5, 0, Math.PI * 2)
    ctx.fill()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function makeFloorTexture(color: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  // Erst die Standardfarbe setzen: Eine ungültige Farbangabe würde sonst als Schwarz enden.
  ctx.fillStyle = '#d8c4a5'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 256, 256)
  // Dielen: 8 Reihen, versetzte Stöße, leicht unterschiedliche Töne.
  for (let row = 0; row < 8; row++) {
    const offset = (row * 97) % 256
    for (let i = 0; i < 2; i++) {
      const x = (offset + i * 128) % 256
      ctx.fillStyle = `rgba(${(row * 5 + i * 3) % 2 ? '255,255,255' : '90,60,20'},${0.04 + ((row + i) % 3) * 0.025})`
      ctx.fillRect(x, row * 32, 128, 32)
      ctx.fillRect(x - 256, row * 32, 128, 32)
      ctx.fillStyle = 'rgba(70,45,15,0.28)'
      ctx.fillRect(x, row * 32, 1.5, 32)
    }
    ctx.fillStyle = 'rgba(70,45,15,0.22)'
    ctx.fillRect(0, row * 32, 256, 1.5)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  // Die Bodenfläche nutzt cm als Texturkoordinaten: ein Kachelbild deckt 160 x 160 cm.
  texture.repeat.set(1 / 160, 1 / 160)
  return texture
}

function flatShape(points: { x: number; y: number }[]) {
  return new THREE.ShapeGeometry(new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, p.y))))
}

/** Blickwinkel in Grad: normal und Weitwinkel (entspricht etwa der 0,5-fach-Linse am Handy). */
const FOV_NORMAL = 45
const FOV_WIDE = 100
/** So viel naeher rueckt die Kamera im Weitwinkel: Der Raum bleibt etwa gleich gross im Bild. */
const WIDE_CLOSER = 0.4

function Rig({ room, controls, wide }: { room: RoomGeo; controls: Controls; wide: boolean }) {
  const { camera, gl, size, invalidate } = useThree()
  const bounds = useRef(room.bounds)
  const fitted = useRef(false)
  const appliedWide = useRef(false)

  // Weitwinkel: groesserer Blickwinkel, und die Kamera darf viel naeher heran. Beim Umschalten rueckt sie auf den
  // 0,4-fachen Abstand (bzw. wieder zurueck), damit man gleich "im Raum steht" statt nur alles kleiner zu sehen.
  useEffect(() => {
    const orbit = controls.current
    const cam = camera as THREE.PerspectiveCamera
    cam.fov = wide ? FOV_WIDE : FOV_NORMAL
    cam.updateProjectionMatrix()
    if (orbit) {
      orbit.minDistance = wide ? 25 : 120
      if (fitted.current && appliedWide.current !== wide) {
        const offset = cam.position.clone().sub(orbit.target)
        cam.position.copy(orbit.target).add(offset.multiplyScalar(wide ? WIDE_CLOSER : 1 / WIDE_CLOSER))
      }
      orbit.update()
    }
    appliedWide.current = wide
    invalidate()
  }, [wide, camera, controls, invalidate])

  useEffect(() => {
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.maxPolarAngle = Math.PI / 2 - 0.06
    orbit.minDistance = 120
    // Finger steuert die Komponente Gestures (ein Finger schiebt, zwei Finger zoomen, drehen, kippen).
    // OrbitControls bleibt nur für Maus und Mausrad zuständig.
    orbit.touches = { ONE: -1 as unknown as THREE.TOUCH, TWO: -1 as unknown as THREE.TOUCH }
    const onChange = () => invalidate()
    orbit.addEventListener('change', onChange)
    controls.current = orbit
    fitted.current = false
    return () => {
      orbit.removeEventListener('change', onChange)
      orbit.dispose()
      controls.current = null
    }
  }, [camera, gl, invalidate, controls])

  // Die Startansicht erst setzen, wenn die Fläche ihre Größe kennt: Abstand so, dass der Raum auch im Hochformat passt.
  useEffect(() => {
    const orbit = controls.current
    if (!orbit || fitted.current || size.width < 2 || size.height < 2) return
    fitted.current = true
    const { minX, minY, maxX, maxY } = bounds.current
    orbit.target.set((minX + maxX) / 2, 40, (minY + maxY) / 2)
    // Der Startabstand richtet sich immer nach dem normalen Blickwinkel, im Weitwinkel steht man entsprechend naeher.
    const vertical = THREE.MathUtils.degToRad(FOV_NORMAL)
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * (size.width / size.height))
    const span = Math.max(maxX - minX, maxY - minY)
    const distance = (span * 0.72) / Math.tan(Math.min(vertical, horizontal) / 2)
    camera.position.copy(orbit.target).add(new THREE.Vector3(0.5, 0.8, 0.75).normalize().multiplyScalar(appliedWide.current ? distance * WIDE_CLOSER : distance))
    orbit.maxDistance = distance * 2
    orbit.minDistance = appliedWide.current ? 25 : 120
    orbit.update()
    // Beim ersten Aufbau nimmt die Szene noch keine Zeichenauftraege an: im naechsten Bild erneut anstossen.
    const frame = requestAnimationFrame(() => invalidate())
    return () => cancelAnimationFrame(frame)
  }, [camera, controls, invalidate, size])
  return null
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const turn = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

interface GestureProps extends Pick<ViewProps, 'onDragStart' | 'onDrag' | 'onDragEnd' | 'onRotateStart' | 'onRotate' | 'onRotateEnd'> {
  room: RoomGeo
  controls: Controls
  grab: GrabRef
  /** Das ausgewählte Bodenmöbel, wenn es gedreht werden darf. */
  turnable: RoomItem | null
}

/**
 * Bedienung mit den Fingern, wie bei Karten-Apps üblich:
 * ein Finger schiebt die Ansicht (oder zieht das ausgewählte Möbel), zwei Finger zoomen (auseinanderziehen),
 * drehen (Finger gegeneinander verdrehen) und kippen (beide Finger gemeinsam hoch oder runter).
 * Ist ein Bodenmöbel ausgewählt, dreht das Verdrehen das Möbel statt der Ansicht.
 */
function Gestures(props: GestureProps) {
  const { camera, gl, invalidate } = useThree()
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })

  useEffect(() => {
    const el = gl.domElement
    const touches = new Map<number, { x: number; y: number }>()
    const raycaster = new THREE.Raycaster()
    const hit = new THREE.Vector3()
    let dragging = false
    let two: { dist: number; angle: number; mode: 'idle' | 'zoomRotate' | 'tilt'; accAngle: number; accZoom: number; pendingY: number; moved: Map<number, number>; itemId: string | null; itemRot: number } | null = null
    let frame = 0

    const orbit = () => latest.current.controls.current

    const spherical = (change: (s: THREE.Spherical) => void) => {
      const o = orbit()
      if (!o) return
      const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(o.target))
      change(s)
      s.phi = clamp(s.phi, 0.08, o.maxPolarAngle)
      s.radius = clamp(s.radius, o.minDistance, o.maxDistance)
      camera.position.copy(o.target).add(new THREE.Vector3().setFromSpherical(s))
      camera.lookAt(o.target)
      o.update()
      invalidate()
    }

    const pan = (dx: number, dy: number) => {
      const o = orbit()
      if (!o) return
      const offset = camera.position.clone().sub(o.target)
      const perPx = (2 * offset.length() * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov) / 2)) / Math.max(1, el.clientHeight)
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0)
      right.y = 0
      right.normalize()
      const forward = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), right)
      // Flacher Blick: Dieselbe Fingerstrecke entspricht mehr Weg auf dem Boden.
      const phi = new THREE.Spherical().setFromVector3(offset).phi
      const depth = perPx / Math.max(0.35, Math.cos(phi))
      const target = o.target.clone().addScaledVector(right, -dx * perPx).addScaledVector(forward, dy * depth)
      // Die Mitte der Ansicht bleibt in der Nähe des Raums, sonst verliert man ihn.
      const { minX, minY, maxX, maxY } = latest.current.room.bounds
      target.x = clamp(target.x, minX - 80, maxX + 80)
      target.z = clamp(target.z, minY - 80, maxY + 80)
      const delta = target.sub(o.target)
      o.target.add(delta)
      camera.position.add(delta)
      o.update()
      invalidate()
    }

    const endDrag = () => {
      latest.current.grab.current = null
      const o = orbit()
      if (o) o.enabled = true
      if (!dragging) return
      dragging = false
      latest.current.onDragEnd()
    }
    const endTwo = () => {
      if (two?.itemId) latest.current.onRotateEnd?.()
      two = null
    }

    const dragItem = (ev: PointerEvent, grab: Grab) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - grab.startX, ev.clientY - grab.startY) < 6) return
        dragging = true
        latest.current.onDragStart(grab.id)
      }
      const rect = el.getBoundingClientRect()
      const ndc = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      if (raycaster.ray.intersectPlane(grab.plane, hit)) latest.current.onDrag(grab.id, hit.x + grab.offset.x, hit.z + grab.offset.y)
    }

    const measure = () => {
      const [a, b] = [...touches.values()]
      return { dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) }
    }

    const onDown = (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse') return
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
      if (touches.size === 2) {
        // Der zweite Finger beendet ein laufendes Ziehen: Ab jetzt gilt die Zwei-Finger-Geste.
        endDrag()
        two = { ...measure(), mode: 'idle', accAngle: 0, accZoom: 0, pendingY: 0, moved: new Map(), itemId: null, itemRot: 0 }
      }
    }

    const onMove = (ev: PointerEvent) => {
      const grab = latest.current.grab.current
      if (ev.pointerType === 'mouse') {
        if (grab && grab.pointerId === ev.pointerId) dragItem(ev, grab)
        return
      }
      const prev = touches.get(ev.pointerId)
      if (!prev) return
      const dx = ev.clientX - prev.x
      const dy = ev.clientY - prev.y
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })

      if (touches.size === 1) {
        if (grab && grab.pointerId === ev.pointerId) dragItem(ev, grab)
        else pan(dx, dy)
        return
      }
      if (touches.size !== 2 || !two) return
      // Die Finger melden sich einzeln nacheinander. Ausgewertet wird deshalb einmal je Bild mit dem Stand beider
      // Finger, sonst sähe gemeinsames Hochschieben kurz wie ein Verdrehen aus.
      two.moved.set(ev.pointerId, (two.moved.get(ev.pointerId) ?? 0) + dy)
      two.pendingY += dy / 2
      if (frame === 0) frame = requestAnimationFrame(applyTwo)
    }

    const applyTwo = () => {
      frame = 0
      if (touches.size !== 2 || !two) return
      const now = measure()
      const dAngle = turn(now.angle - two.angle)
      const zoom = two.dist / now.dist
      const dy = two.pendingY
      two.pendingY = 0
      two.accAngle += dAngle
      two.accZoom += Math.log(zoom)
      two.dist = now.dist
      two.angle = now.angle

      if (two.mode === 'idle') {
        const moves = [...two.moved.values()]
        const together = moves.length === 2 && Math.abs(moves[0]) > 10 && Math.abs(moves[1]) > 10 && Math.sign(moves[0]) === Math.sign(moves[1])
        // Kippen hat Vorrang, solange sich Abstand und Winkel der Finger kaum ändern.
        if (together && Math.abs(two.accAngle) < 0.12 && Math.abs(two.accZoom) < 0.1) two.mode = 'tilt'
        else if (Math.abs(two.accAngle) > 0.09 || Math.abs(two.accZoom) > 0.08) two.mode = 'zoomRotate'
        else return
      }
      if (two.mode === 'tilt') {
        // Beide Finger nach oben: flacher in den Raum schauen. Nach unten: mehr von oben.
        spherical((s) => {
          s.phi -= dy * 0.004
        })
        return
      }
      const item = latest.current.turnable
      if (item && latest.current.onRotate) {
        if (!two.itemId) {
          two.itemId = item.id
          two.itemRot = item.rot
          latest.current.onRotateStart?.(item.id)
        }
        two.itemRot += THREE.MathUtils.radToDeg(dAngle)
        // In der Nähe von 0, 90, 180 und 270 Grad rastet das Möbel gerade ein.
        const quarter = Math.round(two.itemRot / 90) * 90
        const rot = Math.abs(two.itemRot - quarter) <= 6 ? quarter : Math.round(two.itemRot)
        latest.current.onRotate(two.itemId, ((rot % 360) + 360) % 360)
        spherical((s) => {
          s.radius *= zoom
        })
      } else {
        spherical((s) => {
          s.radius *= zoom
          s.theta += dAngle
        })
      }
    }

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse') {
        const grab = latest.current.grab.current
        if (grab && grab.pointerId === ev.pointerId) endDrag()
        return
      }
      if (!touches.delete(ev.pointerId)) return
      endTwo()
      // Der Finger, der liegen bleibt, schiebt danach wieder die Ansicht und zieht kein Möbel mehr.
      endDrag()
    }

    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      cancelAnimationFrame(frame)
      endTwo()
      endDrag()
    }
  }, [camera, gl, invalidate])
  return null
}

function Floor({ room }: { room: RoomGeo }) {
  const geometry = useMemo(() => flatShape(room.outline), [room])
  const texture = useMemo(() => makeFloorTexture(room.layout.floorColor), [room.layout.floorColor])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <mesh geometry={geometry} rotation={[Math.PI / 2, 0, 0]}>
      {/* Ohne Lichtberechnung: Der Boden ist eben und sieht überall gleich aus. So kann er auf keinem Gerät
          durch eine falsch erkannte Flächenseite dunkel werden. */}
      <meshBasicMaterial map={texture} color="#ececec" side={THREE.DoubleSide} />
    </mesh>
  )
}

function Zones({ room }: { room: RoomGeo }) {
  const shapes = useMemo(() => room.zones.filter((zone) => zone.kind === 'door').map((zone) => flatShape(zone.poly)), [room])
  useEffect(() => () => shapes.forEach((shape) => shape.dispose()), [shapes])
  return (
    <>
      {shapes.map((geometry, i) => (
        <mesh key={i} geometry={geometry} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.6, 0]}>
          <meshBasicMaterial color={STATUS_COLOR.warn} transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  )
}

/** Eine Wand mit allem, was an ihr hängt. Lokal: x läuft die Wand entlang, z zeigt ins Zimmer. */
function Wall({ edge, room }: { edge: Edge; room: RoomGeo }) {
  const { layout } = room
  const board = layout.baseboard
  const doors = room.doors.filter((door) => door.edge === edge.i)
  const boards: [number, number][] = []
  let from = 0
  for (const door of [...doors].sort((a, b) => a.t1 - b.t1)) {
    if (door.t1 > from) boards.push([from, door.t1])
    from = Math.max(from, door.t2)
  }
  if (from < edge.len) boards.push([from, edge.len])
  const length = edge.len + edge.extA + edge.extB

  return (
    <>
      {!edge.cap && <Box p={[(edge.len + edge.extB - edge.extA) / 2, layout.ceiling / 2, -edge.thickness / 2]} s={[length, layout.ceiling, edge.thickness]} c={edge.color} />}
      {boards.map(([a, b]) => (
        <Box key={a} p={[(a + b) / 2, board.height / 2, board.thickness / 2]} s={[b - a, board.height, board.thickness]} c="#ffffff" />
      ))}
      {doors.map((door) => {
        const width = door.t2 - door.t1
        const mid = (door.t1 + door.t2) / 2
        const hingeAtStart = Math.abs(dotAlong(edge, door.hinge) - door.t1) < 1
        return (
          <group key={door.def.id}>
            <Box p={[mid, door.def.height / 2 + 2, 0.4]} s={[width + 8, door.def.height + 4, 0.8]} c="#dcd7cc" />
            <Box p={[mid, door.def.height / 2, 1.1]} s={[width - 6, door.def.height - 3, 1.4]} c="#f7f5f0" />
            <Box p={[hingeAtStart ? door.t2 - 9 : door.t1 + 9, 105, 3.5]} s={[11, 2.2, 4]} c="#9a9a9a" />
          </group>
        )
      })}
      {room.windows
        .filter((entry) => entry.edge === edge.i)
        .map((entry) => {
          const width = entry.t2 - entry.t1
          const mid = (entry.t1 + entry.t2) / 2
          return (
            <group key={entry.def.id}>
              <Box p={[mid, entry.def.sill + entry.def.height / 2, 0.4]} s={[width, entry.def.height, 0.8]} c="#ffffff" />
              <Box p={[mid, entry.def.sill + entry.def.height / 2, 0.9]} s={[width - 12, entry.def.height - 12, 0.6]} c="#a7c6dc" />
              <Box p={[mid, entry.def.sill - 1.5, 8]} s={[width + 6, 3, 16]} c="#ffffff" />
            </group>
          )
        })}
      {room.radiators
        .filter((entry) => entry.edge === edge.i)
        .map((entry) => (
          <Box
            key={entry.def.id}
            p={[(entry.t1 + entry.t2) / 2, entry.def.bottom + entry.def.height / 2, entry.def.depth / 2 + 1]}
            s={[entry.t2 - entry.t1, entry.def.height, entry.def.depth - 2]}
            c="#f2f2f2"
          />
        ))}
      {room.switches
        .filter((entry) => entry.edge === edge.i)
        .map((entry) => (
          <Box key={entry.def.id} p={[entry.t, entry.def.height, 0.7]} s={[8, 8, 1.4]} c="#e4e1da" />
        ))}
    </>
  )
}

const dotAlong = (edge: Edge, p: { x: number; y: number }) => (p.x - edge.a.x) * edge.dir.x + (p.y - edge.a.y) * edge.dir.y

/** Blendet Wände aus, die zwischen Kamera und Raum stehen. */
function Walls({ room, controls }: { room: RoomGeo; controls: Controls }) {
  const groups = useRef<(THREE.Group | null)[]>([])
  const faded = useRef<(boolean | undefined)[]>([])
  const { invalidate } = useThree()
  useEffect(() => {
    faded.current = []
    invalidate()
  }, [room, invalidate])

  useFrame(({ camera }) => {
    const cam = { x: camera.position.x, y: camera.position.z }
    const target = controls.current ? { x: controls.current.target.x, y: controls.current.target.z } : cam
    // Die Trennwand verschwindet nur, wenn sie genau in der Blickachse steht.
    const partitionHidden = room.edges.some((edge) => (edge.inner || edge.cap) && segHit(cam, target, edge.a, edge.b))
    // Außenwände: von außen betrachtet immer durchsichtig, und auch dann, wenn sie quer durch die Blickachse laufen
    // (der Raum hat eine Ecke, hinter der man sonst schnell "hinter der Wand" steht).
    room.edges.forEach((edge, i) => {
      const group = groups.current[i]
      if (!group) return
      const hide = edge.inner || edge.cap ? partitionHidden : (cam.x - edge.a.x) * edge.nIn.x + (cam.y - edge.a.y) * edge.nIn.y < 0 || segHit(cam, target, edge.a, edge.b)
      if (faded.current[i] === hide) return
      faded.current[i] = hide
      group.traverse((object) => {
        const material = (object as THREE.Mesh).material as THREE.Material | undefined
        if (!material) return
        material.transparent = hide
        material.opacity = hide ? 0.1 : 1
        material.depthWrite = !hide
        material.needsUpdate = true
      })
    })
  })

  return (
    <>
      {room.edges.map((edge, i) => (
        <group
          key={i}
          ref={(group) => {
            groups.current[i] = group
          }}
          position={[edge.a.x, 0, edge.a.y]}
          rotation={[0, -Math.atan2(edge.dir.y, edge.dir.x), 0]}
        >
          <Wall edge={edge} room={room} />
        </group>
      ))}
    </>
  )
}

function Outlets({ room, covered }: { room: RoomGeo; covered: string[] }) {
  const textures = useMemo(() => ({ free: makeOutletTexture(false), covered: makeOutletTexture(true) }), [])
  useEffect(
    () => () => {
      textures.free.dispose()
      textures.covered.dispose()
    },
    [textures],
  )
  return (
    <>
      {room.outlets.map((outlet) => {
        const n = room.edges[outlet.edge].nIn
        return (
          <sprite key={outlet.def.id} position={[outlet.at.x + n.x * 2, outlet.def.height, outlet.at.y + n.y * 2]} scale={[12, 12, 1]} renderOrder={15}>
            <spriteMaterial map={covered.includes(outlet.def.id) ? textures.covered : textures.free} depthTest={false} transparent />
          </sprite>
        )
      })}
    </>
  )
}

/** Unter- und Oberkante des Körpers über dem Boden. */
function extent(item: RoomItem): [number, number] {
  if (item.kind === 'floor') return [0, Math.max(item.h, item.props.headH ?? 0)]
  if (item.type === 'rail') return [item.z, Math.max(item.z + item.h, (item.props.railH ?? 0) + 4)]
  if (item.kind === 'ceiling') return [item.z, item.z + item.h + 14]
  return [item.z, item.z + item.h]
}

/** Die Form eines Möbels. Lokal: x = Breite, z = Tiefe (Rückseite bei -d/2), y = Höhe. */
function Shape({ item, color, ceiling }: { item: RoomItem; color: string; ceiling: number }) {
  const { w, d, h, z } = item
  const dark = shade(color, -0.25)
  switch (item.type) {
    case 'bed': {
      const head = item.props.headH ?? h
      return (
        <>
          <Box p={[0, (h - 12) / 2, 0]} s={[w, h - 12, d]} c={color} />
          <Box p={[0, h - 6, 3]} s={[w - 8, 12, d - 12]} c="#ebe8e1" />
          <Box p={[0, h + 2, -d / 2 + 38]} s={[w - 24, 7, 44]} c="#f8f6f1" />
          <Box p={[0, head / 2, -d / 2 + 3]} s={[w, head, 6]} c={color} />
        </>
      )
    }
    case 'boxbed': {
      // Boxbett: dick gepolsterter Rahmen mit senkrechter Steppung rundum, Kopfteil mit Kissenfeldern,
      // dunkle Matratze und heller Topper. h ist die Liegehöhe, headH die Höhe des Kopfteils.
      const head = item.props.headH ?? h + 45
      const headD = Math.min(16, d * 0.08)
      const rim = Math.min(12, w * 0.055)
      const boxTop = Math.max(10, h - 24)
      const feet = 2.5
      const groove = shade(color, -0.35)
      const lieW = w - rim * 2
      const lieD = d - headD - rim
      const lieZ = -d / 2 + headD + lieD / 2
      const sideCount = Math.max(3, Math.round(d / 38))
      const frontCount = Math.max(3, Math.round(w / 38))
      const cols = Math.max(3, Math.round(w / 45))
      const rows = head - boxTop > 50 ? 2 : 1
      return (
        <>
          {/* Rahmen mit Bettkasten */}
          <Box p={[0, feet + (boxTop - feet) / 2, headD / 2]} s={[w, boxTop - feet, d - headD]} c={color} />
          {/* Steppnähte: Fußende und beide Seiten */}
          {Array.from({ length: frontCount - 1 }, (_, i) => (
            <Box key={`f${i}`} p={[-w / 2 + ((i + 1) * w) / frontCount, feet + (boxTop - feet) / 2, d / 2 + 0.2]} s={[1.2, boxTop - feet - 3, 0.8]} c={groove} />
          ))}
          {[-1, 1].flatMap((side) =>
            Array.from({ length: sideCount - 1 }, (_, i) => (
              <Box
                key={`s${side}${i}`}
                p={[side * (w / 2 + 0.2), feet + (boxTop - feet) / 2, -d / 2 + headD + ((i + 1) * (d - headD)) / sideCount]}
                s={[0.8, boxTop - feet - 3, 1.2]}
                c={groove}
              />
            )),
          )}
          {/* Matratze und Topper */}
          <Box p={[0, boxTop + (h - 8 - boxTop) / 2, lieZ]} s={[lieW, h - 8 - boxTop, lieD]} c={shade(color, -0.3)} />
          <Box p={[0, h - 4, lieZ]} s={[lieW - 4, 8, lieD - 4]} c="#efece4" />
          {[-1, 1].map((side) => (
            <Box key={side} p={[side * lieW * 0.24, h + 5, -d / 2 + headD + 26]} s={[lieW * 0.38, 10, 36]} c="#f8f6f1" />
          ))}
          {/* Kopfteil mit Kissenfeldern */}
          <Box p={[0, feet + (head - feet) / 2, -d / 2 + headD / 2]} s={[w, head - feet, headD]} c={color} />
          {Array.from({ length: cols - 1 }, (_, i) => (
            <Box key={`c${i}`} p={[-w / 2 + ((i + 1) * w) / cols, (boxTop + head) / 2, -d / 2 + headD + 0.2]} s={[1.2, head - boxTop - 3, 0.8]} c={groove} />
          ))}
          {rows === 2 && <Box p={[0, (boxTop + head) / 2, -d / 2 + headD + 0.2]} s={[w - 3, 1.2, 0.8]} c={groove} />}
        </>
      )
    }
    case 'desk': {
      const clear = Math.min(item.props.clear ?? 0, h - 3)
      if (clear <= 0) return <Box p={[0, h / 2, 0]} s={[w, h, d]} c={color} />
      const legs: V3[] = [-1, 1].flatMap((sx) => [-1, 1].map((sz): V3 => [sx * (w / 2 - 2), clear / 2, sz * (d / 2 - 2)]))
      return (
        <>
          <Box p={[0, (h + clear) / 2, 0]} s={[w, h - clear, d]} c={color} />
          {legs.map((p, i) => (
            <Box key={i} p={p} s={[3, clear, 3]} c={dark} />
          ))}
        </>
      )
    }
    case 'dresser':
      return (
        <>
          <Box p={[0, h / 2, 0]} s={[w, h, d]} c={color} />
          {[0.25, 0.5, 0.75].map((part) => (
            <Box key={part} p={[0, h * part, d / 2 + 0.2]} s={[w - 4, 0.8, 0.6]} c={dark} />
          ))}
        </>
      )
    case 'chair': {
      const seat = Math.min(46, h * 0.55)
      const legs: V3[] = [-1, 1].flatMap((sx) => [-1, 1].map((sz): V3 => [sx * (w / 2 - 3), seat / 2, sz * (d / 2 - 3)]))
      return (
        <>
          <Box p={[0, seat, 0]} s={[w, 5, d]} c={color} />
          <Box p={[0, (seat + h) / 2, -d / 2 + 2.5]} s={[w, h - seat, 5]} c={color} />
          {legs.map((p, i) => (
            <Box key={i} p={p} s={[3, seat, 3]} c="#b08d5b" />
          ))}
        </>
      )
    }
    case 'armchair':
      return (
        <>
          <Box p={[0, h * 0.22, 0]} s={[w, h * 0.44, d]} c={color} />
          <Box p={[0, h / 2, -d / 2 + d * 0.11]} s={[w, h, d * 0.22]} c={color} />
          {[-1, 1].map((side) => (
            <Box key={side} p={[side * (w / 2 - w * 0.08), h * 0.33, 0]} s={[w * 0.16, h * 0.66, d]} c={dark} />
          ))}
        </>
      )
    case 'plant': {
      const pot = Math.min(w, d) * 0.2
      return (
        <>
          <Round p={[0, h * 0.11, 0]} radius={pot} h={h * 0.22} c="#c8a878" geometry={TAPER} r={[Math.PI, 0, 0]} />
          <Blob p={[0, h * 0.6, 0]} s={[w / 2, h * 0.4, d / 2]} c={color} />
        </>
      )
    }
    case 'lamp':
      return (
        <>
          <Round p={[0, 1.5, 0]} radius={Math.min(w, d) * 0.4} h={3} c="#555555" />
          <Round p={[0, h / 2, 0]} radius={1.3} h={h} c="#555555" />
          <Round p={[0, h - 14, 0]} radius={Math.min(w, d) / 2} h={28} c={color} geometry={TAPER} />
        </>
      )
    case 'fan': {
      const radius = Math.min(w, d) / 2
      return (
        <>
          <Round p={[0, 2, 0]} radius={radius * 0.8} h={4} c={dark} />
          <Round p={[0, (h - radius) / 2, 0]} radius={2} h={h - radius} c={dark} />
          <Round p={[0, h - radius, 0]} radius={radius} h={10} c={color} r={[Math.PI / 2, 0, 0]} />
        </>
      )
    }
    case 'rug':
      return <Box p={[0, h / 2, 0]} s={[w, h, d]} c={color} />
    case 'wall_mirror':
      return (
        <>
          <Box p={[0, z + h / 2, 0]} s={[w, h, d]} c="#f4f2ec" />
          <Box p={[0, z + h / 2, d / 2 + 0.2]} s={[w - 6, h - 6, 0.4]} c={color} />
        </>
      )
    case 'rail': {
      const railH = item.props.railH ?? z + h
      const off = Math.min(item.props.railOff ?? 30, d)
      const top = Math.min(z + h, railH - 2)
      return (
        <>
          <Round p={[0, railH, -d / 2 + off]} radius={1.4} h={w} c="#f4f4f4" r={[0, 0, Math.PI / 2]} />
          {[-1, 1].map((side) => (
            <group key={side} position={[side * (w / 2 - 1.5), railH, -d / 2]}>
              <Box p={[0, 0, (off + 2) / 2]} s={[2.5, 3, off + 2]} c="#f4f4f4" />
              <Box p={[0, 0, 0.8]} s={[2.5, 14, 1.6]} c="#f4f4f4" />
            </group>
          ))}
          <Box p={[0, (z + top) / 2, 0]} s={[w - 6, top - z, d - 4]} c={color} o={0.5} />
        </>
      )
    }
    case 'hanging_plant': {
      const pot = z + h
      return (
        <>
          <Round p={[0, (ceiling + pot) / 2, 0]} radius={0.5} h={Math.max(1, ceiling - pot)} c="#efe9dd" />
          <Round p={[0, ceiling - 1, 0]} radius={4} h={2} c="#efe9dd" />
          <Round p={[0, pot, 0]} radius={Math.min(w, d) * 0.2} h={13} c="#f2ede2" geometry={TAPER} r={[Math.PI, 0, 0]} />
          <Blob p={[0, pot + 5, 0]} s={[w / 2, 11, d / 2]} c={color} />
          <Round p={[0, z + h / 2, 0]} radius={Math.min(w, d) * 0.42} h={h} c={shade(color, -0.12)} geometry={CONE} r={[Math.PI, 0, 0]} />
        </>
      )
    }
    default:
      return item.kind === 'floor' ? <Box p={[0, h / 2, 0]} s={[w, h, d]} c={color} /> : <Box p={[0, z + h / 2, 0]} s={[w, h, d]} c={color} />
  }
}

interface ItemProps extends Pick<ViewProps, 'canEdit' | 'onSelect'> {
  item: RoomItem
  ceiling: number
  selected: boolean
  status: ItemStatus | undefined
  label: boolean
  controls: Controls
  grab: GrabRef
}

function Item3D({ item, ceiling, selected, status, label, canEdit, controls, grab, onSelect }: ItemProps) {
  const down = useRef<{ x: number; y: number } | null>(null)

  const [bottom, top] = extent(item)
  // Greif-Fläche: beim Bett nur bis zur Matratze. Das hohe Kopfteil würde sonst alles daneben verdecken,
  // zum Beispiel den Nachttisch.
  const grabTop = item.type === 'bed' || item.type === 'boxbed' ? Math.min(top, item.h + 8) : top
  const height = Math.max(grabTop - bottom, 4)
  const plate = status === 'collision' ? STATUS_COLOR.collision : selected ? STATUS_COLOR.selected : status === 'warn' ? STATUS_COLOR.warn : null

  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    const native = event.nativeEvent
    down.current = { x: native.clientX, y: native.clientY }
    if (!selected || !canEdit) return
    event.stopPropagation()
    // Nur vormerken: Gezogen wird erst, wenn sich der Finger wirklich bewegt (siehe Gestures).
    grab.current = {
      id: item.id,
      pointerId: native.pointerId,
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -event.point.y),
      offset: { x: item.x - event.point.x, y: item.y - event.point.z },
      startX: native.clientX,
      startY: native.clientY,
    }
    // Mit der Maus darf sich die Kamera währenddessen nicht mitdrehen.
    if (native.pointerType === 'mouse' && controls.current) controls.current.enabled = false
  }

  const onClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    const start = down.current
    // Nur ein echtes Antippen wählt aus, nicht das Ende einer Kamerabewegung.
    if (start && Math.hypot(event.nativeEvent.clientX - start.x, event.nativeEvent.clientY - start.y) > 8) return
    onSelect(item.id)
  }

  return (
    <group position={[item.x, 0, item.y]} rotation={[0, (-item.rot * Math.PI) / 180, 0]}>
      <Shape item={item} color={tint(item.color, status)} ceiling={ceiling} />
      {plate && (
        <mesh geometry={BOX} position={[0, 0.5, 0]} scale={[item.w + 10, 0.6, item.d + 10]}>
          <meshBasicMaterial color={plate} transparent opacity={0.5} depthWrite={false} />
        </mesh>
      )}
      {/* Unsichtbare Griff-Fläche: fängt Antippen und Ziehen für die ganze Form ab. */}
      <mesh
        geometry={BOX}
        position={[0, bottom + height / 2, 0]}
        scale={[Math.max(item.w, 16), height, Math.max(item.d, 16)]}
        onPointerDown={onPointerDown}
        onClick={onClick}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* Die drei Stangen-Elemente tragen denselben Namen: nur das ausgewaehlte beschriften. */}
      {label && (item.type !== 'rail' || selected) && <Label text={item.name} position={[0, top + 11, 0]} background={selected ? STATUS_COLOR.selected : undefined} />}
    </group>
  )
}

function Distances({ distances }: Pick<ViewProps, 'distances'>) {
  return (
    <>
      {distances
        .filter((entry) => entry.dist >= 1)
        .map((entry) => {
          const mid: V3 = [(entry.from.x + entry.to.x) / 2, 1.2, (entry.from.y + entry.to.y) / 2]
          return (
            <group key={entry.label}>
              <mesh geometry={BOX} position={mid} scale={[entry.dist, 0.6, 1.4]} rotation={[0, -Math.atan2(entry.to.y - entry.from.y, entry.to.x - entry.from.x), 0]}>
                <meshBasicMaterial color="#1f2a22" />
              </mesh>
              <Label text={String(entry.dist)} position={[mid[0], 9, mid[2]]} height={0.023} background="rgba(31,42,34,0.92)" />
            </group>
          )
        })}
    </>
  )
}

export function Scene3D(props: ViewProps) {
  const controls = useRef<OrbitControls | null>(null)
  const grab = useRef<Grab | null>(null)
  const { room, items, selectedId } = props
  const selected = items.find((item) => item.id === selectedId) ?? null
  const turnable = props.canEdit && selected?.kind === 'floor' ? selected : null
  return (
    <Canvas
      flat
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ fov: FOV_NORMAL, near: 10, far: 20000, position: [900, 900, 1100] }}
      onPointerMissed={() => props.onSelect(null)}
      onCreated={(state) => state.invalidate()}
      style={{ touchAction: 'none' }}
    >
      <Rig room={room} controls={controls} wide={props.wide} />
      <Gestures
        room={room}
        controls={controls}
        grab={grab}
        turnable={turnable}
        onDragStart={props.onDragStart}
        onDrag={props.onDrag}
        onDragEnd={props.onDragEnd}
        onRotateStart={props.onRotateStart}
        onRotate={props.onRotate}
        onRotateEnd={props.onRotateEnd}
      />
      <ambientLight intensity={0.75} />
      <directionalLight position={[300, 800, 350]} intensity={0.85} />
      <directionalLight position={[-400, 500, -300]} intensity={0.3} />
      <Floor room={room} />
      <Zones room={room} />
      <Walls room={room} controls={controls} />
      <Outlets room={room} covered={props.coveredOutlets} />
      {items.map((item) => (
        <Item3D
          key={item.id}
          item={item}
          ceiling={room.layout.ceiling}
          selected={item.id === selectedId}
          status={props.status[item.id]}
          label={props.labels}
          canEdit={props.canEdit}
          controls={controls}
          grab={grab}
          onSelect={props.onSelect}
        />
      ))}
      <Distances distances={props.distances} />
    </Canvas>
  )
}

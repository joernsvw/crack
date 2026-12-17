// Mini-Attrappe von Supabase nur fuer die Browser-Pruefung. Keine echten Daten.
import http from 'node:http'
import { randomUUID as uuid } from 'node:crypto'

const USER = { id: '00000000-0000-0000-0000-00000000000a', email: 'test@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const OTHER = '00000000-0000-0000-0000-00000000000b'
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const db = { taste_profile: [], suggestion_cache: [], suggestion_feedback: [], households: [], household_members: [], shopping_items: [], categories: [], tags: [], recipes: [], recipe_ingredients: [], recipe_tags: [], recipe_ratings: [], cook_history: [], notes: [], prospects: [], offers: [], rooms: [], room_versions: [], room_items: [], calendar_events: [], calendar_sources: [] }
const now = () => new Date().toISOString()
const defaults = {
  shopping_items: () => ({ id: uuid(), checked: false, checked_at: null, created_by: USER.id, created_at: now(), category: 'Sonstiges' }),
  categories: () => ({ id: uuid(), sort_order: 0 }),
  tags: () => ({ id: uuid() }),
  recipes: () => ({ id: uuid(), created_at: now(), steps: [], created_by: USER.id }),
  recipe_ingredients: () => ({ id: uuid(), sort_order: 0 }),
  recipe_ratings: () => ({ id: uuid(), note: null, modifications: [] }),
  cook_history: () => ({ id: uuid(), cooked_at: now(), cooked_by: USER.id }),
  prospects: () => ({ id: uuid(), status: 'uploaded', error: null, file_name: null, valid_from: null, valid_to: null, chunk_paths: [], chunks_total: 0, chunks_done: 0, offer_count: 0, validity: [], created_at: now(), updated_at: now() }),
  offers: () => ({ id: uuid(), brand: null, quantity: null, original_price: null, base_price: null, condition: null, valid_from: null, valid_to: null, page: 1 }),
  notes: () => ({ id: uuid(), title: '', preview: '', pinned: false, content: { type: 'doc', content: [{ type: 'paragraph' }] }, updated_by: USER.id, updated_at: now(), created_at: now() }),
}
const pk = { rooms: ['household_id'], taste_profile: ['household_id'], suggestion_cache: ['household_id'], suggestion_feedback: ['household_id', 'name'], recipe_tags: ['recipe_id', 'tag_id'], recipe_ratings: ['recipe_id', 'user_id'], tags: ['household_id', 'name'] }

function matches(row, params) {
  for (const [k, v] of params) {
    if (['select', 'order', 'on_conflict', 'columns', 'limit'].includes(k)) continue
    if (v.startsWith('eq.') && String(row[k]) !== v.slice(3)) return false
    if (v.startsWith('in.(')) {
      const list = v.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''))
      if (!list.includes(String(row[k]))) return false
    }
  }
  return true
}
function withRelations(table, row) {
  if (table !== 'recipes') return row
  const by = (t) => db[t].filter((r) => r.recipe_id === row.id)
  return { ...row, recipe_ingredients: by('recipe_ingredients'), recipe_tags: by('recipe_tags'), recipe_ratings: by('recipe_ratings'), cook_history: by('cook_history') }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*')
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS')
  res.setHeader('Access-Control-Expose-Headers', '*')
  if (req.method === 'OPTIONS') return res.writeHead(204).end()
  const chunks = []
  for await (const c of req) chunks.push(c)
  const raw = Buffer.concat(chunks)
  const body = (() => { try { return JSON.parse(raw.toString()) } catch { return null } })()
  const url = new URL(req.url, 'http://x')
  const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)) }
  const p = url.pathname

  if (p === '/auth/v1/token') {
    if (body?.password !== 'testpass') return send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
    const exp = Math.floor(Date.now() / 1000) + 3600
    return send(200, { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: USER.id, exp, role: 'authenticated' })}.sig`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: USER })
  }
  if (p === '/auth/v1/user') return send(200, USER)
  if (p === '/auth/v1/logout') return send(204)

  if (p === '/rest/v1/rpc/create_household') {
    const id = uuid()
    db.households.push({ id, name: body.household_name, invite_code: 'abc123def456', max_members: 2 })
    db.household_members.push({ household_id: id, user_id: USER.id, display_name: body.member_name, joined_at: now() })
    ;['Abendessen', 'Mittagessen', 'Frühstück', 'Backen', 'Snacks', 'Desserts', 'Getränke'].forEach((name, i) => db.categories.push({ id: uuid(), household_id: id, name, sort_order: i + 1 }))
    return send(200, id)
  }
  if (p === '/__seed_other') {
    // Zweite Person simulieren
    const h = db.households[0]
    db.household_members.push({ household_id: h.id, user_id: OTHER, display_name: 'Zweite Person', joined_at: now() })
    db.shopping_items.push({ ...defaults.shopping_items(), household_id: h.id, name: 'Haferflocken', category: 'Trockenwaren', created_by: OTHER })
    return send(200, {})
  }

  // Hochgeladene Dateien merken und ueber den signierten Link wieder ausliefern, damit Bilder im Browser-Test sichtbar sind.
  globalThis.files ??= new Map()
  if (p.startsWith('/storage/v1/object/sign/')) {
    const key = p.replace('/storage/v1/object/sign/', '')
    if (req.method === 'GET' && globalThis.files.has(key)) {
      const file = globalThis.files.get(key)
      res.writeHead(200, { 'content-type': file.type })
      return res.end(file.data)
    }
    return send(200, { signedURL: `/object/sign/${key}?token=t` })
  }
  if (p.startsWith('/storage/v1/object/list/')) {
    const bucket = p.replace('/storage/v1/object/list/', '')
    const prefix = `${bucket}/${body?.prefix ?? ''}/`
    return send(200, [...globalThis.files.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k.slice(prefix.length), created_at: globalThis.files.get(k).at })))
  }
  if (p.startsWith('/storage/v1/object/')) {
    if (req.method === 'DELETE') {
      const bucket = p.replace('/storage/v1/object/', '')
      for (const name of body?.prefixes ?? []) globalThis.files.delete(`${bucket}/${name}`)
      globalThis.lastDelete = body?.prefixes ?? []
      return send(200, [])
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      let data = raw
      let type = req.headers['content-type'] ?? 'application/octet-stream'
      const boundary = /boundary=(.+)$/.exec(type)?.[1]
      if (boundary) {
        // supabase-js schickt Blobs als multipart/form-data: den Dateiteil herausschneiden.
        // Der Teil mit eigenem Content-Type ist die Datei, davor steht z. B. cacheControl.
        const text = raw.toString('latin1')
        const fileHeader = text.search(/\r\ncontent-type: /i)
        const start = text.indexOf('\r\n\r\n', fileHeader) + 4
        const end = text.indexOf(`\r\n--${boundary}`, start)
        type = /content-type: ([^\r\n]+)/i.exec(text.slice(fileHeader, start))?.[1] ?? 'application/octet-stream'
        data = raw.subarray(start, end)
      }
      globalThis.files.set(p.replace('/storage/v1/object/', ''), { data, type, at: now() })
    }
    return send(200, { Id: uuid(), Key: p.replace('/storage/v1/object/', '') })
  }

  if (p === '/functions/v1/import-recipe' && (body?.action === 'suggest' || body?.action === 'leftovers')) {
    await new Promise((r) => setTimeout(r, 300))
    globalThis.lastAction = body
    const mk = (n) => ({ name: n, description: n + ' ist lecker.', why: 'Passt zu euren Curry-Rezepten.', main_ingredients: ['Linsen', 'Kokosmilch'], adaptation: 'geht auch ohne Tomaten' })
    const list = body.action === 'suggest' ? [mk('Dal Makhani'), mk('Paneer Butter Masala')] : [mk('Resteomelett')]
    if (body.action === 'suggest') { const h = db.households[0].id; db.suggestion_cache = [{ household_id: h, suggestions: list, created_at: now() }] }
    return send(200, { suggestions: list })
  }
  if (p === '/functions/v1/import-recipe' && body?.action === 'calendar') {
    // Zweiter Abruf liefert einen geaenderten Kalender: Zahnarzt verschoben, Urlaub geloescht.
    globalThis.calendarCalls = (globalThis.calendarCalls ?? 0) + 1
    if (!db.calendar_sources.some((s) => s.id === body.source_id)) return send(404, { error: 'Diesen Kalender-Link gibt es nicht mehr.' })
    const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Testkalender\r\nBEGIN:VEVENT\r\nUID:sport@test\r\nDTSTART;TZID=Europe/Berlin:20261203T180000\r\nDTEND;TZID=Europe/Berlin:20261203T193000\r\nRRULE:FREQ=WEEKLY;BYDAY=TH\r\nSUMMARY:Sport\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:zahnarzt@test\r\nDTSTART;TZID=Europe/Berlin:20261221T093000\r\nDTEND;TZID=Europe/Berlin:20261221T101500\r\nSUMMARY:Zahnarzt\r\nLOCATION:Praxis am Markt\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:urlaub@test\r\nDTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20270102\r\nSUMMARY:Urlaub\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
    return send(200, { ics: globalThis.calendarCalls < 3 ? ics : ics.replace('20261221T093000', '20261221T110000').replace('20261221T101500', '20261221T114500').replace(/BEGIN:VEVENT\r\nUID:urlaub[\s\S]*?END:VEVENT\r\n/, '') })
  }
  if (p === '/functions/v1/import-recipe' && body?.action === 'prospect') {
    const pr = db.prospects.find((x) => x.id === body.prospect_id)
    if (!pr) return send(404, { error: 'Diesen Prospekt gibt es nicht.' })
    globalThis.lastAction = { action: 'prospect', chunks: pr.chunk_paths }
    const mk = (name, price, extra = {}) => ({ ...defaults.offers(), household_id: pr.household_id, prospect_id: pr.id, store: pr.store, name, price, ...extra })
    db.offers = db.offers.filter((o) => o.prospect_id !== pr.id).concat([
      mk('Hackfleisch gemischt', 3.99, { quantity: '500 g', original_price: 5.49, base_price: '1 kg = 7,98 €' }),
      mk('Rispentomaten', 0.99, { quantity: '500 g' }),
      mk('Tomaten', 1.29, { quantity: '1 kg', condition: 'mit App' }),
      mk('Spaghetti', 0.79, { brand: 'Barilla', quantity: '500 g' }),
    ])
    Object.assign(pr, { status: 'ready', chunks_done: pr.chunks_total, offer_count: 4, chunk_paths: [], valid_from: pr.valid_from ?? '2026-11-23', valid_to: pr.valid_to ?? '2026-11-28' })
    return send(202, { started: true })
  }
  if (p === '/__files') return send(200, { files: [...(globalThis.files?.keys() ?? [])], lastDelete: globalThis.lastDelete ?? null })
  if (p === '/functions/v1/import-recipe' && body?.action === 'images') {
    globalThis.imageCalls = (globalThis.imageCalls ?? 0) + 1
    // Testbild als data-URL, damit der Browser-Test ohne Internet etwas anzeigt.
    const svg = (text) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#c96a3b"/><text x="400" y="240" font-size="48" text-anchor="middle" fill="#fff" font-family="sans-serif">${text}</text></svg>`)
    return send(200, { enabled: true, images: (body.names ?? []).map((name) => ({ name, image: name.includes('Paneer') ? null : { url: svg(name), credit: 'kochblog.example', provider: 'Brave Bildersuche', page: 'https://kochblog.example/', license: null } })) })
  }
  if (p === '/__image_calls') return send(200, { calls: globalThis.imageCalls ?? 0 })
  if (p === '/__last_action') return send(200, globalThis.lastAction ?? null)
  if (p === '/functions/v1/import-recipe' && body?.action === 'screenshots') {
    await new Promise((r) => setTimeout(r, 300))
    globalThis.lastEdit = { shots: body.screenshots.map((x) => [x.type, x.data.length]) }
    if (body.screenshots.length === 3) return send(422, { error: 'Auf den Bildern wurde kein Rezept erkannt.' })
    const cat = db.categories.find((c) => c.name === 'Backen')
    return send(200, { draft: { title: 'Bananenbrot', description: null, servings: 8, total_minutes: 60, category_id: cat.id, tags: ['süß'],
      ingredients: body.screenshots.length === 2 ? [] : [{ name: 'Mehl', quantity: '2', unit: 'cups', metric: '≈ 240 g' }, { name: 'Butter', quantity: '8', unit: 'oz', metric: '≈ 225 g' }, { name: 'Bananen', quantity: '3', unit: null, metric: null }], steps: ['Backen.'], source_url: null, image_path: null } })
  }
  if (p === '/__last_edit') return send(200, globalThis.lastEdit ?? null)
  if (p === '/functions/v1/import-recipe') {
    await new Promise((r) => setTimeout(r, 400))
    if (body?.recipe_id) {
      globalThis.lastEdit = { instruction: body.instruction, shots: (body.screenshots ?? []).map((s) => [s.type, s.data.length]) }
      if (String(body.instruction).includes('fehler')) return send(429, { error: 'Das Tageslimit für KI-Aufrufe ist erreicht. Morgen geht es weiter.' })
      const old = db.recipes.find((r) => r.id === body.recipe_id)
      return send(200, { draft: {
        title: 'Tikka Masala mit Halloumi', description: old.description, servings: old.servings, total_minutes: 25, category_id: old.category_id,
        tags: ['schnell'], ingredients: [{ name: 'Halloumi', quantity: '400', unit: 'g' }, { name: 'Tomaten', quantity: '3', unit: null }],
        steps: ['Halloumi anbraten.', 'Soße zubereiten.'], source_url: old.source_url, image_path: old.image_path,
      } })
    }
    if (String(body?.url).includes('fehler')) return send(422, { error: 'Diese Seite lässt sich nicht automatisch auslesen.' })
    const leer = String(body?.url).includes('leer')
    const cat = db.categories.find((c) => c.name === 'Abendessen')
    return send(200, { draft: {
      title: 'Cremige Tomatenpasta', description: 'Schnelle Pasta für den Feierabend.', servings: 2, total_minutes: 20,
      category_id: cat?.id ?? null, tags: ['schnell', 'vegetarisch'],
      ingredients: leer ? [] : [{ name: 'Nudeln', quantity: '200', unit: 'g' }, { name: 'Tomaten', quantity: '3', unit: null }],
      steps: leer ? [] : ['Nudeln kochen.', 'Soße zubereiten.'],
      source_url: body.url, image_path: `${db.households[0]?.id}/import-x.jpg`,
    } })
  }
  const m = /^\/rest\/v1\/(\w+)$/.exec(p)
  if (!m || !db[m[1]]) return send(404, { message: 'not found: ' + p })
  const table = m[1]
  const rows = db[table]
  const params = [...url.searchParams.entries()]
  const single = (req.headers.accept ?? '').includes('vnd.pgrst.object')
  const wantRep = (req.headers.prefer ?? '').includes('return=representation')

  if (req.method === 'GET') {
    let out = rows.filter((r) => matches(r, params)).map((r) => withRelations(table, r))
    const order = url.searchParams.get('order')
    if (order) {
      const [col, dir] = order.split('.')
      out = [...out].sort((a, b) => String(a[col]).localeCompare(String(b[col]), undefined, { numeric: true }) * (dir === 'desc' ? -1 : 1))
    }
    if (single) return out[0] ? send(200, out[0]) : send(406, { code: 'PGRST116', message: 'no rows' })
    return send(200, out)
  }
  if (req.method === 'POST') {
    const list = Array.isArray(body) ? body : [body]
    const merge = (req.headers.prefer ?? '').includes('merge-duplicates')
    const ignore = (req.headers.prefer ?? '').includes('ignore-duplicates')
    const created = []
    for (const r of list) {
      const keys = pk[table] ?? ['id']
      const existing = rows.find((o) => keys.every((k) => r[k] !== undefined && o[k] === r[k]))
      if (existing) {
        if (ignore) continue
        if (merge) { Object.assign(existing, r); created.push(existing); continue }
        return send(409, { code: '23505', message: 'duplicate' })
      }
      const row = { ...(defaults[table]?.() ?? {}), ...r }
      if (table === 'recipe_ratings' && !row.user_id) row.user_id = USER.id
      rows.push(row)
      created.push(row)
    }
    if (!wantRep) return send(201)
    return send(201, single ? created[0] : created)
  }
  if (req.method === 'PATCH') {
    for (const r of rows.filter((x) => matches(x, params))) {
      Object.assign(r, body)
      if (table === 'notes' && ('content' in body)) { r.updated_at = now(); r.updated_by = USER.id }
    }
    return send(204)
  }
  if (req.method === 'DELETE') {
    db[table] = rows.filter((r) => !matches(r, params))
    if (table === 'calendar_sources') db.calendar_events = db.calendar_events.filter((r) => !r.source_id || db.calendar_sources.some((x) => x.id === r.source_id))
    if (table === 'room_versions') db.room_items = db.room_items.filter((r) => db.room_versions.some((x) => x.id === r.version_id))
    if (table === 'recipes') for (const t of ['recipe_ingredients', 'recipe_tags', 'recipe_ratings', 'cook_history']) db[t] = db[t].filter((r) => db.recipes.some((x) => x.id === r.recipe_id))
    return send(204)
  }
  send(405, {})
})
server.listen(54399, () => console.log('mock on 54399'))

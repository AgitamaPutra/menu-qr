const indexKey = 'menus/index.json'
const maxBytes = 25 * 1024 * 1024
const original = { id: 'original', name: 'Menu Aneka 2027.pdf', size: 12121993, created: null }
const initial = () => ({ active: original.id, versions: [original], revision: 'initial' })
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
}
const apiHeaders = {
  ...headers,
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
}
const json = (obj, status = 200) => Response.json(obj, { status, headers: apiHeaders })
const error = (message, status) => json({ error: message }, status)
const key = (id) => 'menus/files/' + id + '.pdf'

async function state(bucket) {
  const object = await bucket.get(indexKey)
  if (!object) return { data: initial() }
  return { data: await object.json(), etag: object.etag }
}

function settings(env) {
  const url = env.SUPABASE_URL?.replace(/\/$/, '')
  const publishable = env.SUPABASE_PUBLISHABLE_KEY
  if (
    !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) ||
    !/^sb_publishable_[\w-]+$/.test(publishable) ||
    !env.MENUS
  )
    return null
  return { url, publishable }
}

async function authorize(req, config) {
  const authorization = req.headers.get('Authorization')
  if (!/^Bearer [\w.-]+$/.test(authorization)) return error('Silakan masuk kembali.', 401)
  const options = {
    headers: { Authorization: authorization, apikey: config.publishable },
    redirect: 'manual',
  }
  const user = await fetch(config.url + '/auth/v1/user', options)
  if (!user.ok)
    return user.status >= 500
      ? error('Supabase tidak tersedia.', 503)
      : error('Sesi berakhir. Silakan masuk lagi.', 401)
  const { id } = await user.json()
  if (!id) return error('Sesi tidak valid.', 401)
  const admins = await fetch(
    config.url + '/rest/v1/menu_admins?select=user_id&user_id=eq.' + encodeURIComponent(id),
    options,
  )
  if (!admins.ok)
    return error(
      'Daftar admin tidak tersedia. Periksa konfigurasi Supabase dan jalankan setup.sql.',
      503,
    )
  if (!(await admins.json()).some((row) => row.user_id === id))
    return error('Akun ini belum terdaftar sebagai admin menu.', 403)
  return null
}

async function servePdf(req, env, version) {
  const h = new Headers({
    ...headers,
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'inline; filename="menu.pdf"',
    'Content-Security-Policy': "frame-ancestors 'self'",
    'X-Frame-Options': 'SAMEORIGIN',
  })
  let stream, size
  if (version === original.id) {
    const res = await env.ASSETS.fetch(
      new Request(new URL('/original.pdf', req.url), { method: req.method }),
    )
    if (!res.ok || !res.headers.get('content-type')?.includes('application/pdf'))
      return error('PDF awal tidak ditemukan.', 503)
    stream = res.body
    size = res.headers.get('content-length')
  } else {
    const obj =
      req.method === 'HEAD' ? await env.MENUS.head(key(version)) : await env.MENUS.get(key(version))
    if (!obj) return error('PDF tidak ditemukan.', 404)
    stream = obj.body
    size = obj.size
  }
  if (size) h.set('Content-Length', String(size))
  return new Response(req.method === 'HEAD' ? null : stream, { headers: h })
}

async function update(req, bucket, current, action) {
  const { data, etag } = current
  const conflict = () => error('Menu telah berubah. Muat ulang untuk melihat versi terbaru.', 409)
  if (req.headers.get('X-Revision') !== data.revision) return conflict()
  let added, removed
  if (action === 'publish') {
    const n = Number(req.headers.get('Content-Length'))
    if (!Number.isInteger(n) || n < 12 || n > maxBytes)
      return error('Ukuran PDF harus antara 12 byte dan 25 MiB.', 413)
    if (req.headers.get('Content-Type') !== 'application/pdf') return error('Pilih file PDF.', 415)
    let name
    try {
      name = decodeURIComponent(req.headers.get('X-Filename') || '').trim()
    } catch {}
    if (
      !name || name.length > 180 || !/\.pdf$/i.test(name) ||
      /[\x00-\x1F\x7f-\x9f/\\\u202a-\u202e\u2066-\u2069]/.test(name)
    )
      return error('Nama PDF tidak valid atau terlalu panjang.', 400)
    const id = crypto.randomUUID()
    // Stream straight to a private, unpublished key. Read only the PDF envelope back.
    const stored = await bucket.put(key(id), req.body, {
      httpMetadata: { contentType: 'application/pdf' },
    })
    const [start, end] = await Promise.all([
      bucket.get(key(id), { range: { offset: 0, length: 8 } }).then((part) => part.text()),
      bucket.get(key(id), { range: { suffix: Math.min(n, 1024) } }).then((part) => part.text()),
    ])
    // A bounded structural check, not a full PDF parser or malware scanner.
    const trailer = /startxref\s+(\d{1,10})\s+%%EOF\s*$/.exec(end)
    if (
      stored.size !== n || !/^%PDF-(?:1\.[0-7]|2\.0)$/.test(start) ||
      !trailer || Number(trailer[1]) < 8 || Number(trailer[1]) >= n
    ) {
      await bucket.delete(key(id))
      return error('File PDF tidak valid atau belum lengkap.', 422)
    }
    added = id
    data.versions.unshift({ id, name, size: n, created: new Date().toISOString() })
    data.active = id
  } else {
    const id = req.headers.get('X-Version')
    if (!data.versions.some((item) => item.id === id)) return error('Versi tidak ditemukan.', 404)
    if (action === 'delete') {
      if (id === data.active) return error('Menu aktif tidak bisa dihapus.', 409)
      data.versions = data.versions.filter((item) => item.id !== id)
      removed = id
    } else {
      if (id !== original.id && !(await bucket.head(key(id))))
        return error('File versi ini tidak tersedia.', 404)
      data.active = id
    }
  }
  data.revision = crypto.randomUUID()
  if (!removed) data.published = new Date().toISOString()
  // A restore and a delete of the same revision cannot both win.
  const result = await bucket.put(indexKey, JSON.stringify(data), {
    onlyIf: etag ? { etagMatches: etag } : new Headers({ 'If-None-Match': '*' }),
    httpMetadata: { contentType: 'application/json' },
  })
  if (!result) {
    if (added) await bucket.delete(key(added))
    return conflict()
  }
  // Only remove the object after the index no longer allows restoring it.
  if (removed && removed !== original.id) {
    try {
      await bucket.delete(key(removed))
    } catch {
      return json({
        ...data,
        warning: 'Versi sudah dihapus dari riwayat, tetapi file di R2 belum berhasil dihapus.',
      })
    }
  }
  return json(data)
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname
    const read = req.method === 'GET' || req.method === 'HEAD'
    try {
      if (path === '/')
        return new Response(null, { status: 302, headers: { Location: '/menu.pdf', ...headers } })
      if (path === '/original.pdf') {
        if (!read) return error('Metode tidak didukung.', 405)
        const { data } = env.MENUS ? await state(env.MENUS) : { data: initial() }
        if (data.active !== original.id)
          return error('Versi tidak ditemukan.', 404)
        return await servePdf(req, env, original.id)
      }
      if (path === '/menu.pdf' && read) {
        const { data } = env.MENUS ? await state(env.MENUS) : { data: initial() }
        return servePdf(req, env, data.active).catch(() =>
          error('Menu sedang tidak tersedia.', 503),
        )
      }
      if (!path.startsWith('/api/')) return env.ASSETS.fetch(req)
      // Browser requests must come from this dashboard. Always verify the token separately.
      const origin = req.headers.get('Origin')
      const site = req.headers.get('Sec-Fetch-Site')
      if ((origin && origin !== new URL(req.url).origin) || (site && site !== 'same-origin' && site !== 'none'))
        return error('Gunakan dashboard di situs ini.', 403)
      const file = path.startsWith('/api/file/')
      const change = ['/api/publish', '/api/restore', '/api/delete'].includes(path)
      if (!file && !change && path !== '/api/menu' && path !== '/api/config')
        return error('Permintaan tidak dikenal.', 404)
      if (change ? req.method !== 'POST' : !read) return error('Metode tidak didukung.', 405)
      const config = settings(env)
      if (!config)
        return error(
          'Hubungkan bucket MENUS, SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di Cloudflare Pages.',
          503,
        )
      if (path === '/api/config') return json(config)
      const denied = await authorize(req, config)
      if (denied) return denied
      const current = await state(env.MENUS)
      if (path === '/api/menu') return json(current.data)
      if (file) {
        const id = path.slice('/api/file/'.length)
        if (!current.data.versions.some((v) => v.id === id))
          return error('Versi tidak dikenal.', 404)
        return await servePdf(req, env, id)
      }
      return await update(req, env.MENUS, current, path.slice(5))
    } catch (err) {
      console.error(err.name)
      return error(
        'Layanan tidak dapat dihubungi. Periksa koneksi lalu muat ulang untuk memastikan status menu.',
        503,
      )
    }
  },
}

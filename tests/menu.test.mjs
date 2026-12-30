import { test, after } from 'node:test'
import { strict as assert } from 'node:assert'
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'

const env = {
  SUPABASE_URL: 'https://mock.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: 'server/worker.mjs',
    compatibilityDate: '2026-01-01',
    bindings: env,
    r2Buckets: ['MENUS'],
    serviceBindings: {
      ASSETS: async () =>
        new Response('original', { headers: { 'content-type': 'application/pdf' } }),
    },
    outboundService: async (request) => {
      const token = request.headers.get('Authorization')
      if (!['Bearer admin', 'Bearer viewer'].includes(token))
        return new Response(null, { status: 401 })
      if (request.url.endsWith('/auth/v1/user')) return Response.json({ id: 'test' })
      if (request.url.includes('/rest/v1/menu_admins?'))
        return Response.json(token === 'Bearer admin' ? [{ user_id: 'test' }] : [])
      return new Response(null, { status: 404 })
    },
  }),
)
after(() => mf.dispose())
const fetchPage = (route, options = {}) => mf.dispatchFetch('https://example.org' + route, options)
const fixture = (text) => `%PDF-1.7\n${text}\nxref\nstartxref\n${10 + text.length}\n%%EOF\n`
const pdf = fixture('example')
const upload = (body, revision = 'initial', token = 'admin', extraHeaders = {}) =>
  fetchPage('/api/publish', {
    method: 'POST',
    body,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/pdf',
      'X-Filename': 'menu.pdf',
      'X-Revision': revision,
      ...extraHeaders,
    },
  })
const guest = async () => (await fetchPage('/menu.pdf')).text()

test('public PDF works, anonymous and non-admin updates fail', async () => {
  assert.equal(await guest(), 'original')
  assert.equal((await fetchPage('/api/menu')).status, 401)
  assert.equal((await fetchPage('/api/file/original')).status, 401)
  assert.equal((await upload(pdf, 'initial', 'unknown')).status, 401)
  assert.equal((await upload(pdf, 'initial', 'viewer')).status, 403)
  assert.equal(await guest(), 'original')
})
test('reject incomplete PDFs without changing the live menu', async () => {
  assert.equal((await upload('%PDF-1.7\nincomplete')).status, 422)
  assert.equal((await upload('%PDF-1.7\nincomplete\n%%EOF')).status, 422)
  assert.equal((await upload(pdf + 'extra')).status, 422)
  assert.equal((await upload(pdf, 'initial', 'admin', { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await upload(pdf, 'initial', 'admin', { 'X-Filename': encodeURIComponent('old\u202emenu.pdf') })).status, 400)
  const r2 = await mf.getR2Bucket('MENUS')
  assert.equal((await r2.list()).objects.length, 0)
  assert.equal(await guest(), 'original')
})
test('only supported methods and same-origin browser requests reach admin operations', async () => {
  const headers = { Authorization: 'Bearer admin', Origin: 'https://example.org' }
  const res = await fetchPage('/api/menu', { headers })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Cross-Origin-Resource-Policy'), 'same-origin')
  assert.match(res.headers.get('Cache-Control'), /no-store/)
  assert.equal((await fetchPage('/api/restore', { headers })).status, 405)
  assert.equal((await fetchPage('/api/menu', { headers, method: 'POST' })).status, 405)
  assert.equal((await upload(pdf, 'initial', 'admin', { Origin: 'https://other.example' })).status, 403)
  assert.equal((await upload(pdf, 'initial', 'admin', { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal(await guest(), 'original')
})
test('a stale publish is rejected, restoration keeps the public URL and history', async () => {
  const updates = await Promise.all([upload(pdf), upload(pdf)])
  assert.deepEqual(updates.map((r) => r.status).sort(), [200, 409])
  const result = await updates.find((r) => r.ok).json()
  assert.equal(result.versions.length, 2)
  assert.equal(await guest(), pdf)
  assert.equal((await fetchPage('/original.pdf')).status, 404)
  assert.equal((await fetchPage('/api/file/original', { headers: { Authorization: 'Bearer viewer' } })).status, 403)
  assert.equal(await (await fetchPage('/api/file/original', { headers: { Authorization: 'Bearer admin' } })).text(), 'original')
  assert.equal((await upload(pdf)).status, 409)
  const headers = {
    Authorization: 'Bearer admin',
    'X-Revision': result.revision,
    'X-Version': 'original',
  }
  const restored = await fetchPage('/api/restore', { method: 'POST', headers })
  assert.equal(restored.status, 200)
  assert.equal(await guest(), 'original')
  assert.equal((await fetchPage('/original.pdf')).status, 200)
  assert.equal((await restored.json()).versions.length, 2)
  assert.equal(await (await fetchPage('/api/file/' + result.active, { headers })).text(), pdf)
})

const menuState = async () =>
  (await fetchPage('/api/menu', { headers: { Authorization: 'Bearer admin' } })).json()
const changeVersion = (action, id, revision, token = 'admin') =>
  fetchPage('/api/' + action, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'X-Version': id, 'X-Revision': revision },
  })

test('deletion requires admin access and can never delete the current version', async () => {
  const before = await menuState()
  assert.equal((await changeVersion('delete', before.active, before.revision)).status, 409)
  const published = await (await upload(pdf, before.revision)).json()
  const { active, revision } = published
  assert.equal((await changeVersion('delete', active, revision)).status, 409)
  assert.equal((await changeVersion('delete', before.active, revision, 'viewer')).status, 403)
  assert.equal((await changeVersion('delete', before.active, revision, 'unknown')).status, 401)
  assert.equal((await changeVersion('delete', 'missing', revision)).status, 404)
  assert.deepEqual(await menuState(), published)
  assert.equal(await guest(), pdf)
})

test('deleting an upload removes the object and preserves the current PDF and publication date', async () => {
  const before = await menuState()
  const uploaded = await (await upload(fixture('other'), before.revision)).json()
  const id = uploaded.active
  const restored = await (await changeVersion('restore', before.active, uploaded.revision)).json()
  const r2 = await mf.getR2Bucket('MENUS')
  assert.ok(await r2.head('menus/files/' + id + '.pdf'))
  const result = await changeVersion('delete', id, restored.revision)
  assert.equal(result.status, 200)
  const after = await result.json()
  assert.equal(after.published, restored.published)
  assert.equal(after.active, restored.active)
  assert.notEqual(after.revision, restored.revision)
  assert.deepEqual(after.versions, before.versions)
  assert.equal(await r2.head('menus/files/' + id + '.pdf'), null)
  assert.equal((await changeVersion('restore', id, after.revision)).status, 404)
  assert.equal(
    (await fetchPage('/api/file/' + id, { headers: { Authorization: 'Bearer admin' } })).status,
    404,
  )
  assert.equal(await guest(), pdf)
})

test('a stale tab cannot delete a restored version, including the bundled PDF', async () => {
  const before = await menuState()
  const restored = await (await changeVersion('restore', 'original', before.revision)).json()
  assert.equal((await changeVersion('delete', 'original', before.revision)).status, 409)
  assert.equal((await changeVersion('delete', 'original', restored.revision)).status, 409)
  assert.equal(await guest(), 'original')
  const live = await (await changeVersion('restore', before.active, restored.revision)).json()
  const res = await changeVersion('delete', 'original', live.revision)
  assert.equal(res.status, 200)
  assert.equal(
    (await res.json()).versions.some((v) => v.id === 'original'),
    false,
  )
  assert.equal((await fetchPage('/original.pdf')).status, 404)
  assert.equal(await guest(), pdf)
})

test('concurrent deletion and restore leave the winning active PDF readable', async () => {
  const before = await menuState()
  const published = await (await upload(fixture('latest'), before.revision)).json()
  const [del, restore] = await Promise.all(
    ['delete', 'restore'].map((op) => changeVersion(op, before.active, published.revision)),
  )
  assert.equal([del, restore].filter((r) => r.ok).length, 1)
  const live = await menuState()
  assert.equal(live.active, del.ok ? published.active : before.active)
  assert.equal(await guest(), del.ok ? fixture('latest') : pdf)
})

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
const pdf = '%PDF-1.7\nexample\n%%EOF'
const upload = (body, revision = 'initial', token = 'admin') =>
  fetchPage('/api/publish', {
    method: 'POST',
    body,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/pdf',
      'X-Filename': 'menu.pdf',
      'X-Revision': revision,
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
  assert.equal(await guest(), 'original')
})
test('a stale publish is rejected, restoration keeps the public URL and history', async () => {
  const updates = await Promise.all([upload(pdf), upload(pdf)])
  assert.deepEqual(updates.map((r) => r.status).sort(), [200, 409])
  const result = await updates.find((r) => r.ok).json()
  assert.equal(result.versions.length, 2)
  assert.equal(await guest(), pdf)
  assert.equal((await upload(pdf)).status, 409)
  const headers = {
    Authorization: 'Bearer admin',
    'X-Revision': result.revision,
    'X-Version': 'original',
  }
  const restored = await fetchPage('/api/restore', { method: 'POST', headers })
  assert.equal(restored.status, 200)
  assert.equal(await guest(), 'original')
  assert.equal((await restored.json()).versions.length, 2)
  assert.equal(await (await fetchPage('/api/file/' + result.active, { headers })).text(), pdf)
})

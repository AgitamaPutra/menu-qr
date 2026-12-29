const fs = require('node:fs')
const { crc32, deflateSync } = require('node:zlib')
const QRCode = require('./QRCode')
const level = require('./QRCode/QRErrorCorrectLevel')

// CF_PAGES_URL can include a temporary preview hash. Keep only the project host.
const cfHost = process.env.CF_PAGES_URL && new URL(process.env.CF_PAGES_URL).hostname
const production = cfHost?.endsWith('.pages.dev') ? cfHost.split('.').slice(-3).join('.') : cfHost
const vercel = Boolean(process.env.VERCEL_PROJECT_PRODUCTION_URL && !cfHost)
const domain = process.env.MENU_DOMAIN || production || process.env.VERCEL_PROJECT_PRODUCTION_URL
if (!domain && process.env.CF_PAGES)
  throw new Error('Isi MENU_DOMAIN dengan domain produksi Cloudflare.')
if (domain && !/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(domain))
  throw new Error('MENU_DOMAIN harus berupa domain tanpa https:// atau jalur.')
const url = new URL(domain ? 'https://' + domain : 'http://localhost:8788')
const target = new URL('/menu.pdf', url).href
const qr = new QRCode(0, level.Q)
qr.addData(target)
qr.make()

// Keep four blank modules on all edges, including in the print version.
const size = qr.getModuleCount() + 8
const matrix = Array.from({ length: size }, (_, y) =>
  Array.from({ length: size }, (_, x) => !!qr.modules[y - 4]?.[x - 4]),
)
const path = matrix
  .map((row, y) => row.map((dark, x) => (dark ? 'M' + x + ' ' + y + 'h1v1h-1z' : '')).join(''))
  .join('')
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 ' +
  size +
  ' ' +
  size +
  '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="' +
  path +
  '" fill="black"/></svg>'

// Grayscale PNG with a whole number of pixels per module.
function integer(n) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(n)
  return buffer
}
function chunk(name, bytes) {
  const body = Buffer.concat([Buffer.from(name), bytes])
  return Buffer.concat([integer(bytes.length), body, integer(crc32(body))])
}
const scale = Math.ceil(1200 / size)
const width = size * scale
const pixels = Buffer.alloc((width + 1) * width)
matrix.forEach((row, y) => {
  const line = Buffer.alloc(width + 1)
  row.forEach((dark, x) => {
    if (!dark) line.fill(255, x * scale + 1, (x + 1) * scale + 1)
  })
  for (let i = 0; i < scale; i++) line.copy(pixels, (y * scale + i) * (width + 1))
})
const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  chunk('IHDR', Buffer.concat([integer(width), integer(width), Buffer.from([8, 0, 0, 0, 0])])),
  chunk('IDAT', deflateSync(pixels, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
])

fs.rmSync('dist', { recursive: true, force: true })
fs.mkdirSync('dist', { recursive: true })
fs.cpSync('assets', 'dist/assets', { recursive: true })
if (vercel) {
  // Keep the old static build separate from Cloudflare's private administration endpoints.
  fs.copyFileSync('menu.pdf', 'dist/menu.pdf')
} else {
  fs.copyFileSync('menu.pdf', 'dist/original.pdf')
  for (const file of ['admin.css', 'admin.html', '_headers', '_routes.json', '404.html']) {
    fs.copyFileSync('web/' + file, 'dist/' + file)
  }
  fs.copyFileSync('server/worker.mjs', 'dist/_worker.js')
  require('esbuild').buildSync({
    entryPoints: ['web/admin.js'],
    outfile: 'dist/admin.js',
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    external: ['/pdf.min.mjs'],
    define: { MENU_URL: JSON.stringify(target) },
  })
  const pdf = 'node_modules/pdfjs-dist/'
  for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs', 'pdf.renderer.min.mjs']) {
    fs.copyFileSync(pdf + 'legacy/build/' + name, 'dist/' + name)
  }
  for (const dir of ['standard_fonts', 'wasm', 'cmaps'])
    fs.cpSync(pdf + dir, 'dist/' + dir, { recursive: true })
  fs.copyFileSync(pdf + 'LICENSE', 'dist/pdfjs-license.txt')
}
fs.writeFileSync('dist/qr.png', png)
fs.writeFileSync('dist/qr.svg', svg)
fs.writeFileSync(
  'dist/qr.html',
  fs.readFileSync('qr.html', 'utf8').replaceAll('{{MENU_URL}}', target),
)
console.log('Tujuan QR menu:', target)

import { createClient } from '@supabase/supabase-js'
import { setupTour } from './tour.js'

const $ = (id) => document.getElementById(id)
const canvas = document.querySelector('canvas')
const modal = $('preview')
const deletion = $('deletion')
const tour = setupTour(MENU_URL)
let client,
  state,
  selected,
  doc,
  task,
  page,
  saving = false,
  sessionGeneration = 0,
  previewId = 0,
  coverId = 0
const size = (value) =>
  value < 1048576
    ? Math.ceil(value / 1024) + ' KiB'
    : (value / 1048576).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' MiB'
const date = (value) =>
  value
    ? new Date(value).toLocaleString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Makassar',
      }) + ' WITA'
    : 'Versi awal'
const send = (text, ok = false) => {
  $('notice').textContent = text
  $('notice').className = ok ? 'ok' : ''
}
const pdfLib = async () => {
  const lib = await import('/pdf.min.mjs')
  lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  return lib
}
async function pdf(bytes) {
  const lib = await pdfLib()
  return lib.getDocument({
    data: bytes,
    isEvalSupported: false,
    standardFontDataUrl: '/standard_fonts/',
    cMapUrl: '/cmaps/',
    cMapPacked: true,
    wasmUrl: '/wasm/',
    useWasm: false,
  })
}
async function draw(page, element, width) {
  const natural = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({
    scale: Math.min(width / natural.width, 2000 / natural.height),
  })
  element.width = Math.ceil(viewport.width)
  element.height = Math.ceil(viewport.height)
  await page.render({ canvasContext: element.getContext('2d'), viewport }).promise
}
function loggedOut(message = '') {
  sessionGeneration++
  $('dashboard').hidden = true
  $('login').hidden = false
  $('loginError').textContent = message
  $('password').value = ''
  $('file').value = ''
  $('versions').replaceChildren()
  $('cover').src = '/assets/aneka.png'
  $('confirmDelete').onclick = null
  for (const name of ['account', 'title', 'meta', 'filename', 'deleteInfo', 'notice'])
    $(name).textContent = ''
  state = null
  coverId++
  if (modal.open) modal.close()
  if (deletion.open) deletion.close()
  if (tour.open) tour.close()
}
async function api(route, options = {}) {
  const generation = sessionGeneration
  const checkSession = () => {
    if (generation !== sessionGeneration) throw Error('Sesi berakhir.')
  }
  const {
    data: { session },
  } = await client.auth.getSession()
  checkSession()
  if (!session) {
    loggedOut('Silakan masuk lagi.')
    throw Error('Sesi berakhir.')
  }
  const res = await fetch('/api/' + route, {
    ...options,
    cache: 'no-store',
    redirect: 'error',
    mode: 'same-origin',
    headers: { Authorization: 'Bearer ' + session.access_token, ...options.headers },
  })
  checkSession()
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    checkSession()
    const message = body.error || 'Permintaan gagal. Muat ulang dan coba lagi.'
    if (res.status === 401 || res.status === 403) {
      loggedOut(message)
      await client.auth.signOut({ scope: 'local' }).catch(() => {})
    }
    throw Error(message)
  }
  const data = route.startsWith('file/') ? await res.arrayBuffer() : await res.json()
  checkSession()
  return data
}
async function thumbnail(version) {
  const id = ++coverId
  $('cover').src = '/assets/aneka.png'
  let loader
  try {
    loader = await pdf(await (await fetch('/menu.pdf', { cache: 'no-store' })).arrayBuffer())
    const file = await loader.promise
    if (id !== coverId) return
    const thumb = document.createElement('canvas')
    await draw(await file.getPage(version === 'original' && file.numPages >= 3 ? 3 : 1), thumb, 500)
    if (id === coverId) $('cover').src = thumb.toDataURL('image/jpeg', 0.86)
  } catch {
    /* A failed thumbnail never blocks the menu. */
  } finally {
    await loader?.destroy()
  }
}
function node(tag, text, cls = '') {
  const el = document.createElement(tag)
  el.textContent = text
  el.className = cls
  return el
}
function display(data, refreshCover = true) {
  state = data
  const current = data.versions.find((v) => v.id === data.active)
  $('title').textContent = current.name
  $('meta').textContent = size(current.size) + ' · ' + date(data.published)
  $('link').replaceChildren(new URL(MENU_URL).host, document.createElement('wbr'), '/menu.pdf')
  $('versions').replaceChildren()
  for (const v of data.versions) {
    const row = node('li', ''),
      info = node('div', ''),
      buttons = node('div', '', 'actions')
    info.append(node('strong', v.name), node('p', size(v.size) + ' · ' + date(v.created)))
    row.append(info)
    const view = node('button', 'Pratinjau')
    view.onclick = () => openPreview({ version: v, mode: 'view' })
    buttons.append(view)
    if (v.id === data.active) row.append(node('span', 'Aktif', 'badge'))
    else {
      const restore = node('button', 'Pulihkan')
      restore.onclick = () => openPreview({ version: v, mode: 'restore' })
      const remove = node('button', 'Hapus', 'remove')
      remove.onclick = () => confirmRemoval(v, data.revision)
      buttons.append(restore, remove)
    }
    row.append(buttons)
    $('versions').append(row)
  }
  $('login').hidden = true
  $('dashboard').hidden = false
  if (refreshCover) thumbnail(current.id)
}
function confirmRemoval(version, revision) {
  if (saving || version.id === state.active) return
  send('')
  $('deleteInfo').textContent = [version.name, size(version.size), date(version.created)].join(
    ' · ',
  )
  $('deleteHint').textContent =
    version.id === 'original'
      ? 'Versi awal akan hilang dari riwayat. Salinan di repositori tetap ada. Menu aktif tidak berubah.'
      : 'PDF ini akan dihapus permanen dari penyimpanan dan tidak bisa dipulihkan. Menu aktif tidak berubah.'
  $('deleteError').textContent = ''
  $('confirmDelete').onclick = async () => {
    if (saving) return
    saving = true
    $('cancelDelete').disabled = $('confirmDelete').disabled = true
    $('confirmDelete').textContent = 'Menghapus…'
    $('deleteError').textContent = ''
    try {
      const data = await api('delete', {
        method: 'POST',
        headers: { 'X-Version': version.id, 'X-Revision': revision },
      })
      display(data, false)
      deletion.close()
      send(data.warning || 'Versi berhasil dihapus dari riwayat.', !data.warning)
      $('refresh').focus({ preventScroll: true })
    } catch (err) {
      $('deleteError').textContent = err.message
    } finally {
      saving = false
      $('cancelDelete').disabled = $('confirmDelete').disabled = false
      $('confirmDelete').textContent = 'Hapus versi'
    }
  }
  deletion.showModal()
}
$('cancelDelete').onclick = () => deletion.close()
deletion.oncancel = (e) => {
  if (saving) e.preventDefault()
}
async function load() {
  const generation = sessionGeneration
  const {
    data: { session },
  } = await client.auth.getSession()
  if (generation !== sessionGeneration) return
  if (!session) {
    loggedOut()
    return
  }
  const data = await api('menu')
  $('account').textContent = session.user.email
  display(data)
}
$('access').onsubmit = async (e) => {
  e.preventDefault()
  $('loginError').textContent = ''
  $('signIn').disabled = true
  $('signIn').textContent = 'Memeriksa akun…'
  try {
    const { error } = await client.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value,
    })
    $('password').value = ''
    if (error)
      throw Error(
        error.status === 400
          ? 'Email atau kata sandi salah.'
          : 'Login gagal. Periksa koneksi atau coba lagi nanti.',
      )
    send('')
    await load()
  } catch (err) {
    loggedOut(err.message)
  } finally {
    $('signIn').disabled = false
    $('signIn').textContent = 'Masuk'
  }
}
$('logout').onclick = async () => {
  $('signIn').disabled = true
  loggedOut()
  try {
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) throw error
  } catch {
    $('loginError').textContent = 'Sesi di tab ini ditutup. Supabase belum mengonfirmasi logout.'
  } finally {
    sessionStorage.removeItem('aneka-auth')
    $('signIn').disabled = false
  }
}
$('refresh').onclick = async () => {
  $('refresh').disabled = true
  try {
    await load()
    send('Daftar menu sudah diperbarui.', true)
  } catch (err) {
    send(err.message)
  } finally {
    $('refresh').disabled = false
  }
}
$('choose').onclick = () => $('file').click()
$('file').onchange = () => {
  const file = $('file').files[0]
  $('file').value = ''
  if (!file) return
  if (!/\.pdf$/i.test(file.name) || file.name.length > 180)
    return send('Pilih file .pdf dengan nama maksimal 180 karakter.')
  if (file.size > 25 * 1024 * 1024 || !file.size)
    return send('PDF harus berisi data dan berukuran maksimal 25 MiB.')
  openPreview({ file, mode: 'publish' })
}
function controls() {
  $('prev').disabled = !doc || page <= 1 || saving
  $('next').disabled = !doc || page >= doc.numPages || saving
  $('cancel').disabled = $('close').disabled = saving
  $('commit').disabled = !doc || saving
}
async function render(num, id = previewId) {
  $('prev').disabled = $('next').disabled = $('commit').disabled = true
  const p = await doc.getPage(num)
  if (id !== previewId) return
  const temp = document.createElement('canvas')
  await draw(p, temp, 1200)
  if (id !== previewId) return
  canvas.width = temp.width
  canvas.height = temp.height
  canvas.getContext('2d').drawImage(temp, 0, 0)
  page = num
  $('pageNo').textContent = page + ' dari ' + doc.numPages
  canvas.hidden = false
  $('loading').hidden = true
  controls()
}
function previewFailed(err) {
  doc = null
  controls()
  $('issue').textContent =
    err.name === 'PasswordException'
      ? 'PDF terkunci. Pilih file tanpa kata sandi.'
      : 'PDF tidak bisa dibaca. Periksa file dan koneksi Anda.'
  $('loading').hidden = true
  $('commit').hidden = true
  $('hint').textContent = ''
}
async function openPreview(choice) {
  const id = ++previewId
  selected = { ...choice, revision: state.revision }
  const { file, mode, version } = choice
  send('')
  const view = mode === 'view'
  $('issue').textContent = $('pageNo').textContent = ''
  $('modalTitle').textContent = view
    ? 'Pratinjau menu'
    : file
      ? 'Tinjau menu baru'
      : 'Pulihkan menu'
  $('filename').textContent = (file || version).name + ' · ' + size((file || version).size)
  $('hint').textContent = view
    ? ''
    : 'Setelah diterbitkan, tamu akan melihat versi ini melalui kode QR yang sama.'
  $('cancel').textContent = view ? 'Tutup' : 'Batal'
  $('commit').hidden = view
  $('commit').textContent = file ? 'Terbitkan menu' : 'Pulihkan versi ini'
  canvas.hidden = true
  $('loading').hidden = false
  controls()
  modal.showModal()
  try {
    const bytes = file ? await file.arrayBuffer() : await api('file/' + version.id)
    if (id !== previewId) return
    const loader = await pdf(bytes)
    if (id !== previewId) {
      await loader.destroy()
      return
    }
    task = loader
    const pdfDoc = await task.promise
    if (id !== previewId) return
    doc = pdfDoc
    await render(1, id)
  } catch (err) {
    if (id === previewId) previewFailed(err)
  }
}
$('prev').onclick = () => render(page - 1).catch(previewFailed)
$('next').onclick = () => render(page + 1).catch(previewFailed)
modal.oncancel = (e) => {
  if (saving) e.preventDefault()
}
$('cancel').onclick = $('close').onclick = () => modal.close()
modal.onclose = () => {
  previewId++
  task?.destroy().catch(() => {})
  selected = doc = task = null
  canvas.width = canvas.height = 0
}
$('commit').onclick = async () => {
  if (saving || !doc || selected.mode === 'view') return
  const { mode, revision, file, version } = selected
  saving = true
  controls()
  const label = $('commit').textContent
  $('commit').textContent = 'Menerbitkan…'
  $('issue').textContent = ''
  const headers = { 'X-Revision': revision }
  if (file) {
    headers['X-Filename'] = encodeURIComponent(file.name)
    headers['Content-Type'] = 'application/pdf'
  } else headers['X-Version'] = version.id
  try {
    const data = await api(mode, { method: 'POST', headers, body: file })
    display(data)
    modal.close()
    send('Menu berhasil diterbitkan. Kode QR tetap sama.', true)
  } catch (err) {
    $('issue').textContent = err.message
  } finally {
    saving = false
    $('commit').textContent = label
    controls()
  }
}
async function init() {
  const res = await fetch('/api/config', { cache: 'no-store', redirect: 'error', mode: 'same-origin' })
  const config = await res.json()
  if (!res.ok) throw Error(config.error)
  client = createClient(config.url, config.publishable, {
    auth: { storage: sessionStorage, storageKey: 'aneka-auth', detectSessionInUrl: false },
  })
  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && state) loggedOut('Sesi berakhir. Silakan masuk lagi.')
  })
  $('signIn').disabled = false
  await load()
}
init().catch((e) =>
  loggedOut(
    e instanceof TypeError || e instanceof SyntaxError
      ? 'Konfigurasi belum tersedia. Periksa koneksi dan pengaturan Cloudflare Pages.'
      : e.message,
  ),
)

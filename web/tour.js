export function setupTour(menuUrl) {
  const $ = (id) => document.getElementById(id)
  const dialog = $('tour')
  const panel = $('tourPanel')
  const spot = $('spotlight')
  const steps = [...dialog.querySelectorAll('.tourStep')]
  const next = $('tourNext')
  let index, startY

  $('localQR').hidden = new URL(menuUrl).hostname !== 'localhost'

  function position() {
    if (!dialog.open) return
    const target = document.querySelector(steps[index].dataset.target)
    const width = dialog.clientWidth
    const height = dialog.clientHeight
    const edge = 16
    const gap = 24
    const box = target.getBoundingClientRect()
    const w = panel.offsetWidth
    const h = panel.offsetHeight
    const left = box.left - gap - w
    const right = box.right + gap
    const beside = left >= edge || right + w <= width - edge
    const above = !beside && target.matches('.history, .qr')
    const space = Math.max(0, height - edge * 2 - (beside ? 0 : h + gap))
    // Show the beginning of a long history without covering the instructions.
    const visible = Math.min(box.height, space)
    const top = edge + (above ? h + gap : 0) + (space - visible) / 2
    window.scrollBy(0, box.top - top)
    const y = target.getBoundingClientRect().top
    const clamp = (value, max) => Math.max(edge, Math.min(value, max - edge))
    const panelX = beside ? (left >= edge ? left : right) : box.left + (box.width - w) / 2
    const panelY = beside ? y + (visible - h) / 2 : above ? y - gap - h : y + visible + gap
    const x = clamp(panelX, width - w)
    const py = clamp(panelY, height - h)
    panel.style.left = x + 'px'
    panel.style.top = py + 'px'
    spot.style.left = box.left - 4 + 'px'
    spot.style.top = y - 4 + 'px'
    spot.style.width = box.width + 8 + 'px'
    spot.style.height = visible + 8 + 'px'
    spot.hidden = visible < 30
  }

  function show(step) {
    index = step
    const last = index === steps.length - 1
    steps.forEach((el, i) => (el.hidden = i !== index))
    $('tourCount').textContent = `Panduan · ${index + 1} dari ${steps.length}`
    $('tourBack').hidden = index === 0
    $('tourSkip').hidden = last
    next.querySelector('span').textContent = last ? 'Selesai' : 'Lanjut'
    next.querySelector('svg').toggleAttribute('hidden', last)
    panel.scrollTop = 0
    position()
    if (!panel.contains(document.activeElement) || document.activeElement.hidden)
      next.focus({ preventScroll: true })
  }

  $('guide').onclick = () => {
    startY = window.scrollY
    $('firstVersion').hidden = $('versions').childElementCount > 1
    dialog.showModal()
    show(0)
    observer.observe(dialog)
    observer.observe(panel)
    observer.observe(document.querySelector('.grid'))
  }
  $('tourSkip').onclick = () => dialog.close()
  $('tourBack').onclick = () => show(index - 1)
  next.onclick = () => (index === steps.length - 1 ? dialog.close() : show(index + 1))
  dialog.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowRight' && index < steps.length - 1) show(index + 1)
    if (event.key === 'ArrowLeft' && index > 0) show(index - 1)
  }
  const observer = new ResizeObserver(position)
  dialog.onclose = () => {
    observer.disconnect()
    if (!$('dashboard').hidden) {
      $('guide').focus({ preventScroll: true })
      window.scrollTo(0, startY)
    }
  }
  return dialog
}

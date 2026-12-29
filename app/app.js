import {
  createPlan,
  combineChecks,
  matchesLayout,
  compare,
  deserialize,
  serialize,
  profile,
  metadata,
  fork,
  palette,
  uid,
  key,
  two,
  sampleItems,
  transition,
} from './model.js'
import { readItems, validateItems, templateBook, planBook } from './sheets.js'
import { openStore, writePlan, listPlans } from './db.js'
import { buildPrint } from './print.js'
import { cameraReader, readLabel, labelCode } from './scan.js'
import { exampleLoad } from './scenario.js'
import * as ui from './panels.js'
import * as forms from './forms.js'

const $ = (id) => document.getElementById(id)
const params = new URLSearchParams(location.search)
const preview = ['compare', 'field', 'plan'].includes(params.get('mode'))
const s = {
  mode: preview ? params.get('mode') : 'plan',
  temporary: preview,
  bin: 0,
  unit: null,
  item: null,
  view: '3d',
  open: false,
  measure: true,
  full: false,
  playing: false,
  unavailable: false,
  error: '',
  progress: 0,
}
const dom = $('modal'),
  undo = [],
  redo = []
let viewport,
  loading,
  queued = Promise.resolve(),
  saving = 0,
  toastId,
  playFrame = 0
let context = {},
  shelf = [],
  endCapture
const changes = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('bayframe-saves-v1')
const oneColumn = matchMedia('(max-width: 680px)')
oneColumn.addEventListener('change', () => {
  if (s.mode === 'compare' && s.plan) render()
})
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const draft = () => s.plan.status === 'draft'

function clearToast() {
  clearTimeout(toastId)
  $('alerts').textContent = ''
}
function toast(text) {
  clearToast()
  $('alerts').textContent = text
  toastId = setTimeout(clearToast, 2500)
}
function problem(error) {
  const msg = error?.message ?? '요청을 처리하지 못했습니다. 다시 시도해 주세요.'
  if (dom.open) {
    $('error').hidden = false
    $('error').textContent = msg
  } else toast(msg)
}

function swap(html, values = {}) {
  stopCamera()
  context = values
  dom.innerHTML = html
  if (!dom.open) dom.showModal()
  dom.scrollTop = 0
  const start =
    dom.querySelector('input:not([type=file],[type=checkbox],[type=radio],:disabled)') ??
    dom.querySelector('[data-action=close]')
  if (start && (!start.matches('input') || !matchMedia('(pointer:coarse)').matches))
    start.focus({ preventScroll: true })
}
const ask = (title, message, label, yes, danger = false) =>
  swap(forms.form('ask', title, `<p class="question">${ui.escape(message)}</p>`, label, '', danger), { yes })
const hide = () => dom.close()
function footer() {
  const local = s.error
    ? '저장 안 됨'
    : s.temporary
      ? '예시 체험 중'
      : saving
        ? '저장 중…'
        : '이 브라우저에 저장됨'
  $('foot').innerHTML =
    `<button ${ui.action('help')}>${ui.icon('info', 14)}치수·중량 기준의 예비 배치안입니다. 실제 출고 전 현장 조건을 확인하세요.</button>
    <button ${ui.action(s.temporary ? 'keep-preview' : 'library')}>${ui.icon(s.temporary ? 'copy' : 'hard-drive', 15)}${local}${s.temporary ? ' · 복사해서 저장' : ''}</button>`
}

function unsaved(message) {
  s.error = message
  clearToast()
  stopCamera()
  render()
  if (dom.open && $('scanStatus')) {
    swap(
      forms.form(
        'conflict',
        '검수 저장 중단',
        `<p class="question" role="alert">${ui.escape(message)} 이 탭의 내용을 파일로 저장한 뒤, 보관함에서 최신 계획을 여세요. 같은 계획이면 두 파일의 검수를 합칠 수 있습니다.</p>
      ${ui.btn('download-plan', '현재 계획 파일 저장', 'download', 'primary full')}`
      )
    )
  } else if (dom.open) problem(Error(message + ' 현재 화면을 떠나기 전에 파일로 저장하세요.'))
}

// Do not cross a document boundary until every transaction for this document has settled.
async function flush() {
  while (saving) await queued
}

function record(reason) {
  const p = s.plan
  p.updated = Date.now()
  p.rev++
  p.log = [{ text: reason, at: p.updated }, ...p.log].slice(0, 80)
  if (s.temporary || s.error) return
  const snap = structuredClone(p)
  saving++
  queued = queued
    .then(async () => {
      if (s.error || s.plan.id !== snap.id) return
      await writePlan(snap)
      changes?.postMessage({ id: snap.id, rev: snap.rev })
    })
    .catch((err) => {
      if (s.plan.id !== snap.id) return
      if (snap.status === 'done' && s.plan.status === 'done') {
        s.plan = { ...s.plan, status: 'locked', log: s.plan.log.slice(1) }
      }
      unsaved(err.message || '보관함을 사용할 수 없습니다.')
    })
    .finally(() => {
      saving--
      footer()
    })
}

function calculate() {
  const { options, best } = compare(s.plan.items, s.plan.boxes)
  s.options = options
  s.best = best
  s.report = options.find((o) => o.box.id === s.plan.boxId)
  selectBin(0)
}
function selectBin(index) {
  stop()
  s.bin = Math.min(Math.max(index, 0), Math.max(s.report.count - 1, 0))
  s.placements = s.report.bins[s.bin]?.placements ?? []
  s.unit = s.item = null
  s.progress = s.placements.length
}

function openPlan(
  plan,
  { note, temporary = false, mode = plan.status === 'draft' ? 'plan' : 'field', error = '' } = {}
) {
  clearToast()
  if (dom.open) hide()
  if (s.full) expand(false)
  s.error = error
  s.plan = plan
  s.mode = mode
  s.temporary = temporary
  if (!temporary && location.search) history.replaceState(null, '', location.pathname)
  undo.length = redo.length = 0
  calculate()
  const changed = !matchesLayout(plan, s.report)
  if (changed) {
    s.plan = fork(plan, ' 재확인')
    s.mode = 'plan'
    note = '배치 변경으로 새 계획 생성'
  }
  if (note) record(note)
  viewport?.adjust('reset')
  render()
  if (changed) {
    ask(
      '화물 배치가 달라졌습니다',
      '원래 검수 기록은 보관함에 남겨 두고 새 설계 사본을 열었습니다. 배치를 확인하고 새 라벨로 검수하세요.',
      '원본 파일 저장',
      () => download(serialize(plan), plan.code + '.bayframe.json', 'application/json')
    )
  }
}

function edit(values, reason, history = true) {
  if (!draft()) throw Error('확정된 계획입니다. 수정하려면 계획을 복사하세요.')
  const p = s.plan
  if (history) {
    undo.push({
      items: p.items,
      boxId: p.boxId,
      boxes: p.boxes,
      title: p.title,
      date: p.date,
      route: p.route,
      sample: p.sample,
    })
    if (undo.length > 40) undo.shift()
    redo.length = 0
  }
  s.plan = { ...p, ...values }
  if (values.items || values.boxes || values.boxId) calculate()
  record(reason)
  render()
}
function reverse(back) {
  const from = back ? undo : redo,
    to = back ? redo : undo
  if (!draft() || !from.length) return
  const { items, boxId, boxes, title, route, date, sample } = s.plan
  to.push({ items, boxId, boxes, title, route, date, sample })
  edit(from.pop(), back ? '실행 취소' : '다시 실행', false)
}

function redraw() {
  if (s.mode === 'compare') return
  if (s.view === 'top') {
    $('drawing').innerHTML = ui.floorPlan(s)
    return
  }
  if (viewport)
    viewport.update({
      items: s.plan.items,
      box: s.report.box,
      placements: s.placements,
      progress: s.progress,
      measure: s.measure,
      open: s.open,
      unit: s.unit,
      item: s.item,
      checked: s.mode === 'field' ? new Set(s.plan.checked) : null,
    })
}
function fallback() {
  if (s.unavailable) return
  s.unavailable = true
  s.view = 'top'
  viewport?.dispose()
  viewport = null
  plot()
  toast('이 환경에서는 3D 대신 평면 배치도를 표시합니다.')
}
function overlay() {
  $('overlay').innerHTML = ui.overlay(s)
}
function updateProgress() {
  if (!$('sequence')) return
  const n = s.placements.length,
    k = Math.ceil(s.progress)
  const input = $('sequence')
  input.value = k
  input.style.setProperty('--through', (s.progress / n) * 100 + '%')
  input.setAttribute('aria-valuetext', n + '개 중 ' + k + '개')
  $('sequenceText').innerHTML = two(k) + ' <span>/ ' + two(n) + '</span>'
  const [left, right] = document.querySelectorAll('.steps button')
  left.disabled = k <= 0
  right.disabled = k >= n
}
function plot() {
  $('plotTop').innerHTML = ui.plotTop(s)
  $('plotTools').innerHTML = ui.plotTools(s)
  $('timeline').innerHTML = ui.timeline(s)
  const view3 = s.view === '3d'
  $('cargo').hidden = $('measurements').hidden = !view3
  $('drawing').hidden = view3
  $('working').hidden = !!viewport || !view3
  if (view3 && !viewport && !loading) {
    loading = import('./viewport.js')
      .then(({ mountViewport }) => {
        viewport = mountViewport($('cargo'), $('measurements'), selectUnit, fallback)
        $('working').hidden = true
        redraw()
      })
      .catch((error) => {
        console.warn('3D view unavailable', error)
        fallback()
      })
  }
  overlay()
  progressButton()
  updateProgress()
  redraw()
}
function renderSide() {
  const prev = $('side').querySelector(s.mode === 'field' ? '.field-list' : '.cargo-list')?.scrollTop ?? 0
  $('side').innerHTML = s.mode === 'field' ? ui.checklist(s) : ui.inventory(s)
  const list = $('side').querySelector('.scroll')
  if (list) list.scrollTop = prev
}

function render() {
  const selected = document.activeElement?.closest('[data-action]')
  const prev = selected && [selected.dataset.action, selected.dataset.value]
  s.canUndo = undo.length > 0
  s.canRedo = redo.length > 0
  document.title = s.plan.title + ' · Bayframe'
  document.body.dataset.mode = s.mode
  const h = ui.header(s)
  for (const id of ['nav', 'utility', 'heading']) if ($(id).innerHTML !== h[id]) $(id).innerHTML = h[id]
  $('notice').innerHTML = ui.notice(s)
  $('comparison').hidden = s.mode !== 'compare'
  $('desk').hidden = s.mode === 'compare'
  if (s.mode === 'compare') {
    $('comparison').innerHTML = ui.comparison(s, oneColumn.matches)
  } else {
    $('comparison').innerHTML = ''
    plot()
    $('stats').innerHTML = ui.stats(s)
    renderSide()
  }
  footer()
  if (prev && !selected.isConnected) {
    const match = [...document.querySelectorAll('[data-action]')].find(
      (b) =>
        b.dataset.action === prev[0] && b.dataset.value === prev[1] && b.getClientRects().length && !b.disabled
    )
    match?.focus({ preventScroll: true })
  }
}

function progressButton() {
  const b = document.querySelector('.play')
  if (!b) return
  b.innerHTML = ui.icon(s.playing ? 'pause' : 'play', 17)
  b.title = s.playing ? '일시 정지' : '적재 순서 재생'
  b.setAttribute('aria-label', b.title)
}
function stop() {
  if (!s.playing) return
  s.playing = false
  cancelAnimationFrame(playFrame)
  progressButton()
}
function seek(k) {
  stop()
  s.unit = s.item = null
  s.progress = Math.max(0, Math.min(k, s.placements.length))
  updateProgress()
  overlay()
  redraw()
  refreshSelection()
}

function play() {
  if (s.playing) {
    stop()
    return
  }
  const n = s.placements.length
  if (!n) return
  seek(s.progress >= n ? 0 : Math.floor(s.progress))
  const origin = s.progress,
    t0 = performance.now()
  const ms = Math.max(45, Math.min(680, 13500 / n))
  s.playing = true
  progressButton()
  function tick(t) {
    if (!s.playing) return
    const elapsed = Math.max(0, t - t0) / ms,
      step = Math.floor(elapsed)
    const next = Math.min(n, origin + step + Math.min(1, (elapsed - step) * 2.05))
    const display = reduced.matches || s.view === 'top' ? Math.ceil(next) : next
    if (s.progress !== display) {
      s.progress = display
      updateProgress()
      redraw()
    }
    if (next >= n) stop()
    else playFrame = requestAnimationFrame(tick)
  }
  playFrame = requestAnimationFrame(tick)
}
function refreshSelection() {
  const id = s.placements[s.unit]?.id ?? s.item
  document.querySelectorAll('.cargo-row,.check-row').forEach((row) => {
    const btn = row.querySelector('button')
    const current = s.mode === 'field' ? Number(btn.dataset.value) === s.unit : btn.dataset.value === id
    if (row.dataset.current === String(current)) return
    row.dataset.current = String(current)
    btn.setAttribute('aria-pressed', String(current))
  })
}
function selectUnit(k) {
  stop()
  s.unit = k
  s.item = null
  if (k != null) s.progress = Math.max(s.progress, k + 1)
  updateProgress()
  redraw()
  overlay()
  refreshSelection()
  const row = $('side').querySelector('[data-current=true]')
  if (row && row.parentElement.scrollHeight > row.parentElement.clientHeight) {
    const list = row.parentElement,
      offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (offset < 0 || offset + row.offsetHeight > list.clientHeight) list.scrollTop += offset - 12
  }
}
function selectItem(id) {
  if (s.report.rejected.some((i) => i.id === id)) return openItem(id)
  if (s.item === id) return selectUnit(null)
  if (!s.placements.some((p) => p.id === id)) {
    selectBin(s.report.bins.findIndex((b) => b.placements.some((p) => p.id === id)))
    plot()
  }
  seek(s.placements.length)
  s.item = id
  overlay()
  redraw()
  refreshSelection()
}

const findItem = (id) => s.plan.items.find((i) => i.id === id)
const openItem = (id) => swap(forms.itemEditor(s, findItem(id)), { id })

function setMode(mode) {
  if (mode === s.mode) return
  stop()
  clearToast()
  if (s.full) expand(false)
  s.mode = mode
  s.progress = s.placements.length
  s.unit = s.item = null
  render()
  window.scrollTo({ top: 0 })
}
function expand(flag) {
  s.full = flag
  document.body.classList.toggle('expanded', flag)
  for (const el of document.querySelectorAll('.topbar,#side,#stats,#heading,#foot,#notice')) el.inert = flag
  $('plotTools').innerHTML = ui.plotTools(s)
  document.querySelector('[data-action=expand]')?.focus({ preventScroll: true })
}
async function status(type, reason) {
  if (type === 'done') {
    const current = s.plan
    await flush()
    if (current !== s.plan) return
    if (s.error) throw Error('검수 내역이 저장되지 않아 완료할 수 없습니다. 먼저 파일로 저장하세요.')
  }
  s.plan = transition(s.plan, { type }, s.report)
  undo.length = redo.length = 0
  record(reason)
  s.mode = draft() ? 'plan' : 'field'
  selectBin(0)
  render()
  toast(reason)
  window.scrollTo({ top: 0 })
}
function check(k) {
  clearToast()
  const p = s.placements[k]
  const reverting = s.plan.checked.includes(key(p))
  s.plan = transition(s.plan, { type: 'toggle', bin: s.bin, index: k }, s.report)
  record(
    two(s.bin + 1) +
      '번 컨테이너 · ' +
      two(k + 1) +
      '번 ' +
      findItem(p.id).name +
      (reverting ? ' 확인 취소' : ' 확인')
  )
  const side = $('side')
  const row = side.querySelector('.field-list').children[k]
  const mark = row.querySelector('[role=checkbox]')
  row.dataset.on = String(!reverting)
  mark.setAttribute('aria-checked', String(!reverting))
  const count = s.plan.checked.length
  side.querySelector('.check-total').textContent = count + ' / ' + s.report.total + '개'
  side.querySelector('.check-progress i').style.width = (100 * count) / s.report.total + '%'
  side.querySelector('.panel-bottom').innerHTML = ui.checklistFooter(s)
  if (!dom.open) mark.focus({ preventScroll: true })
  const badge = $('heading').querySelector('.status')
  if (badge) badge.outerHTML = ui.statBadge(s.plan)
  selectUnit(k)
  footer()
  const done = document.querySelector('.head-controls [data-action=done]')
  if (done) done.disabled = !!s.error || count !== s.report.total
}
function replaceItems(items, reason, source = s.plan.sample) {
  edit({ items: items.length ? validateItems(items) : [], sample: source }, reason)
}

async function openLibrary() {
  await flush()
  shelf = await listPlans()
  swap(forms.library(s, shelf))
}
async function activate(plan, note) {
  const from = s.plan.id,
    dialog = context,
    opened = dom.open
  await flush()
  if (from !== s.plan.id || dialog !== context || dom.open !== opened) return
  if (s.error) {
    ask(
      '저장되지 않은 변경 사항',
      '이 화면을 떠나면 저장하지 못한 내용이 사라집니다. 계속할까요?',
      '계속',
      () => openPlan(plan, { note }),
      true
    )
  } else openPlan(plan, { note })
}
function duplicate(p) {
  const next = fork(p)
  return activate(next, '계획 복사 · ' + p.code)
}

function download(data, filename, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const blob = new Blob([data], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 45000)
}

async function importFile(file) {
  const seq = context
  const input = $('upload')
  if (!input || !file || input.disabled) return
  input.disabled = true
  const drop = $('drop')
  drop.querySelector('b').textContent = '파일을 확인하고 있습니다…'
  $('error').hidden = true
  try {
    if (seq.planFile) {
      if (!/\.json$/i.test(file.name) || file.size > 1024 * 1024)
        throw Error('1MB 이하의 Bayframe JSON 파일을 선택해 주세요.')
      const data = deserialize(await file.text())
      if (seq !== context || !dom.open) return
      if (s.plan.status === 'locked' && s.plan.batch && s.plan.batch === data.batch) {
        const merge = combineChecks(s.plan, data)
        swap(forms.combine(s, merge), { data })
      } else await activate(data, '계획 파일 열기')
    } else {
      const inputRows = await readItems(file)
      if (seq !== context || !dom.open) return
      const rows = inputRows.map((item, index) => ({
        ...item,
        id: uid(),
        color: palette[index % palette.length],
      }))
      swap(forms.importPreview(rows, file.name, s.plan.items.length), { rows })
    }
  } catch (err) {
    if (seq === context && dom.open) {
      input.disabled = false
      input.value = ''
      drop.querySelector('b').textContent = '다른 파일을 선택하세요'
      problem(err)
    }
  }
}

async function printPlan(labels = false) {
  const plan = s.plan,
    report = s.report
  const page = window.open('', '_blank')
  if (!page) throw Error('인쇄할 새 창을 열 수 없습니다. 이 사이트의 팝업을 허용해 주세요.')
  page.opener = null
  page.document.body.textContent = labels ? '화물 라벨을 준비하고 있습니다…' : '작업지시서를 준비하고 있습니다…'
  let html
  try {
    html = labels
      ? await (await import('./labels.js')).buildLabels(plan, report)
      : buildPrint({ ...plan, ...report, checked: new Set(plan.checked) })
  } catch (err) {
    page.close()
    throw err
  }
  if (page.closed) return
  page.document.open()
  const base = ui.escape(new URL('./', location.href).href)
  page.document.write(html.replace('<head>', '<head><base href="' + base + '">'))
  page.addEventListener(
    'load',
    async () => {
      await page.document.fonts.ready
      if (!page.closed) page.print()
    },
    { once: true }
  )
  page.document.close()
  if (dom.open) hide()
}

function stopCamera() {
  if (!endCapture) return
  endCapture()
  endCapture = null
  const button = dom.querySelector('[data-action=camera-scan]')
  if (button) {
    button.innerHTML = ui.icon('camera', 16) + '카메라 켜기'
    dom.querySelector('.scan-area').hidden = true
  }
}
function capture() {
  if (endCapture) {
    stopCamera()
    return
  }
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error('이 환경에서는 카메라를 사용할 수 없습니다. 라벨 코드를 입력하세요.')
  dom.querySelector('.scan-area').hidden = false
  dom.querySelector('[data-action=camera-scan]').innerHTML = ui.icon('camera-off', 16) + '카메라 끄기'
  $('error').hidden = true
  endCapture = cameraReader($('camera'), scan, (text) => {
    stopCamera()
    problem(Error(text))
  })
}
function updateSampleLabel() {
  const sample = dom.querySelector('[data-action=try-scan]')
  if (s.plan.checked.length === s.report.total) {
    stopCamera()
    $('scanStatus').textContent += ' 창을 닫고 검수를 완료하세요.'
    if (sample) sample.hidden = true
    return
  }
  if (!sample) return
  const checked = new Set(s.plan.checked)
  const pending = (u) => !checked.has(key(u))
  const next = s.report.bins.findIndex((b) => b.placements.some(pending))
  sample.hidden = false
  sample.dataset.value = labelCode(s.plan.batch, next, s.report.bins[next].placements.findIndex(pending))
}

function scan(value) {
  if (!dom.open || !$('scanStatus')) return
  const input = dom.querySelector('[name=label]')
  input.value = ''
  const msg = $('scanStatus')
  $('error').hidden = true
  try {
    const { bin, index, unit, duplicate } = readLabel(s.plan, s.report, value)
    if (bin !== s.bin) {
      selectBin(bin)
      render()
    }
    if (!duplicate) check(index)
    else selectUnit(index)
    const count = s.plan.checked.length,
      total = s.report.total
    $('scanCount').textContent = count + ' / ' + total + '개'
    msg.dataset.result = duplicate ? 'repeat' : 'success'
    msg.textContent =
      two(bin + 1) +
      '번 컨테이너 · ' +
      two(index + 1) +
      '번 ' +
      findItem(unit.id).name +
      (duplicate ? ' · 이미 검수한 화물입니다.' : ' · 확인했습니다.')
    updateSampleLabel()
  } catch (err) {
    msg.dataset.result = 'error'
    msg.textContent = err.message
  }
  if (!endCapture) input.focus({ preventScroll: true })
}

async function run(a, v) {
  if (a !== 'play') stop()
  const p = s.plan,
    r = s.report,
    n = Number(v)
  const own = shelf.find((plan) => plan.id === v)
  const b = p.boxes.find((b) => b.id === v)
  switch (a) {
    case 'close':
      hide()
      break
    case 'help':
      swap(forms.help())
      break
    case 'mode':
      setMode(v)
      break
    case 'library':
      await openLibrary()
      break
    case 'new':
      swap(forms.meta(createPlan(), true))
      break
    case 'meta':
      swap(forms.meta(p, false))
      break
    case 'history':
      swap(forms.history(p))
      break
    case 'undo':
      reverse(true)
      break
    case 'redo':
      reverse(false)
      break
    case 'edit':
      openItem(v)
      break
    case 'add':
      openItem('')
      break
    case 'remove-item':
      ask(
        '품목 삭제',
        findItem(v).name + ' 품목을 목록에서 뺄까요?',
        '삭제',
        () =>
          replaceItems(
            p.items.filter((i) => i.id !== v),
            '품목 삭제 · ' + findItem(v).name
          ),
        true
      )
      break
    case 'more':
    case 'less': {
      const item = findItem(v)
      const qty = item.qty + (a === 'more' ? 1 : -1)
      const before = r.count
      replaceItems(
        p.items.map((i) => (i.id === v ? { ...i, qty } : i)),
        item.name + ' · 수량 ' + qty + '개'
      )
      if (before !== s.report.count)
        toast(
          '컨테이너 ' +
            s.report.count +
            '대 필요' +
            (s.best && s.report.valid && s.report.cost > s.best.cost
              ? ' · 운송비 비교에서 다른 규격을 확인하세요.'
              : '')
        )
      break
    }
    case 'item':
      selectItem(v)
      break
    case 'unpick':
      selectUnit(null)
      break
    case 'inspect':
      selectUnit(n)
      break
    case 'footprint': {
      const stack = v.split(',').map(Number)
      selectUnit(stack[(stack.indexOf(s.unit) + 1) % stack.length])
      $('drawing')
        .querySelector('[data-value="' + v + '"]')
        ?.focus({ preventScroll: true })
      break
    }
    case 'view':
      s.view = v
      plot()
      break
    case 'camera':
      viewport?.adjust(v)
      break
    case 'expand':
      expand(!s.full)
      break
    case 'measure':
      s.measure = !s.measure
      plot()
      break
    case 'toggle-open':
      s.open = !s.open
      plot()
      break
    case 'step':
      seek(Math.ceil(s.progress) + n)
      break
    case 'play':
      play()
      break
    case 'bins':
      swap(forms.bins(s))
      break
    case 'bin':
    case 'to-bin':
      if (dom.open) hide()
      selectBin(a === 'bin' ? s.bin + n : n)
      render()
      if ($('side').querySelector('.scroll')) $('side').querySelector('.scroll').scrollTop = 0
      break
    case 'profiles':
      swap(forms.profiles(s))
      break
    case 'profile':
      swap(forms.profileEditor(p, b), { id: v })
      break
    case 'remove-box':
      ask(
        '장비 삭제',
        b.name + ' 규격을 이 계획에서 삭제할까요?',
        '삭제',
        () => edit({ boxes: p.boxes.filter((x) => x.id !== v) }, '장비 삭제 · ' + b.name),
        true
      )
      break
    case 'apply':
      if (dom.open) hide()
      if (v !== p.boxId) {
        s.mode = 'plan'
        edit({ boxId: v }, '장비 변경 · ' + b.name)
        viewport?.adjust('reset')
        toast(b.name + ' 적용 · ' + s.report.count + '대')
        window.scrollTo({ top: 0 })
      }
      break
    case 'fork-apply':
      await activate({ ...fork(p), boxId: v }, '장비 변경 · ' + b.name)
      break
    case 'upload':
      swap(forms.fileForm(false))
      break
    case 'load-plan':
      swap(forms.fileForm(true), { planFile: true })
      break
    case 'separate':
      await activate(context.data, '계획 파일 열기')
      break
    case 'sample':
      await activate(createPlan(true), '예시 계획 열기')
      break
    case 'switch':
      await activate(own)
      break
    case 'copy-plan':
      await duplicate(p)
      break
    case 'keep-preview': {
      const saved = deserialize(serialize(p))
      openPlan(saved, { note: '예시 화면에서 저장', mode: s.mode })
      break
    }
    case 'duplicate':
      await duplicate(own)
      break
    case 'erase':
      ask(
        '저장 계획 삭제',
        own.title + ' 계획과 검수 기록을 지웁니다. 되돌릴 수 없습니다.',
        '삭제',
        async () => {
          await writePlan({ ...own, rev: own.rev + 1 }, true)
          changes?.postMessage({ id: own.id, rev: own.rev + 1 })
          await openLibrary()
        },
        true
      )
      break
    case 'export':
      swap(forms.exportsMenu(s))
      break
    case 'download-plan':
      download(serialize(p), p.code + '.bayframe.json', 'application/json')
      if (dom.open) hide()
      break
    case 'blank':
      download(await templateBook(), 'Bayframe-화물양식.xlsx')
      break
    case 'example':
      download(await templateBook(sampleItems()), 'Bayframe-예시화물.xlsx')
      break
    case 'print':
      await printPlan()
      break
    case 'labels':
      await printPlan(true)
      break
    case 'scan':
      swap(forms.scanner(s))
      break
    case 'camera-scan':
      capture()
      break
    case 'try-scan':
      scan(v)
      break
    case 'items':
      download(await templateBook(p.items), p.code + '-화물목록.xlsx')
      hide()
      break
    case 'excel':
      download(await planBook({ ...p, ...r }), p.code + '-적재작업표.xlsx')
      hide()
      break
    case 'lock':
      clearToast()
      ask(
        '적재 계획 확정',
        r.box.name +
          ' ' +
          r.count +
          '대에 화물 ' +
          r.total +
          '개를 배치합니다. 확정하면 수량과 배치가 잠기고 현장 검수를 시작할 수 있습니다.',
        '확정하고 검수 시작',
        () => status('lock', '적재 계획 확정')
      )
      break
    case 'check':
      check(n)
      break
    case 'done':
      ask(
        '현장 검수 완료',
        '화물 ' + r.total + '개를 모두 확인했습니다. 검수 내역을 확정할까요?',
        '검수 완료',
        () => status('done', '현장 검수 완료')
      )
      break
    case 'unlock':
      if (p.status === 'done')
        ask('검수 재개', '기존 검수 내역을 유지한 채 다시 확인할 수 있습니다.', '검수 재개', () =>
          status('unlock', '검수 재개')
        )
      else
        ask(
          '계획 다시 수정',
          '계획을 다시 수정하면 지금까지 검수한 ' +
            p.checked.length +
            '건이 초기화됩니다. 기록을 남기려면 계획 파일을 내려받거나 원본을 두고 복사본에서 수정하세요.',
          '검수 초기화 후 수정',
          () => status('unlock', '계획 수정 및 검수 초기화'),
          true
        )
      break
  }
}

function submit(form) {
  const field = Object.fromEntries(new FormData(form))
  const { id, rows, yes } = context,
    p = s.plan
  switch (form.dataset.form) {
    case 'ask':
      hide()
      return yes()
    case 'scan':
      return scan(field.label)
    case 'combine': {
      const result = combineChecks(p, context.data)
      if (result.added) {
        s.plan = { ...p, checked: result.checked }
        record('검수 파일에서 ' + result.added + '개 추가')
        s.mode = 'field'
        selectBin(0)
        render()
        toast(result.added + '개를 추가했습니다. 총 ' + result.checked.length + '개 검수')
      }
      break
    }
    case 'new':
      return activate({ ...createPlan(!!field.sample), ...metadata(field) }, '계획 만들기')
    case 'meta':
      edit(metadata(field), '계획 정보 변경')
      break
    case 'item': {
      const item = { ...field, id: id || uid(), rotate: !!field.rotate }
      const list = id ? p.items.map((i) => (i.id === id ? item : i)) : [...p.items, item]
      replaceItems(list, (id ? '품목 수정 · ' : '품목 추가 · ') + item.name)
      if (!id) $('side').querySelector('.scroll').scrollTop = 100000
      break
    }
    case 'replace':
      replaceItems(rows, '화물 목록 불러오기 · ' + rows.length + '개 품목', false)
      break
    case 'profile': {
      const b = profile({ ...field, id: id || uid() })
      if (p.boxes.some((x) => x.id !== b.id && x.name.toLowerCase() === b.name.toLowerCase()))
        throw Error('이미 쓰고 있는 장비명입니다.')
      const boxes = id ? p.boxes.map((x) => (x.id === id ? b : x)) : [...p.boxes, b]
      edit({ boxes, boxId: id ? p.boxId : b.id }, '장비 설정 · ' + b.name)
      break
    }
    default:
      return
  }
  hide()
}

dom.addEventListener('submit', (e) => {
  e.preventDefault()
  try {
    Promise.resolve(submit(e.target)).catch(problem)
  } catch (err) {
    problem(err)
  }
})
dom.addEventListener('click', (e) => {
  if (e.target !== dom) return
  const r = dom.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) hide()
})
dom.addEventListener('change', (e) => {
  if (e.target.id === 'upload') importFile(e.target.files[0])
})
for (const type of ['dragenter', 'dragover', 'dragleave', 'drop'])
  dom.addEventListener(type, (e) => {
    if (!$('drop')) return
    e.preventDefault()
    $('drop').classList.toggle('over', type === 'dragover' || type === 'dragenter')
    if (type === 'drop') importFile(e.dataTransfer.files[0])
  })
document.addEventListener('click', (e) => {
  const control = e.target.closest('[data-action]')
  if (!control || !s.plan || control.disabled || control.matches(':disabled') || control.dataset.busy) return
  if (['excel', 'items', 'example', 'blank'].includes(control.dataset.action)) control.dataset.busy = 'yes'
  run(control.dataset.action, control.dataset.value)
    .catch(problem)
    .finally(() => delete control.dataset.busy)
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'sequence') seek(Number(e.target.value))
  if (e.target.id === 'find') {
    let shown = 0
    const pattern = e.target.value.trim().toLowerCase()
    for (const row of dom.querySelectorAll('.shelf')) {
      row.hidden = !row.querySelector('button').textContent.toLowerCase().includes(pattern)
      if (!row.hidden) shown++
    }
    $('emptyShelf').hidden = !!shown
  }
})
document.addEventListener('keydown', (e) => {
  if (e.isComposing || dom.open || !s.plan) return
  if (e.key === 'Escape') {
    if (s.full) {
      e.preventDefault()
      expand(false)
    } else if (s.playing) {
      e.preventDefault()
      stop()
    } else if (s.item || s.unit != null) {
      e.preventDefault()
      selectUnit(null)
    }
  }
  if (e.target.matches('g[role=button]') && [' ', 'Enter'].includes(e.key)) {
    e.preventDefault()
    run(e.target.dataset.action, e.target.dataset.value).catch(problem)
  }
  if (draft() && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    reverse(!e.shiftKey)
  }
})
dom.addEventListener('close', stopCamera)
window.addEventListener('pagehide', stopCamera)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stop()
    stopCamera()
  }
})
changes?.addEventListener('message', async (e) => {
  if (s.temporary || s.plan?.id !== e.data.id || s.plan.rev >= e.data.rev || s.error) return
  const id = e.data.id
  if (saving) await flush()
  try {
    const latest = (await listPlans()).find((p) => p.id === id)
    if (s.plan.id !== id || s.error || saving || s.temporary) return
    if (!latest) return unsaved('다른 탭에서 이 계획을 삭제했습니다.')
    if (latest.rev <= s.plan.rev) return
    if (dom.open && !$('scanStatus')) {
      problem(Error('다른 탭에 변경된 내용이 있습니다. 보관함에서 다시 열어 주세요.'))
      return
    }
    const scanning = dom.open && $('scanStatus') && latest.batch === s.plan.batch && latest.status === 'locked'
    const bin = s.bin
    if (scanning) {
      // Keep the camera and the operator's place during a read-only refresh.
      if (!matchesLayout(latest, s.report)) return unsaved('다른 탭에서 배치를 변경했습니다.')
      s.plan = latest
      selectBin(bin)
      render()
      $('scanCount').textContent = latest.checked.length + ' / ' + s.report.total + '개'
      $('scanStatus').textContent = '다른 탭의 검수 내역을 반영했습니다.'
      updateSampleLabel()
    } else {
      openPlan(latest, { mode: latest.status === s.plan.status ? s.mode : undefined })
      toast('다른 탭의 변경 사항을 반영했습니다.')
    }
  } catch (error) {
    if (s.plan.id === id) unsaved(error.message)
  }
})

async function boot() {
  let error = '',
    saved
  try {
    await openStore()
    if (!preview) saved = (await listPlans())[0]
  } catch {
    error = '이 브라우저에서 보관함을 열 수 없습니다.'
  }
  let p = saved || createPlan(true)
  if (preview && s.mode === 'compare') p.items = exampleLoad(Number(params.get('shelves') ?? 3))
  if (preview && s.mode === 'field') {
    p.items = exampleLoad(3)
    const report = compare(p.items, p.boxes).best
    p.boxId = report.box.id
    p = transition(p, { type: 'lock' }, report)
    p.checked = report.bins[0].placements.slice(0, 4).map(key)
  }
  openPlan(p, {
    temporary: preview,
    mode: preview ? s.mode : undefined,
    error,
    note: saved ? '' : '예시 계획 열기',
  })
  if (preview && s.mode === 'field') selectUnit(4)
}
boot().catch((err) => {
  $('working').textContent = '계획을 열지 못했습니다.'
  problem(err)
})

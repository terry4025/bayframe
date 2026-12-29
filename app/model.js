import { pack } from './packing.js'
import { validateItems } from './sheets.js'

import { presets, sampleItems, summarize } from './scenario.js'
export { presets, palette, kg, sampleItems, summarize, compare } from './scenario.js'

export const statuses = { draft: '설계 중', locked: '계획 확정', done: '검수 완료' }
export const uid = () =>
  crypto.randomUUID?.() ??
  [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('')
// Printed labels belong to one confirmed layout, independent of the local document ID.
const batchId = () => uid().replaceAll('-', '').slice(0, 12).toUpperCase()
export const key = (p) => p.id + ':' + p.index
export const num = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
export const two = (i) => String(i).padStart(2, '0')
export const day = (delta = 0) => {
  const now = new Date()
  now.setDate(now.getDate() + delta)
  return [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-')
}

export function createPlan(sample = false) {
  const id = uid()
  return {
    id,
    code: 'BF-' + (sample ? '2048' : id.slice(0, 5).toUpperCase()),
    title: sample ? '오사카 쇼룸 집기 출고' : '',
    route: sample ? '부산항 → 오사카항' : '',
    date: day(7),
    items: sample ? sampleItems() : [],
    boxes: structuredClone(presets),
    boxId: 'dry20',
    status: 'draft',
    checked: [],
    batch: null,
    manifest: null,
    log: [],
    sample,
    updated: 0,
    rev: 0,
  }
}

const fail = (message) => {
  throw Error(message)
}
const str = (value, max, field) => {
  if (typeof value !== 'string' || !value.trim() || [...value].length > max || /[\p{Cc}\p{Cs}]/u.test(value))
    fail(field + ' 항목에 ' + max + '자 이내로 입력해 주세요.')
  return value.trim()
}
const token = (value) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(value))
    fail('계획 파일의 식별자를 확인해 주세요.')
  return value
}
const number = (v, max, label, decimals = 1, min = 1) => {
  const n = Number(v)
  if (
    (typeof v !== 'number' && (typeof v !== 'string' || !/^\d+(\.\d+)?$/.test(v))) ||
    n < min ||
    n > max ||
    !Number.isInteger(n * decimals)
  )
    fail(
      label +
        ' 값은 ' +
        min +
        '~' +
        num(max) +
        (decimals === 1 ? ' 사이의 정수로' : ' 범위에서 소수점 한 자리까지') +
        ' 입력해 주세요.'
    )
  return n
}

export function metadata({ title, route, date }) {
  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    fail('출고 예정일을 확인해 주세요.')
  return { title: str(title, 56, '계획명'), route: str(route, 56, '운송 구간'), date }
}

export function profile({ id, name, l, w, h, maxKg, price }) {
  return {
    id: token(id),
    name: str(name, 22, '장비명'),
    l: number(l, 20000, '길이', 1, 100),
    w: number(w, 20000, '폭', 1, 100),
    h: number(h, 20000, '높이', 1, 100),
    maxKg: number(maxKg, 50000, '허용 중량', 10),
    price: number(price, 999999999, '대당 운송비', 1, 0),
  }
}

export function fork(plan, suffix = ' 복사본') {
  return {
    ...structuredClone(plan),
    ...identity(),
    status: 'draft',
    checked: [],
    batch: null,
    manifest: null,
    title: [...plan.title].slice(0, 56 - suffix.length).join('') + suffix,
  }
}
function identity() {
  const { id, code, updated, rev, log } = createPlan()
  return { id, code, updated, rev, log }
}

// A mobile hand-off is a new local document, never a write into a plan with the same ID.
// Pin the placement order to prevent carrying checks to different units after an engine update.
function placementOrder(bins) {
  return bins.map((b) => b.placements.map((p) => [p.id, p.index, p.x, p.y, p.z, p.l, p.w, p.h]))
}

function manifest(plan) {
  if (plan.status !== 'draft') return plan.manifest
  const box = plan.boxes.find((b) => b.id === plan.boxId)
  return placementOrder(pack(plan.items, box).bins)
}

export function matchesLayout(plan, report) {
  return (
    plan.status === 'draft' ||
    (report.valid &&
      plan.boxId === report.box.id &&
      JSON.stringify(plan.manifest) === JSON.stringify(placementOrder(report.bins)))
  )
}

export function serialize(plan) {
  const { title, route, date, items, boxes, boxId, checked, sample, status, batch, code } = plan
  return JSON.stringify({
    type: 'bayframe',
    version: 1,
    title,
    route,
    date,
    items,
    boxes,
    boxId,
    batch,
    code,
    sample,
    status,
    checked,
    manifest: manifest(plan),
  })
}

export function deserialize(text) {
  const invalid = () => fail('올바른 Bayframe 계획 파일을 선택해 주세요.')
  let data
  try {
    data = JSON.parse(text)
  } catch {
    invalid()
  }
  if (
    data?.type !== 'bayframe' ||
    data.version !== 1 ||
    typeof data.status !== 'string' ||
    !Object.hasOwn(statuses, data.status) ||
    !Array.isArray(data.boxes) ||
    !data.boxes.length ||
    data.boxes.length > 6 ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.checked) ||
    data.checked.length > 500
  )
    invalid()
  if (typeof data.code !== 'string' || !/^BF-[A-Z0-9]{4,5}$/.test(data.code)) invalid()
  if (
    data.status === 'draft'
      ? data.batch !== null
      : typeof data.batch !== 'string' || !/^[A-F0-9]{12}$/.test(data.batch)
  )
    invalid()
  const boxes = data.boxes.map((b) => profile(b ?? {}))
  if (new Set(boxes.map((b) => b.name.toLowerCase())).size !== boxes.length) invalid()
  const box = boxes.find((b) => b.id === data.boxId)
  if (!box || new Set(boxes.map((b) => b.id)).size !== boxes.length) invalid()
  const items = (data.items.length ? validateItems(data.items) : []).map((x) => {
    if (typeof x.color !== 'string' || !/^#[\da-f]{6}$/i.test(x.color)) invalid()
    const { sku, name, l, w, h, kg, qty, stack, rotate, color } = x
    return { id: token(x.id), sku, name, l, w, h, kg, qty, stack, rotate, color }
  })
  const plan = {
    ...metadata(data),
    ...identity(),
    code: data.code,
    batch: data.batch,
    boxes,
    boxId: box.id,
    items,
    sample: data.sample === true,
    status: data.status,
    checked: data.checked,
  }
  const result = summarize(items, box)
  const keys = new Set(result.bins.flatMap((b) => b.placements.map(key)))
  if (
    (plan.status !== 'draft' && !result.valid) ||
    (plan.status === 'draft' && plan.checked.length) ||
    new Set(plan.checked).size !== plan.checked.length ||
    plan.checked.some((k) => !keys.has(k)) ||
    (plan.status === 'done' && plan.checked.length !== keys.size)
  )
    invalid()
  const order = placementOrder(result.bins)
  if (JSON.stringify(data.manifest) !== JSON.stringify(order))
    fail('저장된 배치 순서와 현재 계산 결과가 달라 계획을 열 수 없습니다.')
  plan.manifest = plan.status === 'draft' ? null : order
  return plan
}

// Keep the change rules independent of buttons, so touch, keyboard and file workflows agree.
export function transition(plan, event, report) {
  const valid = report.valid && report.box.id === plan.boxId
  const checked = new Set(plan.checked)
  switch (event.type) {
    case 'lock':
      if (plan.status !== 'draft' || !valid) fail('화물과 장비 조건을 먼저 확인해 주세요.')
      return { ...plan, status: 'locked', batch: batchId(), manifest: placementOrder(report.bins), checked: [] }
    case 'toggle': {
      if (!valid || plan.status !== 'locked') fail('계획을 확정한 뒤 검수할 수 있습니다.')
      const row = report.bins[event.bin]?.placements[event.index]
      if (!row) fail('해당 화물을 찾을 수 없습니다.')
      const token = key(row)
      if (checked.has(token)) checked.delete(token)
      else checked.add(token)
      return { ...plan, checked: [...checked] }
    }
    case 'done':
      if (
        !valid ||
        plan.status !== 'locked' ||
        checked.size !== report.total ||
        !report.bins.every((b) => b.placements.every((u) => checked.has(key(u))))
      )
        fail('모든 화물을 확인한 뒤 완료해 주세요.')
      return { ...plan, status: 'done' }
    case 'unlock':
      if (plan.status === 'done') return { ...plan, status: 'locked' }
      if (plan.status === 'locked') return { ...plan, status: 'draft', batch: null, manifest: null, checked: [] }
      break
  }
  fail('현재 단계에서는 처리할 수 없습니다.')
}

// A returned checklist can only add confirmations to the same frozen load.
// Compare explicit fields so property order in a JSON export does not matter.
export function combineChecks(current, incoming) {
  if (
    !current.batch ||
    current.batch !== incoming.batch ||
    current.status !== 'locked' ||
    !['locked', 'done'].includes(incoming.status)
  )
    throw Error('같은 계획의 검수 파일만 합칠 수 있습니다.')
  const contents = (p) => [
    p.title,
    p.date,
    p.route,
    p.code,
    p.boxId,
    p.items.map((i) => [i.id, i.sku, i.name, i.l, i.w, i.h, i.kg, i.qty, i.rotate, i.stack, i.color]),
    p.boxes.map((b) => [b.id, b.name, b.l, b.w, b.h, b.maxKg, b.price]),
    manifest(p),
  ]
  if (JSON.stringify(contents(current)) !== JSON.stringify(contents(incoming)))
    throw Error('화물이나 장비 설정이 달라 검수 내역을 합칠 수 없습니다.')
  const checked = [...new Set([...current.checked, ...incoming.checked])]
  const valid = new Set(manifest(current).flatMap((bin) => bin.map(([id, index]) => id + ':' + index)))
  if (checked.some((id) => !valid.has(id))) throw Error('목록에 없는 화물입니다.')
  const added = checked.length - current.checked.length
  return { checked, added, shared: incoming.checked.length - added }
}

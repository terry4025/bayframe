import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildPrint } from '../app/print.js'

const box = { name: '20ft Dry', l: 5898, w: 2352, h: 2393, maxKg: 28200 }
const item = {
  id: 'desk',
  sku: 'D-01',
  name: '데스크',
  l: 1200,
  w: 1000,
  h: 950,
  kg: 445.5,
  qty: 4,
  color: '#f35b23',
}
const job = { title: '오사카 쇼룸', route: '부산항 → 오사카항', date: '2026-12-31', box, items: [item] }
const unit = (index, x, y, level) => ({
  ...item,
  index,
  x,
  y,
  z: (level - 1) * item.h,
  level,
  rotated: false,
})
const bin = (placements) => ({
  kg: placements.reduce((sum, p) => sum + p.kg, 0),
  volume: placements.reduce((sum, p) => sum + p.l * p.w * p.h, 0) / 1e9,
  placements,
})
const sheets = (html) => html.split('<section class="sheet">').slice(1)
const cells = (sheet) =>
  [...sheet.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].flatMap((m) => m[1].match(/<tr>[\s\S]*?<\/tr>/g))
const labels = (sheet) =>
  [...sheet.matchAll(/<text [^>]*>([\d·]+)<\/text>/g)].flatMap((m) => m[1].split('·').map(Number))

test('Bayframe prints the ordered work numbers on each stack even when the layers are interleaved', () => {
  const first = bin([unit(1, 0, 0, 1), unit(2, 0, 1000, 1), unit(3, 0, 0, 2), unit(4, 0, 1000, 2)])
  const html = buildPrint({ ...job, bins: [first], checked: new Set(['desk:2', 'desk:3']) })
  assert.match(html, /01·03<\/text>/)
  assert.match(html, /02·04<\/text>/)
  assert.match(html, /1,782 \/ 28,200 kg/)
  const rows = cells(html)
  assert.deepEqual(
    rows.map((row) => row.includes('확인 완료')),
    [false, true, true, false]
  )
  assert.match(rows[3], /0 \/ 1000 \/ 950/)
  assert.match(rows[3], /1200 × 1000 × 950/)
  assert.match(html, /출고 예정일/)
  assert.match(html, /화물 고정 방법과 현장 조건/)
})

test('Bayframe restarts work numbers per container but matches checks by SKU unit across containers', () => {
  const second = { ...unit(2, 0, 0, 1), l: 1000, w: 1200, rotated: true }
  const [a, b] = sheets(
    buildPrint({
      ...job,
      bins: [bin([unit(1, 0, 0, 1)]), bin([second])],
      checked: new Set(['desk:2']),
    })
  )
  assert.deepEqual(labels(a), [1])
  assert.deepEqual(labels(b), [1])
  assert.match(cells(a)[0], /미확인/)
  assert.match(cells(b)[0], /확인 완료/)
  assert.match(cells(b)[0], /90° 회전/)
  assert.match(cells(b)[0], /1000 × 1200 × 950/)
})

test('Bayframe repeats identifiers and diagrams without dropping or duplicating a unit across printed pages', () => {
  const name = 'W'.repeat(48)
  const sku = '표'.repeat(32)
  const placements = Array.from({ length: 500 }, (_, i) => ({
    ...unit(i + 1, Math.floor(i / 20) * 200, (i % 20) * 100, 1),
    l: 200,
    w: 100,
    kg: 1,
  }))
  const pages = sheets(
    buildPrint({
      ...job,
      items: [{ ...item, name, sku, qty: 500, l: 200, w: 100, kg: 1 }],
      bins: [bin(placements)],
    })
  )
  assert.ok(pages.length > 1)
  let next = 1
  for (const page of pages) {
    assert.ok(page.includes(job.title) && page.includes(job.route) && page.includes(job.date))
    const rows = cells(page)
    const here = rows.map((row) => {
      assert.ok(row.includes(name) && row.includes(sku))
      return Number(row.match(/<td><b>(\d+)<\/b><\/td>/)[1])
    })
    assert.deepEqual(
      here,
      rows.map(() => next++)
    )
    assert.deepEqual(
      labels(page).sort((a, b) => a - b),
      here
    )
  }
  assert.equal(next, 501)
})

test('Bayframe separates rejected units and their reasons from the load checklist', () => {
  const rejected = [
    { id: 'a', reason: 'dimensions', qty: 2 },
    { id: 'b', reason: 'weight', qty: 1 },
  ]
  const items = [
    item,
    { ...item, id: 'a', name: '긴 부품', l: 6500 },
    { ...item, id: 'b', name: '무거운 부품', kg: 30000 },
  ]
  const [plan, rejects] = sheets(buildPrint({ ...job, items, rejected, bins: [bin([unit(1, 0, 0, 1)])] }))
  assert.match(plan, /미적재 3개/)
  assert.doesNotMatch(plan, /긴 부품|무거운 부품/)
  assert.doesNotMatch(rejects, /확인 완료|미확인|출입문/)
  assert.match(cells(rejects)[0], /규격 또는 방향 제한/)
  assert.match(cells(rejects)[1], /허용 중량 초과/)
  assert.equal(sheets(buildPrint({ ...job, items, rejected, bins: [] })).length, 1)
})

test('Bayframe treats file fields as text and accepts only hex paint in the standalone document', () => {
  const dirty = '</title><script>alert(1)</script><img src=x onerror=1>'
  const html = buildPrint({
    ...job,
    title: dirty,
    route: dirty,
    date: dirty,
    box: { ...box, name: dirty },
    items: [{ ...item, name: dirty, sku: '"&\'', color: 'red"><script>evil()</script>' }],
    bins: [bin([unit(1, 0, 0, 1)])],
  })
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /&quot;&amp;&#39;/)
  assert.doesNotMatch(html, /<script|<img|evil\(\)/i)
  assert.match(html, /href="\.\/print\.css"/)
})

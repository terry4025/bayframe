import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlan, summarize, serialize, deserialize, transition } from '../app/model.js'
import { labelCode, readLabel } from '../app/scan.js'
import { buildLabels } from '../app/labels.js'
import decode from '../app/lib/reader.min.js'

const setup = () => {
  const p = createPlan(true)
  p.items[0].qty = 3
  const report = summarize(p.items, p.boxes[0])
  return { p, report, locked: transition(p, { type: 'lock' }, report) }
}

test('Bayframe detects duplicate scans across a file handoff and keeps a bin-specific identity', () => {
  const { p, report, locked } = setup()
  const id = labelCode(locked.batch, 1, 0)
  assert.match(id, /^BF1-[0-9A-F]{12}-02-01$/)
  assert.throws(() => readLabel(p, report, id))
  const scan = readLabel(locked, report, id.toLowerCase() + '\n')
  assert.equal(scan.bin, 1)
  assert.equal(scan.index, 0)
  assert.equal(scan.duplicate, false)
  const next = transition(locked, { type: 'toggle', ...scan }, report)
  const handoff = deserialize(serialize(next))
  assert.equal(readLabel(handoff, report, id).duplicate, true)
  assert.equal(readLabel(handoff, report, labelCode(locked.batch, 0, 0)).duplicate, false)
  assert.equal(handoff.checked.length, 1)
})

test('Bayframe rejects malformed input, unknown items and labels from older approved layouts', () => {
  const { p, report, locked } = setup()
  const old = labelCode(locked.batch, 0, 1)
  const revision = transition(transition(locked, { type: 'unlock' }, report), { type: 'lock' }, report)
  assert.throws(() => readLabel(revision, report, old), /변경 전/)
  assert.throws(
    () => readLabel(locked, report, labelCode(transition(p, { type: 'lock' }, report).batch, 0, 1)),
    /다른 계획/
  )
  for (const value of [
    old.slice(4),
    old + 'x',
    old.replace('-01-', '-001-'),
    'https://example.org',
    labelCode(locked.batch, 0, 500),
    labelCode(locked.batch, 2, 0),
    labelCode(locked.batch, -1, -1),
  ]) {
    assert.throws(() => readLabel(locked, report, value))
  }
  assert.equal(locked.checked.length, 0)
})

// Rasterize the actual horizontal bars in our vector labels and decode as a camera would.
function raster(svg) {
  const size = Number(svg.match(/viewBox="-4 -4 (\d+)/)[1])
  const px = 6,
    width = px * size
  const data = new Uint8ClampedArray(width * width * 4).fill(255)
  for (const [, x, y, n] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) {
    for (let dy = 0; dy < px; dy++)
      for (let dx = 0; dx < px * Number(n); dx++) {
        const i = ((4 + Number(y)) * px + dy) * width + (4 + Number(x)) * px + dx
        data.fill(0, i * 4, i * 4 + 3)
      }
  }
  return decode(data, width, width)?.data
}

test('Bayframe prints eight escaped, decodable labels per A4 page including the second container', async () => {
  const { p, report, locked } = setup()
  await assert.rejects(buildLabels(p, report))
  locked.title = '</div><img src=x onerror=alert(1)>'
  locked.items[0].sku = '&"<>'
  const html = await buildLabels(locked, report)
  assert.equal((html.match(/<section>/g) || []).length, 2)
  assert.doesNotMatch(html, /<img|<script/)
  assert.match(html, /&amp;&quot;&lt;&gt;/)
  const symbols = [...html.matchAll(/<svg .*?<\/svg>/g)]
  assert.equal(symbols.length, 16)
  const codes = symbols.map(([svg]) => raster(svg))
  assert.deepEqual(
    codes,
    report.bins.flatMap((b, i) => b.placements.map((_, j) => labelCode(locked.batch, i, j)))
  )
  assert.equal(new Set(codes).size, 16)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  combineChecks,
  compare,
  createPlan,
  deserialize,
  fork,
  metadata,
  matchesLayout,
  profile,
  serialize,
  summarize,
  transition,
  key,
} from '../app/model.js'

test('Bayframe calculates a full shipment before comparing prices, with a change of optimum after just one shelf', () => {
  const p = createPlan(true)
  const base = compare(p.items, p.boxes).best
  assert.equal(base.count, 1)
  assert.equal(base.total, 15)
  assert.equal(base.weight, 2724)
  assert.equal(base.cost, 960000)
  assert.equal(Math.round(base.fill * 1000), 599)
  p.items[0].qty += 1
  const { options, best } = compare(p.items, p.boxes)
  assert.deepEqual(
    options.map((o) => [o.total, o.weight, o.count, o.cost]),
    [
      [16, 3046, 2, 1920000],
      [16, 3046, 1, 1480000],
      [16, 3046, 1, 1650000],
    ]
  )
  assert.equal(best.box.id, 'dry40')
  assert.equal(options[0].cost - best.cost, 440000)
  // A configured rate should affect this plan only.
  p.boxes[2].price = 1070000
  assert.equal(compare(p.items, p.boxes).best.box.id, 'high40')
  assert.equal(createPlan(true).boxes[2].price, 1650000)
})

test('Bayframe excludes zero-load and partly rejected options and refuses to freeze an incomplete plan', () => {
  const p = createPlan(true)
  const empty = compare([], p.boxes)
  assert.equal(empty.best, undefined)
  assert.equal(empty.options[0].fill, 0)
  assert.throws(() => transition({ ...p, items: [] }, { type: 'lock' }, empty.options[0]))
  p.items[0].l = 6100
  p.boxes[0].price = 0
  const { options, best } = compare(p.items, p.boxes)
  assert.equal(options[0].blocked, 2)
  assert.equal(options[0].valid, false)
  assert.equal(best.box.id, 'dry40')
  for (const report of options) assert.throws(() => transition(p, { type: 'lock' }, report))
  p.items[0].kg = 48000
  assert.equal(compare(p.items, p.boxes).best, undefined)
})

test('Bayframe maintains distinct checks per unit across containers and locks completed work', () => {
  let p = createPlan(true)
  p.items[0].qty = 3
  const r = summarize(p.items, p.boxes[0])
  const apply = (type, bin, index) => {
    p = transition(p, { type, bin, index }, r)
  }
  assert.throws(() => apply('toggle', 0, 0))
  apply('lock')
  assert.throws(() => apply('lock'))
  assert.throws(() => apply('toggle', 1, -1))
  assert.throws(() => apply('toggle', 2, 0))
  apply('toggle', 0, 0)
  apply('toggle', 0, 0)
  assert.equal(p.checked.length, 0)
  r.bins[0].placements.forEach((_, i) => apply('toggle', 0, i))
  assert.throws(() => apply('done'))
  r.bins[1].placements.forEach((_, i) => apply('toggle', 1, i))
  assert.deepEqual(
    p.checked,
    r.bins.flatMap((b) => b.placements.map(key))
  )
  apply('done')
  assert.throws(() => apply('toggle', 0, 0))
  const batch = p.batch
  const copy = fork(p)
  assert.equal(copy.status, 'draft')
  assert.equal(copy.batch, null)
  assert.notEqual(copy.code, p.code)
  assert.equal(copy.checked.length, 0)
  apply('unlock')
  assert.equal(p.status, 'locked')
  assert.equal(p.checked.length, 16)
  assert.equal(p.batch, batch)
  apply('unlock')
  assert.equal(p.status, 'draft')
  assert.deepEqual(p.checked, [])
  apply('lock')
  assert.notEqual(p.batch, batch)
})

test('Bayframe pins the printed order on local reload and separates old labels from new plans', () => {
  const plan = createPlan(true)
  const report = summarize(plan.items, plan.boxes[0])
  const locked = transition(plan, { type: 'lock' }, report)
  const reopened = structuredClone(locked)
  assert.ok(matchesLayout(reopened, report))
  assert.ok(matchesLayout(deserialize(serialize(locked)), report))
  report.bins[0].placements.reverse()
  assert.equal(matchesLayout(reopened, report), false)
  assert.equal(matchesLayout({ ...reopened, manifest: undefined }, report), false)
  assert.equal(fork(reopened).manifest, null)
  assert.equal(transition(locked, { type: 'unlock' }, report).manifest, null)
  const before = JSON.parse(serialize(reopened))
  reopened.manifest[0].reverse()
  assert.throws(() => deserialize(serialize(reopened)), /순서/)
  assert.throws(() => combineChecks(locked, reopened), /달라/)
  assert.deepEqual(JSON.parse(serialize(locked)), before)
})

test('Bayframe handoff creates an independent record and rejects inconsistent layouts and invalid checks', () => {
  let p = createPlan(true)
  const r = summarize(p.items, p.boxes[0])
  p = transition(p, { type: 'lock' }, r)
  p = transition(p, { type: 'toggle', bin: 0, index: 2 }, r)
  const doc = serialize(p),
    copy = deserialize(doc)
  assert.notEqual(copy.id, p.id)
  assert.equal(serialize(copy), doc)
  const mutations = [
    (d) => {
      d.version++
    },
    (d) => {
      d.status = 'draft'
    },
    (d) => {
      d.status = 'done'
    },
    (d) => {
      d.status = 'toString'
    },
    (d) => {
      d.checked.push(d.checked[0])
    },
    (d) => {
      d.checked.push('ghost:11')
    },
    (d) => {
      d.batch = null
    },
    (d) => {
      d.items[0].color = 'url(/external)'
    },
    (d) => {
      d.items[1].id = d.items[0].id
    },
    (d) => {
      d.boxes[1].name = d.boxes[0].name
    },
    (d) => {
      d.boxes[1].id = d.boxId
    },
    (d) => {
      d.code = 'untrusted'
    },
    (d) => {
      d.manifest[0].reverse()
    },
    (d) => {
      d.manifest[0][0][3] += 1
    },
    (d) => {
      d.items[0].qty += 1
    },
  ]
  for (const change of mutations) {
    const d = JSON.parse(doc)
    change(d)
    assert.throws(() => deserialize(JSON.stringify(d)), change.toString())
  }
  for (const v of ['', '[]', 'null', '[]]']) assert.throws(() => deserialize(v))
  const empty = { ...createPlan(true), items: [] }
  assert.equal(serialize(deserialize(serialize(empty))), serialize(empty))
})

test('Bayframe accepts real calendar dates and numeric equipment bounds only', () => {
  const p = createPlan(true)
  assert.equal(metadata({ ...p, date: '2028-02-29' }).date, '2028-02-29')
  for (const date of ['2026-02-29', '28/04/26', '2027-11-31']) assert.throws(() => metadata({ ...p, date }))
  assert.throws(() => metadata({ ...p, route: ' ' }))
  const b = p.boxes[0]
  for (const bad of [
    { l: 0 },
    { l: 20001 },
    { w: 0.5 },
    { price: -1 },
    { price: '1e4' },
    { maxKg: 1.12 },
    { maxKg: true },
    { id: 'a/b' },
  ]) {
    assert.throws(() => profile({ ...b, ...bad }))
  }
  assert.deepEqual(profile({ ...b, maxKg: '3050.1', price: '0' }), { ...b, maxKg: 3050.1, price: 0 })
})

test('Bayframe combines only new checks from the same confirmed shipment, leaving sign-off to the operator', () => {
  const draft = createPlan(true)
  const r = summarize(draft.items, draft.boxes[0])
  const first = transition(draft, { type: 'lock' }, r)
  const toggle = (p, index) => transition(p, { type: 'toggle', bin: 0, index }, r)
  const a = toggle(toggle(first, 0), 1)
  const b = deserialize(serialize(toggle(toggle(first, 1), 2)))
  const merge = combineChecks(a, b)
  assert.equal(merge.shared, 1)
  assert.equal(merge.added, 1)
  assert.equal(merge.checked.length, 3)
  assert.equal(a.checked.length, 2)
  assert.equal(b.checked.length, 2)
  assert.equal(combineChecks({ ...a, checked: merge.checked }, b).added, 0)
  assert.throws(() => combineChecks(a, transition(draft, { type: 'lock' }, r)))
  assert.throws(() => combineChecks(a, { ...b, checked: ['ghost:1'] }))
  assert.throws(() => combineChecks(a, { ...b, status: 'draft' }))
  assert.throws(() => combineChecks({ ...a, status: 'done' }, b))
  b.items[0].name = '다른 품목'
  assert.throws(() => combineChecks(a, b), /화물이나 장비/)
})

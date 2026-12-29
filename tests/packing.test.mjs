import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pack } from '../app/packing.js'

const box = { id: '20', name: '20 FT', l: 5898, w: 2352, h: 2393, maxKg: 28000, price: 900000 }
const pallet = {
  id: 'A',
  sku: 'A',
  name: '팔레트',
  l: 1200,
  w: 800,
  h: 1000,
  kg: 240.1,
  qty: 11,
  rotate: true,
  stack: 1,
}
const other = (id, values) => ({ ...pallet, id, sku: id, ...values })

// Independent geometry checks. Test the final unit list rather than the
// solver's intermediate stacks or the order in which it chose its rectangles.
function verify(items, box, { bins, rejected }) {
  const rows = new Map(items.map((item) => [item.id, item]))
  const counts = new Map()
  for (const bin of bins) {
    const { placements } = bin
    assert.ok(placements.length > 0)
    let mass = 0,
      volume = 0,
      lastX = -1
    for (const [i, p] of placements.entries()) {
      const item = rows.get(p.id)
      const n = (counts.get(p.id) ?? 0) + 1
      assert.equal(p.index, n)
      counts.set(p.id, n)
      assert.equal(typeof p.rotated, 'boolean')
      assert.ok(item.rotate || !p.rotated)
      assert.equal(p.l, p.rotated ? item.w : item.l)
      assert.equal(p.w, p.rotated ? item.l : item.w)
      assert.equal(p.h, item.h)
      assert.equal(p.kg, item.kg)
      assert.ok([p.x, p.y, p.z].every((v) => Number.isInteger(v) && v >= 0))
      assert.ok(p.x + p.l <= box.l && p.y + p.w <= box.w && p.z + p.h <= box.h)
      assert.ok(p.x >= lastX)
      lastX = p.x
      assert.equal(p.z, (p.level - 1) * item.h)
      assert.ok(Number.isInteger(p.level) && p.level >= 1 && p.level <= item.stack)
      let supported = p.z === 0
      for (let j = 0; j < i; j++) {
        const q = placements[j]
        if (p.x >= q.x + q.l || q.x >= p.x + p.l || p.y >= q.y + q.w || q.y >= p.y + p.w) continue
        assert.ok(p.z >= q.z + q.h, 'same floor space needs vertical clearance and bottom-up order')
        assert.deepEqual([p.id, p.x, p.y, p.rotated], [q.id, q.x, q.y, q.rotated])
        if (p.z === q.z + q.h) supported = true
      }
      assert.ok(supported, 'no floating unit')
      mass += p.kg * 10
      volume += p.l * p.w * p.h
    }
    assert.equal(bin.kg, mass / 10)
    assert.ok(bin.kg <= box.maxKg)
    assert.equal(bin.volume, volume / 1e9)
  }
  const errors = []
  for (const r of items) {
    const fits = r.h <= box.h && ((r.l <= box.l && r.w <= box.w) || (r.rotate && r.w <= box.l && r.l <= box.w))
    if (fits && r.kg <= box.maxKg) assert.equal(counts.get(r.id), r.qty)
    else {
      assert.ok(!counts.has(r.id))
      errors.push({ id: r.id, qty: r.qty, reason: fits ? 'weight' : 'dimensions' })
    }
  }
  assert.deepEqual(rejected, errors)
}

test('Bayframe uses both orientations across a narrow bay and fills the gap along the wall', () => {
  for (const [l, w, qty] of [
    [5898, 800, 11],
    [12032, 800, 25],
    [5898, 1000, 10],
    [12032, 1000, 22],
  ]) {
    const cargo = [{ ...pallet, w, qty }],
      bay = { ...box, l }
    const result = pack(cargo, bay)
    verify(cargo, bay, result)
    assert.equal(result.bins.length, 1)
    assert.equal(pack([{ ...pallet, w, qty, rotate: false }], bay).bins.length, 2)
  }
  // Four 3:2 units fit in a 5:5 space with a square void at the centre.
  const cargo = [{ ...pallet, qty: 4 }],
    bay = { ...box, l: 2000, w: 2000 }
  const result = pack(cargo, bay)
  verify(cargo, bay, result)
  assert.equal(result.bins.length, 1)
  assert.equal(result.bins[0].placements.filter((p) => p.rotated).length, 2)
})

test('Bayframe rejects only impossible lines, never tips cargo and records all skipped quantities', () => {
  const cargo = [
    other('tall', { h: box.h + 1 }),
    other('long', { l: box.l + 1 }),
    other('wide', { l: 1200, w: 3000, qty: 1 }),
    other('locked', { w: 3000, rotate: false }),
    other('heavy', { kg: box.maxKg + 0.1 }),
    other('both', { kg: 50000, l: 20000 }),
  ]
  const result = pack(cargo, box)
  verify(cargo, box, result)
  assert.equal(result.bins[0].placements[0].rotated, true)
  assert.equal(result.rejected.length, 5)
  const impossible = cargo.filter((item) => item.id !== 'wide')
  assert.deepEqual(pack(impossible, box), { bins: [], rejected: result.rejected })
  assert.deepEqual(pack([], box), { bins: [], rejected: [] })
})

test('Bayframe applies whichever limit binds first and uses the last tenth of a kg', () => {
  const bay = { ...box, maxKg: 0.3, l: 2400, w: 800, h: 2000 }
  const cargo = [{ ...pallet, kg: 0.1, qty: 7, stack: 5 }]
  const result = pack(cargo, bay)
  verify(cargo, bay, result)
  assert.deepEqual(
    result.bins.map((b) => b.kg),
    [0.3, 0.3, 0.1]
  )
  assert.deepEqual(
    result.bins[0].placements.map((p) => p.level),
    [1, 2, 1]
  )
  for (const [stack, h, expected] of [
    [1, 2000, 7],
    [2, 3000, 4],
    [5, 3000, 3],
    [5, 5000, 2],
  ]) {
    const rows = [{ ...cargo[0], stack }],
      single = { ...bay, l: 1200, h, maxKg: 1 }
    const out = pack(rows, single)
    verify(rows, single, out)
    assert.equal(out.bins.length, expected)
  }
})

test('Bayframe combines heavy, small freight and light, bulky loads across trips without mixing stacks', () => {
  const bay = { ...box, l: 3200, w: 1000, h: 2000, maxKg: 1000 }
  const rows = [
    other('wide', { qty: 8, w: 1000, l: 2400, stack: 2, kg: 100 }),
    other('dense', { qty: 4, l: 800, w: 1000, kg: 800 }),
  ]
  const out = pack(rows, bay)
  verify(rows, bay, out)
  assert.deepEqual(
    out.bins.map((b) => b.kg),
    [1000, 1000, 1000, 1000]
  )
  const separate = [other('A', { qty: 1, stack: 2 }), other('B', { qty: 1, stack: 2 })]
  assert.equal(pack(separate, { ...bay, l: 1200 }).bins.length, 2)
})

test('Bayframe keeps dimensions, cargo, counts and loading order intact over varied manifests', () => {
  let state = 9347
  const roll = (n) => (state = (state * 16807) % 2147483647) % n
  for (let i = 0; i < 75; i++) {
    const bay = Object.freeze({
      ...box,
      l: 1800 + roll(11000),
      w: 1500 + roll(1400),
      h: 1400 + roll(1500),
      maxKg: (1000 + roll(70000)) / 10,
    })
    const rows = Object.freeze(
      Array.from({ length: 1 + roll(9) }, (_, j) =>
        Object.freeze(
          other('c' + j, {
            l: 100 + roll(2300),
            w: 150 + roll(1650),
            h: 180 + roll(1700),
            stack: roll(5) + 1,
            kg: (1 + roll(6700)) / 10,
            qty: roll(22) + 1,
            rotate: !!roll(2),
          })
        )
      )
    )
    const out = pack(rows, bay)
    verify(rows, bay, out)
    assert.deepEqual(pack(rows, bay), out)
  }
})

test('Bayframe handles 500 units and 40 lines, full dimensions, full payload and invalid inputs', () => {
  const rows = Array.from({ length: 40 }, (_, i) =>
    other(String(i), { l: 120 + i, w: 70 + i, h: 1, qty: i % 2 ? 12 : 13, kg: 0.1 })
  )
  const result = pack(rows, box)
  verify(rows, box, result)
  assert.equal(result.bins.length, 1)
  const huge = { ...box, l: 20000, w: 20000, h: 20000, maxKg: 50000 }
  const cargo = [{ ...pallet, ...huge, kg: 50000, qty: 500 }]
  assert.equal(pack(cargo, huge).bins.length, 500)
  for (const bad of [
    [...rows, pallet],
    [pallet, pallet],
    [{ ...pallet, qty: 250 }, other('B', { qty: 251 })],
  ]) {
    assert.throws(() => pack(bad, box), RangeError)
  }
  for (const invalid of [
    { l: 0 },
    { w: -1 },
    { h: 2.2 },
    { l: 20001 },
    { qty: 0 },
    { qty: 501 },
    { qty: 1.5 },
    { stack: 6 },
    { stack: 0 },
    { rotate: 'false' },
    { kg: NaN },
    { kg: Infinity },
    { kg: 0.09 },
    { kg: 0 },
    { kg: 50000.1 },
    { id: '' },
  ]) {
    assert.throws(() => pack([{ ...pallet, ...invalid }], box), RangeError)
  }
  for (const bad of [{ maxKg: 0 }, { maxKg: 456.78 }, { w: Infinity }, { h: 1.5 }, { l: -1 }]) {
    assert.throws(() => pack([pallet], { ...box, ...bad }), RangeError)
  }
})

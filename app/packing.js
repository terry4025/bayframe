// Bayframe. Length runs from the end wall (x = 0) to the door. Width is y,
// height is z. Use integer millimetres and tenths of a kg until the final report.
const within = (n, limit) => Number.isInteger(n) && n > 0 && n <= limit
const dimensions = (p) => p && [p.l, p.w, p.h].every((mm) => within(mm, 20000))
const weight = (kg) => typeof kg === 'number' && within(kg * 10, 500000)

function prepare(items, box) {
  if (!dimensions(box) || !weight(box.maxKg)) throw new RangeError('컨테이너 규격과 허용 중량을 확인해 주세요.')
  if (!Array.isArray(items) || items.length > 40) throw new RangeError('품목은 40종까지 등록할 수 있습니다.')
  const ids = new Set(),
    rows = [],
    rejected = []
  let total = 0
  for (const item of items) {
    if (
      !dimensions(item) ||
      !weight(item.kg) ||
      !within(item.stack, 5) ||
      !within(item.qty, 500) ||
      typeof item.rotate !== 'boolean' ||
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      ids.has(item.id)
    ) {
      throw new RangeError('품목 코드, 규격, 중량, 수량과 적재 조건을 확인해 주세요.')
    }
    ids.add(item.id)
    total += item.qty
    if (total > 500) throw new RangeError('화물은 모두 합해 500개까지 계산할 수 있습니다.')
    const { id, qty, l, w, h, kg } = item
    const faces = []
    if (l <= box.l && w <= box.w) faces.push({ l, w, rotated: false })
    if (item.rotate && l !== w && w <= box.l && l <= box.w) faces.push({ l: w, w: l, rotated: true })
    if (!faces.length || h > box.h) rejected.push({ id, qty, reason: 'dimensions' })
    else if (kg > box.maxKg) rejected.push({ id, qty, reason: 'weight' })
    else {
      const levels = Math.min(item.stack, Math.floor(box.h / h), Math.floor((box.maxKg * 10) / (kg * 10)))
      rows.push({ id, qty, h, kg, mass: kg * 10, levels, faces, area: l * w, span: Math.max(l, w) })
    }
  }
  return { rows, rejected }
}

// Maximal free rectangles may overlap. A new stack cuts through *all*
// intersecting rectangles, not just the one used to choose its position.
const covers = (a, b) => a.x <= b.x && a.y <= b.y && a.right >= b.right && a.top >= b.top
function subtract(free, stack) {
  const x0 = stack.x,
    x1 = x0 + stack.l,
    y0 = stack.y,
    y1 = y0 + stack.w
  const kept = [],
    strips = []
  for (const r of free) {
    const { x, y, right, top } = r
    if (x >= x1 || right <= x0 || y >= y1 || top <= y0) {
      kept.push(r)
      continue
    }
    if (x < x0) strips.push({ x, y, right: x0, top })
    if (y < y0) strips.push({ x, y, right, top: y0 })
    if (x1 < right) strips.push({ x: x1, y, right, top })
    if (y1 < top) strips.push({ x, y: y1, right, top })
  }
  // An unchanged rectangle cannot be inside a strip from a different parent.
  const unchanged = kept.length
  for (const strip of strips) {
    if (kept.some((r) => covers(r, strip))) continue
    for (let i = kept.length - 1; i >= unchanged; i--) {
      if (covers(strip, kept[i])) kept.splice(i, 1)
    }
    kept.push(strip)
  }
  return kept
}

const fits = [
  (r, f) => Math.min(r.right - r.x - f.l, r.top - r.y - f.w),
  (r) => (r.right - r.x) * (r.top - r.y),
  (r, f) => r.x + f.l,
  (r, f) => r.y + f.w,
  // Prefer contact with exterior walls to discover interlocking rows.
  (r, f, box) =>
    -(Number(r.x === 0) + Number(r.y === 0) + Number(r.x + f.l === box.l) + Number(r.y + f.w === box.w)),
  // Turn the first pallet across the bay to stagger two lanes. The other
  // lane may now have room to turn its last pallet next to the door.
  (r, f) => 2 * r.x + Number(r.x === 0 && r.y === 0 ? f.l > f.w : f.l < f.w),
]
const orders = [
  (a, b) => b.area - a.area || b.span - a.span,
  (a, b) => b.span - a.span || b.area - a.area,
  (a, b) => b.mass - a.mass || b.area - a.area,
  (a, b) => b.area * b.h * b.levels - a.area * a.h * a.levels,
]

function place(free, row, fit, box) {
  let best,
    score = Infinity
  for (const r of free) {
    for (const face of row.faces) {
      if (r.x + face.l > r.right || r.y + face.w > r.top) continue
      const next = fit(r, face, box)
      if (next < score || (next === score && (r.x < best.x || (r.x === best.x && r.y < best.y)))) {
        best = { x: r.x, y: r.y, ...face }
        score = next
      }
    }
  }
  return best
}

function layout(rows, box, fit, limit) {
  const bins = [],
    left = rows.map((row) => row.qty)
  let usedLength = 0,
    footprints = 0
  while (left.some(Boolean)) {
    if (bins.length >= limit) return null
    let free = [{ x: 0, y: 0, right: box.l, top: box.w }]
    let mass = 0,
      volume = 0,
      end = 0
    const stacks = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      while (left[i]) {
        // A partial stack can use the last few kg on this trip. Never split
        // a single unit, turn it on its side or balance it on another SKU.
        const count = Math.min(left[i], row.levels, Math.floor((box.maxKg * 10 - mass) / row.mass))
        if (!count) break
        const spot = place(free, row, fit, box)
        if (!spot) break
        free = subtract(free, spot)
        stacks.push({ row, spot, count })
        left[i] -= count
        mass += count * row.mass
        volume += count * row.area * row.h
        end = Math.max(end, spot.x + spot.l)
      }
    }
    bins.push({ stacks, kg: mass / 10, volume: volume / 1e9 })
    usedLength += end
    footprints += stacks.length
  }
  return { bins, usedLength, footprints }
}

// Keep earlier containers full when a plan needs several trips. Break ties
// by leaving space at the doors, then preferring fewer floor stacks.
function better(a, b) {
  if (!b) return true
  if (a.bins.length !== b.bins.length) return a.bins.length < b.bins.length
  for (let i = 0; i < a.bins.length; i++) {
    if (a.bins[i].volume !== b.bins[i].volume) return a.bins[i].volume > b.bins[i].volume
  }
  return a.usedLength < b.usedLength || (a.usedLength === b.usedLength && a.footprints < b.footprints)
}

function choose(rows, box) {
  // Even perfectly tiled stacks need this much floor area and payload.
  // If the first order reaches the bound, avoid re-solving hundreds of units.
  const area = rows.reduce((n, r) => n + Math.ceil(r.qty / r.levels) * r.area, 0)
  const mass = rows.reduce((n, r) => n + r.qty * r.mass, 0)
  const minimum = Math.ceil(Math.max(area / (box.l * box.w), mass / (box.maxKg * 10)))
  let best
  const tried = new Set()
  for (const order of orders) {
    const sorted = rows.slice().sort(order)
    const key = JSON.stringify(sorted.map((r) => r.id))
    if (tried.has(key)) continue
    tried.add(key)
    for (const fit of fits) {
      const next = layout(sorted, box, fit, best?.bins.length ?? Infinity)
      if (next && better(next, best)) best = next
    }
    if (best.bins.length === minimum) break
  }
  return best.bins
}

/** Plan one container type. Only units that cannot fit an empty box are rejected.
 * This is a geometric and gross cargo mass estimate, not a securing or axle-load check. */
export function pack(items, box) {
  const { rows, rejected } = prepare(items, box)
  const indices = new Map()
  const bins = choose(rows, box).map(({ stacks, kg, volume }) => {
    const placements = []
    for (const { row, spot, count } of stacks) {
      for (let i = 0; i < count; i++) {
        placements.push({ id: row.id, ...spot, z: i * row.h, h: row.h, kg: row.kg, level: i + 1 })
      }
    }
    placements.sort((a, b) => a.x - b.x || a.z - b.z || a.y - b.y)
    for (const p of placements) {
      p.index = (indices.get(p.id) ?? 0) + 1
      indices.set(p.id, p.index)
    }
    return { placements, kg, volume }
  })
  return { bins, rejected }
}

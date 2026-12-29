import { pack } from './packing.js'

// All three profiles and rates are editable planning assumptions in millimetres, kg and KRW.
// Each scenario uses one equipment type. No tariff or carrier data is fetched.
export const presets = [
  { id: 'dry20', name: '20ft Dry', l: 5898, w: 2352, h: 2390, maxKg: 28000, price: 960000 },
  { id: 'dry40', name: '40ft Dry', l: 12032, w: 2352, h: 2390, maxKg: 26500, price: 1480000 },
  { id: 'high40', name: '40ft High Cube', l: 12032, w: 2352, h: 2695, maxKg: 26300, price: 1650000 },
]
export const palette = ['#729cec', '#f9ae56', '#6ec5b1', '#c2a1e6', '#f48070', '#91b955', '#6bafcb', '#ac977f']
export const kg = (n) => Math.round(n * 10) / 10

export function sampleItems() {
  return [
    ['SH-120', '모듈 선반', 1280, 1100, 2010, 322, 2, 1],
    ['DP-110', '전시 테이블', 1190, 1080, 960, 214, 4, 2],
    ['CB-092', '수납장', 1130, 1050, 1540, 268, 2, 1],
    ['LT-084', '펜던트 조명', 1050, 1040, 840, 106, 4, 2],
    ['ST-056', '라운지 스툴', 960, 950, 710, 88, 3, 2],
  ].map(([sku, name, l, w, h, kg, qty, stack], i) => ({
    id: 'sample-' + i,
    sku,
    name,
    l,
    w,
    h,
    kg,
    qty,
    stack,
    rotate: i !== 0,
    color: palette[i],
  }))
}

export function summarize(items, box) {
  const { bins, rejected } = pack(items, box)
  const units = bins.flatMap((bin) => bin.placements)
  const volume = bins.reduce((sum, bin) => sum + bin.volume, 0)
  const weight = kg(bins.reduce((sum, bin) => sum + bin.kg, 0))
  const count = bins.length
  const blocked = rejected.reduce((sum, r) => sum + r.qty, 0)
  return {
    box,
    bins,
    rejected,
    count,
    blocked,
    volume,
    weight,
    total: units.length + blocked,
    fill: count ? (volume * 1e9) / box.l / box.w / box.h / count : 0,
    load: count ? weight / box.maxKg / count : 0,
    cost: count * box.price,
    valid: !blocked && count > 0,
  }
}

export function compare(items, boxes) {
  const options = boxes.map((box) => summarize(items, box))
  const best = options
    .filter((o) => o.valid)
    .sort((a, b) => a.cost - b.cost || a.count - b.count || b.fill - a.fill)[0]
  return { options, best }
}

// The portfolio and three isolated trials all use the planner's exact sample and price calculation.
export const SHELF_RANGE = { min: 1, max: 8 }
export function exampleLoad(n = 2) {
  const items = sampleItems()
  if (Number.isInteger(n) && n >= SHELF_RANGE.min && n <= SHELF_RANGE.max) items[0].qty = n
  return items
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strToU8, unzipSync, zipSync } from '../app/lib/formats.min.js'
import { readBook, writeBook } from '../app/lib/workbook.js'
import { planBook, readItems, templateBook, validateItems } from '../app/sheets.js'
import { pack } from '../app/packing.js'

const sku = {
  sku: '00042',
  name: '스피커, 오른쪽',
  l: 1000,
  w: 550,
  h: 750,
  kg: 80.2,
  qty: 3,
  stack: 2,
  rotate: true,
}
const file = (bytes) => new File([bytes], '화물.xlsx')
const csv = (text) => new File([text], '품목.CSV')
const heads = '품번,품명,길이(mm),폭(mm),높이(mm),중량(kg),수량,최대 적층,회전 허용'
const line = '00042,"스피커, 오른쪽","1,000",550,750,80.2,3,2,예'
const tabs = (bytes) =>
  Object.fromEntries(readBook('계획.xlsx', bytes).map((s) => [s.name, s.rows.map((r) => r.cells)]))

test('Bayframe checks UI entries and normalizes text without mutating IDs, colors or the original data', () => {
  const source = Object.freeze({ ...sku, sku: ' 00042 ', w: '550', kg: '80.20', id: 'a', color: '#3399ff' })
  assert.deepEqual(validateItems([source]), [{ ...sku, id: 'a', color: '#3399ff' }])
  assert.equal(source.w, '550')
  const max = {
    ...sku,
    sku: '가'.repeat(32),
    name: '나'.repeat(48),
    l: 20000,
    w: 1,
    h: 20000,
    kg: 50000,
    qty: 500,
    stack: 5,
    rotate: false,
  }
  assert.deepEqual(validateItems([max]), [max])
  assert.deepEqual(validateItems([{ ...sku, kg: 0.1 }])[0].kg, 0.1)
})

test('Bayframe rejects missing, malformed, unsafe and out-of-range item fields', () => {
  for (const [key, column, invalid] of [
    ['sku', /품번/, ['', 'a'.repeat(33), null, {}, 'A\u0000B']],
    ['name', /품명/, ['  ', '가'.repeat(49), '\uDFFF']],
    ['l', /길이/, [-1, 0, 20001, '1e3', '1,2', '0x44', '10mm', false, 50.5]],
    ['w', /폭/, ['2.01', ' ', NaN]],
    ['h', /높이/, [null, '1.3', Infinity]],
    ['kg', /중량/, [0, '1.01', '1.0000000000000000001', 50000.1, '무게', '1,5']],
    ['qty', /수량/, [0, 501, '2.5']],
    ['stack', /최대 적층/, [0, 6, '1.01']],
    ['rotate', /회전 허용/, ['', '90도', {}, -1, null]],
  ])
    for (const value of invalid) assert.throws(() => validateItems([{ ...sku, [key]: value }]), column)
  assert.throws(() => validateItems([]), /품목/)
  assert.throws(() => validateItems([sku, { ...sku, sku: ' 00042 ' }]), /2번 품목.*품번.*1번 품목/)
  assert.throws(() => validateItems([sku, { ...sku, sku: 'B', qty: 498 }]), /2번 품목.*수량.*500개/)
  assert.throws(() => validateItems(Array.from({ length: 41 }, (_, i) => ({ ...sku, sku: String(i) }))), /40종/)
})

test('Bayframe imports Korean and reordered English CSV, quoted fields, unit labels and leading zeroes', async () => {
  assert.deepEqual(await readItems(csv('\uFEFF' + heads + '\r\n' + line + '\r\n')), [sku])
  const en =
    'sep=;\r\nID;QTY;Width (mm);Height;Item name;Length;SKU;Weight (kg);Max stack;Rotate\r\n' +
    'ignore;3;550;750;스피커, 오른쪽;1000;00042;80.2;2;N'
  assert.deepEqual(await readItems(csv(en)), [{ ...sku, rotate: false }])
})

test('Bayframe points to the original row and column even with skipped rows, and stops ambiguous mapping', async () => {
  await assert.rejects(readItems(csv(heads + '\n\n' + line + '\n\n' + line)), /5행.*품번.*3행/)
  await assert.rejects(readItems(csv(heads + '\n\n' + line.replace('80.2', '80.22'))), /3행.*중량/)
  await assert.rejects(readItems(csv(heads.replace('길이(mm)', 'Length (cm)') + '\n' + line)), /1행.*길이/)
  await assert.rejects(readItems(csv(heads + ',SKU\n' + line + ',A')), /1행.*품번.*두 번/)
  await assert.rejects(readItems(csv(heads + '\n' + line.slice(0, -1))), /2행.*회전 허용/)
  await assert.rejects(readItems(csv(heads + '\n' + (line + '\n').repeat(41))), /42행.*40종/)
})

test('Bayframe rejects invalid uploads before parsing and reports unreadable workbooks in Korean', async () => {
  await assert.rejects(readItems(null), /XLSX/)
  await assert.rejects(readItems(new File([line], '송장.xls')), /XLSX/)
  await assert.rejects(readItems(csv('')), /비어/)
  await assert.rejects(
    readItems({
      name: '크다.xlsx',
      size: 8 * 1024 ** 2 + 1,
      arrayBuffer() {
        throw Error('unexpected read')
      },
    }),
    /8MB/
  )
  await assert.rejects(readItems(file('not Excel')), /XLSX/)
  await assert.rejects(readItems(file('PKbad')), /읽을 수 없습니다/)
})

test('Bayframe template stores kg as a number and formula-like, XML and zero-padded text as literal strings', async () => {
  const second = { ...sku, sku: '+00294', name: '=1+2 <&> _x005D_', kg: 4.1, rotate: false }
  const bytes = await templateBook([sku, second])
  assert.ok(bytes instanceof Uint8Array)
  assert.deepEqual(await readItems(file(bytes)), [sku, second])
  const sheets = tabs(bytes)
  assert.equal(sheets['품목'][0].join(','), heads)
  assert.equal(sheets['품목'][1][5], 80.2)
  assert.equal(sheets['품목'][2][5], 4.1)
  assert.equal(sheets['품목'][2][8], '아니요')
  assert.ok(sheets['작성 안내'].length > 1)
  const xml = new TextDecoder().decode(unzipSync(bytes)['xl/worksheets/sheet1.xml'])
  assert.doesNotMatch(xml, /<f[ >]/)
  assert.match(xml, /<c r="B3" t="inlineStr"/)
  const blank = await templateBook([])
  assert.deepEqual(tabs(blank)['품목'], [heads.split(',')])
  await assert.rejects(readItems(file(blank)), /품목/)
})

test('Bayframe reserves text columns in a blank template and in populated worksheets without changing defaults', async () => {
  const decode = (bytes) => new TextDecoder().decode(bytes)
  const plain = unzipSync(writeBook([{ name: '기본', headers: ['품번'], rows: [[42]] }]))
  assert.doesNotMatch(decode(plain['xl/styles.xml']), /numFmtId="49"/)
  assert.doesNotMatch(decode(plain['xl/worksheets/sheet1.xml']), /<col [^>]*style=/)
  for (const entries of [[], [sku]]) {
    const workbook = unzipSync(await templateBook(entries))
    const xml = decode(workbook['xl/worksheets/sheet1.xml'])
    const styles = decode(workbook['xl/styles.xml']).split('<cellXfs')[1].split('</cellXfs>')[0]
    const formats = [...styles.matchAll(/<xf numFmtId="(\d+)"/g)].map((m) => m[1])
    const textColumns = [...xml.matchAll(/<col min="(\d+)"[^>]*? style="(\d+)"/g)]
    assert.deepEqual(
      textColumns.map((m) => m[1]),
      ['1', '2']
    )
    assert.ok(textColumns.every((m) => formats[m[2]] === '49'))
    if (entries.length) assert.equal(formats[xml.match(/<c r="A2" t="inlineStr" s="(\d+)"/)[1]], '49')
  }
})

test('Bayframe surfaces Excel errors and formulas with no cached result instead of substituting zero', async () => {
  const original = unzipSync(await templateBook([sku]))
  const key = 'xl/worksheets/sheet1.xml',
    before = new TextDecoder().decode(original[key])
  for (const entry of ['<c r="F2"><f>1+1</f></c>', '<c r="F2" t="e"><v>#N/A</v></c>']) {
    original[key] = strToU8(before.replace(/<c r="F2".*?<\/c>/, entry))
    await assert.rejects(readItems(file(zipSync(original))), /2행.*중량/)
  }
})

test('Fractional measurement cells are opt-in, keeping Ledgerly exports unchanged', () => {
  const tab = { name: '금액', headers: ['정수', '소수', '식별자'], rows: [[1500, 1.2, '001']] }
  assert.deepEqual(tabs(writeBook([tab]))['금액'][1], [1500, '1.2', '001'])
  assert.deepEqual(tabs(writeBook([{ ...tab, decimalNumbers: true }]))['금액'][1], [1500, 1.2, '001'])
})

const box = { id: 'demo', name: '테스트', l: 600, w: 1200, h: 1600, maxKg: 300, price: 120000 }
const shipment = { title: '=SUM(1,2)', route: '부산 → 도쿄', date: '2026-12-21', box }
test('Bayframe produces a reusable, ordered multi-container plan with physical coordinates, exceptions and progress', async () => {
  const items = [
    { ...sku, id: 'a' },
    { ...sku, id: 'b', sku: '긴 화물', qty: 2, l: 1500 },
    { ...sku, id: 'c', sku: '무거운 화물', qty: 1, kg: 301 },
  ]
  const plan = pack(items, box)
  const checked = new Set(['a:2', 'a:3', 'stale:1'])
  const bytes = await planBook({ ...shipment, code: 'BF-2048', status: 'locked', items, ...plan, checked })
  const sheets = tabs(bytes),
    summary = Object.fromEntries(sheets['운송 요약'].slice(1))
  assert.deepEqual(Object.keys(sheets), ['운송 요약', '컨테이너별', '적재 작업표', '품목', '미적재'])
  assert.equal(summary['계획명'], shipment.title)
  assert.equal(summary['계획 번호'], 'BF-2048')
  assert.equal(summary['진행 상태'], '계획 확정')
  assert.equal(summary['출고 예정일'], shipment.date)
  assert.equal(summary['컨테이너 수(대)'], 2)
  assert.equal(summary['예상 운송비(원)'], 240000)
  assert.equal(summary['요청 수량(개)'], 6)
  assert.equal(summary['미적재 수량(개)'], 3)
  assert.equal(summary['확인 완료(개)'], 2)
  assert.equal(summary['배치 중량(kg)'], 240.6)
  assert.equal(summary['배치 부피(m³)'], 1.2375)
  assert.deepEqual(
    sheets['컨테이너별'].slice(1).map((row) => row.slice(0, 4)),
    [
      ['01', 2, 1, 1],
      ['02', 1, 1, 0],
    ]
  )
  assert.deepEqual(
    sheets['적재 작업표'].slice(1).map((row) => row.slice(0, 6)),
    [
      ['01', 1, '대기', '00042', sku.name, 1],
      ['01', 2, '완료', '00042', sku.name, 2],
      ['02', 1, '완료', '00042', sku.name, 3],
    ]
  )
  assert.deepEqual(sheets['적재 작업표'][2].slice(6), [80.2, 2, '90°', 550, 1000, 750, 0, 0, 750])
  assert.deepEqual(
    sheets['미적재'].slice(1).map((row) => row.slice(2, 4)),
    [
      [2, '내부 치수 초과'],
      [1, '허용 중량 초과'],
    ]
  )
  assert.deepEqual(
    await readItems(file(bytes)),
    items.map((item) => {
      const copy = { ...item }
      delete copy.id
      return copy
    })
  )
})

test('Bayframe distinguishes a plan with no eligible units from a completed plan, and refuses stale positions', async () => {
  const items = [{ ...sku, id: 'a' }]
  const plan = pack(items, box)
  const full = tabs(await planBook({ ...shipment, items, ...plan, checked: ['a:2'] }))
  assert.ok(!full['미적재'])
  assert.ok(!full['운송 요약'].some(([name]) => name === '진행 상태' || name === '계획 번호'))
  assert.equal(full['적재 작업표'][2][2], '완료')
  const wide = [{ ...items[0], l: 2100 }]
  const excluded = tabs(await planBook({ ...shipment, items: wide, ...pack(wide, box) }))
  assert.equal(excluded['적재 작업표'].length, 1)
  assert.equal(Object.fromEntries(excluded['운송 요약'])['부피 사용률(%)'], 0)
  await assert.rejects(planBook({ ...shipment, items, bins: [] }), /배치 결과/)
  await assert.rejects(planBook({ ...shipment, items: wide, ...plan }), /배치 결과/)
  plan.bins[0].placements[1].index = 1
  await assert.rejects(planBook({ ...shipment, items, ...plan }), /배치 결과/)
})

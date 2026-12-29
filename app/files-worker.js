import { readBook, writeBook } from './lib/workbook.js'
import { columns, validateItems } from './sheets.js'

const aliases = {
  sku: ['품목코드', '품목번호', '상품코드', 'sku', 'code', 'itemcode'],
  name: ['품목명', '상품명', '제품명', 'name', 'item', 'itemname'],
  l: ['길이', 'l', 'length', 'lengthmm', 'lmm'],
  w: ['폭', '너비', '너비mm', 'w', 'width', 'widthmm', 'wmm'],
  h: ['높이', 'h', 'height', 'heightmm', 'hmm'],
  kg: ['중량', '무게', '무게kg', 'kg', 'weight', 'weightkg', 'masskg'],
  qty: ['수량개', '개수', '수량ea', 'qty', 'quantity', 'count'],
  stack: ['최대적층단', '적층', '적층수', '최대단수', 'stack', 'maxstack', 'stacklimit'],
  rotate: ['회전', '회전여부', '회전가능', 'rotate', 'rotation', 'allowrotation', 'rotatable'],
}

const normalized = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-()[\]]/g, '')
const fields = new Map()
for (const [key, label] of Object.entries(columns)) {
  for (const alias of [label, ...aliases[key]]) fields.set(normalized(alias), key)
}

function importSheet(sheets) {
  // A saved plan has a summary before the editable items. Prefer its named item sheet.
  const sheet = sheets.find((s) => ['품목', 'items'].includes(normalized(s.name))) ?? sheets[0]
  const [head, ...rows] = sheet.rows
  const source = new Map()
  head.cells.forEach((label, index) => {
    const key = fields.get(normalized(label))
    if (!key) return
    if (source.has(key))
      throw Error(head.row + '행 · ' + columns[key] + ' 열이 두 번 나옵니다. 하나만 남겨 주세요.')
    source.set(key, index)
  })
  const missing = Object.keys(columns)
    .filter((key) => !source.has(key))
    .map((key) => columns[key])
  if (missing.length)
    throw Error(
      head.row + '행 · ' + missing.join(', ') + ' 열을 찾지 못했습니다. 품목 양식의 첫 행을 확인해 주세요.'
    )
  if (rows.length > 40) throw Error(rows[40].row + '행 · 품목은 최대 40종까지 등록할 수 있습니다.')
  const items = rows.map(({ cells }) => {
    const item = {}
    for (const [key, index] of source) item[key] = cells[index]
    return item
  })
  return validateItems(
    items,
    rows.map((r) => r.row)
  )
}

export async function processFile({ file, tabs }) {
  try {
    if (file) return importSheet(readBook(file.name, new Uint8Array(await file.arrayBuffer())))
    return writeBook(tabs.map((tab) => ({ ...tab, decimalNumbers: true })))
  } catch (error) {
    if (/[가-힣]/.test(error?.message)) throw error
    throw Error(
      file
        ? '파일을 읽을 수 없습니다. 엑셀에서 값만 남겨 XLSX 또는 UTF-8 CSV로 다시 저장해 주세요.'
        : '엑셀 파일을 만들지 못했습니다. 입력한 내용을 확인해 주세요.'
    )
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data }) => {
    try {
      const result = await processFile(data)
      self.postMessage({ result }, result instanceof Uint8Array ? [result.buffer] : [])
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}

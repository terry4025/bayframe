// Browser-only workbook adapter. It runs inside a short-lived module worker.
// Read values and cached formula results only. Never evaluate or export formulas.
import { unzipSync, zipSync, strToU8, SaxesParser, parseCSV } from './formats.min.js'

const MAX_ROWS = 10001,
  MAX_COLS = 180,
  MAX_CELLS = 300000
const invalid = (msg) => {
  throw new Error(msg)
}
const errorText = '파일을 읽지 못했습니다. Excel에서 XLSX 또는 UTF-8 CSV로 다시 저장해 주세요.'
const tooLarge = '파일이 큽니다. 표를 10,000행 · 180열 · 셀 30만 개 이내로 나눠 주세요.'
const isBlank = (v) => v == null || (typeof v === 'string' && !v.trim())
const clean = (name) => name.trim().replace(/[\u0000-\u001f]/g, '')
const decodeXML = (bytes) => {
  if (!bytes) invalid(errorText)
  return new TextDecoder(bytes[0] === 255 ? 'utf-16le' : bytes[0] === 254 ? 'utf-16be' : 'utf-8', {
    fatal: true,
  }).decode(bytes)
}
const localName = (name) => name.slice(name.lastIndexOf(':') + 1)
function xml(bytes, open, close, text) {
  const reader = new SaxesParser()
  reader.on('doctype', () => invalid(errorText))
  reader.on('error', () => invalid(errorText))
  reader.on('opentag', (tag) => open?.(localName(tag.name), tag.attributes))
  reader.on('closetag', (tag) => close?.(localName(tag.name)))
  if (text) {
    reader.on('text', text)
    reader.on('cdata', text)
  }
  reader.write(decodeXML(bytes)).close()
}
function letters(i) {
  let out = ''
  for (let p = i + 1; p > 0; p = Math.floor((p - 1) / 26))
    out = String.fromCharCode(65 + ((p - 1) % 26)) + out
  return out
}
function column(ref) {
  return [...(ref.match(/^[A-Z]+/)?.[0] || '')].reduce((i, c) => i * 26 + c.charCodeAt(0) - 64, 0) - 1
}
function unescapeText(v) {
  return v.replace(/_x([0-9a-f]{4})_/gi, (_, x) => String.fromCharCode(parseInt(x, 16)))
}

function readShared(bytes) {
  let shared = [],
    current = '',
    inText = false,
    phonetic = false
  if (!bytes) return shared
  xml(
    bytes,
    (tag) => {
      if (tag === 'si') current = ''
      if (tag === 'rPh') phonetic = true
      if (tag === 't' && !phonetic) inText = true
    },
    (tag) => {
      if (tag === 'rPh') phonetic = false
      if (tag === 't') inText = false
      if (tag === 'si') {
        if (shared.length >= MAX_CELLS) invalid(tooLarge)
        shared.push(unescapeText(current))
      }
    },
    (s) => {
      if (inText) current += s
    },
  )
  return shared
}
function readStyles(bytes) {
  let formats = new Map(),
    styles = [],
    inXfs = false
  if (!bytes) return styles
  xml(
    bytes,
    (tag, a) => {
      if (tag === 'numFmt') formats.set(a.numFmtId, a.formatCode ?? '')
      if (tag === 'cellXfs') inXfs = true
      if (inXfs && tag === 'xf') styles.push(formats.get(a.numFmtId) || '')
    },
    (tag) => {
      if (tag === 'cellXfs') inXfs = false
    },
  )
  return styles
}
function readCell(cell, shared, styles) {
  const { raw, type, style, formula } = cell
  if (type === 'e') return { issue: '오류가 있는 엑셀 셀입니다.' }
  if (formula && !raw) return { issue: '계산 결과가 없습니다. 엑셀에서 값으로 붙여 넣어 주세요.' }
  if (type === 's') {
    if (!raw || shared[Number(raw)] == null) invalid(errorText)
    return shared[Number(raw)]
  }
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE'
  if (type === 'inlineStr' || type === 'str') return unescapeText(raw)
  if (type === 'd') return raw.slice(0, 10)
  if (!raw) return ''
  const n = Number(raw)
  if (!Number.isFinite(n)) return raw
  if (Math.abs(n) >= 1e15) return { issue: '15자리를 넘는 숫자는 원본에서 텍스트로 저장해 주세요.' }
  // Preserve explicit zero padding (postal codes and phone numbers).
  const fmt = (styles[style] || '').split(';')[0].replace(/["\\]/g, '')
  if (/^[0 -]+$/.test(fmt) && Number.isInteger(n) && n >= 0) {
    const width = fmt.replace(/[^0]/g, '').length
    if (width > String(n).length && width < 64) return String(n).padStart(width, '0')
  }
  return n
}
function readWorksheet(bytes, shared, styles, budget) {
  const rows = []
  let cells,
    rowIndex = 0,
    cell = null,
    capture = false,
    phonetic = false,
    data = false
  xml(
    bytes,
    (tag, a) => {
      if (tag === 'sheetData') data = true
      if (!data) return
      if (tag === 'row') {
        cells = []
        rowIndex = Number(a.r || rowIndex + 1)
        if (!Number.isInteger(rowIndex) || rowIndex < 1) invalid(errorText)
      } else if (tag === 'c' && cells) {
        const i = a.r ? column(a.r) : cells.length
        if (i < 0 || i > 16383) invalid(errorText)
        cell = { raw: '', type: a.t, style: a.s, formula: false, i }
      } else if (cell) {
        if (tag === 'rPh') phonetic = true
        if (tag === 'f') cell.formula = true
        if (tag === 'v' || (tag === 't' && !phonetic)) capture = true
      }
    },
    (tag) => {
      if (tag === 'sheetData') data = false
      if (!data) return
      if (tag === 'rPh') phonetic = false
      if (tag === 'v' || tag === 't') capture = false
      if (tag === 'c' && cell) {
        const value = readCell(cell, shared, styles)
        if (!isBlank(value)) {
          if (cell.i >= MAX_COLS || ++budget.cells > MAX_CELLS) invalid(tooLarge)
          cells[cell.i] = value
        }
        cell = null
      }
      if (tag === 'row' && cells) {
        if (cells.length) {
          if (rows.length >= MAX_ROWS + 29) invalid(tooLarge)
          rows.push({ row: rowIndex, cells })
        }
        cells = null
      }
    },
    (s) => {
      if (capture && cell) cell.raw += s
    },
  )
  return rows
}
function readExcel(bytes) {
  if (bytes[0] !== 80 || bytes[1] !== 75)
    invalid('암호가 걸렸거나 XLSX 형식이 아닙니다. 암호를 해제한 XLSX로 저장해 주세요.')
  let size = 0,
    entries = 0
  const z = unzipSync(bytes, {
    filter: (entry) => {
      if (++entries > 4096) invalid(tooLarge)
      if (
        !/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(
          entry.name,
        )
      )
        return false
      size += entry.originalSize
      if (size > 48 * 1024 * 1024) invalid(tooLarge)
      return true
    },
  })
  const paths = new Map()
  if (z['xl/_rels/workbook.xml.rels']) {
    xml(z['xl/_rels/workbook.xml.rels'], (tag, a) => {
      if (tag === 'Relationship' && a.Target && a.TargetMode !== 'External') {
        const target = a.Target.startsWith('/') ? a.Target.slice(1) : 'xl/' + a.Target.replace(/^\.\//, '')
        paths.set(a.Id, target)
      }
    })
  }
  const tabs = []
  let epoch1904 = false
  xml(z['xl/workbook.xml'], (tag, a) => {
    if (tag === 'workbookPr') epoch1904 = ['1', 'true'].includes(a.date1904)
    if (tag === 'sheet' && a.state !== 'hidden' && a.state !== 'veryHidden') {
      const rid = Object.keys(a).find((key) => localName(key) === 'id')
      const path = paths.get(a[rid]) || (!paths.size ? 'xl/worksheets/sheet' + a.sheetId + '.xml' : '')
      if (!path.startsWith('xl/worksheets/') || !z[path]) return
      tabs.push({ name: unescapeText(a.name || '시트'), path })
    }
  })
  const shared = readShared(z['xl/sharedStrings.xml']),
    styles = readStyles(z['xl/styles.xml']),
    budget = { cells: 0 }
  return tabs
    .map(({ name, path }) => ({ name, epoch1904, rows: readWorksheet(z[path], shared, styles, budget) }))
    .filter((s) => s.rows.length)
}
function readCsv(bytes) {
  let text,
    enc = 'utf-8'
  if (bytes[0] === 255 && bytes[1] === 254) enc = 'utf-16le'
  if (bytes[0] === 254 && bytes[1] === 255) enc = 'utf-16be'
  try {
    text = new TextDecoder(enc, { fatal: true }).decode(bytes)
  } catch {
    try {
      text = new TextDecoder('euc-kr', { fatal: true }).decode(bytes)
    } catch {
      invalid('한글을 읽지 못했습니다. UTF-8 CSV로 저장해 주세요.')
    }
  }
  if (text.includes('\u0000')) invalid(errorText)
  const marker = text.match(/^sep=([,;\t])\r?\n/i)
  if (marker) text = text.slice(marker[0].length)
  const rows = []
  let index = marker ? 1 : 0,
    count = 0
  parseCSV(text, {
    delimiter: marker?.[1] || '',
    delimitersToGuess: [',', '\t', ';', '|'],
    transform: (v) => v.trim(),
    skipEmptyLines: false,
    dynamicTyping: false,
    step: ({ data, errors }) => {
      index++
      if (errors.some((x) => x.type === 'Quotes'))
        invalid('CSV 따옴표가 맞지 않습니다. ' + index + '번째 레코드를 확인해 주세요.')
      if (data.every(isBlank)) return
      count += data.length
      if (rows.length >= MAX_ROWS + 29 || data.length > MAX_COLS || count > MAX_CELLS) invalid(tooLarge)
      rows.push({ row: index, cells: data })
    },
  })
  return rows.length ? [{ name: 'CSV', rows }] : []
}
export function readBook(name, bytes) {
  if (bytes.length > 8 * 1024 * 1024) invalid('파일 한 개는 8MB까지 읽을 수 있습니다.')
  if (!bytes.length) invalid('파일이 비어 있습니다.')
  if (!/\.(csv|xlsx)$/i.test(name)) invalid('XLSX 또는 CSV 파일을 선택해 주세요.')
  const tabs = /\.csv$/i.test(name) ? readCsv(bytes) : readExcel(bytes)
  if (!tabs.length) invalid('읽을 수 있는 표가 없습니다. 숨겨진 시트를 열고 데이터가 있는지 확인해 주세요.')
  return tabs
}

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
function escapeXML(raw) {
  const value = String(raw)
  if (value.length > 32767)
    invalid('한 셀에 들어가는 글자가 너무 많습니다. 합포장을 끄거나 내용을 짧게 정리해 주세요.')
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/_x[0-9a-f]{4}_/gi, (m) => '_x005F_' + m.slice(1))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;')
}
function bookStyles(hasTextColumns) {
  const fonts = ['102F2A', 'FFFFFF'].map(
    (c) => '<font><sz val="10"/><color rgb="FF' + c + '"/><name val="맑은 고딕"/></font>',
  )
  const fills = ['073D37', 'F0F7F3'].map(
    (c) =>
      '<fill><patternFill patternType="solid"><fgColor rgb="FF' +
      c +
      '"/><bgColor indexed="64"/></patternFill></fill>',
  )
  const xfs = [
    [0, 0, 0],
    [1, 2, 0],
    [0, 0, 3],
    [0, 3, 0],
    [0, 3, 3],
    // Excel text format (@) for identifiers that users may enter with leading zeroes.
    ...(hasTextColumns ? [[0, 0, 49], [0, 3, 49]] : []),
  ].map(
    ([font, fill, num]) =>
      '<xf numFmtId="' +
      num +
      '" fontId="' +
      font +
      '" fillId="' +
      fill +
      '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>',
  )
  return (
    declaration +
    '<styleSheet xmlns="' +
    ns +
    '"><fonts count="2">' +
    fonts.join('') +
    '</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    fills.join('') +
    '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + xfs.length + '">' +
    xfs.join('') +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  )
}
function sheetXML({ rows, headers, widths = [], textColumns = [], decimalNumbers = false }) {
  const range = 'A1:' + letters(headers.length - 1) + (rows.length + 1)
  const columns = headers
    .map(
      (_, i) =>
        '<col min="' +
        (i + 1) +
        '" max="' +
        (i + 1) +
        '" width="' +
        (widths[i] || 18) + '"' +
        (textColumns.includes(i) ? ' style="5"' : '') +
        ' customWidth="1"/>',
    )
    .join('')
  const body = [headers, ...rows].map((row, j) => {
    const cells = row.map((v, i) => {
      if (v == null || v === '') return ''
      const address = letters(i) + (j + 1)
      const asText = textColumns.includes(i)
      // Only internal, validated numeric values are written as numbers.
      // All user text, including leading = + - @, is an OOXML inline string.
      if (!asText && typeof v === 'number' && Number.isSafeInteger(v))
        return '<c r="' + address + '" t="n" s="' + (j % 2 ? 2 : 4) + '"><v>' + v + '</v></c>'
      // Opt in for measured quantities. Keep General formatting so Excel doesn't hide fractions.
      if (!asText && decimalNumbers && Number.isFinite(v) && Math.abs(v) < 1e15)
        return '<c r="' + address + '" t="n" s="' + (j % 2 ? 0 : 3) + '"><v>' + v + '</v></c>'
      return (
        '<c r="' +
        address +
        '" t="inlineStr" s="' +
        (!j ? 1 : asText ? (j % 2 ? 5 : 6) : j % 2 ? 0 : 3) +
        '"><is><t xml:space="preserve">' +
        escapeXML(v) +
        '</t></is></c>'
      )
    })
    return '<row r="' + (j + 1) + '" ht="' + (j ? 21 : 27) + '" customHeight="1">' + cells.join('') + '</row>'
  })
  return (
    declaration +
    '<worksheet xmlns="' +
    ns +
    '"><dimension ref="' +
    range +
    '"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    columns +
    '</cols><sheetData>' +
    body.join('') +
    '</sheetData><autoFilter ref="' +
    range +
    '"/></worksheet>'
  )
}
function relationships(items) {
  return (
    declaration +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items
      .map(
        ([kind, target], i) =>
          '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' + kind + '" Target="' + target + '"/>',
      )
      .join('') +
    '</Relationships>'
  )
}
function sheetName(raw, used) {
  const base = [
    ...(clean(raw)
      .replace(/[\\/?*:[\]']/g, ' ')
      .trim() || '표'),
  ]
    .slice(0, 15)
    .join('')
  let name = base,
    i = 1
  while (used.has(name.toLowerCase())) name = base.slice(0, 24) + ' ' + ++i
  used.add(name.toLowerCase())
  return escapeXML(name)
}
export function writeBook(tabs) {
  const files = {},
    list = [],
    used = new Set(),
    links = [],
    types = []
  function addXml(path, data, kind) {
    files[path] = strToU8(data)
    if (kind) types.push('<Override PartName="/' + path + '" ContentType="' + type + kind + '+xml"/>')
  }
  tabs.forEach((tab, i) => {
    const path = 'worksheets/sheet' + (i + 1) + '.xml'
    list.push(
      '<sheet name="' + sheetName(tab.name, used) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>',
    )
    links.push(['worksheet', path])
    addXml('xl/' + path, sheetXML(tab), 'worksheet')
  })
  links.push(['styles', 'styles.xml'])
  addXml(
    'xl/workbook.xml',
    declaration +
      '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      list.join('') +
      '</sheets></workbook>',
    'sheet.main',
  )
  addXml('xl/styles.xml', bookStyles(tabs.some(tab => tab.textColumns?.length)), 'styles')
  addXml('_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']]))
  addXml('xl/_rels/workbook.xml.rels', relationships(links))
  addXml(
    '[Content_Types].xml',
    declaration +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      types.join('') +
      '</Types>',
  )
  return zipSync(files, { level: 4 })
}

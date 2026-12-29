// Each sheet travels with a specific load. Keep unit numbers identical to the
// planner and the Excel checklist, even when a vertical stack spans two sheets.
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c]
  )
const serial = (n) => String(n).padStart(2, '0')
const num = (n) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 1 })
const size = (p) => [p.l, p.w, p.h].map(Number).join(' × ')
const paint = (color) => (/^#[\da-f]{6}$/i.test(color) ? color : '#91a7ae')
const origin = (p) => [p.x, p.y, p.z].map(Number).join(' / ')
const isDone = (done, p) => done.has(`${p.id}:${p.index}`)

// Page capacity is measured in mm at A4 size. Reserve extra lines for long
// Korean names and part numbers instead of clipping them in the printout.
const lines = (text, perLine) => Math.max(1, Math.ceil(Array.from(String(text)).length / perLine))
const extra = (text, perLine, height) => (lines(text, perLine) - 1) * height

function paginate(rows, space) {
  const pages = []
  let left = 0
  for (const row of rows) {
    const height = 11.25 + extra(row.item.name, 14, 4.4) + extra(row.item.sku, 16, 4)
    if (left < height) {
      pages.push([])
      left = space
    }
    pages.at(-1).push(row)
    left -= height
  }
  return pages
}

// One scaled cell per footprint. An upper tier may be later than the next
// floor-level unit in the loading order, so label individual numbers, not ranges.
function floorPlan(box, rows) {
  const scale = Math.min(630 / box.l, 206 / box.w)
  const length = box.l * scale,
    width = box.w * scale,
    height = Math.max(80, width) + 56
  const x = (744 - length) / 2,
    y = (height - width) / 2
  const cells = new Map()
  for (const { p, order, item } of rows) {
    const key = [p.x, p.y, p.l, p.w].join('/')
    if (!cells.has(key))
      cells.set(key, {
        x: x + p.x * scale,
        y: y + p.y * scale,
        w: p.l * scale,
        h: p.w * scale,
        color: paint(item.color),
        numbers: [],
      })
    cells.get(key).numbers.push(order)
  }
  return { x, y, length, width, height, cells: [...cells.values()] }
}

// When a footprint is too small for a legible number, move its number into
// the margin. Allocate independent horizontal slots in each margin.
function leaders(labels, baseline) {
  labels.sort((a, b) => a.x - b.x || a.y - b.y)
  let left = 8
  for (const label of labels) {
    label.at = Math.max(left + label.width / 2, label.x)
    left = label.at + label.width / 2
  }
  let right = 736
  return labels
    .reverse()
    .map((label) => {
      const at = Math.min(label.at, right - label.width / 2)
      right = at - label.width / 2
      const end = baseline + (label.y > baseline ? 9 : -9)
      return `<path d="M${label.x} ${label.y}L${at} ${end}" stroke="#52656d" stroke-width=".9"/>
      <circle cx="${label.x}" cy="${label.y}" r="1.8"/>
      <text x="${at}" y="${baseline + 4}" font-size="12">${label.text}</text>`
    })
    .join('')
}

function drawing({ x, y, length, width, height, cells }, rows) {
  const active = new Set(rows.map((r) => r.order))
  const above = [],
    below = [],
    labels = []
  const cellsSvg = cells
    .map((cell) => {
      const list = cell.numbers.filter((n) => active.has(n))
      const draw = `x="${cell.x}" y="${cell.y}" width="${cell.w}" height="${cell.h}"`
      if (!list.length) return `<rect ${draw} fill="#eef1f1" stroke="#bdc7ca" stroke-width=".65"/>`
      const cx = cell.x + cell.w / 2,
        cy = cell.y + cell.h / 2
      const label = list.map(serial).join('·')
      // Tabular figures, with space for a separator and a gap to the stroke.
      const textWidth = label.length * 8.8 + 7
      if (cell.w >= textWidth && cell.h >= 19) {
        labels.push(
          `<text x="${cx}" y="${cy + 5}" font-size="${cell.w > textWidth * 1.35 && cell.h > 27 ? 15 : 13}">${label}</text>`
        )
      } else {
        const rail = cy < height / 2 ? above : below
        rail.push({ x: cx, y: cy, width: textWidth + 5, text: label })
      }
      return `<rect ${draw} fill="${cell.color}" fill-opacity=".26" stroke="#182126" stroke-width="1.15"/>`
    })
    .join('')
  const door = x + length,
    center = height / 2
  return `<svg class="plan" viewBox="0 0 744 ${height}" role="img" aria-label="안쪽 벽이 왼쪽, 출입문이 오른쪽인 적재 평면도" xmlns="http://www.w3.org/2000/svg">
    <g fill="#182126" text-anchor="middle" font-weight="700">
      <text x="${x - 27}" y="${center + 4}" font-size="12">안쪽</text>
      <text x="${door + 30}" y="${center + 4}" font-size="12">출입문</text>
      <rect x="${x}" y="${y}" width="${length}" height="${width}" fill="#fff"/>
      ${cellsSvg}
      <path d="M${door} ${y}H${x}v${width}H${door}" stroke="#182126" stroke-width="2.5" fill="none"/>
      <path d="M${door} ${y}v${width}" stroke="#f35b23" stroke-width="3" stroke-dasharray="7 3"/>
      ${leaders(above, 13)}${leaders(below, height - 13)}${labels.join('')}
    </g>
  </svg>`
}

function itemCell(item) {
  return `<td class="item"><span style="border-color:${paint(item.color)}"></span><b>${escape(item.name)}</b><small>${escape(item.sku)}</small></td>`
}

function loadRows(rows) {
  return `<table>
    <colgroup><col class="tick"><col class="order"><col><col class="level"><col class="point"><col class="dimensions"><col class="weight"></colgroup>
    <thead><tr><th>확인</th><th>순번</th><th class="item">품명 / 품번</th><th>단 · 방향</th>
      <th>위치 X / Y / Z</th><th>길이 × 폭 × 높이</th><th>중량 (kg)</th></tr></thead>
    <tbody>${rows
      .map(
        ({ order, p, item, done }) => `<tr>
      <td><span class="check" aria-label="${done ? '확인 완료' : '미확인'}">${done ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8l3 3 7-7" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>' : ''}</span></td>
      <td><b>${serial(order)}</b></td>${itemCell(item)}
      <td>${Number(p.level)}단<small>${p.rotated ? '90° 회전' : '기본'}</small></td>
      <td>${origin(p)}</td><td>${size(p)}</td><td>${num(p.kg)}</td>
    </tr>`
      )
      .join('')}</tbody>
  </table>`
}

function rejectedRows(rows) {
  return `<table class="reject">
    <colgroup><col><col class="order"><col class="dimensions"><col class="weight"><col class="reason"></colgroup>
    <thead><tr><th class="item">품명 / 품번</th><th>수량</th><th>길이 × 폭 × 높이 (mm)</th><th>개당 (kg)</th><th>미적재 사유</th></tr></thead>
    <tbody>${rows
      .map(
        ({ p, item }) => `<tr>${itemCell(item)}
      <td>${Number(p.qty)}</td><td>${size(item)}</td><td>${num(item.kg)}</td>
      <td>${p.reason === 'weight' ? '허용 중량 초과' : '규격 또는 방향 제한'}</td>
    </tr>`
      )
      .join('')}</tbody>
  </table>`
}

function pageBody({ bin, rows, plan, complete }, box) {
  const equipment = `<div><dt>${escape(box.name)}</dt><dd>내경 ${size(box)} mm</dd></div>`
  if (!bin) {
    return `<dl class="stats">${equipment}<div><dt>허용 중량</dt><dd>${num(box.maxKg)} kg</dd></div></dl>
      ${
        rows.length
          ? `<h2>다른 규격이나 포장 방법을 검토해 주세요.</h2>${rejectedRows(rows)}`
          : '<h2>적재할 화물이 없습니다.</h2>'
      }`
  }
  const volume = bin.volume > 0 && bin.volume < 0.01 ? '&lt; 0.01' : Number(bin.volume).toFixed(2)
  return `<dl class="stats">
    ${equipment}
    <div><dt>확인 / 전체</dt><dd>${complete} / ${bin.placements.length}개</dd></div>
    <div><dt>적재 / 허용 중량</dt><dd>${num(bin.kg)} / ${num(box.maxKg)} kg</dd></div>
    <div><dt>적재 부피</dt><dd>${volume} m³</dd></div>
  </dl>
  <h2>평면 배치도 <small>번호는 이 페이지의 적재 순번입니다. 같은 칸에서는 아랫단부터 쌓습니다.</small></h2>
  ${drawing(plan, rows)}
  <h2><span>적재 순서 &nbsp;${serial(rows[0].order)}–${serial(rows.at(-1).order)}</span> <small>좌표 기준 &nbsp; X 안쪽 벽 &nbsp; Y 도면 위쪽 벽 &nbsp; Z 바닥 &nbsp; · &nbsp; 단위 mm</small></h2>
  ${loadRows(rows)}`
}

export function buildPrint({ title, route, date, items, box, bins, rejected = [], checked = new Set() }) {
  const lookup = new Map(items.map((item) => [item.id, item]))
  const omitted = rejected.reduce((n, p) => n + p.qty, 0)
  const pages = []
  const space = 181 - extra(title, 21, 7.3) - extra(route, 33, 5) - extra(box.name, 16, 4.5)
  bins.forEach((bin, i) => {
    const rows = bin.placements.map((p, index) => ({
      p,
      order: index + 1,
      item: lookup.get(p.id),
      done: isDone(checked, p),
    }))
    const complete = rows.filter((r) => r.done).length
    const plan = floorPlan(box, rows)
    for (const part of paginate(rows, space - plan.height / 4)) {
      pages.push({ bin, index: i + 1, rows: part, plan, complete })
    }
  })
  const skipped = rejected.map((p) => ({ p, item: lookup.get(p.id) }))
  for (const part of paginate(skipped, space + 14)) pages.push({ rows: part })
  if (!pages.length) pages.push({ rows: [] })

  return `<!doctype html>
<html lang="ko"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=800">
  <title>${escape(title)} · 적재 작업지시서</title>
  <link rel="stylesheet" href="./print.css">
</head><body>
${pages
  .map(
    (page, i) => `<section class="sheet">
  <header>
    <div class="brand"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#f35b23" d="M0 1h15l7 7H7zM0 9h6v14H0zm8 1h15v6H8zm0 8h15v5H8z"/></svg>Bayframe</div>
    <b>적재 작업지시서</b>
    <span>출고 예정일 &nbsp; ${escape(date || '미정')}</span>
  </header>
  <div class="heading">
    <div><h1>${escape(title)}</h1><div class="route">${escape(route)}</div></div>
    <div class="identifier">${page.bin ? `컨테이너 <b>${serial(page.index)}</b> / ${serial(bins.length)}` : `미적재 <b>${omitted}</b>개`}</div>
  </div>
  ${pageBody(page, box)}
  <footer>
    <div class="sign">
      <b>${page.bin && omitted ? `미적재 ${omitted}개 · 별지 참조` : '현장 확인'}</b>
      <span>작업자</span><span>확인자</span>
    </div>
    <div class="notice">
      <span>치수와 중량 기준의 참고용 배치입니다. 실제 적재 전 장비, 화물 고정 방법과 현장 조건을 확인하세요.</span>
      <b>${serial(i + 1)} / ${serial(pages.length)}</b>
    </div>
  </footer>
</section>`
  )
  .join('')}
</body></html>`
}

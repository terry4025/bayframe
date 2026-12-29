import qrcode from './lib/writer.min.js'
import { labelCode } from './scan.js'
import { escape, sizeOf } from './panels.js'
import { num, two } from './model.js'

export function symbol(code) {
  const qr = qrcode(0, 'M')
  qr.addData(code, 'Alphanumeric')
  qr.make()
  const n = qr.getModuleCount()
  const d = []
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue
      const start = x
      while (x + 1 < n && qr.isDark(y, x + 1)) x++
      const length = x - start + 1
      d.push(`M${start} ${y}h${length}v1h-${length}Z`)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${n + 8} ${n + 8}" role="img" aria-label="${escape(code)}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="white"/><path d="${d.join('')}" fill="black"/></svg>`
}

export async function buildLabels(plan, report) {
  if (!plan.batch || plan.status === 'draft' || !report.valid) throw Error('계획을 확정한 뒤 라벨을 인쇄하세요.')
  const byId = new Map(plan.items.map((i) => [i.id, i]))
  const rows = []
  for (const [bin, b] of report.bins.entries()) {
    for (const [index, unit] of b.placements.entries()) {
      const i = byId.get(unit.id)
      const code = labelCode(plan.batch, bin, index)
      rows.push(`<article>
        <header><b>Bayframe</b><span>${escape(plan.code)} / ${escape(plan.date)}</span></header>
        <div class="destination">${escape(plan.title)}</div>
        <div class="main">
          <div><strong>${two(bin + 1)} — ${two(index + 1)}</strong>
          <p>컨테이너 · 적재 순번</p>
          <h2>${escape(i.name)}</h2>
          <p class="sku">${escape(i.sku)}</p>
          </div>
          ${symbol(code)}
        </div>
        <footer>${sizeOf(i)} mm &nbsp; / &nbsp; ${num(i.kg)} kg &nbsp; / &nbsp; ${unit.level}단</footer>
        <code>${code}</code>
      </article>`)
      if (rows.length % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  const pages = []
  for (let i = 0; i < rows.length; i += 8) pages.push('<section>' + rows.slice(i, i + 8).join('') + '</section>')
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=800">
    <title>${escape(plan.title)} · 화물 라벨</title>
    <link rel="stylesheet" href="./labels.css"></head><body>${pages.join('')}</body></html>`
}

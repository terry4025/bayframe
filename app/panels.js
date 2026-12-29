import { num, two, key, statuses } from './model.js'

export const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
export const icon = (name, size = 18) =>
  `<svg width="${size}" height="${size}" class="icon" aria-hidden="true"><use href="./icons.svg#${name}"/></svg>`
export const action = (id, value = '') => `data-action="${id}" data-value="${escape(value)}"`
export const tool = (id, glyph, title, value = '', extra = '') =>
  `<button type="button" class="square" ${action(id, value)} aria-label="${escape(title)}" title="${escape(title)}" ${extra}>${icon(glyph)}</button>`
export const btn = (id, label, glyph = '', cls = '', value = '', extra = '') =>
  `<button type="button" class="btn ${cls}" ${action(id, value)} ${extra}>${glyph ? icon(glyph, 16) : ''}${escape(label)}</button>`
export const money = (n) => '₩' + num(n)
const pct = (n) => num(Math.round(n * 1000) / 10) + '%'
export const sizeOf = (o) => [o.l, o.w, o.h].map(num).join(' × ')
export const statBadge = (p) =>
  `<span class="status ${p.status}">${p.status === 'locked' && p.checked.length ? '검수 중' : statuses[p.status]}</span>`
export const shape = (
  i,
  small = false
) => `<svg class="case-icon" aria-hidden="true" viewBox="0 0 46 46" style="color:${i.color}" width="${small ? 32 : 43}" height="${small ? 32 : 43}">
  <path d="M3 12 23 2l20 10v22L23 44 3 34Z" fill="currentColor"/>
  <path d="M3 12 23 2l20 10-20 10Z" fill="#fff" opacity=".4"/>
  <path d="M23 22 43 12v22L23 44Z" fill="#13223d" opacity=".2"/>
  <path d="m10 15.5 20-10m-20 10v22m7-18.5L37 9M17 19v22" fill="none" stroke="#152338" stroke-width="1.5" opacity=".76"/>
  <path d="m28 26 9-4.5v7L28 33Z" fill="#fff"/>
  <path d="m30 28 5-2.5" stroke="#343947" stroke-width="1.5"/>
</svg>`

export function header(s) {
  const { plan: p, mode, report: r } = s
  const draft = p.status === 'draft',
    complete = p.status === 'done'
  const tabs = [
    ['plan', 'box', '적재 계획'],
    ['compare', 'chart-column', '운송비 비교'],
    ['field', 'clipboard-check', '현장 검수'],
  ]
  const nav = tabs
    .map(
      ([id, glyph, text]) =>
        `<button ${action('mode', id)} ${mode === id ? 'aria-current="page"' : ''}>${icon(glyph)}${text}</button>`
    )
    .join('')
  const utility = `<button class="lib-btn" ${action('library')}>${icon('folder-open')}계획 보관함</button><span class="bar"></span>${tool('help', 'circle-help', '사용 안내')}<button aria-label="새 계획" class="create" ${action('new')}>${icon('plus', 16)}<span>새 계획</span></button>`
  const title = `<div class="heading-copy">
    <div class="project-label"><span class="code">${escape(p.code)}</span>${statBadge(p)}${p.sample ? '<span class="example">예시 데이터</span>' : ''}</div>
    <div class="plan-name"><h1>${escape(p.title)}</h1>${draft ? tool('meta', 'pencil', '계획 정보 수정') : ''}</div>
    <div class="sub"><span>${icon('ship', 16)}${escape(p.route)}</span><span>${icon('calendar-days', 15)}${p.date.replaceAll('-', '. ')}</span></div>
  </div>`
  const primary = draft
    ? btn('lock', '계획 확정', 'check', 'primary', '', r.valid ? '' : 'disabled')
    : complete
      ? btn('copy-plan', '복사해서 새 계획', 'copy', 'primary')
      : mode !== 'field'
        ? btn('mode', '현장 검수', 'clipboard-check', 'primary', 'field')
        : btn(
            'done',
            '검수 완료',
            'check-check',
            'primary',
            '',
            !s.error && p.checked.length === r.total ? '' : 'disabled'
          )
  const actions = `<div class="head-controls">
    <div class="icons">${draft ? tool('undo', 'undo-2', '실행 취소', '', s.canUndo ? '' : 'disabled') + tool('redo', 'redo-2', '다시 실행', '', s.canRedo ? '' : 'disabled') : tool('unlock', 'lock-open', '계획 수정 또는 검수 재개')}${tool('history', 'history', '변경 기록')}</div>
    ${draft && mode === 'plan' ? btn('upload', '엑셀 불러오기', 'file-up', 'uploader', '', 'aria-label="엑셀 불러오기" title="엑셀 불러오기"') : ''}
    ${btn('export', '내보내기', 'download')}${primary}
  </div>`
  return { nav, utility, heading: title + actions }
}

export function notice(s) {
  if (s.error)
    return `<div class="notice">${icon('triangle-alert')}<span>${escape(s.error)} 계획 파일로 내려받아 변경 내용을 보관하세요.</span>${btn('download-plan', '파일 저장')}</div>`
  if (s.mode === 'compare') return ''
  const r = s.report
  if (r.blocked)
    return `<div class="notice">${icon('triangle-alert')}<span>규격이나 허용 중량을 넘는 화물 ${r.blocked}개가 빠졌습니다. 목록에서 해당 품목을 수정하거나 장비를 변경하세요.</span>${btn('mode', '다른 규격 비교', 'arrow-right', '', 'compare')}</div>`
  return ''
}

export function plotTop(s) {
  const r = s.report,
    b = r.box
  return `<div class="container-menu">
    <button ${action('profiles')} class="choose" aria-label="장비 선택, ${escape(b.name)}">${icon('container', 22)}<span>${escape(b.name)}</span>${icon('chevron-down', 15)}</button>
    ${
      r.count > 1
        ? `<div class="pages">${tool('bin', 'chevron-left', '이전 컨테이너', -1, s.bin === 0 ? 'disabled' : '')}
      <button ${action('bins')} title="컨테이너 선택">${two(s.bin + 1)} <span>/ ${two(r.count)}</span></button>
      ${tool('bin', 'chevron-right', '다음 컨테이너', 1, s.bin === r.count - 1 ? 'disabled' : '')}</div>`
        : ''
    }
  </div>
  <div class="views" role="group" aria-label="배치도 보기">
    <button ${action('view', '3d')} aria-pressed="${s.view === '3d'}" ${s.unavailable ? 'disabled' : ''}>${icon('box', 16)}3D</button>
    <button ${action('view', 'top')} aria-pressed="${s.view === 'top'}">${icon('layers', 16)}평면</button>
  </div>`
}

export function plotTools(s) {
  return `<div class="tools">
    ${
      s.view === '3d'
        ? `<div>${tool('camera', 'plus', '확대', 'in')}${tool('camera', 'minus', '축소', 'out')}${tool('camera', 'rotate-ccw', '시점 초기화', 'reset')}</div>
    <div>${tool('toggle-open', 'box', s.open ? '컨테이너 벽 표시' : '컨테이너 벽 숨기기', '', 'aria-pressed="' + s.open + '"')}${tool('measure', 'ruler', '치수 표시', '', 'aria-pressed="' + s.measure + '"')}</div>`
        : ''
    }
    <div>${tool('expand', s.full ? 'minimize' : 'maximize', s.full ? '원래 크기' : '크게 보기')}</div>
    </div>`
}

export function overlay(s) {
  const p = s.placements[s.unit]
  const item = s.plan.items.find((x) => x.id === (p?.id ?? s.item))
  const help = s.view === 'top' ? '안쪽 벽에서 출입문 순으로 표시' : '드래그하여 회전'
  if (item)
    return `<div class="picked">${shape(item, true)}<div><b>${p ? '#' + two(s.unit + 1) + ' · ' : ''}${escape(item.name)}</b><small>${p ? p.level + '단 · ' + (p.rotated ? '90° 회전' : '기본 방향') : escape(item.sku) + ' · ' + item.qty + '개'} · ${num(item.kg)} kg</small></div>${tool('unpick', 'x', '선택 해제')}</div>`
  return `<div class="hint">${icon(s.view === 'top' ? 'arrow-right' : 'rotate-3d', 16)}${help}</div>`
}

export function timeline(s) {
  const n = s.placements.length
  if (!n)
    return `<div class="empty-line">${s.report.blocked ? '현재 장비에 맞는 화물이 없습니다.' : '품목을 추가하면 여기에 배치됩니다.'}</div>`
  return `<div class="timeline">
    <button class="play" ${action('play')} title="적재 순서 재생" aria-label="적재 순서 재생">${icon('play', 17)}</button>
    <label for="sequence">적재 순서</label>
    <input id="sequence" aria-label="적재 순서" type="range" min="0" max="${n}" value="${Math.ceil(s.progress)}" step="1">
    <output for="sequence" id="sequenceText"></output>
    <div class="steps">${tool('step', 'chevron-left', '이전 화물', -1)}${tool('step', 'chevron-right', '다음 화물', 1)}</div>
  </div>`
}

export function stats(s) {
  const r = s.report,
    total = r.total - r.blocked
  const delta = s.best && r.valid ? r.cost - s.best.cost : 0
  const unit = (v, suffix) => `${v}<small>${suffix}</small>`
  const meter = (v, c) => `<div class="meter"><i style="width:${v * 100}%;background:${c}"></i></div>`
  return `<div class="stats" aria-label="전체 컨테이너 합계">
    <div><span>${icon('boxes', 16)}적재 수량</span><b>${unit(num(total), ' / ' + num(r.total) + '개')}</b>
        <p>${r.blocked ? '미적재 ' + r.blocked + '개' : '컨테이너 ' + num(r.count) + '대'}</p></div>
    <div><span>${icon('box', 16)}부피 사용률</span><b>${unit(pct(r.fill), num(r.volume) + ' m³')}</b>${meter(r.fill, 'var(--orange)')}</div>
    <div><span>${icon('weight', 16)}총중량</span><b>${unit(num(r.weight), 'kg')}</b>${meter(r.load, '#405575')}<span class="sr">허용 중량의 ${pct(r.load)}</span></div>
    <button ${action('mode', 'compare')}><span>${icon('chart-column', 16)}예상 운송비 ${icon('arrow-up-right', 15)}</span>
      <b>${r.blocked ? '산출 보류' : money(r.cost)}</b><p class="${delta > 0 ? 'saving' : ''}">${r.blocked ? '미적재 화물 확인' : delta > 0 ? money(delta) + ' 절감 가능' : '대당 ' + money(r.box.price)}</p></button>
  </div>`
}

function cargoRow(s, i) {
  const rejected = s.report.rejected.find((x) => x.id === i.id)
  const current = s.item === i.id || s.placements[s.unit]?.id === i.id
  const name = escape(i.name)
  return `<li class="cargo-row ${rejected ? 'rejected' : ''}" data-current="${current}">
    <button class="pick" ${action('item', i.id)} aria-pressed="${current}" title="${name} · ${escape(i.sku)} 위치 보기">
      ${shape(i)}
      <span class="item-copy"><b>${name}</b><span class="dims">${sizeOf(i)}</span><small>${rejected ? (rejected.reason === 'weight' ? '중량 초과' : '규격 초과') : num(i.kg) + ' kg · ' + (i.stack === 1 ? '단층' : '최대 ' + i.stack + '단')}</small></span>
    </button>
    ${
      s.plan.status === 'draft'
        ? `<div class="qty">
      ${tool('less', 'minus', i.name + ' 수량 줄이기', i.id, i.qty <= 1 ? 'disabled' : '')}
      <b>${i.qty}</b>${tool('more', 'plus', i.name + ' 수량 늘리기', i.id, s.report.total >= 500 ? 'disabled' : '')}
    </div>${tool('edit', 'pencil', i.name + ' 수정', i.id)}`
        : `<b class="count">${i.qty}개</b>${tool('edit', 'info', i.name + ' 규격 보기', i.id)}`
    }
  </li>`
}

export function inventory(s) {
  const { plan: p, report: r } = s
  return `<div class="panel-title"><h2 id="side-title">화물 목록 <sup>${p.items.length}</sup></h2>
    ${p.status === 'draft' ? btn('add', '품목 추가', 'plus', 'compact', '', p.items.length === 40 ? 'disabled' : '') : statBadge(p)}
    </div><div class="list-title"><span>품명 · 규격 (mm)</span><span>수량</span></div>
    ${
      p.items.length
        ? `<ul class="scroll cargo-list">${p.items.map((i) => cargoRow(s, i)).join('')}</ul>`
        : `<div class="empty">${icon('package-plus', 38)}<b>첫 화물을 추가해 주세요.</b><p>품목을 입력하거나 엑셀 파일을 불러올 수 있습니다.</p>${btn('upload', '엑셀 불러오기', 'file-up')}</div>`
    }
    <div class="panel-bottom">
     ${r.blocked ? `<span class="alert-text">${icon('circle-alert', 17)}미적재 ${r.blocked}개</span>` : `<span>총 ${num(r.total)}개 · ${num(r.weight)} kg</span>`}
     ${p.status === 'draft' ? btn('profiles', '장비 설정', 'sliders-horizontal', 'plain') : btn('mode', '검수표 보기', 'clipboard-list', 'plain', 'field')}
    </div>`
}

export function checklist(s) {
  const p = s.plan,
    count = p.checked.length,
    total = s.report.total
  const draft = p.status === 'draft',
    done = p.status === 'done'
  const locked = !draft && !done
  const items = new Map(p.items.map((i) => [i.id, i]))
  const checked = new Set(p.checked)
  const rows = s.placements
    .map((v, k) => {
      const i = items.get(v.id),
        name = escape(i.name)
      const on = checked.has(key(v))
      return `<li class="check-row" data-on="${on}" data-current="${s.unit === k}">
      <button ${action('inspect', k)} aria-pressed="${s.unit === k}" title="${name} 위치 보기">
        <b class="seq">${two(k + 1)}</b><i class="swatch" style="background:${i.color}"></i>
        <span class="item-copy"><b>${name} <em>${v.level}단</em></b>
        <span>${escape(i.sku)} · ${v.rotated ? '90° 회전' : '기본 방향'} · ${num(v.kg)} kg</span></span>
      </button>
      <button role="checkbox" aria-label="${k + 1}번 ${name} 검수" aria-checked="${on}" ${action('check', k)} ${!locked ? 'disabled' : ''}><span>${icon('check', 16)}</span></button>
    </li>`
    })
    .join('')
  return `<div class="panel-title"><h2 id="side-title">현장 검수</h2><span class="check-total">${count} / ${total}개</span>
   ${locked ? btn('scan', 'QR 검수', 'scan-line', 'compact', '', s.error ? 'disabled' : '') : ''}</div>
  <div class="check-progress"><div class="meter"><i style="width:${total ? (100 * count) / total : 0}%"></i></div>
  <span>${draft ? '계획을 확정하면 검수를 시작할 수 있습니다.' : done ? '모든 화물의 검수가 끝났습니다.' : '화물을 눌러 위치를 찾고, 확인한 화물을 체크하세요.'}</span></div>
  <ol class="scroll field-list">${rows || '<li class="empty">확인할 화물이 없습니다.</li>'}</ol>
  <div class="panel-bottom">${checklistFooter(s, checked)}</div>`
}

export function checklistFooter(s, checked = new Set(s.plan.checked)) {
  const draft = s.plan.status === 'draft',
    done = s.plan.status === 'done'
  const pending = (v) => !checked.has(key(v))
  const index = s.placements.findIndex(pending)
  const nextBin = index < 0 ? s.report.bins.findIndex((b) => b.placements.some(pending)) : s.bin
  const next = index === -1 ? '다음 컨테이너' : two(index + 1) + '번 검수'
  return `${btn('print', '작업표 인쇄', 'printer', 'plain', '', s.report.total ? '' : 'disabled')}
    ${
      draft
        ? btn('lock', '계획 확정', 'check', 'primary', '', s.report.valid ? '' : 'disabled')
        : done
          ? btn('export', '내보내기', 'download', 'primary')
          : nextBin < 0
            ? s.error
              ? btn('download-plan', '파일 저장', 'download', 'primary')
              : btn('done', '검수 완료', 'check-check', 'primary')
            : btn(
                index === -1 ? 'to-bin' : 'check',
                next,
                index === -1 ? 'arrow-right' : 'check',
                'primary',
                index === -1 ? nextBin : index
              )
    }`
}

function miniature(r, items) {
  const box = r.box,
    ratio = Math.max(box.l / 323, box.w / 119)
  const w = box.l / ratio,
    h = box.w / ratio
  const cargo = r.bins[0]?.placements ?? []
  const parts = cargo
    .filter((p) => !p.z)
    .map(
      (p) =>
        `<rect fill="${items.get(p.id).color}" stroke="white" stroke-width="1" x="${p.x / ratio}" y="${p.y / ratio}" width="${p.l / ratio}" height="${p.w / ratio}" rx="1.7"/>`
    )
    .join('')
  return `<svg aria-hidden="true" viewBox="0 0 355 149"><g transform="translate(${(355 - w) / 2} ${(149 - h) / 2})">
    <rect x="-4" y="-4" width="${w + 8}" height="${h + 8}" fill="#fff" stroke="#46505c" rx="3" stroke-width="2"/>
    ${parts}<path d="M${w + 4} 0v${h}" stroke="#f36529" stroke-width="5" stroke-dasharray="7 3"/>
    </g></svg>`
}

export function comparison(s, prioritizeBest = false) {
  const { plan: p, report: current, options, best } = s
  const items = new Map(p.items.map((i) => [i.id, i]))
  const delta = best && current.valid ? current.cost - best.cost : 0
  const msg = best
    ? delta
      ? `${escape(best.box.name)} 선택 시 <strong>${money(delta)}</strong> 절감`
      : `${escape(best.box.name)} ${best.count}대 · <strong>${money(best.cost)}</strong>`
    : '전체 화물을 실을 수 있는 규격이 없습니다.'
  const card = (o) => {
    const bestOption = o === best
    const b = o.box,
      selected = o === current
    const diff = o.cost - (best?.cost || 0)
    return `<article class="option ${bestOption ? 'best' : ''}">
      <div class="option-top"><h3>${escape(b.name)}</h3>${bestOption ? '<span class="best-label">최저 비용</span>' : ''}
        ${p.status === 'draft' ? tool('profile', 'sliders-horizontal', b.name + ' 제원과 운송비 수정', b.id) : ''}</div>
      <div class="capacity">${sizeOf(b)} mm</div>
      <div class="map">${miniature(o, items)}<span>${o.count > 1 ? '첫 번째 컨테이너' : '평면 배치도'}</span></div>
      <div class="price"><strong>${o.valid ? money(o.cost) : '산출 보류'}</strong><span class="${o.blocked ? 'alert-text' : ''}">${o.valid ? (diff ? '최저가 대비 +' + money(diff) : '전체 화물 적재 가능') : o.blocked ? '미적재 ' + o.blocked + '개' : '화물 없음'}</span></div>
      <dl><div><dt>필요 대수</dt><dd>${o.valid ? o.count + '대' : '—'}</dd></div>
      <div><dt>대당 운송비</dt><dd>${money(b.price)}</dd></div>
      <div><dt>허용 중량 / 대</dt><dd>${num(b.maxKg)} kg</dd></div>
      <div><dt>부피 사용률</dt><dd>${o.valid ? pct(o.fill) : '—'}</dd></div></dl>
      ${
        selected
          ? btn('mode', '현재 계획 보기', 'check', 'selected-option', 'plan')
          : p.status === 'draft'
            ? btn(
                'apply',
                b.name + ' 적용',
                'arrow-right',
                bestOption ? 'primary' : '',
                '' + b.id,
                o.valid ? '' : 'disabled'
              )
            : btn('fork-apply', '새 계획으로 비교', 'copy', '', b.id)
      }
    </article>`
  }
  const cards = prioritizeBest && best ? [best, ...options.filter((o) => o !== best)] : options
  return `<div class="compare-head"><div><p>${p.items.length}개 품목 · 화물 ${current.total}개 기준</p>
    <h2>${current.total ? msg : '운송비를 비교할 화물이 없습니다.'}</h2></div>
    ${btn('profiles', '장비 설정', 'sliders-horizontal')}</div>
    <div class="options">${cards.map(card).join('')}</div>
    <p class="explain">${icon('info', 16)}<span>장비마다 한 가지 규격만 사용합니다. 대당 운송비에 필요한 대수를 곱해, 모든 화물을 실을 수 있는 배치안끼리 비교합니다. 기본 운송비는 예시이며 실제 운임이나 추가 요금은 반영하지 않습니다.</span></p>`
}

// Footprint groups preserve the real stacking order. Dimensions and placement coordinates
// stay in millimetres throughout, so the same plan is usable without WebGL.
export function floorPlan(s) {
  const b = s.report.box,
    lookup = new Map(s.plan.items.map((i) => [i.id, i]))
  const rows = new Map()
  const width = 810,
    height = 365
  const scale = Math.min((width - 86) / b.l, (height - 80) / b.w)
  const w = b.l * scale,
    h = b.w * scale
  for (const [k, p] of s.placements.entries()) {
    if (k >= s.progress) break
    const code = p.x + '-' + p.y
    if (!rows.has(code)) rows.set(code, [])
    rows.get(code).push(k)
  }
  const blocks = [...rows.values()]
    .map((arr) => {
      const n = arr[0],
        p = s.placements[n]
      const i = lookup.get(p.id)
      const active = arr.includes(s.unit) || s.item === p.id
      const done = arr.every((j) => s.plan.checked.includes(key(s.placements[j])))
      const x = p.x * scale,
        y = p.y * scale,
        bw = p.l * scale,
        bh = p.w * scale,
        cx = x + bw / 2,
        cy = y + bh / 2
      let code = arr.map((j) => two(j + 1)).join('·')
      if (bw < code.length * 9) code = two(n + 1) + (arr.length > 1 ? '…' : '')
      const label = escape(i.name) + ' · ' + arr.map((j) => j + 1 + '번').join(', ')
      return `<g ${action('footprint', arr.join(','))} role="button" tabindex="0" aria-label="${label}" opacity="${active || (!s.item && s.unit == null) ? 1 : 0.43}">
      <title>${label}</title><rect x="${x + 1.5}" y="${y + 1.5}" width="${Math.max(1, bw - 3)}" height="${Math.max(1, bh - 3)}" rx="4" fill="${i.color}" stroke="${active ? '#18263a' : '#26334524'}" stroke-width="${active ? 2.5 : 1}"/>
      ${bh > 15 && bw > 18 ? `<text x="${cx}" y="${cy + (bh > 61 ? -2 : 5)}" font-size="${Math.min(17, (bw / code.length) * 1.35)}">${code}</text>` : ''}
      ${bh > 61 && bw > 48 ? `<text x="${cx}" y="${cy + 18}" font-size="13" font-weight="500">${done ? '검수 완료' : bw > i.sku.length * 9 ? escape(i.sku) : arr.length + '단'}</text>` : ''}
    </g>`
    })
    .join('')
  return `<svg viewBox="0 0 ${width} ${height}" role="group" aria-label="적재 순번 평면도"><g transform="translate(${(width - w) / 2} ${(height - h) / 2})">
    <rect x="-5" y="-5" width="${w + 10}" height="${h + 10}" fill="#fff" stroke="#37465a" stroke-width="3" rx="4"/>
    <text x="-24" y="${h / 2}" font-size="14" transform="rotate(-90 -24 ${h / 2})">안쪽</text>
    <text x="${w + 28}" y="${h / 2}" font-size="14" transform="rotate(90 ${w + 28} ${h / 2})">출입문</text>
    <path d="M${w + 5} 0v${h}" stroke="#f36529" stroke-width="6" stroke-dasharray="14 5"/>
    <text x="${w / 2}" y="${h + 29}" font-size="15" font-weight="500">${num(b.l)} × ${num(b.w)} mm</text>
    ${blocks}</g></svg>`
}

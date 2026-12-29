import { escape, action, tool, btn, icon, shape, statBadge, money, sizeOf } from './panels.js'
import { num, palette, key, two } from './model.js'
import { labelCode } from './scan.js'

const hint = (t) => `<p class="help">${t}</p>`
const text = (name, title, value = '', len = 56, placeholder = '') =>
  `<label class="input">${title}<input name="${name}" required maxlength="${len}" placeholder="${placeholder}" value="${escape(value)}"></label>`
const numeric = (name, title, value = '', max = 20000, step = 1, min = 1) =>
  `<label class="input">${title}<input name="${name}" type="number" inputmode="${step === 1 ? 'numeric' : 'decimal'}" min="${min}" max="${max}" step="${step}" required value="${escape(value)}"></label>`
const dimensions = (i) =>
  `<div class="three">${numeric('l', '길이 (mm)', i.l)}${numeric('w', '폭 (mm)', i.w)}${numeric('h', '높이 (mm)', i.h)}</div>`
const stamp = (time) =>
  new Date(time).toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const option = (
  actionId,
  glyph,
  name,
  summary,
  disabled = false,
  value = ''
) => `<button class="menu-option" type="button" ${action(actionId, value)} ${disabled ? 'disabled' : ''}>
  ${icon(glyph, 22)}<span><b>${name}</b><small>${summary}</small></span>${icon('chevron-right', 16)}</button>`
export function form(id, title, body, submit = '', extra = '', danger = false) {
  return `<form data-form="${id}" autocomplete="off">
    <div class="modal-head"><h2 id="modal-title">${title}</h2>${tool('close', 'x', '닫기')}</div>
    <div class="modal-content">${body}</div>
    <p id="error" class="error" role="alert" hidden></p>
    ${
      submit
        ? `<div class="modal-actions">${extra}${btn('close', '취소', '', 'plain')}
    <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${submit}</button></div>`
        : ''
    }
  </form>`
}

export function meta(p, isNew) {
  return form(
    isNew ? 'new' : 'meta',
    isNew ? '새 적재 계획' : '계획 정보',
    text('title', '계획명', p.title, 56, '예) 오사카 쇼룸 집기 출고') +
      text('route', '운송 구간', p.route, 56, '예) 부산항 → 오사카항') +
      `<label class="input">출고 예정일<input name="date" type="date" required value="${p.date}"></label>` +
      (isNew ? `<label class="check"><input type="checkbox" name="sample">예시 화물 5종으로 시작</label>` : ''),
    isNew ? '계획 만들기' : '저장'
  )
}

export function itemEditor(s, i) {
  const edit = !!i
  const p = i ?? { color: palette[s.plan.items.length % palette.length], qty: 1, stack: 1, rotate: true }
  const read = s.plan.status !== 'draft'
  const dim = dimensions(p)
  const content = `<fieldset ${read ? 'disabled' : ''}>
      <div class="pair">${text('sku', '품번', p.sku, 32, '예) SH-120')}${text('name', '품명', p.name, 48, '예) 모듈 선반')}</div>
      ${dim}
      <div class="three">${numeric('kg', '개당 중량 (kg)', p.kg, 50000, 0.1, 0.1)}
      ${numeric('qty', '수량 (개)', p.qty, 500)}
      <label class="input">최대 적층<select name="stack">${[1, 2, 3, 4, 5].map((j) => `<option value="${j}" ${j === p.stack ? 'selected' : ''}>${j === 1 ? '1단만' : j + '단'}</option>`).join('')}</select></label></div>
      <label class="check"><input type="checkbox" name="rotate" ${p.rotate ? 'checked' : ''}>바닥에서 90° 회전 허용</label>
      <div class="colors" role="group" aria-label="구분 색상">${[...new Set([...palette, p.color])].map((c, j) => `<label style="--paint:${c}"><input name="color" type="radio" value="${c}" aria-label="색상 ${j + 1}" ${c === p.color ? 'checked' : ''}><span>${icon('check', 16)}</span></label>`).join('')}</div>
    </fieldset>`
  return form(
    'item',
    read ? '화물 정보' : edit ? '품목 수정' : '품목 추가',
    content + hint('포장과 받침대를 포함한 외곽 치수와 중량을 입력하세요. 같은 품번끼리만 쌓습니다.'),
    read ? '' : edit ? '수정 완료' : '품목 추가',
    edit ? btn('remove-item', '삭제', 'trash-2', 'remove', p.id) : ''
  )
}

export function profiles(s) {
  const { plan: p, report: r } = s,
    editable = p.status === 'draft'
  const list = s.options
    .map((o) => {
      const b = o.box
      return `<div class="choose-profile">
      <button type="button" ${action('apply', b.id)} aria-pressed="${b.id === r.box.id}" ${editable ? '' : 'disabled'}>
        ${icon(b.id === r.box.id ? 'circle-check' : 'container', 21)}<span><b>${escape(b.name)}</b><small>${sizeOf(b)} mm<br>최대 ${num(b.maxKg)} kg · 대당 ${money(b.price)}</small></span>
      </button>${editable ? tool('profile', 'pencil', b.name + ' 수정', b.id) : ''}</div>`
    })
    .join('')
  return form(
    'profiles',
    '장비 선택',
    hint(
      editable
        ? '이번 계획에 사용할 규격을 선택하세요. 기본 치수와 운송비는 예시입니다.'
        : '확정된 계획입니다. 규격을 바꾸려면 계획을 복사하세요.'
    ) +
      `<div class="profile-list">${list}</div>` +
      (editable
        ? btn('profile', '새 규격 추가', 'plus', 'full', '', p.boxes.length >= 6 ? 'disabled' : '')
        : btn('copy-plan', '계획 복사', 'copy', 'full'))
  )
}

export function profileEditor(p, b) {
  const box = b ?? {}
  return form(
    'profile',
    b ? '장비 설정' : '새 규격 추가',
    text('name', '장비명', box.name, 22, '예) 5톤 윙바디') +
      dimensions(box) +
      `<div class="pair">${numeric('maxKg', '허용 중량 (kg)', box.maxKg, 50000, 0.1)}
    ${numeric('price', '대당 운송비 (원)', box.price, 999999999, 1, 0)}</div>` +
      hint('포장 여유를 뺀 내부 유효 치수를 입력하세요. 장비 설정은 이 계획에만 적용됩니다.'),
    '저장',
    b && p.boxId !== b.id ? btn('remove-box', '규격 삭제', 'trash-2', 'remove', b.id) : ''
  )
}

export function bins(s) {
  return form(
    'bins',
    '컨테이너 이동',
    `<div class="menu-list">${s.report.bins
      .map((b, k) =>
        option(
          'to-bin',
          k === s.bin ? 'circle-check' : 'container',
          '컨테이너 ' + two(k + 1),
          b.placements.length +
            '개 · ' +
            num(b.kg) +
            ' kg · ' +
            num(b.volume) +
            ' m³ · 검수 ' +
            b.placements.filter((x) => s.plan.checked.includes(key(x))).length +
            '개',
          false,
          k
        )
      )
      .join('')}</div>`
  )
}

export function fileForm(planFile) {
  return form(
    'upload',
    planFile ? '계획 파일 열기' : '화물 목록 불러오기',
    `<label class="drop" id="drop">${icon(planFile ? 'file-up' : 'file-spreadsheet', 32)}
    <b>파일을 끌어 놓거나 선택하세요</b>
    <span>${planFile ? 'Bayframe 계획 파일 (.json) · 최대 1 MB' : 'XLSX, CSV · 최대 8 MB'}</span>
    <input type="file" id="upload" accept="${planFile ? '.json' : '.xlsx,.csv'}" aria-label="가져올 파일 선택"></label>` +
      (planFile
        ? hint(
            '현재 검수 중인 계획과 일치하면 검수 내역을 합칠 수 있습니다. 다른 계획은 별도로 엽니다. 발신자를 확인한 파일만 사용하세요.'
          )
        : hint(
            '첫 행에 품번, 품명, 길이(mm), 폭(mm), 높이(mm), 중량(kg), 수량, 최대 적층, 회전 허용을 넣어 주세요. 최대 40개 품목, 총 500개까지 가능합니다.'
          ) +
          hint(
            '중량은 소수 첫째 자리까지, 최대 적층은 1~5단, 회전은 예 또는 아니요로 입력하세요. XLSX는 품목 또는 Items 시트를 먼저 읽습니다.'
          ) +
          `<div class="pair">${btn('blank', '빈 엑셀 양식', 'download')}${btn('example', '예시 파일', 'download')}</div>`) +
      hint('파일은 이 브라우저에서만 처리합니다.')
  )
}

export function importPreview(rows, filename, count) {
  return form(
    'replace',
    '불러올 화물 확인',
    hint(
      escape(filename) + ' · ' + rows.length + '개 품목 · 화물 ' + rows.reduce((n, i) => n + i.qty, 0) + '개'
    ) +
      `<ul class="import-list">${rows.map((i) => `<li>${shape(i, true)}<div><b>${escape(i.name)}</b><small>${escape(i.sku)} · ${sizeOf(i)} mm · ${num(i.kg)} kg</small></div><strong>${i.qty}개</strong></li>`).join('')}</ul>` +
      hint(
        count
          ? '현재 품목 ' + count + '종을 새 목록으로 교체합니다. 계획을 확정하기 전에는 실행 취소할 수 있습니다.'
          : '이 목록으로 배치안을 계산합니다.'
      ),
    count ? '목록 교체' : '불러오기'
  )
}

export function exportsMenu(s) {
  const empty = !s.plan.items.length
  return form(
    'export',
    '내보내기',
    `<div class="menu-list">` +
      option('excel', 'file-spreadsheet', '적재 작업표 · XLSX', '운송 요약, 배치 좌표, 품목과 검수 내역', empty) +
      option('print', 'printer', '작업지시서 · 인쇄 / PDF', '컨테이너별 평면도와 현장용 체크리스트', empty) +
      option(
        'labels',
        'qr-code',
        '개별 화물 라벨 · QR',
        s.plan.batch ? '확정한 화물마다 검수용 코드 한 장씩, A4에 8개' : '계획을 확정하면 인쇄할 수 있습니다.',
        !s.plan.batch
      ) +
      option('items', 'boxes', '화물 목록 · XLSX', '치수와 수량을 수정해 다시 불러올 수 있는 표', empty) +
      option(
        'download-plan',
        'file-down',
        '계획 파일 · JSON',
        '다른 기기에서 같은 계획과 검수 상태를 이어서 작업'
      ) +
      `</div>` +
      hint(
        '계획 파일은 보관함의 ‘파일 열기’로 불러옵니다. 같은 확정 파일로 나눠 검수했다면 원래 계획에서 회신 파일을 열어 검수 내역을 합칠 수 있습니다.'
      )
  )
}

export function library(s, plans) {
  return form(
    'library',
    '계획 보관함',
    `<div class="pair">${btn('new', '새 계획', 'plus', 'primary')}${btn('load-plan', '파일 열기', 'file-up')}</div>
    <label class="input"><span class="sr">계획명 또는 구간 검색</span><input id="find" type="search" placeholder="계획명, 번호 또는 구간 검색"></label>
    <div class="saves">${plans
      .map(
        (p) => `<div class="shelf">
      <button type="button" ${action('switch', p.id)}><span>${statBadge(p)}<small>${escape(p.code)} · ${stamp(p.updated)}</small></span><b>${escape(p.title)}</b>
      <small>${escape(p.route)} · ${p.items.length}개 품목</small></button>
      ${tool('duplicate', 'copy', '복사', p.id)}${s.plan.id !== p.id ? tool('erase', 'trash-2', '삭제', p.id) : '<em>현재</em>'}</div>`
      )
      .join('')}
    <p id="emptyShelf" ${plans.length ? 'hidden' : ''}>일치하는 저장 계획이 없습니다.</p></div>
    ${btn('sample', '예시 계획 새로 열기', 'rotate-ccw', 'plain')}` +
      hint(
        '이 브라우저에 저장된 계획입니다. 사이트 데이터를 지우기 전에 계획 파일을 내려받으세요. 예시 화면에서는 복사한 계획부터 보관함에 저장됩니다.'
      )
  )
}

export function combine(s, merge) {
  return form(
    'combine',
    '검수 내역 합치기',
    `<p class="question">${escape(s.plan.title)} 계획과 같은 배치입니다. 기존 검수 내역은 그대로 두고 새로 확인한 화물만 추가합니다.</p>
    <dl class="check-diff">
    <div><dt>이 기기에서 검수</dt><dd>${s.plan.checked.length}개</dd></div>
    <div><dt>이미 확인한 화물</dt><dd>${merge.shared}개</dd></div>
    <div><dt>파일에서 추가</dt><dd>+${merge.added}개</dd></div>
    <div><dt>합친 뒤 검수 수량</dt><dd>${merge.checked.length} / ${s.report.total}개</dd></div></dl>
    ${hint('합친 뒤에도 검수를 직접 완료하기 전까지 개별 체크를 변경할 수 있습니다.')}
    ${btn('separate', '별도 계획으로 열기', 'folder-open', 'full')}`,
    merge.added ? '검수 ' + merge.added + '개 추가' : '확인'
  )
}

export function scanner(s) {
  const p = s.plan,
    r = s.report
  const next = r.bins.findIndex((b) => b.placements.some((u) => !p.checked.includes(key(u))))
  const index = next < 0 ? 0 : r.bins[next].placements.findIndex((u) => !p.checked.includes(key(u)))
  const code = labelCode(p.batch, Math.max(0, next), index)
  return form(
    'scan',
    'QR로 화물 검수',
    `<div class="scan-head"><b>${escape(p.title)}</b><strong id="scanCount">${p.checked.length} / ${r.total}개</strong></div>
    <div class="scan-area" hidden><video id="camera" muted playsinline></video><i></i></div>
    ${btn('camera-scan', '카메라 켜기', 'camera', 'full')}
    <label class="input">라벨 코드
      <span class="scan-input"><input aria-label="라벨 코드" autocomplete="off" autocapitalize="characters" spellcheck="false" required maxlength="32" name="label" placeholder="${code}">
      <button class="btn primary" type="submit">검수</button></span></label>
    <div id="scanStatus" class="scan-status" role="status">카메라로 스캔하거나 리더기로 입력하세요. 같은 라벨을 다시 읽어도 검수 수량은 그대로입니다.</div>
    ${p.sample && next >= 0 ? btn('try-scan', '예시 라벨 읽어 보기', 'scan-line', 'plain', code) : ''}
    ${hint('‘내보내기’에서 화물 라벨을 인쇄할 수 있습니다. 카메라 영상은 기기에서만 처리하며 저장하지 않습니다.')}`
  )
}

export function history(p) {
  return form(
    'history',
    '변경 기록',
    `<ol class="log">${p.log.map((v) => `<li><span>${escape(v.text)}</span><time>${stamp(v.at)}</time></li>`).join('')}</ol>` +
      hint('이 계획에서 최근에 바꾼 내용 80건까지 기록합니다.')
  )
}

export function help() {
  return form(
    'help',
    'Bayframe 사용 안내',
    `<ol class="how">
    <li><b>화물의 크기와 수량을 정합니다.</b><p>‘품목 추가’로 입력하거나 예시 엑셀을 수정해 불러오세요. 화물 목록의 연필을 누르면 치수와 적층 조건을 바꿀 수 있습니다.</p></li>
    <li><b>배치도를 보고 운송비를 비교합니다.</b><p>드래그나 방향키로 돌려 보고 재생 버튼으로 적재 순서를 살펴보세요. 수량에 따라 장비 대수가 달라집니다. 예시에서는 모듈 선반을 하나 늘려 보세요.</p></li>
    <li><b>확정하고 현장에 전달합니다.</b><p>확정하면 치수와 배치가 잠깁니다. 작업지시서를 인쇄하거나 계획 파일을 다른 기기에서 열고 적재한 화물을 하나씩 체크하세요. ‘내보내기’에서 QR 라벨을 인쇄하면 휴대폰 카메라나 리더기로 검수할 수 있습니다.</p></li></ol>
    <details open><summary>계산 기준과 제한</summary><p>같은 품번을 같은 방향으로만 쌓고, 허용한 품목은 수평으로 90° 돌립니다. 여러 배치 중 대수가 적은 안을 고릅니다. 규격을 섞어 싣거나 모든 조합을 탐색하지 않으므로 최적해가 보장되지는 않습니다.</p><p>치수와 총중량에 기반한 예비 계획입니다. 실제 작업 전 출입문 크기, 하중 분산, 장비 진입 공간, 화물 고정 방법을 별도로 확인하세요.</p></details>
    <details><summary>저장과 개인정보</summary><p>엑셀과 작업 데이터는 이 브라우저에서만 처리합니다. 자동 저장은 기기 간에 연결되지 않습니다. 공유 기기에서는 개인 정보나 기밀 자료를 사용하지 마세요.</p></details>`
  )
}

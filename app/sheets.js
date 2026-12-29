// The editable list, import template and shipment export use the same units and limits.
export const columns = {
  sku: '품번',
  name: '품명',
  l: '길이(mm)',
  w: '폭(mm)',
  h: '높이(mm)',
  kg: '중량(kg)',
  qty: '수량',
  stack: '최대 적층',
  rotate: '회전 허용',
}

const yes = new Set(['예', '가능', '허용', 'y', 'yes', 'true', '1'])
const no = new Set(['아니요', '아니오', '불가', '금지', 'n', 'no', 'false', '0'])

export function validateItems(items, rowNumbers) {
  if (!Array.isArray(items) || !items.length) throw Error('품목을 한 개 이상 입력해 주세요.')
  if (items.length > 40) throw Error('품목은 최대 40종까지 등록할 수 있습니다.')
  const seen = new Map()
  let total = 0
  return Array.from(items, (item, i) => {
    const row = rowNumbers ? rowNumbers[i] + '행' : i + 1 + '번 품목'
    function invalid(key, message) {
      throw Error(row + ' · ' + columns[key] + (rowNumbers ? ' 열' : '') + ' — ' + message)
    }
    function value(key) {
      const v = item?.[key]
      if (rowNumbers && v?.issue) invalid(key, v.issue)
      if (v == null || (typeof v === 'string' && !v.trim())) invalid(key, '값을 입력해 주세요.')
      return v
    }
    function label(key, length) {
      const v = value(key)
      if (typeof v !== 'string' && !Number.isFinite(v)) invalid(key, '텍스트로 입력해 주세요.')
      const text = String(v).trim()
      if (text.length > 2 * length || [...text].length > length) invalid(key, length + '자 이내로 입력해 주세요.')
      if (/\p{Cc}|\p{Cs}|\uFFFE|\uFFFF/u.test(text)) invalid(key, '줄 바꿈과 제어 문자를 지워 주세요.')
      return text
    }
    function amount(key, max) {
      const raw = value(key)
      const weight = key === 'kg'
      const text = typeof raw === 'string' ? raw.trim() : ''
      // Allow a thousands separator only in complete groups. Never guess decimal commas or units.
      const n =
        typeof raw === 'number'
          ? raw
          : /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)
            ? Number(text.replaceAll(',', ''))
            : NaN
      const scale = weight ? 10 : 1
      if (
        !(n >= 1 / scale && n <= max && Number.isInteger(n * scale)) ||
        (text.includes('.') && /[1-9]/.test(text.split('.')[1].slice(weight ? 1 : 0)))
      ) {
        invalid(
          key,
          weight
            ? '0.1~50,000kg 범위에서 소수점 첫째 자리까지 입력해 주세요.'
            : '1~' + max.toLocaleString('en-US') + ' 사이의 정수를 입력해 주세요.'
        )
      }
      return n
    }
    const sku = label('sku', 32)
    const code = sku.normalize('NFC').toUpperCase()
    if (seen.has(code)) invalid('sku', seen.get(code) + '과 같은 품번입니다. 한 행으로 합쳐 주세요.')
    seen.set(code, row)
    const name = label('name', 48)
    const l = amount('l', 20000),
      w = amount('w', 20000),
      h = amount('h', 20000)
    const kg = amount('kg', 50000),
      qty = amount('qty', 500),
      stack = amount('stack', 5)
    if ((total += qty) > 500) invalid('qty', '전체 수량은 최대 500개까지 등록할 수 있습니다.')
    const raw = value('rotate')
    const turn = typeof raw === 'object' ? '' : String(raw).trim().toLowerCase()
    if (!yes.has(turn) && !no.has(turn)) invalid('rotate', '예 또는 아니요를 입력해 주세요.')
    return { ...item, sku, name, l, w, h, kg, qty, stack, rotate: yes.has(turn) }
  })
}

// Keep parsing and compression off the UI thread. Only validated items or finished bytes
// cross the boundary, never a complete workbook with unrelated sheets.
async function convert(data) {
  if (typeof window === 'undefined') {
    const { processFile } = await import('./files-worker.js')
    return processFile(data)
  }
  const unavailable = '파일 처리 도구를 열 수 없습니다. 페이지를 새로 고친 뒤 다시 시도해 주세요.'
  let worker, timer
  try {
    worker = new Worker(new URL('./files-worker.js', import.meta.url), { type: 'module' })
  } catch {
    throw Error(unavailable)
  }
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(
        () => reject(Error('파일 처리 시간이 길어졌습니다. 필요한 표만 남겨 다시 시도해 주세요.')),
        15000
      )
      worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.result))
      worker.onerror = worker.onmessageerror = () => reject(Error(unavailable))
      worker.postMessage(data)
    })
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}

export async function readItems(file) {
  if (!file || !/\.(csv|xlsx)$/i.test(file.name) || typeof file.arrayBuffer !== 'function')
    throw Error('XLSX 또는 CSV 파일을 선택해 주세요.')
  if (file.size > 8 * 1024 * 1024) throw Error('8MB 이하의 파일을 선택해 주세요.')
  if (!file.size) throw Error('파일이 비어 있습니다.')
  return convert({ file })
}

function itemSheet(items) {
  return {
    name: '품목',
    headers: Object.values(columns),
    textColumns: [0, 1],
    widths: [24, 40, 14, 14, 14, 14, 10, 14, 14],
    rows: items.map(({ sku, name, l, w, h, kg, qty, stack, rotate }) => [
      sku,
      name,
      l,
      w,
      h,
      kg,
      qty,
      stack,
      rotate ? '예' : '아니요',
    ]),
  }
}

export async function templateBook(items = []) {
  return convert({
    tabs: [
      itemSheet(items.length ? validateItems(items) : []),
      {
        name: '작성 안내',
        headers: ['항목', '입력 방법'],
        widths: [23, 99],
        rows: [
          ['품목 시트', '첫 행에 열 이름을 그대로 두고 둘째 행부터 품목별로 한 줄씩 입력하세요.'],
          ['품번', '텍스트 서식을 바꾸면 품번 앞의 0이 사라질 수 있습니다. 32자 이내로 입력하세요.'],
          ['품명', '48자 이내로 입력하세요.'],
          ['길이 · 폭 · 높이', '포장을 포함한 한 개의 크기입니다. mm 단위로 1~20,000 사이의 정수를 입력하세요.'],
          ['중량', '포장을 포함한 한 개의 무게입니다. 0.1~50,000kg 범위에서 소수점 첫째 자리까지 입력하세요.'],
          ['수량', '품목은 최대 40종, 전체 수량은 최대 500개입니다. 같은 품번은 한 줄에 모아 주세요.'],
          [
            '최대 적층',
            '바닥에 놓는 첫 단을 포함해 1~5 사이의 정수를 입력하세요. 겹쳐 놓을 수 없다면 1을 입력하세요.',
          ],
          ['회전 허용', '길이와 폭을 바꿔 놓아도 된다면 예, 방향이 고정되어 있다면 아니요를 입력하세요.'],
        ],
      },
    ],
  })
}

const rounded = (n, digits) => Number(n.toFixed(digits))
const percent = (n, max) => (max ? rounded((100 * n) / max, 2) : 0)

export async function planBook({
  title,
  route,
  date,
  code,
  status,
  items,
  box,
  bins,
  rejected = [],
  checked = [],
}) {
  const phase = { draft: '설계 중', locked: '계획 확정', done: '검수 완료' }
  const list = validateItems(items)
  const byId = new Map(list.map((item) => [item.id, item]))
  const capacity = (box.l * box.w * box.h) / 1e9
  const packed = [],
    loads = [],
    missing = []
  const used = new Set(),
    completed = new Set(checked)
  let kg = 0,
    volume = 0,
    done = 0,
    unplaced = 0
  const outdated = '품목과 배치 결과가 다릅니다. 배치를 다시 계산한 뒤 저장해 주세요.'
  if (byId.size !== list.length) throw Error(outdated)

  for (const [i, bin] of bins.entries()) {
    const number = String(i + 1).padStart(2, '0')
    let count = 0
    for (const [j, p] of bin.placements.entries()) {
      const item = byId.get(p.id)
      const key = p.id + ':' + p.index
      if (
        !item ||
        used.has(key) ||
        !Number.isInteger(p.index) ||
        p.index < 1 ||
        p.index > item.qty ||
        p.l !== (p.rotated ? item.w : item.l) ||
        p.w !== (p.rotated ? item.l : item.w) ||
        p.h !== item.h ||
        p.kg !== item.kg
      )
        throw Error(outdated)
      used.add(key)
      const confirmed = completed.has(key)
      if (confirmed) count++
      packed.push([
        number,
        j + 1,
        confirmed ? '완료' : '대기',
        item.sku,
        item.name,
        p.index,
        p.kg,
        p.level,
        p.rotated ? '90°' : '0°',
        p.l,
        p.w,
        p.h,
        p.x,
        p.y,
        p.z,
      ])
    }
    loads.push([
      number,
      bin.placements.length,
      count,
      bin.placements.length - count,
      rounded(bin.kg, 1),
      percent(bin.kg, box.maxKg),
      rounded(bin.volume, 9),
      percent(bin.volume, capacity),
      box.price,
    ])
    done += count
    kg += bin.kg
    volume += bin.volume
  }
  for (const { id, qty, reason } of rejected) {
    const item = byId.get(id)
    if (!item || qty !== item.qty || used.has(id + ':1') || !['weight', 'dimensions'].includes(reason))
      throw Error(outdated)
    byId.delete(id)
    missing.push([
      item.sku,
      item.name,
      qty,
      reason === 'weight' ? '허용 중량 초과' : '내부 치수 초과',
      item.l,
      item.w,
      item.h,
      item.kg,
      item.rotate ? '예' : '아니요',
    ])
    unplaced += qty
  }
  const requested = list.reduce((sum, item) => sum + item.qty, 0)
  if (packed.length + unplaced !== requested) throw Error(outdated)
  const tabs = [
    {
      name: '운송 요약',
      headers: ['Bayframe', '값', '기준'],
      widths: [26, 54, 62],
      rows: [
        ['계획명', title],
        ['운송 구간', route],
        ['출고 예정일', date],
        ...(code ? [['계획 번호', code]] : []),
        ...(Object.hasOwn(phase, status) ? [['진행 상태', phase[status]]] : []),
        ['컨테이너', box.name],
        ['내부 치수(mm)', [box.l, box.w, box.h].join(' × '), '길이 × 폭 × 높이'],
        ['대당 허용 중량(kg)', box.maxKg],
        ['대당 운송비(원)', box.price],
        ['컨테이너 수(대)', bins.length],
        ['예상 운송비(원)', bins.length * box.price, '배치한 컨테이너 기준. 미적재 화물 제외'],
        ['품목 수(종)', list.length],
        ['요청 수량(개)', requested],
        ['배치 수량(개)', packed.length],
        ['미적재 수량(개)', unplaced],
        ['확인 완료(개)', done],
        ['확인 대기(개)', packed.length - done],
        ['배치 중량(kg)', rounded(kg, 1)],
        ['배치 부피(m³)', rounded(volume, 9)],
        ['부피 사용률(%)', percent(volume, bins.length * capacity), '전체 컨테이너의 내부 부피 기준'],
        ['좌표 기준', '화물의 시작 모서리', 'X는 안쪽에서 문 쪽으로, Y는 폭 방향, Z는 바닥부터 측정'],
        ['작업 순서', '컨테이너별로 1번부터 시작', '길이와 폭은 회전 후 치수입니다. 바닥은 1단입니다.'],
        [
          '현장 확인',
          '치수와 중량 기준의 참고용 배치입니다.',
          '실제 적재 전 장비, 화물 고정 방법과 현장 조건을 확인하세요.',
        ],
      ],
    },
    {
      name: '컨테이너별',
      rows: loads,
      widths: [16, 14, 14, 14, 16, 18, 16, 18, 20],
      headers: [
        '컨테이너',
        '배치 수량',
        '확인 완료',
        '확인 대기',
        '중량(kg)',
        '중량 사용률(%)',
        '부피(m³)',
        '부피 사용률(%)',
        '예상 운송비(원)',
      ],
    },
    {
      name: '적재 작업표',
      rows: packed,
      widths: [14, 11, 13, 22, 32, 14, 14, 10, 11, 13, 13, 13, 13, 13, 13],
      headers: [
        '컨테이너',
        '순서',
        '확인 상태',
        '품번',
        '품명',
        '품목별 번호',
        '중량(kg)',
        '단',
        '회전',
        '길이(mm)',
        '폭(mm)',
        '높이(mm)',
        'X(mm)',
        'Y(mm)',
        'Z(mm)',
      ],
    },
    itemSheet(list),
  ]
  if (missing.length)
    tabs.push({
      name: '미적재',
      rows: missing,
      widths: [24, 40, 14, 22, 14, 14, 14, 14, 14],
      headers: ['품번', '품명', '미적재 수량', '사유', '길이(mm)', '폭(mm)', '높이(mm)', '중량(kg)', '회전 허용'],
    })
  return convert({ tabs })
}

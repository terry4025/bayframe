import { key, two } from './model.js'

// A QR symbol carries only the batch and the two positions. No address, name, URL or cargo data.
export const labelCode = (batch, bin, index) => 'BF1-' + batch + '-' + two(bin + 1) + '-' + two(index + 1)

export function readLabel(plan, report, value) {
  if (plan.status !== 'locked' || !plan.batch || report.box.id !== plan.boxId)
    throw Error('검수 중인 계획에서만 라벨을 읽을 수 있습니다.')
  const raw = String(value).trim().toUpperCase()
  const parts = raw.match(/^BF1-([0-9A-F]{12})-(\d{2,3})-(\d{2,3})$/)
  if (!parts) throw Error('Bayframe 화물 라벨의 QR 또는 아래에 적힌 코드를 사용하세요.')
  if (parts[1] !== plan.batch) throw Error('다른 계획이거나 변경 전 라벨입니다. 확정한 계획과 라벨을 확인하세요.')
  const bin = Number(parts[2]) - 1,
    index = Number(parts[3]) - 1
  const unit = report.bins[bin]?.placements[index]
  if (!unit || raw !== labelCode(plan.batch, bin, index)) throw Error('이 계획에서 해당 화물을 찾지 못했습니다.')
  return { bin, index, unit, duplicate: plan.checked.includes(key(unit)) }
}

// Request video only after an explicit click. Decode at most five small frames per second,
// in memory. Do not retain images or keep the camera alive behind a closed dialog.
export function cameraReader(video, read, fail) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let stream,
    closed = false,
    task,
    last = '',
    lastTime = 0
  const stop = () => {
    closed = true
    clearTimeout(task)
    for (const t of stream?.getTracks() ?? []) t.stop()
    video.srcObject = null
    canvas.width = canvas.height = 0
  }
  const leave = () => {
    stop()
    fail('카메라를 사용할 수 없습니다. 브라우저 권한을 확인하거나 라벨 코드를 입력하세요.')
  }
  const init = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      if (closed) {
        stop()
        return
      }
      stream.getVideoTracks()[0].addEventListener(
        'ended',
        () => {
          if (!closed) leave()
        },
        { once: true }
      )
      video.srcObject = stream
      const [{ default: decode }] = await Promise.all([import('./lib/reader.min.js'), video.play()])
      if (closed) return
      const tick = () => {
        if (closed) return
        try {
          if (video.readyState >= 2 && video.videoWidth > 0) {
            const src = Math.min(video.videoWidth, video.videoHeight)
            const size = Math.min(src, 560)
            if (canvas.width !== size) canvas.width = canvas.height = size
            ctx.drawImage(
              video,
              (video.videoWidth - src) / 2,
              (video.videoHeight - src) / 2,
              src,
              src,
              0,
              0,
              size,
              size
            )
            const result = decode(ctx.getImageData(0, 0, size, size).data, size, size, {
              inversionAttempts: 'dontInvert',
            })
            if (result) {
              if (last !== result.data || performance.now() - lastTime > 2200) read(result.data)
              last = result.data
              lastTime = performance.now()
            }
          }
          if (!closed) task = setTimeout(tick, 200)
        } catch {
          leave()
        }
      }
      tick()
    } catch {
      if (!closed) leave()
    }
  }
  init()
  return stop
}

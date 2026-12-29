import * as T from './lib/three.min.js'
import { buildShell, buildCargo, disposeTree } from './geometry.js'

const RAD = Math.PI / 180
const bound = (v, min, max) => Math.max(min, Math.min(max, v))
const defaultOrbit = { az: 33, el: 25, zoom: 1 }
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

export function mountViewport(canvas, annotation, onPick, onFailure) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-5, 5, 4, -4, 0.02, 125)
  const sky = new T.HemisphereLight(0xfffefa, 0xc0cbd9, 1.72)
  const key = new T.DirectionalLight(0xfff3e3, 2.12)
  const side = new T.DirectionalLight(0xd9e8ff, 0.88)
  const rim = new T.DirectionalLight(0xffffff, 0.67)
  key.position.set(3.4, 9, 6)
  side.position.set(7, 2, -5)
  rim.position.set(-7, 3, -3)
  key.castShadow = true
  key.shadow.mapSize.set(1536, 1536)
  key.shadow.bias = -0.00028
  key.shadow.normalBias = 0.006
  key.shadow.radius = 3
  scene.add(sky, key, side, rim)
  const ray = new T.Raycaster()
  let state = null,
    shell = null,
    cargo = null,
    width = 0,
    height = 0
  let orbit = { ...defaultOrbit },
    frame = 0,
    flight = 0,
    closed = false
  const cancel = () => {
    cancelAnimationFrame(flight)
    flight = 0
  }
  const signal = new AbortController()
  const listen = (type, fn) => canvas.addEventListener(type, fn, { signal: signal.signal })
  const renderSoon = () => {
    if (!frame && !closed) frame = requestAnimationFrame(render)
  }
  function render() {
    frame = 0
    if (!state || closed || !canvas.isConnected || !canvas.clientWidth) return
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) {
      width = canvas.clientWidth
      height = canvas.clientHeight
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(width, height, false)
    }
    const { box } = state
    const l = box.l / 1000,
      w = box.w / 1000,
      h = box.h / 1000
    const a = orbit.az * RAD,
      e = orbit.el * RAD
    const sa = Math.sin(a),
      ca = Math.cos(a),
      se = Math.sin(e),
      ce = Math.cos(e)
    const target = h * 0.455
    const radius = Math.max(l, w, h, 2) * 2
    camera.position.set(radius * sa * ce, target + radius * se, radius * ca * ce)
    camera.lookAt(0, target, 0)
    // Fit all eight corners, with a little room for the dimension leaders.
    const dx = (l + 0.24) * Math.abs(ca) + (w + 0.24) * Math.abs(sa)
    const dy = ((w + 0.24) * Math.abs(ca) + (l + 0.24) * Math.abs(sa)) * se + (h + 0.24) * ce
    const wide = width >= 650
    const base = Math.max(
      dx / width / (wide ? 0.845 : 0.89),
      dy / height / (wide ? 0.804 : 0.78),
      (l * 0.5) / width
    )
    const u = base / 2 / orbit.zoom
    camera.left = -width * u
    camera.right = width * u
    camera.top = height * u
    camera.bottom = -height * u
    camera.updateProjectionMatrix()
    shell.back.visible = ca > 0.17 && orbit.el < 76 && !state.open
    shell.end.visible = sa > 0.14 && orbit.el < 76 && !state.open
    renderer.render(scene, camera)
    if (canvas.width === 0) return
    const point = (x, y, z) => {
      const v = new T.Vector3(x, y, z).project(camera)
      return [((v.x + 1) * width) / 2, ((1 - v.y) * height) / 2]
    }
    const leader = (p, q, txt) => {
      const [x1, y1] = p,
        [x2, y2] = q
      const len = Math.hypot(x2 - x1, y2 - y1)
      if (len < 78) return ''
      const angle = Math.atan2(y2 - y1, x2 - x1) / RAD
      return (
        '<g transform="translate(' +
        x1 +
        ' ' +
        y1 +
        ') rotate(' +
        angle +
        ')"><path d="M0 -4V4 M0 0H' +
        len +
        ' M' +
        len +
        ' -4v8" stroke="currentColor" stroke-width=".75"/><g transform="translate(' +
        len / 2 +
        ' 0)"><rect x="-35" y="-8" width="70" height="16" fill="#f4f6f8" rx="4"/><text text-anchor="middle" y="3.5">' +
        txt +
        ' mm</text></g></g>'
      )
    }
    let marks = ''
    if (state.measure && orbit.zoom < 1.1 && sa > 0.22 && ca > 0.29 && orbit.el < 56) {
      const o = u * (wide ? 61 : 44)
      marks = leader(
        point(-l / 2, -0.16, w / 2 + o),
        point(l / 2, -0.16, w / 2 + o),
        box.l.toLocaleString('en-US')
      )
      if (width >= 430)
        marks += leader(
          point(l / 2 + o, -0.16, w / 2),
          point(l / 2 + o, -0.16, -w / 2),
          box.w.toLocaleString('en-US')
        )
    }
    if (state.unit != null && state.progress > state.unit) {
      const p = state.placements[state.unit]
      if (p) {
        const [x, y] = point((p.x + p.l / 2) / 1000 - l / 2, (p.z + p.h) / 1000, w / -2 + (p.y + p.w / 2) / 1000)
        marks +=
          '<g transform="translate(' +
          x +
          ' ' +
          y +
          ')"><circle r="14" fill="#17212c" stroke="#fff" stroke-width="2"/><text style="fill:white;font-size:12px" text-anchor="middle" y="4">' +
          (state.unit + 1) +
          '</text></g>'
      }
    }
    if (annotation.innerHTML !== marks) annotation.innerHTML = marks
  }

  function update(next) {
    const same = shell && state?.box === next.box
    if (!same) {
      if (shell) disposeTree(shell.root)
      shell = buildShell(next.box)
      const extent = (Math.max(next.box.l, next.box.w, next.box.h) / 1000) * 0.85
      Object.assign(key.shadow.camera, {
        left: -extent,
        right: extent,
        top: extent,
        bottom: -extent,
        near: 0.1,
        far: 5 * extent + 14,
      })
      key.position
        .set(3.4, 9, 6)
        .normalize()
        .multiplyScalar(2 * extent + 5)
      key.shadow.camera.updateProjectionMatrix()
      scene.add(shell.root)
    }
    if (!same || state?.placements !== next.placements || state?.items !== next.items) {
      if (cargo) disposeTree(cargo.root)
      cargo = buildCargo(next.items, next.box, next.placements)
      scene.add(cargo.root)
    }
    state = next
    cargo.refresh(state)
    renderSoon()
  }

  const resize = new ResizeObserver(renderSoon)
  resize.observe(canvas)
  const moveTo = (end) => {
    cancel()
    if (reduced.matches) {
      orbit = end
      renderSoon()
      return
    }
    const from = { ...orbit },
      t0 = performance.now()
    const animate = (t) => {
      const f = Math.min(1, (t - t0) / 330)
      for (const k of ['az', 'el', 'zoom']) orbit[k] = from[k] + (end[k] - from[k]) * (1 - (1 - f) ** 3)
      renderSoon()
      if (f < 1) flight = requestAnimationFrame(animate)
    }
    flight = requestAnimationFrame(animate)
  }
  const zoom = (d) => moveTo({ ...orbit, zoom: bound(orbit.zoom * d, 0.65, 2.4) })
  function adjust(action) {
    if (action === 'reset') {
      orbit.az = (((orbit.az % 360) + 540) % 360) - 180
      const az = orbit.az < -147 ? defaultOrbit.az - 360 : defaultOrbit.az
      moveTo({ ...defaultOrbit, az })
    } else if (action === 'in' || action === 'out') zoom(action === 'in' ? 1.22 : 1 / 1.22)
    else if (action === 'spin') moveTo({ ...orbit, az: orbit.az + 90 })
    else if (action === 'overhead') moveTo({ ...orbit, el: 86, az: 0, zoom: 1 })
  }
  function pick(e) {
    const r = canvas.getBoundingClientRect()
    const v = new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2)
    ray.setFromCamera(v, camera)
    const hit = ray.intersectObjects(cargo.picks, false)[0]
    onPick(hit ? hit.object.userData.rows[hit.instanceId].i : null)
  }
  const pointers = new Map()
  let drag = null,
    distance = 0
  const gap = () => {
    const [a, b] = [...pointers.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  listen('pointerdown', (e) => {
    if (e.button !== 0) return
    cancel()
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    drag = { x: e.clientX, y: e.clientY, start: { ...orbit }, moved: false }
    if (pointers.size === 2) {
      distance = gap()
      drag.moved = true
    }
    canvas.classList.add('turning')
  })
  listen('pointermove', (e) => {
    if (!drag || !pointers.has(e.pointerId)) return
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size > 1) orbit.zoom = bound((drag.start.zoom * gap()) / Math.max(1, distance), 0.65, 2.4)
    else {
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (Math.hypot(dx, dy) > 4) drag.moved = true
      if (!drag.moved) return
      orbit.az = drag.start.az - dx * 0.32
      orbit.el = bound(drag.start.el + dy * 0.31, 7, 86)
    }
    renderSoon()
  })
  const finish = (e) => {
    if (!pointers.delete(e.pointerId)) return
    if (drag && !drag.moved && e.type === 'pointerup' && cargo) pick(e)
    drag = null
    canvas.classList.remove('turning')
  }
  listen('pointercancel', finish)
  listen('pointerup', finish)
  listen('lostpointercapture', finish)
  listen('keydown', (e) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', 'Home'].includes(e.key)) return
    e.preventDefault()
    cancel()
    if (e.key === 'Home') return adjust('reset')
    if (e.key.length === 1) return zoom(e.key === '-' ? 1 / 1.22 : 1.22)
    orbit.az += e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0
    orbit.el = bound(orbit.el + (e.key === 'ArrowUp' ? 8 : e.key === 'ArrowDown' ? -8 : 0), 7, 86)
    renderSoon()
  })
  listen('webglcontextlost', (e) => {
    e.preventDefault()
    onFailure()
  })
  function dispose() {
    closed = true
    resize.disconnect()
    signal.abort()
    cancel()
    cancelAnimationFrame(frame)
    disposeTree(scene)
    key.shadow.dispose()
    renderer.dispose()
  }
  return { update, adjust, dispose, resize: renderSoon }
}

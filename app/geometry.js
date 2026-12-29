import * as T from './lib/three.min.js'
import { cargoSkin, caution, decking, shadow, stencil } from './materials.js'

const flat = (color, map) => new T.MeshBasicMaterial({ color, ...(map ? { map } : {}) })
const matte = (color, map) =>
  new T.MeshStandardMaterial({
    color,
    roughness: 0.77,
    metalness: 0.025,
    ...(map ? { map } : {}),
  })

// Build a set of static parts, then issue just one draw call for each finish.
function assembly() {
  const batches = new Map()
  function part(material, w, h, d, x, y, z, radius = 0) {
    let geo = radius ? new T.RoundedBoxGeometry(w, h, d, 1, radius) : new T.BoxGeometry(w, h, d).toNonIndexed()
    geo.clearGroups()
    geo.translate(x, y, z)
    if (!batches.has(material)) batches.set(material, [])
    batches.get(material).push(geo)
  }
  function merge(target, cast = true) {
    batches.forEach((parts, material) => {
      const mesh = new T.Mesh(T.mergeGeometries(parts), material)
      mesh.castShadow = cast
      mesh.receiveShadow = true
      target.add(mesh)
      for (const geo of parts) geo.dispose()
    })
  }
  return { part, merge }
}

// A cutaway shell. The camera-facing long wall is removed, exposing the cargo.
export function buildShell(box) {
  const l = box.l / 1000,
    w = box.w / 1000,
    h = box.h / 1000
  const scale = Math.min(1, l / 1.8, w / 0.96, h / 0.96)
  const root = new T.Group(),
    back = new T.Group(),
    end = new T.Group()
  const orange = matte('#ff6016'),
    edge = matte('#e44609'),
    lip = matte('#ff782b')
  const dark = matte('#29313d'),
    silver = matte('#b8bbc2'),
    ink = flat('#222125')
  const stripes = matte('#ffffff', caution()),
    cast = matte('#992e09')
  const base = assembly(),
    panel = assembly(),
    wall = assembly()
  const p = (m, b, c, d, x, y, z, r) => base.part(m, b, c, d, x, y, z, r)
  // Shadow fades out outside the frame, including on the transparent canvas.
  const under = new T.Mesh(
    new T.PlaneGeometry(l * 1.29 + 0.45 * scale, w * 1.55 + 0.28 * scale),
    new T.MeshBasicMaterial({
      map: shadow(),
      transparent: true,
      depthWrite: false,
    })
  )
  under.rotation.x = -Math.PI / 2
  under.position.set(0, -0.214 * scale, 0)
  root.add(under)
  const mat = matte('#fffdfa', decking())
  p(dark, l + 0.06 * scale, 0.16 * scale, w, 0, -0.1 * scale, 0)
  p(mat, l, 0.022 * scale, w, 0, -0.011 * scale, 0)

  for (const side of [-1, 1]) {
    const z = side * (w / 2 + 0.046 * scale)
    p(edge, l, 0.18 * scale, 0.105 * scale, 0, -0.092 * scale, z, 0.012 * scale)
    p(orange, l, 0.103 * scale, 0.11 * scale, 0, -0.07 * scale, z, 0.007 * scale)
    p(lip, l, 0.019 * scale, 0.11 * scale, 0, -0.009 * scale, z)
    // Chassis openings, tie-down points and corner castings.
    for (const sign of [-1, 1]) {
      const width = Math.min(l * 0.075, 0.37) * scale
      p(cast, width, 0.094 * scale, 0.014 * scale, sign * l * 0.24, -0.09 * scale, z + side * 0.056 * scale)
      p(
        ink,
        width - 0.02 * scale,
        0.072 * scale,
        0.016 * scale,
        sign * l * 0.24,
        -0.092 * scale,
        z + side * 0.058 * scale
      )
      const x = sign * (l / 2 + 0.021 * scale)
      for (const elevation of [-0.094 * scale, h - 0.041 * scale]) {
        p(edge, 0.16 * scale, 0.15 * scale, 0.144 * scale, x, elevation, z, 0.013 * scale)
        p(ink, 0.084 * scale, 0.047 * scale, 0.018 * scale, x, elevation, z + side * 0.066 * scale, 0.01 * scale)
        p(ink, 0.02 * scale, 0.049 * scale, 0.078 * scale, x + sign * 0.074 * scale, elevation, z, 0.009 * scale)
        p(ink, 0.076 * scale, 0.01 * scale, 0.05 * scale, x, elevation + 0.074 * scale, z, 0.005 * scale)
      }
      p(
        orange,
        0.119 * scale,
        h - 0.08 * scale,
        0.115 * scale,
        x + sign * 0.014 * scale,
        h / 2 - 0.046 * scale,
        z,
        0.012 * scale
      )
      p(lip, 0.016 * scale, h - 0.16 * scale, 0.117 * scale, x + sign * 0.066 * scale, h / 2 - 0.046 * scale, z)
      if (sign === 1) {
        for (let j = 0; j < 4; j++) {
          p(
            silver,
            0.078 * scale,
            0.113 * scale,
            0.12 * scale,
            x + 0.08 * scale,
            h * (0.1 + j * 0.26),
            z,
            0.009 * scale
          )
          p(
            dark,
            0.027 * scale,
            0.144 * scale,
            0.026 * scale,
            x + 0.114 * scale,
            h * (0.1 + j * 0.26),
            z,
            0.006 * scale
          )
        }
        p(stripes, 0.01 * scale, 0.25 * scale, 0.105 * scale, x + 0.082 * scale, h - 0.28 * scale, z)
      }
    }
    const n = Math.min(30, Math.floor(l / 0.4))
    for (let k = 0; k < n; k++)
      p(
        cast,
        0.04 * scale,
        0.023 * scale,
        0.013 * scale,
        l * ((k + 0.5) / n - 0.5),
        -0.036 * scale,
        z + side * 0.054 * scale
      )
    p(orange, 0.128 * scale, 0.182 * scale, w, side * (l / 2 + 0.037 * scale), -0.093 * scale, 0)
    p(stripes, 0.02 * scale, 0.079 * scale, w * 0.26, side * (l / 2 + 0.095 * scale), -0.07 * scale, 0)
  }
  const label = new T.Mesh(
    new T.PlaneGeometry(1.33 * scale, 0.095 * scale),
    flat('#fff', stencil(box.id.toUpperCase()))
  )
  label.position.set(0, -0.078 * scale, w / 2 + 0.112 * scale)
  root.add(label)

  // Corrugated metal on the far side, with a continuous pressed top rail.
  const n = Math.max(1, Math.round(l / (0.252 * scale)))
  const z = -w / 2 - 0.067 * scale
  panel.part(edge, l, h, 0.025 * scale, 0, h / 2, z)
  for (let i = 0; i < n; i++) {
    const center = l * ((i + 0.5) / n - 0.5)
    panel.part(
      orange,
      (l / n) * 0.61,
      h - 0.24 * scale,
      0.064 * scale,
      center,
      h / 2,
      z + 0.026 * scale,
      0.027 * scale
    )
  }
  panel.part(orange, l, 0.09 * scale, 0.11 * scale, 0, h - 0.036 * scale, z + 0.02 * scale, 0.012 * scale)
  panel.part(lip, l, 0.012 * scale, 0.105 * scale, 0, h + 0.008 * scale, z + 0.023 * scale)
  panel.part(orange, l, 0.105 * scale, 0.068 * scale, 0, 0.058 * scale, z + 0.02 * scale)
  wall.part(edge, 0.05 * scale, h, w, -l / 2 - 0.06 * scale, h / 2, 0)
  const nc = Math.max(1, Math.round(w / (0.248 * scale)))
  for (let i = 0; i < nc; i++)
    wall.part(
      orange,
      0.077 * scale,
      h - 0.218 * scale,
      (w / nc) * 0.65,
      -l / 2 - 0.071 * scale,
      h / 2,
      w * ((i + 0.5) / nc - 0.5),
      0.022 * scale
    )
  wall.part(orange, 0.124 * scale, 0.098 * scale, w, -l / 2 - 0.043 * scale, h - 0.04 * scale, 0, 0.008 * scale)
  // Header at the door, kept visible from every angle.
  p(orange, 0.099 * scale, 0.095 * scale, w, l / 2 + 0.04 * scale, h - 0.049 * scale, 0, 0.01 * scale)
  for (const side of [-1, 1])
    p(
      stripes,
      0.105 * scale,
      0.097 * scale,
      0.306 * scale,
      l / 2 + 0.04 * scale,
      h - 0.049 * scale,
      side * w * 0.36
    )
  base.merge(root, false)
  wall.merge(end, false)
  panel.merge(back, false)
  root.add(back, end)
  return { root, back, end }
}

function skid(l, w, h) {
  const planks = []
  const add = (x, y, z, a, b, c) => planks.push(new T.BoxGeometry(a, b, c).translate(x, y, z))
  for (let i = -1; i <= 1; i++) {
    const x = i * l * 0.425
    add(x, h * 0.41, 0, l * 0.123, h * 0.76, w * 0.98)
    add(x, h * 0.078, 0, l * 0.153, h * 0.156, w)
  }
  for (let i = -3; i <= 3; i++) add(0, h * 0.88, w * 0.136 * i, l, h * 0.24, w * 0.115)
  const geo = T.mergeGeometries(planks)
  planks.forEach((p) => p.dispose())
  return geo
}

// A mesh is shared by every unit of the same item and orientation, including at the 500-unit limit.
export function buildCargo(items, box, placements) {
  const group = new T.Group()
  const lookup = new Map(items.map((i) => [i.id, i]))
  const batches = new Map()
  const matrix = new T.Matrix4(),
    white = new T.Color(0xffffff),
    dim = new T.Color(0.56, 0.58, 0.63)
  const checked = new T.Color(0.52, 0.86, 0.71),
    active = new T.Color(1.18, 1.18, 1.18)
  const picks = []
  const wood = matte('#c99b67')
  placements.forEach((p, i) => {
    const id = p.id + '-' + Number(p.rotated)
    if (!batches.has(id)) batches.set(id, { item: lookup.get(p.id), values: [] })
    batches.get(id).values.push({ p, i })
  })
  const meshes = []
  for (const { item, values } of batches.values()) {
    const { l: ml, w: mw, h: mh } = values[0].p
    const l = ml / 1000,
      w = mw / 1000,
      h = mh / 1000
    const pad = Math.min(0.021, l * 0.029, w * 0.029, h * 0.027)
    const lift = Math.min(h * 0.112, 0.117, l * 0.16, w * 0.16)
    const body = new T.RoundedBoxGeometry(l - pad * 2, h - lift - pad, w - pad * 2, 1, pad * 0.78)
    const side = matte('#ffffff', cargoSkin(item, 'front')),
      top = matte('#ffffff', cargoSkin(item, 'top')),
      end = matte('#ffffff', cargoSkin(item, 'end'))
    const parcels = new T.InstancedMesh(body, [end, end, top, top, side, side], values.length)
    const pallets = new T.InstancedMesh(skid(l - pad * 1.33, w - pad * 1.33, lift), wood, values.length)
    parcels.castShadow = parcels.receiveShadow = pallets.receiveShadow = true
    parcels.frustumCulled = pallets.frustumCulled = false
    parcels.userData.rows = values
    picks.push(parcels)
    group.add(pallets, parcels)
    meshes.push({ parcels, pallets, values, offset: (h + lift - pad) * 0.5 })
  }
  function refresh(state) {
    for (const { parcels, pallets, values, offset } of meshes) {
      let count = 0
      for (const { p, i } of values) {
        if (i >= state.progress) break
        const x = (p.x + p.l / 2 - box.l / 2) / 1000,
          z = (p.y + p.w / 2 - box.w / 2) / 1000
        const t = Math.max(0, i + 1 - state.progress)
        const y = p.z / 1000 + t * t * 0.44
        const inFocus = state.unit != null ? state.unit === i : state.item === p.id
        const tint = inFocus
          ? active
          : state.item || state.unit != null
            ? dim
            : state.checked?.has(p.id + ':' + p.index)
              ? checked
              : white
        parcels.setColorAt(count, tint)
        parcels.setMatrixAt(count, matrix.makeTranslation(x, y + offset, z))
        pallets.setMatrixAt(count, matrix.makeTranslation(x, y, z))
        count++
      }
      parcels.count = pallets.count = count
      if (parcels.instanceColor) parcels.instanceColor.needsUpdate = true
      parcels.instanceMatrix.needsUpdate = pallets.instanceMatrix.needsUpdate = true
      parcels.boundingSphere = null
    }
  }
  return { root: group, picks, refresh }
}

export function disposeTree(root) {
  const materials = new Set()
  root.traverse((o) => {
    if (o.isInstancedMesh) o.dispose()
    if (o.geometry) o.geometry.dispose()
    if (o.material) for (const m of [o.material].flat()) materials.add(m)
  })
  for (const m of materials) {
    m.map?.dispose()
    m.dispose()
  }
  root.removeFromParent()
}

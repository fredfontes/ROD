import * as THREE from 'three'
import type { CarDef, CarId } from './data'
import type { Library } from './library'
import { splitWheels } from './wheelSplit'

/**
 * Car visuals. `root` follows position/yaw, `body` takes pitch/roll, `wheels` spin and
 * `steer` pivots turn. A user GLB replaces the procedural body; wheels are then omitted.
 */
export type CarModel = {
  root: THREE.Group
  body: THREE.Group
  wheels: THREE.Object3D[]
  steer: THREE.Object3D[]
  exhausts: THREE.Vector3[]
  wheelRadius: number
  paint: THREE.MeshStandardMaterial[]
  brake: THREE.MeshStandardMaterial
  taillights: THREE.MeshStandardMaterial
  headlight: THREE.SpotLight
  custom: boolean
}

const darkRubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 })

/** Rear lamps are parked for now: the tail light glow is off until the next lighting pass. */
export const TAILLIGHTS_ENABLED = false

export function buildCar(def: CarDef, color: number, lib: Library, override?: THREE.Group, manifest?: { rotationY?: number; length?: number; yOffset?: number }): CarModel {
  const st = def.style
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const brake = new THREE.MeshStandardMaterial({ color: 0x701018, emissive: 0xff2010, emissiveIntensity: 0.7, roughness: 0.6 })
  if (override) {
    const model = override.clone(true)
    normalizeModel(model, manifest?.length ?? st.length, manifest?.rotationY)
    model.position.y += manifest?.yOffset ?? 0
    model.traverse(o => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
      }
    })
    body.add(model)
    const lamps = fitLamps(root, body, def.id)
    const rig = rigWheels(root, body, model)
    return { root, body, wheels: rig?.wheels ?? [], steer: rig?.steer ?? [], exhausts: [new THREE.Vector3(0.4, 0.5, -st.length / 2), new THREE.Vector3(-0.4, 0.5, -st.length / 2)], wheelRadius: rig?.radius ?? st.wheel, paint: [], brake, taillights: lamps.taillights, headlight: lamps.headlight, custom: true }
  }

  const L = st.length
  const W = st.width
  const H = st.height
  const wr = st.wheel
  // Painted scrap: flat colour with dented rust normals so the team colour reads clearly.
  const rustSet = lib.tex.get('rust')
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.3, normalMap: rustSet?.normalMap, roughnessMap: rustSet?.roughnessMap })
  const paint2 = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.72), roughness: 0.6, metalness: 0.4, normalMap: lib.tex.get('metal')?.normalMap })
  const plate = lib.material('plate', { color: 0x9a9a9a, roughness: 0.6, metalness: 0.6 })
  const dark = new THREE.MeshStandardMaterial({ color: st.accent, roughness: 0.8, metalness: 0.3 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.25, metalness: 0.6 })
  const chrome = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.35, metalness: 0.9 })
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffead5, emissiveIntensity: 2.5, roughness: 0.25 })
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8f1825, emissive: 0xff243c, emissiveIntensity: 0.75, roughness: 0.42 })
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = body) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }

  // Side profile extruded across the width: wedge nose, raised rear deck.
  const base = wr * 0.85
  const prof = new THREE.Shape()
  prof.moveTo(-L / 2, base)
  prof.lineTo(L / 2, base)
  prof.lineTo(L / 2, base + H * 0.32)
  prof.lineTo(L * 0.22, base + H * 0.55)
  prof.lineTo(-L * 0.36, base + H * 0.62)
  prof.lineTo(-L / 2, base + H * 0.58)
  const ext = new THREE.ExtrudeGeometry(prof, { depth: W * 0.9, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 })
  ext.translate(0, 0, -W * 0.45)
  ext.rotateY(-Math.PI / 2)
  // UVs from extrude are in metres; scale so the rust texture tiles about every 2 m.
  const uv = ext.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.5)
  add(ext, paint, 0, 0, 0)
  // Undertray
  add(new THREE.BoxGeometry(W * 0.86, 0.18, L * 0.92), dark, 0, base - 0.02, 0)

  // Cabin / cage
  if (st.cabin !== 'none') {
    const ch = st.cabin === 'high' ? H * 0.55 : H * 0.4
    const cab = new THREE.Shape()
    const cz0 = -L * 0.3
    const cz1 = L * 0.12
    cab.moveTo(cz0, 0)
    cab.lineTo(cz1, 0)
    cab.lineTo(cz1 - L * 0.12, ch)
    cab.lineTo(cz0 + L * 0.05, ch)
    const cg = new THREE.ExtrudeGeometry(cab, { depth: W * 0.7, bevelEnabled: false })
    cg.translate(0, 0, -W * 0.35)
    cg.rotateY(-Math.PI / 2)
    add(cg, glass, 0, base + H * 0.58, 0)
    // roof plate
    const roof = add(new THREE.BoxGeometry(W * 0.74, 0.08, L * 0.28), paint2, 0, base + H * 0.58 + ch + 0.02, -L * 0.07)
    roof.rotation.x = 0.02
  } else {
    // open cockpit with a roll cage
    const bar = new THREE.CylinderGeometry(0.045, 0.045, 1, 6)
    for (const sx of [-1, 1]) {
      const a = add(bar, chrome, sx * W * 0.3, base + H * 0.95, -L * 0.18)
      a.scale.y = 0.75
      a.rotation.x = -0.5
      const b = add(bar, chrome, sx * W * 0.3, base + H * 0.95, -L * 0.36)
      b.scale.y = 0.6
    }
    const top = add(bar, chrome, 0, base + H * 1.22, -L * 0.3)
    top.rotation.z = Math.PI / 2
    top.scale.y = W * 0.62
    add(new THREE.BoxGeometry(W * 0.5, 0.35, 0.5), dark, 0, base + H * 0.75, -L * 0.22)
  }

  // Scrap armour plates bolted on the sides
  for (let i = 0; i < st.plates; i++) {
    const side = i % 2 === 0 ? 1 : -1
    const z = (((i * 0.37) % 1) - 0.5) * L * 0.7
    const p = add(new THREE.BoxGeometry(0.06, H * 0.32, L * 0.22), plate, side * (W * 0.47 + 0.04), base + H * 0.3, z)
    p.rotation.x = (i % 3 - 1) * 0.12
    p.rotation.z = side * 0.05
  }
  // Bull bar; lamps are fitted to the final silhouette below.
  const bb = add(new THREE.BoxGeometry(W * 0.9, 0.12, 0.12), chrome, 0, base + 0.15, L / 2 + 0.1)
  bb.castShadow = false
  // Spoiler
  if (st.spoiler) {
    add(new THREE.BoxGeometry(W * 0.95, 0.07, 0.45), paint2, 0, base + H * 0.95, -L * 0.45)
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.06, H * 0.35, 0.2), dark, sx * W * 0.3, base + H * 0.76, -L * 0.44)
  }
  // Exhausts
  const exhausts: THREE.Vector3[] = []
  for (const sx of [-1, 1]) {
    const e = add(new THREE.CylinderGeometry(0.09, 0.11, 0.6, 8), chrome, sx * W * 0.22, base + 0.12, -L / 2 - 0.12)
    e.rotation.x = Math.PI / 2
    exhausts.push(new THREE.Vector3(sx * W * 0.22, base + 0.12, -L / 2 - 0.45))
  }

  // Wheels
  const wheels: THREE.Object3D[] = []
  const steer: THREE.Object3D[] = []
  const tyre = new THREE.CylinderGeometry(wr, wr, 0.38, 14)
  tyre.rotateZ(Math.PI / 2)
  const hub = new THREE.CylinderGeometry(wr * 0.55, wr * 0.55, 0.4, 8)
  hub.rotateZ(Math.PI / 2)
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]] as const) {
    const pivot = new THREE.Group()
    pivot.position.set(sx * (W / 2 + 0.05), wr, sz * L * 0.33)
    root.add(pivot)
    const w = new THREE.Group()
    pivot.add(w)
    const t = new THREE.Mesh(tyre, darkRubber)
    t.castShadow = true
    w.add(t)
    const h = new THREE.Mesh(hub, plate)
    w.add(h)
    wheels.push(w)
    if (sz > 0) steer.push(pivot)
  }
  const lamps = fitLamps(root, body, def.id, lightMat, tailMat)
  return { root, body, wheels, steer, exhausts, wheelRadius: wr, paint: [paint, paint2], brake, taillights: lamps.taillights, headlight: lamps.headlight, custom: false }
}

/**
 * Lamps follow each car's real silhouette, taken from the body bounding box. Most cars keep a pair on
 * the nose corners; the Rato carries its lights on the roll cage top (trail-light bar) and the Agulha
 * has a single low lamp on the tip of its nose.
 */
function fitLamps(
  root: THREE.Group,
  body: THREE.Group,
  id?: CarId,
  frontMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffead5, emissiveIntensity: 3.2, roughness: 0.22 }),
  rearMat = new THREE.MeshStandardMaterial({ color: 0x8f1825, emissive: 0xff243c, emissiveIntensity: 0.75, roughness: 0.42 }),
): { headlight: THREE.SpotLight; taillights: THREE.MeshStandardMaterial } {
  body.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(body)
  const size = box.getSize(new THREE.Vector3())
  const lampW = Math.max(0.22, size.x * 0.16)
  const lampH = Math.max(0.1, size.y * 0.09)
  const zRear = box.min.z + size.z * 0.02

  /** Round lamp: a short cylinder with the cap facing forward. */
  const roundLamp = (radius: number, depth = 0.09): THREE.BufferGeometry => {
    const g = new THREE.CylinderGeometry(radius, radius, depth, 16)
    g.rotateX(Math.PI / 2)
    return g
  }
  /** Front-most bodywork at (x, y): keeps the lamps flush with the nose instead of floating. */
  const frontPoint = (x: number, y: number): number => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, box.max.z + size.z * 0.5), new THREE.Vector3(0, 0, -1), 0, size.z * 2)
    const hit = ray.intersectObject(body, true)[0]
    return hit ? hit.point.z : box.max.z
  }
  /** Top surface above (x, z): plants a lamp on a cage tube or on a hood. */
  const topPoint = (x: number, z: number): number | null => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, box.max.y + size.y * 0.5, z), new THREE.Vector3(0, -1, 0), 0, size.y * 2)
    const hit = ray.intersectObject(body, true)[0]
    return hit ? hit.point.y : null
  }

  /** Per-car tweaks for the standard front pair. */
  const PAIR: Partial<Record<CarId, { lat: number; yFrac?: number; round?: boolean; scale?: number; inset?: number; forward?: boolean }>> = {
    marimbondo: { lat: 0.16, round: true, scale: 0.6, forward: true },
    caldeira: { lat: 0.21, round: true },
    tatu: { lat: 0.3, yFrac: 0.45, round: true, inset: 0.12 },
    mamute: { lat: 0.24, forward: true },
  }

  let beamY = box.min.y + size.y * 0.42
  let beamZ = box.max.z

  if (id === 'rato') {
    // Round lamps perched on the highest point of the vehicle: walk back from the nose until the
    // roof tube is found so the pair sits over the cage, then lift them clear of the roof line.
    const x = size.x * 0.19
    let z = box.max.z - size.z * 0.24
    for (let i = 0; i < 18; i++) {
      const zz = box.max.z - size.z * (0.08 + i * 0.035)
      const top = topPoint(x, zz)
      if (top !== null && top > box.min.y + size.y * 0.6) {
        z = zz
        break
      }
    }
    // Roof height right under each lamp, so the pair sits on the cage with a short post instead of
    // hovering over an antenna that the bounding box also counts.
    const roofs = [-x, x].map(sx => topPoint(sx, z) ?? box.max.y)
    const roof = Math.max(...roofs)
    // The prior adjustment added 0.5 lampH; double that increment now and shift backward by the same amount.
    const yy = roof + lampH * 3.0
    const lampZ = z - lampH + 0.02
    const postMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.75, metalness: 0.55 })
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(lampH * 0.11, lampH * 0.13, Math.max(0.04, yy - roof), 8), postMat)
      post.position.set(sx * x, roof + (yy - roof) / 2, lampZ)
      post.castShadow = false
      body.add(post)
      const lamp = new THREE.Mesh(roundLamp(lampH * 0.6), frontMat)
      lamp.position.set(sx * x, yy, lampZ)
      lamp.castShadow = false
      body.add(lamp)
      if (sx === 1) { beamY = yy; beamZ = lampZ }
    }
  } else if (id === 'agulha') {
    // A single low lamp on the very tip of the nose, like a rocket's landing light.
    const noseY = box.min.y + size.y * 0.16
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(lampW * 0.9, lampH * 0.9, 0.1), frontMat)
    lamp.position.set(0, noseY, box.max.z + size.z * 0.01)
    lamp.castShadow = false
    body.add(lamp)
    beamY = noseY
    beamZ = box.max.z + size.z * 0.02
  } else {
    const cfg = (id && PAIR[id]) || { lat: 0.31 }
    const yy = box.min.y + size.y * (cfg.yFrac ?? 0.42)
    for (const sx of [-1, 1]) {
      const x = sx * size.x * cfg.lat
      let z = frontPoint(x, yy)
      if (cfg.forward) z = Math.max(z, box.max.z - size.z * 0.02)
      else if (cfg.inset) z -= size.z * cfg.inset
      const geo = cfg.round ? roundLamp(lampH * 0.62 * (cfg.scale ?? 1)) : new THREE.BoxGeometry(lampW, lampH, 0.07)
      const lamp = new THREE.Mesh(geo, frontMat)
      lamp.position.set(x, yy, z)
      lamp.castShadow = false
      body.add(lamp)
      if (sx === 1) { beamY = yy; beamZ = z }
    }
  }
  if (TAILLIGHTS_ENABLED) {
    for (const sx of [-1, 1]) {
      const rear = new THREE.Mesh(new THREE.BoxGeometry(lampW * 1.1, lampH, 0.07), rearMat)
      rear.position.set(sx * size.x * 0.32, box.min.y + size.y * 0.4, zRear)
      rear.castShadow = false
      body.add(rear)
    }
  } else {
    rearMat.emissiveIntensity = 0
    rearMat.color.setHex(0x2a1418)
  }
  const headlight = new THREE.SpotLight(0xffead5, 140, 80, Math.PI / 5, 0.45, 1.1)
  headlight.position.set(0, beamY, beamZ)
  headlight.target.position.set(0, beamY - 1.6, beamZ + 26)
  root.add(headlight, headlight.target)
  return { headlight, taillights: rearMat }
}

/** Fit a model: longest horizontal axis along +Z, length `length`, wheels on y = 0, centred. */
export function normalizeModel(model: THREE.Object3D, length: number, rotationY?: number): void {
  model.updateMatrixWorld(true)
  let box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  model.rotation.y = rotationY ?? (size.x > size.z ? Math.PI / 2 : 0)
  model.updateMatrixWorld(true)
  box = new THREE.Box3().setFromObject(model)
  box.getSize(size)
  const s = length / Math.max(size.x, size.z, 1e-3)
  model.scale.multiplyScalar(s)
  model.updateMatrixWorld(true)
  box = new THREE.Box3().setFromObject(model)
  const c = box.getCenter(new THREE.Vector3())
  model.position.x -= c.x
  model.position.z -= c.z
  model.position.y -= box.min.y
}

/**
 * Pull the four wheels out of a single-mesh GLB (see wheelSplit) and rebuild them as
 * spin groups under steer pivots placed at each wheel centre. Returns null if not found.
 */
function rigWheels(root: THREE.Group, body: THREE.Group, model: THREE.Object3D): { wheels: THREE.Object3D[]; steer: THREE.Object3D[]; radius: number } | null {
  const meshes: THREE.Mesh[] = []
  model.traverse(o => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh)
  })
  if (meshes.length !== 1) return null
  const mesh = meshes[0]
  root.updateMatrixWorld(true)
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld)
  const src = mesh.geometry as THREE.BufferGeometry
  // de-interleave (GLTFLoader keeps interleaved vertex buffers) so attribute arrays are flat
  const geo = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(src.attributes)) {
    const a = attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    geo.setAttribute(name, a instanceof THREE.InterleavedBufferAttribute ? a.clone() : a.clone())
  }
  if (src.index) geo.setIndex(src.index.clone())
  geo.applyMatrix4(toRoot) // root space: x lateral, y up, z forward
  const posA = geo.getAttribute('position')
  const idx = geo.getIndex()
  const split = splitWheels(posA.array as ArrayLike<number>, idx ? (idx.array as ArrayLike<number>) : null, posA.count)
  if (!split) {
    geo.dispose()
    return null
  }
  const vi = (t: number, k: number): number => (idx ? idx.getX(t * 3 + k) : t * 3 + k)
  const subset = (tris: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry()
    for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.getAttribute(name))
    const ix: number[] = []
    for (const t of tris) ix.push(vi(t, 0), vi(t, 1), vi(t, 2))
    g.setIndex(ix)
    return g
  }
  // body stays in root space: replace the mesh with a root-space copy without the wheels
  const bodyMesh = new THREE.Mesh(subset(split.bodyTris), mesh.material)
  bodyMesh.castShadow = bodyMesh.receiveShadow = true
  model.parent?.remove(model)
  body.add(bodyMesh)
  const wheels: THREE.Object3D[] = []
  const steer: THREE.Object3D[] = []
  let r = 0
  for (const w of split.wheels) {
    const g = subset(w.tris).toNonIndexed()
    g.translate(-w.center[0], -w.center[1], -w.center[2])
    const m = new THREE.Mesh(g, mesh.material)
    m.castShadow = true
    const pivot = new THREE.Group()
    pivot.position.set(w.center[0], w.center[1], w.center[2])
    const spin = new THREE.Group()
    spin.add(m)
    pivot.add(spin)
    body.add(pivot)
    wheels.push(spin)
    if (w.front) steer.push(pivot)
    r += w.radius / 4
  }
  return { wheels, steer, radius: r }
}

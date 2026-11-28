/**
 * Finds the four wheels inside a single-mesh car GLB so they can spin and steer.
 *
 * Works on root-space vertex positions (x = lateral, y = up, z = forward, wheels resting on y ≈ 0):
 * triangles are grouped into connected islands (vertices welded by position), and per corner
 * (left/right × front/rear) the biggest low, roughly round island is taken as the tyre. Small
 * islands fully inside a tyre's box (hubcaps, bolts) join it. If any corner has no tyre the
 * split is rejected and the caller keeps the model static.
 */
export type WheelPart = { tris: number[]; center: [number, number, number]; radius: number; front: boolean; left: boolean }
export type WheelSplit = { wheels: WheelPart[]; bodyTris: number[] }

type Box = { min: [number, number, number]; max: [number, number, number] }

export function splitWheels(pos: ArrayLike<number>, index: ArrayLike<number> | null, vertexCount: number): WheelSplit | null {
  const triCount = index ? Math.floor(index.length / 3) : Math.floor(vertexCount / 3)
  if (triCount < 8) return null
  const vi = (t: number, k: number): number => (index ? index[t * 3 + k] : t * 3 + k)
  // overall bounds
  const gmin = [Infinity, Infinity, Infinity], gmax = [-Infinity, -Infinity, -Infinity]
  for (let v = 0; v < vertexCount; v++)
    for (let a = 0; a < 3; a++) {
      const x = pos[v * 3 + a]
      if (x < gmin[a]) gmin[a] = x
      if (x > gmax[a]) gmax[a] = x
    }
  const W = gmax[0] - gmin[0], H = gmax[1] - gmin[1], L = gmax[2] - gmin[2]
  if (!(W > 0 && H > 0 && L > 0)) return null
  // weld vertices by quantised position
  const q = 1e-4 * Math.max(W, H, L)
  const weld = new Int32Array(vertexCount)
  const seen = new Map<string, number>()
  for (let v = 0; v < vertexCount; v++) {
    const key = `${Math.round(pos[v * 3] / q)},${Math.round(pos[v * 3 + 1] / q)},${Math.round(pos[v * 3 + 2] / q)}`
    let id = seen.get(key)
    if (id === undefined) seen.set(key, (id = seen.size))
    weld[v] = id
  }
  // union-find over welded vertices
  const parent = new Int32Array(seen.size)
  for (let i = 0; i < parent.length; i++) parent[i] = i
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  for (let t = 0; t < triCount; t++) {
    const a = find(weld[vi(t, 0)])
    for (let k = 1; k < 3; k++) {
      const b = find(weld[vi(t, k)])
      if (a !== b) parent[b] = a
    }
  }
  // islands → triangle lists + boxes
  const islands = new Map<number, { tris: number[]; box: Box }>()
  for (let t = 0; t < triCount; t++) {
    const r = find(weld[vi(t, 0)])
    let isl = islands.get(r)
    if (!isl) islands.set(r, (isl = { tris: [], box: { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] } }))
    isl.tris.push(t)
    for (let k = 0; k < 3; k++) {
      const v = vi(t, k)
      for (let a = 0; a < 3; a++) {
        const x = pos[v * 3 + a]
        if (x < isl.box.min[a]) isl.box.min[a] = x
        if (x > isl.box.max[a]) isl.box.max[a] = x
      }
    }
  }
  const list = [...islands.values()]
  const cx = (gmin[0] + gmax[0]) / 2, cz = (gmin[2] + gmax[2]) / 2
  const best = new Map<string, { tris: number[]; box: Box }>()
  for (const isl of list) {
    const { min, max } = isl.box
    const ey = max[1] - min[1], ez = max[2] - min[2], ex = max[0] - min[0]
    if (min[1] > gmin[1] + 0.12 * H) continue // must touch the ground
    if (ez < 0.08 * L || ez > 0.45 * L) continue
    const round = ey / ez
    if (round < 0.55 || round > 1.7) continue
    if (ex > 0.45 * W) continue // a full-width axle/bumper, not a tyre
    const mx = (min[0] + max[0]) / 2 - cx, mz = (min[2] + max[2]) / 2 - cz
    if (Math.abs(mx) < 0.18 * W || Math.abs(mz) < 0.12 * L) continue
    const key = `${mx < 0 ? 'L' : 'R'}${mz > 0 ? 'F' : 'B'}`
    const cur = best.get(key)
    if (!cur || isl.tris.length > cur.tris.length) best.set(key, isl)
  }
  if (best.size !== 4) return null
  const used = new Set<{ tris: number[]; box: Box }>(best.values())
  const wheels: WheelPart[] = []
  for (const [key, tyre] of best) {
    const tris = tyre.tris.slice()
    const { min, max } = tyre.box
    const pad = 0.08 * Math.max(max[1] - min[1], max[2] - min[2])
    for (const isl of list) {
      if (used.has(isl)) continue
      const b = isl.box
      let inside = true
      for (let a = 0; a < 3; a++) if (b.min[a] < min[a] - pad || b.max[a] > max[a] + pad) inside = false
      if (inside) {
        used.add(isl)
        tris.push(...isl.tris)
      }
    }
    wheels.push({
      tris,
      center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      radius: Math.max(max[1] - min[1], max[2] - min[2]) / 2,
      front: key[1] === 'F',
      left: key[0] === 'L',
    })
  }
  const bodyTris: number[] = []
  for (const isl of list) if (!used.has(isl)) bodyTris.push(...isl.tris)
  bodyTris.sort((a, b) => a - b)
  return { wheels, bodyTris }
}

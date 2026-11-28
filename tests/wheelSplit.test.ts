// @ts-ignore -- Node types are not part of the browser tsconfig; vitest runs this in Node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { splitWheels } from '../src/game/wheelSplit'

/** Minimal GLB reader: first primitive's POSITION (handles interleaving) + indices. */
function readGlb(path: string): { pos: Float32Array; index: Uint32Array } {
  const b = readFileSync(path) as { readUInt32LE(o: number): number; readUInt16LE(o: number): number; readFloatLE(o: number): number; subarray(a: number, b?: number): any }
  const jl = b.readUInt32LE(12)
  const j = JSON.parse(b.subarray(20, 20 + jl).toString())
  const bin = b.subarray(20 + jl + 8)
  const pr = j.meshes[0].primitives[0]
  const pa = j.accessors[pr.attributes.POSITION], pv = j.bufferViews[pa.bufferView]
  const stride = pv.byteStride ?? 12
  const pos = new Float32Array(pa.count * 3)
  for (let i = 0; i < pa.count; i++)
    for (let a = 0; a < 3; a++) pos[i * 3 + a] = bin.readFloatLE((pv.byteOffset ?? 0) + (pa.byteOffset ?? 0) + i * stride + a * 4)
  const ia = j.accessors[pr.indices], iv = j.bufferViews[ia.bufferView]
  const index = new Uint32Array(ia.count)
  const sz = ia.componentType === 5125 ? 4 : 2
  for (let i = 0; i < ia.count; i++) {
    const o = (iv.byteOffset ?? 0) + (ia.byteOffset ?? 0) + i * sz
    index[i] = sz === 4 ? bin.readUInt32LE(o) : bin.readUInt16LE(o)
  }
  return { pos, index }
}

describe('splitWheels', () => {
  for (const car of ['sucateiro', 'rato', 'mamute', 'agulha']) {
    it(`finds 4 wheels on ${car}.glb`, () => {
      const { pos, index } = readGlb(`public/assets/cars/${car}.glb`)
      // manifest rotationY = -90°: root = (-z, y, x)
      const root = new Float32Array(pos.length)
      for (let i = 0; i < pos.length; i += 3) {
        root[i] = -pos[i + 2]
        root[i + 1] = pos[i + 1]
        root[i + 2] = pos[i]
      }
      const s = splitWheels(root, index, pos.length / 3)
      expect(s).not.toBeNull()
      expect(s!.wheels.length).toBe(4)
      expect(s!.wheels.filter(w => w.front).length).toBe(2)
      expect(s!.wheels.filter(w => w.left).length).toBe(2)
      const tris = s!.bodyTris.length + s!.wheels.reduce((n, w) => n + w.tris.length, 0)
      expect(tris).toBe(index.length / 3)
    })
  }
  it('rejects a mesh without wheels', () => {
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1])
    const index = new Uint32Array([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6])
    expect(splitWheels(pos, index, 8)).toBeNull()
  })
})

import * as THREE from 'three'
import type { RampDef, TrackDef } from './data'

/**
 * Track geometry without rendering: a closed main spline plus open branch splines that leave and
 * rejoin it. Everything a car needs (corridor test, height, progress) comes from `Path.project`.
 */

export type Frame = { x: number; y: number; z: number; tx: number; tz: number; rx: number; rz: number }

export function yawFromTangent(frame: Pick<Frame, 'tx' | 'tz'>) {
  return Math.atan2(frame.tx, frame.tz)
}
export type Projection = Frame & { path: number; s: number; lat: number; beyond: boolean; d2: number }

type Ramp = { s0: number; s1: number; h: number; lat0: number; lat1: number }

export class Path {
  readonly n: number
  readonly px: Float32Array
  readonly py: Float32Array
  readonly pz: Float32Array
  readonly tx: Float32Array
  readonly tz: Float32Array
  readonly s: Float32Array
  readonly length: number
  readonly ramps: Ramp[] = []
  /** Branch → main progress mapping (metres on the main path). */
  mainFrom = 0
  mainTo = 0

  constructor(points: THREE.Vector3[], readonly closed: boolean, readonly hw: number, readonly index: number) {
    const n = points.length
    this.n = n
    this.px = new Float32Array(n)
    this.py = new Float32Array(n)
    this.pz = new Float32Array(n)
    this.tx = new Float32Array(n)
    this.tz = new Float32Array(n)
    this.s = new Float32Array(n + 1)
    points.forEach((p, i) => {
      this.px[i] = p.x
      this.py[i] = p.y
      this.pz[i] = p.z
    })
    let acc = 0
    for (let i = 0; i < n; i++) {
      this.s[i] = acc
      const j = this.next(i)
      if (j >= 0) acc += Math.hypot(this.px[j] - this.px[i], this.pz[j] - this.pz[i])
    }
    this.s[n] = acc
    this.length = acc
    for (let i = 0; i < n; i++) {
      const a = this.closed ? (i - 1 + n) % n : Math.max(0, i - 1)
      const b = this.closed ? (i + 1) % n : Math.min(n - 1, i + 1)
      const dx = this.px[b] - this.px[a]
      const dz = this.pz[b] - this.pz[a]
      const l = Math.hypot(dx, dz) || 1
      this.tx[i] = dx / l
      this.tz[i] = dz / l
    }
  }

  private next(i: number): number {
    if (i + 1 < this.n) return i + 1
    return this.closed ? 0 : -1
  }

  addRamp(r: RampDef): void {
    const s0 = r.at * this.length
    this.ramps.push({ s0, s1: s0 + r.len, h: r.h, lat0: r.lat[0], lat1: r.lat[1] })
  }

  /** Extra height from kicker ramps at (s, lat). */
  rampHeight(s: number, lat: number): number {
    for (const r of this.ramps) {
      if (s >= r.s0 && s <= r.s1 && lat >= r.lat0 && lat <= r.lat1) return (r.h * (s - r.s0)) / (r.s1 - r.s0)
    }
    return 0
  }

  wrap(s: number): number {
    if (!this.closed) return Math.max(0, Math.min(this.length, s))
    return ((s % this.length) + this.length) % this.length
  }

  /** Interpolated frame at arc length s. */
  frameAt(sIn: number): Frame {
    const s = this.wrap(sIn)
    // binary search the segment
    let lo = 0
    let hi = this.closed ? this.n : this.n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.s[mid] <= s) lo = mid
      else hi = mid
    }
    const i = lo
    const j = this.closed ? (i + 1) % this.n : Math.min(this.n - 1, i + 1)
    const seg = this.s[i + 1] - this.s[i] || 1
    const t = Math.max(0, Math.min(1, (s - this.s[i]) / seg))
    let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t
    let tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t
    const l = Math.hypot(tx, tz) || 1
    tx /= l
    tz /= l
    return {
      x: this.px[i] + (this.px[j] - this.px[i]) * t,
      y: this.py[i] + (this.py[j] - this.py[i]) * t,
      z: this.pz[i] + (this.pz[j] - this.pz[i]) * t,
      tx, tz, rx: -tz, rz: tx,
    }
  }

  /** Nearest point on the polyline to (x, z). */
  project(x: number, z: number): Projection {
    let best = 0
    let bd = Infinity
    for (let i = 0; i < this.n; i++) {
      const dx = this.px[i] - x
      const dz = this.pz[i] - z
      const d = dx * dx + dz * dz
      if (d < bd) {
        bd = d
        best = i
      }
    }
    let segA = best
    let segT = 0
    let segD = Infinity
    for (const a of [best - 1, best]) {
      let ia = a
      if (this.closed) ia = (a + this.n) % this.n
      else if (a < 0 || a >= this.n - 1) continue
      const ib = this.closed ? (ia + 1) % this.n : ia + 1
      const ax = this.px[ia]
      const az = this.pz[ia]
      const bx = this.px[ib] - ax
      const bz = this.pz[ib] - az
      const len2 = bx * bx + bz * bz || 1
      const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / len2))
      const qx = ax + bx * t - x
      const qz = az + bz * t - z
      const d = qx * qx + qz * qz
      if (d < segD) {
        segD = d
        segA = ia
        segT = t
      }
    }
    const s = this.s[segA] + (this.s[segA + 1] - this.s[segA]) * segT
    const f = this.frameAt(s)
    const lat = (x - f.x) * f.rx + (z - f.z) * f.rz
    let beyond = false
    if (!this.closed) {
      const along = (x - f.x) * f.tx + (z - f.z) * f.tz
      beyond = (s <= 0.01 && along < -0.5) || (s >= this.length - 0.01 && along > 0.5)
    }
    return { ...f, path: this.index, s, lat, beyond, d2: segD }
  }

  /** Map arc length on this path to progress on the main path. */
  toMain(s: number, mainLength: number): number {
    if (this.index === 0) return s
    const u = this.length > 0 ? s / this.length : 0
    let span = this.mainTo - this.mainFrom
    if (span < 0) span += mainLength
    return (this.mainFrom + u * span) % mainLength
  }
}

export class Track {
  readonly paths: Path[] = []
  readonly main: Path
  readonly length: number
  readonly groundY: number
  readonly maxY: number

  constructor(readonly def: TrackDef) {
    const ctrl: THREE.Vector3[] = []
    const N = 36
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2
      let r = 1
      for (const [a, k, p] of def.harmonics) r += a * Math.cos(k * th + p)
      r *= def.radius
      let y = 0
      for (const [a, k, p] of def.heights) y += a * Math.sin(k * th + p)
      ctrl.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r))
    }
    const minY = Math.min(...ctrl.map(p => p.y))
    for (const p of ctrl) p.y -= minY - 0.6
    const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal')
    const L = curve.getLength()
    const pts = curve.getSpacedPoints(Math.round(L / 2)).slice(0, -1)
    this.main = new Path(pts, true, def.width / 2, 0)
    this.paths.push(this.main)
    this.length = this.main.length

    def.branches.forEach((b, bi) => {
      const sFrom = b.from * L
      const sTo = b.to * L
      const span = sTo - sFrom
      const mid = this.main.frameAt(sFrom + span / 2)
      // Inward = towards the layout centre (origin).
      const towardCentre = -(mid.x * mid.rx + mid.z * mid.rz) > 0 ? 1 : -1
      const side = b.inward ? towardCentre : -towardCentre
      const cps: THREE.Vector3[] = []
      const M = 16
      const a = this.main.frameAt(sFrom)
      const z = this.main.frameAt(sTo)
      for (let k = 0; k <= M; k++) {
        const u = k / M
        const f = this.main.frameAt(sFrom + span * u)
        const bump = Math.sin(Math.PI * u) ** 2
        if (b.inward) {
          // Shortcut: blend from the main line into the straight chord between both junctions.
          const cx = a.x + (z.x - a.x) * u
          const cy = a.y + (z.y - a.y) * u
          const cz = a.z + (z.z - a.z) * u
          const e = Math.min(1, Math.min(u, 1 - u) / 0.36)
          const w = e * e * (3 - 2 * e)
          cps.push(new THREE.Vector3(f.x + (cx - f.x) * w, f.y + (cy - f.y) * w + (b.rise ?? 0) * bump, f.z + (cz - f.z) * w))
        } else {
          const o = side * (b.offset ?? 40) * bump
          cps.push(new THREE.Vector3(f.x + f.rx * o, f.y + (b.rise ?? 0) * bump, f.z + f.rz * o))
        }
      }
      const bc = new THREE.CatmullRomCurve3(cps, false, 'centripetal')
      const bl = bc.getLength()
      const path = new Path(bc.getSpacedPoints(Math.max(8, Math.round(bl / 2))), false, def.width / 2 - 1, bi + 1)
      path.mainFrom = sFrom
      path.mainTo = sTo
      this.paths.push(path)
    })
    for (const r of def.ramps) this.paths[r.path]?.addRamp(r)
    let lo = Infinity
    let hi = -Infinity
    for (const p of this.paths) for (const y of p.py) {
      lo = Math.min(lo, y)
      hi = Math.max(hi, y)
    }
    this.groundY = lo - 0.35
    this.maxY = hi
  }

  /** Projection onto every path. */
  projectAll(x: number, z: number): Projection[] {
    return this.paths.map(p => p.project(x, z))
  }

  /** True when (x, z) lies inside `path`'s corridor (shrunk by `margin`). */
  static inside(p: Projection, hw: number, margin: number): boolean {
    return !p.beyond && Math.abs(p.lat) <= hw - margin
  }

  /** Whether a world point is on any drivable corridor (used for prop clearance). */
  clearance(x: number, z: number): number {
    let best = Infinity
    for (const p of this.paths) {
      const pr = p.project(x, z)
      if (pr.beyond) continue
      best = Math.min(best, Math.abs(pr.lat) - p.hw)
    }
    return best
  }

  /** Is (x,z) covered by a corridor other than `except`? */
  coveredByOther(x: number, z: number, except: number, margin = 0): boolean {
    for (const p of this.paths) {
      if (p.index === except) continue
      const pr = p.project(x, z)
      if (!pr.beyond && Math.abs(pr.lat) < p.hw - margin) return true
    }
    return false
  }

  heightAt(path: number, s: number, lat: number): number {
    const p = this.paths[path]
    return p.frameAt(s).y + p.rampHeight(s, lat)
  }

  mainProgress(path: number, s: number): number {
    return this.paths[path].toMain(s, this.length)
  }
}

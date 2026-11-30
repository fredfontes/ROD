import { describe, expect, it } from 'vitest'
import { TRACKS } from '../src/game/data'
import { Track, yawFromTangent } from '../src/game/track'

describe('track geometry', () => {
  for (const def of TRACKS) {
    describe(def.name, () => {
      const track = new Track(def)
      it('has a raceable lap length', () => {
        expect(track.length).toBeGreaterThan(1100)
        expect(track.length).toBeLessThan(2200)
      })
      it('main loop never crosses itself', () => {
        const m = track.main
        for (let i = 0; i < m.n; i += 3) {
          for (let j = i + 3; j < m.n; j += 3) {
            const ds = Math.min(Math.abs(m.s[i] - m.s[j]), track.length - Math.abs(m.s[i] - m.s[j]))
            if (ds < 60) continue
            const d = Math.hypot(m.px[i] - m.px[j], m.pz[i] - m.pz[j])
            expect(d, `samples ${i}/${j}`).toBeGreaterThan(def.width + 6)
          }
        }
      })
      it('branches split away from the main road and rejoin it', () => {
        expect(track.paths.length).toBe(def.branches.length + 1)
        for (const b of track.paths.slice(1)) {
          const start = track.main.project(b.px[0], b.pz[0])
          const end = track.main.project(b.px[b.n - 1], b.pz[b.n - 1])
          expect(Math.abs(start.lat)).toBeLessThan(0.5)
          expect(Math.abs(end.lat)).toBeLessThan(0.5)
          const mid = Math.floor(b.n / 2)
          expect(track.coveredByOther(b.px[mid], b.pz[mid], b.index)).toBe(false)
          // the middle of a branch must not touch any other part of the main loop either
          for (let i = Math.floor(b.n * 0.3); i < b.n * 0.7; i++) {
            const pr = track.main.project(b.px[i], b.pz[i])
            expect(Math.abs(pr.lat)).toBeGreaterThan(def.width)
          }
        }
      })
      it('projects onto the main road with progress and zero lateral offset', () => {
        const f = track.main.frameAt(300)
        const p = track.main.project(f.x + f.rx * 3, f.z + f.rz * 3)
        expect(p.s).toBeCloseTo(300, 0)
        expect(p.lat).toBeCloseTo(3, 1)
      })
      it('maps branch progress into main progress monotonically', () => {
        for (const b of track.paths.slice(1)) {
          let prev = -1
          for (let s = 0; s <= b.length; s += b.length / 10) {
            let m = b.toMain(s, track.length)
            if (prev >= 0 && m < prev - track.length / 2) m += track.length
            expect(m).toBeGreaterThanOrEqual(prev)
            prev = m
          }
        }
      })
      it('ramps raise the road only inside their lateral span', () => {
        for (const r of def.ramps) {
          const p = track.paths[r.path]
          const s = r.at * p.length + r.len * 0.9
          expect(p.rampHeight(s, (r.lat[0] + r.lat[1]) / 2)).toBeGreaterThan(r.h * 0.8)
          expect(p.rampHeight(s, r.lat[1] + 1)).toBe(0)
        }
      })
    })
  }
})

describe('yaw from tangent', () => {
  it('aligns cardinal and diagonal headings with the XZ tangent', () => {
    for (const tangent of [
      { tx: 0, tz: 1 },
      { tx: 1, tz: 0 },
      { tx: 0, tz: -1 },
      { tx: -1, tz: 0 },
      { tx: Math.SQRT1_2, tz: Math.SQRT1_2 },
      { tx: -Math.SQRT1_2, tz: Math.SQRT1_2 },
      { tx: Math.SQRT1_2, tz: -Math.SQRT1_2 },
      { tx: -Math.SQRT1_2, tz: -Math.SQRT1_2 },
    ]) {
      const yaw = yawFromTangent(tangent)
      expect(Math.sin(yaw)).toBeCloseTo(tangent.tx, 10)
      expect(Math.cos(yaw)).toBeCloseTo(tangent.tz, 10)
    }
  })
})

import { describe, expect, it } from 'vitest'
import { portraitAhead, portraitDist, portraitFov, portraitLook } from '../src/game/race'

// A portrait phone sees the same vertical slice but a much narrower horizontal one; the rig
// compensates by widening the fov and stepping back, and must leave landscape untouched.
describe('portrait camera compensation', () => {
  it('keeps landscape values untouched', () => {
    expect(portraitFov(68, 16 / 9)).toBe(68)
    expect(portraitFov(68, 1)).toBe(68)
    expect(portraitDist(8.2, 1.78)).toBe(8.2)
    expect(portraitAhead(4, 1.78)).toBe(4)
    expect(portraitLook(1.4, 1.78)).toBe(1.4)
  })

  it('widens the fov on portrait phones', () => {
    const wide = portraitFov(68, 9 / 19.5)
    expect(wide).toBeGreaterThan(68)
    expect(wide).toBeLessThanOrEqual(104)
    // narrower aspect → wider compensation, never decreasing
    expect(portraitFov(68, 0.5)).toBeGreaterThanOrEqual(portraitFov(68, 0.75))
  })

  it('caps the fov so the projection never turns fisheye', () => {
    expect(portraitFov(72, 0.2)).toBe(93)
    expect(portraitFov(90, 0.3)).toBe(104)
  })

  it('pulls the rig back and aims further down the road in portrait', () => {
    expect(portraitDist(8.2, 0.46)).toBeCloseTo(9.184, 3)
    expect(portraitAhead(4, 0.46)).toBeCloseTo(6.4, 3)
    expect(portraitLook(1.4, 0.46)).toBeCloseTo(1.148, 3)
  })
})

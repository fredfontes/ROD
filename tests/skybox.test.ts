import { describe, expect, it } from 'vitest'
import { FAMILY_TRACK, panoramaIdOf, TRACKS } from '../src/game/data'

/**
 * Every variant circuit must render the same sky as the track it descends from, so the panorama
 * lookup is resolved by theme family instead of by track id.
 */
describe('skybox per track family', () => {
  const expected: Record<string, string> = {
    poco7: 'poco7',
    poco7b: 'poco7',
    poco7c: 'poco7',
    refinaria: 'refinaria',
    refinariab: 'refinaria',
    refinariac: 'refinaria',
    fundicao: 'fundicao',
    fundicaob: 'fundicao',
    fundicaoc: 'fundicao',
    plataforma: 'plataforma',
    plataformab: 'plataforma',
    plataformac: 'plataforma',
  }

  it('maps all twelve circuits to their origin panorama', () => {
    expect(TRACKS).toHaveLength(12)
    for (const track of TRACKS) expect(panoramaIdOf(track)).toBe(expected[track.id])
  })

  it('points each family at a panorama that exists in the loader table', () => {
    const families = new Set(TRACKS.map(panoramaIdOf))
    expect([...families].sort()).toEqual(['fundicao', 'plataforma', 'poco7', 'refinaria'])
    for (const id of Object.values(FAMILY_TRACK)) expect(families.has(id)).toBe(true)
  })

  it('keeps theme, fog and lighting identical inside a family', () => {
    for (const track of TRACKS) {
      const origin = TRACKS.find(t => t.id === panoramaIdOf(track))!
      expect(track.theme).toBe(origin.theme)
      expect(track.props).toBe(origin.props)
    }
  })
})

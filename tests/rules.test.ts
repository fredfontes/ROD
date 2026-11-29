import { describe, expect, it } from 'vitest'
import { POINTS, RIVALS, TRACKS } from '../src/game/data'
import { applyRace, effectiveStats, formatTime, impactDamage, newChampionship, noUpgrades, performance, PLAYER_ID, pointsFor, rank, standings, upgradeCost } from '../src/game/rules'

describe('upgrades', () => {
  it('improves stats per level and caps cost', () => {
    const base = effectiveStats('sucateiro')
    const up = effectiveStats('sucateiro', { ...noUpgrades(), motor: 2, blindagem: 3 })
    expect(up.maxSpeed).toBeGreaterThan(base.maxSpeed)
    expect(up.damageTaken).toBeLessThan(base.damageTaken)
    expect(upgradeCost(0)).toBe(90)
    expect(upgradeCost(3)).toBeNull()
  })
})

describe('damage', () => {
  it('ignores light scrapes and caps big hits', () => {
    expect(impactDamage(8, 1)).toBe(0)
    expect(impactDamage(19, 1)).toBeCloseTo(14)
    expect(impactDamage(200, 1)).toBe(60)
    expect(impactDamage(19, 0.5)).toBeCloseTo(7)
  })
  it('a damaged car loses power', () => {
    expect(performance(100)).toBe(1)
    expect(performance(0)).toBeCloseTo(0.62)
  })
})

describe('race ranking', () => {
  it('puts finishers by time, then distance, wrecks last', () => {
    const r = rank([
      { id: 'a', dist: 100, finished: false, finishTime: 0, destroyed: false },
      { id: 'b', dist: 900, finished: true, finishTime: 80, destroyed: false },
      { id: 'c', dist: 990, finished: false, finishTime: 0, destroyed: true },
      { id: 'd', dist: 900, finished: true, finishTime: 75, destroyed: false },
      { id: 'e', dist: 400, finished: false, finishTime: 0, destroyed: false },
    ])
    expect(r.map(e => e.id)).toEqual(['d', 'b', 'e', 'a', 'c'])
  })
})

describe('championship', () => {
  it('awards points and ends after the last track', () => {
    let ch = newChampionship('rato')
    const order = [PLAYER_ID, ...RIVALS.map(r => r.id)]
    for (let i = 0; i < TRACKS.length; i++) {
      ch = applyRace(ch, order.map((id, position) => ({ id, position, destroyed: id === 'corvo' })))
    }
    expect(ch.finished).toBe(true)
    expect(ch.points[PLAYER_ID]).toBe(POINTS[0] * TRACKS.length)
    expect(ch.points.corvo).toBe(0)
    expect(standings(ch)[0].id).toBe(PLAYER_ID)
    expect(ch.history[PLAYER_ID]).toEqual(TRACKS.map(() => 1))
    expect(pointsFor(0, true)).toBe(0)
  })
})

describe('format', () => {
  it('formats race clocks', () => {
    expect(formatTime(83.456)).toBe('1:23.46')
    expect(formatTime(5)).toBe('0:05.00')
  })
})

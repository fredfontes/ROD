import { describe, expect, it } from 'vitest'
import { RIVALS, TRACKS } from '../src/game/data'
import { effectiveStats, PLAYER_ID } from '../src/game/rules'
import { RaceSim, type DriverSetup } from '../src/game/sim'

const setups = (): DriverSetup[] => [
  ...RIVALS.map(r => ({ id: r.id, name: r.name, carId: r.car, stats: effectiveStats(r.car), color: r.color, isPlayer: false, skill: r.skill, aggression: r.aggression })),
  { id: PLAYER_ID, name: 'Você', carId: 'sucateiro', stats: effectiveStats('sucateiro'), color: 0xffffff, isPlayer: true, skill: 0.95, aggression: 0.5 },
]

describe('AI race simulation', () => {
  for (const def of TRACKS) {
    it(`${def.name}: autopilot field completes 3 laps`, () => {
      const sim = new RaceSim(def, setups(), 3, 7)
      const dt = 1 / 60
      let steps = 0
      const stats = { walls: 0, crush: 0, explode: 0, pickups: 0, branches: new Set<number>() }
      while (steps < 60 * 400 && !sim.cars.every(c => c.finished || c.destroyed)) {
        sim.step(dt, null)
        for (const e of sim.carEvents) if (e.type === 'wall') stats.walls++
        for (const e of sim.hazardEvents) {
          if (e.type === 'crush') stats.crush++
          if (e.type === 'explode') stats.explode++
          if (e.type === 'pickup') stats.pickups++
        }
        for (const c of sim.cars) if (c.path) stats.branches.add(c.path)
        steps++
      }
      const finished = sim.cars.filter(c => c.finished)
      const times = finished.map(c => c.finishTime.toFixed(1)).join(', ')
      console.log(`${def.id}: finished ${finished.length}/6 times [${times}] walls ${stats.walls} crush ${stats.crush} boom ${stats.explode} pickups ${stats.pickups} branches ${[...stats.branches]} health ${sim.cars.map(c => Math.round(c.health)).join('/')}`)
      expect(finished.length).toBeGreaterThanOrEqual(4)
      for (const c of finished) expect(c.finishTime).toBeLessThan(260)
      expect(stats.branches.size).toBeGreaterThan(0)
    }, 60_000)
  }
})

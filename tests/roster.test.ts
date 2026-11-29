import { describe, expect, it } from 'vitest'
import { CARS, RIVALS, selectableCars } from '../src/game/data'
import { assignRivalCars } from '../src/game/roster'
import { effectiveStats } from '../src/game/rules'

describe('Carrasco roster integration', () => {
  it('has strictly superior key performance stats to every existing car', () => {
    const stats = effectiveStats('carrasco')
    for (const car of CARS.filter(car => car.id !== 'carrasco')) {
      expect(stats.maxSpeed).toBeGreaterThan(car.stats.maxSpeed)
      expect(stats.accel).toBeGreaterThan(car.stats.accel)
      expect(stats.grip * stats.steer).toBeGreaterThan(car.stats.grip * car.stats.steer)
      expect(1 / stats.damageTaken).toBeGreaterThan(1 / car.stats.damageTaken)
    }
  })

  it('assigns one distinct chassis to every championship driver', () => {
    for (const car of selectableCars(0)) {
      const grid = assignRivalCars(car.id, false)
      const ids = [car.id, ...grid.map(x => x.carId)]
      expect(grid).toHaveLength(RIVALS.length)
      expect(new Set(ids).size).toBe(ids.length)
      expect(grid.find(x => x.rival.id === 'carrasco')?.carId).toBe('carrasco')
    }
  })

  it('keeps Carrasco out of free play rival grids and avoids duplicate chassis', () => {
    for (const car of CARS) {
      const grid = assignRivalCars(car.id, true)
      const ids = [car.id, ...grid.map(x => x.carId)]
      expect(grid.some(x => x.rival.id === 'carrasco')).toBe(false)
      expect(grid).toHaveLength(RIVALS.length - 1)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })
})

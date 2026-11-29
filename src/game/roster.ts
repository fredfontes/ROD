import { CARS, RIVALS, type CarId, type RivalDef } from './data'

export type RivalCarAssignment = { rival: RivalDef; carId: CarId }

/**
 * Assign unique chassis to each opponent while preserving the elite Carrasco rival in championships.
 * Free races retain their existing seven-rival roster; an unlocked player may still drive Carrasco.
 */
export function assignRivalCars(playerCar: CarId, free: boolean): RivalCarAssignment[] {
  const rivals = free ? RIVALS.filter(rival => rival.id !== 'carrasco') : RIVALS
  const standardCars = CARS.filter(car => car.id !== 'carrasco')
  const reserved = new Set(rivals.filter(rival => rival.car !== playerCar).map(rival => rival.car))
  const taken = new Set<CarId>([playerCar])

  return rivals.map(rival => {
    const pool = rival.id === 'carrasco' ? CARS : standardCars
    const fallback = pool.find(car => !taken.has(car.id) && !reserved.has(car.id))
      ?? pool.find(car => !taken.has(car.id))
    const carId = taken.has(rival.car) ? (fallback?.id ?? rival.car) : rival.car
    taken.add(carId)
    return { rival, carId }
  })
}

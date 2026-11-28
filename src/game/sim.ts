import { Driver, mulberry32 } from './ai'
import { Car, collideCars, NO_INPUT, type CarEvent, type CarInput } from './car'
import type { CarId, TrackDef } from './data'
import { Barrel, barrelCluster, Crusher, Pickup, Puddle, type AvoidSpot, type HazardEvent } from './hazards'
import { rank, type EffectiveStats } from './rules'
import { Track } from './track'

export type DriverSetup = {
  id: string
  name: string
  carId: CarId
  stats: EffectiveStats
  color: number
  isPlayer: boolean
  skill: number
  aggression: number
}

export const COUNTDOWN = 3.6
export type RacePhase = 'countdown' | 'racing' | 'done'

/**
 * Pure race simulation: no three.js scene. The view reads `cars`/hazards and the events each
 * step; tests drive it headless to check AI can finish every track.
 */
export class RaceSim {
  readonly track: Track
  readonly cars: Car[] = []
  readonly drivers: Driver[] = []
  readonly crushers: Crusher[] = []
  readonly puddles: Puddle[] = []
  readonly barrels: Barrel[] = []
  readonly pickups: Pickup[] = []
  readonly avoid: AvoidSpot[] = []
  player?: Car
  time = -COUNTDOWN
  phase: RacePhase = 'countdown'
  carEvents: CarEvent[] = []
  hazardEvents: HazardEvent[] = []
  /** Frozen classification captured when the player's race ends. */
  final: Car[] | null = null

  constructor(def: TrackDef, setups: DriverSetup[], readonly laps: number, seed = 1) {
    this.track = new Track(def)
    const rng = mulberry32(seed)
    setups.forEach((d, i) => {
      const car = new Car(d.id, d.name, d.carId, d.stats, d.color, d.isPlayer)
      const row = Math.floor(i / 2)
      car.place(this.track, this.track.length - 12 - row * 9, i % 2 === 0 ? -3.6 : 3.6)
      this.cars.push(car)
      this.drivers.push(new Driver(car, this.track, d.isPlayer ? 0.95 : d.skill, d.aggression, mulberry32(Math.floor(rng() * 1e9))))
      if (d.isPlayer) this.player = car
    })
    def.hazards.forEach((h, i) => {
      if (h.type === 'crusher') this.crushers.push(new Crusher(this.track, h.at, h.period ?? 4, (i * 1.37) % 3))
      else if (h.type === 'puddle') this.puddles.push(new Puddle(this.track, h, h.r))
      else {
        const cluster = barrelCluster(this.track, h)
        this.barrels.push(...cluster)
        const p = this.track.paths[h.path]
        const s = h.at * p.length
        this.avoid.push({ path: h.path, s: s + 1, lat: h.lat - Math.sign(h.lat || 1) * 1.3, r: 3, active: () => cluster.some(b => b.alive) })
      }
    })
    for (const p of this.puddles) this.avoid.push({ path: p.at.path, s: p.at.s, lat: p.at.lat, r: p.r, active: () => true })
    for (const p of def.pickups) this.pickups.push(new Pickup(this.track, p))
  }

  /** Advance one fixed step. `playerInput` null = autopilot (demo / after finish). */
  step(dt: number, playerInput: CarInput | null): void {
    this.carEvents.length = 0
    this.hazardEvents.length = 0
    this.time += dt
    const t = this.time
    if (this.phase === 'countdown' && t >= 0) this.phase = 'racing'
    const racing = this.phase !== 'countdown'
    const leader = Math.max(...this.cars.map(c => c.dist))
    const playerDist = this.player?.dist ?? leader
    const ctx = { avoid: this.avoid, crushers: this.crushers, leaderGap: 0, cars: this.cars }
    this.cars.forEach((car, i) => {
      let inp: CarInput = NO_INPUT
      if (racing) {
        if (car.isPlayer && playerInput && !car.finished) inp = playerInput
        else {
          ctx.leaderGap = car.isPlayer ? 0 : car.dist - playerDist
          inp = this.drivers[i].think(dt, t, ctx)
          if (car.finished && !car.isPlayer) inp = { ...inp, throttle: inp.throttle * 0.6, nitro: false }
        }
      } else if (car.isPlayer && playerInput) {
        // Revving on the grid only.
        inp = { ...NO_INPUT, throttle: 0 }
      }
      car.step(dt, inp, this.track, this.laps, Math.max(0, t), this.carEvents)
    })
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) collideCars(this.cars[i], this.cars[j], this.carEvents, t)
    }
    if (racing) {
      for (const c of this.crushers) c.update(t, this.cars, this.hazardEvents, this.carEvents)
      for (const p of this.puddles) p.update(dt, t, this.cars, this.hazardEvents, this.carEvents)
      for (const b of this.barrels) b.update(t, this.cars, this.hazardEvents, this.carEvents)
      for (const p of this.pickups) p.update(t, this.cars, this.hazardEvents)
    }
    const p = this.player
    if (!this.final && p && (p.finished || p.destroyed)) {
      this.final = this.standings()
      this.phase = 'done'
    }
    if (!this.final && !p && this.cars.every(c => c.finished || c.destroyed)) {
      this.final = this.standings()
      this.phase = 'done'
    }
  }

  standings(): Car[] {
    return rank(this.cars)
  }

  positionOf(car: Car): number {
    return this.standings().indexOf(car)
  }
}

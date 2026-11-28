import type { Car, CarEvent } from './car'
import type { HazardDef, PickupDef } from './data'
import type { Track } from './track'

/** Gameplay hazards and pickups (logic only; meshes live in world.ts). */

type Placed = { path: number; s: number; lat: number; x: number; y: number; z: number; tx: number; tz: number; rx: number; rz: number }

function place(track: Track, path: number, at: number, lat: number): Placed {
  const p = track.paths[path] ?? track.main
  const s = at * p.length
  const f = p.frameAt(s)
  return { path: p.index, s, lat, x: f.x + f.rx * lat, y: f.y, z: f.z + f.rz * lat, tx: f.tx, tz: f.tz, rx: f.rx, rz: f.rz }
}

export type HazardEvent =
  | { type: 'explode'; x: number; y: number; z: number; car: Car }
  | { type: 'crush'; x: number; y: number; z: number; car: Car }
  | { type: 'slam'; x: number; y: number; z: number }
  | { type: 'pickup'; kind: PickupDef['type']; x: number; y: number; z: number; car: Car }
  | { type: 'toxic'; car: Car; x: number; y: number; z: number }

export const CRUSHER_HALF_LAT = 6.6
export const CRUSHER_HALF_ALONG = 2.8

export class Crusher {
  readonly at: Placed
  private lastSlam = new Map<string, number>()
  private slamCycle = -1
  constructor(track: Track, at: number, readonly period: number, readonly phase: number) {
    this.at = place(track, 0, at, 0)
  }

  /** Hammer height 0 (slammed) .. 1 (raised) at time t. */
  height(t: number): number {
    const P = this.period
    const c = (((t + this.phase) % P) + P) % P
    if (c < 0.9) return 0.5 - 0.5 * Math.cos((c / 0.9) * Math.PI)
    if (c < P - 0.35) return 1
    if (c < P - 0.2) return 1 - (c - (P - 0.35)) / 0.15
    return 0
  }

  /** Warning phase (lights flash) shortly before the slam. */
  warning(t: number): boolean {
    const P = this.period
    const c = (((t + this.phase) % P) + P) % P
    return c >= P - 1.3 && c < P - 0.2
  }

  /** Seconds until the hammer is next low (< 0.3), 0 if low now. */
  timeToDanger(t: number): number {
    const P = this.period
    const c = (((t + this.phase) % P) + P) % P
    if (this.height(t) < 0.3) return 0
    return Math.max(0, P - 0.3 - c)
  }

  update(t: number, cars: Car[], out: HazardEvent[], carEvents: CarEvent[]): void {
    const P = this.period
    const cycle = Math.floor((t + this.phase) / P)
    const h = this.height(t)
    if (h === 0 && cycle !== this.slamCycle) {
      this.slamCycle = cycle
      out.push({ type: 'slam', x: this.at.x, y: this.at.y, z: this.at.z })
    }
    if (h > 0.2) return
    for (const car of cars) {
      if (car.destroyed || car.y - this.at.y > 3) continue
      const dx = car.x - this.at.x
      const dz = car.z - this.at.z
      const along = dx * this.at.tx + dz * this.at.tz
      const lat = dx * this.at.rx + dz * this.at.rz
      if (Math.abs(along) > CRUSHER_HALF_ALONG + 1.2 || Math.abs(lat) > CRUSHER_HALF_LAT + 0.6) continue
      if (this.lastSlam.get(car.id) === cycle) continue
      this.lastSlam.set(car.id, cycle)
      // Squash: big damage, kill speed, shove the car out of the footprint.
      car.vx *= 0.08
      car.vz *= 0.08
      const push = (along >= 0 ? 1 : -1) * (CRUSHER_HALF_ALONG + 1.6 - Math.abs(along))
      car.x += this.at.tx * push
      car.z += this.at.tz * push
      car.damage(48 * car.stats.damageTaken, carEvents, t)
      out.push({ type: 'crush', x: car.x, y: car.y, z: car.z, car })
    }
  }
}

export class Puddle {
  readonly at: Placed
  constructor(track: Track, def: Extract<HazardDef, { type: 'puddle' }>, readonly r: number) {
    this.at = place(track, def.path, def.at, def.lat)
  }
  update(dt: number, t: number, cars: Car[], out: HazardEvent[], carEvents: CarEvent[]): void {
    for (const car of cars) {
      if (car.destroyed || !car.onGround) continue
      if ((car.x - this.at.x) ** 2 + (car.z - this.at.z) ** 2 > this.r * this.r) continue
      if (car.toxic <= 0) out.push({ type: 'toxic', car, x: car.x, y: car.y, z: car.z })
      car.toxic = 0.35
      car.damage(11 * dt * car.stats.damageTaken, carEvents, t)
    }
  }
}

export class Barrel {
  alive = true
  respawnAt = 0
  /** Barrels of one cluster go up together (one hit, one damage). */
  group: Barrel[] = []
  constructor(readonly x: number, readonly y: number, readonly z: number) {}
  update(t: number, cars: Car[], out: HazardEvent[], carEvents: CarEvent[]): void {
    if (!this.alive) {
      if (t >= this.respawnAt && !cars.some(c => (c.x - this.x) ** 2 + (c.z - this.z) ** 2 < 36)) this.alive = true
      return
    }
    for (const car of cars) {
      if (car.destroyed || car.y - this.y > 2) continue
      const dx = car.x - this.x
      const dz = car.z - this.z
      if (dx * dx + dz * dz > 2.1 * 2.1) continue
      for (const b of this.group.length ? this.group : [this]) {
        if (b !== this && b.alive) out.push({ type: 'explode', x: b.x, y: b.y + 0.6, z: b.z, car })
        b.alive = false
        b.respawnAt = t + 12
      }
      const d = Math.hypot(dx, dz) || 1
      car.vx = car.vx * 0.55 + (dx / d) * 6
      car.vz = car.vz * 0.55 + (dz / d) * 6
      car.vy = 9
      car.onGround = false
      car.damage(22 * car.stats.damageTaken, carEvents, t)
      out.push({ type: 'explode', x: this.x, y: this.y + 0.6, z: this.z, car })
      return
    }
  }
}

export function barrelCluster(track: Track, def: Extract<HazardDef, { type: 'barrels' }>): Barrel[] {
  const c = place(track, def.path, def.at, def.lat)
  const offs: [number, number][] = [[0, 0], [1.5, 1.1], [-1.4, 1.3], [0.2, 2.6]]
  const group = offs.map(([a, l]) => new Barrel(c.x + c.tx * a + c.rx * l * Math.sign(def.lat || 1) * -1, c.y, c.z + c.tz * a + c.rz * l * Math.sign(def.lat || 1) * -1))
  for (const b of group) b.group = group
  return group
}

export class Pickup {
  alive = true
  respawnAt = 0
  readonly at: Placed
  constructor(track: Track, readonly def: PickupDef) {
    this.at = place(track, def.path, def.at, def.lat)
  }
  update(t: number, cars: Car[], out: HazardEvent[]): void {
    if (!this.alive) {
      if (t >= this.respawnAt) this.alive = true
      return
    }
    for (const car of cars) {
      if (car.destroyed) continue
      if ((car.x - this.at.x) ** 2 + (car.z - this.at.z) ** 2 > 2.7 * 2.7 || Math.abs(car.y - this.at.y) > 3) continue
      this.alive = false
      this.respawnAt = t + 9
      const kind = this.def.type
      if (kind === 'repair') car.health = Math.min(100, car.health + 35)
      else if (kind === 'nitro') car.nitro = Math.min(car.stats.nitroTank, car.nitro + 0.5)
      else car.scrapCollected += 1
      out.push({ type: 'pickup', kind, x: this.at.x, y: this.at.y, z: this.at.z, car })
      return
    }
  }
}

/** Obstacles the AI tries to steer around, in path coordinates. */
export type AvoidSpot = { path: number; s: number; lat: number; r: number; active: () => boolean }

import type { Car, CarInput } from './car'
import type { AvoidSpot, Crusher } from './hazards'
import type { Track } from './track'

type Rng = () => number

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Rival driver brain: produces CarInput from the track, hazards and the race situation. */
export class Driver {
  private takeBranch: boolean[] = []
  private lane = 0
  private laneTarget = 0
  private laneTimer = 0
  private stuck = 0
  private lapSeen = -1
  private nitroHold = 0

  constructor(
    readonly car: Car,
    private readonly track: Track,
    public skill: number,
    private readonly aggression: number,
    private readonly rng: Rng,
  ) {
    this.reroll()
    this.lane = car.lat
    this.laneTarget = car.lat
  }

  private reroll(): void {
    this.takeBranch = this.track.paths.slice(1).map(() => this.rng() < 0.35 + this.aggression * 0.4)
  }

  think(dt: number, t: number, ctx: { avoid: AvoidSpot[]; crushers: Crusher[]; leaderGap: number; cars: Car[] }): CarInput {
    const car = this.car
    const tr = this.track
    if (car.lap !== this.lapSeen) {
      this.lapSeen = car.lap
      this.reroll()
    }
    // Lane wander + hazard dodge.
    this.laneTimer -= dt
    const hw = tr.paths[car.path].hw - 2.2
    if (this.laneTimer <= 0) {
      this.laneTimer = 2 + this.rng() * 3
      this.laneTarget = (this.rng() * 2 - 1) * hw * 0.55
    }
    const look = 10 + car.speed * 0.55
    const { path, s } = this.intent(look)
    const p = tr.paths[path]
    ctx.avoid.forEach((a, ai) => {
      if (a.path !== path || !a.active()) return
      let ds = a.s - (s - look)
      if (p.closed) ds = ((ds % p.length) + p.length * 1.5) % p.length - p.length / 2
      if (ds < -3 || ds > 70) return
      // Decide once per lap and hazard whether this driver notices it.
      const notice = ((Math.sin((car.lap + 1) * 12.9898 + ai * 78.233 + this.aggression * 37.719) * 43758.5453) % 1 + 1) % 1
      if (notice > 0.45 + this.skill * 0.5) return
      if (Math.abs(this.laneTarget - a.lat) < a.r + 2.2) {
        const dir = a.lat > 0 ? -1 : 1
        this.laneTarget = Math.max(-hw, Math.min(hw, a.lat + dir * (a.r + 2.6)))
      }
    })
    // Commit to a side well before a fork so nobody drives into the divider.
    const fork = this.forkSide()
    if (fork !== 0) this.laneTarget = fork * hw * 0.75
    // Overtake: move off the line of a slower car right ahead.
    for (const o of ctx.cars) {
      if (o === car || o.path !== car.path) continue
      const dx = o.x - car.x
      const dz = o.z - car.z
      const fx = Math.sin(car.heading)
      const fz = Math.cos(car.heading)
      const along = dx * fx + dz * fz
      const side = dx * -fz + dz * fx
      if (along > 0 && along < 14 && Math.abs(side) < 2.6 && o.speed < car.speed) {
        this.laneTarget = Math.max(-hw, Math.min(hw, this.laneTarget + (side > 0 ? -3 : 3) * dt * 4))
      }
    }
    this.lane += (this.laneTarget - this.lane) * Math.min(1, dt * 1.5)
    const f = p.frameAt(s)
    const tx = f.x + f.rx * Math.max(-hw, Math.min(hw, this.lane))
    const tz = f.z + f.rz * Math.max(-hw, Math.min(hw, this.lane))
    const desired = Math.atan2(tx - car.x, tz - car.z)
    const diff = wrapAngle(desired - car.heading)
    const steer = Math.max(-1, Math.min(1, diff * 2.6))

    // Speed for the corner ahead.
    const near = p.frameAt(s)
    const far = p.frameAt(s + 32)
    const ang = Math.acos(Math.max(-1, Math.min(1, near.tx * far.tx + near.tz * far.tz)))
    const curv = ang / 32
    const aLat = 26 + car.stats.grip * 1.3
    const cornerV = curv > 1e-4 ? Math.sqrt(aLat / curv) : 999
    const rubber = Math.max(0.9, Math.min(1.08, 1 - ctx.leaderGap / 1600))
    let target = Math.min(car.stats.maxSpeed * (0.8 + 0.2 * this.skill) * rubber, cornerV * (0.85 + 0.2 * this.skill))
    // Crushers: wait if the hammer would be down on arrival.
    for (const c of ctx.crushers) {
      if (car.path !== 0) continue
      let ds = c.at.s - car.s
      ds = ((ds % tr.length) + tr.length * 1.5) % tr.length - tr.length / 2
      if (ds < 2 || ds > 70) continue
      const eta = ds / Math.max(6, car.speed)
      const ttd = c.timeToDanger(t)
      const careful = this.rng() < 0.4 + this.skill * 0.55 - this.aggression * 0.2
      if (careful && (c.height(t) < 0.6 || (ttd > 0 && Math.abs(ttd - eta) < 0.9))) target = Math.min(target, ds < 20 ? 3 : 14)
    }
    const v = car.forwardSpeed
    let throttle = 1
    let brake = 0
    if (v > target + 1.5) {
      throttle = 0
      brake = Math.min(1, (v - target) / 10)
    } else if (v > target) throttle = 0.4
    if (Math.abs(diff) > 1.2 && v > 15) throttle = 0.3

    // Nitro on straights.
    this.nitroHold = Math.max(0, this.nitroHold - dt)
    if (this.nitroHold <= 0 && car.nitro > 0.3 && curv < 0.004 && v > 22 && this.rng() < dt * (0.5 + this.aggression)) this.nitroHold = 1.2 + this.rng()
    const nitro = this.nitroHold > 0 && curv < 0.008

    // Unstick.
    this.stuck = car.speed < 2.5 && !car.destroyed && !car.finished && target > 5 ? this.stuck + dt : 0
    if (this.stuck > 2.8 || car.wrongWay > 2.5) {
      this.stuck = 0
      car.respawn(tr)
      this.lane = 0
      this.laneTarget = 0
    }
    return { steer, throttle, brake, handbrake: Math.abs(diff) > 0.7 && v > 25, nitro }
  }

  /** -1/1 = keep left/right for an upcoming fork (towards the chosen route), 0 = no fork near. */
  private forkSide(): number {
    const car = this.car
    const tr = this.track
    if (car.path !== 0) return 0
    for (let i = 1; i < tr.paths.length; i++) {
      const b = tr.paths[i]
      let ds = b.mainFrom - car.s
      ds = ((ds % tr.length) + tr.length * 1.5) % tr.length - tr.length / 2
      let span = b.mainTo - b.mainFrom
      if (span < 0) span += tr.length
      if (ds > 90 || ds < -span * 0.3) continue
      // Which side does the branch leave towards?
      const mid = b.frameAt(b.length * 0.3)
      const m = tr.main.project(mid.x, mid.z)
      const side = Math.sign(m.lat) || 1
      return this.takeBranch[i - 1] ? side : -side
    }
    return 0
  }

  /** Which path/arc-length the driver aims at, `look` metres ahead. */
  private intent(look: number): { path: number; s: number } {
    const car = this.car
    const tr = this.track
    if (car.path !== 0) {
      const b = tr.paths[car.path]
      const s = car.s + look
      if (s < b.length - 2) return { path: car.path, s }
      return { path: 0, s: b.mainTo + (s - b.length) }
    }
    for (let i = 1; i < tr.paths.length; i++) {
      if (!this.takeBranch[i - 1]) continue
      const b = tr.paths[i]
      let ds = b.mainFrom - car.s
      ds = ((ds % tr.length) + tr.length * 1.5) % tr.length - tr.length / 2
      let span = b.mainTo - b.mainFrom
      if (span < 0) span += tr.length
      if (ds < look && ds > -span * 0.45) {
        // Aim into the branch only as far as it extends past the junction (no corner cutting).
        const bs = ds > 0 ? look - ds : b.project(car.x, car.z).s + look
        if (bs < b.length - 2) return { path: i, s: bs }
      }
    }
    return { path: 0, s: car.s + look }
  }
}

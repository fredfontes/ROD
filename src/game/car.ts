import { impactDamage, performance, type EffectiveStats } from './rules'
import { Track, type Projection } from './track'
import type { CarId } from './data'

export type CarInput = { steer: number; throttle: number; brake: number; handbrake: boolean; nitro: boolean }
export const NO_INPUT: CarInput = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false }

export type CarEvent =
  | { type: 'wall' | 'bump'; car: Car; impact: number; x: number; y: number; z: number }
  | { type: 'land'; car: Car; impact: number }
  | { type: 'destroyed'; car: Car }
  | { type: 'lap'; car: Car; lap: number; time: number }
  | { type: 'finish'; car: Car }
  | { type: 'damage'; car: Car; amount: number }

export const GRAVITY = 30
const HALF_WIDTH = 1.05

/** One race car: arcade 2.5D physics on the track corridors (no rigid-body engine). */
export class Car {
  x = 0
  y = 0
  z = 0
  vx = 0
  vy = 0
  vz = 0
  heading = 0
  yawRate = 0
  readonly prev = { x: 0, y: 0, z: 0, heading: 0 }
  onGround = true
  airTime = 0
  health = 100
  nitro = 0.35
  nitroOn = false
  path = 0
  s = 0
  lat = 0
  dist = 0
  lastMainS = 0
  lap = 0
  lapStart = 0
  bestLap = Infinity
  finished = false
  finishTime = 0
  destroyed = false
  destroyedAt = 0
  wrongWay = 0
  scrape = 0
  toxic = 0
  hitCooldown = 0
  /** Visual-only body motion. */
  pitch = 0
  roll = 0
  steerVis = 0
  speed = 0
  forwardSpeed = 0
  throttleVis = 0
  /** Lateral slip speed (m/s) after grip, for tyre audio/FX. */
  slip = 0
  /** 0..1 braking effort while rolling forward (foot brake or handbrake). */
  braking = 0
  scrapCollected = 0
  private groundPrev = 0

  constructor(
    readonly id: string,
    readonly name: string,
    readonly carId: CarId,
    public stats: EffectiveStats,
    readonly color: number,
    readonly isPlayer: boolean,
  ) {
    this.nitro = 0.35 * stats.nitroTank
  }

  get mass(): number {
    return this.destroyed ? 4 : this.stats.mass
  }

  /** Place on the grid at main-path arc length `s` and lateral offset `lat`. */
  place(track: Track, s: number, lat: number): void {
    const f = track.main.frameAt(s)
    this.x = f.x + f.rx * lat
    this.z = f.z + f.rz * lat
    this.y = f.y
    this.groundPrev = f.y
    this.heading = Math.atan2(f.tx, f.tz)
    this.vx = this.vz = this.vy = 0
    this.path = 0
    this.s = track.main.wrap(s)
    this.lastMainS = this.s
    this.dist = s > track.length / 2 ? s - track.length : s
    this.savePrev()
  }

  savePrev(): void {
    this.prev.x = this.x
    this.prev.y = this.y
    this.prev.z = this.z
    this.prev.heading = this.heading
  }

  damage(amount: number, events: CarEvent[], time: number): void {
    if (this.destroyed || amount <= 0) return
    this.health -= amount
    events.push({ type: 'damage', car: this, amount })
    if (this.health <= 0) {
      this.health = 0
      this.destroyed = true
      this.destroyedAt = time
      this.nitroOn = false
      events.push({ type: 'destroyed', car: this })
    }
  }

  respawn(track: Track): void {
    const s = track.main.wrap(this.lastMainS)
    const keep = this.dist
    this.place(track, s, 0)
    this.dist = keep
    this.lastMainS = s
  }

  step(dt: number, inp: CarInput, track: Track, laps: number, time: number, events: CarEvent[]): void {
    this.savePrev()
    const input = this.destroyed ? NO_INPUT : inp
    const st = this.stats
    const fx = Math.sin(this.heading)
    const fz = Math.cos(this.heading)
    const rx = -fz
    const rz = fx
    let vF = this.vx * fx + this.vz * fz
    let vR = this.vx * rx + this.vz * rz
    const perf = performance(this.health)
    const toxicMul = this.toxic > 0 ? 0.74 : 1
    this.nitroOn = input.nitro && this.nitro > 0.01 && !this.destroyed
    if (this.nitroOn) this.nitro = Math.max(0, this.nitro - dt * 0.34)
    const maxV = st.maxSpeed * perf * toxicMul * (this.nitroOn ? 1 + 0.2 * st.nitro : 1)
    let targetYaw = 0
    if (this.onGround) {
      if (input.throttle > 0 && vF < maxV) {
        const k = 1 - Math.max(0, vF / maxV) ** 2
        vF += st.accel * perf * (this.nitroOn ? 1.75 * st.nitro : 1) * Math.max(0.15, k) * input.throttle * dt
      } else if (input.throttle <= 0.05) {
        const coast = (2.2 + 0.018 * Math.abs(vF)) * dt
        vF -= Math.sign(vF) * Math.min(Math.abs(vF), coast)
      }
      if (input.brake > 0) {
        if (vF > 1) vF -= 44 * input.brake * dt
        else vF = Math.max(-14, vF - 16 * input.brake * dt)
      }
      if (vF > maxV) vF -= (vF - maxV) * 1.6 * dt
      if (input.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 7 * dt)
      if (this.destroyed) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 18 * dt)
      const speedK = Math.min(1, Math.abs(vF) / 9) * (1 - 0.42 * Math.min(1, Math.abs(vF) / st.maxSpeed))
      const wobble = this.health < 30 ? Math.sin(time * 6.3 + this.id.length) * 0.18 * (1 - this.health / 30) : 0
      targetYaw = (input.steer + wobble) * st.steer * speedK * (input.handbrake ? 1.5 : 1) * (vF < -0.5 ? -1 : 1)
      const grip = st.grip * (input.handbrake ? 0.2 : 1) * (this.toxic > 0 ? 0.7 : 1)
      vR *= Math.exp(-grip * dt)
      this.slip = Math.abs(vR)
      this.braking = vF > 3 ? Math.max(input.brake, input.handbrake ? 0.8 : 0) : 0
    } else {
      this.slip = 0
      this.braking = 0
      vF -= vF * 0.02 * dt
      targetYaw = input.steer * 1.1
      // Arcade air control: velocity slowly follows the nose so jumps on bends stay catchable.
      vR *= Math.exp(-1.2 * dt)
    }
    this.yawRate += (targetYaw - this.yawRate) * Math.min(1, dt * 12)
    this.vx = fx * vF + rx * vR
    this.vz = fz * vF + rz * vR
    this.heading += this.yawRate * dt
    this.x += this.vx * dt
    this.z += this.vz * dt
    this.forwardSpeed = vF
    this.throttleVis = input.throttle

    // ─── corridor walls ───────────────────────────────────────────────
    const projs = track.projectAll(this.x, this.z)
    let cur: Projection = projs[this.path]
    const hwOf = (p: Projection) => track.paths[p.path].hw
    if (!Track.inside(cur, hwOf(cur), HALF_WIDTH)) {
      const other = projs.find(p => p.path !== this.path && Track.inside(p, hwOf(p), HALF_WIDTH))
      if (other) {
        this.path = other.path
        cur = other
      } else {
        if (cur.beyond) {
          this.path = 0
          cur = projs[0]
        }
        this.collideWall(cur, hwOf(cur), events, time)
      }
    }
    this.s = cur.s
    this.lat = cur.lat
    this.scrape = Math.max(0, this.scrape - dt * 4)

    // ─── height / jumps ───────────────────────────────────────────────
    const pathObj = track.paths[this.path]
    const g = cur.y + pathObj.rampHeight(cur.s, cur.lat)
    const groundVel = (g - this.groundPrev) / dt
    this.groundPrev = g
    if (this.onGround) {
      const natural = this.vy - GRAVITY * dt
      if (natural > groundVel + 0.5 && Math.hypot(this.vx, this.vz) > 8) {
        this.onGround = false
        this.vy = natural
        this.airTime = 0
        this.y += this.vy * dt
      } else {
        this.y = g
        this.vy = Math.max(-25, Math.min(25, groundVel))
      }
    }
    if (!this.onGround) {
      this.airTime += dt
      this.vy -= GRAVITY * dt
      this.y += this.vy * dt
      if (this.y <= g) {
        const impact = -this.vy
        this.y = g
        this.vy = 0
        this.onGround = true
        events.push({ type: 'land', car: this, impact })
        if (impact > 17) this.damage((impact - 17) * 1.1 * st.damageTaken, events, time)
      }
    }
    if (this.y < track.groundY - 30) this.respawn(track)

    // ─── body motion (visual) ─────────────────────────────────────────
    const sp = Math.hypot(this.vx, this.vz)
    this.speed = sp
    const slope = this.onGround ? -Math.atan2(groundVel, Math.max(4, sp)) : Math.max(-0.5, Math.min(0.5, -this.vy * 0.018))
    const accelPitch = this.onGround ? (input.brake > 0 && vF > 2 ? 0.05 : input.throttle > 0 ? -0.025 : 0) : 0
    this.pitch += (slope + accelPitch - this.pitch) * Math.min(1, dt * 8)
    const rollT = Math.max(-0.12, Math.min(0.12, -this.yawRate * sp * 0.0028))
    this.roll += (rollT - this.roll) * Math.min(1, dt * 6)
    this.steerVis += (input.steer * 0.45 - this.steerVis) * Math.min(1, dt * 10)
    this.toxic = Math.max(0, this.toxic - dt)
    this.hitCooldown = Math.max(0, this.hitCooldown - dt)

    // ─── progress ─────────────────────────────────────────────────────
    const L = track.length
    const mainS = track.mainProgress(this.path, cur.s)
    let d = mainS - this.lastMainS
    if (d > L / 2) d -= L
    if (d < -L / 2) d += L
    this.dist += d
    this.lastMainS = mainS
    const forward = this.vx * cur.tx + this.vz * cur.tz
    this.wrongWay = forward < -4 && !this.destroyed ? this.wrongWay + dt : 0
    const lapNow = Math.floor(this.dist / L) + 1
    if (lapNow > this.lap && lapNow >= 2 && !this.finished) {
      const lapTime = time - this.lapStart
      this.bestLap = Math.min(this.bestLap, lapTime)
      this.lapStart = time
      if (lapNow > laps) {
        this.finished = true
        this.finishTime = time
        events.push({ type: 'finish', car: this })
      } else events.push({ type: 'lap', car: this, lap: lapNow, time: lapTime })
    }
    if (lapNow > this.lap) this.lap = lapNow
  }

  private collideWall(cur: Projection, hw: number, events: CarEvent[], time: number): void {
    const side = Math.sign(cur.lat) || 1
    const nx = cur.rx * side
    const nz = cur.rz * side
    const pen = Math.abs(cur.lat) - (hw - HALF_WIDTH)
    this.x -= nx * pen
    this.z -= nz * pen
    cur.lat = side * (hw - HALF_WIDTH)
    const vn = this.vx * nx + this.vz * nz
    if (vn > 0) {
      this.vx -= nx * vn * 1.25
      this.vz -= nz * vn * 1.25
      // slide along the wall: align heading a little with the road tangent
      const sign = this.vx * cur.tx + this.vz * cur.tz >= 0 ? 1 : -1
      const target = Math.atan2(cur.tx * sign, cur.tz * sign)
      let diff = target - this.heading
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      this.heading += diff * Math.min(0.5, vn * 0.03)
      const dmg = impactDamage(vn, this.stats.damageTaken)
      if (vn > 4) events.push({ type: 'wall', car: this, impact: vn, x: this.x + nx * HALF_WIDTH, y: this.y + 0.6, z: this.z + nz * HALF_WIDTH })
      if (dmg > 0) this.damage(dmg, events, time)
    }
    const sp = Math.hypot(this.vx, this.vz)
    const fr = 1 - 0.9 / 60
    this.vx *= fr
    this.vz *= fr
    this.scrape = Math.min(1, Math.max(this.scrape, sp / 40))
  }
}

/** Resolve circle-vs-circle contact between two cars (in place). */
export function collideCars(a: Car, b: Car, events: CarEvent[], time: number): void {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const R = 2.5
  const d2 = dx * dx + dz * dz
  if (d2 >= R * R || d2 < 1e-6 || Math.abs(a.y - b.y) > 2.2) return
  const d = Math.sqrt(d2)
  const nx = dx / d
  const nz = dz / d
  const ma = a.mass
  const mb = b.mass
  const pen = R - d
  a.x -= nx * pen * (mb / (ma + mb))
  a.z -= nz * pen * (mb / (ma + mb))
  b.x += nx * pen * (ma / (ma + mb))
  b.z += nz * pen * (ma / (ma + mb))
  const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
  if (rel <= 0) return
  const j = (1.3 * rel) / (1 / ma + 1 / mb)
  a.vx -= (j / ma) * nx
  a.vz -= (j / ma) * nz
  b.vx += (j / mb) * nx
  b.vz += (j / mb) * nz
  if (rel > 6 && a.hitCooldown <= 0 && b.hitCooldown <= 0) {
    const dmg = (rel - 6) * 1.1
    a.damage(dmg * a.stats.damageTaken * (mb / ma) ** 0.5, events, time)
    b.damage(dmg * b.stats.damageTaken * (ma / mb) ** 0.5, events, time)
    a.hitCooldown = b.hitCooldown = 0.25
    events.push({ type: 'bump', car: a, impact: rel, x: (a.x + b.x) / 2, y: a.y + 0.7, z: (a.z + b.z) / 2 })
  }
}

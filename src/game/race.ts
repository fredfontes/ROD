import * as THREE from 'three'
import type { Audio } from '../engine/audio'
import type { Input } from '../engine/input'
import type { CarInput } from './car'
import type { Car } from './car'
import { buildCar, TAILLIGHTS_ENABLED, type CarModel } from './carView'
import { carById, type TrackDef } from './data'
import { Fx } from './fx'
import type { Library } from './library'
import { COUNTDOWN, RaceSim, type DriverSetup } from './sim'
import { World } from './world'

export type RaceOptions = { laps: number; demo: boolean; quality: 'low' | 'medium' | 'high'; reducedMotion: boolean; seed?: number }
type View = { car: Car; m: CarModel; smokeT: number; wreck: boolean }

const CAMS = [
  { dist: 8.2, height: 3.1, look: 1.4, fov: 68 },
  { dist: 5.6, height: 2.2, look: 1.2, fov: 72 },
  { dist: 13, height: 5.4, look: 1.0, fov: 62 },
]

/**
 * A portrait phone keeps the same vertical fov but loses most of the horizontal view, so the rig
 * widens vertically and steps back. The compensation is capped: past ~100° the projection turns
 * fisheye and the car reads worse than a narrow view.
 */
export function portraitFov(base: number, aspect: number): number {
  if (!(aspect < 1)) return base
  const extra = Math.min(21, (1 / Math.max(0.42, aspect) - 1) * 21)
  return Math.min(104, base + extra)
}

/** Camera distance: portrait pulls back so the road edges stay inside the frame. */
export function portraitDist(base: number, aspect: number): number {
  return aspect < 1 ? base * 1.12 : base
}

/** Look-ahead distance: portrait aims further down the road, which also tilts the horizon up. */
export function portraitAhead(base: number, aspect: number): number {
  return aspect < 1 ? base * 1.6 : base
}

/** Look-at height: portrait aims lower so the tall frame is filled with road instead of sky. */
export function portraitLook(base: number, aspect: number): number {
  return aspect < 1 ? base * 0.82 : base
}

/**
 * A live race: owns the RaceSim, the scene and its views. `step` runs the fixed-rate simulation,
 * `render` interpolates and draws. In demo mode every car (including slot 0) is AI driven and the
 * camera tours the field for the title screen background.
 */
export class Race {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.3, 3200)
  readonly sim: RaceSim
  readonly world: World
  readonly fx: Fx
  private views: View[] = []
  private camPos = new THREE.Vector3()
  private camLook = new THREE.Vector3()
  private camInit = false
  private shake = 0
  camMode = 0
  private demoTarget = 0
  private demoTimer = 0
  private lastLit = -1
  private smokeAcc = 0
  /** Player's wrong-way / respawn hints for the HUD. */
  events: { type: string; text?: string }[] = []

  constructor(
    readonly lib: Library,
    def: TrackDef,
    setups: DriverSetup[],
    readonly opts: RaceOptions,
    private readonly audio: Audio | null,
  ) {
    this.sim = new RaceSim(def, setups, opts.laps, opts.seed ?? Math.floor(Math.random() * 1e9))
    this.world = new World(lib, this.sim, opts.quality)
    this.world.applyEnvironment(this.scene)
    this.scene.add(this.world.group)
    this.fx = new Fx(opts.quality === 'low' ? 0.5 : 1)
    this.scene.add(this.fx.group)
    for (const car of this.sim.cars) {
      const def2 = carById(car.carId)
      const m = buildCar(def2, car.color, lib, lib.carModels.get(car.carId), lib.carManifest[car.carId])
      this.scene.add(m.root)
      this.views.push({ car, m, smokeT: 0, wreck: false })
    }
    if (opts.demo) this.demoTarget = Math.floor(Math.random() * this.sim.cars.length)
  }

  get player(): Car | undefined {
    return this.opts.demo ? undefined : this.sim.player
  }

  /** One fixed simulation step. */
  step(dt: number, input: Input | null): void {
    const p = this.player
    let ci: CarInput | null = null
    if (p && input && !this.opts.demo) {
      // Physics heading grows to the camera's left, so screen-right input is negated here.
      ci = { steer: -input.steer, throttle: input.throttle, brake: input.brake, handbrake: input.held('handbrake'), nitro: input.held('nitro') }
    }
    this.sim.step(dt, this.opts.demo ? null : ci)
    this.handleEvents()
    this.fxStep(dt)
  }

  /** Put the player back on the racing line (stuck or wrong way). */
  respawnPlayer(): void {
    const p = this.player
    if (!p || p.destroyed || p.finished || this.sim.phase !== 'racing') return
    p.respawn(this.sim.track)
    this.audio?.play('ui', 0.6)
  }

  private near(x: number, z: number): number {
    const d = Math.hypot(x - this.camPos.x, z - this.camPos.z)
    return Math.max(0, 1 - d / 120)
  }

  private handleEvents(): void {
    const a = this.audio
    const p = this.player
    const focus = p ?? this.sim.cars[this.demoTarget]
    for (const e of this.sim.carEvents) {
      const mine = e.car === focus
      if (e.type === 'wall' || e.type === 'bump') {
        this.fx.sparks(e.x, e.y, e.z, Math.min(30, 6 + e.impact * 1.2), e.car.vx, e.car.vz)
        const v = Math.min(1, e.impact / 22) * (mine ? 1 : this.near(e.x, e.z) * 0.7)
        if (e.impact > 7) a?.play('crash', v, 0.9 + Math.random() * 0.2, 0.12)
        if (mine && e.impact > 7) this.shake = Math.min(1, this.shake + e.impact / 30)
      } else if (e.type === 'land') {
        if (e.impact > 8) {
          this.fx.dust(e.car.x, e.car.y, e.car.z, 8)
          a?.play('land', Math.min(1, e.impact / 25) * (mine ? 1 : this.near(e.car.x, e.car.z) * 0.6), 1, 0.1)
          if (mine) this.shake = Math.min(1, this.shake + e.impact / 40)
        }
      } else if (e.type === 'destroyed') {
        this.fx.explosion(e.car.x, e.car.y + 0.8, e.car.z)
        a?.play('explosion', mine ? 1 : 0.3 + this.near(e.car.x, e.car.z) * 0.6)
        if (mine) {
          this.shake = 1
          this.events.push({ type: 'destroyed' })
        } else this.events.push({ type: 'feed', text: `${e.car.name} foi destruído` })
      } else if (e.type === 'lap' && e.car === p) {
        a?.play('lap', 0.8)
        this.events.push({ type: 'lap', text: String(e.lap) })
      } else if (e.type === 'finish' && e.car === p) {
        this.events.push({ type: 'finish' })
      }
    }
    for (const e of this.sim.hazardEvents) {
      const mine = e.type !== 'slam' && e.car === focus
      const vol = mine ? 1 : this.near(e.x, e.z)
      if (e.type === 'explode') {
        this.fx.explosion(e.x, e.y, e.z, 0x9aff4a)
        a?.play('explosion', vol * 0.9, 1.1, 0.08)
        if (mine) this.shake = Math.min(1, this.shake + 0.6)
      } else if (e.type === 'crush') {
        this.fx.sparks(e.x, e.y + 1, e.z, 40)
        this.fx.dust(e.x, e.y, e.z, 14, 0x6a5a4a)
        if (mine) {
          this.shake = 1
          this.events.push({ type: 'crushed' })
        }
      } else if (e.type === 'slam') {
        a?.play('crusher', this.near(e.x, e.z), 1, 0.2)
        this.fx.dust(e.x, e.y, e.z, 10, 0x6a5a4a)
        if (this.near(e.x, e.z) > 0.7) this.shake = Math.min(1, this.shake + 0.25)
      } else if (e.type === 'toxic') {
        this.fx.toxic(e.x, e.y, e.z)
        if (mine) a?.play('toxic', 0.7, 1, 0.5)
      } else if (e.type === 'pickup' && e.car === p) {
        a?.play(e.kind === 'repair' ? 'repair' : e.kind === 'nitro' ? 'boost' : 'scrap', 0.8)
        this.events.push({ type: 'pickup', text: e.kind })
        this.fx.glowAt({ x: e.x, y: e.y + 1.4, z: e.z, color: e.kind === 'repair' ? 0x3aff6a : e.kind === 'nitro' ? 0x3ac8ff : 0xffb020, size: 6, life: 0.4, grow: 8 })
      }
    }
    // countdown lights + beeps
    const t = this.sim.time
    if (t < 0) {
      const lit = Math.max(0, Math.min(5, Math.floor((t + COUNTDOWN) / 0.6)))
      if (lit !== this.lastLit) {
        this.lastLit = lit
        this.world.setStartLights(lit, false)
        if (lit > 0 && !this.opts.demo) a?.play('beep', 0.7)
      }
    } else if (this.lastLit !== 99) {
      this.lastLit = 99
      this.world.setStartLights(5, true)
      if (!this.opts.demo) a?.play('go', 0.9)
    }
  }

  private fxStep(dt: number): void {
    this.smokeAcc += dt
    for (const v of this.views) {
      const c = v.car
      const back = (k: number) => {
        const e = v.m.exhausts[k % v.m.exhausts.length]
        const s = Math.sin(c.heading)
        const co = Math.cos(c.heading)
        return { x: c.x + e.x * co + e.z * s, y: c.y + e.y, z: c.z - e.x * s + e.z * co }
      }
      if (c.nitroOn) {
        for (let k = 0; k < 2; k++) {
          const b = back(k)
          this.fx.glowAt({ x: b.x, y: b.y, z: b.z, vx: c.vx * 0.6 - Math.sin(c.heading) * 6, vy: 0.5, vz: c.vz * 0.6 - Math.cos(c.heading) * 6, spread: 1.2, color: Math.random() < 0.5 ? 0x46c8ff : 0xa0e8ff, size: 0.8, life: 0.18, grow: -2 })
        }
      }
      v.smokeT -= dt
      const slip = Math.abs(c.vx * Math.cos(c.heading) - c.vz * Math.sin(c.heading))
      if (v.smokeT <= 0) {
        v.smokeT = 0.05
        if (c.destroyed) {
          this.fx.glowAt({ x: c.x, y: c.y + 1.2, z: c.z, vy: 3, spread: 1.4, color: 0xff7a20, size: 1.8, life: 0.5, grow: 1, gravity: -2 })
          this.fx.smokeAt({ x: c.x, y: c.y + 1.6, z: c.z, vy: 3, spread: 1.2, color: 0x1e1a18, size: 2.6, life: 2.4, grow: 2, gravity: -1, alpha: 0.65 })
        } else if (c.health < 55) {
          const k = 1 - c.health / 55
          this.fx.smokeAt({ x: c.x, y: c.y + 1.1, z: c.z, vx: c.vx * 0.3, vy: 2, vz: c.vz * 0.3, spread: 1, color: c.health < 25 ? 0x221e1c : 0x6a6660, size: 1.2 + k, life: 1.2, grow: 1.6, gravity: -0.5, alpha: 0.35 + k * 0.4 })
          if (c.health < 22 && Math.random() < 0.5) this.fx.glowAt({ x: c.x, y: c.y + 1.1, z: c.z, vy: 2, spread: 1, color: 0xff6a1a, size: 0.9, life: 0.3 })
        }
        if (c.onGround && slip > 6 && c.speed > 12) {
          for (const sx of [-1, 1]) {
            const x = c.x + Math.cos(c.heading) * sx * -0.9 - Math.sin(c.heading) * 1.5
            const z = c.z - Math.sin(c.heading) * sx * -0.9 - Math.cos(c.heading) * 1.5
            this.fx.smokeAt({ x, y: c.y + 0.3, z, vy: 1, spread: 1.5, color: 0x9a948c, size: 1.4, life: 1, grow: 2.2, drag: 2, alpha: Math.min(0.5, slip / 30) })
          }
        }
      }
    }
    // scenery smoke sources
    for (const s of this.world.smoke) {
      if (Math.random() > s.rate * dt) continue
      if (this.near(s.x, s.z) <= 0 && Math.hypot(s.x - this.camPos.x, s.z - this.camPos.z) > 400) continue
      this.fx.smokeAt({ x: s.x, y: s.y, z: s.z, vy: 2.5, spread: 2, color: s.color, size: s.size, life: 4, grow: s.size * 0.8, gravity: -0.4, alpha: 0.4 })
    }
    this.fx.update(dt)
  }

  /** Interpolate cars, follow with the camera and update audio levels. */
  render(alpha: number, frameDt: number, aspectHeight: number): void {
    const t = this.sim.time
    for (const v of this.views) {
      const c = v.car
      const x = c.prev.x + (c.x - c.prev.x) * alpha
      const y = c.prev.y + (c.y - c.prev.y) * alpha
      const z = c.prev.z + (c.z - c.prev.z) * alpha
      let dh = c.heading - c.prev.heading
      dh = Math.atan2(Math.sin(dh), Math.cos(dh))
      v.m.root.position.set(x, y, z)
      v.m.root.rotation.y = c.prev.heading + dh * alpha
      v.m.headlight.visible = c === (this.player ?? this.sim.cars[this.demoTarget]) && !c.destroyed
      v.m.body.rotation.x = c.pitch
      v.m.body.rotation.z = -c.roll
      for (const w of v.m.wheels) w.rotation.x += (c.forwardSpeed / v.m.wheelRadius) * frameDt
      for (const s of v.m.steer) s.rotation.y = c.steerVis
      if (TAILLIGHTS_ENABLED) v.m.taillights.emissiveIntensity = c.braking > 0.08 ? 4.2 : 0.7
      if (c.destroyed && !v.wreck) {
        v.wreck = true
        v.m.root.traverse(o => {
          const mm = o as THREE.Mesh
          if (mm.isMesh) {
            const mat = (mm.material as THREE.MeshStandardMaterial).clone()
            mat.color?.multiplyScalar(0.18)
            if (mat.emissive) mat.emissiveIntensity = 0
            mm.material = mat
          }
        })
      }
    }
    this.world.update(t, frameDt)
    this.updateCamera(frameDt)
    this.fx.setViewport(aspectHeight, this.camera.fov)
    this.updateAudio(frameDt)
  }

  private updateCamera(dt: number): void {
    let target = this.player
    if (!target) {
      this.demoTimer -= dt
      if (this.demoTimer <= 0) {
        this.demoTimer = 7
        const alive = this.sim.cars.filter(c => !c.destroyed)
        target = alive[Math.floor(Math.random() * alive.length)] ?? this.sim.cars[0]
        this.demoTarget = this.sim.cars.indexOf(target)
        this.camInit = false
      }
      target = this.sim.cars[this.demoTarget]
    }
    const view = this.views.find(v => v.car === target)!
    const c = target
    const cam = CAMS[this.opts.demo ? 2 : this.camMode]
    const aspect = this.camera.aspect
    const dist = portraitDist(cam.dist, aspect)
    const root = view.m.root
    const h = root.rotation.y
    // follow the direction of travel a little when sliding
    const vh = c.speed > 6 ? Math.atan2(c.vx, c.vz) : h
    let d = vh - h
    d = Math.atan2(Math.sin(d), Math.cos(d))
    const ch = h + d * 0.35
    const fx = Math.sin(ch)
    const fz = Math.cos(ch)
    const want = new THREE.Vector3(root.position.x - fx * dist, root.position.y + cam.height, root.position.z - fz * dist)
    if (this.opts.demo) {
      const a = this.sim.time * 0.15
      want.set(root.position.x + Math.sin(a + h) * 11 - fx * 4, root.position.y + 4.2, root.position.z + Math.cos(a + h) * 11 - fz * 4)
    }
    const ground = this.sim.track.heightAt(c.path, c.s, c.lat)
    want.y = Math.max(want.y, ground + 1.2)
    const ahead = portraitAhead(4, aspect)
    const look = new THREE.Vector3(root.position.x + fx * ahead, root.position.y + portraitLook(cam.look, aspect), root.position.z + fz * ahead)
    if (!this.camInit) {
      this.camPos.copy(want)
      this.camLook.copy(look)
      this.camInit = true
    }
    const k = 1 - Math.exp(-dt * (this.opts.demo ? 2.5 : 9))
    this.camPos.lerp(want, k)
    // keep close distance stable at high speed
    const off = new THREE.Vector3().subVectors(this.camPos, root.position)
    off.y = 0
    const maxD = dist * 1.25
    if (off.length() > maxD) {
      off.setLength(maxD)
      this.camPos.x = root.position.x + off.x
      this.camPos.z = root.position.z + off.z
    }
    this.camLook.lerp(look, 1 - Math.exp(-dt * 14))
    this.camera.position.copy(this.camPos)
    if (this.shake > 0 && !this.opts.reducedMotion) {
      const s = this.shake * 0.35
      this.camera.position.x += (Math.random() - 0.5) * s
      this.camera.position.y += (Math.random() - 0.5) * s
    }
    this.shake = Math.max(0, this.shake - dt * 2.2)
    this.camera.lookAt(this.camLook)
    const fov = Math.min(112, portraitFov(cam.fov, aspect) + Math.min(16, c.speed * 0.2) + (c.nitroOn ? 6 : 0))
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4)
    this.camera.updateProjectionMatrix()
    // sun + shadow box follow the focus car
    const sun = this.world.sun
    sun.target.position.copy(root.position)
    sun.position.set(root.position.x + 60, root.position.y + 110, root.position.z + 35)
  }

  private rpm = 0.15
  /** Simple 5-speed gearbox: speed fraction → (gear, rpm 0..1). Pure, so rivals can reuse it. */
  private static gearbox(v: number): { gear: number; rpm: number } {
    const top = [0.2, 0.38, 0.57, 0.78, 1.2]
    let lo = 0
    for (let g = 0; g < top.length; g++) {
      if (v < top[g] || g === top.length - 1) return { gear: g, rpm: 0.28 + 0.72 * Math.min(1.1, (v - lo) / (top[g] - lo)) }
      lo = top[g] * 0.82 // next gear starts a bit below the shift point → audible drop
    }
    return { gear: 0, rpm: 0.3 }
  }
  private updateAudio(frameDt = 1 / 60): void {
    const a = this.audio
    if (!a) return
    const p = this.player
    if (!p || p.destroyed || this.opts.demo) {
      a.setEngine(null)
      a.setScrape(0)
      return
    }
    const dt = Math.min(0.1, frameDt)
    const v = Math.abs(p.forwardSpeed) / p.stats.maxSpeed
    let target: number
    if (!p.onGround) target = Math.min(1.1, this.rpm + 0.5 * p.throttleVis) // free-spinning wheels
    else if (v < 0.04) target = 0.16 + 0.55 * p.throttleVis // idle / revving on the line
    else {
      const gb = Race.gearbox(v)

      target = gb.rpm * (p.throttleVis > 0.05 ? 1 : 0.9)
    }
    if (p.nitroOn) target = Math.min(1.15, target + 0.08)
    // rpm rises fast with throttle, falls slower; shifts (big drops) happen quickly
    const k = target > this.rpm ? 7 : target < this.rpm - 0.2 ? 14 : 3.5
    this.rpm += (target - this.rpm) * Math.min(1, dt * k)
    const rough = p.health < 35 ? (35 - p.health) / 35 : 0
    a.setEngine({ rpm: this.rpm, throttle: p.throttleVis, level: 1, rough, car: p.carId })
    // tyres
    const spd = Math.min(1, p.speed / p.stats.maxSpeed)
    const skid = p.onGround && p.speed > 6 ? Math.min(1, Math.max(0, (p.slip - 3) / 5)) : 0
    a.setTyres(skid, p.braking, spd)
    a.setNitro(p.nitroOn, spd)
    a.setScrape(p.scrape)
    // loudest nearby rival → pass-by engine
    let best: Car | undefined, bestL = 0
    for (const c of this.sim.cars) {
      if (c === p || c.destroyed || c.finished) continue
      const d = Math.hypot(c.x - p.x, c.z - p.z)
      const l = Math.max(0, 1 - d / 45)
      if (l > bestL) { bestL = l; best = c }
    }
    if (best) {
      const rv = Math.abs(best.forwardSpeed) / best.stats.maxSpeed
      a.setRivalEngine({ rpm: rv < 0.04 ? 0.18 : Race.gearbox(rv).rpm, throttle: best.throttleVis, level: bestL * bestL, car: best.carId })
    } else a.setRivalEngine(null)
  }
  /** Current focus car for the HUD (player, or the demo camera target). */
  get focus(): Car {
    return this.player ?? this.sim.cars[this.demoTarget]
  }

  dispose(): void {
    this.audio?.setEngine(null)
    this.audio?.setRivalEngine(null)
    this.audio?.setScrape(0)
    this.world.dispose()
    this.scene.clear()
  }
}

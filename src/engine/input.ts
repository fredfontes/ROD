/**
 * Unified racing input. Keyboard, gamepad and touch all feed the same analog state:
 * `steer` (-1 left .. 1 right), `throttle` and `brake` (0..1), plus edge-triggered actions.
 */
export type Action = 'nitro' | 'handbrake' | 'pause' | 'confirm' | 'back' | 'respawn' | 'camera'
export type InputMethod = 'keyboard' | 'gamepad' | 'touch'

const KEYS: Record<Action, string[]> = {
  nitro: ['ShiftLeft', 'ShiftRight', 'KeyN'],
  handbrake: ['Space'],
  pause: ['Escape', 'KeyP'],
  confirm: ['Enter', 'NumpadEnter'],
  back: [],
  respawn: ['KeyR'],
  camera: ['KeyC'],
}
const THROTTLE = ['KeyW', 'ArrowUp']
const BRAKE = ['KeyS', 'ArrowDown']
const LEFT = ['KeyA', 'ArrowLeft']
const RIGHT = ['KeyD', 'ArrowRight']
// Standard mapping: A0 B1 X2 Y3 LB4 RB5 LT6 RT7 Back8 Start9, dpad 12-15.
const PAD: Record<Action, number[]> = { nitro: [3, 5], handbrake: [2], pause: [9], confirm: [0], back: [1], respawn: [8], camera: [4] }

export class Input {
  steer = 0
  throttle = 0
  brake = 0
  /** Menu navigation intent (y up = 1). */
  readonly move = { x: 0, y: 0 }
  method: InputMethod = 'keyboard'
  /** Touch: accelerate automatically unless braking. */
  autoThrottle = true
  private keys = new Set<string>()
  private held_ = new Set<Action>()
  private pressed_ = new Set<Action>()
  private touch = { steer: 0, throttle: 0, brake: 0, active: false }
  private touchButtons = new Set<Action>()
  private padPrev: boolean[] = []
  private kbSteer = 0

  constructor() {
    window.addEventListener('keydown', e => {
      const typing = (e.target as HTMLElement | null)?.matches?.('input, textarea')
      if (typing) return
      if (!e.repeat) {
        this.keys.add(e.code)
        for (const [a, codes] of Object.entries(KEYS) as [Action, string[]][]) if (codes.includes(e.code)) this.pressed_.add(a)
      }
      this.method = 'keyboard'
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    })
    window.addEventListener('keyup', e => this.keys.delete(e.code))
    window.addEventListener('blur', () => this.keys.clear())
  }

  setTouch(steer: number, throttle: number, brake: number): void {
    this.method = 'touch'
    this.touch = { steer, throttle, brake, active: true }
  }

  setTouchButton(action: Action, down: boolean): void {
    if (down) this.method = 'touch'
    if (down && !this.touchButtons.has(action)) this.pressed_.add(action)
    if (down) this.touchButtons.add(action)
    else this.touchButtons.delete(action)
  }

  update(frameSeconds = 1 / 60): void {
    const k = (codes: string[]) => codes.some(c => this.keys.has(c))
    this.held_.clear()
    for (const [a, codes] of Object.entries(KEYS) as [Action, string[]][]) if (k(codes)) this.held_.add(a)
    for (const a of this.touchButtons) this.held_.add(a)

    // Keyboard steering ramps so tapping gives fine control.
    const target = (k(RIGHT) ? 1 : 0) - (k(LEFT) ? 1 : 0)
    const rate = target === 0 ? 9 : Math.sign(target) !== Math.sign(this.kbSteer) ? 10 : 4.5
    this.kbSteer += Math.max(-rate * frameSeconds, Math.min(rate * frameSeconds, target - this.kbSteer))
    let steer = this.kbSteer
    let throttle = k(THROTTLE) ? 1 : 0
    let brake = k(BRAKE) ? 1 : 0
    let mx = target
    let my = (k(THROTTLE) ? 1 : 0) - (k(BRAKE) ? 1 : 0)

    if (this.touch.active && this.method === 'touch') {
      steer = this.touch.steer
      throttle = this.touch.throttle
      brake = this.touch.brake
    }

    const pad = navigator.getGamepads?.().find(p => p && p.connected)
    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85)
      const lx = dead(pad.axes[0] ?? 0)
      const ly = dead(pad.axes[1] ?? 0)
      const b = (i: number) => pad.buttons[i]?.pressed ?? false
      const v = (i: number) => pad.buttons[i]?.value ?? 0
      const dx = (b(15) ? 1 : 0) - (b(14) ? 1 : 0)
      const dy = (b(12) ? 1 : 0) - (b(13) ? 1 : 0)
      const rt = Math.max(v(7), b(0) ? 1 : 0)
      const lt = Math.max(v(6), b(1) ? 1 : 0)
      if (lx || ly || dx || dy || rt > 0.05 || lt > 0.05 || pad.buttons.some(x => x.pressed)) this.method = 'gamepad'
      if (this.method === 'gamepad') {
        steer = dx || Math.sign(lx) * Math.abs(lx) ** 1.4
        throttle = rt
        brake = lt
        mx = dx || lx
        my = dy || -ly
      }
      for (const [a, btns] of Object.entries(PAD) as [Action, number[]][]) {
        if (btns.some(i => b(i))) this.held_.add(a)
        if (btns.some(i => b(i) && !this.padPrev[i])) this.pressed_.add(a)
      }
      this.padPrev = pad.buttons.map(x => x.pressed)
    } else this.padPrev = []

    this.steer = Math.max(-1, Math.min(1, steer))
    this.throttle = throttle
    this.brake = brake
    this.move.x = mx
    this.move.y = my
  }

  held(a: Action): boolean {
    return this.held_.has(a)
  }

  consume(a: Action): boolean {
    return this.pressed_.delete(a)
  }

  endFrame(): void {
    this.pressed_.clear()
  }
}

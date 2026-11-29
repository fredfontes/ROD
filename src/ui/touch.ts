import type { Input } from '../engine/input'

const svg = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`
const LEFT = svg('M15 4 L6 12 L15 20 Z')
const RIGHT = svg('M9 4 L18 12 L9 20 Z')

/**
 * On-screen racing controls for phones/tablets: steering pads on the left, throttle and brake on the right; in manual-throttle mode,
 * nitro sits directly above the brake. With auto-throttle on, the car accelerates unless the brake is held.
 */
export class TouchControls {
  readonly el: HTMLDivElement
  private left = false
  private right = false
  private gas = false
  private brake = false
  constructor(private readonly input: Input, private readonly auto: () => boolean) {
    this.el = document.createElement('div')
    this.el.className = 'touch hidden'
    this.el.innerHTML = `
      <div class="touch-l">
        <button class="tbtn steer" data-k="left" aria-label="Esquerda">${LEFT}</button>
        <button class="tbtn steer" data-k="right" aria-label="Direita">${RIGHT}</button>
      </div>
      <div class="touch-r">
        <button class="tbtn small" data-k="nitro" aria-label="Nitro">NITRO</button>
        <button class="tbtn small" data-k="brake" aria-label="Freio">FREIO</button>
        <button class="tbtn gas" data-k="gas" aria-label="Acelerar">ACEL.</button>
      </div>`
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-k]')) {
      const k = b.dataset.k!
      const set = (down: boolean) => (e: PointerEvent) => {
        e.preventDefault()
        if (down) b.setPointerCapture?.(e.pointerId)
        b.classList.toggle('down', down)
        if (k === 'left') this.left = down
        else if (k === 'right') this.right = down
        else if (k === 'gas') this.gas = down
        else if (k === 'brake') this.brake = down
        else if (k === 'nitro') this.input.setTouchButton('nitro', down)
        this.push()
      }
      b.addEventListener('pointerdown', set(true))
      b.addEventListener('pointerup', set(false))
      b.addEventListener('pointercancel', set(false))
      b.addEventListener('contextmenu', e => e.preventDefault())
    }
    this.el.querySelector<HTMLElement>('[data-k="gas"]')!.style.display = ''
  }
  private push(): void {
    const steer = (this.right ? 1 : 0) - (this.left ? 1 : 0)
    const auto = this.auto()
    const throttle = this.brake ? 0 : auto || this.gas ? 1 : 0
    this.input.setTouch(steer, throttle, this.brake ? 1 : 0)
  }
  show(on: boolean): void {
    this.el.classList.toggle('hidden', !on)
    this.el.classList.toggle('auto', this.auto())
    if (on) this.push()
  }
  reset(): void {
    this.left = this.right = this.gas = this.brake = false
    this.input.setTouchButton('nitro', false)
    for (const b of this.el.querySelectorAll('.down')) b.classList.remove('down')
  }
}

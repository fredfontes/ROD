import type { Car } from '../game/car'
import type { Race } from '../game/race'
import { formatTime, kmh } from '../game/rules'

const ICON_DOT = (c: string) => `<svg viewBox="0 0 10 10" class="dot"><circle cx="5" cy="5" r="4" fill="${c}"/></svg>`
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

/** Race heads-up display (DOM) plus a canvas minimap. */
export class Hud {
  readonly el: HTMLDivElement
  private q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!
  private mapCanvas: HTMLCanvasElement
  private mapBase?: HTMLCanvasElement
  private mapTf = { s: 1, cx: 0, cz: 0 }
  private last = new Map<string, string>()
  private toastT = 0
  private feed: { text: string; t: number }[] = []
  constructor() {
    this.el = document.createElement('div')
    this.el.className = 'hud hidden'
    this.el.innerHTML = `
      <div class="hud-tl">
        <div class="pos"><span data-h="pos">1</span><small data-h="of">/6</small></div>
        <div class="lap">VOLTA <b data-h="lap">1/3</b></div>
        <div class="time" data-h="time">0:00.00</div>
        <div class="best">MELHOR <span data-h="best">--:--.--</span></div>
      </div>
      <ol class="hud-list" data-h="list"></ol>
      <canvas class="minimap" width="200" height="200"></canvas>
      <button class="hud-cam" data-h="cam" aria-label="Trocar câmera"><svg viewBox="0 0 24 24"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.9l1.2-2h6.8l1.2 2h1.9A2.5 2.5 0 0 1 21 8.5v8A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-8Zm9 1.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Z"/></svg><b data-h="camnum">1</b></button>
      <button class="hud-pause" aria-label="Pausar"><svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg></button>
      <div class="hud-br">
        <div class="speed"><b data-h="speed">0</b><small>KM/H</small></div>
        <div class="bar hp"><i data-h="hp"></i><span>INTEGRIDADE</span></div>
        <div class="bar nitro"><i data-h="nitro"></i><span>NITRO</span></div>
        <div class="scrap">SUCATA <b data-h="scrap">0</b></div>
      </div>
      <div class="hud-center" data-h="center"></div>
      <div class="hud-toast" data-h="toast"></div>
      <div class="hud-feed" data-h="feed"></div>
      <div class="hud-warn" data-h="warn"></div>`
    this.mapCanvas = this.q<HTMLCanvasElement>('.minimap')
  }
  get pauseButton(): HTMLButtonElement {
    return this.q('.hud-pause')
  }
  get camButton(): HTMLButtonElement {
    return this.q('.hud-cam')
  }
  /** Reflect the active camera rig on the HUD button (1..3, mirroring the cycle). */
  setCamMode(mode: number): void {
    const btn = this.q<HTMLButtonElement>('.hud-cam')
    btn.dataset.mode = String(mode)
    btn.setAttribute('aria-label', `Trocar câmera (atual ${mode + 1} de 3)`)
    this.set('camnum', String(mode + 1))
  }
  show(on: boolean): void {
    this.el.classList.toggle('hidden', !on)
  }
  private set(key: string, value: string, html = false): void {
    if (this.last.get(key) === value) return
    this.last.set(key, value)
    const n = this.q(`[data-h="${key}"]`)
    if (html) n.innerHTML = value
    else n.textContent = value
  }
  toast(text: string, seconds = 1.6): void {
    this.toastT = seconds
    this.set('toast', text)
    this.q('[data-h="toast"]').classList.add('on')
  }
  addFeed(text: string): void {
    this.feed.push({ text, t: 4 })
    if (this.feed.length > 3) this.feed.shift()
  }
  /** Prepare the minimap for a new track. */
  setTrack(race: Race): void {
    this.last.clear()
    this.feed = []
    const tr = race.sim.track
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const p of tr.paths) for (let i = 0; i < p.n; i++) {
      minX = Math.min(minX, p.px[i])
      maxX = Math.max(maxX, p.px[i])
      minZ = Math.min(minZ, p.pz[i])
      maxZ = Math.max(maxZ, p.pz[i])
    }
    const W = this.mapCanvas.width
    const s = (W - 24) / Math.max(maxX - minX, maxZ - minZ)
    this.mapTf = { s, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 }
    const base = document.createElement('canvas')
    base.width = base.height = W
    const g = base.getContext('2d')!
    g.lineCap = g.lineJoin = 'round'
    for (const [w, col] of [[9, 'rgba(10,8,6,0.75)'], [5, 'rgba(232,220,196,0.9)']] as const) {
      for (const p of tr.paths) {
        g.strokeStyle = p.index === 0 ? col : col.replace('0.9', '0.55')
        g.lineWidth = p.index === 0 ? w : w - 1.5
        g.beginPath()
        for (let i = 0; i < p.n; i++) {
          const [x, y] = this.toMap(p.px[i], p.pz[i])
          if (i === 0) g.moveTo(x, y)
          else g.lineTo(x, y)
        }
        if (p.closed) g.closePath()
        g.stroke()
      }
    }
    const f = tr.main.frameAt(0)
    const [sx, sy] = this.toMap(f.x, f.z)
    g.fillStyle = '#ffd040'
    g.fillRect(sx - 3, sy - 3, 6, 6)
    this.mapBase = base
  }
  private toMap(x: number, z: number): [number, number] {
    const W = this.mapCanvas.width
    // world -x is screen right when looking down +z; mirror x so the map matches the view
    return [W / 2 - (x - this.mapTf.cx) * this.mapTf.s, W / 2 - (z - this.mapTf.cz) * this.mapTf.s]
  }
  update(race: Race, dt: number): void {
    const sim = race.sim
    const p = race.focus
    const order = sim.final ?? sim.standings()
    const pos = order.indexOf(p)
    this.set('pos', String(pos + 1))
    this.set('of', `/${order.length}`)
    this.set('lap', `${Math.max(1, Math.min(sim.laps, p.lap))}/${sim.laps}`)
    const t = Math.max(0, p.finished ? p.finishTime : sim.time)
    this.set('time', formatTime(t))
    this.set('best', formatTime(p.bestLap))
    this.set('speed', String(kmh(p.speed)))
    const hp = Math.max(0, p.health)
    const hpEl = this.q('[data-h="hp"]')
    const hpw = `${hp.toFixed(0)}%`
    if (hpEl.style.width !== hpw) {
      hpEl.style.width = hpw
      hpEl.parentElement!.classList.toggle('low', hp < 30)
    }
    const nitroEl = this.q('[data-h="nitro"]')
    nitroEl.style.width = `${Math.min(100, (p.nitro / p.stats.nitroTank) * 100).toFixed(0)}%`
    nitroEl.parentElement!.classList.toggle('on', p.nitroOn)
    this.set('scrap', String(p.scrapCollected))
    const list = order
      .map((c: Car, i) => `<li class="${c === p ? 'me' : ''}${c.destroyed ? ' out' : ''}">${i + 1}. ${ICON_DOT(hex(c.color))}${c.isPlayer ? 'Você' : c.name}${c.destroyed ? ' <em>fora</em>' : c.finished ? ' <em>fim</em>' : ''}</li>`)
      .join('')
    this.set('list', list, true)
    // centre: countdown
    let center = ''
    if (sim.time < 0) {
      const n = Math.ceil(-sim.time / 1.2)
      center = n > 3 ? '' : String(Math.min(3, n))
    } else if (sim.time < 1) center = 'VAI!'
    this.set('center', center)
    this.q('[data-h="center"]').classList.toggle('go', center === 'VAI!')
    // warnings
    let warn = ''
    if (p.destroyed) warn = 'VEÍCULO DESTRUÍDO'
    else if (p.finished) warn = ''
    else if (p.wrongWay > 1.2) warn = 'CONTRAMÃO'
    else if (p.health < 25) warn = 'DANO CRÍTICO'
    this.set('warn', warn)
    this.toastT -= dt
    if (this.toastT <= 0) this.q('[data-h="toast"]').classList.remove('on')
    for (const f of this.feed) f.t -= dt
    this.feed = this.feed.filter(f => f.t > 0)
    this.set('feed', this.feed.map(f => `<div>${f.text}</div>`).join(''), true)
    this.drawMap(race)
  }
  private drawMap(race: Race): void {
    const g = this.mapCanvas.getContext('2d')!
    const W = this.mapCanvas.width
    g.clearRect(0, 0, W, W)
    if (this.mapBase) g.drawImage(this.mapBase, 0, 0)
    for (const c of race.sim.cars) {
      if (c === race.focus) continue
      const [x, y] = this.toMap(c.x, c.z)
      g.fillStyle = c.destroyed ? '#444' : hex(c.color)
      g.strokeStyle = '#000'
      g.lineWidth = 1.5
      g.beginPath()
      g.arc(x, y, 5, 0, Math.PI * 2)
      g.fill()
      g.stroke()
    }
    const p = race.focus
    const [x, y] = this.toMap(p.x, p.z)
    g.save()
    g.translate(x, y)
    // heading forward (sin h, cos h) mapped through the mirrored projection
    g.rotate(Math.atan2(-Math.cos(p.heading), -Math.sin(p.heading)))
    g.fillStyle = '#ffd040'
    g.strokeStyle = '#000'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(9, 0)
    g.lineTo(-6, -6)
    g.lineTo(-3, 0)
    g.lineTo(-6, 6)
    g.closePath()
    g.fill()
    g.stroke()
    g.restore()
  }
}

import { Audio } from './engine/audio'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { Renderer } from './engine/renderer'
import { SaveStore, type Quality } from './engine/save'
import { LAPS, RIVALS, SCRAP_PICKUP, TRACKS, UPGRADES, carById, selectableCars, trackById, type CarId, type TrackDef } from './game/data'
import type { Library } from './game/library'
import { Race } from './game/race'
import { assignRivalCars } from './game/roster'
import {
  PLAYER_ID, applyRace, effectiveStats, formatTime, newChampionship, pointsFor, prizeFor, rivalSkill, standings, upgradeCost,
  type Upgrades,
} from './game/rules'
import { Showroom } from './game/showroom'
import type { DriverSetup } from './game/sim'
import { Hud } from './ui/hud'
import { TouchControls } from './ui/touch'

type Screen = 'title' | 'story' | 'champ' | 'cars' | 'garage' | 'free' | 'settings' | 'credits' | 'race' | 'pause' | 'results' | 'final'
/** The credits entry is parked in the menu for now; the screen itself stays wired for later. */
const CREDITS_VISIBLE = false
/** HUD labels for the three camera rigs, in the same order as CAMS in race.ts. */
const CAM_LABELS = ['PERSEGUIÇÃO', 'CAPÔ', 'CINEMA']
type Mode = { kind: 'champ' } | { kind: 'free'; track: string }
type Result = { name: string; id: string; isPlayer: boolean; pos: number; time: number; best: number; destroyed: boolean; points: number; color: number }

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** Captured `beforeinstallprompt` event, when the browser offers the PWA install. */
let installPrompt: (Event & { prompt: () => Promise<void> }) | null = null
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  installPrompt = event as Event & { prompt: () => Promise<void> }
  window.dispatchEvent(new CustomEvent('rod:installable'))
})

const nameOf = (id: string) => (id === PLAYER_ID ? 'Você' : (RIVALS.find(r => r.id === id)?.name ?? id))
const colorOf = (id: string, car: CarId) => (id === PLAYER_ID ? carById(car).style.color : (RIVALS.find(r => r.id === id)?.color ?? 0x888888))

/** Normalised stat bars for the car cards (0..1 across the roster). */
function statBars(id: CarId, up?: Upgrades): { label: string; v: number }[] {
  const s = effectiveStats(id, up)
  const n = (v: number, lo: number, hi: number) => Math.max(0.06, Math.min(1, (v - lo) / (hi - lo)))
  return [
    { label: 'Velocidade', v: n(s.maxSpeed, 50, 76) },
    { label: 'Aceleração', v: n(s.accel, 18, 34) },
    { label: 'Controle', v: n(s.grip * s.steer, 10, 22) },
    { label: 'Resistência', v: n(1 / s.damageTaken, 0.6, 2) },
  ]
}
const bars = (list: { label: string; v: number }[]) =>
  `<div class="stats">${list.map(b => `<div class="stat"><span>${b.label}</span><i><b style="width:${(b.v * 100).toFixed(0)}%"></b></i></div>`).join('')}</div>`

export class App {
  readonly save = new SaveStore()
  readonly input = new Input()
  readonly renderer: Renderer
  readonly loop: GameLoop
  readonly hud = new Hud()
  readonly touch: TouchControls
  readonly showroom: Showroom
  private ui: HTMLElement
  private panel: HTMLDivElement
  private race?: Race
  private demo = true
  private screen: Screen = 'title'
  private mode: Mode = { kind: 'champ' }
  private finishTimer = -1
  private lastResults: Result[] = []
  private lastEarned = 0
  private moveLatch = { x: 0, y: 0 }
  private garageCar: CarId
  private transitionToken = 0
  /** Which screen opened the garage: the championship locks the car, free play does not. */
  private garageFrom: 'champ' | 'free' | 'title' = 'free'
  private stuckT = 0
  private coarse = matchMedia('(pointer: coarse)').matches
  private backAction: (() => void) | null = null
  private pauseReturn: Screen = 'race'
  /** Shown when a standalone PWA refuses `window.close()`: the player still needs a way out. */
  private quitHint = false
  private carrascoUnlockedNotice = false
  /** Installed app (standalone) can offer a real "exit" entry, which a browser tab cannot. */
  private readonly standalone =
    matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

  constructor(canvas: HTMLCanvasElement, readonly lib: Library, readonly audio: Audio) {
    this.renderer = new Renderer(canvas, this.save.data.quality, this.save.data.brightness, this.save.data.contrast)
    this.ui = document.getElementById('ui')!
    this.panel = document.createElement('div')
    this.panel.className = 'screen'
    this.ui.append(this.hud.el, this.panel)
    this.touch = new TouchControls(this.input, () => this.save.data.autoThrottle)
    this.ui.append(this.touch.el)
    this.showroom = new Showroom(lib)
    this.garageCar = this.save.data.car
    this.wireShowroomDrag()
    this.input.autoThrottle = this.save.data.autoThrottle
    this.applyAudio()
    this.hud.pauseButton.addEventListener('click', () => this.pause())
    this.hud.camButton.addEventListener('click', () => this.cycleCamera())
    this.panel.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
      if (!b || b.hasAttribute('disabled')) return
      this.audio.play('ui', 0.5)
      this.act(b.dataset.act!, b.dataset.arg)
    })
    this.panel.addEventListener('input', e => this.onInputChange(e.target as HTMLInputElement))
    this.panel.addEventListener('change', e => this.onInputChange(e.target as HTMLInputElement, true))
    const unlock = () => {
      this.audio.unlock()
      this.audio.startMusic()
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.screen === 'race') this.pause()
    })
    this.loop = new GameLoop({
      beforeFrame: dt => this.beforeFrame(dt),
      step: dt => this.step(dt),
      render: (alpha, dt) => this.render(alpha, dt),
    })
  }

  start(): void {
    this.startDemo()
    this.show(this.save.data.seenIntro ? 'title' : 'story')
    this.loop.start()
    // test hook (smoke test / debugging)
    ;(window as unknown as { rod: unknown }).rod = this
  }

  private applyAudio(): void {
    const d = this.save.data
    this.audio.setVolumes(d.musicVolume, d.sfxVolume, d.muted)
  }

  /** Drag with mouse or finger to spin the car model in the garage / car picker. */
  private wireShowroomDrag(): void {
    const canvas = this.renderer.canvas
    let lastX = 0
    canvas.addEventListener('pointerdown', e => {
      if (this.screen !== 'cars' && this.screen !== 'garage') return
      this.showroom.dragStart()
      lastX = e.clientX
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        /* pointer capture is best effort */
      }
    })
    canvas.addEventListener('pointermove', e => {
      if (!this.showroom.isDragging) return
      this.showroom.dragBy(e.clientX - lastX)
      lastX = e.clientX
    })
    const end = (): void => this.showroom.dragEnd()
    canvas.addEventListener('pointerup', end)
    canvas.addEventListener('pointercancel', end)
    canvas.addEventListener('pointerleave', end)
  }

  // ─── races ──────────────────────────────────────────────────────────────
  private setups(player: CarId | null, round: number, free: boolean): DriverSetup[] {
    const lvl = free ? 1 : Math.min(3, Math.floor(round * 0.9))
    const up: Upgrades = { motor: lvl, blindagem: lvl, pneus: lvl, nitro: lvl }
    const available = selectableCars(this.save.data.championsWon)
    const playerCar: CarId = player ?? available[Math.floor(Math.random() * available.length)].id
    const assignments = assignRivalCars(playerCar, free)
    const list: DriverSetup[] = assignments.map(({ rival: r, carId }) => ({
      id: r.id, name: r.name, carId, stats: effectiveStats(carId, up), color: r.color, isPlayer: false,
      skill: free ? r.skill : rivalSkill(r.skill, round), aggression: r.aggression,
    }))
    list.push({
      id: PLAYER_ID, name: player ? 'Você' : 'Sucateiro X', carId: playerCar,
      stats: effectiveStats(playerCar, player ? this.save.data.upgrades[playerCar] : undefined),
      color: carById(playerCar).style.color, isPlayer: true, skill: player ? 0.95 : 0.9, aggression: 0.5,
    })
    return list
  }

  private setRace(r: Race): void {
    this.race?.dispose()
    this.race = r
    r.world.sun.shadow.mapSize.set(this.renderer.shadowMapSize, this.renderer.shadowMapSize)
    this.loop.resetAccumulator()
  }

  private startDemo(): void {
    const ch = this.save.data.championship
    const freePreview = this.mode.kind === 'free' ? this.mode : null
    const def = freePreview ? trackById(freePreview.track) : ch?.active && !ch.finished ? TRACKS[ch.round] : TRACKS[Math.floor(Math.random() * TRACKS.length)]
    const previewCar = freePreview ? this.save.data.car : null
    this.demo = true
    this.setRace(new Race(this.lib, def, this.setups(previewCar, 1, true), { laps: 99, demo: true, quality: this.save.data.quality, reducedMotion: this.save.data.reducedMotion }, null))
    this.race!.sim.time = 2 + Math.random() * 20
  }

  /** Fade through black while replacing the live preview race's track/car scene. */
  private transitionDemo(): void {
    const token = ++this.transitionToken
    this.renderer.canvas.classList.add('scene-fade')
    window.setTimeout(() => {
      if (token !== this.transitionToken) return
      if (this.screen !== 'free') {
        this.renderer.canvas.classList.remove('scene-fade')
        return
      }
      this.startDemo()
      window.setTimeout(() => {
        if (token === this.transitionToken) this.renderer.canvas.classList.remove('scene-fade')
      }, 55)
    }, 210)
  }

  private startRace(def: TrackDef): void {
    this.transitionToken++
    this.renderer.canvas.classList.remove('scene-fade')
    const d = this.save.data
    const round = d.championship?.round ?? 0
    const free = this.mode.kind === 'free'
    this.demo = false
    const r = new Race(this.lib, def, this.setups(d.car, round, free), { laps: LAPS, demo: false, quality: d.quality, reducedMotion: d.reducedMotion }, this.audio)
    // Camera rig survives the end of a race and every new start uses the last one chosen.
    r.camMode = d.camMode
    this.hud.setCamMode(r.camMode)
    this.setRace(r)
    this.hud.setTrack(r)
    this.finishTimer = -1
    this.stuckT = 0
    this.touch.reset()
    this.show('race')
    this.hud.toast(def.name.toUpperCase(), 2.4)
  }

  private beforeFrame(dt: number): void {
    this.input.update(dt)
    const inp = this.input
    if (this.screen === 'race') {
      if (inp.consume('pause') || inp.consume('back')) this.pause()
      if (inp.consume('camera')) this.cycleCamera()
      if (inp.consume('respawn')) this.race?.respawnPlayer()
    } else {
      // menu navigation
      const mx = Math.abs(inp.move.x) > 0.5 ? Math.sign(inp.move.x) : 0
      const my = Math.abs(inp.move.y) > 0.5 ? Math.sign(inp.move.y) : 0
      if (my && my !== this.moveLatch.y) this.nav(my > 0 ? -1 : 1, false)
      if (mx && mx !== this.moveLatch.x) {
        if (this.screen === 'garage' && !this.panel.querySelector('.garage-locked')) this.act(mx < 0 ? 'gprev' : 'gnext')
        else this.nav(mx, true)
      }
      this.moveLatch = { x: mx, y: my }
      if (inp.consume('confirm')) {
        const f = document.activeElement as HTMLElement | null
        if (f && this.panel.contains(f)) f.click()
      }
      if ((inp.consume('pause') || inp.consume('back')) && this.backAction) {
        this.audio.play('ui', 0.4)
        this.backAction()
      }
    }
    inp.endFrame()
    this.touch.show(this.screen === 'race' && (this.coarse || inp.method === 'touch'))
  }

  private nav(dir: number, horizontal: boolean): void {
    const items = [...this.panel.querySelectorAll<HTMLElement>('[data-act]:not([disabled]), input[type=range]')].filter(e => e.offsetParent !== null)
    if (!items.length) return
    const cur = document.activeElement as HTMLElement
    if (horizontal && cur instanceof HTMLInputElement && cur.type === 'range') {
      cur.value = String(Math.max(0, Math.min(1, Number(cur.value) + dir * 0.1)))
      this.onInputChange(cur, true)
      return
    }
    let i = items.indexOf(cur)
    i = i < 0 ? 0 : (i + dir + items.length) % items.length
    items[i].focus()
    this.audio.play('ui', 0.25, 1.3, 0.04)
  }

  private step(dt: number): void {
    const r = this.race
    if (!r) return
    if (this.screen === 'pause') return
    r.step(dt, this.demo || this.screen !== 'race' ? null : this.input)
    if (this.demo) return
    for (const e of r.events) {
      if (e.type === 'lap') this.hud.toast(`VOLTA ${e.text}/${LAPS}`)
      else if (e.type === 'feed' && e.text) this.hud.addFeed(e.text)
      else if (e.type === 'crushed') this.hud.toast('ESMAGADO!')
      else if (e.type === 'pickup') this.hud.toast(e.text === 'repair' ? 'REPARO +35' : e.text === 'nitro' ? 'NITRO' : `SUCATA +${SCRAP_PICKUP}`, 1)
      else if (e.type === 'destroyed') this.hud.toast('VEÍCULO DESTRUÍDO', 3)
      else if (e.type === 'finish') this.hud.toast('CORRIDA CONCLUÍDA', 3)
    }
    r.events.length = 0
    const p = r.player
    if (p && this.screen === 'race' && r.sim.phase === 'racing' && !p.finished && !p.destroyed) {
      this.stuckT = p.speed < 2 || p.wrongWay > 0 ? this.stuckT + dt : 0
      if (this.stuckT > 3.5) {
        this.stuckT = -4
        this.hud.toast(this.coarse ? 'Toque em pausa e use Reposicionar' : 'Preso? Aperte R para reposicionar', 2.5)
      }
    }
    if (r.sim.final && this.finishTimer < 0) this.finishTimer = 3
    if (this.finishTimer > 0) {
      this.finishTimer -= dt
      if (this.finishTimer <= 0 && this.screen === 'race') this.finishRace()
    }
  }

  private render(alpha: number, dt: number): void {
    const showroom = this.screen === 'cars' || this.screen === 'garage'
    const h = this.renderer.canvas.clientHeight || innerHeight
    if (showroom) {
      this.showroom.update(dt, innerWidth > innerHeight * 1.1)
      this.renderer.render(this.showroom.scene, this.showroom.camera)
      return
    }
    if (!this.race) return
    this.race.render(this.screen === 'pause' ? 1 : alpha, this.screen === 'pause' ? 0 : dt, h * Math.min(devicePixelRatio, 2))
    if (this.screen === 'race' || (this.screen === 'pause' && !this.demo)) this.hud.update(this.race, dt)
    this.renderer.render(this.race.scene, this.race.camera)
  }

  /** Cycle the three camera rigs from the keyboard (C) or the in-race HUD button; the choice persists. */
  private cycleCamera(): void {
    if (!this.race || this.screen !== 'race') return
    this.race.camMode = (this.race.camMode + 1) % 3
    this.save.update({ camMode: this.race.camMode })
    this.hud.setCamMode(this.race.camMode)
    this.hud.toast(`CÂMERA ${CAM_LABELS[this.race.camMode]}`, 1.2)
  }
  private pause(): void {
    if (this.screen !== 'race') return
    this.audio.setEngine(null)
    this.audio.setScrape(0)
    this.touch.reset()
    this.show('pause')
  }

  private finishRace(): void {
    const r = this.race!
    const final = r.sim.final ?? r.sim.standings()
    const d = this.save.data
    const results: Result[] = final.map((c, i) => ({
      name: c.isPlayer ? 'Você' : c.name, id: c.id, isPlayer: c.isPlayer, pos: i, time: c.finished ? c.finishTime : NaN, best: c.bestLap,
      destroyed: c.destroyed, points: pointsFor(i, c.destroyed), color: c.color,
    }))
    this.lastResults = results
    const me = results.find(x => x.isPlayer)!
    const p = r.player!
    const prize = prizeFor(me.pos, me.destroyed)
    const earned = (this.mode.kind === 'free' ? Math.round(prize / 2) : prize) + p.scrapCollected * SCRAP_PICKUP
    this.lastEarned = earned
    const trackId = r.sim.track.def.id
    const bestRace = { ...d.bestRace }
    const bestLap = { ...d.bestLap }
    if (p.finished && !(bestRace[trackId] <= p.finishTime)) bestRace[trackId] = p.finishTime
    if (Number.isFinite(p.bestLap) && !(bestLap[trackId] <= p.bestLap)) bestLap[trackId] = p.bestLap
    let championship = d.championship
    if (this.mode.kind === 'champ' && championship) {
      championship = applyRace(championship, results.map(x => ({ id: x.id, position: x.pos, destroyed: x.destroyed })))
    }
    this.save.update({ scrap: d.scrap + earned, bestRace, bestLap, championship })
    this.audio.play(me.pos === 0 && !me.destroyed ? 'win' : me.pos <= 2 && !me.destroyed ? 'lap' : 'lose', 0.8)
    this.show('results')
  }

  // ─── screens ────────────────────────────────────────────────────────────
  private show(s: Screen): void {
    if (this.screen === 'free' && s !== 'free') {
      this.transitionToken++
      this.renderer.canvas.classList.remove('scene-fade')
    }
    this.screen = s
    this.backAction = null
    this.hud.show(s === 'race' || s === 'pause')
    this.ui.dataset.screen = s
    let html = ''
    const d = this.save.data
    const ch = d.championship
    if (s !== 'race' && s !== 'pause' && this.race && !this.demo && s !== 'results' && s !== 'final' && !(s === 'settings' && this.pauseReturn === 'pause')) this.startDemo()
    switch (s) {
      case 'story':
        html = `<div class="card story">
          <h2>O último assento</h2>
          <p>O planeta minerador <b>Kessler-9</b> caiu quando um vírus escapou do fundo do Poço 7. A evacuação levou quase todos.</p>
          <p>Restou uma nave de resgate com <b>um único assento livre</b>. Os sobreviventes transformaram sucata em máquinas de corrida e marcaram um campeonato mortal nas pistas abandonadas.</p>
          <p>Doze etapas. Oito pilotos, oito máquinas diferentes. Quem somar mais pontos embarca. O resto fica para trás.</p>
          <div class="row"><button class="btn primary" data-act="intro-ok">Entendido</button></div>
        </div>`
        this.backAction = () => this.act('intro-ok')
        break
      case 'title':
        html = `<div class="title-wrap">
          <h1 class="logo"><img class="logo-img" src="./assets/share/logo.png" alt="ROD: Race of Dystopia" /></h1>
          <nav class="menu">
            <button class="btn primary" data-act="champ">${ch?.active && !ch.finished ? 'Continuar campeonato' : 'Campeonato'}</button>
            <button class="btn" data-act="free">Corrida livre</button>
            <button class="btn" data-act="settings">Configurações</button>
            <button class="btn ghost" data-act="story">História</button>
            ${CREDITS_VISIBLE ? '<button class="btn ghost" data-act="credits">Créditos</button>' : ''}
            ${installPrompt ? '<button class="btn ghost" data-act="install">Instalar app</button>' : ''}
            ${this.standalone ? '<button class="btn ghost" data-act="quit-app">Sair do jogo</button>' : ''}
          </nav>
          <div class="hint">${this.quitHint ? 'Use o seletor de apps do sistema para encerrar o jogo.' : this.coarse ? 'Toque para escolher' : 'Setas / WASD para navegar &middot; Enter para confirmar &middot; Controle compatível'}</div>
          ${d.championsWon ? `<div class="badge">Campeonatos vencidos: ${d.championsWon}</div>` : ''}
        </div>`
        break
      case 'champ': {
        if (!ch || !ch.active || ch.finished) {
          html = `<div class="card">
            <h2>Campeonato pela vaga de resgate</h2>
            <p>Doze etapas em doze circuitos abandonados. Pontos por etapa: 12, 8, 6, 5, 4, 3, 2, 1. Veículo destruído não pontua.</p>
            <p>Os rivais ficam mais rápidos a cada etapa. Gaste a sucata ganha na garagem entre as corridas.</p>
            <div class="selected-car-control"><button class="icon-button" type="button" data-act="garage" aria-label="Abrir garagem" title="Abrir garagem"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94a7.9 7.9 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54a7.3 7.3 0 0 0-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.65 8.84a.5.5 0 0 0 .12.64L4.8 11.06a7.9 7.9 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54c.58-.22 1.13-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7"/></svg></button><div class="selected-car" aria-label="Carro selecionado: ${carById(d.car).name}"><span>Carro selecionado</span><strong>${carById(d.car).name}</strong></div></div>
            <div class="row"><button class="btn primary" data-act="champ-new">Começar</button><button class="btn ghost" data-act="title">Voltar</button></div>
            <p class="hint">A garagem do campeonato fica restrita ao carro inscrito. Na corrida livre todos os carros continuam disponíveis.</p>
          </div>`
        } else {
          const def = TRACKS[ch.round]
          const table = standings(ch)
          html = `<div class="card wide">
            <div class="split">
              <div>
                <div class="eyebrow">Etapa ${ch.round + 1} de ${TRACKS.length}</div>
                <h2>${def.name}</h2>
                <div class="sub">${def.subtitle}</div>
                <p>${def.story}</p>
                <div class="selected-car-control"><button class="icon-button" type="button" data-act="garage" aria-label="Abrir garagem" title="Abrir garagem"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94a7.9 7.9 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54a7.3 7.3 0 0 0-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.65 8.84a.5.5 0 0 0 .12.64L4.8 11.06a7.9 7.9 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54c.58-.22 1.13-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7"/></svg></button><div class="selected-car" aria-label="Carro selecionado: ${carById(ch.car).name}"><span>Carro selecionado</span><strong>${carById(ch.car).name}</strong></div></div>
                <p class="muted">Sucata: <b>${d.scrap}</b>${d.bestRace[def.id] ? ` &middot; Recorde: ${formatTime(d.bestRace[def.id])}` : ''}</p>
                <div class="row"><button class="btn primary" data-act="race-champ">Largar</button></div>
                <div class="row"><button class="btn ghost" data-act="title">Menu</button><button class="btn ghost danger" data-act="champ-quit">Abandonar</button></div>
              </div>
              <div>
                <h3>Classificação</h3>
                <table class="tbl"><thead><tr><th>#</th><th>Piloto</th>${TRACKS.map((_, i) => `<th>E${i + 1}</th>`).join('')}<th>Pts</th></tr></thead><tbody>
                ${table.map((r, i) => `<tr class="${r.id === PLAYER_ID ? 'me' : ''}"><td>${i + 1}</td><td><i class="sw" style="background:${hex(colorOf(r.id, ch.car))}"></i>${nameOf(r.id)}</td>${TRACKS.map((_, k) => {
                  const v = ch.history[r.id]?.[k]
                  return `<td>${v === undefined ? '' : v === 0 ? 'X' : v}</td>`
                }).join('')}<td><b>${r.points}</b></td></tr>`).join('')}
                </tbody></table>
              </div>
            </div>
          </div>`
        }
        this.backAction = () => this.show('title')
        break
      }
      case 'cars':
        this.showroom.show(this.garageCar)
        html = `<div class="card side">
          <h2>Escolha o carro</h2>
            <div class="tabs">${selectableCars(d.championsWon).map(c => `<button class="tab ${c.id === this.garageCar ? 'on' : ''}" data-act="pick" data-arg="${c.id}">${c.name}</button>`).join('')}</div>
          <p>${carById(this.garageCar).blurb}</p>
          ${bars(statBars(this.garageCar, d.upgrades[this.garageCar]))}
          <div class="row"><button class="btn primary" data-act="car-ok">Usar este carro</button><button class="btn ghost" data-act="back-champ">Voltar</button></div>
        </div>`
        this.backAction = () => this.show('champ')
        break
      case 'garage': {
        const inChamp = !!(ch?.active && !ch.finished)
        const locked = this.garageFrom === 'champ' && inChamp
        const options = selectableCars(d.championsWon)
        const id = locked ? ch!.car : (options.some(c => c.id === this.garageCar) ? this.garageCar : d.car)
        this.showroom.show(id)
        const ups = d.upgrades[id]
        html = `<div class="card side">
          <h2>Garagem</h2>
          ${locked
            ? `<p class="muted garage-locked">Garagem do campeonato: só o carro inscrito pode ser melhorado. Para trocar de carro, abra a garagem pela corrida livre.</p>`
            : `<div class="garage-carousel" aria-label="Selecionar carro"><button class="carousel-arrow" type="button" data-act="gprev" aria-label="Carro anterior">&#9664;</button><strong aria-live="polite">${carById(id).name}</strong><button class="carousel-arrow" type="button" data-act="gnext" aria-label="Próximo carro">&#9654;</button></div>`}
          <div class="scrap-total">Sucata disponível: <b>${d.scrap}</b></div>
          ${bars(statBars(id, ups))}
          <div class="ups">${UPGRADES.map(u => {
            const lvl = ups[u.id]
            const cost = upgradeCost(lvl)
            return `<div class="up"><div><b>${u.name}</b> <span class="pips">${[0, 1, 2].map(i => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span><small>${u.blurb}</small></div>
              <button class="btn small" data-act="buy" data-arg="${u.id}" ${cost === null || cost > d.scrap ? 'disabled' : ''}>${cost === null ? 'Máx.' : `${cost}`}</button></div>`
          }).join('')}</div>
          <p class="hint drag">${this.coarse ? 'Arraste o carro com o dedo para girar o modelo.' : 'Arraste o carro com o mouse para girar o modelo.'}</p>
          <div class="row">${!locked ? `<button class="btn primary" data-act="gselect" data-arg="${id}">${d.car === id ? 'Carro selecionado' : 'Selecionar'}</button>` : ''}<button class="btn ghost" data-act="garage-back">Voltar</button></div>
        </div>`
        this.backAction = () => this.act('garage-back')
        break
      }
      case 'free': {
        const sel = this.mode.kind === 'free' ? this.mode.track : TRACKS[0].id
        const def = trackById(sel)
        html = `<div class="card wide">
          <h2>Corrida livre</h2>
          <div class="selected-car-control"><button class="icon-button" type="button" data-act="garage" aria-label="Abrir garagem" title="Abrir garagem"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94a7.9 7.9 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54a7.3 7.3 0 0 0-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.65 8.84a.5.5 0 0 0 .12.64L4.8 11.06a7.9 7.9 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54c.58-.22 1.13-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7"/></svg></button><div class="selected-car" aria-label="Carro selecionado: ${carById(d.car).name}"><span>Carro selecionado</span><strong>${carById(d.car).name}</strong></div></div>
          <div class="tabs">${TRACKS.map(t => `<button class="tab ${t.id === sel ? 'on' : ''}" data-act="ftrack" data-arg="${t.id}">${t.name}</button>`).join('')}</div>
          <div class="sub">${def.subtitle}</div>
          <p>${def.story}</p>
          <p class="muted">Recorde: <b>${formatTime(d.bestRace[def.id] ?? NaN)}</b> &middot; Melhor volta: <b>${formatTime(d.bestLap[def.id] ?? NaN)}</b></p>
          <div class="row"><button class="btn primary" data-act="race-free">Largar</button><button class="btn ghost" data-act="title">Voltar</button></div>
        </div>`
        if (this.mode.kind !== 'free') this.mode = { kind: 'free', track: sel }
        this.backAction = () => this.show('title')
        break
      }
      case 'settings': {
        const q = (v: Quality, label: string) => `<button class="tab ${d.quality === v ? 'on' : ''}" data-act="quality" data-arg="${v}">${label}</button>`
        const tog = (k: string, on: boolean, label: string) => `<button class="toggle ${on ? 'on' : ''}" data-act="toggle" data-arg="${k}"><span>${label}</span><i></i></button>`
        html = `<div class="card">
          <h2>Configurações</h2>
          <label class="slider">Música <input type="range" min="0" max="1" step="0.05" value="${d.musicVolume}" data-set="musicVolume"></label>
          <label class="slider">Efeitos <input type="range" min="0" max="1" step="0.05" value="${d.sfxVolume}" data-set="sfxVolume"></label>
          ${tog('muted', d.muted, 'Silenciar tudo')}
          <div class="label">Qualidade gráfica</div>
          <div class="tabs">${q('low', 'Baixa')}${q('medium', 'Média')}${q('high', 'Alta')}</div>
          <label class="slider"><span>Brilho <output data-value="brightness">${d.brightness}%</output></span><input type="range" min="50" max="150" step="5" value="${d.brightness}" data-set="brightness" aria-label="Brilho"></label>
          <label class="slider"><span>Contraste <output data-value="contrast">${d.contrast}%</output></span><input type="range" min="50" max="150" step="5" value="${d.contrast}" data-set="contrast" aria-label="Contraste"></label>
          ${tog('reducedMotion', d.reducedMotion, 'Reduzir tremor de câmera')}
          ${tog('autoThrottle', d.autoThrottle, 'Aceleração automática (toque)')}
          <div class="keys"><b>Teclado:</b> W ou seta para cima acelera, S ou seta para baixo freia e dá ré, A/D ou setas laterais esterçam, Shift nitro, Espaço freio de mão, C câmera, R reposicionar, Esc pausa.<br><b>Controle:</b> RT acelerar, LT frear, analógico direção, Y/RB nitro, X freio de mão, LB câmera, Start pausa.</div>
          <div class="row"><button class="btn primary" data-act="settings-back">Voltar</button></div>
        </div>`
        this.backAction = () => this.act('settings-back')
        break
      }
      case 'credits':
        html = `<div class="card">
          <h2>Créditos</h2>
          <p><b>ROD: Race of Dystopia</b> &mdash; inspirado em POD: Planet of Death (Ubisoft, 1997), na série MegaRace — especialmente MegaRace 2, pela jogabilidade — e no projeto tufg de Fred Fontes.</p>
          <ul class="credits">
            <li>Motor 3D: three.js (MIT)</li>
            <li>Texturas PBR: ambientCG (CC0) &mdash; Asphalt025C, Metal049A, Concrete034, Ground054, DiamondPlate008C, Rust004</li>
            <li>Modelos: Poly Haven (CC0) &mdash; street_lamp_01, barrel_01, utility_box_01, portable_generator, propane_tank</li>
            <li>Nave de resgate, prensa, barril tóxico, torre de perfuração, caminhão: gerados por IA para o ROD</li>
            <li>Música e efeitos sonoros: gerados por IA para o ROD</li>
            <li>Fonte: ManusCC0 (CC0)</li>
          </ul>
          <p class="muted">Lista completa em CREDITS.md no repositório.</p>
          <div class="row"><button class="btn primary" data-act="title">Voltar</button></div>
        </div>`
        this.backAction = () => this.show('title')
        break
      case 'race':
        html = ''
        break
      case 'pause':
        html = `<div class="card narrow">
          <h2>Pausa</h2>
          <nav class="menu">
            <button class="btn primary" data-act="resume">Continuar</button>
            <button class="btn" data-act="respawn">Reposicionar na pista</button>
            ${this.mode.kind === 'free' ? `<button class="btn" data-act="restart">Reiniciar corrida</button>` : ''}
            <button class="btn" data-act="pause-settings">Configurações</button>
            <button class="btn ghost danger" data-act="quit-race">${this.mode.kind === 'champ' ? 'Abandonar etapa (0 pontos)' : 'Sair da corrida'}</button>
          </nav>
        </div>`
        this.backAction = () => this.act('resume')
        break
      case 'results': {
        const res = this.lastResults
        const me = res.find(r => r.isPlayer)
        const def = this.race?.sim.track.def
        const champ = this.mode.kind === 'champ'
        html = `<div class="card wide">
          <div class="eyebrow">${def?.name ?? ''}</div>
          <h2>${me?.destroyed ? 'Veículo destruído' : me?.pos === 0 ? 'Vitória!' : `${(me?.pos ?? 0) + 1}º lugar`}</h2>
          <table class="tbl"><thead><tr><th>#</th><th>Piloto</th><th>Tempo</th><th>Melhor volta</th>${champ ? '<th>Pts</th>' : ''}</tr></thead><tbody>
          ${res.map(r => `<tr class="${r.isPlayer ? 'me' : ''}"><td>${r.pos + 1}</td><td><i class="sw" style="background:${hex(r.color)}"></i>${esc(r.name)}</td><td>${r.destroyed ? 'Destruído' : Number.isFinite(r.time) ? formatTime(r.time) : 'Em pista'}</td><td>${formatTime(r.best)}</td>${champ ? `<td>${r.points ? `+${r.points}` : '0'}</td>` : ''}</tr>`).join('')}
          </tbody></table>
          <p class="earn">Sucata recebida: <b>+${this.lastEarned}</b> &middot; Total: <b>${d.scrap}</b></p>
          <div class="row"><button class="btn primary" data-act="results-ok">Continuar</button>${!champ ? `<button class="btn" data-act="restart">Correr de novo</button>` : ''}</div>
        </div>`
        this.backAction = () => this.act('results-ok')
        break
      }
      case 'final': {
        const table = ch ? standings(ch) : []
        const won = table[0]?.id === PLAYER_ID
        html = `<div class="card wide final ${won ? 'won' : 'lost'}">
          <div class="eyebrow">Fim do campeonato</div>
          <h2>${won ? 'O assento é seu' : 'A nave partiu sem você'}</h2>
          <p>${won ? 'A rampa de embarque se fecha atrás do seu carro amassado. Os motores da nave rugem e Kessler-9 encolhe na janela até virar um ponto de poeira.' : `${nameOf(table[0]?.id ?? '')} sobe a rampa de embarque. Você assiste ao rastro da nave sumir no céu tóxico. Ainda há sucata nas pistas e outro campeonato pode começar.`}</p>
          ${won && this.carrascoUnlockedNotice ? '<p class="badge" role="status">Carrasco desbloqueado! Agora você pode selecioná-lo na garagem.</p>' : ''}
          <table class="tbl"><thead><tr><th>#</th><th>Piloto</th><th>Vitórias</th><th>Pts</th></tr></thead><tbody>
          ${table.map((r, i) => `<tr class="${r.id === PLAYER_ID ? 'me' : ''}"><td>${i + 1}</td><td>${nameOf(r.id)}</td><td>${r.wins}</td><td><b>${r.points}</b></td></tr>`).join('')}
          </tbody></table>
          <div class="row"><button class="btn primary" data-act="final-ok">Voltar ao menu</button></div>
        </div>`
        this.backAction = () => this.act('final-ok')
        break
      }
    }
    this.panel.innerHTML = html
    this.panel.className = `screen s-${s}`
    const first = this.panel.querySelector<HTMLElement>('.btn.primary:not([disabled]), [data-act]:not([disabled])')
    if (first && !this.coarse) first.focus({ preventScroll: true })
  }

  private onInputChange(el: HTMLInputElement, commit = false): void {
    const key = el.dataset.set as 'musicVolume' | 'sfxVolume' | 'brightness' | 'contrast' | undefined
    if (!key) return
    const raw = Number(el.value)
    const v = key === 'brightness' || key === 'contrast' ? Math.round(Math.min(150, Math.max(50, raw))) : raw
    this.save.data[key] = v
    if (key === 'brightness' || key === 'contrast') {
      this.renderer.applyImageAdjustments(this.save.data.brightness, this.save.data.contrast)
      const output = this.panel.querySelector<HTMLOutputElement>(`output[data-value="${key}"]`)
      if (output) output.value = `${v}%`
    } else this.applyAudio()
    if (commit) this.save.update({ [key]: v })
  }

  /** Re-render the menu when the browser announces the app can be installed. */
  onInstallable = (): void => {
    if (this.screen === 'title') this.show('title')
  }

  private act(a: string, arg?: string): void {
    const d = this.save.data
    switch (a) {
      case 'intro-ok':
        this.save.update({ seenIntro: true })
        this.show('title')
        break
      case 'install':
        installPrompt?.prompt().catch(() => undefined)
        installPrompt = null
        this.show('title')
        break
      case 'quit-app':
        // Installed PWAs honour close() in most shells; when they do not, point at the system switcher
        // instead of leaving the player stuck on a dead menu.
        this.audio.setEngine(null)
        window.close()
        setTimeout(() => {
          this.quitHint = true
          this.show('title')
        }, 450)
        break
      case 'story':
      case 'title':
      case 'champ':
      case 'settings':
      case 'credits':
      case 'cars':
        if (a === 'cars') this.garageCar = selectableCars(d.championsWon).some(c => c.id === d.car) ? d.car : selectableCars(d.championsWon)[0].id
        this.show(a)
        break
      case 'garage':
        this.garageFrom = this.screen === 'champ' ? 'champ' : this.screen === 'free' ? 'free' : 'title'
        this.garageCar = selectableCars(d.championsWon).some(c => c.id === d.car) ? d.car : selectableCars(d.championsWon)[0].id
        this.show('garage')
        break
      case 'garage-back':
        if (this.garageFrom === 'free') {
          this.show('free')
          this.transitionDemo()
        } else this.show(this.garageFrom === 'champ' ? 'champ' : 'title')
        break
      case 'free':
        this.mode = { kind: 'free', track: this.mode.kind === 'free' ? this.mode.track : TRACKS[0].id }
        this.startDemo()
        this.show('free')
        break
      case 'ftrack':
        this.mode = { kind: 'free', track: arg! }
        this.transitionDemo()
        this.show('free')
        break
      case 'pick':
        if (!selectableCars(d.championsWon).some(c => c.id === arg)) return
        this.garageCar = arg as CarId
        this.show('cars')
        break
      case 'car-ok':
        if (!selectableCars(d.championsWon).some(c => c.id === this.garageCar)) return
        this.save.update({ car: this.garageCar })
        this.show('champ')
        break
      case 'back-champ':
        this.show('champ')
        break
      case 'gpick':
        if (!selectableCars(d.championsWon).some(c => c.id === arg)) return
        this.garageCar = arg as CarId
        this.show('garage')
        break
      case 'gprev':
      case 'gnext': {
        const options = selectableCars(d.championsWon)
        const index = options.findIndex(c => c.id === this.garageCar)
        const delta = a === 'gprev' ? -1 : 1
        this.garageCar = options[(index + delta + options.length) % options.length].id
        this.show('garage')
        break
      }
      case 'gselect':
        if (!selectableCars(d.championsWon).some(c => c.id === arg)) return
        this.save.update({ car: arg as CarId })
        this.show('garage')
        break
      case 'buy': {
        const ch = d.championship
        const id = this.garageFrom === 'champ' && ch?.active && !ch.finished ? ch.car : this.garageCar
        const ups = { ...d.upgrades[id] }
        const k = arg as keyof Upgrades
        const cost = upgradeCost(ups[k])
        if (cost === null || cost > d.scrap) return
        ups[k] += 1
        this.save.update({ scrap: d.scrap - cost, upgrades: { ...d.upgrades, [id]: ups } })
        this.audio.play('repair', 0.6)
        this.show('garage')
        break
      }
      case 'champ-new':
        this.save.update({ championship: newChampionship(d.car) })
        this.show('champ')
        break
      case 'champ-quit':
        if (confirm('Abandonar o campeonato atual? O progresso de pontos será perdido.')) {
          this.save.update({ championship: null })
          this.show('champ')
        }
        break
      case 'race-champ': {
        const ch = d.championship!
        this.mode = { kind: 'champ' }
        if (d.car !== ch.car) this.save.update({ car: ch.car })
        this.startRace(TRACKS[ch.round])
        break
      }
      case 'race-free':
        if (this.mode.kind === 'free') this.startRace(trackById(this.mode.track))
        break
      case 'restart':
        if (this.mode.kind === 'free') this.startRace(trackById(this.mode.track))
        break
      case 'resume':
        this.loop.resetAccumulator()
        this.show('race')
        break
      case 'respawn':
        this.show('race')
        this.race?.respawnPlayer()
        break
      case 'pause-settings':
        this.pauseReturn = 'pause'
        this.show('settings')
        break
      case 'settings-back':
        if (this.pauseReturn === 'pause' && this.race && !this.demo) {
          this.pauseReturn = 'title'
          this.show('pause')
        } else this.show('title')
        break
      case 'quality':
        this.save.update({ quality: arg as Quality })
        this.renderer.applyQuality(arg as Quality)
        this.show('settings')
        break
      case 'toggle': {
        const k = arg as 'muted' | 'reducedMotion' | 'autoThrottle'
        this.save.update({ [k]: !d[k] })
        this.applyAudio()
        this.input.autoThrottle = this.save.data.autoThrottle
        this.show('settings')
        break
      }
      case 'quit-race':
        if (this.mode.kind === 'champ' && this.race) {
          // Abandoning counts as a DNF for the player; rivals keep their positions.
          const r = this.race
          r.sim.player!.destroyed = true
          r.sim.final = r.sim.standings()
          this.finishRace()
        } else {
          this.startDemo()
          this.show(this.mode.kind === 'free' ? 'free' : 'title')
        }
        break
      case 'results-ok': {
        const ch = this.save.data.championship
        if (this.mode.kind === 'champ' && ch?.finished) {
          const won = standings(ch)[0]?.id === PLAYER_ID
          this.carrascoUnlockedNotice = won && d.championsWon === 0
          if (won) this.save.update({ championsWon: d.championsWon + 1 })
          this.show('final')
        } else {
          this.startDemo()
          this.show(this.mode.kind === 'champ' ? 'champ' : 'free')
        }
        break
      }
      case 'final-ok':
        this.save.update({ championship: null })
        this.startDemo()
        this.show('title')
        break
    }
  }
}

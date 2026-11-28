/**
 * Web Audio mixer for the recorded ROD sound set. Browsers only start audio after a user
 * gesture, so `unlock()` is called from the first click/key press.
 */
export const SFX = ['crash', 'explosion', 'boost', 'repair', 'scrap', 'beep', 'go', 'crusher', 'toxic', 'ui', 'lap', 'win', 'lose', 'land'] as const
export type Sfx = (typeof SFX)[number]
const LOOPS = ['engine_loop', 'scrape', 'music_race'] as const

export class Audio {
  readonly ctx: AudioContext
  private master: GainNode
  private music: GainNode
  private sfx: GainNode
  private buffers = new Map<string, AudioBuffer>()
  private last = new Map<string, number>()
  private engine?: { src: AudioBufferSourceNode; gain: GainNode }
  private scrape?: { src: AudioBufferSourceNode; gain: GainNode }
  private musicSrc?: AudioBufferSourceNode

  constructor(private readonly base = 'assets/audio/') {
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.music = this.ctx.createGain()
    this.sfx = this.ctx.createGain()
    this.music.connect(this.master)
    this.sfx.connect(this.master)
    this.master.connect(this.ctx.destination)
  }

  /** Fetch and decode every clip; calls `progress` once per finished file. */
  async loadAll(progress: () => void): Promise<void> {
    const names = [...SFX, ...LOOPS]
    await Promise.all(names.map(async n => {
      try {
        const data = await (await fetch(`${this.base}${n}.mp3`)).arrayBuffer()
        this.buffers.set(n, await this.ctx.decodeAudioData(data))
      } catch (e) {
        console.warn('audio', n, e)
      } finally {
        progress()
      }
    }))
  }

  static readonly fileCount = SFX.length + LOOPS.length

  unlock(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setVolumes(music: number, sfx: number, muted = false): void {
    const t = this.ctx.currentTime
    this.music.gain.setTargetAtTime(muted ? 0 : music * 0.5, t, 0.05)
    this.sfx.gain.setTargetAtTime(muted ? 0 : sfx * 0.9, t, 0.05)
  }

  /** One-shot. `volume` 0..1; repeated triggers inside `minGap` seconds are dropped. */
  play(name: Sfx, volume = 1, rate = 1, minGap = 0.05): void {
    if (this.ctx.state !== 'running' || volume < 0.02) return
    const buf = this.buffers.get(name)
    if (!buf) return
    const now = this.ctx.currentTime
    if (now - (this.last.get(name) ?? -1) < minGap) return
    this.last.set(name, now)
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = rate
    const g = this.ctx.createGain()
    g.gain.value = Math.min(1, volume)
    src.connect(g).connect(this.sfx)
    src.start()
  }

  private loop(name: string, bus: GainNode): { src: AudioBufferSourceNode; gain: GainNode } | undefined {
    const buf = this.buffers.get(name)
    if (!buf) return undefined
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    const gain = this.ctx.createGain()
    gain.gain.value = 0
    src.connect(gain).connect(bus)
    src.start()
    return { src, gain }
  }

  startMusic(): void {
    if (this.musicSrc) return
    const l = this.loop('music_race', this.music)
    if (!l) return
    l.gain.gain.value = 1
    this.musicSrc = l.src
  }

  /** Player engine: `load` 0..1 drives pitch, `throttle` drives loudness. Pass null to silence. */
  setEngine(load: number | null, throttle = 0): void {
    if (load === null) {
      this.engine?.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08)
      return
    }
    this.engine ??= this.loop('engine_loop', this.sfx)
    if (!this.engine) return
    const t = this.ctx.currentTime
    this.engine.src.playbackRate.setTargetAtTime(0.55 + load * 1.25, t, 0.05)
    this.engine.gain.gain.setTargetAtTime(0.22 + throttle * 0.2, t, 0.06)
  }

  setScrape(level: number): void {
    this.scrape ??= this.loop('scrape', this.sfx)
    this.scrape?.gain.gain.setTargetAtTime(Math.min(0.7, level), this.ctx.currentTime, level > 0 ? 0.03 : 0.12)
  }
}

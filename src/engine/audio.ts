/**
 * Web Audio mixer for ROD. One-shot effects and music are recorded clips; the engines and tyres are
 * synthesised live so pitch follows RPM continuously (a looped recording of a rev sounds like the same
 * acceleration repeating). Browsers only start audio after a user gesture, so `unlock()` is called from
 * the first click/key press.
 */
export const SFX = ['crash', 'explosion', 'boost', 'repair', 'scrap', 'beep', 'go', 'crusher', 'toxic', 'ui', 'lap', 'win', 'lose', 'land'] as const
export type Sfx = (typeof SFX)[number]
const LOOPS = ['scrape', 'music_race', 'engine_steady', 'engine_rato', 'engine_mamute', 'engine_agulha', 'nitro_loop', 'tire_skid', 'brake_squeal'] as const

/** Engine state for one synthesised voice. `rpm` 0..1, `throttle` 0..1, `level` 0..1 overall loudness. */
export type EngineState = { rpm: number; throttle: number; level: number; rough?: number; car?: string }

export function noiseBuffer(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  let b = 0
  for (let i = 0; i < d.length; i++) {
    // slightly pinked noise: less harsh than white
    b = 0.97 * b + 0.03 * (Math.random() * 2 - 1)
    d[i] = (Math.random() * 2 - 1) * 0.55 + b * 3
  }
  return buf
}

/** Engine fundamental for an rpm 0..1.15; the recorded engine_steady loop sits near 100 Hz. */
export const engineHz = (rpm: number): number => 50 + rpm * 110

/** Per-car engine character: recorded loop + its fundamental, pitch multiplier, loudness and synth timbre. */
export type EngineProfile = { sample: string; sampleHz: number; pitch: number; gain: number; synth: number; bright: number; odd: number }
export const ENGINE_PROFILES: Record<string, EngineProfile> = {
  sucateiro: { sample: 'engine_steady', sampleHz: 100, pitch: 1, gain: 1, synth: 1, bright: 1, odd: 0.55 },
  rato: { sample: 'engine_rato', sampleHz: 136, pitch: 1.22, gain: 1.6, synth: 0.8, bright: 1.25, odd: 0.35 },
  mamute: { sample: 'engine_mamute', sampleHz: 53, pitch: 0.72, gain: 1.75, synth: 1.25, bright: 0.7, odd: 0.8 },
  agulha: { sample: 'engine_agulha', sampleHz: 115, pitch: 1.38, gain: 2.3, synth: 0.7, bright: 1.5, odd: 0.2 },
}
export const engineProfile = (carId?: string): EngineProfile => ENGINE_PROFILES[carId ?? ''] ?? ENGINE_PROFILES.sucateiro

function softClip(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024
  const c = new Float32Array(new ArrayBuffer(n * 4))
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    c[i] = Math.tanh(x * amount) / Math.tanh(amount)
  }
  return c
}

/** Engine voice: harmonic-rich firing tone + sub rumble + intake noise, through a throttle-opened filter. */
export class EngineVoice {
  private readonly out: GainNode
  private readonly fire: OscillatorNode
  private readonly fire2: OscillatorNode
  private readonly sub: OscillatorNode
  private readonly filter: BiquadFilterNode
  private readonly intakeFilter: BiquadFilterNode
  private readonly intakeGain: GainNode
  private readonly wobbleGain: GainNode
  private readonly sources: AudioScheduledSourceNode[] = []
  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode, noise: AudioBuffer, private readonly gainScale = 1, private readonly prof: EngineProfile = ENGINE_PROFILES.sucateiro) {
    const n = 14
    const re = new Float32Array(n), im = new Float32Array(n)
    // odd-heavy, decaying harmonics give a buzzy exhaust note
    for (let k = 1; k < n; k++) im[k] = (k % 2 ? 1 : prof.odd) / k ** (0.85 / prof.bright)
    const wave = ctx.createPeriodicWave(re, im)
    this.fire = ctx.createOscillator()
    this.fire.setPeriodicWave(wave)
    this.fire2 = ctx.createOscillator()
    this.fire2.setPeriodicWave(wave)
    this.fire2.detune.value = 14
    this.sub = ctx.createOscillator()
    this.sub.type = 'triangle'
    const subGain = ctx.createGain()
    subGain.gain.value = 0.55
    const mix = ctx.createGain()
    mix.gain.value = 0.32
    const shaper = ctx.createWaveShaper()
    shaper.curve = softClip(2.4)
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.Q.value = 1.1
    this.out = ctx.createGain()
    this.out.gain.value = 0
    this.fire.connect(mix)
    this.fire2.connect(mix)
    this.sub.connect(subGain).connect(mix)
    mix.connect(shaper).connect(this.filter).connect(this.out)
    // intake / mechanical roar
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    this.intakeFilter = ctx.createBiquadFilter()
    this.intakeFilter.type = 'bandpass'
    this.intakeFilter.Q.value = 0.8
    this.intakeGain = ctx.createGain()
    this.intakeGain.gain.value = 0
    src.connect(this.intakeFilter).connect(this.intakeGain).connect(this.out)
    // slow irregularity so idle "lopes" a little (and a damaged engine coughs)
    const wobble = ctx.createOscillator()
    wobble.frequency.value = 5.3
    this.wobbleGain = ctx.createGain()
    this.wobbleGain.gain.value = 0
    wobble.connect(this.wobbleGain)
    this.wobbleGain.connect(this.fire.frequency)
    this.wobbleGain.connect(this.fire2.frequency)
    this.out.connect(dest)
    const t = ctx.currentTime
    for (const o of [this.fire, this.fire2, this.sub, wobble]) o.start(t)
    src.start(t)
    this.sources.push(this.fire, this.fire2, this.sub, wobble, src)
  }
  /** Fade out and release the oscillators (used when the car / engine profile changes). */
  dispose(): void {
    const t = this.ctx.currentTime
    this.out.gain.setTargetAtTime(0, t, 0.05)
    for (const o of this.sources) o.stop(t + 0.4)
  }
  set(s: EngineState | null): void {
    const t = this.ctx.currentTime
    if (!s || s.level <= 0.001) {
      this.out.gain.setTargetAtTime(0, t, 0.08)
      return
    }
    const rpm = Math.max(0, Math.min(1.15, s.rpm))
    const f = engineHz(rpm) * this.prof.pitch // firing frequency (Hz), shared with the recorded loop
    this.fire.frequency.setTargetAtTime(f, t, 0.03)
    this.fire2.frequency.setTargetAtTime(f, t, 0.03)
    this.sub.frequency.setTargetAtTime(f / 2, t, 0.03)
    this.wobbleGain.gain.setTargetAtTime((1 - Math.min(1, rpm * 2.5)) * 2.2 + (s.rough ?? 0) * 6, t, 0.1)
    this.filter.frequency.setTargetAtTime((380 + rpm * 1500 + s.throttle * 1900) * this.prof.bright, t, 0.04)
    this.intakeFilter.frequency.setTargetAtTime(300 + rpm * 1400, t, 0.05)
    this.intakeGain.gain.setTargetAtTime((0.05 + s.throttle * 0.22) * (0.4 + rpm), t, 0.05)
    const loud = (0.32 + s.throttle * 0.38 + rpm * 0.3) * s.level * this.gainScale * this.prof.synth
    this.out.gain.setTargetAtTime(loud, t, 0.05)
  }
}

/** Tyre noise: broadband hiss + tonal squeal for skids, a higher squeal for braking. */
export class TyreVoice {
  private readonly hiss: GainNode
  private readonly squeal: GainNode
  private readonly brake: GainNode
  private readonly sq1: OscillatorNode
  private readonly sq2: OscillatorNode
  private readonly brakeFilter: BiquadFilterNode
  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode, noise: AudioBuffer) {
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1300
    bp.Q.value = 0.9
    this.hiss = ctx.createGain()
    this.hiss.gain.value = 0
    src.connect(bp).connect(this.hiss).connect(dest)
    // squeal: two detuned sines with vibrato
    this.squeal = ctx.createGain()
    this.squeal.gain.value = 0
    this.sq1 = ctx.createOscillator()
    this.sq2 = ctx.createOscillator()
    this.sq1.frequency.value = 820
    this.sq2.frequency.value = 1240
    const vib = ctx.createOscillator()
    vib.frequency.value = 7.5
    const vibG = ctx.createGain()
    vibG.gain.value = 22
    vib.connect(vibG)
    vibG.connect(this.sq1.frequency)
    vibG.connect(this.sq2.frequency)
    const g2 = ctx.createGain()
    g2.gain.value = 0.6
    this.sq1.connect(this.squeal)
    this.sq2.connect(g2).connect(this.squeal)
    this.squeal.connect(dest)
    // brake: narrow high band of noise
    const src2 = ctx.createBufferSource()
    src2.buffer = noise
    src2.loop = true
    this.brakeFilter = ctx.createBiquadFilter()
    this.brakeFilter.type = 'bandpass'
    this.brakeFilter.frequency.value = 2100
    this.brakeFilter.Q.value = 6
    this.brake = ctx.createGain()
    this.brake.gain.value = 0
    src2.connect(this.brakeFilter).connect(this.brake).connect(dest)
    const t = ctx.currentTime
    for (const o of [this.sq1, this.sq2, vib]) o.start(t)
    src.start(t)
    src2.start(t, 0.37)
  }
  /** `skid` 0..1 lateral slide, `brake` 0..1 braking effort, `speed` 0..1. */
  set(skid: number, brake: number, speed: number): void {
    const t = this.ctx.currentTime
    const sk = Math.max(0, Math.min(1, skid))
    const br = Math.max(0, Math.min(1, brake)) * Math.min(1, speed * 2.2)
    this.hiss.gain.setTargetAtTime(Math.max(sk * 0.5, br * 0.32), t, sk > 0 || br > 0 ? 0.03 : 0.09)
    this.squeal.gain.setTargetAtTime(sk * sk * 0.16, t, 0.04)
    const pitch = 0.85 + speed * 0.35
    this.sq1.frequency.setTargetAtTime(820 * pitch, t, 0.1)
    this.sq2.frequency.setTargetAtTime(1240 * pitch, t, 0.1)
    this.brakeFilter.frequency.setTargetAtTime(1500 + speed * 1300, t, 0.1)
    this.brake.gain.setTargetAtTime(br * 0.55, t, br > 0 ? 0.04 : 0.1)
  }
}

export class Audio {
  readonly ctx: AudioContext
  private master: GainNode
  private music: GainNode
  private sfx: GainNode
  private buffers = new Map<string, AudioBuffer>()
  private last = new Map<string, number>()
  private noise?: AudioBuffer
  private engine?: EngineVoice
  private rival?: EngineVoice
  private tyres?: TyreVoice
  private engineLoop?: { src: AudioBufferSourceNode; gain: GainNode }
  private rivalLoop?: { src: AudioBufferSourceNode; gain: GainNode }
  private engineCar?: string
  private rivalCar?: string
  private nitroLoop?: { src: AudioBufferSourceNode; gain: GainNode }
  private nitroOn = false
  private skidLoop?: { src: AudioBufferSourceNode; gain: GainNode }
  private brakeLoop?: { src: AudioBufferSourceNode; gain: GainNode }
  private scrape?: { src: AudioBufferSourceNode; gain: GainNode }
  private musicSrc?: AudioBufferSourceNode
  constructor(private readonly base = 'assets/audio/') {
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.music = this.ctx.createGain()
    this.sfx = this.ctx.createGain()
    this.music.connect(this.master)
    this.sfx.connect(this.master)
    // light bus compression keeps engine + crashes from clipping
    const comp = this.ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    this.master.connect(comp).connect(this.ctx.destination)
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
  private get noiseBuf(): AudioBuffer {
    return (this.noise ??= noiseBuffer(this.ctx))
  }
  /** Recorded engine layer: pitch follows rpm, loudness follows throttle. */
  private driveLoop(l: { src: AudioBufferSourceNode; gain: GainNode } | undefined, s: EngineState | null, scale: number, prof: EngineProfile): void {
    if (!l) return
    const t = this.ctx.currentTime
    if (!s || s.level <= 0.001) {
      l.gain.gain.setTargetAtTime(0, t, 0.08)
      return
    }
    const rpm = Math.max(0, Math.min(1.15, s.rpm))
    l.src.playbackRate.setTargetAtTime((engineHz(rpm) * prof.pitch) / prof.sampleHz, t, 0.03)
    l.gain.gain.setTargetAtTime(Math.min(1.4, (0.3 + s.throttle * 0.35 + rpm * 0.25) * s.level * scale * prof.gain), t, 0.05)
  }
  private stopLoop(l?: { src: AudioBufferSourceNode; gain: GainNode }): void {
    if (!l) return
    l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05)
    l.src.stop(this.ctx.currentTime + 0.4)
  }
  /** Player engine. Pass null to silence engine, rival, tyres and nitro. `s.car` picks the car's own engine sound. */
  setEngine(s: EngineState | null): void {
    if (!s) {
      this.engine?.set(null)
      this.driveLoop(this.engineLoop, null, 1, engineProfile(this.engineCar))
      this.setRivalEngine(null)
      this.setNitro(false)
      if (this.tyres) this.setTyres(0, 0, 0)
      return
    }
    if (this.ctx.state !== 'running') return
    const prof = engineProfile(s.car)
    if (this.engineCar !== (s.car ?? 'sucateiro') || !this.engine) {
      this.engine?.dispose()
      this.stopLoop(this.engineLoop)
      this.engineCar = s.car ?? 'sucateiro'
      this.engine = new EngineVoice(this.ctx, this.sfx, this.noiseBuf, 0.4, prof)
      this.engineLoop = this.loop(prof.sample, this.sfx) ?? this.loop('engine_steady', this.sfx)
    }
    this.engine.set(s)
    this.driveLoop(this.engineLoop, s, 0.85, this.buffers.has(prof.sample) ? prof : ENGINE_PROFILES.sucateiro)
  }
  /** Nearest rival engine (pass-by sound); `s.level` should already include distance falloff. */
  setRivalEngine(s: EngineState | null): void {
    if (!s) {
      this.rival?.set(null)
      this.driveLoop(this.rivalLoop, null, 1, engineProfile(this.rivalCar))
      return
    }
    if (this.ctx.state !== 'running') return
    const prof = engineProfile(s.car)
    if (this.rivalCar !== (s.car ?? 'sucateiro') || !this.rival) {
      this.rival?.dispose()
      this.stopLoop(this.rivalLoop)
      this.rivalCar = s.car ?? 'sucateiro'
      this.rival = new EngineVoice(this.ctx, this.sfx, this.noiseBuf, 0.25, prof)
      this.rivalLoop = this.loop(prof.sample, this.sfx) ?? this.loop('engine_steady', this.sfx)
    }
    this.rival.set(s)
    // detuned a little so it never phases with the player's engine
    this.driveLoop(this.rivalLoop, { ...s, rpm: s.rpm * 1.04 }, 0.5, this.buffers.has(prof.sample) ? prof : ENGINE_PROFILES.sucateiro)
  }
  /** Nitro: a one-shot "boost" burst when it kicks in plus a jet loop while it burns. */
  setNitro(on: boolean, speed = 0): void {
    const t = this.ctx.currentTime
    if (on && !this.nitroOn && this.ctx.state === 'running') this.play('boost', 0.9)
    this.nitroOn = on
    if (!on && !this.nitroLoop) return
    if (this.ctx.state !== 'running') return
    this.nitroLoop ??= this.loop('nitro_loop', this.sfx)
    if (!this.nitroLoop) return
    this.nitroLoop.gain.gain.setTargetAtTime(on ? 0.75 : 0, t, on ? 0.05 : 0.18)
    this.nitroLoop.src.playbackRate.setTargetAtTime(0.92 + Math.min(1, speed) * 0.2, t, 0.1)
  }
  /** Tyres: `skid` 0..1 lateral slide, `brake` 0..1 braking effort, `speed` 0..1. */
  setTyres(skid: number, brake: number, speed: number): void {
    if (this.ctx.state !== 'running') return
    this.tyres ??= new TyreVoice(this.ctx, this.sfx, this.noiseBuf)
    this.skidLoop ??= this.loop('tire_skid', this.sfx)
    this.brakeLoop ??= this.loop('brake_squeal', this.sfx)
    // synth layer stays as a quiet bed under the recordings
    this.tyres.set(skid * 0.45, brake * 0.4, speed)
    const t = this.ctx.currentTime
    const sk = Math.max(0, Math.min(1, skid))
    const br = Math.max(0, Math.min(1, brake)) * Math.min(1, speed * 2.2)
    if (this.skidLoop) {
      this.skidLoop.gain.gain.setTargetAtTime(sk * 0.75, t, sk > 0 ? 0.04 : 0.1)
      this.skidLoop.src.playbackRate.setTargetAtTime(0.9 + speed * 0.2, t, 0.1)
    }
    if (this.brakeLoop) {
      this.brakeLoop.gain.gain.setTargetAtTime(br * 0.6, t, br > 0 ? 0.04 : 0.12)
      this.brakeLoop.src.playbackRate.setTargetAtTime(0.85 + speed * 0.25, t, 0.1)
    }
  }
  setScrape(level: number): void {
    this.scrape ??= this.loop('scrape', this.sfx)
    this.scrape?.gain.gain.setTargetAtTime(Math.min(0.7, level), this.ctx.currentTime, level > 0 ? 0.03 : 0.12)
  }
}

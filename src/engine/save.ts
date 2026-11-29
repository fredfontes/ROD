/**
 * Versioned local save. Settings, championship progress, scrap, upgrades and best laps live in
 * one JSON record; corrupt or foreign data falls back to defaults instead of crashing.
 */
import { CARS, TRACKS, type CarId } from '../game/data'
import { DRIVER_IDS, noUpgrades, type Championship, type Upgrades } from '../game/rules'

export type Quality = 'low' | 'medium' | 'high'
export type SaveData = {
  version: 2
  musicVolume: number
  sfxVolume: number
  muted: boolean
  quality: Quality
  /** Post-render canvas filters, 100 = neutral, stored as percentages. */
  brightness: number
  contrast: number
  reducedMotion: boolean
  autoThrottle: boolean
  /** Camera rig (0 chase, 1 far chase, 2 hood) kept between races. */
  camMode: number
  car: CarId
  scrap: number
  upgrades: Record<CarId, Upgrades>
  championship: Championship | null
  /** Best race and lap times per track id, seconds. */
  bestRace: Record<string, number>
  bestLap: Record<string, number>
  championsWon: number
  seenIntro: boolean
}

export const SAVE_KEY = 'rod.save'

export function defaultSave(): SaveData {
  return {
    version: 2, musicVolume: 0.6, sfxVolume: 0.85, muted: false, quality: 'high', brightness: 100, contrast: 100, reducedMotion: false, autoThrottle: true,
    camMode: 0, car: 'sucateiro', scrap: 0,
    upgrades: Object.fromEntries(CARS.map(c => [c.id, noUpgrades()])) as Record<CarId, Upgrades>,
    championship: null, bestRace: {}, bestLap: {}, championsWon: 0, seenIntro: false,
  }
}

const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb)
const isCar = (v: unknown): v is CarId => CARS.some(c => c.id === v)

function parseUpgrades(v: unknown): Upgrades {
  const u = noUpgrades()
  if (v && typeof v === 'object') for (const k of Object.keys(u) as (keyof Upgrades)[]) u[k] = Math.round(num((v as Record<string, unknown>)[k], 0, 3, 0))
  return u
}

function parseTimes(v: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object') for (const t of TRACKS) {
    const x = (v as Record<string, unknown>)[t.id]
    if (typeof x === 'number' && Number.isFinite(x) && x > 0) out[t.id] = x
  }
  return out
}

function parseChampionship(v: unknown): Championship | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Record<string, unknown>
  if (!isCar(c.car) || typeof c.round !== 'number') return null
  const points: Record<string, number> = {}
  const history: Record<string, number[]> = {}
  for (const id of DRIVER_IDS) {
    points[id] = num((c.points as Record<string, unknown> | undefined)?.[id], 0, 999, 0)
    const h = (c.history as Record<string, unknown> | undefined)?.[id]
    history[id] = Array.isArray(h) ? h.filter((x): x is number => typeof x === 'number').slice(0, TRACKS.length) : []
  }
  const round = Math.round(num(c.round, 0, TRACKS.length, 0))
  return { active: c.active !== false, round, car: c.car, points, history, finished: round >= TRACKS.length }
}

/** Parse untrusted stored JSON into valid SaveData (pure; unit tested). */
export function parseSave(raw: string | null): SaveData {
  const base = defaultSave()
  if (!raw) return base
  let d: Record<string, unknown>
  try {
    const p = JSON.parse(raw)
    if (!p || typeof p !== 'object' || Array.isArray(p)) return base
    d = p
  } catch {
    return base
  }
  if (d.version !== 2) return base
  const ups = d.upgrades as Record<string, unknown> | undefined
  const championsWon = Math.round(num(d.championsWon, 0, 9999, 0))
  return {
    version: 2,
    musicVolume: num(d.musicVolume, 0, 1, base.musicVolume),
    sfxVolume: num(d.sfxVolume, 0, 1, base.sfxVolume),
    muted: d.muted === true,
    quality: d.quality === 'low' || d.quality === 'medium' || d.quality === 'high' ? d.quality : base.quality,
    brightness: Math.round(num(d.brightness, 50, 150, base.brightness)),
    contrast: Math.round(num(d.contrast, 50, 150, base.contrast)),
    reducedMotion: d.reducedMotion === true,
    autoThrottle: d.autoThrottle !== false,
    camMode: Math.round(num(d.camMode, 0, 2, 0)),
    car: isCar(d.car) && (d.car !== 'carrasco' || championsWon > 0) ? d.car : base.car,
    scrap: Math.round(num(d.scrap, 0, 999999, 0)),
    upgrades: Object.fromEntries(CARS.map(c => [c.id, parseUpgrades(ups?.[c.id])])) as Record<CarId, Upgrades>,
    championship: parseChampionship(d.championship),
    bestRace: parseTimes(d.bestRace),
    bestLap: parseTimes(d.bestLap),
    championsWon,
    seenIntro: d.seenIntro === true,
  }
}

export class SaveStore {
  data: SaveData
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
    let raw: string | null = null
    try {
      raw = this.storage?.getItem(SAVE_KEY) ?? null
    } catch {
      raw = null
    }
    this.data = parseSave(raw)
  }
  update(patch: Partial<SaveData>): void {
    this.data = { ...this.data, ...patch }
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data))
    } catch {
      // Private browsing or quota: keep playing with in-memory data.
    }
  }
}

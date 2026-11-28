import { CARS, MAX_UPGRADE, POINTS, PRIZE, RIVALS, TRACKS, UPGRADE_COSTS, carById, type CarId, type CarStats, type UpgradeId } from './data'

export type Upgrades = Record<UpgradeId, number>
export const noUpgrades = (): Upgrades => ({ motor: 0, blindagem: 0, pneus: 0, nitro: 0 })

export type EffectiveStats = CarStats & { nitroTank: number }

/** Final driving stats for a car with upgrade levels applied. */
export function effectiveStats(carId: CarId, up: Upgrades = noUpgrades()): EffectiveStats {
  const base = carById(carId).stats
  return {
    ...base,
    maxSpeed: base.maxSpeed * (1 + 0.04 * up.motor),
    accel: base.accel * (1 + 0.08 * up.motor),
    grip: base.grip * (1 + 0.08 * up.pneus),
    steer: base.steer * (1 + 0.08 * up.pneus),
    damageTaken: base.damageTaken * (1 - 0.12 * up.blindagem),
    nitro: base.nitro * (1 + 0.08 * up.nitro),
    nitroTank: 1 + 0.25 * up.nitro,
  }
}

/** Cost of buying the next level, or null when maxed. */
export function upgradeCost(level: number): number | null {
  return level >= MAX_UPGRADE ? null : UPGRADE_COSTS[level]
}

/** Wall/car impact damage from the normal impact speed (m/s). Below 9 m/s scrapes are free. */
export function impactDamage(normalSpeed: number, damageTaken: number): number {
  const over = Math.max(0, normalSpeed - 9)
  return Math.min(60, over * 1.4 * damageTaken)
}

/** Engine performance factor from health (0..100): a nearly wrecked car keeps 62% of its power. */
export function performance(health: number): number {
  return 0.62 + (0.38 * Math.max(0, Math.min(100, health))) / 100
}

export type Entry = { id: string; dist: number; finished: boolean; finishTime: number; destroyed: boolean }

/** Ordering for the live race and the final classification. */
export function rank<T extends Entry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    if (a.destroyed !== b.destroyed) return a.destroyed ? 1 : -1
    if (a.finished && b.finished) return a.finishTime - b.finishTime
    if (a.finished !== b.finished) return a.finished ? -1 : 1
    return b.dist - a.dist
  })
}

export const pointsFor = (position: number, destroyed: boolean): number => (destroyed ? 0 : (POINTS[position] ?? 0))
export const prizeFor = (position: number, destroyed: boolean): number =>
  destroyed ? PRIZE[PRIZE.length - 1] : (PRIZE[position] ?? PRIZE[PRIZE.length - 2])

export type Championship = {
  active: boolean
  round: number
  car: CarId
  points: Record<string, number>
  /** Per-race finishing positions (1-based, 0 = DNF), per driver id. */
  history: Record<string, number[]>
  finished: boolean
}

export const PLAYER_ID = 'player'
export const DRIVER_IDS = [PLAYER_ID, ...RIVALS.map(r => r.id)]

export function newChampionship(car: CarId): Championship {
  return {
    active: true, round: 0, car, finished: false,
    points: Object.fromEntries(DRIVER_IDS.map(id => [id, 0])),
    history: Object.fromEntries(DRIVER_IDS.map(id => [id, [] as number[]])),
  }
}

export type RaceResult = { id: string; position: number; destroyed: boolean }

/** Apply one race classification to the championship (pure). */
export function applyRace(ch: Championship, results: RaceResult[]): Championship {
  const points = { ...ch.points }
  const history: Record<string, number[]> = Object.fromEntries(Object.entries(ch.history).map(([k, v]) => [k, [...v]]))
  for (const r of results) {
    points[r.id] = (points[r.id] ?? 0) + pointsFor(r.position, r.destroyed)
    ;(history[r.id] ??= []).push(r.destroyed ? 0 : r.position + 1)
  }
  const round = ch.round + 1
  return { ...ch, points, history, round, finished: round >= TRACKS.length }
}

/** Championship table: points, then wins, then best result, then grid order. */
export function standings(ch: Championship): { id: string; points: number; wins: number }[] {
  return DRIVER_IDS.map(id => {
    const h = ch.history[id] ?? []
    return { id, points: ch.points[id] ?? 0, wins: h.filter(p => p === 1).length, best: Math.min(99, ...h.filter(p => p > 0)) }
  })
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.best - b.best || DRIVER_IDS.indexOf(a.id) - DRIVER_IDS.indexOf(b.id))
    .map(({ id, points, wins }) => ({ id, points, wins }))
}

/** Rivals get a little sharper every round. */
export const rivalSkill = (base: number, round: number): number => Math.min(0.995, base + 0.018 * round)

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.--'
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${m}:${s.toFixed(2).padStart(5, '0')}`
}

export const kmh = (ms: number): number => Math.round(Math.abs(ms) * 3.6)
export const CAR_IDS = CARS.map(c => c.id)

/**
 * Static game data: vehicles, rival drivers, championship tracks and upgrades.
 * Everything here is plain data so rules/tests can import it without three.js.
 */

export type CarId = 'sucateiro' | 'rato' | 'mamute' | 'agulha' | 'tatu' | 'marimbondo' | 'cegonha' | 'caldeira'
export type UpgradeId = 'motor' | 'blindagem' | 'pneus' | 'nitro'

export type CarStats = {
  /** Top speed in m/s (×3.6 = km/h). */
  maxSpeed: number
  /** Forward acceleration in m/s². */
  accel: number
  /** Lateral grip (higher = less drift). */
  grip: number
  /** Steering rate in rad/s at mid speed. */
  steer: number
  /** Damage multiplier: lower takes less damage. */
  damageTaken: number
  /** Relative mass for car-to-car collisions. */
  mass: number
  /** Nitro strength multiplier. */
  nitro: number
}

export type CarStyle = {
  length: number
  width: number
  height: number
  color: number
  accent: number
  cabin: 'low' | 'high' | 'none'
  spoiler: boolean
  plates: number
  wheel: number
}

export type CarDef = {
  id: CarId
  name: string
  blurb: string
  stats: CarStats
  style: CarStyle
}

export const CARS: CarDef[] = [
  {
    id: 'sucateiro', name: 'Sucateiro', blurb: 'Equilibrado. Montado com peças de três caminhões de minério.',
    stats: { maxSpeed: 62, accel: 25, grip: 7.2, steer: 2.05, damageTaken: 1, mass: 1, nitro: 1 },
    style: { length: 4.4, width: 2.0, height: 1.15, color: 0xb8641e, accent: 0x2b2b2b, cabin: 'low', spoiler: true, plates: 3, wheel: 0.42 },
  },
  {
    id: 'rato', name: 'Rato de Mina', blurb: 'Leve e ágil. Arranca rápido e contorna curvas fechadas.',
    stats: { maxSpeed: 58.5, accel: 29, grip: 8.4, steer: 2.35, damageTaken: 1.12, mass: 0.85, nitro: 1.05 },
    style: { length: 3.9, width: 1.85, height: 1.05, color: 0x8c9a2c, accent: 0x1d1d1d, cabin: 'high', spoiler: false, plates: 2, wheel: 0.4 },
  },
  {
    id: 'mamute', name: 'Mamute', blurb: 'Blindado com chapas de escavadeira. Lento, mas aguenta pancada.',
    stats: { maxSpeed: 57, accel: 21.5, grip: 6.8, steer: 1.85, damageTaken: 0.66, mass: 1.45, nitro: 0.95 },
    style: { length: 4.8, width: 2.25, height: 1.45, color: 0x6c6f73, accent: 0xd9a400, cabin: 'high', spoiler: false, plates: 5, wheel: 0.5 },
  },
  {
    id: 'agulha', name: 'Agulha', blurb: 'Foguete de sucata. Maior velocidade final, carroceria frágil.',
    stats: { maxSpeed: 67.5, accel: 23.5, grip: 6.4, steer: 1.95, damageTaken: 1.3, mass: 0.9, nitro: 1.12 },
    style: { length: 4.7, width: 1.9, height: 0.95, color: 0x9e2a2a, accent: 0xe8e2d0, cabin: 'none', spoiler: true, plates: 1, wheel: 0.4 },
  },
  {
    id: 'tatu', name: 'Tatu', blurb: 'Seis rodas e arado de mina. Nada o tira da pista.',
    stats: { maxSpeed: 56, accel: 22.5, grip: 7.5, steer: 1.9, damageTaken: 0.6, mass: 1.55, nitro: 0.94 },
    style: { length: 5.0, width: 2.15, height: 1.35, color: 0x6f7444, accent: 0x26241f, cabin: 'high', spoiler: false, plates: 6, wheel: 0.46 },
  },
  {
    id: 'marimbondo', name: 'Marimbondo', blurb: 'Gaiola tubular e aerofólio de caminhão. Ferra e foge.',
    stats: { maxSpeed: 64, accel: 27, grip: 7.9, steer: 2.3, damageTaken: 1.16, mass: 0.88, nitro: 1.08 },
    style: { length: 4.2, width: 1.95, height: 1.0, color: 0xc4552a, accent: 0x1f1f1f, cabin: 'none', spoiler: true, plates: 2, wheel: 0.42 },
  },
  {
    id: 'cegonha', name: 'Cegonha', blurb: 'Caminhão-guindaste de dois eixos. Peso de oficina inteira.',
    stats: { maxSpeed: 54, accel: 20.5, grip: 7.7, steer: 1.72, damageTaken: 0.78, mass: 1.7, nitro: 0.9 },
    style: { length: 6.2, width: 2.4, height: 2.0, color: 0x3f6f7a, accent: 0xc9a227, cabin: 'high', spoiler: false, plates: 4, wheel: 0.55 },
  },
  {
    id: 'caldeira', name: 'Caldeira', blurb: 'Caldeira a vapor soldada no chassi. Arranca como explosão.',
    stats: { maxSpeed: 60, accel: 26, grip: 6.7, steer: 1.95, damageTaken: 1.1, mass: 1.25, nitro: 1.16 },
    style: { length: 4.6, width: 2.05, height: 1.8, color: 0x7a4a2c, accent: 0x2b2b2b, cabin: 'high', spoiler: false, plates: 3, wheel: 0.48 },
  },
]

export const carById = (id: string): CarDef => CARS.find(c => c.id === id) ?? CARS[0]

export type RivalDef = { id: string; name: string; car: CarId; color: number; skill: number; aggression: number }

/**
 * Seven rival survivors. `skill` scales their target speed (0..1), `aggression` their line choice.
 * The grid has eight seats: the player takes one car and every rival gets a different one
 * (see `setups()` in app.ts, which hands the leftover car to whoever clashes).
 */
export const RIVALS: RivalDef[] = [
  { id: 'vibora', name: 'Víbora', car: 'agulha', color: 0x2f7d3a, skill: 0.95, aggression: 0.7 },
  { id: 'ferrugem', name: 'Ferrugem', car: 'sucateiro', color: 0x8a4b2a, skill: 0.92, aggression: 0.5 },
  { id: 'mamute', name: 'Dona Bigorna', car: 'mamute', color: 0x4c5a6e, skill: 0.9, aggression: 0.9 },
  { id: 'faisca', name: 'Faísca', car: 'rato', color: 0xc9a227, skill: 0.89, aggression: 0.6 },
  { id: 'onca', name: 'Onça', car: 'tatu', color: 0x8a6a2a, skill: 0.88, aggression: 0.75 },
  { id: 'zumbi', name: 'Zumbi', car: 'marimbondo', color: 0x6b3f8a, skill: 0.87, aggression: 0.65 },
  { id: 'corvo', name: 'Corvo', car: 'caldeira', color: 0x3a3340, skill: 0.86, aggression: 0.4 },
]

export type UpgradeDef = { id: UpgradeId; name: string; blurb: string }
export const UPGRADES: UpgradeDef[] = [
  { id: 'motor', name: 'Motor', blurb: '+4% velocidade final e +8% aceleração por nível' },
  { id: 'blindagem', name: 'Blindagem', blurb: '-12% de dano recebido por nível' },
  { id: 'pneus', name: 'Pneus', blurb: '+8% de aderência e direção por nível' },
  { id: 'nitro', name: 'Nitro', blurb: '+25% de tanque e +8% de força por nível' },
]
export const UPGRADE_COSTS = [90, 180, 320]
export const MAX_UPGRADE = UPGRADE_COSTS.length

/** Championship points by finishing position (1st..8th). DNF scores 0. */
export const POINTS = [12, 8, 6, 5, 4, 3, 2, 1]
/** Scrap paid by finishing position. DNF pays the last value. */
export const PRIZE = [160, 110, 80, 60, 45, 35, 25, 15]
export const SCRAP_PICKUP = 12
export const LAPS = 3

// ─── Tracks ────────────────────────────────────────────────────────────────

export type ThemeDef = {
  sky: [number, number]
  fog: number
  fogDensity: number
  sun: number
  sunIntensity: number
  hemi: [number, number, number]
  ground: 'ground' | 'concrete' | 'rust'
  groundTint: number
  barrier: 'concrete' | 'metal' | 'rust'
  accent: number
  mountains: number
}

/** Branch from main fraction `from` to `to`: inward = straight chord shortcut, outward = detour bulging `offset` metres. */
export type BranchDef = { from: number; to: number; offset?: number; inward: boolean; rise?: number; label: string }
/** Kicker ramp on a path (0 = main, 1.. = branches) at fraction `at`, spanning lateral range `lat`. */
export type RampDef = { path: number; at: number; len: number; h: number; lat: [number, number] }
export type HazardDef =
  | { type: 'crusher'; at: number; period?: number }
  | { type: 'puddle'; path: number; at: number; lat: number; r: number }
  | { type: 'barrels'; path: number; at: number; lat: number }
export type PickupDef = { type: 'repair' | 'scrap' | 'nitro'; path: number; at: number; lat: number }

export type TrackDef = {
  id: string
  name: string
  subtitle: string
  story: string
  theme: ThemeDef
  /** Polar layout r(θ) = R·(1 + Σ a·cos(kθ + p)). */
  radius: number
  harmonics: [number, number, number][]
  heights: [number, number, number][]
  width: number
  branches: BranchDef[]
  ramps: RampDef[]
  hazards: HazardDef[]
  pickups: PickupDef[]
  tunnels: [number, number][]
  props: 'mine' | 'refinery' | 'foundry' | 'launch'
}

const row = (type: PickupDef['type'][], path: number, at: number, spread = 5): PickupDef[] =>
  type.map((t, i) => ({ type: t, path, at, lat: (i - (type.length - 1) / 2) * spread }))

export const TRACKS: TrackDef[] = [
  {
    id: 'poco7', name: 'Poço 7', subtitle: 'Mina de Cobalto Abandonada',
    story: 'Onde o vírus escapou. Túneis escuros, sondas de perfuração e caminhões de minério largados no caminho.',
    theme: { sky: [0x2e211b, 0xb97c4a], fog: 0x7d563d, fogDensity: 0.0015, sun: 0xffc48a, sunIntensity: 2.5, hemi: [0xd9a67a, 0x3a2a20, 1.05], ground: 'ground', groundTint: 0x9c7f60, barrier: 'concrete', accent: 0xffa630, mountains: 0x4f3527 },
    radius: 200, harmonics: [[0.26, 2, 0.3], [0.1, 3, 1.2], [0.05, 5, 2]], heights: [[5, 2, 0.5], [2.5, 3, 2.1]], width: 17,
    branches: [{ from: 0.44, to: 0.6, inward: true, label: 'Atalho da Sonda' }],
    ramps: [{ path: 0, at: 0.05, len: 13, h: 2.4, lat: [-8.5, 8.5] }, { path: 1, at: 0.4, len: 12, h: 2.2, lat: [-7.5, 7.5] }, { path: 0, at: 0.74, len: 12, h: 2, lat: [0, 8.5] }],
    hazards: [{ type: 'crusher', at: 0.52, period: 4.4 }, { type: 'barrels', path: 0, at: 0.26, lat: -3 }, { type: 'puddle', path: 0, at: 0.88, lat: 3.5, r: 4.5 }, { type: 'barrels', path: 1, at: 0.22, lat: 2 }],
    pickups: [...row(['nitro', 'scrap', 'repair'], 0, 0.13), ...row(['scrap', 'nitro'], 1, 0.75), ...row(['repair', 'scrap', 'nitro'], 0, 0.35), ...row(['scrap', 'scrap'], 0, 0.94, 8)],
    tunnels: [[0.64, 0.72]],
    props: 'mine',
  },
  {
    id: 'refinaria', name: 'Refinaria Tóxica', subtitle: 'Complexo de Processamento Delta',
    story: 'Tanques rachados vazam lodo verde. A névoa corrói a lataria e as poças derretem pneus.',
    theme: { sky: [0x1a2620, 0x6d8452], fog: 0x4d6140, fogDensity: 0.0026, sun: 0xdcf0a8, sunIntensity: 2.1, hemi: [0xa8c47e, 0x1b2418, 1.0], ground: 'rust', groundTint: 0x5d6647, barrier: 'metal', accent: 0x7dff3a, mountains: 0x2a3524 },
    radius: 215, harmonics: [[0.2, 3, 0.8], [0.14, 2, 2.4], [0.04, 6, 0.4]], heights: [[4, 3, 1.4], [3, 1, 0.2]], width: 16,
    branches: [{ from: 0.06, to: 0.2, offset: 40, inward: false, rise: 4, label: 'Viaduto dos Tanques' }, { from: 0.57, to: 0.73, inward: true, label: 'Canal de Escoamento' }],
    ramps: [{ path: 1, at: 0.45, len: 12, h: 1.8, lat: [-7, 7] }, { path: 0, at: 0.48, len: 12, h: 2.2, lat: [-8, 0] }, { path: 0, at: 0.84, len: 12, h: 2.3, lat: [-8, 8] }],
    hazards: [{ type: 'puddle', path: 0, at: 0.13, lat: -3, r: 5 }, { type: 'puddle', path: 2, at: 0.5, lat: 0, r: 5.5 }, { type: 'puddle', path: 0, at: 0.33, lat: 4, r: 4.5 }, { type: 'barrels', path: 0, at: 0.28, lat: 3 }, { type: 'barrels', path: 0, at: 0.8, lat: -3.5 }, { type: 'barrels', path: 2, at: 0.3, lat: -2 }, { type: 'crusher', at: 0.65, period: 4 }],
    pickups: [...row(['nitro', 'repair'], 0, 0.03), ...row(['scrap', 'scrap', 'nitro'], 1, 0.7), ...row(['repair', 'scrap'], 0, 0.4), ...row(['scrap', 'repair'], 2, 0.75), ...row(['nitro', 'scrap', 'nitro'], 0, 0.93)],
    tunnels: [],
    props: 'refinery',
  },
  {
    id: 'fundicao', name: 'Fundição Rubra', subtitle: 'Altos-Fornos do Setor 9',
    story: 'O metal ainda corre nas calhas. Prensas hidráulicas descem sem aviso sobre a pista.',
    theme: { sky: [0x1a0d0b, 0x8a2e14], fog: 0x6a2a18, fogDensity: 0.0032, sun: 0xff9a5a, sunIntensity: 2.2, hemi: [0xff9a6a, 0x2a120c, 1.0], ground: 'rust', groundTint: 0x7a4a3a, barrier: 'rust', accent: 0xff5a1a, mountains: 0x2a1410 },
    radius: 225, harmonics: [[0.24, 2, 1.9], [0.12, 4, 0.2], [0.06, 3, 2.7]], heights: [[6, 2, 2.2], [2, 5, 0.7]], width: 16,
    branches: [{ from: 0.4, to: 0.56, inward: true, label: 'Calha de Escória' }, { from: 0.72, to: 0.86, offset: 38, inward: false, rise: 5, label: 'Passarela do Forno' }],
    ramps: [{ path: 0, at: 0.32, len: 13, h: 2.5, lat: [-8, 8] }, { path: 2, at: 0.45, len: 12, h: 1.8, lat: [-7, 7] }, { path: 0, at: 0.86, len: 12, h: 2.1, lat: [0, 8] }, { path: 1, at: 0.4, len: 12, h: 2.2, lat: [-7, 7] }],
    hazards: [{ type: 'crusher', at: 0.1, period: 3.8 }, { type: 'crusher', at: 0.48, period: 4.2 }, { type: 'crusher', at: 0.79, period: 3.6 }, { type: 'barrels', path: 1, at: 0.22, lat: 2.5 }, { type: 'barrels', path: 0, at: 0.66, lat: -3 }, { type: 'puddle', path: 0, at: 0.36, lat: 3, r: 4.5 }],
    pickups: [...row(['repair', 'nitro'], 0, 0.04), ...row(['scrap', 'repair', 'scrap'], 1, 0.76), ...row(['nitro', 'scrap'], 0, 0.58), ...row(['repair', 'repair'], 0, 0.92), ...row(['scrap', 'nitro', 'scrap'], 2, 0.72)],
    tunnels: [[0.58, 0.66]],
    props: 'foundry',
  },
  {
    id: 'plataforma', name: 'Plataforma Ômega', subtitle: 'Base de Lançamento da Nave de Resgate',
    story: 'A última nave aquece os motores no centro da base. Só um piloto sobe a rampa de embarque.',
    theme: { sky: [0x0d1426, 0x5a6a8a], fog: 0x3a4660, fogDensity: 0.0024, sun: 0xc8d8ff, sunIntensity: 2.3, hemi: [0xa8b8d8, 0x1a1e28, 1.15], ground: 'concrete', groundTint: 0x8a8e96, barrier: 'concrete', accent: 0x46c8ff, mountains: 0x1e2436 },
    radius: 240, harmonics: [[0.22, 3, 2.6], [0.12, 2, 0.9], [0.05, 5, 1.6]], heights: [[5, 2, 1.1], [3, 3, 2.9]], width: 17,
    branches: [{ from: 0.07, to: 0.23, inward: true, label: 'Pista de Taxiamento' }, { from: 0.28, to: 0.4, offset: 40, inward: false, rise: 5, label: 'Rampa de Carga' }, { from: 0.42, to: 0.58, inward: true, label: 'Hangar 3' }],
    ramps: [{ path: 2, at: 0.45, len: 12, h: 1.8, lat: [-7, 7] }, { path: 0, at: 0.32, len: 13, h: 2.4, lat: [-8.5, 8.5] }, { path: 1, at: 0.4, len: 12, h: 2.2, lat: [-7, 7] }, { path: 0, at: 0.76, len: 12, h: 2.2, lat: [-8.5, 0] }, { path: 3, at: 0.4, len: 12, h: 2.4, lat: [-7, 7] }],
    hazards: [{ type: 'crusher', at: 0.15, period: 4 }, { type: 'crusher', at: 0.5, period: 3.6 }, { type: 'barrels', path: 0, at: 0.72, lat: 3 }, { type: 'barrels', path: 0, at: 0.42, lat: -3 }, { type: 'puddle', path: 1, at: 0.24, lat: 0, r: 5 }, { type: 'puddle', path: 0, at: 0.8, lat: -3.5, r: 4.5 }, { type: 'barrels', path: 3, at: 0.22, lat: -2 }],
    pickups: [...row(['nitro', 'repair', 'nitro'], 0, 0.03), ...row(['scrap', 'scrap'], 2, 0.75), ...row(['repair', 'nitro'], 0, 0.68), ...row(['scrap', 'repair', 'scrap'], 3, 0.7), ...row(['nitro', 'scrap'], 0, 0.92), ...row(['repair', 'scrap'], 1, 0.7)],
    tunnels: [],
    props: 'launch',
  },
]

export const trackById = (id: string): TrackDef => TRACKS.find(t => t.id === id) ?? TRACKS[0]

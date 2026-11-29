import * as THREE from 'three'
import { mulberry32 } from './ai'
import { panoramaIdOf, type TrackDef } from './data'
import { CRUSHER_HALF_ALONG, type Barrel, type Crusher, type Pickup, type Puddle } from './hazards'
import type { Library, ModelName } from './library'
import type { RaceSim } from './sim'
import { Path, Track } from './track'

/**
 * Renders one championship track around a RaceSim: road ribbons, barriers, tunnels, ramps,
 * animated hazards, pickups and themed scenery. Pure view — gameplay lives in the sim.
 */

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

let stripeTex: THREE.CanvasTexture | undefined
const stripes = () =>
  (stripeTex ??= canvasTexture(128, 32, g => {
    g.fillStyle = '#d8a612'
    g.fillRect(0, 0, 128, 32)
    g.fillStyle = '#181512'
    for (let x = -32; x < 160; x += 32) {
      g.beginPath()
      g.moveTo(x, 32)
      g.lineTo(x + 16, 32)
      g.lineTo(x + 32, 0)
      g.lineTo(x + 16, 0)
      g.fill()
    }
    // grime
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(40,30,20,${Math.random() * 0.25})`
      g.fillRect(Math.random() * 128, Math.random() * 32, 3 + Math.random() * 6, 2 + Math.random() * 4)
    }
  }))
const checker = () =>
  canvasTexture(128, 32, g => {
    for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#1a1a1a' : '#d8d2c4'
      g.fillRect(x * 16, y * 16, 16, 16)
    }
  })

const ridgeTexCache = new Map<string, THREE.CanvasTexture>()

const propTexCache = new Map<string, THREE.CanvasTexture>()

/**
 * Weather-beaten surface for the industrial props (halls, silos, barriers): plate seams,
 * corrugation, rust bleeds and grime, painted dark so distant masses read as silhouettes.
 */
function propTexture(style: 'steel' | 'rust' | 'concrete', base: number, accent: number): THREE.CanvasTexture {
  const key = `${style}|${base}|${accent}`
  const hit = propTexCache.get(key)
  if (hit) return hit
  const c = new THREE.Color(base)
  const warm = new THREE.Color(accent)
  const rgba = (col: THREE.Color, k: number, a: number) => {
    const s = col.clone().multiplyScalar(k).convertLinearToSRGB()
    return `rgba(${Math.round(s.r * 255)},${Math.round(s.g * 255)},${Math.round(s.b * 255)},${a})`
  }
  const t = canvasTexture(512, 512, g => {
    g.fillStyle = rgba(c, 1, 1)
    g.fillRect(0, 0, 512, 512)
    if (style === 'concrete') {
      // poured panels with recessed joints
      for (let x = 0; x <= 512; x += 128) {
        g.fillStyle = rgba(c, 0.5, 0.85)
        g.fillRect(x - 1.5, 0, 3, 512)
        g.fillStyle = rgba(c, 1.35, 0.25)
        g.fillRect(x + 1.5, 0, 2, 512)
      }
      for (let y = 0; y <= 512; y += 128) {
        g.fillStyle = rgba(c, 0.5, 0.85)
        g.fillRect(0, y - 1.5, 512, 3)
        g.fillStyle = rgba(c, 1.3, 0.22)
        g.fillRect(0, y + 1.5, 512, 2)
      }
      for (let i = 0; i < 90; i++) {
        g.fillStyle = rgba(c, 0.55 + Math.random() * 0.6, 0.1 + Math.random() * 0.18)
        g.beginPath()
        g.ellipse(Math.random() * 512, Math.random() * 512, 10 + Math.random() * 60, 8 + Math.random() * 40, Math.random() * 3, 0, Math.PI * 2)
        g.fill()
      }
    } else if (style === 'steel') {
      // corrugated sheeting
      for (let x = 0; x < 512; x += 10) {
        g.fillStyle = rgba(c, x % 20 === 0 ? 1.25 : 0.72, 0.55)
        g.fillRect(x, 0, 5, 512)
      }
      for (let y = 40; y < 512; y += 120) {
        g.fillStyle = rgba(c, 0.55, 0.5)
        g.fillRect(0, y, 512, 2)
      }
    } else {
      // welded plates with heavy oxidation
      for (let y = 0; y < 512; y += 64) {
        g.fillStyle = rgba(c, 0.6, 0.55)
        g.fillRect(0, y, 512, 3)
      }
      for (let i = 0; i < 70; i++) {
        g.fillStyle = rgba(warm, 0.6 + Math.random() * 0.7, 0.08 + Math.random() * 0.22)
        g.beginPath()
        g.ellipse(Math.random() * 512, Math.random() * 512, 8 + Math.random() * 50, 6 + Math.random() * 34, Math.random() * 3, 0, Math.PI * 2)
        g.fill()
      }
    }
    // rust bleeding downwards from joints and bolts
    for (let i = 0; i < 46; i++) {
      const x = Math.random() * 512
      const y = Math.random() * 380
      const h = 40 + Math.random() * 130
      const grad = g.createLinearGradient(0, y, 0, y + h)
      grad.addColorStop(0, rgba(warm, 0.8, 0.35))
      grad.addColorStop(1, rgba(warm, 0.8, 0))
      g.fillStyle = grad
      g.fillRect(x, y, 1.5 + Math.random() * 4, h)
    }
    // soot and dust speckle
    for (let i = 0; i < 2200; i++) {
      g.fillStyle = rgba(c, Math.random() < 0.5 ? 0.4 : 1.5, 0.04 + Math.random() * 0.09)
      g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 3)
    }
  })
  t.repeat.set(2, 2)
  t.anisotropy = 8
  propTexCache.set(key, t)
  return t
}

/**
 * Rock/mesa surface for the distant ridges: horizontal strata, erosion streaks and dust,
 * tinted with the track's own rock and haze colours so the mass belongs to the panorama.
 */
function ridgeTexture(rock: number, haze: number, hazeMix: number, repeat: number): THREE.CanvasTexture {
  const key = `${rock}|${haze}|${hazeMix}|${repeat}`
  const hit = ridgeTexCache.get(key)
  if (hit) return hit
  const rockC = new THREE.Color(rock)
  const hazeC = new THREE.Color(haze)
  const rgba = (c: THREE.Color, k: number, a: number) => {
    const s = c.clone().multiplyScalar(k).convertLinearToSRGB()
    return `rgba(${Math.round(s.r * 255)},${Math.round(s.g * 255)},${Math.round(s.b * 255)},${a})`
  }
  const t = canvasTexture(1024, 512, g => {
    g.fillStyle = rgba(rockC, 0.72, 1)
    g.fillRect(0, 0, 1024, 512)
    // sedimentary bands of ore, shale and packed dust
    for (let y = 0; y < 512; ) {
      const h = 4 + Math.random() * 22
      g.fillStyle = rgba(rockC, 0.4 + Math.random() * 0.6, 0.35 + Math.random() * 0.4)
      g.fillRect(0, y, 1024, h)
      if (Math.random() < 0.45) {
        g.fillStyle = rgba(rockC, 0.26, 0.5)
        g.fillRect(0, y + h - 1.5, 1024, 1.5)
      }
      y += h
    }
    // gullies running down the slope
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 1024
      g.strokeStyle = rgba(rockC, Math.random() < 0.5 ? 0.32 : 0.95, 0.1 + Math.random() * 0.16)
      g.lineWidth = 1 + Math.random() * 5
      g.beginPath()
      g.moveTo(x, Math.random() * 180)
      g.lineTo(x + (Math.random() - 0.5) * 34, 512)
      g.stroke()
    }
    for (let i = 0; i < 2400; i++) {
      g.fillStyle = rgba(rockC, Math.random() * 1.25, 0.05 + Math.random() * 0.1)
      g.fillRect(Math.random() * 1024, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 3)
    }
    // haze pools at the foot of the ridge so it dissolves into the horizon
    const foot = g.createLinearGradient(0, 512, 0, 290)
    foot.addColorStop(0, rgba(hazeC, 1, 0.5 + hazeMix * 0.32))
    foot.addColorStop(0.5, rgba(hazeC, 1, 0.2 + hazeMix * 0.16))
    foot.addColorStop(1, rgba(hazeC, 1, 0))
    g.fillStyle = foot
    g.fillRect(0, 290, 1024, 222)
    // crest kept in shadow, which is what makes the mass read as a silhouette
    const crest = g.createLinearGradient(0, 0, 0, 220)
    crest.addColorStop(0, 'rgba(0,0,0,0.34)')
    crest.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = crest
    g.fillRect(0, 0, 1024, 220)
  })
  t.repeat.set(repeat, 1)
  t.anisotropy = 8
  ridgeTexCache.set(key, t)
  return t
}

type Seg = { x: number; y: number; z: number; tx: number; tz: number; rx: number; rz: number; s: number }

function samples(p: Path, from = 0, to = p.length, step = 2): Seg[] {
  const out: Seg[] = []
  const n = Math.max(2, Math.ceil((to - from) / step))
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n
    const f = p.frameAt(s)
    out.push({ ...f, s })
  }
  return out
}

/** Flat ribbon between lateral offsets a..b; `keep(i)` drops individual quads. */
function ribbon(segs: Seg[], a: number, b: number, y: number, uScale: number, vScale: number, keep?: (seg: Seg, i: number) => boolean): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let i = 0; i < segs.length - 1; i++) {
    if (keep && !keep(segs[i], i)) continue
    const base = pos.length / 3
    for (const sg of [segs[i], segs[i + 1]]) {
      pos.push(sg.x + sg.rx * a, sg.y + y, sg.z + sg.rz * a, sg.x + sg.rx * b, sg.y + y, sg.z + sg.rz * b)
      uv.push(a * uScale, sg.s * vScale, b * uScale, sg.s * vScale)
    }
    // right lateral = (-tz, tx); with a<b the quad winds counter-clockwise from above.
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  // make sure normals point up (winding depends on handedness of the frame)
  const nrm = g.attributes.normal as THREE.BufferAttribute
  if (nrm.count && nrm.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]
    g.setIndex(idx)
    g.computeVertexNormals()
  }
  return g
}

/** Vertical wall strip at lateral `lat` from y0 (relative to the road) down to absolute `bottom`. */
function skirt(segs: Seg[], lat: number, top: number, bottom: number, keep?: (seg: Seg) => boolean): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let i = 0; i < segs.length - 1; i++) {
    if (keep && !keep(segs[i])) continue
    const base = pos.length / 3
    for (const sg of [segs[i], segs[i + 1]]) {
      const x = sg.x + sg.rx * lat
      const z = sg.z + sg.rz * lat
      pos.push(x, sg.y + top, z, x, bottom, z)
      uv.push(sg.s / 6, (sg.y + top - bottom) / 6, sg.s / 6, 0)
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, cast = false, receive = true) => {
  const o = new THREE.Mesh(g, m)
  o.castShadow = cast
  o.receiveShadow = receive
  return o
}

type CrusherView = { c: Crusher; hammer: THREE.Object3D; drop: number; lamps: THREE.MeshStandardMaterial }
type SmokeSource = { x: number; y: number; z: number; color: number; rate: number; size: number }

/** Atmosphere colour distant geometry fades into: the theme haze, sunk into shadow. */
const hazeOf = (fog: number) => new THREE.Color(fog).lerp(new THREE.Color(0x070509), 0.46).getHex()

const PANORAMAS: Record<string, string> = {
  poco7: 'assets/environments/sky/poco7-panorama.jpg',
  refinaria: 'assets/environments/sky/refinaria-panorama.jpg',
  fundicao: 'assets/environments/sky/fundicao-panorama.jpg',
  plataforma: 'assets/environments/sky/plataforma-panorama.jpg',
}
const panoramaLoader = new THREE.TextureLoader()
const panoramaTextures = new Map<string, THREE.Texture>()

/**
 * The concept panoramas are oblique/aerial views, so mapping them straight onto a sphere tilts the
 * city. Instead, crop a level horizon band, tile it three times (mirrored in the middle) so it wraps
 * 360° without a seam and grade it toward the track palette. Three tiles keep the band close to 1:1
 * screen pixels at the cylinder distance, so the skyline stays crisp instead of turning into a smear.
 */
function panoramaTexture(src: string, tint: number, warm: number): THREE.Texture {
  const key = `${src}|${tint}`
  const cached = panoramaTextures.get(key)
  if (cached) return cached
  const texture = panoramaLoader.load(src, loaded => {
    const image = loaded.image as HTMLImageElement
    const srcW = image.naturalWidth
    const bandTop = Math.round(image.naturalHeight * 0.27)
    const bandH = Math.round(image.naturalHeight * 0.33)
    const canvas = document.createElement('canvas')
    canvas.width = srcW * 3
    canvas.height = bandH
    const ctx = canvas.getContext('2d')!
    ctx.filter = 'saturate(.78) contrast(1.08) brightness(.98)'
    ctx.drawImage(image, 0, bandTop, srcW, bandH, 0, 0, srcW, bandH)
    // Mirrored middle tile hides the seam of a non-tileable concept image.
    ctx.save()
    ctx.translate(srcW * 2, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(image, 0, bandTop, srcW, bandH, 0, 0, srcW, bandH)
    ctx.restore()
    ctx.drawImage(image, 0, bandTop, srcW, bandH, srcW * 2, 0, srcW, bandH)
    ctx.filter = 'none'
    const color = new THREE.Color(tint)
    // Hue of the track over the image luminance: harmonises without flattening the skyline.
    ctx.globalCompositeOperation = 'color'
    ctx.globalAlpha = 0.62
    ctx.fillStyle = `#${color.getHexString()}`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = 0.24
    ctx.fillStyle = `#${color.getHexString()}`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = 0.08
    const warmColor = new THREE.Color(warm)
    ctx.fillStyle = `#${warmColor.getHexString()}`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    // Soft haze at the very bottom blends the band into the ground plane.
    const fade = ctx.createLinearGradient(0, canvas.height * 0.78, 0, canvas.height)
    fade.addColorStop(0, 'rgba(0,0,0,0)')
    fade.addColorStop(1, 'rgba(0,0,0,0.7)')
    ctx.fillStyle = fade
    ctx.fillRect(0, canvas.height * 0.78, canvas.width, canvas.height * 0.22)
    // Feather the top edge into the theme haze so the band melts into the sky dome.
    const topFade = ctx.createLinearGradient(0, 0, 0, canvas.height * 0.46)
    topFade.addColorStop(0, 'rgba(0,0,0,1)')
    topFade.addColorStop(0.28, 'rgba(0,0,0,0.86)')
    topFade.addColorStop(0.52, 'rgba(0,0,0,0.6)')
    topFade.addColorStop(0.74, 'rgba(0,0,0,0.32)')
    topFade.addColorStop(0.9, 'rgba(0,0,0,0.1)')
    topFade.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalCompositeOperation = 'destination-out'
    ctx.globalAlpha = 1
    ctx.fillStyle = topFade
    ctx.fillRect(0, 0, canvas.width, canvas.height * 0.46)
    loaded.image = canvas as unknown as HTMLImageElement
    loaded.colorSpace = THREE.SRGBColorSpace
    loaded.anisotropy = 8
    loaded.needsUpdate = true
  }, undefined, error => console.warn(`Panorama ${src} failed to load`, error))
  texture.wrapS = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  panoramaTextures.set(key, texture)
  return texture
}

const domeTextures = new Map<string, THREE.CanvasTexture>()
const domeHex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

/**
 * Full sky dome. The panorama's own sky band is stretched over the upper hemisphere so the sky has
 * real cloud/smog texture, then the track gradient is laid over it and the horizon fades into the
 * theme haze. The detailed city strip stays on its own cylinder, dissolving into this dome.
 */
function skyDomeTexture(id: string, sky: [number, number], fog: number, panoSrc?: string): THREE.CanvasTexture {
  const key = `${id}|${sky[0]}|${sky[1]}|${fog}`
  const cached = domeTextures.get(key)
  if (cached) return cached
  const W = 2048
  const H = 1024
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const paint = (clouds?: HTMLImageElement): void => {
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, W, H)
    const grad = ctx.createLinearGradient(0, 0, 0, H * 0.55)
    grad.addColorStop(0, domeHex(sky[0]))
    grad.addColorStop(0.34, domeHex(sky[0]))
    grad.addColorStop(0.52, domeHex(sky[1]))
    grad.addColorStop(0.74, domeHex(fog))
    grad.addColorStop(1, domeHex(fog))
    if (clouds) {
      // Panorama sky stretched over the dome, tiled twice to wrap 360°.
      const srcH = Math.round(clouds.naturalHeight * 0.42)
      const dw = W / 2
      ctx.filter = 'contrast(1.1) saturate(0.92)'
      for (let i = 0; i < 2; i++) ctx.drawImage(clouds, 0, 0, clouds.naturalWidth, srcH, i * dw, 0, dw, H * 0.64)
      ctx.filter = 'none'
      // Theme gradient over the texture: keeps the clouds but pulls them into the track palette.
      ctx.globalAlpha = 0.62
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, W, H * 0.55)
      ctx.globalAlpha = 1
    } else {
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, W, H * 0.55)
    }
    ctx.fillStyle = domeHex(fog)
    ctx.fillRect(0, H * 0.55 - 1, W, H * 0.45 + 1)
    // Soft haze lift right above the horizon so the city strip melts into the sky.
    const lift = ctx.createLinearGradient(0, H * 0.30, 0, H * 0.56)
    lift.addColorStop(0, 'rgba(0,0,0,0)')
    lift.addColorStop(1, domeHex(fog))
    ctx.globalAlpha = 0.85
    ctx.fillStyle = lift
    ctx.fillRect(0, H * 0.30, W, H * 0.26)
    ctx.globalAlpha = 1
  }
  paint()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  if (panoSrc) {
    const img = new Image()
    img.onload = () => {
      paint(img)
      tex.needsUpdate = true
    }
    img.onerror = () => undefined
    img.src = panoSrc
  }
  domeTextures.set(key, tex)
  return tex
}

export class World {
  readonly group = new THREE.Group()
  readonly track: Track
  readonly def: TrackDef
  readonly sun: THREE.DirectionalLight
  readonly hemi: THREE.HemisphereLight
  readonly smoke: SmokeSource[] = []
  private crushers: CrusherView[] = []
  private barrels: { b: Barrel; o: THREE.Object3D }[] = []
  private pickups: { p: Pickup; o: THREE.Object3D; base: number }[] = []
  private puddles: { p: Puddle; m: THREE.MeshStandardMaterial }[] = []
  private startLamps: THREE.MeshStandardMaterial[] = []
  private glowMats: THREE.MeshStandardMaterial[] = []
  private rng: () => number
  private boxes: { x: number; z: number; r: number }[] = []

  constructor(private readonly lib: Library, sim: RaceSim, quality: 'low' | 'medium' | 'high') {
    this.track = sim.track
    this.def = sim.track.def
    this.rng = mulberry32(this.def.id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0)
    const th = this.def.theme
    this.hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2] * 1.6)
    this.sun = new THREE.DirectionalLight(th.sun, th.sunIntensity)
    this.sun.position.set(120, 180, 60)
    this.sun.castShadow = quality !== 'low'
    const sc = this.sun.shadow.camera
    sc.left = sc.bottom = -60
    sc.right = sc.top = 60
    sc.near = 10
    sc.far = 420
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.04
    this.group.add(this.hemi, this.sun, this.sun.target)
    this.buildSky()
    this.buildGround()
    this.track.paths.forEach(p => this.buildPath(p))
    this.buildTunnels()
    this.buildRamps()
    this.buildStart()
    this.buildCrushers(sim.crushers)
    this.buildPuddles(sim.puddles)
    this.buildBarrels(sim.barrels)
    this.buildPickups(sim.pickups)
    this.buildShip()
    this.buildProps(quality)
  }

  /** Scene background, fog and sky dome. */
  applyEnvironment(scene: THREE.Scene): void {
    const th = this.def.theme
    const haze = hazeOf(th.fog)
    scene.background = new THREE.Color(haze)
    // Slightly thinner than the theme value so far geometry keeps its texture instead of
    // dissolving into a flat silhouette.
    scene.fog = new THREE.FogExp2(haze, th.fogDensity * 0.68)
  }

  /**
   * Tiled building facade: panel seams, window rows with a few lit cells and vertical grime.
   * Shared by every skyline/tower mesh so detail reads at distance without extra draw calls.
   */
  private facadeCache?: THREE.CanvasTexture
  private facadeTexture(): THREE.CanvasTexture {
    if (this.facadeCache) return this.facadeCache
    const size = 256
    const c = document.createElement('canvas')
    c.width = c.height = size
    const g = c.getContext('2d')!
    g.fillStyle = '#332e42'
    g.fillRect(0, 0, size, size)
    for (let i = 0; i < 40; i++) {
      const shade = 26 + Math.floor(this.rng() * 26)
      g.fillStyle = `rgb(${shade + 8},${shade + 2},${shade + 16})`
      g.fillRect(this.rng() * size, this.rng() * size, 18 + this.rng() * 46, 10 + this.rng() * 30)
    }
    // Window grid: 6 columns x 8 rows with deep reveals, a few cells lit warm.
    for (let y = 0; y < 8; y++) {
      // floor slab: a light band that keeps the facade legible from far away
      g.fillStyle = 'rgba(150,140,168,0.16)'
      g.fillRect(0, 6 + y * 31, size, 3)
      for (let x = 0; x < 6; x++) {
        const lit = this.rng() < 0.2
        g.fillStyle = 'rgba(8,8,14,0.8)'
        g.fillRect(8 + x * 41, 12 + y * 31, 26, 19)
        g.fillStyle = lit ? `rgba(255,${180 + Math.floor(this.rng() * 60)},130,0.85)` : 'rgba(46,44,62,0.9)'
        g.fillRect(10 + x * 41, 14 + y * 31, 22, 15)
        g.fillStyle = 'rgba(10,10,16,0.7)'
        g.fillRect(20 + x * 41, 14 + y * 31, 2, 15)
      }
    }
    // Structural seams and streaks.
    g.strokeStyle = 'rgba(8,8,14,0.75)'
    g.lineWidth = 2
    for (let x = 0; x <= size; x += 64) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, size); g.stroke()
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(6,6,12,${0.12 + this.rng() * 0.2})`
      g.fillRect(this.rng() * size, this.rng() * size, 1 + this.rng() * 3, 12 + this.rng() * 60)
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(3, 5)
    this.facadeCache = t
    return t
  }

  private buildSky(): void {
    const th = this.def.theme
    // Variant layouts inherit the sky, panorama and skyline of their track family.
    const family = panoramaIdOf(this.def)
    const panoPath = PANORAMAS[family]
    const geo = new THREE.SphereGeometry(1600, 48, 24)
    const mat = new THREE.MeshBasicMaterial({
      map: skyDomeTexture(family, th.sky, hazeOf(th.fog), panoPath),
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    })
    const sky = new THREE.Mesh(geo, mat)
    sky.renderOrder = -10
    sky.frustumCulled = false
    sky.name = 'sky'
    this.group.add(sky)
    // distant ridge silhouettes
    const R = this.def.radius * 4.5
    const far = this.mesaRing(R * 1.07, 190, th.mountains, th.fog, 0.85, 2, 3)
    far.renderOrder = -8.6
    this.group.add(far)
    this.group.add(this.mesaRing(R, 120, th.mountains, th.fog, 0.4, 1, 4))

    if (panoPath) {
      const radius = Math.min(2600, this.def.radius * 11)
      // Height derived from the band aspect so the skyline keeps its proportions on screen.
      const height = radius * 0.34
      const backdrop = mesh(
        new THREE.CylinderGeometry(radius, radius, height, 96, 1, true),
        new THREE.MeshBasicMaterial({ map: panoramaTexture(panoPath, th.fog, th.sun), side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, transparent: true }),
        false,
        false,
      )
      backdrop.position.y = this.track.groundY + height * 0.44
      backdrop.renderOrder = -9
      backdrop.frustumCulled = false
      backdrop.name = `panorama-${family}`
      this.group.add(backdrop)
    }
    if (family === 'poco7' || family === 'plataforma') {
      const count = 96
      const skylineGeo = new THREE.BoxGeometry(1, 1, 1)
      const palette = family === 'poco7' ? [0x3a3348, 0x2c3044, 0x453a52] : [0x33374e, 0x2b3145, 0x3e3a55]
      const skylineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: this.facadeTexture(), roughness: 0.94, metalness: 0.12 })
      const skyline = new THREE.InstancedMesh(skylineGeo, skylineMat, count)
      const dummy = new THREE.Object3D()
      const radius = this.def.radius * 4.2
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2
        const r = radius * (0.86 + this.rng() * 0.24)
        const h = 34 + this.rng() * 96
        dummy.position.set(Math.cos(a) * r, this.track.groundY + h / 2, Math.sin(a) * r)
        dummy.scale.set(14 + this.rng() * 26, h, 14 + this.rng() * 26)
        dummy.rotation.y = this.rng() * Math.PI
        dummy.updateMatrix()
        skyline.setMatrixAt(i, dummy.matrix)
        skyline.setColorAt(i, new THREE.Color(palette[i % palette.length]).multiplyScalar(0.85 + this.rng() * 0.25))
      }
      skyline.instanceMatrix.needsUpdate = true
      if (skyline.instanceColor) skyline.instanceColor.needsUpdate = true
      skyline.castShadow = skyline.receiveShadow = false
      skyline.frustumCulled = false
      this.group.add(skyline)
    }
  }

  /**
   * A ring of distant mesas: stepped crests so the skyline reads as plateaus rather than a
   * smooth wall, textured with the track's rock and haze colours and kept in shadow.
   */
  private mesaRing(radius: number, height: number, rock: number, haze: number, hazeMix: number, seed: number, repeat: number): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 224, 8, true)
    const pos = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const a = Math.atan2(z, x)
      const t = y + 0.5
      const raw = 0.66 + 0.2 * Math.sin(a * 3 + seed) + 0.11 * Math.sin(a * 7 + seed * 2.3) + 0.05 * Math.sin(a * 19 + seed * 4.1)
      // quantise the crest into terraces: flat tops and steep flanks, like eroded mesas
      const stepped = Math.round(raw * 7) / 7
      const h = raw * 0.4 + stepped * 0.6
      const rad = 1 + 0.05 * Math.sin(a * 9 + seed) + 0.02 * Math.sin(a * 31 + seed * 1.7)
      pos.setXYZ(i, x * rad, t * height * h, z * rad)
    }
    geo.computeVertexNormals()
    const mat = new THREE.MeshBasicMaterial({
      map: ridgeTexture(rock, haze, hazeMix, repeat),
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
      toneMapped: false,
    })
    const m = new THREE.Mesh(geo, mat)
    m.scale.set(radius, 1, radius)
    m.position.y = this.track.groundY - 8
    m.renderOrder = -8
    m.frustumCulled = false
    m.name = 'ridge'
    return m
  }

  private buildGround(): void {
    const th = this.def.theme
    const size = this.def.radius * 10
    const g = new THREE.PlaneGeometry(size, size, 1, 1)
    g.rotateX(-Math.PI / 2)
    const mat = this.lib.material(th.ground, { color: th.groundTint, repeat: [size / 14, size / 14] })
    const ground = mesh(g, mat)
    ground.position.y = this.track.groundY
    this.group.add(ground)
  }

  private barrierMat(): THREE.MeshStandardMaterial {
    const th = this.def.theme
    const base = th.barrier === 'concrete' ? 0x7d766b : 0x6d6058
    const color = new THREE.Color(base).lerp(new THREE.Color(th.mountains), 0.3).getHex()
    return this.lib.material(th.barrier, { color, metalness: th.barrier === 'concrete' ? 0 : 0.4, roughness: 0.9 })
  }

  private buildPath(p: Path): void {
    const segs = samples(p, 0, p.length, 2)
    const hw = p.hw
    const road = this.lib.material('asphalt', { color: 0xc8c0b6, roughness: 0.95 })
    if (p.index > 0) {
      road.polygonOffset = true
      road.polygonOffsetFactor = -1
      road.polygonOffsetUnits = -2
    }
    this.group.add(mesh(ribbon(segs, -hw - 0.4, hw + 0.4, p.index > 0 ? 0.015 : 0, 1 / 7, 1 / 7), road))
    // Hazard-striped curbs, dropped where another corridor overlaps (junction mouths stay open).
    const open = (side: number) => (sg: Seg) => {
      const lat = side * (hw + 0.4)
      return !this.track.coveredByOther(sg.x + sg.rx * lat, sg.z + sg.rz * lat, p.index, -1.2)
    }
    const curbMat = new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
    for (const side of [-1, 1]) {
      const keep = open(side)
      const a = side < 0 ? -hw - 0.4 : hw - 0.6
      const b = side < 0 ? -hw + 0.6 : hw + 0.4
      const g = ribbon(segs, a, b, 0.03, 1, 1 / 4, sg => keep(sg))
      // stripe texture runs along the road
      const uvA = g.attributes.uv as THREE.BufferAttribute
      for (let i = 0; i < uvA.count; i++) uvA.setXY(i, uvA.getY(i), i % 2)
      this.group.add(mesh(g, curbMat))
    }
    // Barrier blocks along each edge (instanced).
    const bMat = this.barrierMat()
    const blocks: THREE.Matrix4[] = []
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    for (const side of [-1, 1]) {
      const keep = open(side)
      for (let i = 0; i < segs.length - 1; i += 2) {
        const sg = segs[i]
        if (!keep(sg)) continue
        const lat = side * (hw + 0.9)
        q.setFromAxisAngle(up, Math.atan2(sg.tx, sg.tz))
        blocks.push(new THREE.Matrix4().compose(new THREE.Vector3(sg.x + sg.rx * lat, sg.y + 0.55, sg.z + sg.rz * lat), q, new THREE.Vector3(1, 1, 1)))
      }
    }
    const bg = new THREE.BoxGeometry(0.9, 1.1, 4.1)
    const inst = new THREE.InstancedMesh(bg, bMat, blocks.length)
    blocks.forEach((m, i) => inst.setMatrixAt(i, m))
    inst.castShadow = true
    inst.receiveShadow = true
    this.group.add(inst)
    // Retaining walls from the road edge down to the ground so raised sections look solid.
    const wallMat = this.lib.material('concrete', {
      color: new THREE.Color(0x6f6a60).lerp(new THREE.Color(this.def.theme.mountains), 0.34).getHex(),
      side: THREE.DoubleSide,
    })
    for (const side of [-1, 1]) this.group.add(mesh(skirt(segs, side * (hw + 0.4), 0, this.track.groundY - 1), wallMat))
    // Lamps every ~45 m along the outside of the main loop.
    for (const sg of segs) this.boxes.push({ x: sg.x, z: sg.z, r: hw + 2 })
  }

  private buildTunnels(): void {
    const main = this.track.main
    const mat = this.lib.material('concrete', { color: 0x77726a, side: THREE.DoubleSide, repeat: [1, 1] })
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xffe7b0, emissive: 0xffd890, emissiveIntensity: 1.3 })
    this.glowMats.push(lightMat)
    /**
     * A shortcut that rejoins the main line inside a tunnel would otherwise end against the shell
     * and spit cars into concrete. Open a breach on the side the branch arrives from, so the
     * detour merges through a hole in the wall instead of through solid geometry.
     */
    const R = main.hw + 1.6
    /**
     * The breach must sit where the shortcut actually crosses the shell radius, not where it merges:
     * between those points the branch still runs outside the wall, so a hole cut at the merge ends up
     * behind the road. Walk back from the merge to the first sample outside the shell and use that
     * crossing; the portal is then aligned to the shortcut heading there.
     */
    const breaches: { s: number; side: number; half: number; portal: { x: number; y: number; z: number; rx: number; rz: number; tx: number; tz: number; hw: number } }[] = []
    this.def.branches.forEach((b, bi) => {
      const branch = this.track.paths[bi + 1]
      if (!branch) return
      const mergeS = b.to * main.length
      // Restrict the main-line search to the junction neighbourhood: the layout folds back on itself
      // and a global nearest lookup happily matches a distant stretch of the same loop.
      const lo = Math.max(0, mergeS - 150)
      const hi = Math.min(main.length, mergeS + 6)
      const nearestIn = (x: number, z: number): { d: number; s: number } => {
        let best = { d: Infinity, s: lo }
        for (let s = lo; s <= hi; s += 2) {
          const f = main.frameAt(s)
          const d = Math.hypot(x - f.x, z - f.z)
          if (d < best.d) best = { d, s }
        }
        return best
      }
      let cross = -1
      for (let s = branch.length - 1; s > Math.max(2, branch.length - 160); s -= 2) {
        const f = branch.frameAt(s)
        if (nearestIn(f.x, f.z).d > R + 0.6) {
          cross = s + 1
          break
        }
      }
      if (cross < 0 || cross > branch.length - 1) return
      const cf = branch.frameAt(cross)
      const near = nearestIn(cf.x, cf.z)
      const inside = this.def.tunnels.some(([a, c]) => near.s > a * main.length + 6 && near.s < c * main.length - 6)
      if (!inside) return
      const mf = main.frameAt(near.s)
      breaches.push({
        s: near.s,
        side: (cf.x - mf.x) * mf.rx + (cf.z - mf.z) * mf.rz >= 0 ? 1 : -1,
        half: branch.hw + 5,
        portal: { x: cf.x, y: cf.y, z: cf.z, rx: cf.rx, rz: cf.rz, tx: cf.tx, tz: cf.tz, hw: branch.hw },
      })
    })
    for (const [a, b] of this.def.tunnels) {
      const segs = samples(main, a * main.length, b * main.length, 2)
      const H = 8
      const K = 12
      const pos: number[] = []
      const uv: number[] = []
      const idx: number[] = []
      segs.forEach((sg, i) => {
        for (let k = 0; k <= K; k++) {
          const ang = (k / K) * Math.PI
          const lat = Math.cos(ang) * R
          pos.push(sg.x + sg.rx * lat, sg.y + Math.sin(ang) * H, sg.z + sg.rz * lat)
          uv.push(k / 2, sg.s / 6)
          if (i > 0 && k > 0) {
            const c = i * (K + 1) + k
            const p0 = c - (K + 1)
            const open = breaches.some(br => Math.abs(sg.s - br.s) < br.half && (br.side > 0 ? k <= 4 : k >= K - 4))
            if (!open) idx.push(p0 - 1, p0, c - 1, p0, c, c - 1)
          }
        }
      })
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      g.setIndex(idx)
      g.computeVertexNormals()
      const t = mesh(g, mat, true)
      this.group.add(t)
      // ceiling light strips + portal frames
      const lg = new THREE.BoxGeometry(0.5, 0.15, 2.4)
      const n = Math.floor(segs.length / 4)
      const lights = new THREE.InstancedMesh(lg, lightMat, n)
      const q = new THREE.Quaternion()
      for (let i = 0; i < n; i++) {
        const sg = segs[i * 4 + 2] ?? segs[segs.length - 1]
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(sg.tx, sg.tz))
        lights.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(sg.x, sg.y + H - 0.2, sg.z), q, new THREE.Vector3(1, 1, 1)))
      }
      this.group.add(lights)
      for (const sg of [segs[0], segs[segs.length - 1]]) {
        const frame = new THREE.Group()
        const pm = this.lib.material('rust', { color: 0x8a6a50, metalness: 0.4 })
        const top = mesh(new THREE.BoxGeometry(R * 2 + 3, 2.2, 1.6), pm, true)
        top.position.y = H + 0.6
        frame.add(top)
        const sign = mesh(new THREE.PlaneGeometry(R * 1.6, 1.1), new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8 }))
        sign.position.set(0, H - 0.3, 0.82)
        frame.add(sign)
        const sign2 = sign.clone()
        sign2.position.z = -0.82
        sign2.rotation.y = Math.PI
        frame.add(sign2)
        for (const s of [-1, 1]) {
          const leg = mesh(new THREE.BoxGeometry(1.6, H + 2, 1.6), pm, true)
          leg.position.set(s * (R + 0.6), (H + 2) / 2 - 1, 0)
          frame.add(leg)
        }
        frame.position.set(sg.x, sg.y, sg.z)
        frame.rotation.y = Math.atan2(sg.tx, sg.tz)
        // frame local +x must match road right (-tz, tx) → rotate so local x = right: heading convention gives right = (-cos h, sin h)… use explicit basis
        // right × up = -tangent, so local +z must be -tangent for a proper (non-reflected) basis.
        frame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(sg.rx, 0, sg.rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-sg.tx, 0, -sg.tz)))
        this.group.add(frame)
      }
    }
    // Portal at each breach, built like the tunnel mouths but aligned to the shortcut heading.
    if (breaches.length) {
      const pm = new THREE.MeshStandardMaterial({ color: 0xa8815e, metalness: 0.25, roughness: 0.7, emissive: 0x1c1108, emissiveIntensity: 1 })
      const signMat = new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8 })
      for (const br of breaches) {
        const p = br.portal
        const halfW = p.hw + 1.4
        const beamH = 7.1
        const frame = new THREE.Group()
        const top = mesh(new THREE.BoxGeometry(halfW * 2 + 2.4, 1.5, 1.3), pm, true)
        top.position.y = beamH
        frame.add(top)
        const sign = mesh(new THREE.PlaneGeometry(halfW * 1.7, 0.95), signMat)
        sign.position.set(0, beamH - 1.15, 0.68)
        frame.add(sign)
        const sign2 = sign.clone()
        sign2.position.z = -0.68
        sign2.rotation.y = Math.PI
        frame.add(sign2)
        for (const sx of [-1, 1]) {
          const leg = mesh(new THREE.BoxGeometry(1.25, beamH + 1, 1.25), pm, true)
          leg.position.set(sx * halfW, (beamH + 1) / 2 - 0.5, 0)
          frame.add(leg)
        }
        frame.position.set(p.x, p.y, p.z)
        frame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
          new THREE.Vector3(p.rx, 0, p.rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.tx, 0, -p.tz),
        ))
        this.group.add(frame)
      }
    }
  }
  private buildRamps(): void {
    const mat = this.lib.material('plate', { color: 0xb0a898, metalness: 0.6, roughness: 0.55 })
    const side = this.lib.material('rust', { color: 0x7a5a44 })
    for (const p of this.track.paths) {
      for (const r of p.ramps) {
        const segs = samples(p, r.s0, r.s1, 1)
        const top: number[] = []
        const uv: number[] = []
        const idx: number[] = []
        const sides: number[] = []
        const sidx: number[] = []
        segs.forEach((sg, i) => {
          const h = p.rampHeight(Math.min(r.s1 - 1e-3, sg.s), (r.lat0 + r.lat1) / 2) + 0.02
          for (const lat of [r.lat0, r.lat1]) {
            top.push(sg.x + sg.rx * lat, sg.y + h, sg.z + sg.rz * lat)
            uv.push(lat / 3, (sg.s - r.s0) / 3)
            sides.push(sg.x + sg.rx * lat, sg.y + h, sg.z + sg.rz * lat, sg.x + sg.rx * lat, sg.y, sg.z + sg.rz * lat)
          }
          if (i > 0) {
            const b = i * 2
            idx.push(b - 2, b - 1, b, b - 1, b + 1, b)
            const sb = i * 4
            sidx.push(sb - 4, sb - 3, sb, sb - 3, sb + 1, sb, sb - 2, sb + 2, sb - 1, sb - 1, sb + 2, sb + 3)
          }
        })
        // rear face
        const last = segs[segs.length - 1]
        const sb = sides.length / 3
        const h = r.h
        for (const lat of [r.lat0, r.lat1]) sides.push(last.x + last.rx * lat, last.y + h, last.z + last.rz * lat, last.x + last.rx * lat, last.y - 0.2, last.z + last.rz * lat)
        sidx.push(sb, sb + 1, sb + 2, sb + 1, sb + 3, sb + 2)
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(top, 3))
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
        g.setIndex(idx)
        g.computeVertexNormals()
        const tm = mesh(g, mat, true)
        tm.material.side = THREE.DoubleSide
        this.group.add(tm)
        const sg = new THREE.BufferGeometry()
        sg.setAttribute('position', new THREE.Float32BufferAttribute(sides, 3))
        sg.setAttribute('uv', new THREE.Float32BufferAttribute(sides.map((_, i) => (i % 3) * 0.1), 2).clone())
        sg.setIndex(sidx)
        sg.computeVertexNormals()
        const sm = mesh(sg, side)
        sm.material.side = THREE.DoubleSide
        this.group.add(sm)
        // warning chevrons before the ramp
        const f = p.frameAt(r.s0 - 0.6)
        const chev = mesh(new THREE.PlaneGeometry(r.lat1 - r.lat0, 1.2), new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }))
        chev.rotation.x = -Math.PI / 2
        const holder = new THREE.Group()
        holder.add(chev)
        const mid = (r.lat0 + r.lat1) / 2
        holder.position.set(f.x + f.rx * mid, f.y + 0.04, f.z + f.rz * mid)
        holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(f.rx, 0, f.rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.tx, 0, f.tz)))
        this.group.add(holder)
      }
    }
  }

  private basis(f: { tx: number; tz: number; rx: number; rz: number }): THREE.Quaternion {
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(f.rx, 0, f.rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.tx, 0, f.tz)))
  }

  private buildStart(): void {
    const main = this.track.main
    const f = main.frameAt(0)
    const hw = main.hw
    const g = new THREE.Group()
    g.position.set(f.x, f.y, f.z)
    g.quaternion.copy(this.basis(f))
    const steel = this.lib.material('metal', { color: 0x6a6a6a, metalness: 0.6, roughness: 0.6 })
    for (const s of [-1, 1]) {
      const leg = mesh(new THREE.BoxGeometry(1.2, 9, 1.2), steel, true)
      leg.position.set(s * (hw + 2), 4.5, 0)
      g.add(leg)
    }
    const beam = mesh(new THREE.BoxGeometry(hw * 2 + 5.2, 1.6, 1.4), steel, true)
    beam.position.y = 8.6
    g.add(beam)
    const banner = mesh(new THREE.PlaneGeometry(hw * 2, 1.1), new THREE.MeshStandardMaterial({ map: checker(), roughness: 0.8 }))
    banner.position.set(0, 7.3, -0.72)
    banner.rotation.y = Math.PI
    g.add(banner)
    for (let i = 0; i < 5; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff2a10, emissiveIntensity: 0, roughness: 0.5 })
      this.startLamps.push(m)
      const lamp = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), m)
      lamp.rotation.x = Math.PI / 2
      lamp.position.set((i - 2) * 1.4, 8.6, -0.8)
      g.add(lamp)
    }
    const line = mesh(new THREE.PlaneGeometry(hw * 2, 1.6), new THREE.MeshStandardMaterial({ map: checker(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }))
    line.rotation.x = -Math.PI / 2
    line.position.y = 0.03
    g.add(line)
    this.group.add(g)
  }

  /** Start lights: `lit` red lamps (0..5); `green` switches all to green. */
  setStartLights(lit: number, green: boolean): void {
    this.startLamps.forEach((m, i) => {
      if (green) {
        m.emissive.setHex(0x30ff60)
        m.emissiveIntensity = 2
      } else {
        m.emissive.setHex(0xff2a10)
        m.emissiveIntensity = i < lit ? 2.2 : 0
      }
    })
  }

  private buildCrushers(list: Crusher[]): void {
    const src = this.lib.models.get('crusher')
    for (const c of list) {
      const root = new THREE.Group()
      const at = c.at
      root.position.set(at.x, at.y, at.z)
      root.rotation.y = Math.atan2(-at.tz, at.tx)
      const lamps = new THREE.MeshStandardMaterial({ color: 0x300a04, emissive: 0xff3010, emissiveIntensity: 0, roughness: 0.4 })
      let hammer: THREE.Object3D
      let drop = 9
      if (src) {
        const S = 28
        const { frame, ham } = splitCrusher(src)
        frame.scale.setScalar(S)
        ham.scale.setScalar(S)
        frame.position.y = 0.49 * S
        const holder = new THREE.Group()
        holder.position.y = 0.49 * S
        holder.add(ham)
        root.add(frame)
        root.add(holder)
        hammer = holder
        const hb = new THREE.Box3().setFromObject(ham)
        drop = Math.max(2, -0.13 * S + 0.49 * S - 0.2)
        if (Number.isFinite(hb.min.y)) drop = Math.max(2, hb.min.y + 0.49 * S - 0.25)
      } else {
        const steel = this.lib.material('rust', { color: 0x8a6040, metalness: 0.5 })
        for (const s of [-1, 1]) {
          const leg = mesh(new THREE.BoxGeometry(2.2, 14, 2.2), steel, true)
          leg.position.set(0, 7, s * 10)
          root.add(leg)
        }
        const top = mesh(new THREE.BoxGeometry(3, 2, 22), steel, true)
        top.position.y = 14
        root.add(top)
        const h = mesh(new THREE.BoxGeometry(CRUSHER_HALF_ALONG * 2, 3, 13), this.lib.material('plate', { color: 0x999999, metalness: 0.7 }), true)
        hammer = new THREE.Group()
        h.position.y = 1.5
        hammer.add(h)
        hammer.position.y = 0
        root.add(hammer)
        hammer.position.y = 9
        drop = 9
      }
      hammer.userData.base = hammer.position.y
      // warning beacons on both legs
      for (const s of [-1, 1]) {
        const b = mesh(new THREE.SphereGeometry(0.55, 12, 8), lamps)
        b.position.set(0, 3.2, s * 9.2)
        root.add(b)
      }
      // stripes on the road under the hammer
      const pad = mesh(new THREE.PlaneGeometry(CRUSHER_HALF_ALONG * 2, this.track.main.hw * 2), new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, transparent: true, opacity: 0.85 }))
      pad.rotation.x = -Math.PI / 2
      pad.position.y = 0.035
      root.add(pad)
      this.group.add(root)
      this.crushers.push({ c, hammer, drop, lamps })
    }
  }

  private buildPuddles(list: Puddle[]): void {
    for (const p of list) {
      const m = new THREE.MeshStandardMaterial({ color: 0x2e5a12, emissive: 0x58c21a, emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
      const g = new THREE.CircleGeometry(p.r, 28)
      const pos = g.attributes.position as THREE.BufferAttribute
      for (let i = 1; i < pos.count; i++) {
        const a = Math.atan2(pos.getY(i), pos.getX(i))
        const k = 1 + 0.12 * Math.sin(a * 3 + p.r) + 0.08 * Math.sin(a * 7)
        pos.setXY(i, pos.getX(i) * k, pos.getY(i) * k)
      }
      g.rotateX(-Math.PI / 2)
      const o = mesh(g, m)
      o.position.set(p.at.x, p.at.y + 0.05, p.at.z)
      this.group.add(o)
      this.puddles.push({ p, m })
      this.smoke.push({ x: p.at.x, y: p.at.y, z: p.at.z, color: 0x6aa040, rate: 1.2, size: 2.4 })
    }
  }

  private place(name: ModelName, height: number | null, scale: number | null): THREE.Object3D | null {
    const src = this.lib.models.get(name)
    if (!src) return null
    const o = src.clone(true)
    if (height !== null || scale !== null) {
      const b = new THREE.Box3().setFromObject(src)
      const s = scale ?? height! / Math.max(1e-3, b.max.y - b.min.y)
      o.scale.setScalar(s)
      o.position.y = -b.min.y * s
    }
    const w = new THREE.Group()
    w.name = `prop-${name}`
    w.add(o)
    return w
  }

  private buildBarrels(list: Barrel[]): void {
    for (const b of list) {
      const o = this.place('toxicBarrel', 1.35, null) ?? mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.3, 12), new THREE.MeshStandardMaterial({ color: 0xb8a020 }), true)
      o.position.set(b.x, b.y, b.z)
      o.rotation.y = this.rng() * Math.PI * 2
      this.group.add(o)
      this.barrels.push({ b, o })
    }
  }

  private buildPickups(list: Pickup[]): void {
    const mats = {
      repair: new THREE.MeshStandardMaterial({ color: 0x2a6a3a, emissive: 0x3aff6a, emissiveIntensity: 0.65, roughness: 0.5 }),
      nitro: new THREE.MeshStandardMaterial({ color: 0x1a4a6a, emissive: 0x3ac8ff, emissiveIntensity: 0.75, roughness: 0.4, metalness: 0.3 }),
      scrap: new THREE.MeshStandardMaterial({ color: 0x8a6a20, emissive: 0xffb020, emissiveIntensity: 0.45, roughness: 0.45, metalness: 0.8 }),
    }
    this.glowMats.push(...Object.values(mats))
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })
    for (const p of list) {
      const g = new THREE.Group()
      const k = p.def.type
      const m = mats[k]
      if (k === 'repair') {
        g.add(mesh(new THREE.BoxGeometry(1.4, 0.45, 0.45), m, true))
        g.add(mesh(new THREE.BoxGeometry(0.45, 1.4, 0.45), m, true))
      } else if (k === 'nitro') {
        const c = mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.3, 14), m, true)
        g.add(c)
        const cap = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10), m)
        cap.position.y = 0.8
        g.add(cap)
      } else {
        g.add(mesh(new THREE.TorusGeometry(0.55, 0.2, 6, 10), m, true))
      }
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 24), ringMat.clone())
      ;(ring.material as THREE.MeshBasicMaterial).color.setHex((m.emissive as THREE.Color).getHex())
      ring.rotation.x = -Math.PI / 2
      ring.position.y = -1.3
      const holder = new THREE.Group()
      holder.add(g)
      holder.add(ring)
      const base = p.at.y + 1.4
      holder.position.set(p.at.x, base, p.at.z)
      this.group.add(holder)
      this.pickups.push({ p, o: holder, base })
    }
  }

  private buildShip(): void {
    const ship = this.place('ship', null, 46)
    const glow = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x46c8ff, emissiveIntensity: 1.4 })
    this.glowMats.push(glow)
    if (this.def.props === 'launch') {
      const y = this.track.groundY
      const padR = 34
      const pad = mesh(new THREE.CylinderGeometry(padR, padR + 2, 1.2, 40), this.lib.material('concrete', { color: 0x9a9a9a, repeat: [4, 4] }))
      pad.position.set(0, y + 0.6, 0)
      this.group.add(pad)
      const ring = mesh(new THREE.RingGeometry(padR - 3, padR - 1.5, 48), new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8 }))
      ring.rotation.x = -Math.PI / 2
      ring.position.set(0, y + 1.22, 0)
      this.group.add(ring)
      if (ship) {
        ship.position.set(0, y + 1.2, 0)
        ship.rotation.y = 0.6
        this.group.add(ship)
      }
      this.boxes.push({ x: 0, z: 0, r: padR + 4 })
      for (let i = 0; i < 4; i++) this.smoke.push({ x: Math.cos(i * 1.57) * 18, y: y + 2, z: Math.sin(i * 1.57) * 18, color: 0x8a90a0, rate: 2, size: 5 })
      return
    }
    // Elsewhere the ship hovers far out past the start line, the goal always on the horizon.
    const f = this.track.main.frameAt(this.track.length * 0.97)
    const out = Math.sign(f.x * f.rx + f.z * f.rz) || 1
    const d = this.def.radius * 0.9
    if (ship) {
      ship.position.set(f.x + f.rx * out * d, this.track.maxY + 38, f.z + f.rz * out * d)
      ship.rotation.y = Math.atan2(f.tx, f.tz) - Math.PI / 2
      this.group.add(ship)
      const eng = mesh(new THREE.SphereGeometry(3.4, 14, 10), glow)
      eng.position.set(ship.position.x, ship.position.y - 2, ship.position.z)
      eng.scale.y = 0.35
      this.group.add(eng)
    }
  }

  private freeSpot(x: number, z: number, r: number): boolean {
    for (const b of this.boxes) if ((b.x - x) ** 2 + (b.z - z) ** 2 < (b.r + r) ** 2) return false
    return this.track.clearance(x, z) > r + 3
  }

  private dimCache = new Map<string, THREE.MeshStandardMaterial>()

  /** Aerial perspective: the further from the racing line, the darker the object reads. */
  private darkenByDistance(root: THREE.Object3D, offset: number): void {
    const f = Math.max(0.36, Math.min(1, 1 - ((offset - 10) / 70) * 0.62))
    if (f > 0.985) return
    root.traverse(o => {
      const m = (o as THREE.Mesh).material
      if (!(m instanceof THREE.MeshStandardMaterial)) return
      const key = `${m.uuid}|${f.toFixed(2)}`
      let d = this.dimCache.get(key)
      if (!d) {
        d = m.clone()
        d.color.multiplyScalar(f)
        this.dimCache.set(key, d)
      }
      ;(o as THREE.Mesh).material = d
    })
  }

  /** Scatter a model or procedural object near the track on free ground. */
  private scatter(n: number, r: number, near: [number, number], make: () => THREE.Object3D | null, align = true): void {
    const main = this.track.main
    let placed = 0
    for (let tries = 0; tries < n * 12 && placed < n; tries++) {
      const s = this.rng() * main.length
      const f = main.frameAt(s)
      const side = this.rng() < 0.5 ? -1 : 1
      const off = main.hw + near[0] + this.rng() * (near[1] - near[0])
      const x = f.x + f.rx * side * off
      const z = f.z + f.rz * side * off
      if (!this.freeSpot(x, z, r)) continue
      const o = make()
      if (!o) return
      this.darkenByDistance(o, off)
      o.position.set(x, this.track.groundY, z)
      o.rotation.y = align ? Math.atan2(f.tx, f.tz) + (this.rng() - 0.5) * 0.6 : this.rng() * Math.PI * 2
      this.group.add(o)
      this.boxes.push({ x, z, r })
      placed++
    }
  }

  private buildProps(quality: 'low' | 'medium' | 'high'): void {
    const k = quality === 'low' ? 0.55 : quality === 'medium' ? 0.8 : 1
    const n = (v: number) => Math.max(1, Math.round(v * k))
    const th = this.def.theme
    const main = this.track.main
    // Street lamps on posts along the outer edge, standing on the barrier line.
    const lampSrc = this.lib.models.get('lamp')
    const lampGlow = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: th.accent, emissiveIntensity: 1.1 })
    this.glowMats.push(lampGlow)
    if (lampSrc) {
      for (let s = 20; s < main.length; s += 52) {
        const f = main.frameAt(s)
        const out = Math.sign(f.x * f.rx + f.z * f.rz) || 1
        const lat = out * (main.hw + 2.2)
        const x = f.x + f.rx * lat
        const z = f.z + f.rz * lat
        if (this.track.coveredByOther(x, z, 0, -2)) continue
        const o = this.place('lamp', null, 1.6)!
        o.position.set(x, f.y, z)
        o.rotation.y = Math.atan2(f.tx, f.tz) + (out > 0 ? -Math.PI / 2 : Math.PI / 2)
        this.group.add(o)
        const bulb = mesh(new THREE.SphereGeometry(0.35, 8, 6), lampGlow)
        bulb.position.set(x - f.rx * out * 1.4, f.y + 5.9, z - f.rz * out * 1.4)
        this.group.add(bulb)
      }
    }
    const theme = this.def.props
    // Props share the track's palette: dark, warm and textured so they sit inside the haze
    // instead of glowing pale against the panorama.
    const tint = (base: number, k: number, haze: number) =>
      new THREE.Color(base).lerp(new THREE.Color(th.mountains), haze).multiplyScalar(k).getHex()
    const steel = new THREE.MeshStandardMaterial({
      map: propTexture('steel', tint(0x9c96a4, 0.62, 0.3), th.accent),
      metalness: 0.38, roughness: 0.76,
    })
    const rust = new THREE.MeshStandardMaterial({
      map: propTexture('rust', tint(0x9a6a58, 0.62, 0.28), th.accent),
      metalness: 0.22, roughness: 0.86,
    })
    const conc = new THREE.MeshStandardMaterial({
      map: propTexture('concrete', tint(0x8a8492, 0.66, 0.34), th.accent),
      metalness: 0.04, roughness: 0.94,
    })
    const box = (w: number, h: number, d: number, m: THREE.Material) => {
      const o = mesh(new THREE.BoxGeometry(w, h, d), m, true)
      o.position.y = h / 2
      const g = new THREE.Group()
      g.add(o)
      return g
    }
    const silo = (r: number, h: number, m: THREE.Material) => {
      const g = new THREE.Group()
      const c = mesh(new THREE.CylinderGeometry(r, r, h, 18), m, true)
      c.position.y = h / 2
      g.add(c)
      const top = mesh(new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), m, true)
      top.position.y = h
      g.add(top)
      return g
    }
    const chimney = (r: number, h: number, m: THREE.Material = conc) => {
      const g = new THREE.Group()
      const c = mesh(new THREE.CylinderGeometry(r * 0.7, r, h, 14), m, true)
      c.position.y = h / 2
      g.add(c)
      for (let i = 0; i < 3; i++) {
        const band = mesh(new THREE.CylinderGeometry(r * 0.78 - i * 0.05 * r, r * 0.8 - i * 0.05 * r, 1.4, 14), new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8 }))
        band.position.y = h * (0.55 + i * 0.15)
        g.add(band)
      }
      return g
    }
    const hall = (w: number, h: number, d: number, m: THREE.Material) => {
      const g = box(w, h, d, m)
      const roof = mesh(new THREE.CylinderGeometry(w / 2, w / 2, d, 16, 1, false, 0, Math.PI), steel, true)
      roof.rotation.z = Math.PI / 2
      roof.rotation.y = Math.PI / 2
      roof.position.y = h
      g.add(roof)
      return g
    }
    const facade = this.facadeTexture()
    const cityShell = new THREE.MeshStandardMaterial({ color: 0x6f6679, map: facade, roughness: 0.92, metalness: 0.28 })
    const cityTrim = new THREE.MeshStandardMaterial({ color: 0x51485c, map: facade, roughness: 0.88, metalness: 0.42 })
    const cityGlass = new THREE.MeshStandardMaterial({ color: th.accent, emissive: th.accent, emissiveIntensity: 0.22, roughness: 0.72, metalness: 0.18 })
    const cityTower = (w: number, d: number, h: number) => {
      // Tile the facade by size so windows stay a readable size at any distance.
      const tex = facade.clone()
      tex.repeat.set(Math.max(1, Math.round(w / 7)), Math.max(1, Math.round(h / 9)))
      tex.needsUpdate = true
      const shell = cityShell.clone()
      shell.map = tex
      const trim = cityTrim.clone()
      trim.map = tex
      const glass = cityGlass
      const g = new THREE.Group()
      const body = mesh(new THREE.BoxGeometry(w, h, d), shell, true)
      body.position.y = h / 2
      g.add(body)
      for (let i = 0; i < 3; i++) {
        const y = h * (0.2 + i * 0.23)
        const ledge = mesh(new THREE.BoxGeometry(w * (i === 2 ? 0.88 : 1.04), 0.75, d * (i === 2 ? 0.88 : 1.04)), trim, true, false)
        ledge.position.y = y
        g.add(ledge)
        const windows = mesh(new THREE.BoxGeometry(w * 0.62, 0.5, 0.08), glass, false, false)
        windows.position.set(0, y + h * 0.08, d / 2 + 0.06)
        g.add(windows)
      }
      const cap = mesh(new THREE.BoxGeometry(w * 0.52, h * 0.06, d * 0.52), shell, true)
      cap.position.y = h * 1.03
      g.add(cap)
      const antenna = mesh(new THREE.BoxGeometry(0.55, h * 0.16, 0.55), trim, true, false)
      antenna.position.set(0, h * 1.13, 0)
      g.add(antenna)
      return g
    }
    const ship = (name: ModelName, h: number | null, s: number | null) => () => this.place(name, h, s)
    const containerMat = [rust, steel, new THREE.MeshStandardMaterial({ color: 0x6b4f45, metalness: 0.3, roughness: 0.8 })]
    const containerStack = (): THREE.Object3D => {
      const g = new THREE.Group()
      const w = 2.4
      const h = 2.6
      const d = 6
      let y = 0
      const rows = 1 + Math.floor(this.rng() * 3)
      for (let i = 0; i < rows; i++) {
        const c = mesh(new THREE.BoxGeometry(w, h, d), containerMat[Math.floor(this.rng() * containerMat.length)], true)
        c.position.set((this.rng() - 0.5) * 0.5, y + h / 2, (this.rng() - 0.5) * 0.8)
        g.add(c)
        y += h
      }
      return g
    }
    const pipeRack = (len: number): THREE.Object3D => {
      const g = new THREE.Group()
      for (let i = 0; i < 3; i++) {
        const pipe = mesh(new THREE.CylinderGeometry(0.28, 0.28, len, 8), steel, true)
        pipe.rotation.z = Math.PI / 2
        pipe.position.set(0, 1.1 + i * 0.62, (i - 1) * 0.55)
        g.add(pipe)
      }
      for (const s of [-1, 1]) {
        const leg = mesh(new THREE.BoxGeometry(0.35, 2.4, 0.35), rust, true)
        leg.position.set(s * (len / 2 - 0.6), 1.2, 0)
        g.add(leg)
      }
      g.rotation.y = Math.PI / 2
      return g
    }
    const scrapHeap = (): THREE.Object3D => {
      const g = new THREE.Group()
      for (let i = 0; i < 4; i++) {
        const b = mesh(new THREE.BoxGeometry(1 + this.rng() * 1.6, 0.6 + this.rng() * 1.2, 1 + this.rng() * 1.4), rust, true)
        b.position.set((this.rng() - 0.5) * 2.4, 0.4 + this.rng() * 0.6, (this.rng() - 0.5) * 2.4)
        b.rotation.set(this.rng() * 0.5, this.rng() * Math.PI, this.rng() * 0.5)
        g.add(b)
      }
      return g
    }
    // Near-track clutter: dense scrap hugging the barriers.
    this.scatter(n(24), 1.2, [3, 12], ship('barrel', null, 1.4), false)
    this.scatter(n(14), 1.5, [3, 14], ship('box', null, 1.3))
    this.scatter(n(9), 2, [4, 16], ship('generator', null, 1.6))
    this.scatter(n(9), 1.2, [3, 12], ship('propane', null, 1.6), false)
    this.scatter(n(7), 7, [9, 40], ship('hauler', null, 13))
    this.scatter(n(14), 3.2, [4, 15], containerStack, true)
    this.scatter(n(9), 2.6, [5, 18], () => pipeRack(6 + this.rng() * 9), true)
    this.scatter(n(7), 2.4, [4, 13], scrapHeap, false)
    // Collapsed cranes break the horizon in every circuit, whatever the industry.
    this.scatter(n(4), 6, [18, 58], ship('crane', 7, null), false)
    if (theme === 'mine') {
      this.scatter(n(8), 1.8, [5, 24], ship('oreCart', 1.7, null), false)
      this.scatter(n(7), 8, [14, 55], ship('drill', 26, null))
      this.scatter(n(12), 10, [24, 90], () => hall(14 + this.rng() * 10, 9 + this.rng() * 8, 20 + this.rng() * 14, rust))
      this.scatter(n(10), 7, [16, 70], () => box(6 + this.rng() * 8, 4 + this.rng() * 6, 6 + this.rng() * 8, rust), false)
      // Mid-distance megacity blocks close the gap between the track and the horizon.
      this.scatter(n(14), 12, [26, 62], () => cityTower(12 + this.rng() * 14, 13 + this.rng() * 12, 34 + this.rng() * 44), false)
      this.scatter(n(14), 16, [58, 148], () => cityTower(15 + this.rng() * 18, 16 + this.rng() * 14, 46 + this.rng() * 58), false)
    } else if (theme === 'refinery') {
      this.scatter(n(8), 2.6, [5, 26], ship('manifold', 2.6, null))
      this.scatter(n(4), 1.8, [5, 22], ship('oreCart', 1.7, null), false)
      this.scatter(n(18), 9, [12, 80], () => silo(4 + this.rng() * 5, 10 + this.rng() * 18, steel), false)
      this.scatter(n(8), 8, [14, 70], ship('drill', 22, null))
      this.scatter(n(10), 10, [22, 110], () => hall(16, 10, 26, rust))
      this.scatter(n(9), 8, [12, 40], () => hall(10 + this.rng() * 6, 7 + this.rng() * 5, 14 + this.rng() * 8, steel))
      this.scatter(n(12), 16, [50, 145], () => hall(22 + this.rng() * 18, 18 + this.rng() * 24, 30 + this.rng() * 20, steel), false)
      this.scatter(n(8), 8, [35, 115], () => chimney(2.2 + this.rng() * 1.8, 48 + this.rng() * 38, conc), false)
    } else if (theme === 'foundry') {
      this.scatter(n(14), 2.8, [5, 24], ship('ladle', 2.6, null), false)
      this.scatter(n(7), 2.2, [6, 28], ship('manifold', 2.6, null), false)
      this.scatter(n(6), 4, [8, 34], ship('oreCart', 2.2, null), false)
      this.scatter(n(10), 3.4, [6, 26], ship('ladleVessel', 4.4, null), false)
      this.scatter(n(12), 6, [14, 90], () => chimney(3 + this.rng() * 2, 30 + this.rng() * 25), false)
      this.scatter(n(12), 12, [20, 110], () => hall(18 + this.rng() * 8, 12 + this.rng() * 6, 28, rust))
      this.scatter(n(8), 6, [12, 45], () => silo(4, 8, rust), false)
      this.scatter(n(8), 7, [12, 38], () => hall(10 + this.rng() * 5, 8 + this.rng() * 5, 16 + this.rng() * 8, rust))
      this.scatter(n(10), 18, [55, 145], () => hall(24 + this.rng() * 18, 17 + this.rng() * 24, 36 + this.rng() * 22, rust), false)
      this.scatter(n(8), 10, [40, 120], () => silo(5 + this.rng() * 3, 22 + this.rng() * 20, steel), false)
    } else {
      this.scatter(n(8), 3.2, [7, 36], ship('pod', 3.6, null))
      this.scatter(n(4), 2.4, [7, 28], ship('manifold', 2.6, null))
      this.scatter(n(10), 14, [20, 110], () => hall(26, 14, 34, steel))
      this.scatter(n(12), 5, [12, 55], () => box(4, 3 + this.rng() * 3, 8, steel))
      this.scatter(n(8), 8, [16, 70], () => silo(5, 14, conc), false)
      // The rescue platform is ringed by inhabited megacity towers, away from the flight pad.
      this.scatter(n(14), 12, [26, 64], () => cityTower(14 + this.rng() * 16, 14 + this.rng() * 14, 40 + this.rng() * 50), false)
      this.scatter(n(14), 20, [68, 160], () => cityTower(20 + this.rng() * 26, 18 + this.rng() * 20, 70 + this.rng() * 86), false)
    }
    // Visual-only gantries cross above the road; no collision or simulation geometry is added.
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x74617e, map: facade, roughness: 0.86, metalness: 0.42, emissive: th.accent, emissiveIntensity: 0.035 })
    for (const fraction of [0.19, 0.47, 0.76]) {
      const f = main.frameAt(main.length * fraction)
      const yaw = Math.atan2(f.tx, f.tz)
      const across = new THREE.Mesh(new THREE.BoxGeometry(main.hw * 2 + 12, 1.1, 1.4), gantryMat)
      across.position.set(f.x, f.y + 18, f.z)
      across.rotation.y = yaw
      across.castShadow = false
      across.receiveShadow = false
      this.group.add(across)
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(1.1, 18, 1.4), gantryMat)
        post.position.set(f.x + f.rx * side * (main.hw + 5.5), f.y + 9, f.z + f.rz * side * (main.hw + 5.5))
        post.rotation.y = yaw
        post.castShadow = false
        post.receiveShadow = false
        this.group.add(post)
      }
    }
    // Chimney smoke sources: tall procedural chimneys smoke from the top.
    this.group.traverse(o => {
      if (o.userData.smoke) this.smoke.push(o.userData.smoke)
    })
    if (theme === 'foundry') {
      for (const b of this.boxes.slice(-40)) {
        if (b.r === 6) this.smoke.push({ x: b.x, y: this.track.groundY + 45, z: b.z, color: 0x3a2a24, rate: 1.4, size: 7 })
      }
    }
    if (theme === 'refinery' || theme === 'mine') {
      // flare stacks
      for (let i = 0; i < 3; i++) {
        const s = this.rng() * main.length
        const f = main.frameAt(s)
        const out = Math.sign(f.x * f.rx + f.z * f.rz) || 1
        const x = f.x + f.rx * out * (main.hw + 70)
        const z = f.z + f.rz * out * (main.hw + 70)
        if (!this.freeSpot(x, z, 3)) continue
        const g = chimney(1.6, 34)
        g.position.set(x, this.track.groundY, z)
        this.group.add(g)
        this.boxes.push({ x, z, r: 3 })
        this.smoke.push({ x, y: this.track.groundY + 36, z, color: theme === 'refinery' ? 0x9aff4a : 0xff9a3a, rate: 6, size: 2.2 })
      }
    }
  }

  /** Per-frame view update from the simulation state. */
  update(t: number, dt: number): void {
    for (const v of this.crushers) {
      const h = v.c.height(t)
      v.hammer.position.y = (v.hammer.userData.base as number) - v.drop * (1 - h)
      const warn = v.c.warning(t)
      v.lamps.emissiveIntensity = warn ? (Math.sin(t * 22) > 0 ? 2.4 : 0.2) : h < 0.05 ? 1.2 : 0.15
    }
    for (const { b, o } of this.barrels) o.visible = b.alive
    for (const { p, o, base } of this.pickups) {
      o.visible = p.alive
      if (!p.alive) continue
      o.children[0].rotation.y = t * 2.2
      o.position.y = base + Math.sin(t * 2.5 + p.at.s) * 0.25
    }
    for (const { m } of this.puddles) m.emissiveIntensity = 0.45 + Math.sin(t * 2.3) * 0.12
    void dt
  }

  dispose(): void {
    this.group.traverse(o => {
      const m = o as THREE.Mesh
      if (m.isMesh && !m.userData.shared) {
        m.geometry?.dispose()
      }
    })
  }
}

/** Split the crusher GLB into the static gantry and the hammer by triangle centroid. */
function splitCrusher(src: THREE.Object3D): { frame: THREE.Group; ham: THREE.Group } {
  const frame = new THREE.Group()
  const ham = new THREE.Group()
  src.updateMatrixWorld(true)
  src.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    g.applyMatrix4(m.matrixWorld)
    const pos = g.attributes.position as THREE.BufferAttribute
    const keepA: number[] = []
    const keepB: number[] = []
    for (let t = 0; t < pos.count; t += 3) {
      const cy = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3
      const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3
      ;(cy > -0.13 && cy < 0.14 && Math.abs(cz) < 0.25 ? keepB : keepA).push(t)
    }
    const pick = (tris: number[]) => {
      const out = new THREE.BufferGeometry()
      for (const [name, attr] of Object.entries(g.attributes)) {
        const a = attr as THREE.BufferAttribute
        const arr = new Float32Array(tris.length * 3 * a.itemSize)
        tris.forEach((t, i) => {
          for (let k = 0; k < 3; k++) for (let c = 0; c < a.itemSize; c++) arr[(i * 3 + k) * a.itemSize + c] = a.getComponent(t + k, c)
        })
        out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized))
      }
      return out
    }
    const mk = (tris: number[]) => {
      const mm = new THREE.Mesh(pick(tris), m.material)
      mm.castShadow = true
      mm.receiveShadow = true
      return mm
    }
    if (keepA.length) frame.add(mk(keepA))
    if (keepB.length) ham.add(mk(keepB))
  })
  return { frame, ham }
}

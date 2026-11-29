import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * Preloads every texture set and GLB model the races use, with one progress stream for the
 * boot screen. All paths are relative so the build works from any GitHub Pages sub-path.
 */
export const TEXTURE_SETS = ['asphalt', 'metal', 'concrete', 'ground', 'plate', 'rust'] as const
export type TexName = (typeof TEXTURE_SETS)[number]
export const MODELS = {
  ship: 'assets/models/rescue_ship.glb',
  crusher: 'assets/models/crusher.glb',
  toxicBarrel: 'assets/models/toxic_barrel.glb',
  drill: 'assets/models/drill_tower.glb',
  hauler: 'assets/models/wrecked_hauler.glb',
  lamp: 'assets/models/ph/street_lamp_01.glb',
  barrel: 'assets/models/ph/barrel_01.glb',
  box: 'assets/models/ph/utility_box_01.glb',
  generator: 'assets/models/ph/portable_generator.glb',
  propane: 'assets/models/ph/propane_tank.glb',
  // Heavier scenery pieces: one per theme family, all Light-tier props (~4.5k tris each).
  crane: 'assets/models/wreck_crane.glb',
  oreCart: 'assets/models/ore_cart.glb',
  manifold: 'assets/models/pipe_manifold.glb',
  ladle: 'assets/models/slag_ladle.glb',
  ladleVessel: 'assets/models/ladle_vessel.glb',
  pod: 'assets/models/cargo_pod.glb',
} as const
export type ModelName = keyof typeof MODELS

export type TexSet = { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }

/** Built-in and optional player-supplied car models: public/assets/cars/cars.json. */
export type CarManifest = Record<string, { url: string; fallbackUrl?: string; rotationY?: number; length?: number; yOffset?: number }>

export class Library {
  readonly tex = new Map<TexName, TexSet>()
  readonly models = new Map<ModelName, THREE.Group>()
  carManifest: CarManifest = {}
  readonly carModels = new Map<string, THREE.Group>()
  readonly loader = new GLTFLoader()
  private texLoader = new THREE.TextureLoader()
  maxAnisotropy = 4

  static readonly count = TEXTURE_SETS.length * 3 + Object.keys(MODELS).length + 1

  async load(progress: () => void): Promise<void> {
    const texJobs = TEXTURE_SETS.map(async name => {
      const [map, normalMap, roughnessMap] = await Promise.all(['color', 'normal', 'rough'].map(async kind => {
        const t = await this.texLoader.loadAsync(`assets/textures/${name}_${kind}.jpg`)
        t.wrapS = t.wrapT = THREE.RepeatWrapping
        t.anisotropy = this.maxAnisotropy
        if (kind === 'color') t.colorSpace = THREE.SRGBColorSpace
        progress()
        return t
      }))
      this.tex.set(name, { map, normalMap, roughnessMap })
    })
    const modelJobs = (Object.entries(MODELS) as [ModelName, string][]).map(async ([name, url]) => {
      const g = await this.loader.loadAsync(url)
      g.scene.traverse(o => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = true
          m.receiveShadow = true
          const mat = m.material as THREE.MeshStandardMaterial
          // Keep generated PBR surfaces matte so bloom never blows them out.
          if (mat?.isMeshStandardMaterial) mat.roughness = Math.max(mat.roughness, 0.55)
        }
      })
      this.models.set(name, g.scene)
      progress()
    })
    const manifestJob = (async () => {
      try {
        const res = await fetch('assets/cars/cars.json')
        if (res.ok) this.carManifest = await res.json()
      } catch {
        this.carManifest = {}
      }
      progress()
      // Custom car GLBs listed in the manifest load in the background; failures fall back.
      for (const [id, entry] of Object.entries(this.carManifest)) {
        if (!entry?.url) continue
        const url = window.location.hostname.endsWith('github.io') && entry.fallbackUrl ? entry.fallbackUrl : entry.url
        this.loader.loadAsync(url).then(g => this.carModels.set(id, g.scene)).catch(e => console.warn(`car model ${id} failed, using fallback`, e))
      }
    })()
    await Promise.all([...texJobs, ...modelJobs, manifestJob])
  }

  /** PBR material from a texture set; `repeat` scales UVs for tiling. */
  material(name: TexName, opts: { color?: number; repeat?: [number, number]; roughness?: number; metalness?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
    const set = this.tex.get(name)!
    const rep = opts.repeat ?? [1, 1]
    const clone = (t: THREE.Texture) => {
      if (rep[0] === 1 && rep[1] === 1) return t
      const c = t.clone()
      c.repeat.set(rep[0], rep[1])
      c.needsUpdate = true
      return c
    }
    const m = new THREE.MeshStandardMaterial({
      map: clone(set.map), normalMap: clone(set.normalMap), roughnessMap: clone(set.roughnessMap),
      color: opts.color ?? 0xffffff, roughness: opts.roughness ?? 1, metalness: opts.metalness ?? 0.1,
    })
    if (opts.side !== undefined) m.side = opts.side
    return m
  }

  /** Load a user-supplied GLB (file picker) for a car slot. */
  async loadCarFile(id: string, file: Blob): Promise<void> {
    const url = URL.createObjectURL(file)
    try {
      const g = await this.loader.loadAsync(url)
      this.carModels.set(id, g.scene)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

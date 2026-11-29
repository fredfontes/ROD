import * as THREE from 'three'
import { buildCar, TAILLIGHTS_ENABLED, type CarModel } from './carView'
import { carById, type CarId } from './data'
import type { Library } from './library'

/** Turntable scene for car selection and the garage. */
export class Showroom {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200)
  private model?: CarModel
  private current = ''
  private spin = 0
  private idle = 10
  private dragging = false
  private zoom = 1
  constructor(private readonly lib: Library) {
    this.scene.background = new THREE.Color(0x140e18)
    this.scene.fog = new THREE.Fog(0x140e18, 14, 40)
    this.scene.add(new THREE.HemisphereLight(0xdcc6ff, 0x1a1024, 0.95))
    const key = new THREE.DirectionalLight(0xffd9f2, 1.7)
    key.position.set(5, 9, 6)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    const sc = key.shadow.camera
    sc.left = sc.bottom = -6
    sc.right = sc.top = 6
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0xff2bd6, 0.4)
    rim.position.set(-6, 4, -7)
    this.scene.add(rim)
    const fill = new THREE.DirectionalLight(0x873bff, 0.3)
    fill.position.set(-4, 2, 7)
    this.scene.add(fill)
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.3, 48), lib.material('plate', { color: 0x5c5266, metalness: 0.55, roughness: 0.62, repeat: [3, 3] }))
    floor.position.y = -0.15
    floor.receiveShadow = true
    this.scene.add(floor)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), lib.material('concrete', { color: 0x3a3044, repeat: [10, 10] }))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.3
    ground.receiveShadow = true
    this.scene.add(ground)
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x2a0f24, emissive: 0xff2bd6, emissiveIntensity: 0.55 })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.05, 6, 64), ringMat)
    ring.rotation.x = Math.PI / 2
    this.scene.add(ring)
    for (const [x, z] of [[-9, -6], [8, -7], [-6, 8]]) {
      const b = this.lib.models.get('barrel')?.clone()
      if (b) {
        b.position.set(x, -0.3, z)
        b.scale.setScalar(1.4)
        this.scene.add(b)
      }
    }
    this.camera.position.set(6.4, 2.6, 6.4)
    this.camera.lookAt(0, 0.7, 0)
  }
  show(id: CarId, color?: number, force = false): void {
    const key = `${id}:${color}:${this.lib.carModels.has(id)}`
    if (key === this.current && !force) return
    this.current = key
    if (this.model) this.scene.remove(this.model.root)
    const def = carById(id)
    this.model = buildCar(def, color ?? def.style.color, this.lib, this.lib.carModels.get(id), this.lib.carManifest[id])
    // Longer machines (the Cegonha truck) need the camera further back to fit the turntable.
    this.zoom = Math.min(1.5, Math.max(1, def.style.length / 4.4))
    // The turntable is lit for the body shape; the race headlight would only blow out the shot.
    this.model.headlight.intensity = 0
    if (TAILLIGHTS_ENABLED) this.model.taillights.emissiveIntensity = 0.3
    this.scene.add(this.model.root)
  }
  /** Mouse/touch drag on the canvas rotates the car; the turntable resumes after a short pause. */
  dragStart(): void {
    this.dragging = true
    this.idle = 0
  }
  dragBy(dx: number): void {
    if (!this.dragging) return
    this.spin += dx * 0.009
    this.idle = 0
  }
  dragEnd(): void {
    this.dragging = false
    this.idle = 0
  }
  get isDragging(): boolean {
    return this.dragging
  }
  update(dt: number, wide: boolean): void {
    if (!this.dragging) {
      this.idle += dt
      if (this.idle > 1.4) this.spin += dt * 0.45
    }
    if (this.model) this.model.root.rotation.y = this.spin
    // On wide screens the car sits right of the menu panel; on portrait it sits above it.
    const tx = wide ? -1.6 : 0
    const ty = wide ? 0.7 : -0.6
    const r = 6.4 * this.zoom
    this.camera.position.set(r + tx * 0.7, 2.6 + (this.zoom - 1) * 1.7 - ty * 0.3, r - tx * 0.7)
    this.camera.lookAt(tx * 0.7, ty, -tx * 0.7)
    this.camera.fov = wide ? 40 : 52
    this.camera.updateProjectionMatrix()
  }
}

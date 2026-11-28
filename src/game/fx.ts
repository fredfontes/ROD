import * as THREE from 'three'

/**
 * Pooled GPU particles. Two layers: additive (sparks, fire, nitro flame) and normal-blended
 * (smoke, dust). Each particle is one point with per-vertex colour, size and alpha.
 */
type Layer = {
  points: THREE.Points
  pos: Float32Array
  col: Float32Array
  size: Float32Array
  alpha: Float32Array
  vel: Float32Array
  life: Float32Array
  maxLife: Float32Array
  grow: Float32Array
  drag: Float32Array
  grav: Float32Array
  base: Float32Array
  next: number
  n: number
}

const vert = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 color;
varying vec3 vColor;
varying float vAlpha;
uniform float scale;
void main() {
  vColor = color;
  vAlpha = alpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * scale / max(0.5, -mv.z);
  gl_Position = projectionMatrix * mv;
}`
const frag = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
uniform float soft;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = pow(1.0 - r, soft) * vAlpha;
  gl_FragColor = vec4(vColor, a);
}`

function makeLayer(n: number, additive: boolean): Layer {
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array(n * 3)
  const col = new Float32Array(n * 3)
  const size = new Float32Array(n)
  const alpha = new Float32Array(n)
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage))
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: { scale: { value: 300 }, soft: { value: additive ? 1.6 : 0.9 } },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = additive ? 3 : 2
  return {
    points, pos, col, size, alpha, n, next: 0,
    vel: new Float32Array(n * 3), life: new Float32Array(n), maxLife: new Float32Array(n),
    grow: new Float32Array(n), drag: new Float32Array(n), grav: new Float32Array(n), base: new Float32Array(n),
  }
}

export type Emit = {
  x: number; y: number; z: number
  vx?: number; vy?: number; vz?: number
  spread?: number
  color: THREE.ColorRepresentation
  size: number
  life: number
  grow?: number
  drag?: number
  gravity?: number
  alpha?: number
}

const tmpC = new THREE.Color()

export class Fx {
  readonly group = new THREE.Group()
  private glow: Layer
  private smoke: Layer
  constructor(budget = 1) {
    this.glow = makeLayer(Math.round(1400 * budget), true)
    this.smoke = makeLayer(Math.round(1100 * budget), false)
    this.group.add(this.smoke.points, this.glow.points)
  }
  setViewport(height: number, fov: number): void {
    const s = height / (2 * Math.tan((fov * Math.PI) / 360))
    ;(this.glow.points.material as THREE.ShaderMaterial).uniforms.scale.value = s
    ;(this.smoke.points.material as THREE.ShaderMaterial).uniforms.scale.value = s
  }
  private emit(L: Layer, e: Emit): void {
    const i = L.next
    L.next = (L.next + 1) % L.n
    const sp = e.spread ?? 0
    L.pos[i * 3] = e.x
    L.pos[i * 3 + 1] = e.y
    L.pos[i * 3 + 2] = e.z
    L.vel[i * 3] = (e.vx ?? 0) + (Math.random() - 0.5) * sp
    L.vel[i * 3 + 1] = (e.vy ?? 0) + (Math.random() - 0.5) * sp
    L.vel[i * 3 + 2] = (e.vz ?? 0) + (Math.random() - 0.5) * sp
    tmpC.set(e.color)
    L.col[i * 3] = tmpC.r
    L.col[i * 3 + 1] = tmpC.g
    L.col[i * 3 + 2] = tmpC.b
    L.size[i] = e.size
    L.base[i] = e.alpha ?? 1
    L.alpha[i] = e.alpha ?? 1
    L.life[i] = e.life * (0.75 + Math.random() * 0.5)
    L.maxLife[i] = L.life[i]
    L.grow[i] = e.grow ?? 0
    L.drag[i] = e.drag ?? 0
    L.grav[i] = e.gravity ?? 0
  }
  glowAt(e: Emit): void {
    this.emit(this.glow, e)
  }
  smokeAt(e: Emit): void {
    this.emit(this.smoke, e)
  }
  sparks(x: number, y: number, z: number, n: number, vx = 0, vz = 0): void {
    for (let i = 0; i < n; i++) {
      this.glowAt({ x, y, z, vx: vx * 0.5, vy: 3 + Math.random() * 4, vz: vz * 0.5, spread: 12, color: Math.random() < 0.5 ? 0xffd27a : 0xff8a2a, size: 0.18, life: 0.45, gravity: 22, drag: 1.5 })
    }
  }
  explosion(x: number, y: number, z: number, color = 0xff8a2a): void {
    for (let i = 0; i < 46; i++) this.glowAt({ x, y, z, vy: 5, spread: 22, color: i % 3 ? color : 0xffe2a0, size: 1.6, life: 0.55, grow: 2.2, drag: 3 })
    for (let i = 0; i < 28; i++) this.smokeAt({ x, y: y + 0.5, z, vy: 4, spread: 9, color: 0x2a2420, size: 3.2, life: 2.2, grow: 2.4, drag: 1.8, gravity: -1.5, alpha: 0.7 })
    this.sparks(x, y, z, 30)
  }
  toxic(x: number, y: number, z: number): void {
    for (let i = 0; i < 10; i++) this.glowAt({ x, y: y + 0.3, z, vy: 2.5, spread: 5, color: 0x7dff3a, size: 0.55, life: 0.7, gravity: 6, alpha: 0.7 })
  }
  dust(x: number, y: number, z: number, n: number, color = 0x8a7a66): void {
    for (let i = 0; i < n; i++) this.smokeAt({ x, y: y + 0.3, z, vy: 1.5, spread: 5, color, size: 2, life: 1.2, grow: 1.6, drag: 2, alpha: 0.5 })
  }
  update(dt: number): void {
    for (const L of [this.glow, this.smoke]) {
      for (let i = 0; i < L.n; i++) {
        if (L.life[i] <= 0) {
          L.alpha[i] = 0
          continue
        }
        L.life[i] -= dt
        const k = Math.max(0, L.life[i] / L.maxLife[i])
        const dr = Math.exp(-L.drag[i] * dt)
        L.vel[i * 3] *= dr
        L.vel[i * 3 + 1] = L.vel[i * 3 + 1] * dr - L.grav[i] * dt
        L.vel[i * 3 + 2] *= dr
        L.pos[i * 3] += L.vel[i * 3] * dt
        L.pos[i * 3 + 1] += L.vel[i * 3 + 1] * dt
        L.pos[i * 3 + 2] += L.vel[i * 3 + 2] * dt
        L.size[i] += L.grow[i] * dt
        L.alpha[i] = L.base[i] * Math.min(1, k * 2.5) * (L === this.smoke ? Math.min(1, (1 - k) * 6 + 0.2) : 1)
      }
      const g = L.points.geometry
      g.attributes.position.needsUpdate = true
      g.attributes.color.needsUpdate = true
      g.attributes.size.needsUpdate = true
      g.attributes.alpha.needsUpdate = true
    }
  }
  clear(): void {
    for (const L of [this.glow, this.smoke]) {
      L.life.fill(0)
      L.alpha.fill(0)
    }
  }
}

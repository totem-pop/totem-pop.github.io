// Player and item models, built to the game's own numbers: box sizes, joints, texture layout and hand poses.
import * as T from './lib/three.js'

const loader = new T.TextureLoader()
const waiting = []
const known = {}
export function texture(url) {
  if (known[url]) return known[url]
  let done
  waiting.push(new Promise((r) => { done = r }))
  const t = known[url] = loader.load(url, done, undefined, done)
  t.magFilter = t.minFilter = T.NearestFilter
  t.generateMipmaps = false
  t.colorSpace = T.SRGBColorSpace
  return t
}
export const loaded = () => Promise.all(waiting)

// a box with Minecraft's texture layout. y points down, the front faces -z
export function box([x, y, z], [w, h, d], [u, v], grow = 0, [tw, th] = [64, 64]) {
  const [x0, y0, z0, x1, y1, z1] = [x - grow, y - grow, z - grow, x + w + grow, y + h + grow, z + d + grow]
  const p = [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z0]]
  const [a, b, c, e, f, g] = [u, u + d, u + d + w, u + d + w + w, u + d + w + d, u + d + w + d + w]
  const [i, j, k] = [v, v + d, v + d + h]
  const faces = [
    [[4, 3, 7, 0], b, i, c, j, [0, -1, 0]],
    [[1, 2, 6, 5], c, j, e, i, [0, 1, 0]],
    [[7, 3, 6, 2], a, j, b, k, [-1, 0, 0]],
    [[0, 7, 2, 1], b, j, c, k, [0, 0, -1]],
    [[4, 0, 1, 5], c, j, f, k, [1, 0, 0]],
    [[3, 4, 5, 6], f, j, g, k, [0, 0, 1]],
  ]
  const pos = [], uv = [], normal = [], index = []
  faces.forEach(([corners, u1, v1, u2, v2, n], q) => {
    corners.forEach((m) => { pos.push(...p[m]); normal.push(...n) })
    for (const [s, t] of [[u2, v1], [u1, v1], [u1, v2], [u2, v2]]) uv.push(s / tw, 1 - t / th)
    index.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3)
  })
  return geometry(pos, normal, index, uv)
}
function geometry(pos, normal, index, uv, color) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  if (uv) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  if (color) g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  return g
}

// ---- items: a flat picture given one pixel of thickness, as the game does ----
const items = {}
export const itemMaterial = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
export async function loadItem(name, urls, tint) {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d', { willReadFrequently: true })
  for (const [n, url] of urls.entries()) {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!n) { c.width = img.width; c.height = img.height }
    if (tint && n === 0) { // potion liquid is a grey picture colored by the game
      ctx.drawImage(img, 0, 0)
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = tint
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(img, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
    } else ctx.drawImage(img, 0, 0)
  }
  const n = c.width
  const data = ctx.getImageData(0, 0, n, n).data
  const solid = (x, y) => x >= 0 && y >= 0 && x < n && y < n && data[(y * n + x) * 4 + 3] > 25
  const s = 16 / n
  const pos = [], normal = [], index = [], color = []
  const tone = new T.Color()
  const quad = (pts, nr) => {
    const at = pos.length / 3
    for (const q of pts) { pos.push(...q); normal.push(...nr); color.push(tone.r, tone.g, tone.b) }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3)
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!solid(x, y)) continue
    const o = (y * n + x) * 4
    tone.setRGB(data[o] / 255, data[o + 1] / 255, data[o + 2] / 255, T.SRGBColorSpace)
    const [l, r, t, b, f, k] = [x * s - 8, (x + 1) * s - 8, 8 - y * s, 8 - (y + 1) * s, 0.5, -0.5]
    quad([[l, b, f], [r, b, f], [r, t, f], [l, t, f]], [0, 0, 1])
    quad([[r, b, k], [l, b, k], [l, t, k], [r, t, k]], [0, 0, -1])
    if (!solid(x - 1, y)) quad([[l, b, k], [l, b, f], [l, t, f], [l, t, k]], [-1, 0, 0])
    if (!solid(x + 1, y)) quad([[r, b, f], [r, b, k], [r, t, k], [r, t, f]], [1, 0, 0])
    if (!solid(x, y - 1)) quad([[l, t, f], [r, t, f], [r, t, k], [l, t, k]], [0, 1, 0])
    if (!solid(x, y + 1)) quad([[l, b, k], [r, b, k], [r, b, f], [l, b, f]], [0, -1, 0])
  }
  items[name] = geometry(pos, normal, index, null, color)
}
export const itemMesh = (name) => {
  const m = new T.Mesh(items[name], itemMaterial)
  m.castShadow = true
  return m
}

const rad = Math.PI / 180
// third-person hand poses, copied from the game's model files
const POSE = {
  tool: { r: [0, -90, 55], t: [0, 4, 0.5], s: [0.85, 0.85, 0.85] },
  mace: { r: [0, -90, 55], t: [0, 4, 1], s: [1, 1, 1] },
  spear: { r: [5, 270, -40], t: [0, 2, 2], s: [1.7, 1.7, 0.85] },
  lance: { r: [5, 270, -10], t: [0, 2, 2], s: [1.7, 1.7, 0.85] }, // lowered for a charge
  item: { r: [0, 0, 0], t: [0, 3, 1], s: [0.55, 0.55, 0.55] },
  block: { r: [75, 45, 0], t: [0, 2.5, 0], s: [0.375, 0.375, 0.375] },
  shield: { r: [0, -90, 0], t: [-10, 6, 12], s: [1, 1, 1] },
  guard: { r: [45, -155, 0], t: [-11.51, 7, 2.5], s: [1, 1, 1] },
}
const KIND = { netherite_sword: 'tool', netherite_axe: 'tool', mace: 'mace', spear: 'spear', obsidian: 'block' }

let shieldMat, blockMats
const cubeGeo = new T.BoxGeometry(16, 16, 16)
export function setupShared() {
  shieldMat = new T.MeshLambertMaterial({ map: texture('mc/entity/shield_base_nopattern.png'), side: T.DoubleSide })
  blockMats = {}
  for (const b of ['obsidian', 'deepslate_tiles', 'deepslate_bricks']) blockMats[b] = new T.MeshLambertMaterial({ map: texture(`mc/block/${b}.png`) })
}
export const blockMat = (n) => blockMats[n]

function makeHeld(name) {
  const pose = new T.Group()
  pose.rotation.order = 'XYZ'
  if (name === 'shield') {
    const s = new T.Group()
    s.position.set(-8, -8, -8)
    s.scale.set(1, -1, -1)
    for (const g of [box([-6, -11, -2], [12, 22, 1], [0, 0]), box([-1, -3, -1], [2, 6, 6], [26, 0])]) {
      const m = new T.Mesh(g, shieldMat)
      m.castShadow = true
      s.add(m)
    }
    pose.add(s)
  } else if (name === 'obsidian') pose.add(new T.Mesh(cubeGeo, blockMats.obsidian))
  else pose.add(itemMesh(name))
  setPose(pose, name === 'shield' ? 'shield' : KIND[name] ?? 'item')
  return pose
}
function setPose(g, kind) {
  const p = POSE[kind]
  g.rotation.set(...p.r.map((d) => d * rad))
  g.position.set(...p.t)
  g.scale.set(...p.s)
}

// ---- the player ----
export class Player {
  constructor(skin, slim) {
    this.root = new T.Group()
    const flip = new T.Group()
    flip.rotation.z = Math.PI
    flip.scale.setScalar(0.9375 / 16)
    const model = new T.Group()
    model.position.y = -24.016
    flip.add(model)
    this.tilt = new T.Group() // used when falling over
    this.tilt.add(flip)
    this.root.add(this.tilt)

    const map = texture(skin)
    this.inner = new T.MeshLambertMaterial({ map, side: T.DoubleSide })
    this.outer = new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: 0.1 })
    const aw = slim ? 3 : 4
    const part = (at, min, size, uv, over, grow) => {
      const g = new T.Group()
      g.rotation.order = 'ZYX'
      g.position.set(...at)
      for (const [geo, mat] of [[box(min, size, uv), this.inner], [box(min, size, over, grow), this.outer]]) {
        const m = new T.Mesh(geo, mat)
        m.castShadow = m.receiveShadow = true
        g.add(m)
      }
      model.add(g)
      return g
    }
    this.head = part([0, 0, 0], [-4, -8, -4], [8, 8, 8], [0, 0], [32, 0], 0.5)
    this.body = part([0, 0, 0], [-4, 0, -2], [8, 12, 4], [16, 16], [16, 32], 0.25)
    this.rArm = part([-5, 2, 0], [slim ? -2 : -3, -2, -2], [aw, 12, 4], [40, 16], [40, 32], 0.25)
    this.lArm = part([5, 2, 0], [-1, -2, -2], [aw, 12, 4], [32, 48], [48, 48], 0.25)
    this.rLeg = part([-1.9, 12, 0], [-2, 0, -2], [4, 12, 4], [0, 16], [0, 32], 0.25)
    this.lLeg = part([1.9, 12, 0], [-2, 0, -2], [4, 12, 4], [16, 48], [0, 48], 0.25)
    this.hands = [[this.rArm, 1], [this.lArm, -1]].map(([arm, side]) => {
      const h = new T.Group()
      h.rotation.set(-Math.PI / 2, 0, 0)
      const turn = new T.Group()
      turn.rotation.y = Math.PI
      const at = new T.Group()
      at.position.set(side * (slim ? 0.5 : 1), 2, -10)
      turn.add(at)
      h.add(turn)
      arm.add(h)
      return at
    })
    this.held = [null, null]
    this.cache = [{}, {}]
    this.walk = 0
    this.pace = 0
    this.swing = 1
    this.pitch = 0
    this.guard = this.brace = this.raise = 0
    this.age = Math.random() * 100
  }
  hold(side, name) {
    if (this.held[side] === name) return
    const c = this.cache[side]
    if (this.held[side]) c[this.held[side]].visible = false
    this.held[side] = name
    if (!name) return
    if (!c[name]) this.hands[side].add(c[name] = makeHeld(name))
    c[name].visible = true
  }
  // the game's own formulas for walking, idling and swinging
  pose(dt) {
    const { cos, sin, PI, sqrt } = Math
    this.age += dt * 20
    this.walk += this.pace * dt * 20
    const amt = Math.min(1, this.pace)
    const s = this.walk * 0.6662
    const set = (p, x, y = 0, z = 0) => p.rotation.set(x, y, z)
    set(this.head, this.pitch)
    set(this.rLeg, cos(s) * 1.4 * amt, 0.005, 0.005)
    set(this.lLeg, cos(s + PI) * 1.4 * amt, -0.005, -0.005)
    let rx = cos(s + PI) * amt, ry = 0, rz = 0
    let lx = cos(s) * amt, ly = 0, lz = 0
    if (this.held[0]) rx = rx * 0.5 - PI / 10
    if (this.held[1]) lx = lx * 0.5 - PI / 10
    if (this.guard) { lx = -0.942; ly = PI / 6 }
    if (this.brace) { rx = -0.6; ry = -0.05 }
    if (this.raise) lx = -2.7
    const f = this.swing
    this.body.rotation.y = 0
    this.rArm.position.set(-5, 2, 0)
    this.lArm.position.set(5, 2, 0)
    if (f < 1) {
      const by = sin(sqrt(f) * PI * 2) * 0.2
      this.body.rotation.y = by
      this.rArm.position.z = sin(by) * 5
      this.rArm.position.x = -cos(by) * 5
      this.lArm.position.z = -sin(by) * 5
      this.lArm.position.x = cos(by) * 5
      ry += by; ly += by; lx += by
      const g = 1 - (1 - f) ** 4
      rx -= sin(g * PI) * 1.2 + sin(f * PI) * -(this.pitch - 0.7) * 0.75
      ry += by * 2
      rz += sin(f * PI) * -0.4
      this.swing = Math.min(1, f + dt / 0.3)
    }
    const bobZ = cos(this.age * 0.09) * 0.05 + 0.05
    const bobX = sin(this.age * 0.067) * 0.05
    set(this.rArm, rx + bobX, ry, rz + bobZ)
    set(this.lArm, lx - bobX, ly, lz - bobZ)
    if (this.cache[0].spear) setPose(this.cache[0].spear, this.brace ? 'lance' : 'spear')
    if (this.cache[1].shield) setPose(this.cache[1].shield, this.guard ? 'guard' : 'shield')
  }
  hurt(on) {
    for (const m of [this.inner, this.outer]) { m.color.set(on ? 0xff7a7a : 0xffffff); m.emissive.set(on ? 0x8a0000 : 0) }
  }
}

// ---- end crystal: a glass cube in a glass cube around a spinning core ----
let crystalMat
export function makeCrystal() {
  crystalMat ??= new T.MeshLambertMaterial({ map: texture('mc/entity/end_crystal.png'), side: T.DoubleSide, alphaTest: 0.1, emissive: 0x442244 })
  const g = new T.Group()
  g.scale.setScalar(2 / 16)
  const glass = box([-4, -4, -4], [8, 8, 8], [0, 0], 0, [64, 32])
  const core = box([-4, -4, -4], [8, 8, 8], [32, 0], 0, [64, 32])
  const axis = new T.Vector3(1, 0, 1).normalize()
  const layer = (geo, size, parent) => {
    const m = new T.Mesh(geo, crystalMat)
    m.scale.setScalar(size)
    parent.add(m)
    return m
  }
  const a = layer(glass, 1, g)
  const b = layer(glass, 0.875, a)
  const c = layer(core, 0.875 * 0.875, b)
  g.userData.spin = (t) => {
    a.position.y = 8 + Math.sin(t * 4) * 1.5
    for (const [m, k] of [[a, 1], [b, 1.6], [c, -2.2]]) {
      m.quaternion.setFromAxisAngle(axis, Math.PI / 3)
      m.rotateY(t * 3 * k)
    }
  }
  g.userData.spin(0)
  return g
}

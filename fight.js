// The fight itself: movement, hits, particles, and one move set per style.
import * as T from './lib/three.js'
import { Player, makeCrystal, itemMesh, texture, blockMat } from './models.js'
import { ROSTER, MAIN, OFF } from './roster.js'

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const rnd = (a, b) => a + Math.random() * (b - a)
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const SIZE = 9 // how far fighters may go from the middle
const G = 26

export class Fight {
  constructor(scene, on) {
    this.scene = scene
    this.on = on // { say, bars, shake, stop, flash, over }
    this.world = new T.Group()
    scene.add(this.world)
    this.models = {}
    this.jobs = []
    this.time = 0
    this.f = []
    this.maps = {}
    for (const [n, count] of [['sweep', 8], ['explosion', 16], ['gust', 12], ['glitter', 8], ['generic', 8]]) {
      this.maps[n] = Array.from({ length: count }, (_, i) => texture(`mc/particle/${n}_${i}.png`))
    }
    for (const n of ['critical_hit', 'damage', 'enchanted_hit']) this.maps[n] = [texture(`mc/particle/${n}.png`)]
    this.free = []
    this.live = []
    const water = texture('mc/block/water_still.png')
    water.repeat.set(1, 1 / 32)
    this.waterMat = new T.MeshLambertMaterial({ map: water, color: 0x3f76e4, transparent: true, opacity: 0.8 })
    this.cube = new T.BoxGeometry(1, 1, 1)
    for (const who of ROSTER) this.model(who.id, who).root.visible = false
  }
  model(key, who) {
    if (!this.models[key]) {
      this.models[key] = new Player(`skins/${who.skin}.png`, who.slim)
      this.scene.add(this.models[key].root)
    }
    return this.models[key]
  }

  // ---- set up two fighters. demo: only the first one attacks, and nobody is knocked out ----
  start(ids, demo = false) {
    this.jobs = []
    this.world.clear()
    this.live.forEach((p) => { p.s.visible = false; this.free.push(p) })
    this.live = []
    for (const m of Object.values(this.models)) m.root.visible = false
    this.demo = demo
    this.done = false
    this.f = ids.map((id, i) => {
      const who = ROSTER.find((r) => r.id === id)
      const m = this.model(id + (i && ids[0] === ids[1] ? '-twin' : ''), who)
      m.root.visible = true
      m.tilt.rotation.set(0, 0, 0)
      m.tilt.position.set(0, 0, 0)
      m.hurt(false)
      m.guard = m.brace = m.raise = 0
      m.swing = 1
      m.hold(0, MAIN[who.style])
      m.hold(1, OFF[who.style] ?? 'totem_of_undying')
      return {
        i, who, m, pos: V((i ? 1 : -1) * 2.6), vel: V(), yaw: 0, goal: null, speed: 0,
        ground: true, hp: 20, totem: 1, red: 0, stun: 0, dead: false, safe: 0, top: 0,
      }
    })
    const [a, b] = this.f
    a.foe = b
    b.foe = a
    this.f.forEach((f) => this.face(f))
    this.on.bars(this.f)
    this.run(this.direct())
  }
  run(gen) { this.jobs.push({ gen, wait: 0 }) }
  face(f) { f.yaw = Math.atan2(-(f.foe.pos.x - f.pos.x), -(f.foe.pos.z - f.pos.z)) }

  // ---- who attacks next ----
  * direct() {
    yield 0.5
    let turn = Math.random() < 0.5 ? 0 : 1
    while (!this.done) {
      const a = this.f[this.demo ? 0 : turn]
      const b = a.foe
      this.run(this.dodge(b))
      yield* this[a.who.style](a, b)
      if (this.done) return
      a.goal = null
      a.m.hold(0, MAIN[a.who.style])
      a.m.guard = a.who.style === 'axe' ? 1 : 0
      if (this.demo) b.hp = Math.min(20, b.hp + 12), this.on.bars(this.f)
      yield* this.circle(a, b, rnd(0.35, 0.7))
      a.m.guard = 0
      turn = Math.random() < 0.8 ? 1 - turn : turn
    }
  }
  // the one being attacked keeps moving
  * dodge(b) {
    const t0 = this.time
    const side = Math.random() < 0.5 ? 1 : -1
    if (b.who.style === 'axe' && !this.demo) b.m.guard = Math.random() < 0.6 ? 1 : 0
    while (this.time - t0 < 1.1 && !b.dead) { this.strafe(b, side, 2.6, 3.4); yield 0 }
    b.goal = null
    b.m.guard = 0
  }
  * circle(a, b, secs) {
    const t0 = this.time
    while (this.time - t0 < secs) { this.strafe(a, 1, 3, 4); this.strafe(b, 1, 3, 4); yield 0 }
    a.goal = b.goal = null
  }
  strafe(f, side, speed, keep) {
    const d = f.pos.clone().sub(f.foe.pos).setY(0)
    const far = d.length() || 1
    d.normalize()
    const goal = f.foe.pos.clone().addScaledVector(d.applyAxisAngle(V(0, 1, 0), side * 0.5), far + (keep - far) * 0.5)
    this.go(f, goal, speed)
  }
  go(f, to, speed) { f.goal = to.clone().setY(0); f.speed = speed }
  * chase(a, b, reach, speed = 6.4, limit = 1.6) {
    const t0 = this.time
    while (flat(a.pos, b.pos) > reach && this.time - t0 < limit) { this.go(a, b.pos, speed); yield 0 }
    a.goal = null
  }
  * use(a, item) { a.m.hold(0, item); yield 0.09; a.m.swing = 0 }

  // ---- landing a hit ----
  hit(a, b, { dmg, push = 6, up = 5, big = false, crit = false, breaks = false, say, from }) {
    if (b.dead || this.done) return false
    const at = b.pos.clone().setY(b.pos.y + 1.1)
    const dir = b.pos.clone().sub(from ?? a.pos).setY(0)
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 0)
    dir.normalize()
    if (b.m.guard && !from) {
      if (!breaks) {
        this.on.say('Blocked', at, '#fff')
        this.burst('enchanted_hit', at, 6, { color: 0xffffff, v: 4 })
        b.vel.addScaledVector(dir, 2)
        this.on.stop(0.05)
        return false
      }
      b.m.guard = 0
      say = 'Shield down'
      dmg *= 0.4
    }
    b.hp -= dmg * a.who.power * rnd(0.88, 1.12)
    b.red = 0.35
    b.stun = 0.28
    b.vel.set(dir.x * push, up, dir.z * push)
    b.ground = false
    if (b.who.style === 'axe' && up > 7) b.clutch = true
    this.burst('damage', at, Math.min(8, Math.ceil(dmg / 1.5)), { v: 3, size: 0.2 })
    if (crit) this.burst('critical_hit', at, 16, { v: 7, size: 0.24, color: 0xffe9a8 })
    if (say) this.on.say(say, at, a.who.color, big)
    this.on.stop(big ? 0.13 : 0.06)
    this.on.shake(big ? 0.55 : crit ? 0.26 : 0.14)
    if (big) this.on.flash(a.who.color)
    if (b.hp <= 0) this.pop(b, a)
    this.on.bars(this.f)
    return true
  }
  pop(b, a) {
    if (this.demo) { b.hp = 14 } else if (b.totem) { b.totem = 0; b.hp = 10 } else {
      b.hp = 0
      b.dead = true
      this.done = true
      b.goal = a.goal = null
      a.m.guard = b.m.guard = a.m.brace = b.m.brace = 0
      this.on.say('KO', b.pos.clone().setY(2.2), a.who.color, true)
      this.run(this.end(a, b))
      return
    }
    // totem of undying: green and gold sparks, and the totem flies up
    this.on.say('Totem pop', b.pos.clone().setY(b.pos.y + 2.4), '#ffe14a', true)
    const at = b.pos.clone().setY(b.pos.y + 1.2)
    for (const c of [0xffe14a, 0x6be34a, 0xc9f25a]) this.burst('glitter', at, 22, { v: 9, size: 0.26, color: c, life: 1.3 })
    if (!this.demo && b.who.style !== 'axe') b.m.hold(1, null)
    this.run(this.floatTotem(b))
  }
  * floatTotem(b) {
    const m = itemMesh('totem_of_undying')
    m.scale.setScalar(0.07)
    this.world.add(m)
    b.safe = 0.5
    for (let t0 = this.time, t = 0; t < 1; t = (this.time - t0) / 0.9) {
      m.position.set(b.pos.x, b.pos.y + 2.2 + t * 1.4, b.pos.z)
      m.rotation.y = t * 14
      m.scale.setScalar(0.07 * Math.min(1, (1 - t) * 4))
      yield 0
    }
    this.world.remove(m)
  }
  * end(a, b) {
    yield 1
    this.burst('generic', b.pos.clone().setY(0.4), 26, { v: 2, size: 0.45, color: 0xffffff, float: true })
    b.m.root.visible = false
    for (let i = 0; i < 4; i++) { if (a.ground) a.vel.y = 6.5; a.m.swing = 0; yield 0.62 }
    this.on.over(a, b)
  }

  // ---- thrown things ----
  * toss(item, from, to, secs, arc) {
    const m = itemMesh(item)
    m.scale.setScalar(0.035)
    this.world.add(m)
    for (let t0 = this.time, t = 0; t < 1; t = (this.time - t0) / secs) {
      m.position.lerpVectors(from, to, t)
      m.position.y += Math.sin(t * Math.PI) * arc
      m.rotation.set(t * 9, t * 7, 0)
      yield 0
    }
    this.world.remove(m)
  }
  eye(a) { return a.pos.clone().setY(a.pos.y + 1.5) }

  // ---- styles ----
  // Crystal: pearl in, obsidian down, crystal on it, hit it, repeat
  * crystal(a, b) {
    if (flat(a.pos, b.pos) > 3.2) {
      yield* this.use(a, 'ender_pearl')
      const to = b.pos.clone().add(V(rnd(-1, 1), 0, rnd(-1, 1)).setLength(2.6)).setY(0)
      this.keep(to)
      yield* this.toss('ender_pearl', this.eye(a), to, 0.32, 1.2)
      this.burst('glitter', this.eye(a), 14, { color: 0xc04dff, v: 3 })
      a.pos.copy(to)
      this.on.say('Pearl', this.eye(a), a.who.color)
      this.burst('glitter', this.eye(a), 14, { color: 0xc04dff, v: 3 })
    }
    for (let n = 0; n < 3 && !this.done; n++) {
      yield* this.chase(a, b, 3.4, 7, 0.7)
      const mid = a.pos.clone().lerp(b.pos, 0.62)
      const spot = V(Math.round(mid.x), 0.5, Math.round(mid.z))
      yield* this.use(a, 'obsidian')
      const block = new T.Mesh(this.cube, blockMat('obsidian'))
      block.castShadow = block.receiveShadow = true
      block.position.copy(spot)
      this.world.add(block)
      yield 0.1
      yield* this.use(a, 'end_crystal')
      const crystal = makeCrystal()
      crystal.position.copy(spot).setY(1)
      this.world.add(crystal)
      const t0 = this.time
      while (this.time - t0 < 0.13) { crystal.userData.spin(this.time); yield 0 }
      yield* this.use(a, 'netherite_sword')
      yield 0.03
      this.world.remove(crystal)
      this.boom(spot.clone().setY(1.6))
      const close = flat(b.pos, spot) < 3.6
      if (close) this.hit(a, b, { dmg: 5.3, push: 7, up: 8.5, say: n === 2 ? 'Triple crystal' : 'Crystal', big: n === 2, from: spot })
      else this.on.shake(0.3)
      a.vel.addScaledVector(a.pos.clone().sub(spot).setY(0).normalize(), 3)
      this.run(this.crumble(block))
      yield 0.34
    }
  }
  * crumble(block) {
    yield 1.1
    for (let t0 = this.time, t = 0; t < 1; t = (this.time - t0) / 0.2) { block.scale.setScalar(1 - t); yield 0 }
    this.world.remove(block)
  }
  boom(at) {
    for (let i = 0; i < 9; i++) this.spark('explosion', at.clone().add(V(rnd(-1.3, 1.3), rnd(-0.6, 1.2), rnd(-1.3, 1.3))), V(), { size: rnd(1.4, 2.6), life: rnd(0.35, 0.6), color: 0xf2e6ff })
    this.burst('generic', at, 14, { v: 8, size: 0.4, color: 0xd9b8ff, float: true })
  }

  // Mace: wind charge at the feet, up, then drop on them. Wind Burst throws the mace player up again
  * mace(a, b) {
    yield* this.chase(a, b, 5.5, 6, 0.8)
    a.m.pitch = 1
    yield* this.use(a, 'wind_charge')
    yield 0.05
    a.m.pitch = 0
    this.gust(a.pos)
    this.on.say('Wind charge', this.eye(a), '#fff')
    a.vel.y = 15
    a.ground = false
    a.safe = 9
    for (let n = 0; n < 2 && !this.done; n++) {
      yield 0.15
      a.m.hold(0, 'mace')
      while (a.vel.y > 0) { this.home(a, b, 4); yield 0 }
      a.m.pitch = 0.9
      while (!a.ground && a.pos.y > b.pos.y + 1.7) { this.home(a, b, 11); a.vel.y -= 0.35; yield 0 }
      a.m.swing = 0
      yield 0.04
      a.m.pitch = 0
      if (flat(a.pos, b.pos) > 2.4) { this.on.say('Miss', this.eye(a), '#fff'); break }
      const blocks = Math.max(1, Math.round(a.top - b.pos.y))
      this.gust(b.pos)
      this.hit(a, b, { dmg: Math.min(13, 5.7 + blocks), push: 5, up: 7.5, big: true, crit: true, say: n ? 'Again!' : 'Smash' })
      if (n || Math.random() < 0.35) break
      a.vel.y = 13
      a.ground = false
      a.top = 0
    }
    a.vel.x = a.vel.z = 0
    while (!a.ground) yield 0
    a.safe = 0
  }
  home(a, b, k) {
    const d = b.pos.clone().sub(a.pos)
    const far = Math.hypot(d.x, d.z)
    const v = Math.min(k, far * 5)
    a.vel.x = far ? d.x / far * v : 0
    a.vel.z = far ? d.z / far * v : 0
  }
  gust(pos) {
    const at = pos.clone().setY(pos.y + 0.4)
    this.spark('gust', at, V(), { size: 3.4, life: 0.5, color: 0xffffff })
    for (let i = 0; i < 16; i++) {
      const r = i / 16 * Math.PI * 2
      this.spark('generic', at, V(Math.cos(r) * 8, 1, Math.sin(r) * 8), { size: 0.35, life: 0.45, float: true })
    }
  }

  // Axe and shield: walk in behind the shield, then jump and hit on the way down
  * axe(a, b) {
    a.m.guard = 1
    yield* this.chase(a, b, 3, 4.4, 1.4)
    for (let n = 0; n < 2 && !this.done; n++) {
      yield* this.chase(a, b, 2.9, 6.5, 0.6)
      a.m.guard = 0
      a.vel.y = 8.4
      a.ground = false
      while (a.vel.y > -1) { this.home(a, b, 4); yield 0 }
      a.m.swing = 0
      yield 0.06
      a.vel.x = a.vel.z = 0
      if (flat(a.pos, b.pos) < 3.2) this.hit(a, b, { dmg: 7, push: 7, up: 5.5, crit: true, breaks: true, big: n === 1, say: 'Axe crit' })
      a.m.guard = 1
      yield 0.62 // an axe needs about a second to recharge
    }
  }

  // Spear: lower it and charge, the speed does the damage, then jab
  * spear(a, b) {
    const away = a.pos.clone().sub(b.pos).setY(0).normalize()
    const back = b.pos.clone().addScaledVector(away, 7)
    this.keep(back)
    const t0 = this.time
    while (flat(a.pos, back) > 0.6 && this.time - t0 < 0.6) { this.go(a, back, 7.5); yield 0 }
    a.goal = null
    a.m.brace = 1
    yield 0.16
    const t1 = this.time
    while (flat(a.pos, b.pos) > 2.7 && this.time - t1 < 1) { this.home(a, b, 15); a.m.pace = 1.4; yield 0 }
    if (flat(a.pos, b.pos) <= 3) this.hit(a, b, { dmg: 11.5, push: 11, up: 6, big: true, crit: true, say: 'Charge' })
    a.vel.multiplyScalar(0.3)
    yield 0.2
    a.m.brace = 0
    for (let n = 0; n < 2 && !this.done; n++) {
      yield* this.chase(a, b, 3.6, 7.5, 0.7)
      a.m.swing = 0
      a.vel.addScaledVector(b.pos.clone().sub(a.pos).setY(0).normalize(), 5)
      yield 0.08
      if (flat(a.pos, b.pos) < 4.2) this.hit(a, b, { dmg: 4.8, push: 5, up: 4, say: 'Jab' })
      yield 0.34
    }
  }

  // Sword: sprint, hit, reset the sprint, hit again before they land
  * sword(a, b, hits = 4) {
    for (let n = 0; n < hits && !this.done; n++) {
      yield* this.chase(a, b, 2.7, 8, 0.8)
      const last = n === hits - 1
      if (last) { a.vel.y = 7.6; a.ground = false; while (a.vel.y > -1) { this.home(a, b, 6); yield 0 } }
      a.m.swing = 0
      yield 0.05
      if (flat(a.pos, b.pos) < 3.4) {
        const mid = a.pos.clone().lerp(b.pos, 0.55).setY(a.pos.y + 1.1)
        this.spark('sweep', mid, V(), { size: 2, life: 0.22 })
        this.hit(a, b, { dmg: (last ? 6 : 3) * (hits > 3 ? 1.06 : 0.82), push: last ? 9 : 5.5, up: last ? 6 : 4.4, crit: last, big: last && hits > 3, say: last ? 'Crit' : n ? `${n + 1} hit` : null })
      }
      this.strafe(a, n % 2 ? 1 : -1, 5, 3.4)
      yield 0.2
    }
  }

  // Netherite pot: a sword combo, then a healing potion at the feet while they are knocked back
  * pot(a, b) {
    yield* this.sword(a, b, 3)
    if (this.done || (a.hp > 14 && !this.demo)) return
    a.goal = null
    a.m.pitch = 1.3
    for (let n = 0; n < 2; n++) {
      yield* this.use(a, 'splash_potion')
      yield* this.toss('splash_potion', this.eye(a), a.pos.clone(), 0.16, 0)
      this.burst('glitter', a.pos.clone().setY(0.3), 26, { v: 5, size: 0.24, color: 0xff3a5a, life: 0.8 })
      a.hp = Math.min(20, a.hp + 8) // Healing II gives back up to four hearts
      this.on.bars(this.f)
      if (!n) this.on.say('Heal', this.eye(a), '#ff6d86')
      if (a.hp > 14) break
      yield 0.14
    }
    a.m.pitch = 0
  }

  // ---- particles ----
  burst(name, at, n, { v = 5, ...o } = {}) {
    for (let i = 0; i < n; i++) this.spark(name, at, V(rnd(-1, 1), rnd(-0.4, 1.2), rnd(-1, 1)).normalize().multiplyScalar(v * rnd(0.4, 1)), o)
  }
  spark(name, at, vel, { size = 0.3, life = 0.6, color = 0xffffff, float = false } = {}) {
    let p = this.free.pop()
    if (!p) {
      if (this.live.length > 260) return
      p = { s: new T.Sprite(new T.SpriteMaterial({ transparent: true, depthWrite: false })) }
      this.scene.add(p.s)
    }
    Object.assign(p, { name, vel: vel.clone(), life, age: 0, size, float })
    p.s.visible = true
    p.s.position.copy(at)
    p.s.material.map = this.maps[name][0]
    p.s.material.color.set(color)
    p.s.scale.setScalar(size)
    this.live.push(p)
  }

  keep(p) {
    const r = Math.hypot(p.x, p.z)
    if (r > SIZE) { p.x *= SIZE / r; p.z *= SIZE / r }
  }

  // ---- one step of time ----
  step(dt) {
    this.time += dt
    for (const j of [...this.jobs]) {
      j.wait -= dt
      if (j.wait > 0) continue
      const r = j.gen.next()
      if (r.done) this.jobs = this.jobs.filter((x) => x !== j)
      else j.wait = r.value
    }
    for (const f of this.f) this.move(f, dt)
    for (const p of this.live) {
      p.age += dt
      const k = p.age / p.life
      if (k >= 1) { p.s.visible = false; continue }
      if (p.float) p.vel.multiplyScalar(1 - 4 * dt)
      else if (p.vel.lengthSq()) p.vel.y -= 16 * dt
      p.s.position.addScaledVector(p.vel, dt)
      if (p.s.position.y < 0.05) { p.s.position.y = 0.05; p.vel.set(p.vel.x * 0.5, 0, p.vel.z * 0.5) }
      const frames = this.maps[p.name]
      // smoke and glitter play their frames backwards, like in the game
      const back = p.name === 'generic' || p.name === 'glitter'
      const n = Math.min(frames.length - 1, Math.floor((back ? 1 - k : k) * frames.length))
      p.s.material.map = frames[n]
    }
    this.live = this.live.filter((p) => { if (p.age < p.life) return true; this.free.push(p); return false })
  }
  move(f, dt) {
    const { m, pos, vel } = f
    f.stun -= dt
    f.safe -= dt
    if (f.ground) {
      let [wx, wz] = [0, 0]
      if (f.goal && f.stun <= 0 && !f.dead) {
        const d = f.goal.clone().sub(pos).setY(0)
        const far = d.length()
        if (far > 0.15) { d.multiplyScalar(Math.min(f.speed, far * 8) / far); wx = d.x; wz = d.z }
      }
      const k = 1 - Math.exp(-14 * dt)
      if (!m.brace) { vel.x += (wx - vel.x) * k; vel.z += (wz - vel.z) * k }
    } else vel.y -= G * dt
    pos.addScaledVector(vel, dt)
    this.keep(pos)
    f.top = Math.max(f.top, pos.y)
    // bodies don't overlap
    const gap = flat(pos, f.foe.pos)
    if (gap < 0.9 && gap > 0.001 && Math.abs(pos.y - f.foe.pos.y) < 1.8) {
      const s = (0.9 - gap) / gap * 0.5
      pos.x += (pos.x - f.foe.pos.x) * s
      pos.z += (pos.z - f.foe.pos.z) * s
    }
    // Dream's water bucket: placed just before landing
    if (f.clutch && vel.y < -4 && pos.y < 1.3) { f.clutch = false; if (!f.dead) this.run(this.water(f)) }
    if (pos.y <= 0) {
      if (!f.ground && vel.y < -9) this.burst('generic', pos.clone().setY(0.1), 8, { v: 3, size: 0.3, float: true })
      pos.y = 0
      vel.y = 0
      f.ground = true
      f.top = 0
    }
    if (!f.dead) this.turn(f, dt)
    else {
      m.tilt.rotation.z = Math.min(Math.PI / 2, m.tilt.rotation.z + dt * 5)
      f.red = 1
    }
    m.pace = f.ground ? Math.min(1, Math.hypot(vel.x, vel.z) / 5.6) : 0.15
    f.red -= dt
    m.hurt(f.red > 0)
    m.root.position.copy(pos)
    m.root.rotation.y = f.yaw
    m.pose(dt)
  }
  turn(f, dt) {
    const want = Math.atan2(-(f.foe.pos.x - f.pos.x), -(f.foe.pos.z - f.pos.z))
    let d = want - f.yaw
    d = Math.atan2(Math.sin(d), Math.cos(d))
    f.yaw += d * (1 - Math.exp(-16 * dt))
  }
  * water(f) {
    const was = f.m.held[0]
    f.m.hold(0, 'water_bucket')
    f.m.swing = 0
    this.on.say('Water clutch', this.eye(f), '#7fd0ff')
    const w = new T.Mesh(this.cube, this.waterMat)
    w.position.set(f.pos.x, 0.44, f.pos.z)
    this.world.add(w)
    for (let t0 = this.time, t = 0; t < 1; t = (this.time - t0) / 0.7) {
      const s = 1 + Math.min(1, t * 3) * 1.6
      w.scale.set(s, Math.max(0.02, 0.88 * (1 - t)), s)
      w.position.y = w.scale.y / 2
      yield 0
    }
    this.world.remove(w)
    if (f.m.held[0] === 'water_bucket') f.m.hold(0, was)
  }
}

import * as T from './lib/three.js'
import { setupShared, loadItem, loaded, blockMat } from './models.js'
import { Fight } from './fight.js'
import { ROSTER } from './roster.js'

const root = document.documentElement
const $ = (s, el = document) => el.querySelector(s)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const phone = matchMedia('(max-width: 800px)')
const pauseBtn = $('.pause')
const hud = $('.hud')
const calls = $('.calls')
const status = $('.pick [role=status]')
const sections = [...document.querySelectorAll('main > section')]
if (!calm) root.classList.add('live')

// ---- stage ----
const canvas = $('#stage')
let renderer
try { renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }) } catch {
  pauseBtn.hidden = true
  hud.hidden = true
  $('.corners').hidden = true
  root.classList.remove('live')
  throw new Error('This browser has no 3D graphics, so only the text is shown.')
}
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(42, 1, 0.1, 120)
scene.add(new T.HemisphereLight(0xffffff, 0x8a8a9a, 2.1))
const sun = new T.DirectionalLight(0xffffff, 2.4)
sun.position.set(7, 16, 9)
sun.castShadow = true
sun.shadow.mapSize.set(1024, 1024)
Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 40 })
sun.shadow.bias = -0.002
scene.add(sun)
setupShared()

// a round floor made of real blocks
const floors = []
{
  const spots = []
  for (let x = -11; x <= 11; x++) for (let z = -11; z <= 11; z++) {
    const r = Math.hypot(x, z)
    if (r <= 10.6) spots.push([x, z, r > 9.4])
  }
  const geo = new T.BoxGeometry(1, 1, 1)
  for (const edge of [false, true]) {
    const list = spots.filter((s) => s[2] === edge)
    const floor = new T.InstancedMesh(geo, blockMat(edge ? 'deepslate_bricks' : 'deepslate_tiles'), list.length)
    list.forEach(([x, z], i) => floor.setMatrixAt(i, new T.Matrix4().makeTranslation(x, -0.5, z)))
    floor.receiveShadow = true
    scene.add(floor)
    floors.push(floor)
  }
}

// ---- impact: stop, shake, silhouette, words ----
let stop = 0
let shake = 0
let flash = 0
let lastFlash = -9
const black = new T.MeshBasicMaterial({ color: 0x000000, side: T.DoubleSide })
const live = []
const on = {
  stop(s) { if (!calm) stop = Math.max(stop, s) },
  shake(s) { if (!calm) shake = Math.max(shake, s) },
  // at most one every 1.2 seconds, to stay well under the limit for flashing content
  flash() { const now = performance.now() / 1000; if (!calm && now - lastFlash > 1.2) { flash = 0.075; lastFlash = now } },
  say(text, at, color, big = false) {
    const el = document.createElement('b')
    el.textContent = text
    if (big) el.className = 'big'
    el.style.setProperty('--c', color)
    calls.append(el)
    live.push({ el, at: at.clone(), age: 0, big, lean: Math.random() * 16 - 8 })
    if (live.length > 7) live.shift().el.remove()
  },
  bars(f) { f.forEach(drawBar) },
  over(a) {
    if (mode === 'pick') status.textContent = `${a.who.name} wins.`
    if (mode === 'match') start(randomPair())
    else if (mode === 'pick') start(chosen)
  },
}
const sides = [$('.left'), $('.right')]
sides.forEach((s) => { $('.hearts', s).innerHTML = '<span></span>'.repeat(10) })
const lastHp = [20, 20]
function drawBar(f) {
  const el = sides[f.i]
  const name = $('b', el)
  if (name.dataset.id !== f.who.id) {
    name.dataset.id = f.who.id
    name.innerHTML = `${f.who.name}<img src="mc/item/totem_of_undying.png" alt="">`
    el.style.setProperty('--c', f.who.color)
  }
  $('img', name).className = f.totem ? '' : 'gone'
  const hp = Math.ceil(Math.max(0, f.hp))
  ;[...$('.hearts', el).children].forEach((h, i) => { h.className = hp >= i * 2 + 2 ? 'full' : hp === i * 2 + 1 ? 'half' : '' })
  if (hp < lastHp[f.i] && !calm) { el.classList.remove('ouch'); void el.offsetWidth; el.classList.add('ouch') }
  lastHp[f.i] = hp
}

// ---- camera ----
const eye = { x: 0, y: 1.3, z: 0, far: 11, turn: 0, sx: 0, sy: 0 }
function aim(dt, snap) {
  const [a, b] = fight.f
  const k = (s) => (snap ? 1 : 1 - Math.exp(-s * dt))
  const wide = innerWidth / innerHeight
  const high = Math.max(a.pos.y, b.pos.y)
  const gap = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)
  eye.x += ((a.pos.x + b.pos.x) / 2 - eye.x) * k(5)
  eye.z += ((a.pos.z + b.pos.z) / 2 - eye.z) * k(5)
  eye.y += (1.1 + high * 0.42 - eye.y) * k(6)
  // stay side-on, taking the short way round
  let want = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z) + Math.PI / 2
  let d = want - eye.turn
  d = Math.atan2(Math.sin(d), Math.cos(d))
  if (Math.abs(d) > Math.PI / 2) d -= Math.sign(d) * Math.PI
  eye.turn += d * k(1.6)
  // far enough back that both fighters fit, also on a narrow phone
  const need = Math.max(5.4 + gap * 0.5 + high * 0.75, Math.min(19, (gap + 1.9) / (0.77 * wide * (mode === 'demo' && !phone.matches ? 0.62 : 1))))
  eye.far += (need - eye.far) * k(4)
  const j = shake * shake * 1.6
  camera.position.set(
    eye.x + Math.sin(eye.turn) * eye.far + (Math.random() - 0.5) * j,
    eye.y + eye.far * 0.13 + (Math.random() - 0.5) * j,
    eye.z + Math.cos(eye.turn) * eye.far + (Math.random() - 0.5) * j,
  )
  camera.lookAt(eye.x, eye.y, eye.z)
  // leave room for the text: right of it on a wide screen, above it on a phone
  const demo = mode === 'demo'
  eye.sx += ((demo && !phone.matches ? -0.2 : 0) - eye.sx) * k(5)
  eye.sy += ((demo && phone.matches ? 0.14 : demo ? -0.13 : mode === 'pick' ? 0.1 : mode === 'match' ? -0.05 : 0) - eye.sy) * k(5)
  const [w, h] = [innerWidth, innerHeight]
  camera.setViewOffset(w, h, eye.sx * w, eye.sy * h, w, h)
}
function fit() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone.matches ? 1.75 : 2))
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}

// ---- which fight is on ----
let fight
let mode = 'match'
let chosen = ['clownpierce', 'marlowww']
const randomPair = () => {
  const a = ROSTER[Math.floor(Math.random() * ROSTER.length)]
  const rest = ROSTER.filter((r) => r !== a)
  return [a.id, rest[Math.floor(Math.random() * rest.length)].id]
}
function start(ids, demo = false) {
  live.splice(0).forEach((c) => c.el.remove())
  fight.start(ids, demo)
  aim(0, true)
}
let current = null
function enter(section) {
  if (section === current) return
  const first = !current
  current = section
  sections.forEach((s) => s.classList.toggle('on', s === section))
  const { bg, ink } = section.dataset
  mode = section.dataset.mode
  hud.classList.toggle('off', mode === 'demo')
  root.style.setProperty('--ink', ink)
  $('meta[name=theme-color]').content = bg
  // the floor picks up some of the section's color
  for (const f of floors) f.material.color.set(bg).lerp(new T.Color(0xffffff), mode === 'pick' ? 1 : 0.35).multiplyScalar(1.5)
  if (first || calm) root.style.setProperty('--bg', bg)
  else {
    // the new color cuts across the screen
    const w = document.createElement('div')
    w.className = 'wash'
    w.style.background = bg
    document.body.prepend(w)
    w.animate({ clipPath: ['polygon(0 0, 0 0, -30% 100%, -30% 100%)', 'polygon(0 0, 130% 0, 100% 100%, -30% 100%)'] }, { duration: 420, easing: 'cubic-bezier(.3, .8, .2, 1)' })
      .onfinish = () => { root.style.setProperty('--bg', bg); w.remove() }
  }
  if (mode === 'demo') start([section.dataset.who, section.dataset.foe], true)
  else start(mode === 'pick' ? chosen : first ? ['clownpierce', 'marlowww'] : randomPair())
  if (paused) still()
}

// ---- loop ----
let paused = calm
let last = 0
let slow = 1
const p = new T.Vector3()
function render() {
  // on the hardest hits, everything but the fighters drops out for a moment
  const hard = flash > 0
  scene.overrideMaterial = hard ? black : null
  floors.forEach((f) => { f.visible = !hard })
  fight.live.forEach((q) => { q.s.visible = !hard })
  root.classList.toggle('hard', hard)
  renderer.render(scene, camera)
}
function words(dt) {
  for (const c of [...live]) {
    c.age += dt
    const t = c.age / (c.big ? 1 : 0.75)
    if (t >= 1) { c.el.remove(); live.splice(live.indexOf(c), 1); continue }
    p.copy(c.at).project(camera)
    const half = c.el.offsetWidth / 2 + 8
    const x = Math.min(innerWidth - half, Math.max(half, (p.x + 1) / 2 * innerWidth))
    const y = Math.max(90, (1 - p.y) / 2 * innerHeight - t * 40)
    const s = calm ? 1 : 1 + Math.max(0, 1 - c.age / 0.12) * 1.3
    c.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${c.lean}deg) scale(${s})`
    c.el.style.opacity = t > 0.75 ? (1 - t) * 4 : 1
  }
}
function tick(now) {
  if (paused) return
  requestAnimationFrame(tick)
  const real = Math.min(0.05, (now - last) / 1000)
  last = now
  let dt = real
  if (stop > 0) { stop -= real; dt = 0 }
  flash -= real
  shake = Math.max(0, shake - real * 1.7)
  // the last blow plays in slow motion
  slow += ((fight.done && fight.f.some((f) => f.dead && !f.ground) && !calm ? 0.25 : 1) - slow) * (1 - Math.exp(-14 * real))
  dt *= slow
  for (let left = dt; left > 0.0001; left -= 1 / 90) fight.step(Math.min(left, 1 / 90))
  aim(real)
  words(real)
  render()
}
function still() { for (let i = 0; i < 20; i++) fight.f.forEach((f) => fight.move(f, 1 / 60)); aim(0, true); render() }
function setPaused(v) {
  paused = v
  pauseBtn.textContent = v ? 'Play' : 'Pause'
  if (!v) { last = performance.now(); requestAnimationFrame(tick) }
}
pauseBtn.addEventListener('click', () => setPaused(!paused))

// ---- pick two ----
document.querySelectorAll('.row').forEach((row, side) => {
  row.append(...ROSTER.map((r) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.title = `${r.name}: ${r.word}`
    b.setAttribute('aria-label', `${r.name}, ${r.word}`)
    b.setAttribute('aria-pressed', chosen[side] === r.id)
    b.style.setProperty('--skin', `url(skins/${r.skin}.png)`)
    b.style.setProperty('--c', r.color)
    b.addEventListener('click', () => {
      chosen = chosen.map((id, i) => (i === side ? r.id : id))
      for (const x of row.children) x.setAttribute('aria-pressed', x === b)
      start(chosen)
      if (paused) still()
    })
    return b
  }))
})
$('.go').addEventListener('click', () => { status.textContent = ''; start(chosen); if (paused) setPaused(false) })

// ---- go ----
const I = (n) => `mc/item/${n}.png`
await Promise.all([
  ...['netherite_sword', 'netherite_axe', 'mace', 'ender_pearl', 'wind_charge', 'totem_of_undying', 'water_bucket', 'end_crystal'].map((n) => loadItem(n, [I(n)])),
  loadItem('spear', [I('netherite_spear_in_hand')]),
  loadItem('splash_potion', [I('potion_overlay'), I('splash_potion')], '#f82423'),
])
fight = new Fight(scene, on)
await loaded() // skins and blocks first, or the first frames would be black
fit()
addEventListener('resize', () => { fit(); if (paused) still() })
const watch = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) enter(e.target) }, { rootMargin: '-50% 0px -50% 0px' })
sections.forEach((s) => watch.observe(s))
if (!current) enter(sections[0])
setPaused(paused)

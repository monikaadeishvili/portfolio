/**
 * 01 Hello: snow. Small uneven flakes drift down in front of the stage and
 * settle on real edges: the top of the board, every headline letter (its own
 * outline, so an L catches snow on its foot and an H on its crossbar) and the
 * Taste switch. A snowball rests on the board's top edge.
 *
 * It plays with the pointer: moving it stirs the air, brushing a ledge knocks
 * the snow off (it grows back). The snowball can be grabbed and thrown: it
 * bounces off the board's edge, the letters and the switch, shakes their snow
 * loose, and drops back in from above once it has fallen out of the window.
 * Held against settled snow it picks the snow up and grows by that much.
 *
 * One 2-D canvas in the board's own plane, so the camera carries it. It covers
 * just what the window shows and follows the camera down the board; flakes and
 * ledges live in board px. The board is cream, so every white shape carries a
 * thin warm edge. Snow belongs to the designed state: it leaves with taste.
 * Never mounted for reduced motion (the static page has no live canvas).
 */
import { offsetIn } from '../../../scene/layout'
import { unproject, type Geo } from '../../camera'
import { live } from '../../loop'
import { clamp, clamp01, registerFx, smooth, type FxEnv } from '../../runtime'
import { taste, tasteFx } from './taste'

const FONT = "'Big Shoulders Display Variable'"
const SNOW = '#fffefb'
const EDGE = 'rgb(92 58 34 / 0.42)'
const SHADE = 'rgb(92 58 34 / 0.34)'
/** column width of a ledge (board px) */
const STEP = 2
/** the canvas reaches this far past the window; flakes fade out over it */
const PAD = 110
/** seconds for a bare ledge to fill */
const GROW_S = 7
/** canvas pixel budget: soft shapes do not need full retina */
const MAX_PX = 2.4e6

interface Ledge {
  x0: number
  /** surface height per column */
  top: Float32Array
  /** full depth per column (shape × taper × unevenness) */
  full: Float32Array
  /** how much of it lies there now: 0 bare … 1 full … 1.4 freshly landed */
  m: Float32Array
}
interface Flake {
  x: number
  y: number
  vx: number
  vy: number
  /** nearness 0..1: size, speed and opacity go together */
  z: number
  size: number
  ph: number
  k: number
}
interface Puff {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
}
interface Ball {
  /** centre (board px) and speed (board px/s) */
  x: number
  y: number
  vx: number
  vy: number
  /** radius, easing toward the size its gathered snow gives it */
  r: number
  to: number
  /** the size it starts from */
  r0: number
  rot: number
  /** lying on something */
  rest: boolean
  held: boolean
  /** landing squash, 1 → 0 */
  sq: number
}

const wave = (x: number, s: number) => 0.5 + 0.5 * (0.55 * Math.sin(x * 0.021 + s) + 0.3 * Math.sin(x * 0.057 + s * 2.3) + 0.15 * Math.sin(x * 0.16 + s * 4.1))

/** an uneven round-ish outline, radius ~1 */
function blob(path: Path2D | CanvasRenderingContext2D, cx: number, cy: number, r: number, seed: number, rough: number, rot = 0, N = 14) {
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2
    const k = r * (1 + rough * (0.6 * Math.sin(a * 2 + seed) + 0.4 * Math.sin(a * 3 + seed * 1.7)))
    const x = cx + Math.cos(a + rot) * k
    const y = cy + Math.sin(a + rot) * k
    if (i) path.lineTo(x, y)
    else path.moveTo(x, y)
  }
}

/** a few flake shapes, each drawn once with a soft warm shade around it */
function makeSprites() {
  return Array.from({ length: 8 }, (_, i) => {
    const c = document.createElement('canvas')
    c.width = c.height = 48
    const x = c.getContext('2d')!
    x.translate(24, 24)
    x.rotate(i * 0.9)
    x.scale(1, 0.78 + (i % 3) * 0.1)
    x.beginPath()
    blob(x, 0, 0, 14, i * 1.9, 0.14)
    x.closePath()
    x.shadowColor = 'rgb(92 58 34 / 0.62)'
    x.shadowBlur = 11
    x.shadowOffsetY = 2
    x.fillStyle = SNOW
    x.fill()
    return c
  })
}

export function mountSnow(board: HTMLElement) {
  const host = board.querySelector<HTMLElement>('.h-snow')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!host || !ctx) return () => {}
  host.appendChild(canvas)
  const sprites = makeSprites()

  let geo: Geo | null = null
  let disposed = false
  /** canvas size (board px) and backing scale */
  let W = 1
  let H = 1
  let K = 1
  /** canvas origin (board px) */
  let ox = 0
  let oy = 0

  let ledges: Ledge[] = []
  /** column → the ledges over it (index into the ledge) */
  let cols = new Map<number, { l: Ledge; i: number }[]>()
  let flakes: Flake[] = []
  const puffs: Puff[] = []
  let ball: Ball | null = null

  /* ------------------------------------------------------------ ledges */

  /** split a height profile wherever it jumps or gets too steep to hold snow */
  const addProfile = (x0: number, ys: ArrayLike<number>, depth: number, seed: number) => {
    let a = 0
    const n = ys.length
    const out: Ledge[] = []
    const flush = (b: number) => {
      const len = b - a
      if (len >= 3) {
        const d = Math.min(depth, 1.5 + len * STEP * 0.3)
        const l: Ledge = { x0: x0 + a * STEP, top: new Float32Array(len), full: new Float32Array(len), m: new Float32Array(len) }
        // rounded shoulders at both ends, uneven in between
        const sh = Math.min(len / 2, (d * 1.1) / STEP)
        for (let i = 0; i < len; i++) {
          const e = clamp01((Math.min(i, len - 1 - i) + 0.4) / sh)
          l.top[i] = ys[a + i]
          l.full[i] = d * Math.sqrt(1 - (1 - e) * (1 - e)) * (0.62 + 0.38 * wave(l.x0 + i * STEP, seed))
        }
        out.push(l)
      }
      a = b
    }
    for (let i = 1; i <= n; i++) {
      const bad = i === n || !Number.isFinite(ys[i]) || !Number.isFinite(ys[i - 1]) || Math.abs(ys[i] - ys[i - 1]) > STEP * 1.1
      if (bad) flush(i)
    }
    ledges.push(...out)
    return out
  }

  /** a box with rounded top corners */
  const roundTop = (x: number, y: number, w: number, r: number, depth: number, seed: number) => {
    const n = Math.floor(w / STEP)
    const ys = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const px = (i + 0.5) * STEP
      const d = Math.max(0, r - Math.min(px, w - px))
      ys[i] = y + r - Math.sqrt(Math.max(0, r * r - d * d))
    }
    return addProfile(x, ys, depth, seed)
  }

  const glyphs = document.createElement('canvas')
  const gx = glyphs.getContext('2d', { willReadFrequently: true })!
  const scanned = new Map<string, { dy: Float32Array; asc: number; box: number }>()
  /** topmost ink per column of a letter, relative to its baseline */
  const scan = (ch: string, fs: number, w: number) => {
    const key = `${ch}|${fs}|${w}`
    const hit = scanned.get(key)
    if (hit) return hit
    const h = Math.ceil(fs * 1.4)
    glyphs.width = Math.max(2, Math.ceil(w))
    glyphs.height = h
    gx.font = `900 ${fs}px ${FONT}`
    const base = Math.round(fs * 1.1)
    gx.fillText(ch, 0, base)
    const fm = gx.measureText(ch)
    const px = gx.getImageData(0, 0, glyphs.width, h).data
    const n = Math.floor(glyphs.width / STEP)
    const dy = new Float32Array(n).fill(NaN)
    for (let i = 0; i < n; i++) {
      for (let y = 0; y < h; y++) {
        if (px[(y * glyphs.width + i * STEP + 1) * 4 + 3] > 120) {
          dy[i] = y - base
          break
        }
      }
    }
    const r = { dy, asc: fm.fontBoundingBoxAscent, box: fm.fontBoundingBoxAscent + fm.fontBoundingBoxDescent }
    scanned.set(key, r)
    return r
  }

  const buildLedges = (g: Geo) => {
    const old = ledges
    ledges = []
    const bw = g.boards[0].w
    const small = g.narrow ? 0.62 : 1
    const rad = parseFloat(getComputedStyle(board).getPropertyValue('--h-rad')) || 36
    roundTop(0, 0, bw, rad, 17 * small, 1.3)

    board.querySelectorAll<HTMLElement>('.h-l1 .h-ch, .h-l2 .h-ch').forEach((el, n) => {
      const ch = el.textContent?.toUpperCase() ?? ''
      const o = offsetIn(el, board)
      if (!ch.trim() || o.w < 2) return
      const fs = parseFloat(getComputedStyle(el).fontSize)
      const s = scan(ch, fs, o.w)
      const base = o.y + (o.h - s.box) / 2 + s.asc
      // the hairline stroke around each letter lifts its top a touch
      const lift = fs * 0.012
      addProfile(o.x, Array.from(s.dy, (v) => base + v - lift), fs * 0.1, n * 1.7)
    })
    const sw = board.querySelector<HTMLElement>('.h-sw')
    if (sw) {
      const o = offsetIn(sw, board)
      roundTop(o.x, o.y, o.w, o.h / 2, o.h * 0.17, 5.2)
    }

    // a resize keeps the snow that already lies there
    const kept = old.length > 0 && old.length === ledges.length
    ledges.forEach((l, i) => {
      if (kept) for (let j = 0; j < l.m.length; j++) l.m[j] = old[i].m[Math.min(j, old[i].m.length - 1)] ?? 0
    })
    cols = new Map()
    for (const l of ledges)
      for (let i = 0; i < l.top.length; i++) {
        const c = Math.round(l.x0 / STEP) + i
        const list = cols.get(c)
        if (list) list.push({ l, i })
        else cols.set(c, [{ l, i }])
      }
    if (!ball) {
      const r = g.narrow ? 12 : 21
      ball = { x: bw * (g.narrow ? 0.62 : 0.56), y: -g.boards[0].w * 0.2, vx: 0, vy: 0, r, to: r, r0: r, rot: 0, rest: false, held: false, sq: 0 }
    }
    capsDirty = true
  }

  /* ------------------------------------------------------------ layout */

  const measure = (g: Geo) => {
    geo = g
    let s = 0.3
    g.keys[0].forEach((k) => (s = Math.max(s, k.c.s)))
    W = window.innerWidth / s + PAD * 2
    H = window.innerHeight / s + PAD * 2
    K = Math.min(s * Math.min(window.devicePixelRatio || 1, 2), Math.sqrt(MAX_PX / (W * H)))
    canvas.width = Math.round(W * K)
    canvas.height = Math.round(H * K)
    host.style.width = `${W}px`
    host.style.height = `${H}px`
    const count = Math.round(clamp((W * H) / 13000, 45, 150))
    while (flakes.length < count) {
      const z = Math.pow(Math.random(), 1.5)
      flakes.push({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0, z, size: (g.narrow ? 0.78 : 1) * (4.2 + z * 7.5), ph: Math.random() * 6.28, k: (Math.random() * 8) | 0 })
    }
    flakes.length = count
    buildLedges(g)
  }
  // letter outlines are only right once the headline face is in
  document.fonts?.load(`900 82px ${FONT}`, 'EVERYONE').then(() => {
    if (disposed || !geo) return
    scanned.clear()
    buildLedges(geo)
  })

  /* ----------------------------------------------------------- pointer */

  const ptr = { cx: 0, cy: 0, on: false, x: 0, y: 0, px: 0, py: 0, had: false }
  const onMove = (e: PointerEvent) => {
    ptr.cx = e.clientX
    ptr.cy = e.clientY
    ptr.on = true
  }
  const onEnd = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') ptr.on = ptr.had = false
  }
  const onOut = (e: PointerEvent) => {
    if (!e.relatedTarget) ptr.on = ptr.had = false
  }
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerdown', onMove, { passive: true })
  window.addEventListener('pointerup', onEnd, { passive: true })
  window.addEventListener('pointercancel', onEnd, { passive: true })
  document.addEventListener('pointerout', onOut, { passive: true })
  const wp = { x: 0, y: 0 }

  const puff = (x: number, y: number, vx: number) => {
    if (puffs.length > 70) return
    puffs.push({ x, y, vx: vx * (0.15 + Math.random() * 0.3) + (Math.random() - 0.5) * 60, vy: -30 - Math.random() * 70, r: 1.2 + Math.random() * 2.2, life: 1 })
  }

  /** knock the snow off every ledge the pointer swept across */
  const brush = (dt: number) => {
    const dx = ptr.x - ptr.px
    const dy = ptr.y - ptr.py
    const d = Math.hypot(dx, dy)
    if (d < 0.6) return
    const n = Math.min(24, Math.ceil(d / 6))
    const vx = clamp(dx / dt, -900, 900)
    for (let k = 1; k <= n; k++) {
      const x = ptr.px + (dx * k) / n
      const y = ptr.py + (dy * k) / n
      for (let c = -7; c <= 7; c++) {
        const list = cols.get(Math.round(x / STEP) + c)
        if (!list) continue
        for (const { l, i } of list) {
          if (y > l.top[i] + 12 || y < l.top[i] - l.full[i] - 12) continue
          const lost = l.m[i] * (1 - Math.abs(c) / 9)
          if (lost < 0.08) continue
          l.m[i] -= lost
          capsDirty = true
          if (Math.random() < lost * 0.22) puff(l.x0 + i * STEP, l.top[i] - l.full[i] * 0.6, vx)
        }
      }
    }
  }

  /* -------------------------------------------------------------- caps */

  let capsDirty = true
  let capTick = 0
  let caps = new Path2D()
  const buildCaps = () => {
    caps = new Path2D()
    for (const l of ledges) {
      const n = l.top.length
      let a = -1
      // each unbroken run of snow is one shape
      for (let i = 0; i <= n; i++) {
        const has = i < n && l.full[i] * l.m[i] > 0.35
        if (has && a < 0) a = i
        if (has || a < 0) continue
        if (i - a > 1) {
          const x = (j: number) => l.x0 + (j + 0.5) * STEP
          caps.moveTo(x(a) - STEP * 0.6, l.top[a] + 1)
          for (let j = a; j < i; j++) caps.lineTo(x(j), l.top[j] - l.full[j] * Math.min(1.4, l.m[j]))
          caps.lineTo(x(i - 1) + STEP * 0.6, l.top[i - 1] + 1)
          // a slightly uneven lower lip, overlapping the edge it lies on
          for (let j = i - 1; j >= a; j -= 2) caps.lineTo(x(j), l.top[j] + 1.2 + l.full[j] * 0.5 * wave(x(j) * 3.2, 3))
          caps.closePath()
        }
        a = -1
      }
    }
  }

  const settle = (dt: number) => {
    for (const l of ledges) {
      const { m } = l
      let prev = m[0]
      for (let i = 0; i < m.length; i++) {
        const cur = m[i]
        if (Math.abs(cur - 1) > 0.002) {
          const next = m[Math.min(m.length - 1, i + 1)]
          // uneven fill (so it gathers in patches), plus a little slumping
          const v = cur < 1 ? cur + (dt / GROW_S) * (0.55 + 0.9 * wave(l.x0 + i * STEP, 8)) : cur - (cur - 1) * dt * 0.5
          m[i] = clamp(v + ((prev + next) / 2 - cur) * Math.min(0.5, dt * 3), 0, 1.4)
          if (cur < 1 && m[i] > 1) m[i] = 1
          capsDirty = true
        }
        prev = cur
      }
    }
  }

  /* ---------------------------------------------------------- snowball */

  /** gravity, board px/s² */
  const G = 1700
  const MAX_V = 2600
  /** it sits this deep (share of its radius) in the snow under it */
  const SINK = 0.88
  /** a transparent handle over the drawn ball: takes the press, the hand
   *  cursor and (on touch) keeps the drag from scrolling the page */
  const grip = document.createElement('div')
  grip.className = 'h-ball'
  host.appendChild(grip)
  /** where on the ball it was taken, and the last ~90 ms of the pointer's path */
  const hold = { id: -1, cx: 0, cy: 0, dx: 0, dy: 0 }
  let trail: { t: number; x: number; y: number }[] = []

  const toBoard = (cx: number, cy: number) => {
    unproject(geo!, live.cam, cx, cy, wp)
    wp.x -= geo!.boards[0].x
    wp.y -= geo!.boards[0].y
    return wp
  }
  const track = (cx: number, cy: number) => {
    const now = performance.now()
    const q = toBoard(cx, cy)
    trail.push({ t: now, x: q.x, y: q.y })
    while (trail.length > 2 && now - trail[1].t > 90) trail.shift()
  }
  const onGrab = (e: PointerEvent) => {
    if (!ball || !geo || e.button !== 0 || hold.id >= 0) return
    e.preventDefault()
    grip.setPointerCapture(e.pointerId)
    const q = toBoard(e.clientX, e.clientY)
    hold.id = e.pointerId
    hold.cx = e.clientX
    hold.cy = e.clientY
    hold.dx = ball.x - q.x
    hold.dy = ball.y - q.y
    ball.held = true
    ball.rest = false
    ball.vx = ball.vy = 0
    trail = []
    track(e.clientX, e.clientY)
    document.documentElement.classList.add('is-ball-held')
  }
  const onDrag = (e: PointerEvent) => {
    if (e.pointerId !== hold.id) return
    hold.cx = e.clientX
    hold.cy = e.clientY
    track(e.clientX, e.clientY)
  }
  /** the ball takes on an area of snow (board px²) */
  const pack = (b: Ball, area: number) => {
    b.to = Math.min(geo!.narrow ? 34 : 58, Math.sqrt(b.to * b.to + area / Math.PI))
  }
  /** held: every bit of settled snow the ball touches between two spots sticks to it */
  const collect = (b: Ball, x0: number, y0: number) => {
    const n = clamp(Math.ceil(Math.hypot(b.x - x0, b.y - y0) / (b.r * 0.4)), 1, 24)
    let area = 0
    for (let k = 1; k <= n; k++) {
      const x = x0 + ((b.x - x0) * k) / n
      const y = y0 + ((b.y - y0) * k) / n
      const c0 = Math.ceil((x - b.r) / STEP)
      const c1 = Math.floor((x + b.r) / STEP)
      for (let c = c0; c <= c1; c++) {
        const list = cols.get(c)
        if (!list) continue
        const half = Math.sqrt(Math.max(0, b.r * b.r - (c * STEP - x) ** 2))
        for (const { l, i } of list) {
          const depth = l.full[i] * l.m[i]
          if (depth < 0.4 || y + half < l.top[i] - depth || y - half > l.top[i] + 3) continue
          area += depth * STEP
          l.m[i] = 0
          capsDirty = true
          if (Math.random() < 0.05) puff(c * STEP, l.top[i] - depth * 0.6, (b.x - x0) * 12)
        }
      }
    }
    if (area) pack(b, area * 0.85)
  }
  const letGo = (toss: boolean) => {
    if (hold.id < 0 || !ball) return
    if (grip.hasPointerCapture(hold.id)) grip.releasePointerCapture(hold.id)
    hold.id = -1
    ball.held = false
    document.documentElement.classList.remove('is-ball-held')
    // the throw is the speed over the last moments of the drag, so holding
    // still before letting go simply drops it
    const a = trail[0]
    const z = trail[trail.length - 1]
    if (!toss || trail.length < 2) return
    const span = Math.max(0.03, (z.t - a.t) / 1000)
    const vx = (z.x - a.x) / span
    const vy = (z.y - a.y) / span
    const k = Math.min(1, MAX_V / (Math.hypot(vx, vy) || 1))
    ball.vx = vx * k
    ball.vy = vy * k
    // let go while pressed into a ledge: it hops up onto it, not through it
    if (ball.vy < 260) {
      const foot = ball.y + ball.r * SINK
      const at = support(ball.x, ball.r * 0.45, ball.y - ball.r * 0.2)
      if (at < foot) ball.vy = Math.min(ball.vy, -Math.sqrt(2 * G * (foot - at + 8)))
    }
  }
  const onRelease = (e: PointerEvent) => {
    if (e.pointerId !== hold.id) return
    const up = e.type === 'pointerup'
    if (up) track(e.clientX, e.clientY)
    letGo(up)
  }
  grip.addEventListener('pointerdown', onGrab)
  grip.addEventListener('pointermove', onDrag)
  grip.addEventListener('pointerup', onRelease)
  grip.addEventListener('pointercancel', onRelease)
  grip.addEventListener('lostpointercapture', onRelease)

  /** highest surface at or below `y` under the middle of the ball */
  const support = (x: number, half: number, y: number) => {
    let best = Infinity
    const c0 = Math.round((x - half) / STEP)
    const c1 = Math.round((x + half) / STEP)
    for (let c = c0; c <= c1; c++) {
      const list = cols.get(c)
      if (!list) continue
      for (const { l, i } of list) {
        const t = l.top[i] - l.full[i] * Math.min(1, l.m[i]) * 0.5
        if (t >= y && t < best) best = t
      }
    }
    return best
  }
  /** shake the snow loose around a landing */
  const knock = (x: number, y: number, half: number, force: number, vx: number) => {
    const c0 = Math.round((x - half) / STEP)
    const c1 = Math.round((x + half) / STEP)
    for (let c = c0; c <= c1; c++) {
      const list = cols.get(c)
      if (!list) continue
      const near = 1 - Math.abs(c * STEP - x) / (half + STEP)
      for (const { l, i } of list) {
        if (Math.abs(l.top[i] - y) > 26) continue
        const lost = l.m[i] * clamp01(near * force * 1.6)
        l.m[i] -= lost
        if (Math.random() < lost * 0.4) puff(l.x0 + i * STEP, l.top[i] - l.full[i] * 0.6, vx + (c * STEP - x) * 6)
      }
    }
    capsDirty = true
  }

  const moveBall = (b: Ball, dt: number) => {
    const g = geo!
    b.sq = Math.max(0, b.sq - dt / 0.22)
    b.r += (b.to - b.r) * (1 - Math.exp(-dt * 9))
    if (b.held) {
      const q = toBoard(hold.cx, hold.cy)
      const k = 1 - Math.exp(-dt * 34)
      const mx = (q.x + hold.dx - b.x) * k
      const x0 = b.x
      const y0 = b.y
      b.x += mx
      b.y += (q.y + hold.dy - b.y) * k
      b.rot += (mx / b.r) * 0.35
      collect(b, x0, y0)
      return
    }
    const n = clamp(Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 8), 1, 14)
    const h = dt / n
    const half = b.r * 0.45
    const foot = b.r * SINK
    for (let k = 0; k < n; k++) {
      const y0 = b.y + foot
      if (b.rest) {
        // rolling: slows down, follows small bumps, runs off steep ends
        const at = support(b.x, half, y0 - 7)
        if (at > y0 + 9) b.rest = false
        else {
          b.y = at - foot
          const l = support(b.x - 8, 2, y0 - 12)
          const rr = support(b.x + 8, 2, y0 - 12)
          const slope = Number.isFinite(l) && Number.isFinite(rr) ? (rr - l) / 16 : 0
          if (Math.abs(slope) > 0.22) b.vx += slope * G * 0.45 * h
          b.vx *= Math.exp(-h * 1.5)
          if (Math.abs(b.vx) < 5) b.vx = 0
          b.x += b.vx * h
          // it gathers the snow it rolls over
          if (b.vx) gather(b, at, h)
        }
      }
      if (!b.rest) {
        b.vy = Math.min(MAX_V, b.vy + G * h)
        b.vx *= Math.exp(-h * 0.25)
        b.x += b.vx * h
        b.y += b.vy * h
        const at = b.vy > 0 ? support(b.x, half, y0 - 3) : Infinity
        if (b.y + foot >= at) {
          b.y = at - foot
          const hit = b.vy
          if (hit > 90) knock(b.x, at, b.r * (0.8 + hit / 900), clamp01(hit / 750), b.vx)
          b.sq = Math.max(b.sq, clamp01(hit / 1300))
          if (hit > 170) {
            b.vy = -hit * 0.42
            b.vx *= 0.82
          } else {
            b.vy = 0
            b.rest = true
          }
        }
        // the window's sides give a soft bounce
        const lo = ox + PAD + b.r
        const hi = ox + W - PAD - b.r
        if ((b.x < lo && b.vx < 0) || (b.x > hi && b.vx > 0)) {
          b.x = clamp(b.x, lo, hi)
          b.vx *= -0.55
        }
      }
      b.rot += (b.vx * h) / b.r
    }
    // out of the window: a moment later it drops back in from above
    if (b.y > Math.max(oy + H, 0) + 500) {
      b.x = g.boards[0].w * (0.25 + Math.random() * 0.5)
      b.y = Math.min(oy + PAD, 0) - 160
      b.vx = (Math.random() - 0.5) * 80
      b.vy = 0
      b.r = b.to = b.r0
    }
  }
  const gather = (b: Ball, y: number, h: number) => {
    const c = Math.round(b.x / STEP)
    for (let j = c - 4; j <= c + 4; j++)
      for (const { l, i } of cols.get(j) ?? []) {
        if (Math.abs(l.top[i] - y) > 24 || l.m[i] < 0.45) continue
        const left = Math.max(0.4, l.m[i] - h * 14)
        pack(b, (l.m[i] - left) * l.full[i] * STEP * 0.3)
        l.m[i] = left
        capsDirty = true
      }
  }

  let gripK = ''
  const drawBall = (b: Ball) => {
    const { r } = b
    // the handle is a little larger than the ball, more so under a finger
    const pad = Math.max(8, (geo!.narrow ? 24 : 18) - r * 0.4)
    const R = r + pad
    const key = `${(b.x - ox - R).toFixed(1)}|${(b.y - oy - R).toFixed(1)}|${R.toFixed(1)}`
    if (key !== gripK) {
      gripK = key
      grip.style.width = grip.style.height = `${(R * 2).toFixed(1)}px`
      grip.style.transform = `translate(${(b.x - ox - R).toFixed(1)}px, ${(b.y - oy - R).toFixed(1)}px)`
    }
    ctx.save()
    ctx.translate(b.x, b.y)
    const q = Math.sin(b.sq * Math.PI) * 0.16
    if (q > 0.002) {
      ctx.translate(0, r * q)
      ctx.scale(1 + q, 1 - q)
    }
    if (b.held) ctx.scale(1.06, 1.06)
    ctx.beginPath()
    blob(ctx, 0, 0, r, 2, 0.018, b.rot, 48)
    ctx.closePath()
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.2, 0, 0, r * 1.08)
    g.addColorStop(0, '#fffefc')
    g.addColorStop(0.62, '#fbf6ef')
    g.addColorStop(1, '#dccdbd')
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = EDGE
    ctx.lineWidth = 0.9
    ctx.stroke()
    // soft dents turn with it, so it reads as rolling
    ctx.fillStyle = 'rgb(120 84 56 / 0.1)'
    for (let i = 0; i < 5; i++) {
      const a = b.rot + i * 2.4
      const d = r * (0.22 + 0.12 * i)
      ctx.beginPath()
      ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d, r * (0.13 - i * 0.012), r * 0.07, a + 1.57, 0, 6.3)
      ctx.fill()
    }
    ctx.restore()
  }

  /* ------------------------------------------------------------- frame */

  let shown = ''
  const show = (o: number) => {
    const k = o < 0.005 ? '0' : o.toFixed(3)
    if (k === shown) return
    shown = k
    host.style.opacity = k
    host.style.visibility = k === '0' ? 'hidden' : 'visible'
  }

  const update = (e: FxEnv) => {
    // it comes in as taste lands, leaves when taste is switched off, and is
    // gone before the camera leaves for Work
    const on = !geo || e.reduced || !e.near || e.p < tasteFx.pFlip ? 0 : smooth(0.55, 1, tasteFx.T) * (1 - smooth(0.93, 1, e.u))
    show(on)
    if (on <= 0 || !geo) {
      ptr.had = false
      letGo(false)
      return
    }
    const g = geo
    const b = g.boards[0]
    const dt = Math.min(0.05, e.dt)

    // the canvas follows what the window is looking at
    unproject(g, live.cam, window.innerWidth / 2, window.innerHeight / 2, wp)
    ox = wp.x - b.x - W / 2
    oy = wp.y - b.y - H / 2
    host.style.transform = `translate3d(${ox.toFixed(2)}px, ${oy.toFixed(2)}px, 5px)`

    let gx2 = 0
    let gy2 = 0
    if (ptr.on) {
      unproject(g, live.cam, ptr.cx, ptr.cy, wp)
      ptr.px = ptr.had ? ptr.x : wp.x - b.x
      ptr.py = ptr.had ? ptr.y : wp.y - b.y
      ptr.x = wp.x - b.x
      ptr.y = wp.y - b.y
      if (ptr.had && taste.target > 0.5 && !ball?.held) brush(Math.max(dt, 0.008))
      ptr.had = true
      gx2 = clamp((ptr.x - ptr.px) / Math.max(dt, 0.008), -900, 900)
      gy2 = clamp((ptr.y - ptr.py) / Math.max(dt, 0.008), -900, 900)
    }
    settle(dt)
    if (ball) moveBall(ball, dt)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(K, 0, 0, K, -ox * K, -oy * K)

    // settled snow (its outline is rebuilt a few times a second while it grows)
    if (capsDirty && capTick++ % 3 === 0) {
      capsDirty = false
      buildCaps()
    }
    ctx.lineJoin = 'round'
    ctx.strokeStyle = EDGE
    ctx.lineWidth = 1.7
    ctx.stroke(caps)
    ctx.translate(0, 1.8)
    ctx.fillStyle = SHADE
    ctx.fill(caps)
    ctx.translate(0, -1.8)
    ctx.fillStyle = SNOW
    ctx.fill(caps)
    if (ball) drawBall(ball)

    // knocked-off crumbs
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i]
      p.vy += 420 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.life -= dt / 0.9
      if (p.life <= 0) {
        puffs[i] = puffs[puffs.length - 1]
        puffs.pop()
        continue
      }
      ctx.globalAlpha = Math.min(1, p.life * 2)
      const s = p.r * 3.2
      ctx.drawImage(sprites[i & 7], p.x - s / 2, p.y - s / 2, s, s)
    }

    // falling flakes
    const wind = 9 * Math.sin(e.t * 0.23) + 6 * Math.sin(e.t * 0.11 + 2)
    for (const f of flakes) {
      if (gx2 || gy2) {
        const d = Math.hypot(f.x - ptr.x, f.y - ptr.y)
        if (d < 130) {
          const k = (1 - d / 130) * dt * 5
          f.vx += gx2 * k * 0.5
          f.vy += gy2 * k * 0.35
        }
      }
      const drag = Math.exp(-dt * 1.8)
      f.vx *= drag
      f.vy *= drag
      const y0 = f.y
      f.x += (f.vx + wind * (0.5 + f.z) + Math.sin(e.t * (0.6 + f.z * 0.5) + f.ph) * (7 + f.z * 9)) * dt
      f.y += (f.vy + 26 + f.z * 44) * dt

      // nearer flakes may land where they cross an edge
      if (f.z > 0.12 && f.y > y0) {
        const list = cols.get(Math.round(f.x / STEP))
        if (list)
          for (const { l, i } of list) {
            const s = l.top[i] - l.full[i] * l.m[i] * 0.5
            if (y0 >= s || f.y < s || Math.random() > 0.55) continue
            for (let c = -3; c <= 3; c++) if (i + c >= 0 && i + c < l.m.length) l.m[i + c] = Math.min(1.4, l.m[i + c] + 0.3 * (1 - Math.abs(c) / 4))
            capsDirty = true
            f.y = oy - Math.random() * 40
            f.x = ox + Math.random() * W
            break
          }
      }
      // wrap around the window
      if (f.y > oy + H || f.y < oy - 60) {
        f.y = oy + ((((f.y - oy) % H) + H) % H)
        f.x = ox + Math.random() * W
      }
      f.x = ox + ((((f.x - ox) % W) + W) % W)

      const edge = Math.min(f.x - ox, ox + W - f.x, f.y - oy, oy + H - f.y) / (PAD * 0.8)
      if (edge <= 0) continue
      ctx.globalAlpha = Math.min(1, edge) * (0.72 + 0.28 * f.z)
      const s = f.size * 1.55
      ctx.drawImage(sprites[f.k], f.x - s / 2, f.y - s / 2, s, s)
    }
    ctx.globalAlpha = 1
  }

  const off = registerFx({ id: 'hello-snow', section: 0, measure, update })
  return () => {
    disposed = true
    off()
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerdown', onMove)
    window.removeEventListener('pointerup', onEnd)
    window.removeEventListener('pointercancel', onEnd)
    document.removeEventListener('pointerout', onOut)
    letGo(false)
    grip.remove()
    canvas.remove()
    host.removeAttribute('style')
  }
}

/**
 * The landing page's multiplayer-cursor reveal.
 *
 * `IdeShell` opts in with `swarm`; this module then mounts a pointer-events-none,
 * aria-hidden layer inside the editor's scroll content. Fake collaborators fly
 * in as each section enters view: one types the heading character by character,
 * others drag ruler guides, draw a selection frame with live dimensions, and a
 * pen traces an underline and a callout.
 *
 * It is progressive enhancement on purpose:
 * - nothing is hidden before this script starts, so the static HTML is complete
 *   without JavaScript;
 * - every element animation uses the Web Animations API with a natural final
 *   state, so cancelling or failing restores the page;
 * - `prefers-reduced-motion` opts out before any DOM is touched;
 * - cleanup cancels animations, restores wrapped text nodes and removes the
 *   layer.
 *
 * Overlay coordinates are relative to the editor's scroll content, not the
 * viewport: cursors and shapes scroll with the section they are building.
 */

const SVG_NS = 'http://www.w3.org/2000/svg'

const HAND_COLORS = ['blue', 'violet', 'green', 'amber', 'rose', 'cyan'] as const
type HandColor = (typeof HAND_COLORS)[number]

const HAND_NAMES = [
  'Lena',
  'Theo',
  'Mira',
  'Ivo',
  'Noor',
  'Ren',
  'Juno',
  'Sora',
  'Pax',
  'Yuki',
  'Ari',
  'Cleo',
] as const

type Tool = 'arrow' | 'cross' | 'ibeam' | 'pen'

const ICONS: Record<Tool, string> = {
  arrow:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="swarm-icon-body" d="M2.2 2.2 13.8 6.5l-5.2 2.2-2.1 5.1L2.2 2.2Z"/></svg>',
  cross:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="swarm-icon-rim" d="M8 2.4v11.2M2.4 8h11.2"/><circle class="swarm-icon-rim" cx="8" cy="8" r="2.6"/><path class="swarm-icon-ink" d="M8 2.4v11.2M2.4 8h11.2"/><circle class="swarm-icon-ink" cx="8" cy="8" r="2.6"/></svg>',
  ibeam:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="swarm-icon-rim" d="M5.9 2.6h4.2M5.9 13.4h4.2M8 2.6v10.8"/><path class="swarm-icon-ink" d="M5.9 2.6h4.2M5.9 13.4h4.2M8 2.6v10.8"/></svg>',
  pen:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="swarm-icon-body" d="M2.1 13.9 3.4 10 10.6 2.8l2.6 2.6L6 12.6 2.1 13.9Z"/><path class="swarm-icon-detail" d="m9.1 4.3 2.6 2.6"/></svg>',
}

/** Hotspot in the rendered 20px icon box, so the pointer tip lands on the point. */
const HOTSPOTS: Record<Tool, Point> = {
  arrow: { x: 2.75, y: 2.75 },
  cross: { x: 10, y: 10 },
  ibeam: { x: 10, y: 10 },
  pen: { x: 2.625, y: 17.375 },
}

const PRIMARY_TARGETS: Record<string, string> = {
  readme: '.hero-ctas',
  why: '.beats',
  worktrees: '.code-block',
  editor: '.feature-grid',
  'agent-chat': '.chat-demo',
  specs: '.spec-tree',
  install: '.desktop-download-list',
  contributing: '.footer-links',
}

interface CalloutSpec {
  selectors: string[]
  mode: 'text' | 'box'
  shape: 'oval' | 'bracket'
}

const CALLOUTS: Record<string, CalloutSpec> = {
  why: { selectors: ['.beat:first-child h3'], mode: 'text', shape: 'oval' },
  worktrees: { selectors: ['.code-block'], mode: 'box', shape: 'bracket' },
  editor: { selectors: ['.feature-card:first-child h3 .i'], mode: 'box', shape: 'oval' },
  'agent-chat': { selectors: ['.chat-activity'], mode: 'text', shape: 'oval' },
  specs: { selectors: ['.spec-tree'], mode: 'box', shape: 'bracket' },
  install: {
    selectors: [
      '.desktop-download-row.is-current .desktop-download-platform',
      '.desktop-download-row .desktop-download-platform',
    ],
    mode: 'text',
    shape: 'oval',
  },
  contributing: { selectors: ['.footer-links a:first-child'], mode: 'box', shape: 'oval' },
}

interface Point {
  x: number
  y: number
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

type PointSource = Point | (() => Point)

interface HandAction {
  kind: 'move' | 'hold'
  t0: number
  t1: number
  from: PointSource
  to: PointSource
  tool: Tool
  down: boolean
  ease: (progress: number) => number
  bow: number
  customPath?: (eased: number, raw: number) => Point
  onDone?: () => void
}

interface Hand {
  id: number
  name: string
  color: HandColor
  el: HTMLDivElement
  iconEl: HTMLSpanElement
  tagEl: HTMLSpanElement
  tool: Tool
  down: boolean
  heading: number
  targetHeading: number
  pos: Point
  at: PointSource
  actions: HandAction[]
  freeAt: number
  exiting: boolean
  ambient: boolean
}

interface AmbientHand extends Hand {
  orbit: {
    radius: number
    speed: number
    phase: number
    lag: number
  }
}

interface TimedEvent {
  at: number
  fn: () => void
}

interface Tween {
  t0: number
  t1: number
  fn: (raw: number, now: number) => void
  onDone?: () => void
}

interface InkResult {
  hand: Hand
  dragStart: number
  dragEnd: number
  removalAt: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

const linear = (progress: number): number => progress

const easeInOutCubic = (progress: number): number =>
  progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2

const travelDuration = (distance: number, scale = 1): number =>
  clamp((110 + 105 * Math.log2(distance / 24 + 1)) * scale, 160, 860)

const typingSteps = (
  chars: readonly string[],
  charMs: number,
): { times: number[]; total: number } => {
  const times: number[] = []
  let elapsed = 0
  for (let index = 0; index < chars.length; index += 1) {
    const character = chars[index]!
    let step = charMs
    if (character === ' ') step *= 1.25
    else if (/[.,;:!?，。；：！？、…—]/.test(character)) step *= 1.85
    else if (index > 0 && /[A-Z]/.test(character)) step *= 1.08
    elapsed += step
    times.push(elapsed)
  }
  return { times, total: Math.max(elapsed, 120) }
}

const fmt = (value: number): string => String(Math.round(value * 10) / 10)

function underlinePath(box: Box): string {
  const y = box.y + box.h + Math.max(4, Math.min(7, box.h * 0.08))
  const amplitude = clamp(box.h * 0.07, 2.2, 5.5)
  const start = { x: box.x, y }
  const controlA = { x: box.x + box.w * 0.26, y: y + amplitude * 1.5 }
  const controlB = { x: box.x + box.w * 0.62, y: y - amplitude * 1.2 }
  const end = { x: box.x + box.w, y: y + amplitude * 0.1 }
  return `M ${fmt(start.x)} ${fmt(start.y)} C ${fmt(controlA.x)} ${fmt(controlA.y)}, ${fmt(controlB.x)} ${fmt(controlB.y)}, ${fmt(end.x)} ${fmt(end.y)}`
}

function ovalPath(box: Box, padX = 10, padY = 6): string {
  const centerX = box.x + box.w / 2
  const centerY = box.y + box.h / 2
  const radiusX = box.w / 2 + padX
  const radiusY = box.h / 2 + padY
  const start = -Math.PI * 0.78
  const sweep = Math.PI * 2 + 0.28
  const samples = 44
  const points: Point[] = []
  for (let index = 0; index <= samples; index += 1) {
    const progress = index / samples
    const angle = start + sweep * progress
    const wobble =
      1 + Math.sin(angle * 3 + 0.7) * 0.018 + (progress > 0.92 ? (progress - 0.92) * 0.3 : 0)
    points.push({
      x: centerX + Math.cos(angle) * radiusX * wobble,
      y: centerY + Math.sin(angle) * radiusY * wobble,
    })
  }
  const first = points[0]!
  let path = `M ${fmt(first.x)} ${fmt(first.y)}`
  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index]!
    const next = points[index + 1]!
    path += ` Q ${fmt(current.x)} ${fmt(current.y)} ${fmt((current.x + next.x) / 2)} ${fmt((current.y + next.y) / 2)}`
  }
  const last = points[points.length - 1]!
  return `${path} L ${fmt(last.x)} ${fmt(last.y)}`
}

function bracketPath(box: Box): string {
  const x = box.x - 8
  const y = box.y + 7
  const span = clamp(box.h - 14, 36, 132)
  return `M ${fmt(x + 12)} ${fmt(y)} H ${fmt(x)} V ${fmt(y + span)} H ${fmt(x + 12)}`
}

/**
 * Mount the reveal overlay inside `root` (the `.window[data-swarm]` element).
 * Returns an idempotent cleanup function.
 */
export function mountSwarmCursors(root: HTMLElement): () => void {
  if (typeof window === 'undefined') return () => {}
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {}

  const editorElement = root.querySelector<HTMLElement>('.editor')
  if (!editorElement) return () => {}
  const editor: HTMLElement = editorElement

  const sections = Array.from(editor.querySelectorAll<HTMLElement>('.file-section'))
  if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return () => {}

  const layer = document.createElement('div')
  layer.className = 'swarm-layer'
  layer.setAttribute('aria-hidden', 'true')

  const shapesLayer = document.createElement('div')
  shapesLayer.className = 'swarm-shapes'

  const svgLayer = document.createElementNS(SVG_NS, 'svg')
  svgLayer.setAttribute('class', 'swarm-ink')
  svgLayer.setAttribute('aria-hidden', 'true')

  const caretLayer = document.createElement('div')
  caretLayer.className = 'swarm-caret-layer'

  const handLayer = document.createElement('div')
  handLayer.className = 'swarm-hands'

  layer.append(shapesLayer, svgLayer, caretLayer, handLayer)
  editor.append(layer)

  let destroyed = false
  let rafId = 0
  let layerHeight = 0
  let handId = 0
  let handSeq = 0
  let lastBuildEnd = 0
  let lastScrollAt = -Infinity
  let lastAmbientFrame = 0

  const MAX_HANDS = 14
  const HAND_IDLE_MS = 1250

  const timedEvents: TimedEvent[] = []
  const tweens: Tween[] = []
  const hands: Hand[] = []
  const ambientHands: AmbientHand[] = []
  const restorers = new Set<() => void>()
  const waapi = new Set<Animation>()
  const triggered = new Set<HTMLElement>()
  const pendingSections = new Map<HTMLElement, Animation>()

  let ambientActive = false
  let ambientLeaving = false
  let ambientCheckTimer = 0
  let ambientRemoveTimer = 0

  let pointer: { x: number; y: number; at: number } | null = null
  let pointerInside = false
  const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)')

  let resizeObserver: ResizeObserver | null = null

  /* ── Geometry ─────────────────────────────────────────────────────────── */

  const toContentBox = (rect: DOMRect | DOMRectReadOnly): Box => {
    const editorRect = editor.getBoundingClientRect()
    return {
      x: rect.left - editorRect.left,
      y: rect.top - editorRect.top + editor.scrollTop,
      w: rect.width,
      h: rect.height,
    }
  }

  const boxOf = (element: Element): Box => toContentBox(element.getBoundingClientRect())

  const textBoxOf = (element: Element): Box => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const rect = range.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return toContentBox(rect)
    return boxOf(element)
  }

  const syncLayerSize = (): void => {
    const height = Math.max(editor.scrollHeight, editor.clientHeight)
    if (height === layerHeight) return
    layerHeight = height
    layer.style.height = `${height}px`
  }
  syncLayerSize()

  const resolvePoint = (source: PointSource): Point =>
    typeof source === 'function' ? source() : source

  const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

  const nearestEdgePoint = (target: Point): Point => {
    const width = editor.clientWidth
    const top = editor.scrollTop - 22
    const bottom = editor.scrollTop + editor.clientHeight + 22
    const left = -26
    const right = width + 26
    const candidates: Point[] = [
      { x: left, y: clamp(target.y, top, bottom) },
      { x: right, y: clamp(target.y, top, bottom) },
      { x: clamp(target.x, 0, width), y: top },
      { x: clamp(target.x, 0, width), y: bottom },
    ]
    let best = candidates[0]!
    let bestDistance = distance(best, target)
    for (let index = 1; index < candidates.length; index += 1) {
      const candidate = candidates[index]!
      const nextDistance = distance(candidate, target)
      if (nextDistance < bestDistance) {
        best = candidate
        bestDistance = nextDistance
      }
    }
    return {
      x: best.x + (Math.random() - 0.5) * 8,
      y: best.y + (Math.random() - 0.5) * 8,
    }
  }

  /* ── Animation scheduler ──────────────────────────────────────────────── */

  const ensureTick = (): void => {
    if (destroyed || rafId !== 0) return
    rafId = requestAnimationFrame(tick)
  }

  const schedule = (at: number, fn: () => void): void => {
    if (destroyed) return
    timedEvents.push({ at, fn })
    ensureTick()
  }

  const addTween = (
    t0: number,
    t1: number,
    fn: (raw: number, now: number) => void,
    onDone?: () => void,
  ): void => {
    if (destroyed) return
    tweens.push({ t0, t1: Math.max(t1, t0 + 1), fn, onDone })
    ensureTick()
  }

  const playAnimation = (
    element: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
    holdAfterFinish: boolean,
  ): Animation | null => {
    if (destroyed || typeof element.animate !== 'function') return null
    let animation: Animation
    try {
      animation = element.animate(keyframes, options)
    } catch (error) {
      console.warn('[swarm-cursors] reveal animation skipped', error)
      return null
    }
    waapi.add(animation)
    const release = (): void => {
      waapi.delete(animation)
    }
    animation.addEventListener('finish', () => {
      release()
      if (holdAfterFinish) {
        try {
          animation.cancel()
        } catch (error) {
          console.warn('[swarm-cursors] reveal animation cleanup failed', error)
        }
      }
    })
    animation.addEventListener('cancel', release)
    return animation
  }

  const animateIn = (
    element: HTMLElement,
    startAt: number,
    options: { duration?: number; offsetY?: number } = {},
  ): void => {
    const delay = Math.max(0, startAt - performance.now())
    const duration = options.duration ?? 300
    const offsetY = options.offsetY ?? 7
    playAnimation(
      element,
      [
        { opacity: 0, transform: `translateY(${offsetY}px)` },
        { opacity: 1, transform: 'translateY(0px)' },
      ],
      {
        duration,
        delay,
        easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
        fill: 'backwards',
      },
      false,
    )
  }

  /* ── Hands ────────────────────────────────────────────────────────────── */

  const nextIdentity = (): { name: string; color: HandColor } => ({
    name: HAND_NAMES[handSeq % HAND_NAMES.length]!,
    color: HAND_COLORS[handSeq++ % HAND_COLORS.length]!,
  })

  const applyTool = (hand: Hand, tool: Tool): void => {
    if (hand.tool === tool) return
    hand.tool = tool
    hand.iconEl.innerHTML = ICONS[tool]
    hand.el.dataset.tool = tool
    const hotspot = HOTSPOTS[tool]
    hand.el.style.setProperty('--swarm-hot-x', `${hotspot.x}px`)
    hand.el.style.setProperty('--swarm-hot-y', `${hotspot.y}px`)
    if (tool !== 'arrow') hand.iconEl.style.rotate = ''
  }

  const createHand = (spawn: Point, freeAt: number, ambient: boolean): Hand => {
    const identity = nextIdentity()
    const el = document.createElement('div')
    el.className = `swarm-hand swarm-color-${identity.color}${ambient ? ' is-ambient' : ''}`
    el.dataset.tool = 'arrow'
    el.style.setProperty('--swarm-tilt', `${(Math.random() * 7 - 3.5).toFixed(1)}deg`)

    const iconEl = document.createElement('span')
    iconEl.className = 'swarm-hand-icon'
    iconEl.innerHTML = ICONS.arrow

    const tagEl = document.createElement('span')
    tagEl.className = 'swarm-hand-tag'
    tagEl.textContent = identity.name

    el.append(iconEl, tagEl)

    const hand: Hand = {
      id: handId++,
      name: identity.name,
      color: identity.color,
      el,
      iconEl,
      tagEl,
      tool: 'arrow',
      down: false,
      heading: 0,
      targetHeading: 0,
      pos: { ...spawn },
      at: { ...spawn },
      actions: [],
      freeAt,
      exiting: false,
      ambient,
    }

    const hotspot = HOTSPOTS.arrow
    el.style.setProperty('--swarm-hot-x', `${hotspot.x}px`)
    el.style.setProperty('--swarm-hot-y', `${hotspot.y}px`)
    el.style.transform = `translate3d(${spawn.x - hotspot.x}px, ${spawn.y - hotspot.y}px, 0)`
    handLayer.append(el)
    return hand
  }

  const renderHand = (hand: Hand, pos: Point, tool: Tool, down: boolean): void => {
    applyTool(hand, tool)
    const dx = pos.x - hand.pos.x
    const dy = pos.y - hand.pos.y
    if (tool === 'arrow' && Math.hypot(dx, dy) > 0.25) {
      hand.targetHeading = Math.atan2(dy, dx) - Math.PI / 4
    }
    let headingDelta = hand.targetHeading - hand.heading
    headingDelta = Math.atan2(Math.sin(headingDelta), Math.cos(headingDelta))
    hand.heading += headingDelta * 0.24
    if (tool === 'arrow') hand.iconEl.style.rotate = `${hand.heading}rad`
    else if (hand.iconEl.style.rotate) hand.iconEl.style.rotate = ''

    hand.pos = pos
    const hotspot = HOTSPOTS[tool]
    hand.el.style.transform = `translate3d(${pos.x - hotspot.x}px, ${pos.y - hotspot.y}px, 0)`
    if (hand.down !== down) {
      hand.down = down
      hand.el.classList.toggle('is-down', down)
    }
  }

  const addMove = (
    hand: Hand,
    to: PointSource,
    options: {
      start?: number
      tool?: Tool
      down?: boolean
      duration?: number
      ease?: (progress: number) => number
      bow?: number
      customPath?: (eased: number, raw: number) => Point
      onDone?: () => void
    } = {},
  ): HandAction => {
    const now = performance.now()
    const from = hand.at
    const t0 = Math.max(options.start ?? 0, hand.freeAt, now)
    let duration = options.duration
    if (duration === undefined) {
      duration = travelDuration(distance(resolvePoint(from), resolvePoint(to)), 0.92)
    }
    const action: HandAction = {
      kind: 'move',
      t0,
      t1: t0 + Math.max(duration, 40),
      from,
      to,
      tool: options.tool ?? 'arrow',
      down: options.down ?? false,
      ease: options.ease ?? easeInOutCubic,
      bow: options.bow ?? 0,
    }
    if (options.customPath) action.customPath = options.customPath
    if (options.onDone) action.onDone = options.onDone
    hand.actions.push(action)
    hand.freeAt = action.t1
    hand.at = to
    ensureTick()
    return action
  }

  const addHold = (hand: Hand, duration: number, tool: Tool, down = false): HandAction => {
    const now = performance.now()
    const t0 = Math.max(hand.freeAt, now)
    const action: HandAction = {
      kind: 'hold',
      t0,
      t1: t0 + Math.max(duration, 16),
      from: hand.at,
      to: hand.at,
      tool,
      down,
      ease: linear,
      bow: 0,
    }
    hand.actions.push(action)
    hand.freeAt = action.t1
    ensureTick()
    return action
  }

  const acquireHand = (target: Point, startAt: number, priority = false): Hand => {
    const now = performance.now()
    const idle = hands.filter(
      (hand) => !hand.exiting && hand.actions.length === 0 && hand.freeAt <= now + 20,
    )
    let hand: Hand | undefined
    if (idle.length > 0) {
      hand = idle.reduce((best, candidate) =>
        distance(candidate.pos, target) < distance(best.pos, target) ? candidate : best,
      )
    } else if (priority || hands.length < MAX_HANDS) {
      const edge = nearestEdgePoint(target)
      hand = createHand(edge, startAt, false)
      hands.push(hand)
    } else {
      const reusable = hands.filter((candidate) => !candidate.exiting)
      if (reusable.length > 0) {
        hand = reusable.reduce((best, candidate) =>
          candidate.freeAt < best.freeAt ? candidate : best,
        )
      } else {
        const edge = nearestEdgePoint(target)
        hand = createHand(edge, startAt, false)
        hands.push(hand)
      }
    }

    const from = resolvePoint(hand.at)
    const start = Math.max(startAt, hand.freeAt, now)
    const duration = travelDuration(distance(from, target), 0.92)
    const bowSign = Math.random() < 0.5 ? -1 : 1
    addMove(hand, target, {
      start,
      tool: 'arrow',
      duration,
      bow: bowSign * (0.035 + Math.random() * 0.035),
    })
    return hand
  }

  const removeHand = (hand: Hand): void => {
    hand.el.remove()
    const index = hands.indexOf(hand)
    if (index >= 0) hands.splice(index, 1)
  }

  const startExit = (hand: Hand, now: number): void => {
    hand.exiting = true
    const edge = nearestEdgePoint(hand.pos)
    const duration = Math.min(700, travelDuration(distance(hand.pos, edge), 0.78))
    addMove(hand, edge, {
      start: now,
      tool: 'arrow',
      duration,
      bow: 0.02,
      onDone: () => removeHand(hand),
    })
  }

  const updateHand = (hand: Hand, now: number): void => {
    while (hand.actions.length > 0 && now >= hand.actions[0]!.t1) {
      const done = hand.actions.shift()!
      renderHand(hand, resolvePoint(done.to), done.tool, false)
      done.onDone?.()
      if (destroyed) return
    }
    const action = hand.actions[0]
    if (!action) {
      if (!hand.exiting && !hand.ambient && now > hand.freeAt + HAND_IDLE_MS) {
        startExit(hand, now)
      }
      return
    }
    if (now < action.t0) return

    const raw = clamp((now - action.t0) / Math.max(action.t1 - action.t0, 1), 0, 1)
    const eased = action.ease(raw)
    let pos: Point
    if (action.customPath) {
      pos = action.customPath(eased, raw)
    } else {
      const from = resolvePoint(action.from)
      const to = resolvePoint(action.to)
      const dx = to.x - from.x
      const dy = to.y - from.y
      const dist = Math.hypot(dx, dy)
      const bow = action.bow * dist * Math.sin(Math.PI * eased)
      const normalX = dist > 0 ? -dy / dist : 0
      const normalY = dist > 0 ? dx / dist : 0
      pos = {
        x: from.x + dx * eased + normalX * bow,
        y: from.y + dy * eased + normalY * bow,
      }
    }
    renderHand(hand, pos, action.tool, action.down)
  }

  /* ── Ambient swarm ────────────────────────────────────────────────────── */

  const cancelAmbientCheck = (): void => {
    if (ambientCheckTimer) {
      window.clearTimeout(ambientCheckTimer)
      ambientCheckTimer = 0
    }
  }

  const queueAmbientCheck = (delay = 280): void => {
    if (destroyed || !pointer || !finePointerQuery.matches) return
    cancelAmbientCheck()
    ambientCheckTimer = window.setTimeout(
      () => {
        ambientCheckTimer = 0
        if (!destroyed) ensureTick()
      },
      Math.max(60, delay),
    )
  }

  const cancelAmbientLeave = (): void => {
    if (ambientRemoveTimer) {
      window.clearTimeout(ambientRemoveTimer)
      ambientRemoveTimer = 0
    }
    ambientLeaving = false
  }

  const spawnAmbientHands = (now: number): void => {
    const center = pointer ?? {
      x: editor.clientWidth / 2,
      y: editor.scrollTop + editor.clientHeight / 2,
      at: now,
    }
    const count = clamp(Math.round(editor.clientWidth / 180), 3, 5)
    for (let index = 0; index < count; index += 1) {
      const orbit = {
        radius: 34 + Math.random() * 46,
        speed: (0.0017 + Math.random() * 0.0016) * (index % 4 === 3 ? -1 : 1),
        phase: (index / count) * Math.PI * 2 + Math.random() * 0.5,
        lag: 0.09 + Math.random() * 0.11,
      }
      const start = {
        x: center.x + Math.cos(orbit.phase) * orbit.radius,
        y: center.y + Math.sin(orbit.phase) * orbit.radius * 0.82,
      }
      const hand = createHand(start, now, true) as AmbientHand
      hand.orbit = orbit
      ambientHands.push(hand)
    }
    /* Force the initial opacity: 0 style to compute before the fade-in class lands. */
    void layer.offsetWidth
    for (const hand of ambientHands) hand.el.classList.add('is-visible')
  }

  const ambientShouldRun = (now: number): boolean => {
    if (!pointer || !pointerInside || !finePointerQuery.matches) return false
    if (now - pointer.at > 4600) return false
    if (now - lastScrollAt < 260) return false
    if (now < lastBuildEnd + 380) return false
    return true
  }

  const updateAmbient = (now: number): boolean => {
    const shouldRun = ambientShouldRun(now)
    if (shouldRun && !ambientActive) {
      ambientActive = true
      lastAmbientFrame = 0
      cancelAmbientLeave()
      if (ambientHands.length === 0) spawnAmbientHands(now)
      else {
        for (const hand of ambientHands) hand.el.classList.add('is-visible')
      }
    } else if (!shouldRun && ambientActive) {
      ambientActive = false
      ambientLeaving = true
      for (const hand of ambientHands) hand.el.classList.remove('is-visible')
      if (ambientRemoveTimer) window.clearTimeout(ambientRemoveTimer)
      ambientRemoveTimer = window.setTimeout(() => {
        ambientRemoveTimer = 0
        ambientLeaving = false
        for (const hand of ambientHands) hand.el.remove()
        ambientHands.length = 0
      }, 360)
    }

    if (!ambientActive || !pointer || ambientHands.length === 0) return ambientActive

    const elapsed = lastAmbientFrame === 0 ? 16.67 : now - lastAmbientFrame
    lastAmbientFrame = now
    const frameScale = clamp(elapsed / 16.67, 0.4, 2.5)
    for (const hand of ambientHands) {
      const { radius, speed, phase, lag } = hand.orbit
      const angle = phase + speed * (now - hand.freeAt)
      const goal = {
        x: pointer.x + Math.cos(angle) * radius,
        y: pointer.y + Math.sin(angle) * radius * 0.82,
      }
      const interpolation = 1 - Math.pow(1 - lag, frameScale)
      const next = {
        x: hand.pos.x + (goal.x - hand.pos.x) * interpolation,
        y: hand.pos.y + (goal.y - hand.pos.y) * interpolation,
      }
      renderHand(hand, next, 'arrow', false)
    }
    return true
  }

  /* ── Frame / guide / ink / text choreography ──────────────────────────── */

  const drawFrame = (
    element: HTMLElement,
    startAt: number,
  ): { dragEnd: number; removalAt: number } | null => {
    const box = boxOf(element)
    if (box.w < 12 || box.h < 12) return null
    const pad = 5
    const frameBox = {
      x: box.x - pad,
      y: box.y - pad,
      w: box.w + pad * 2,
      h: box.h + pad * 2,
    }
    const startPoint = { x: frameBox.x, y: frameBox.y }
    const endPoint = { x: frameBox.x + frameBox.w, y: frameBox.y + frameBox.h }
    const hand = acquireHand(startPoint, startAt)
    addHold(hand, 70, 'cross', false)

    const frame = document.createElement('div')
    frame.className = 'swarm-frame'
    frame.style.setProperty('--swarm-shape', `var(--swarm-${hand.color})`)
    frame.style.display = 'none'
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const handle = document.createElement('span')
      handle.className = `swarm-frame-handle ${corner}`
      frame.append(handle)
    }
    const badge = document.createElement('span')
    badge.className = 'swarm-size-badge'
    frame.append(badge)
    shapesLayer.append(frame)

    const drag = addMove(hand, endPoint, {
      tool: 'cross',
      down: true,
      ease: easeInOutCubic,
      bow: 0,
      duration: clamp(Math.hypot(frameBox.w, frameBox.h) * 0.9, 380, 760),
    })

    let shown = false
    addTween(drag.t0, drag.t1, (raw) => {
      const progress = easeInOutCubic(raw)
      if (!shown) {
        shown = true
        frame.style.display = 'block'
      }
      const width = Math.max(frameBox.w * progress, 1)
      const height = Math.max(frameBox.h * progress, 1)
      frame.style.left = `${frameBox.x}px`
      frame.style.top = `${frameBox.y}px`
      frame.style.width = `${width}px`
      frame.style.height = `${height}px`
      badge.textContent = `${Math.round(box.w * progress)} × ${Math.round(box.h * progress)}`
    })

    addHold(hand, 80, 'cross', false)
    const fadeAt = drag.t1 + 620
    schedule(fadeAt, () => frame.classList.add('is-leaving'))
    const removalAt = fadeAt + 520
    schedule(removalAt, () => frame.remove())
    return { dragEnd: drag.t1, removalAt }
  }

  const drawGuide = (
    axis: 'v' | 'h',
    from: Point,
    to: Point,
    startAt: number,
  ): number => {
    const hand = acquireHand(from, startAt)
    addHold(hand, 60, 'cross', false)

    const guide = document.createElement('i')
    guide.className = `swarm-guide ${axis === 'v' ? 'is-vertical' : 'is-horizontal'}`
    guide.style.display = 'none'
    shapesLayer.append(guide)

    const drag = addMove(hand, to, {
      tool: 'cross',
      down: true,
      ease: easeInOutCubic,
      bow: 0,
      duration: clamp(distance(from, to) * 0.8, 320, 620),
    })

    let shown = false
    addTween(drag.t0, drag.t1, (raw) => {
      const progress = easeInOutCubic(raw)
      if (!shown) {
        shown = true
        guide.style.display = 'block'
      }
      if (axis === 'v') {
        guide.style.left = `${from.x}px`
        guide.style.top = `${from.y}px`
        guide.style.height = `${Math.max((to.y - from.y) * progress, 1)}px`
      } else {
        guide.style.left = `${from.x}px`
        guide.style.top = `${from.y}px`
        guide.style.width = `${Math.max((to.x - from.x) * progress, 1)}px`
      }
    })

    addHold(hand, 60, 'cross', false)
    const fadeAt = drag.t1 + 980
    schedule(fadeAt, () => guide.classList.add('is-leaving'))
    const removalAt = fadeAt + 460
    schedule(removalAt, () => guide.remove())
    return removalAt
  }

  const drawInkPath = (
    pathData: string,
    options: {
      start: number
      holdUntil?: number
      hand?: Hand
      fadeDelay?: number
    },
  ): InkResult | null => {
    const group = document.createElementNS(SVG_NS, 'g')
    group.setAttribute('class', 'swarm-ink-group')
    const pathEl = document.createElementNS(SVG_NS, 'path')
    pathEl.setAttribute('class', 'swarm-ink-path')
    pathEl.setAttribute('d', pathData)
    group.append(pathEl)
    svgLayer.append(group)

    let length = 0
    try {
      length = pathEl.getTotalLength()
    } catch (error) {
      console.warn('[swarm-cursors] pen path skipped', error)
    }
    if (!(length > 1) || !Number.isFinite(length)) {
      group.remove()
      return null
    }

    const pointAt = (distanceAlongPath: number): Point => {
      const point = pathEl.getPointAtLength(clamp(distanceAlongPath, 0, length))
      return { x: point.x, y: point.y }
    }
    const startPoint = pointAt(0)
    const endPoint = pointAt(length)

    const anchorStart = document.createElementNS(SVG_NS, 'circle')
    anchorStart.setAttribute('class', 'swarm-ink-anchor')
    anchorStart.setAttribute('r', '3.2')
    anchorStart.setAttribute('cx', fmt(startPoint.x))
    anchorStart.setAttribute('cy', fmt(startPoint.y))
    anchorStart.style.opacity = '0'
    const anchorEnd = document.createElementNS(SVG_NS, 'circle')
    anchorEnd.setAttribute('class', 'swarm-ink-anchor')
    anchorEnd.setAttribute('r', '3.2')
    anchorEnd.setAttribute('cx', fmt(endPoint.x))
    anchorEnd.setAttribute('cy', fmt(endPoint.y))
    anchorEnd.style.opacity = '0'
    group.append(anchorStart, anchorEnd)

    const hand = options.hand ?? acquireHand(startPoint, options.start)
    if (options.hand) {
      addMove(hand, startPoint, { start: options.start, tool: 'arrow', bow: 0.03 })
    }
    group.style.setProperty('--swarm-shape', `var(--swarm-${hand.color})`)

    const wait = Math.max(70, (options.holdUntil ?? 0) - hand.freeAt)
    addHold(hand, wait, 'pen', false)

    pathEl.style.strokeDasharray = `${length}`
    pathEl.style.strokeDashoffset = `${length}`

    const drag = addMove(hand, endPoint, {
      tool: 'pen',
      down: true,
      ease: easeInOutCubic,
      bow: 0,
      duration: clamp(length * 1.65, 360, 880),
      customPath: (progress) => pointAt(length * progress),
    })

    let started = false
    addTween(drag.t0, drag.t1, (raw) => {
      const progress = easeInOutCubic(raw)
      if (!started) {
        started = true
        anchorStart.style.opacity = '1'
      }
      pathEl.style.strokeDashoffset = `${length * (1 - progress)}`
      if (raw >= 1) anchorEnd.style.opacity = '1'
    })

    addHold(hand, 60, 'pen', false)
    const fadeAt = drag.t1 + 60 + (options.fadeDelay ?? 700)
    schedule(fadeAt, () => group.classList.add('is-leaving'))
    const removalAt = fadeAt + 500
    schedule(removalAt, () => group.remove())
    return { hand, dragStart: drag.t0, dragEnd: drag.t1, removalAt }
  }

  interface WrappedTextNode {
    original: Text
    spans: HTMLSpanElement[]
  }

  interface PreparedType {
    chars: string[]
    spans: HTMLSpanElement[]
    restore: () => void
  }

  const prepareTyping = (element: HTMLElement): PreparedType => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []
    let current = walker.nextNode()
    while (current) {
      const node = current as Text
      if (node.data.trim().length > 0) textNodes.push(node)
      current = walker.nextNode()
    }

    const chars: string[] = []
    const spans: HTMLSpanElement[] = []
    const records: WrappedTextNode[] = []
    for (const node of textNodes) {
      const characters = Array.from(node.data)
      if (characters.length === 0) continue
      const fragment = document.createDocumentFragment()
      const nodeSpans: HTMLSpanElement[] = []
      for (const character of characters) {
        const span = document.createElement('span')
        span.className = 'swarm-char'
        /* Opacity keeps the heading in the accessibility tree while it is typed. */
        span.style.opacity = '0'
        span.textContent = character
        fragment.append(span)
        nodeSpans.push(span)
        spans.push(span)
        chars.push(character)
      }
      node.replaceWith(fragment)
      records.push({ original: node, spans: nodeSpans })
    }

    let restored = false
    const restore = (): void => {
      if (restored) return
      restored = true
      for (const record of records) {
        const first = record.spans[0]
        const parent = first?.parentNode
        if (!first || !parent) continue
        parent.insertBefore(record.original, first)
        for (const span of record.spans) span.remove()
      }
      restorers.delete(restore)
    }
    restorers.add(restore)
    return { chars, spans, restore }
  }

  const collectTypedChars = (element: HTMLElement): string[] => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const chars: string[] = []
    let current = walker.nextNode()
    while (current) {
      const text = current as Text
      if (text.data.trim().length > 0) chars.push(...Array.from(text.data))
      current = walker.nextNode()
    }
    return chars
  }

  const releasePendingSection = (section: HTMLElement): void => {
    const animation = pendingSections.get(section)
    if (!animation) return
    pendingSections.delete(section)
    waapi.delete(animation)
    try {
      animation.cancel()
    } catch (error) {
      console.warn('[swarm-cursors] pending section reveal failed', error)
    }
  }

  const typeOut = (
    element: HTMLElement,
    options: { start: number; charMs: number; onPrepared?: () => void },
  ): { endAt: number; hand: Hand } | null => {
    const chars = collectTypedChars(element)
    if (chars.length === 0) return null

    /* Measure from the live text before wrapping: the hand aims at this spot,
     * while the heading stays visible until the approach actually starts. That
     * matters when several sections enter view together and a hand is queued. */
    const range = document.createRange()
    range.selectNodeContents(element)
    const clientRects = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 || rect.height > 0,
    )
    const fallbackRect = element.getBoundingClientRect()
    const firstRect = clientRects[0] ?? fallbackRect
    const lastRect = clientRects[clientRects.length - 1] ?? firstRect
    if (firstRect.width === 0 && firstRect.height === 0) return null

    const editorRect = editor.getBoundingClientRect()
    const startPoint = {
      x: firstRect.left - editorRect.left,
      y: firstRect.top - editorRect.top + editor.scrollTop + firstRect.height / 2,
    }
    const lastPoint = {
      x: lastRect.right - editorRect.left,
      y: lastRect.top - editorRect.top + editor.scrollTop + lastRect.height / 2,
    }
    let currentPoint = startPoint

    const hand = acquireHand(startPoint, options.start, true)
    const approach = hand.actions[hand.actions.length - 1]!
    addHold(hand, 90, 'ibeam', false)

    const { total } = typingSteps(chars, options.charMs)
    const typeAction = addMove(hand, lastPoint, {
      tool: 'ibeam',
      down: false,
      duration: total,
      ease: linear,
      bow: 0,
      customPath: () => currentPoint,
    })
    addHold(hand, 80, 'ibeam', false)

    const caret = document.createElement('i')
    caret.className = 'swarm-caret'
    caret.style.setProperty('--swarm-shape', `var(--swarm-${hand.color})`)
    caret.style.display = 'none'
    caretLayer.append(caret)

    const placeCaret = (span: HTMLSpanElement, edge: 'left' | 'right'): void => {
      const rect = span.getBoundingClientRect()
      const liveEditorRect = editor.getBoundingClientRect()
      const x = (edge === 'left' ? rect.left : rect.right) - liveEditorRect.left
      const y = rect.top - liveEditorRect.top + editor.scrollTop
      caret.style.left = `${x - 1}px`
      caret.style.top = `${y - 0.5}px`
      caret.style.height = `${Math.max(rect.height - 1, 12)}px`
      currentPoint = { x, y: y + rect.height / 2 }
    }

    schedule(approach.t0, () => {
      const preparedNow = prepareTyping(element)
      options.onPrepared?.()
      if (preparedNow.spans.length === 0) {
        preparedNow.restore()
        return
      }
      const actual = typingSteps(preparedNow.chars, options.charMs)
      const typeStart = typeAction.t0
      const typeEnd = typeStart + actual.total
      schedule(typeStart, () => {
        caret.style.display = 'block'
        placeCaret(preparedNow.spans[0]!, 'left')
      })
      for (let index = 0; index < preparedNow.spans.length; index += 1) {
        const span = preparedNow.spans[index]!
        schedule(typeStart + (actual.times[index] ?? actual.total), () => {
          span.style.opacity = '1'
          placeCaret(span, 'right')
        })
      }
      schedule(typeEnd + 140, () => {
        caret.remove()
        preparedNow.restore()
      })
    })

    return { endAt: typeAction.t1, hand }
  }

  const wipeText = (element: HTMLElement, options: { start: number }): { endAt: number; hand: Hand } | null => {
    const box = boxOf(element)
    if (box.w < 12 || box.h < 8) return null
    const startPoint = { x: box.x + 2, y: box.y + box.h / 2 }
    const endPoint = { x: box.x + box.w - 2, y: box.y + box.h / 2 }
    const hand = acquireHand(startPoint, options.start)
    addHold(hand, 70, 'ibeam', false)
    const duration = clamp(box.w * 1.05, 420, 720)
    const sweep = addMove(hand, endPoint, {
      tool: 'ibeam',
      down: false,
      duration,
      ease: easeInOutCubic,
      bow: 0,
    })
    addHold(hand, 70, 'ibeam', false)

    const delay = Math.max(0, sweep.t0 - performance.now())
    playAnimation(
      element,
      [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
      {
        duration: Math.max(sweep.t1 - sweep.t0, 1),
        delay,
        easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
        fill: 'both',
      },
      true,
    )
    return { endAt: sweep.t1, hand }
  }

  /**
   * Hold everything except the typed heading back until the framing cursor has
   * finished its drag. The frame is drawn around blank layout space; the moment
   * it releases, the boxed block arrives first and the surrounding copy follows.
   * Elements already visible before this runs are not hidden until the build
   * actually starts, so a cancelled or failed mount still leaves the page whole.
   */
  const revealSectionContent = (
    section: HTMLElement,
    startAt: number,
    primary: HTMLElement | null,
    heading: HTMLElement | null,
    skipTagline: HTMLElement | null,
  ): void => {
    const targets: HTMLElement[] = []
    for (const child of Array.from(section.children)) {
      if (!(child instanceof HTMLElement)) continue
      if (child === heading || child === skipTagline || child.hidden) continue
      const rect = child.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) continue
      targets.push(child)
    }

    const ordered =
      primary && targets.includes(primary)
        ? [primary, ...targets.filter((target) => target !== primary)]
        : targets
    let order = 0
    for (const target of ordered) {
      const delay = target === primary ? 0 : 70 + Math.min(order * 50, 420)
      animateIn(target, startAt + delay, { duration: 280, offsetY: 6 })
      if (target !== primary) order += 1
    }
  }

  /* ── Section plan ─────────────────────────────────────────────────────── */

  const planSection = (section: HTMLElement): number => {
    const now = performance.now()
    const hero = section.id === 'readme'
    const t0 = now + (hero ? 80 : 110)
    const ends: number[] = [t0 + 650]

    const heading = section.querySelector<HTMLElement>('h1, h2')
    const primary = section.querySelector<HTMLElement>(PRIMARY_TARGETS[section.id] ?? '')
    const headingBox = heading ? boxOf(heading) : null
    const headingTextBox = heading ? textBoxOf(heading) : null
    const sectionBox = boxOf(section)
    const style = window.getComputedStyle(section)
    const paddingLeft = Number.parseFloat(style.paddingLeft) || 0
    const paddingRight = Number.parseFloat(style.paddingRight) || 0
    const contentLeft = sectionBox.x + paddingLeft
    const contentRight = sectionBox.x + sectionBox.w - paddingRight
    const guideTop = sectionBox.y + 18
    const guideBottom = sectionBox.y + sectionBox.h - 18

    let calloutPath: string | null = null
    const calloutSpec = CALLOUTS[section.id]
    if (calloutSpec) {
      for (const selector of calloutSpec.selectors) {
        const target = section.querySelector<HTMLElement>(selector)
        if (!target) continue
        const rect = target.getBoundingClientRect()
        if (rect.width < 2 || rect.height < 2) continue
        const targetBox = calloutSpec.mode === 'text' ? textBoxOf(target) : boxOf(target)
        calloutPath =
          calloutSpec.shape === 'oval'
            ? ovalPath(targetBox, calloutSpec.mode === 'box' ? 8 : 10, calloutSpec.mode === 'box' ? 6 : 6)
            : bracketPath(targetBox)
        break
      }
    }

    if (contentRight - contentLeft > 120 && guideBottom - guideTop > 80) {
      ends.push(
        drawGuide('v', { x: contentLeft, y: guideTop }, { x: contentLeft, y: guideBottom }, t0 + 20),
      )
      ends.push(
        drawGuide('v', { x: contentRight, y: guideTop }, { x: contentRight, y: guideBottom }, t0 + 110),
      )
      const guideY = headingBox ? Math.max(guideTop + 8, headingBox.y - 12) : guideTop + 10
      ends.push(
        drawGuide('h', { x: contentLeft, y: guideY }, { x: contentRight, y: guideY }, t0 + 70),
      )
    }

    let frameInfo: { dragEnd: number; removalAt: number } | null = null
    if (primary) {
      frameInfo = drawFrame(primary, t0 + 240)
      if (frameInfo !== null) ends.push(frameInfo.removalAt)
    }

    const tagline = hero ? section.querySelector<HTMLElement>('.hero-tagline') : null
    /* The boxed block and the surrounding copy arrive only after the crosshair
     * finishes drawing its rectangle; until then the layout space stays blank. */
    const contentRevealAt = frameInfo ? frameInfo.dragEnd + 24 : t0 + 900
    revealSectionContent(section, contentRevealAt, primary, heading, tagline)

    let headingEnd: number | null = null
    if (heading) {
      const typed = typeOut(heading, {
        start: t0 + 30,
        charMs: hero ? 76 : 34,
        onPrepared: () => releasePendingSection(section),
      })
      if (!typed) {
        releasePendingSection(section)
      } else {
        headingEnd = typed.endAt
        ends.push(typed.endAt + 180)
      }
    } else {
      releasePendingSection(section)
    }

    if (tagline) {
      const wiped = wipeText(tagline, { start: t0 + 240 })
      if (wiped) ends.push(wiped.endAt + 90)
    }

    const underlineBox = headingTextBox && headingTextBox.w > 10 ? headingTextBox : headingBox
    let penResult: InkResult | null = null
    if (underlineBox && underlineBox.w > 10) {
      penResult = drawInkPath(underlinePath(underlineBox), {
        start: t0 + 380,
        holdUntil: (headingEnd ?? t0 + 700) + 110,
        fadeDelay: hero ? 1300 : 650,
      })
      if (penResult) ends.push(penResult.removalAt + 40)
    }

    if (!hero && calloutPath) {
      const calloutStart = penResult ? penResult.dragEnd + 180 : t0 + 900
      const callout = drawInkPath(calloutPath, {
        start: calloutStart,
        hand: penResult?.hand,
        fadeDelay: 760,
      })
      if (callout) ends.push(callout.removalAt + 40)
    }

    return Math.max(...ends)
  }

  /* ── Tick / listeners / lifecycle ─────────────────────────────────────── */

  const runFrame = (now: number): boolean => {
    if (timedEvents.length > 0) {
      const due: TimedEvent[] = []
      for (let index = timedEvents.length - 1; index >= 0; index -= 1) {
        if (timedEvents[index]!.at <= now) due.push(...timedEvents.splice(index, 1))
      }
      due.sort((a, b) => a.at - b.at)
      for (const timedEvent of due) {
        if (destroyed) return false
        timedEvent.fn()
      }
    }
    if (destroyed) return false

    for (let index = tweens.length - 1; index >= 0; index -= 1) {
      const tween = tweens[index]!
      if (now < tween.t0) continue
      const raw = clamp((now - tween.t0) / Math.max(tween.t1 - tween.t0, 1), 0, 1)
      tween.fn(raw, now)
      if (raw >= 1) {
        tweens.splice(index, 1)
        tween.onDone?.()
      }
    }
    if (destroyed) return false

    for (const hand of [...hands]) {
      if (destroyed) return false
      updateHand(hand, now)
    }

    const ambientNeedsTick = updateAmbient(now)
    if (destroyed) return false

    return (
      timedEvents.length > 0 ||
      tweens.length > 0 ||
      hands.length > 0 ||
      ambientNeedsTick
    )
  }

  function tick(): void {
    rafId = 0
    if (destroyed) return
    try {
      if (runFrame(performance.now())) ensureTick()
    } catch (error) {
      console.warn('[swarm-cursors] choreography stopped; restoring page', error)
      cleanup()
    }
  }

  const onScroll = (): void => {
    lastScrollAt = performance.now()
    if (ambientActive) ensureTick()
    else if (pointer && pointerInside) queueAmbientCheck(300)
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType && event.pointerType !== 'mouse') return
    if (!finePointerQuery.matches) return
    const editorRect = editor.getBoundingClientRect()
    const now = performance.now()
    pointer = {
      x: event.clientX - editorRect.left,
      y: event.clientY - editorRect.top + editor.scrollTop,
      at: now,
    }
    pointerInside = true
    if (ambientLeaving) cancelAmbientLeave()
    if (ambientActive) {
      ensureTick()
      return
    }
    const delay = Math.max(260, lastBuildEnd + 420 - now, lastScrollAt + 280 - now)
    queueAmbientCheck(delay)
  }

  const onPointerLeave = (): void => {
    pointerInside = false
    if (ambientActive) ensureTick()
  }

  const handleResize = (): void => {
    syncLayerSize()
  }

  /* Hold every not-yet-built section at opacity 0 while preserving its layout
   * height. A section is released only when its heading cursor is ready to
   * type, so nothing can appear before the choreography reaches it. Without
   * JS, reduced motion, or after cleanup, no pending animation exists. */
  for (const section of sections) {
    if (typeof section.animate !== 'function') continue
    try {
      const animation = section.animate([{ opacity: 0 }, { opacity: 0 }], {
        duration: 1000,
        fill: 'both',
      })
      animation.pause()
      waapi.add(animation)
      pendingSections.set(section, animation)
    } catch (error) {
      console.warn('[swarm-cursors] pending section hide skipped', error)
    }
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const section = entry.target
        if (!(section instanceof HTMLElement)) continue
        if (triggered.has(section)) continue
        triggered.add(section)
        observer.unobserve(section)
        syncLayerSize()
        try {
          const endAt = planSection(section)
          lastBuildEnd = Math.max(lastBuildEnd, endAt)
          if (pointer) {
            queueAmbientCheck(Math.max(80, lastBuildEnd + 420 - performance.now()))
          }
        } catch (error) {
          console.warn('[swarm-cursors] choreography failed; restoring page', error)
          cleanup()
        }
      }
    },
    {
      root: editor,
      rootMargin: '0px',
      threshold: 0.01,
    },
  )
  for (const section of sections) observer.observe(section)

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => syncLayerSize())
    resizeObserver.observe(editor)
  }
  window.addEventListener('resize', handleResize, { passive: true })
  editor.addEventListener('scroll', onScroll, { passive: true })
  if (finePointerQuery.matches) {
    editor.addEventListener('pointermove', onPointerMove, { passive: true })
    editor.addEventListener('pointerleave', onPointerLeave, { passive: true })
  }
  if (document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (!destroyed) syncLayerSize()
    })
  }

  function cleanup(): void {
    if (destroyed) return
    destroyed = true
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    timedEvents.length = 0
    tweens.length = 0
    cancelAmbientCheck()
    cancelAmbientLeave()
    observer.disconnect()
    resizeObserver?.disconnect()
    window.removeEventListener('resize', handleResize)
    editor.removeEventListener('scroll', onScroll)
    editor.removeEventListener('pointermove', onPointerMove)
    editor.removeEventListener('pointerleave', onPointerLeave)
    for (const animation of [...waapi]) {
      try {
        animation.cancel()
      } catch (error) {
        console.warn('[swarm-cursors] animation cleanup failed', error)
      }
    }
    waapi.clear()
    pendingSections.clear()
    for (const restore of [...restorers]) {
      try {
        restore()
      } catch (error) {
        console.warn('[swarm-cursors] text restore failed', error)
      }
    }
    restorers.clear()
    hands.length = 0
    ambientHands.length = 0
    layer.remove()
  }

  return cleanup
}

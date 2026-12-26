import { onMounted, onUnmounted } from 'vue'

const APPEAR_TOP_RATIO = 0.88
const APPEAR_BOTTOM_RATIO = 0.12
const ANIMATION_MS = 500
const MIN_OFFSET_PX = 20
const COOLDOWN_MS = 420

let suppressedUntil = 0

export function suppressSmartScroll(durationMs = 800): void {
  suppressedUntil = Math.max(suppressedUntil, performance.now() + durationMs)
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3
}

export function useSmartSectionScroll(selector = '.snap-section') {
  let lastScrollY = 0
  let animFrame = 0
  let activeDirection: 'down' | 'up' | null = null
  let cooldownUntil = 0

  function prefersReducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function hasOpenDialog(): boolean {
    return Boolean(document.querySelector('dialog[open]'))
  }

  function stopAnimation() {
    if (animFrame) {
      cancelAnimationFrame(animFrame)
      animFrame = 0
    }
    activeDirection = null
  }

  function animateTo(targetTop: number, dir: 'down' | 'up') {
    const startY = window.scrollY
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    const clampedTarget = Math.min(maxY, Math.max(0, targetTop))
    const delta = clampedTarget - startY

    if (Math.abs(delta) < MIN_OFFSET_PX) return

    stopAnimation()
    activeDirection = dir
    const startTime = performance.now()

    function step(now: number) {
      const progress = Math.min(1, Math.max(0, (now - startTime) / ANIMATION_MS))
      window.scrollTo({ top: startY + delta * easeOutCubic(progress), behavior: 'instant' })
      lastScrollY = window.scrollY

      if (progress < 1) {
        animFrame = requestAnimationFrame(step)
      } else {
        animFrame = 0
        activeDirection = null
        cooldownUntil = performance.now() + COOLDOWN_MS
      }
    }

    animFrame = requestAnimationFrame(step)
  }

  function sectionTargetTop(el: HTMLElement): number {
    return window.scrollY + el.getBoundingClientRect().top
  }

  function onScroll() {
    const currentY = window.scrollY
    const now = performance.now()
    if (activeDirection || now < cooldownUntil || now < suppressedUntil) {
      lastScrollY = currentY
      return
    }
    if (prefersReducedMotion() || hasOpenDialog()) {
      lastScrollY = currentY
      return
    }

    const deltaY = currentY - lastScrollY
    lastScrollY = currentY
    if (Math.abs(deltaY) < 2) return

    const dir: 'down' | 'up' = deltaY > 0 ? 'down' : 'up'
    const sections = Array.from(document.querySelectorAll<HTMLElement>(selector))
    if (sections.length < 2) return

    const viewportHeight = window.innerHeight

    if (dir === 'down') {
      for (let i = 0; i < sections.length - 1; i++) {
        const next = sections[i + 1]!
        const nextRect = next.getBoundingClientRect()
        if (nextRect.top > MIN_OFFSET_PX && nextRect.top <= viewportHeight * APPEAR_TOP_RATIO) {
          animateTo(sectionTargetTop(next), 'down')
          return
        }
      }
    } else {
      for (let i = sections.length - 1; i > 0; i--) {
        const prev = sections[i - 1]!
        const prevRect = prev.getBoundingClientRect()
        if (
          prevRect.bottom >= viewportHeight * APPEAR_BOTTOM_RATIO &&
          prevRect.bottom < viewportHeight - MIN_OFFSET_PX
        ) {
          animateTo(sectionTargetTop(prev), 'up')
          return
        }
      }

      const last = sections.at(-1)!
      const lastRect = last.getBoundingClientRect()
      if (lastRect.top < -MIN_OFFSET_PX && lastRect.top >= -viewportHeight * 0.5) {
        animateTo(sectionTargetTop(last), 'up')
      }
    }
  }

  function onWheel(event: WheelEvent) {
    if (!activeDirection) return
    const wheelDir = event.deltaY > 0 ? 'down' : 'up'
    if (wheelDir !== activeDirection) {
      stopAnimation()
    }
  }

  function onTouchStart() {
    stopAnimation()
  }

  onMounted(() => {
    lastScrollY = window.scrollY
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
  })

  onUnmounted(() => {
    stopAnimation()
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('wheel', onWheel)
    window.removeEventListener('touchstart', onTouchStart)
  })
}

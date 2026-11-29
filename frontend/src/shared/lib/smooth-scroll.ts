export interface SmoothScrollOptions {
  offset?: number
  durationMs?: number
  focusTarget?: boolean
}

let activeScrollFrame = 0
let cancelActiveScroll: (() => void) | null = null

export function smoothScrollToElement(
  target: HTMLElement | null,
  { offset = 136, durationMs = 820, focusTarget = true }: SmoothScrollOptions = {},
) {
  if (!target) return
  cancelActiveScroll?.()

  const targetY = Math.max(
    0,
    Math.min(
      target.getBoundingClientRect().top + window.scrollY - offset,
      document.documentElement.scrollHeight - window.innerHeight,
    ),
  )

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduceMotion || Math.abs(targetY - window.scrollY) < 4) {
    window.scrollTo(0, targetY)
    if (focusTarget) target.focus({ preventScroll: true })
    return
  }

  const startY = window.scrollY
  const distance = targetY - startY
  const startTime = performance.now()

  const cleanupListeners = () => {
    window.removeEventListener('wheel', stopOnUserInput)
    window.removeEventListener('touchstart', stopOnUserInput)
    window.removeEventListener('keydown', stopOnUserInput)
    cancelActiveScroll = null
  }

  const stopOnUserInput = () => {
    if (activeScrollFrame) cancelAnimationFrame(activeScrollFrame)
    activeScrollFrame = 0
    cleanupListeners()
  }

  cancelActiveScroll = stopOnUserInput
  window.addEventListener('wheel', stopOnUserInput, { passive: true })
  window.addEventListener('touchstart', stopOnUserInput, { passive: true })
  window.addEventListener('keydown', stopOnUserInput, { passive: true })

  // Quartic ease-in-out curve for a smooth, deliberate glide into the catalog
  const easeInOutQuart = (t: number) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2)

  const tick = (now: number) => {
    const progress = Math.min(1, (now - startTime) / durationMs)
    const eased = easeInOutQuart(progress)
    window.scrollTo(0, startY + distance * eased)
    if (progress < 1) {
      activeScrollFrame = requestAnimationFrame(tick)
    } else {
      activeScrollFrame = 0
      cleanupListeners()
      if (focusTarget) target.focus({ preventScroll: true })
    }
  }

  activeScrollFrame = requestAnimationFrame(tick)
}

export function smoothScrollToTop(durationMs = 720) {
  cancelActiveScroll?.()
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduceMotion || window.scrollY < 4) {
    window.scrollTo(0, 0)
    return
  }
  const startY = window.scrollY
  const startTime = performance.now()
  const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4)

  const stopOnUserInput = () => {
    if (activeScrollFrame) cancelAnimationFrame(activeScrollFrame)
    activeScrollFrame = 0
    window.removeEventListener('wheel', stopOnUserInput)
    window.removeEventListener('touchstart', stopOnUserInput)
    cancelActiveScroll = null
  }
  cancelActiveScroll = stopOnUserInput
  window.addEventListener('wheel', stopOnUserInput, { passive: true })
  window.addEventListener('touchstart', stopOnUserInput, { passive: true })

  const tick = (now: number) => {
    const progress = Math.min(1, (now - startTime) / durationMs)
    window.scrollTo(0, startY * (1 - easeOutQuart(progress)))
    if (progress < 1) {
      activeScrollFrame = requestAnimationFrame(tick)
    } else {
      activeScrollFrame = 0
      window.removeEventListener('wheel', stopOnUserInput)
      window.removeEventListener('touchstart', stopOnUserInput)
      cancelActiveScroll = null
    }
  }
  activeScrollFrame = requestAnimationFrame(tick)
}

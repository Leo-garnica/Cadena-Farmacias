import { memo, useEffect, useRef, useState } from 'react'
import './wave-backdrop.css'

interface WaveBackdropProps {
  imgClassName?: string
  priority?: boolean
  intensity?: 'hero' | 'panel'
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export const WaveBackdrop = memo(function WaveBackdrop({
  imgClassName = 'vf-hero-wave',
  priority = true,
  intensity = 'hero',
}: WaveBackdropProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [reduced, setReduced] = useState(prefersReducedMotion)
  const [videoReady, setVideoReady] = useState(false)

  useEffect(() => {
    const reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onReducedChange = (event: MediaQueryListEvent) => {
      setReduced(event.matches)
    }
    reducedMedia.addEventListener('change', onReducedChange)
    setReduced(reducedMedia.matches)
    return () => {
      reducedMedia.removeEventListener('change', onReducedChange)
    }
  }, [])

  useEffect(() => {
    if (reduced) return
    const container = wrapRef.current
    const video = videoRef.current
    if (!container || !video) return

    let inView = true

    const syncPlayback = () => {
      if (!inView || document.hidden) {
        video.pause()
        return
      }
      const playPromise = video.play()
      if (playPromise) {
        playPromise.catch(() => {
          // Autoplay blocked by browser policy; crisp Blender poster remains visible
        })
      }
    }

    const onVisibility = () => {
      syncPlayback()
    }

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            entries => {
              inView = entries[0]?.isIntersecting ?? true
              syncPlayback()
            },
            { threshold: 0.01 },
          )
        : null
    intersectionObserver?.observe(container)

    document.addEventListener('visibilitychange', onVisibility)
    syncPlayback()

    return () => {
      intersectionObserver?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      video.pause()
    }
  }, [intensity, reduced])

  return (
    <div
      ref={wrapRef}
      className={`vf-wave-backdrop vf-wave-backdrop--${intensity}`}
      data-wave-animated={reduced ? 'false' : 'true'}
      aria-hidden="true"
    >
      <img
        className={`${imgClassName} vf-wave-poster`}
        src="/images/hero-wave.webp"
        alt=""
        width={1280}
        height={720}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
      />
      {!reduced && (
        <video
          ref={videoRef}
          className={`vf-wave-video${videoReady ? ' is-ready' : ''}`}
          autoPlay
          loop
          muted
          playsInline
          preload={priority ? 'auto' : 'metadata'}
          poster="/images/hero-wave.webp"
          aria-hidden="true"
          tabIndex={-1}
          onCanPlay={() => setVideoReady(true)}
          onPlaying={() => setVideoReady(true)}
        >
          <source src="/images/hero-wave.webm" type="video/webm" />
          <source src="/images/hero-wave.mp4" type="video/mp4" />
        </video>
      )}
    </div>
  )
})

import { useEffect, useRef, useState } from 'react';
import {
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface XVideoPlayerProps {
  src: string;
  poster?: string;
  mode: 'inline' | 'fullscreen';
  protectedMedia?: boolean;
  blackedOut?: boolean;
  chromeVisible?: boolean;
  hasPostMeta?: boolean;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  onToggleChrome?: () => void;
  onOpenFullscreen?: () => void;
  onLoadedMetadata?: (width: number, height: number) => void;
  videoRefCallback?: (el: HTMLVideoElement | null) => void;
  externalPaused?: boolean;
}

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

function formatMediaTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function XVideoPlayer({
  src,
  poster,
  mode,
  protectedMedia = false,
  blackedOut = false,
  chromeVisible = true,
  hasPostMeta: _hasPostMeta = false,
  playbackRate,
  onPlaybackRateChange,
  onToggleChrome,
  onOpenFullscreen,
  onLoadedMetadata,
  videoRefCallback,
  externalPaused = false,
}: XVideoPlayerProps) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const instanceIdRef = useRef(`xvid_${Math.random().toString(36).slice(2)}`);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(mode === 'inline');
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [scrubbing, setScrubbing] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const effectiveSpeed = playbackRate ?? SPEEDS[speedIdx];

  useEffect(() => {
    const v = internalRef.current;
    if (v) {
      v.playbackRate = effectiveSpeed;
    }
    if (playbackRate !== undefined) {
      const idx = SPEEDS.indexOf(playbackRate);
      if (idx !== -1) setSpeedIdx(idx);
    }
  }, [effectiveSpeed, playbackRate]);

  useEffect(() => {
    const onOtherActive = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id: string }>).detail;
      if (detail && detail.id !== instanceIdRef.current && internalRef.current && !internalRef.current.paused) {
        internalRef.current.pause();
      }
    };
    window.addEventListener('boo:video-active', onOtherActive);
    return () => window.removeEventListener('boo:video-active', onOtherActive);
  }, []);

  useEffect(() => {
    if (externalPaused && internalRef.current && !internalRef.current.paused) {
      internalRef.current.pause();
    }
  }, [externalPaused]);

  const readVideoDuration = (v: HTMLVideoElement | null): number => {
    if (!v) return 0;
    if (Number.isFinite(v.duration) && v.duration > 0) return v.duration;
    if (v.seekable && v.seekable.length > 0) {
      const end = v.seekable.end(v.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) return end;
    }
    return 0;
  };

  useEffect(() => {
    const v = internalRef.current;
    if (v && v.readyState >= 2) {
      setVideoReady(true);
    } else {
      setVideoReady(false);
    }
    const d = readVideoDuration(v);
    setDuration(d);
    setCurrentTime(v && d > 0 ? v.currentTime : 0);
  }, [src]);

  useEffect(() => {
    if (!playing || scrubbing) return;
    const id = window.setInterval(() => {
      const v = internalRef.current;
      if (!v) return;
      const d = readVideoDuration(v);
      if (d > 0) setDuration((prev) => (Math.abs(prev - d) > 0.05 ? d : prev));
      setCurrentTime(v.currentTime);
    }, 150);
    return () => window.clearInterval(id);
  }, [playing, scrubbing]);

  const bindRef = (el: HTMLVideoElement | null) => {
    internalRef.current = el;
    videoRefCallback?.(el);
  };

  // X-style muted autoplay when visible in viewport (inline mode)
  useEffect(() => {
    if (mode !== 'inline') return;
    const container = containerRef.current;
    const video = internalRef.current;
    if (!container || !video || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry || !internalRef.current) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6 && !blackedOut && !externalPaused) {
          internalRef.current.play().catch(() => {});
        } else {
          internalRef.current.pause();
        }
      },
      { threshold: [0, 0.6] }
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [mode, blackedOut, externalPaused, src]);

  // Auto-play in fullscreen when opened and pause any background/inline video
  useEffect(() => {
    if (mode !== 'fullscreen') return;
    window.dispatchEvent(new CustomEvent('boo:video-active', { detail: { id: instanceIdRef.current } }));
    const video = internalRef.current;
    if (!video || blackedOut) return;
    video.muted = muted;
    video.play().catch(() => {
      video.muted = true;
      setMuted(true);
      video.play().catch(() => {});
    });
  }, [mode, src]);

  // Pause immediately if blackout shield triggers
  useEffect(() => {
    if (blackedOut && internalRef.current && !internalRef.current.paused) {
      internalRef.current.pause();
    }
  }, [blackedOut]);

  const togglePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const v = internalRef.current;
    if (!v) return;
    if (v.paused) {
      if (!v.muted || mode === 'fullscreen') {
        window.dispatchEvent(new CustomEvent('boo:video-active', { detail: { id: instanceIdRef.current } }));
      }
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = internalRef.current;
    if (!v) return;
    const next = !v.muted;
    v.muted = next;
    setMuted(next);
    if (!next && !v.paused) {
      window.dispatchEvent(new CustomEvent('boo:video-active', { detail: { id: instanceIdRef.current } }));
    }
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = internalRef.current;
    if (!v) return;
    const nextIdx = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(nextIdx);
    const nextRate = SPEEDS[nextIdx];
    v.playbackRate = nextRate;
    onPlaybackRateChange?.(nextRate);
  };

  const seekFromClientX = (clientX: number) => {
    const track = scrubRef.current;
    const v = internalRef.current;
    if (!track || !v || !duration) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const target = ratio * duration;
    v.currentTime = target;
    setCurrentTime(target);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const remaining = Math.max(0, duration - currentTime);

  const blockContext = (e: React.SyntheticEvent) => {
    if (protectedMedia) e.preventDefault();
  };

  return (
    <div
      ref={containerRef}
      className="x-video-shell"
      onContextMenu={blockContext}
      onClick={(e) => {
        e.stopPropagation();
        if (mode === 'inline') {
          onOpenFullscreen?.();
        } else {
          onToggleChrome?.();
        }
      }}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#000000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <video
        ref={bindRef}
        src={!poster && /^https?:\/\//i.test(src) && !src.includes('#') ? `${src}#t=0.1` : src}
        poster={poster || undefined}
        playsInline
        loop={mode === 'inline'}
        muted={muted}
        preload={src.startsWith('data:') || src.startsWith('blob:') ? 'auto' : 'metadata'}
        controlsList="nodownload noplaybackrate"
        disablePictureInPicture={protectedMedia}
        disableRemotePlayback={protectedMedia}
        onContextMenu={blockContext}
        onPlay={() => {
          setPlaying(true);
          setVideoReady(true);
        }}
        onPlaying={() => setVideoReady(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedData={() => setVideoReady(true)}
        onCanPlay={() => setVideoReady(true)}
        onError={() => setVideoReady(true)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          const d = readVideoDuration(v);
          if (d > 0) setDuration(d);
          if (v.videoWidth && v.videoHeight) onLoadedMetadata?.(v.videoWidth, v.videoHeight);
          setVideoReady(true);
        }}
        onDurationChange={(e) => {
          const v = e.currentTarget;
          const d = readVideoDuration(v);
          if (d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (!videoReady) setVideoReady(true);
          const d = readVideoDuration(v);
          if (d > 0) setDuration((prev) => (Math.abs(prev - d) > 0.05 ? d : prev));
          if (!scrubbing) setCurrentTime(v.currentTime);
          if (v.buffered.length > 0 && d > 0) {
            const end = v.buffered.end(v.buffered.length - 1);
            setBufferedPct(Math.min(100, (end / d) * 100));
          }
        }}
        style={{
          width: '100%',
          height: '100%',
          maxWidth: mode === 'fullscreen' ? '100vw' : '100%',
          maxHeight: mode === 'fullscreen' ? '100dvh' : '100%',
          objectFit: mode === 'fullscreen' ? 'contain' : 'cover',
          display: 'block',
          visibility: protectedMedia && blackedOut ? 'hidden' : 'visible',
        }}
      />

      {/* X-style dark loading shimmer + subtle spinner until first frame is ready */}
      {!videoReady && !(protectedMedia && blackedOut) && (
        <div
          className="boo-skeleton-dark"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div className="x-vid-loading-spinner" />
        </div>
      )}

      {/* INLINE MODE: Minimal X-style Feed Video HUD */}
      {mode === 'inline' && (
        <>
          {!playing && videoReady && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 4,
              }}
            >
              <button
                type="button"
                aria-label="Play video"
                onClick={togglePlay}
                className="x-vid-inline-play"
              >
                <Play size={22} fill="#FFFFFF" style={{ marginLeft: 2 }} />
              </button>
            </div>
          )}

          {duration > 0 && (
            <div className="x-vid-time-pill tabular">
              {formatMediaTime(remaining)}
            </div>
          )}

          <button
            type="button"
            aria-label={muted ? 'Unmute video' : 'Mute video'}
            onClick={toggleMute}
            className="x-vid-inline-mute"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
        </>
      )}

      {/* FULLSCREEN MODE: Clean, Borderless X-style Video Controls */}
      {mode === 'fullscreen' && (
        <>
          {/* Single clean center Play icon ONLY when paused */}
          {!playing && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 6,
              }}
            >
              <button
                type="button"
                aria-label="Play video"
                onClick={togglePlay}
                className="x-vid-ghost-center-play"
              >
                <Play size={42} fill="#FFFFFF" style={{ marginLeft: 4 }} />
              </button>
            </div>
          )}

          {/* Bottom Scrubber & Clean Borderless Controls Strip */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 'calc(10px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)))',
              zIndex: 14,
              padding: '0 16px',
              maxWidth: 560,
              margin: '0 auto',
              opacity: chromeVisible ? 1 : 0,
              pointerEvents: chromeVisible ? 'auto' : 'none',
              transition: 'opacity 160ms ease',
            }}
          >
            {/* Thin Scrubbable Timeline */}
            <div
              ref={scrubRef}
              role="slider"
              aria-label="Video timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              onPointerDown={(e) => {
                e.stopPropagation();
                setScrubbing(true);
                e.currentTarget.setPointerCapture(e.pointerId);
                seekFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (!scrubbing) return;
                seekFromClientX(e.clientX);
              }}
              onPointerUp={(e) => {
                if (!scrubbing) return;
                setScrubbing(false);
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }}
              style={{
                padding: '10px 0 8px',
                cursor: 'pointer',
                touchAction: 'none',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  height: scrubbing ? 5 : 3,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.28)',
                  transition: 'height 120ms ease',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${bufferedPct}%`,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.42)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${progressPct}%`,
                    borderRadius: 999,
                    background: '#FFFFFF',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: `${progressPct}%`,
                    transform: 'translate(-50%, -50%)',
                    width: scrubbing ? 14 : 10,
                    height: scrubbing ? 14 : 10,
                    borderRadius: '50%',
                    background: '#FFFFFF',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.55)',
                    transition: 'width 120ms ease, height 120ms ease',
                  }}
                />
              </div>
            </div>

            {/* Clean Borderless Icon Row: Play/Pause · Time  |  Speed · Mute */}
            <div className="row-between" style={{ gap: 12 }}>
              <div className="row" style={{ gap: 12 }}>
                <button
                  type="button"
                  aria-label={playing ? 'Pause' : 'Play'}
                  onClick={togglePlay}
                  className="x-vid-clean-btn"
                >
                  {playing ? <Pause size={18} fill="#FFFFFF" /> : <Play size={18} fill="#FFFFFF" />}
                </button>
                <span
                  className="tabular"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'rgba(255,255,255,0.9)',
                    textShadow: '0 1px 3px rgba(0,0,0,0.65)',
                  }}
                >
                  {duration > 0 ? `-${formatMediaTime(remaining)}` : '0:00'}
                </span>
              </div>

              <div className="row" style={{ gap: 14 }}>
                <button
                  type="button"
                  aria-label="Change playback speed"
                  onClick={cycleSpeed}
                  className="x-vid-clean-btn tabular"
                  style={{ fontSize: 12.5, fontWeight: 600 }}
                >
                  {SPEEDS[speedIdx]}x
                </button>
                <button
                  type="button"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  onClick={toggleMute}
                  className="x-vid-clean-btn"
                >
                  {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {protectedMedia && blackedOut && (
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: '#000000', zIndex: 12 }} />
      )}
    </div>
  );
}

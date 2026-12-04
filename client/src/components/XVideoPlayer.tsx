import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface XVideoPlayerProps {
  src: string;
  mode: 'inline' | 'fullscreen';
  protectedMedia?: boolean;
  blackedOut?: boolean;
  chromeVisible?: boolean;
  onToggleChrome?: () => void;
  onOpenFullscreen?: () => void;
  onLoadedMetadata?: (width: number, height: number) => void;
  videoRefCallback?: (el: HTMLVideoElement | null) => void;
}

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

function formatMediaTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function XVideoPlayer({
  src,
  mode,
  protectedMedia = false,
  blackedOut = false,
  chromeVisible = true,
  onToggleChrome,
  onOpenFullscreen,
  onLoadedMetadata,
  videoRefCallback,
}: XVideoPlayerProps) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(mode === 'inline');
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);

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
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6 && !blackedOut) {
          internalRef.current.play().catch(() => {});
        } else {
          internalRef.current.pause();
        }
      },
      { threshold: [0, 0.6] }
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [mode, blackedOut]);

  // Auto-play with sound in fullscreen when opened
  useEffect(() => {
    if (mode !== 'fullscreen') return;
    const video = internalRef.current;
    if (!video || blackedOut) return;
    video.muted = muted;
    video.play().catch(() => {
      // Fallback to muted autoplay if browser blocks unmuted play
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
  };

  const skipBy = (delta: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const v = internalRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
    setCurrentTime(v.currentTime);
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = internalRef.current;
    if (!v) return;
    const nextIdx = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(nextIdx);
    v.playbackRate = SPEEDS[nextIdx];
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
        src={src}
        playsInline
        loop={mode === 'inline'}
        muted={muted}
        preload="metadata"
        controlsList="nodownload noplaybackrate"
        disablePictureInPicture={protectedMedia}
        disableRemotePlayback={protectedMedia}
        onContextMenu={blockContext}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration)) setDuration(v.duration);
          if (v.videoWidth && v.videoHeight) onLoadedMetadata?.(v.videoWidth, v.videoHeight);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (!scrubbing) setCurrentTime(v.currentTime);
          if (v.buffered.length > 0 && v.duration > 0) {
            const end = v.buffered.end(v.buffered.length - 1);
            setBufferedPct(Math.min(100, (end / v.duration) * 100));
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

      {/* INLINE MODE: Minimal X-style Feed Video HUD */}
      {mode === 'inline' && (
        <>
          {/* Center play button when paused */}
          {!playing && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 5,
              }}
            >
              <button
                type="button"
                aria-label="Play video"
                onClick={togglePlay}
                className="x-vid-center-btn"
                style={{ width: 48, height: 48, pointerEvents: 'auto' }}
              >
                <Play size={22} fill="#FFFFFF" style={{ marginLeft: 2 }} />
              </button>
            </div>
          )}

          {/* Bottom-left remaining time badge */}
          {duration > 0 && (
            <div className="x-vid-time-pill tabular">
              {formatMediaTime(remaining)}
            </div>
          )}

          {/* Bottom-right Mute / Unmute + Expand */}
          <div
            style={{
              position: 'absolute',
              right: 8,
              bottom: 8,
              zIndex: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <button
              type="button"
              aria-label={muted ? 'Unmute video' : 'Mute video'}
              onClick={toggleMute}
              className="x-vid-pill-btn"
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            {onOpenFullscreen && (
              <button
                type="button"
                aria-label="Open full-screen video"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenFullscreen();
                }}
                className="x-vid-pill-btn"
              >
                <Maximize2 size={13} />
              </button>
            )}
          </div>

          {/* Ultra-thin inline progress hairline along bottom edge */}
          {duration > 0 && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 2.5,
                background: 'rgba(255,255,255,0.22)',
                zIndex: 3,
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: '100%',
                  background: '#10B981',
                  transition: 'width 120ms linear',
                }}
              />
            </div>
          )}
        </>
      )}

      {/* FULLSCREEN MODE: Native X-style Interactive Video Controls */}
      {mode === 'fullscreen' && (
        <>
          {/* Center Transport Controls (-10s · Play/Pause · +10s) */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 28,
              pointerEvents: 'none',
              opacity: chromeVisible || !playing ? 1 : 0,
              transition: 'opacity 180ms ease',
              zIndex: 6,
            }}
          >
            <button
              type="button"
              aria-label="Rewind 10 seconds"
              onClick={(e) => skipBy(-10, e)}
              className="x-vid-skip-btn"
              style={{ pointerEvents: chromeVisible || !playing ? 'auto' : 'none' }}
            >
              <RotateCcw size={20} />
              <span>10</span>
            </button>
            <button
              type="button"
              aria-label={playing ? 'Pause video' : 'Play video'}
              onClick={togglePlay}
              className="x-vid-center-btn"
              style={{
                width: 60,
                height: 60,
                pointerEvents: chromeVisible || !playing ? 'auto' : 'none',
              }}
            >
              {playing ? <Pause size={26} fill="#FFFFFF" /> : <Play size={26} fill="#FFFFFF" style={{ marginLeft: 3 }} />}
            </button>
            <button
              type="button"
              aria-label="Forward 10 seconds"
              onClick={(e) => skipBy(10, e)}
              className="x-vid-skip-btn"
              style={{ pointerEvents: chromeVisible || !playing ? 'auto' : 'none' }}
            >
              <RotateCw size={20} />
              <span>10</span>
            </button>
          </div>

          {/* Bottom Scrubber & Controls Strip (sits cleanly above post metadata HUD) */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 124,
              zIndex: 11,
              padding: '0 16px',
              maxWidth: 560,
              margin: '0 auto',
              opacity: chromeVisible ? 1 : 0,
              pointerEvents: chromeVisible ? 'auto' : 'none',
              transition: 'opacity 180ms ease',
            }}
          >
            {/* Scrubbable Progress Bar */}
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
                padding: '10px 0',
                cursor: 'pointer',
                touchAction: 'none',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  height: scrubbing ? 6 : 4,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.24)',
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
                    background: 'rgba(255,255,255,0.38)',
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
                    background: '#10B981',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: `${progressPct}%`,
                    transform: 'translate(-50%, -50%)',
                    width: scrubbing ? 16 : 12,
                    height: scrubbing ? 16 : 12,
                    borderRadius: '50%',
                    background: '#FFFFFF',
                    boxShadow: '0 1px 6px rgba(0,0,0,0.45)',
                    transition: 'width 120ms ease, height 120ms ease',
                  }}
                />
              </div>
            </div>

            {/* Bottom Control Row: Play · Time · Speed · Mute */}
            <div className="row-between" style={{ gap: 10, paddingBottom: 4 }}>
              <div className="row" style={{ gap: 10 }}>
                <button
                  type="button"
                  aria-label={playing ? 'Pause' : 'Play'}
                  onClick={togglePlay}
                  className="x-vid-pill-btn"
                  style={{ width: 32, height: 32 }}
                >
                  {playing ? <Pause size={15} fill="#FFFFFF" /> : <Play size={15} fill="#FFFFFF" style={{ marginLeft: 1 }} />}
                </button>
                <span
                  className="tabular"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: '#FFFFFF',
                    textShadow: '0 1px 3px rgba(0,0,0,0.6)',
                  }}
                >
                  {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
                </span>
              </div>

              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  aria-label="Change playback speed"
                  onClick={cycleSpeed}
                  className="x-vid-speed-pill tabular"
                >
                  {SPEEDS[speedIdx]}x
                </button>
                <button
                  type="button"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  onClick={toggleMute}
                  className="x-vid-pill-btn"
                  style={{ width: 32, height: 32 }}
                >
                  {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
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

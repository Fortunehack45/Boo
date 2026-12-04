import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { PostMediaItem } from '../api';

interface PostMediaGridProps {
  items?: PostMediaItem[];
  fallbackUrl?: string;
  protectedMedia?: boolean;
}

export function PostMediaGrid({ items, fallbackUrl, protectedMedia = false }: PostMediaGridProps) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [blackedOut, setBlackedOut] = useState(false);
  const blackoutTimerRef = useRef<number | null>(null);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);

  const mediaList: PostMediaItem[] =
    items && items.length > 0
      ? items
      : fallbackUrl && (fallbackUrl.startsWith('http') || fallbackUrl.startsWith('data:image/'))
        ? [{ type: 'image', url: fallbackUrl }]
        : [];

  useEffect(() => {
    if (!protectedMedia || mediaList.length === 0) return;

    const pauseAllVideos = () => {
      for (const v of videoRefs.current) {
        if (v && !v.paused) {
          try {
            v.pause();
          } catch {
            // ignore
          }
        }
      }
    };

    const triggerTimedBlackout = (ms = 1800) => {
      setBlackedOut(true);
      pauseAllVideos();
      if (blackoutTimerRef.current) window.clearTimeout(blackoutTimerRef.current);
      blackoutTimerRef.current = window.setTimeout(() => {
        if (document.visibilityState === 'visible' && document.hasFocus()) {
          setBlackedOut(false);
        }
      }, ms);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        setBlackedOut(true);
        pauseAllVideos();
      } else if (document.hasFocus()) {
        setBlackedOut(false);
      }
    };

    const handleBlur = () => {
      setBlackedOut(true);
      pauseAllVideos();
    };

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        setBlackedOut(false);
      }
    };

    const handleBeforePrint = () => {
      setBlackedOut(true);
      pauseAllVideos();
    };

    const handleAfterPrint = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        setBlackedOut(false);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isPrintScreen = e.key === 'PrintScreen' || e.code === 'PrintScreen';
      const isMacShot = e.metaKey && e.shiftKey && (key === '3' || key === '4' || key === '5');
      const isWinSnip = (e.metaKey || e.ctrlKey) && e.shiftKey && key === 's';
      const isSaveOrPrint = (e.metaKey || e.ctrlKey) && (key === 's' || key === 'p');

      if (isPrintScreen || isMacShot || isWinSnip || isSaveOrPrint) {
        e.preventDefault();
        triggerTimedBlackout(1800);
        if (isPrintScreen && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText('').catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('keyup', handleKey, true);

    return () => {
      if (blackoutTimerRef.current) window.clearTimeout(blackoutTimerRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('keyup', handleKey, true);
    };
  }, [protectedMedia, mediaList.length]);

  if (mediaList.length === 0) return null;

  const images = mediaList.filter((m) => m.type === 'image');
  const videos = mediaList.filter((m) => m.type === 'video');

  const blockContext = (e: React.SyntheticEvent) => {
    if (protectedMedia) e.preventDefault();
  };

  return (
    <>
      {images.length > 0 && (
        <div
          className={`post-media-grid count-${Math.min(images.length, 4)} ${protectedMedia ? 'protected-media-wrap' : ''}`}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={blockContext}
          onDragStart={blockContext}
        >
          {images.slice(0, 4).map((item, idx) => (
            <div
              key={idx}
              className="post-media-tile"
              style={{
                position: 'relative',
                background: protectedMedia && blackedOut ? '#000000' : undefined,
                cursor: 'zoom-in',
                userSelect: protectedMedia ? 'none' : undefined,
                WebkitUserSelect: protectedMedia ? 'none' : undefined,
              }}
              onClick={() => setLightboxUrl(item.url)}
              onContextMenu={blockContext}
            >
              <img
                src={item.url}
                alt={`Post photo ${idx + 1}`}
                loading="lazy"
                draggable={!protectedMedia}
                onContextMenu={blockContext}
                onDragStart={blockContext}
                style={{
                  cursor: 'zoom-in',
                  visibility: protectedMedia && blackedOut ? 'hidden' : 'visible',
                  pointerEvents: protectedMedia ? 'none' : undefined,
                  userSelect: protectedMedia ? 'none' : undefined,
                  WebkitUserSelect: protectedMedia ? 'none' : undefined,
                  WebkitTouchCallout: protectedMedia ? 'none' : undefined,
                } as React.CSSProperties}
              />
              {protectedMedia && (
                <div
                  aria-hidden="true"
                  onContextMenu={blockContext}
                  onDragStart={blockContext}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: blackedOut ? '#000000' : 'transparent',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    WebkitTouchCallout: 'none',
                  } as React.CSSProperties}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {videos.map((item, idx) => (
        <div
          key={`vid-${idx}`}
          className={`post-media-grid count-1 ${protectedMedia ? 'protected-media-wrap' : ''}`}
          style={{
            position: 'relative',
            background: protectedMedia && blackedOut ? '#000000' : undefined,
          }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={blockContext}
        >
          <video
            ref={(el) => {
              videoRefs.current[idx] = el;
            }}
            src={item.url}
            controls
            playsInline
            preload="metadata"
            controlsList={protectedMedia ? 'nodownload noplaybackrate' : undefined}
            disablePictureInPicture={protectedMedia}
            disableRemotePlayback={protectedMedia}
            onContextMenu={blockContext}
            className="post-video"
            style={{
              visibility: protectedMedia && blackedOut ? 'hidden' : 'visible',
            }}
          />
          {protectedMedia && blackedOut && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                background: '#000000',
              }}
            />
          )}
        </div>
      ))}

      {lightboxUrl && (
        <div
          className={`lightbox-backdrop ${protectedMedia ? 'protected-media-wrap' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setLightboxUrl(null);
          }}
          onContextMenu={blockContext}
        >
          <button
            type="button"
            aria-label="Close image"
            onClick={() => setLightboxUrl(null)}
            style={{
              position: 'fixed',
              top: 16,
              right: 16,
              zIndex: 2,
              width: 38,
              height: 38,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(14,17,22,0.75)',
              color: '#FFFFFF',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={20} />
          </button>
          <div
            style={{
              position: 'relative',
              background: protectedMedia && blackedOut ? '#000000' : undefined,
              maxWidth: '94vw',
              maxHeight: '90vh',
            }}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={blockContext}
          >
            <img
              src={lightboxUrl}
              alt="Full size preview"
              className="lightbox-img"
              draggable={!protectedMedia}
              onContextMenu={blockContext}
              onDragStart={blockContext}
              style={{
                visibility: protectedMedia && blackedOut ? 'hidden' : 'visible',
                pointerEvents: protectedMedia ? 'none' : undefined,
                userSelect: protectedMedia ? 'none' : undefined,
                WebkitUserSelect: protectedMedia ? 'none' : undefined,
                WebkitTouchCallout: protectedMedia ? 'none' : undefined,
              } as React.CSSProperties}
            />
            {protectedMedia && (
              <div
                aria-hidden="true"
                onContextMenu={blockContext}
                onDragStart={blockContext}
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: blackedOut ? '#000000' : 'transparent',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  WebkitTouchCallout: 'none',
                } as React.CSSProperties}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}


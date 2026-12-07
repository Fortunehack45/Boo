import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Heart,
  MessageCircle,
  Repeat2,
  Share2,
  X,
} from 'lucide-react';
import type { PostMediaItem } from '../api';
import { Avatar } from './Avatar';
import { SensitiveMediaOverlay } from './PostControlsSheets';
import { XVideoPlayer } from './XVideoPlayer';

export interface MediaViewerPostMeta {
  id: string;
  author_alias: string;
  author_username: string;
  author_avatar?: string;
  content: string;
  comments_count: number;
  reposts_count: number;
  quotes_count?: number;
  likes_count: number;
  liked_by_me: boolean;
  reposted_by_me: boolean;
  bookmarked_by_me?: boolean;
  onOpenProfile?: () => void;
  onOpenPost?: () => void;
  onReply?: () => void;
  onRepost?: () => void;
  onLike?: () => void;
  onBookmark?: () => void;
  onShare?: () => void;
}

interface PostMediaGridProps {
  items?: PostMediaItem[];
  fallbackUrl?: string;
  layout?: 'grid' | 'carousel';
  protectedMedia?: boolean;
  sensitivity?: string[];
  postMeta?: MediaViewerPostMeta;
}

const SWIPE_RATIO_BUCKETS: Array<{ ratio: number; css: string }> = [
  { ratio: 3 / 4, css: '3 / 4' },
  { ratio: 4 / 5, css: '4 / 5' },
  { ratio: 1, css: '1 / 1' },
  { ratio: 4 / 3, css: '4 / 3' },
  { ratio: 16 / 9, css: '16 / 9' },
];

function pickClosestAspectRatio(width: number, height: number): string {
  if (!width || !height) return '4 / 5';
  const actual = width / height;
  let best = SWIPE_RATIO_BUCKETS[0];
  let bestDist = Math.abs(Math.log(actual / best.ratio));
  for (let i = 1; i < SWIPE_RATIO_BUCKETS.length; i++) {
    const dist = Math.abs(Math.log(actual / SWIPE_RATIO_BUCKETS[i].ratio));
    if (dist < bestDist) {
      bestDist = dist;
      best = SWIPE_RATIO_BUCKETS[i];
    }
  }
  return best.css;
}

export function PostMediaGrid({
  items,
  fallbackUrl,
  layout = 'grid',
  protectedMedia = false,
  sensitivity,
  postMeta,
}: PostMediaGridProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [blackedOut, setBlackedOut] = useState(false);
  const [swipeAspectRatio, setSwipeAspectRatio] = useState<string>('4 / 5');
  const [sensitiveRevealed, setSensitiveRevealed] = useState(false);
  const isSensitiveHidden = Boolean(sensitivity && sensitivity.length > 0 && !sensitiveRevealed);

  useEffect(() => {
    if (viewerIndex === null) return;
    const prev = document.documentElement.style.overflowY;
    document.documentElement.style.overflowY = 'hidden';
    return () => {
      document.documentElement.style.overflowY = prev;
    };
  }, [viewerIndex]);

  const blackoutTimerRef = useRef<number | null>(null);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);
  const viewerTrackRef = useRef<HTMLDivElement | null>(null);

  const mediaList: PostMediaItem[] =
    items && items.length > 0
      ? items.slice(0, 6)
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

  // Snap full-screen viewer to clicked slide when opened
  useEffect(() => {
    if (viewerIndex === null) return;
    setActiveSlide(viewerIndex);
    setChromeVisible(true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => {
      const track = viewerTrackRef.current;
      if (track) {
        track.scrollTo({ left: viewerIndex * track.clientWidth, behavior: 'auto' });
      }
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewerIndex(null);
      if (e.key === 'ArrowRight') scrollToSlide(Math.min(mediaList.length - 1, activeSlide + 1));
      if (e.key === 'ArrowLeft') scrollToSlide(Math.max(0, activeSlide - 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [viewerIndex]);

  const scrollToSlide = (idx: number) => {
    const track = viewerTrackRef.current;
    if (!track) return;
    track.scrollTo({ left: idx * track.clientWidth, behavior: 'smooth' });
    setActiveSlide(idx);
  };

  if (mediaList.length === 0) return null;

  const blockContext = (e: React.SyntheticEvent) => {
    if (protectedMedia) e.preventDefault();
  };

  const renderTile = (item: PostMediaItem, idx: number, extraStyle?: React.CSSProperties) => {
    if (item.type === 'video' && item.isGif) {
      return (
        <div
          key={`tile-gifvid-${idx}`}
          className="post-media-tile"
          style={{
            position: 'relative',
            background: '#000000',
            cursor: 'zoom-in',
            ...extraStyle,
          }}
          onClick={(e) => {
            e.stopPropagation();
            setViewerIndex(idx);
          }}
          onContextMenu={blockContext}
        >
          <video
            src={item.url}
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
          <span
            style={{
              position: 'absolute',
              left: 8,
              bottom: 8,
              padding: '2px 6px',
              borderRadius: 5,
              background: 'rgba(0, 0, 0, 0.72)',
              color: '#FFFFFF',
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: '0.03em',
            }}
          >
            GIF
          </span>
        </div>
      );
    }

    if (item.type === 'video') {
      return (
        <div
          key={`tile-vid-${idx}`}
          className="post-media-tile"
          style={{
            position: 'relative',
            background: '#000000',
            ...extraStyle,
          }}
          onContextMenu={blockContext}
        >
          <XVideoPlayer
            src={item.url}
            poster={item.poster}
            mode="inline"
            protectedMedia={protectedMedia}
            blackedOut={blackedOut}
            externalPaused={viewerIndex !== null}
            onOpenFullscreen={() => {
              const inlineVid = videoRefs.current[idx];
              if (inlineVid && !inlineVid.paused) inlineVid.pause();
              setViewerIndex(idx);
            }}
            videoRefCallback={(el) => {
              videoRefs.current[idx] = el;
            }}
            onLoadedMetadata={(w, h) => {
              if (layout === 'carousel' && idx === 0) {
                setSwipeAspectRatio(pickClosestAspectRatio(w, h));
              }
            }}
          />
        </div>
      );
    }

    return (
      <div
        key={`tile-img-${idx}`}
        className="post-media-tile"
        style={{
          position: 'relative',
          background: protectedMedia && blackedOut ? '#000000' : undefined,
          cursor: 'zoom-in',
          userSelect: protectedMedia ? 'none' : undefined,
          WebkitUserSelect: protectedMedia ? 'none' : undefined,
          ...extraStyle,
        }}
        onClick={(e) => {
          e.stopPropagation();
          setViewerIndex(idx);
        }}
        onContextMenu={blockContext}
      >
        <img
          src={item.url}
          alt={`Post media ${idx + 1}`}
          loading="lazy"
          decoding="async"
          draggable={!protectedMedia}
          onContextMenu={blockContext}
          onDragStart={blockContext}
          onLoad={(e) => {
            if (layout === 'carousel' && idx === 0) {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setSwipeAspectRatio(pickClosestAspectRatio(img.naturalWidth, img.naturalHeight));
              }
            }
          }}
          style={{
            cursor: 'zoom-in',
            width: '100%',
            height: '100%',
            objectFit: 'cover',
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
    );
  };

  return (
    <>
      <div
        style={{
          position: 'relative',
          borderRadius: 'var(--radius-md)',
          overflow: isSensitiveHidden ? 'hidden' : undefined,
          minHeight: isSensitiveHidden ? 210 : undefined,
        }}
      >
      {layout === 'carousel' && mediaList.length > 1 ? (
        <div
          className={protectedMedia ? 'protected-media-wrap' : undefined}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={blockContext}
          style={{
            marginTop: 10,
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            scrollSnapType: 'x mandatory',
            WebkitOverflowScrolling: 'touch',
            paddingBottom: 4,
            scrollbarWidth: 'none',
          }}
        >
          {mediaList.map((item, idx) =>
            renderTile(item, idx, {
              flex: '0 0 88%',
              aspectRatio: swipeAspectRatio,
              maxHeight: 380,
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden',
              scrollSnapAlign: 'start',
              border: '1px solid var(--border-hairline)',
            })
          )}
        </div>
      ) : (
        <div
          className={`post-media-grid count-${Math.min(mediaList.length, 4)} ${protectedMedia ? 'protected-media-wrap' : ''}`}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={blockContext}
          onDragStart={blockContext}
        >
          {mediaList.slice(0, 4).map((item, idx) => {
            const extraCount = idx === 3 && mediaList.length > 4 ? mediaList.length - 4 : 0;
            if (extraCount === 0) return renderTile(item, idx);
            return (
              <div key={`tile-more-${idx}`} style={{ position: 'relative', width: '100%', height: '100%' }}>
                {renderTile(item, idx)}
                <button
                  type="button"
                  aria-label={`View ${extraCount} more media`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setViewerIndex(3);
                  }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    zIndex: 5,
                    border: 'none',
                    background: 'rgba(10, 13, 18, 0.56)',
                    color: '#FFFFFF',
                    fontSize: 22,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  +{extraCount}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {isSensitiveHidden && (
        <SensitiveMediaOverlay
          flags={sensitivity || []}
          onReveal={() => setSensitiveRevealed(true)}
        />
      )}
      </div>

      {/* Full-Screen X-Style Swipeable Media Viewer (portaled to body so header/nav/FAB never overlap) */}
      {viewerIndex !== null &&
        createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen media viewer"
          className={protectedMedia ? 'protected-media-wrap' : undefined}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={blockContext}
          style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100dvh',
            zIndex: 2200,
            background: '#000000',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Top HUD (Close + Slide Counter) */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 10,
              paddingTop: 'calc(var(--safe-top, 0px) + 14px)',
              paddingBottom: 14,
              paddingLeft: 16,
              paddingRight: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'linear-gradient(180deg, rgba(0,0,0,0.72) 0%, transparent 100%)',
              opacity: chromeVisible ? 1 : 0,
              pointerEvents: chromeVisible ? 'auto' : 'none',
              transition: 'opacity 180ms ease',
            }}
          >
            <button
              type="button"
              aria-label="Close media viewer"
              onClick={() => setViewerIndex(null)}
              className="x-vid-clean-btn"
              style={{
                width: 36,
                height: 36,
              }}
            >
              <X size={24} strokeWidth={2} />
            </button>

            {mediaList.length > 1 && (
              <span
                className="tabular"
                style={{
                  color: 'rgba(255,255,255,0.9)',
                  fontSize: 13.5,
                  fontWeight: 600,
                  textShadow: '0 1px 4px rgba(0,0,0,0.65)',
                }}
              >
                {activeSlide + 1} / {mediaList.length}
              </span>
            )}

            <div style={{ width: 36 }} />
          </div>

          {/* Horizontal Swipe Track */}
          <div
            ref={viewerTrackRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.clientWidth > 0) {
                const idx = Math.round(el.scrollLeft / el.clientWidth);
                if (idx !== activeSlide && idx >= 0 && idx < mediaList.length) {
                  setActiveSlide(idx);
                }
              }
            }}
            style={{
              flex: 1,
              display: 'flex',
              overflowX: 'auto',
              scrollSnapType: 'x mandatory',
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
            }}
          >
            {mediaList.map((item, idx) => (
              <div
                key={`slide-${idx}`}
                onClick={() => setChromeVisible((v) => !v)}
                style={{
                  flex: '0 0 100%',
                  width: '100%',
                  height: '100%',
                  scrollSnapAlign: 'center',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  background: '#000000',
                }}
              >
                {item.type === 'video' ? (
                  <XVideoPlayer
                    src={item.url}
                    poster={item.poster}
                    mode="fullscreen"
                    protectedMedia={protectedMedia}
                    blackedOut={blackedOut}
                    chromeVisible={chromeVisible}
                    hasPostMeta={Boolean(postMeta)}
                    onToggleChrome={() => setChromeVisible((v) => !v)}
                  />
                ) : (
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', maxWidth: '100%', maxHeight: '100%' }}>
                    <img
                      src={item.url}
                      alt={`Full size media ${idx + 1}`}
                      draggable={!protectedMedia}
                      onContextMenu={blockContext}
                      onDragStart={blockContext}
                      style={{
                        maxWidth: '100vw',
                        maxHeight: '100dvh',
                        objectFit: 'contain',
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
                )}
              </div>
            ))}
          </div>

          {/* Prev / Next Arrows for Multi-Media */}
          {mediaList.length > 1 && chromeVisible && activeSlide > 0 && (
            <button
              type="button"
              aria-label="Previous media"
              onClick={() => scrollToSlide(activeSlide - 1)}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 10,
                width: 38,
                height: 38,
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(14,17,22,0.68)',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronLeft size={20} />
            </button>
          )}
          {mediaList.length > 1 && chromeVisible && activeSlide < mediaList.length - 1 && (
            <button
              type="button"
              aria-label="Next media"
              onClick={() => scrollToSlide(activeSlide + 1)}
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 10,
                width: 38,
                height: 38,
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(14,17,22,0.68)',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronRight size={20} />
            </button>
          )}

          {/* Bottom X-Style Post Write-Up & Action Bar Overlay (Tap screen to hide/show) */}
          {postMeta && (
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                zIndex: 10,
                background: 'linear-gradient(0deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.58) 65%, transparent 100%)',
                padding: '28px 16px calc(16px + env(safe-area-inset-bottom))',
                color: '#FFFFFF',
                opacity: chromeVisible ? 1 : 0,
                pointerEvents: chromeVisible ? 'auto' : 'none',
                transition: 'opacity 180ms ease',
              }}
            >
              <div style={{ maxWidth: 560, margin: '0 auto' }}>
                <div
                  className="row"
                  style={{ gap: 8, marginBottom: 6, cursor: postMeta.onOpenProfile ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (!postMeta.onOpenProfile) return;
                    setViewerIndex(null);
                    postMeta.onOpenProfile();
                  }}
                >
                  <Avatar
                    name={postMeta.author_alias}
                    avatarUrl={postMeta.author_avatar}
                    size={26}
                  />
                  <strong style={{ fontSize: 14, color: '#FFFFFF' }}>{postMeta.author_alias}</strong>
                  <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.72)' }}>@{postMeta.author_username}</span>
                </div>
                {postMeta.content && (
                  <p
                    onClick={() => {
                      if (!postMeta.onOpenPost) return;
                      setViewerIndex(null);
                      postMeta.onOpenPost();
                    }}
                    style={{
                      margin: '0 0 12px',
                      fontSize: 14,
                      lineHeight: 1.45,
                      color: 'rgba(255,255,255,0.92)',
                      display: '-webkit-box',
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      cursor: postMeta.onOpenPost ? 'pointer' : 'default',
                    }}
                  >
                    {postMeta.content}
                  </p>
                )}

                <div
                  className="row-between"
                  style={{
                    paddingTop: 8,
                    borderTop: '1px solid rgba(255,255,255,0.16)',
                    maxWidth: 420,
                  }}
                >
                  <button
                    type="button"
                    className="post-action-btn"
                    style={{ color: '#FFFFFF' }}
                    onClick={() => {
                      setViewerIndex(null);
                      postMeta.onReply?.();
                    }}
                  >
                    <MessageCircle size={17} />
                    <span>{postMeta.comments_count}</span>
                  </button>
                  <button
                    type="button"
                    className="post-action-btn"
                    style={{ color: postMeta.reposted_by_me ? '#10B981' : '#FFFFFF' }}
                    onClick={() => postMeta.onRepost?.()}
                  >
                    <Repeat2 size={18} />
                    <span>{postMeta.reposts_count + (postMeta.quotes_count ?? 0)}</span>
                  </button>
                  <button
                    type="button"
                    className="post-action-btn"
                    style={{ color: postMeta.liked_by_me ? '#10B981' : '#FFFFFF' }}
                    onClick={() => postMeta.onLike?.()}
                  >
                    <Heart size={17} fill={postMeta.liked_by_me ? 'currentColor' : 'none'} />
                    <span>{postMeta.likes_count}</span>
                  </button>
                  {postMeta.onBookmark && (
                    <button
                      type="button"
                      className="post-action-btn"
                      style={{ color: postMeta.bookmarked_by_me ? '#10B981' : '#FFFFFF' }}
                      onClick={() => postMeta.onBookmark?.()}
                    >
                      <Bookmark size={16} fill={postMeta.bookmarked_by_me ? 'currentColor' : 'none'} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="post-action-btn"
                    style={{ color: '#FFFFFF' }}
                    onClick={() => {
                      setViewerIndex(null);
                      postMeta.onShare?.();
                    }}
                  >
                    <Share2 size={16} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}

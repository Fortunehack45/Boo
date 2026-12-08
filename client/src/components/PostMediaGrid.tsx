import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  BarChart2,
  CalendarClock,
  ChevronRight,
  Download,
  ExternalLink,
  Flag,
  Heart,
  Image as ImageIcon,
  Maximize2,
  MessageCircle,
  MoreVertical,
  Plus,
  Repeat2,
  Share2,
  Smile,
  Video,
  X,
} from 'lucide-react';
import {
  apiRequest,
  formatCompactNumber,
  getAccountAccessToken,
  getAuthState,
  getSavedAccounts,
  refreshAccountAccessToken,
  type AffiliatedOrg,
  type PostMediaItem,
  type RepeatRule,
} from '../api';
import { analyzeAndPrepareImage, analyzeAndPrepareVideo } from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { EmojiPickerModal } from './EmojiPickerModal';
import { GifPickerModal } from './GifPickerModal';
import { SensitiveMediaOverlay } from './PostControlsSheets';
import { RichDisplayName } from './RichPostText';
import { SchedulePostSheet } from './SchedulePostSheet';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { XVideoPlayer } from './XVideoPlayer';

export interface MediaViewerPostMeta {
  id: string;
  author_alias: string;
  author_username: string;
  author_avatar?: string;
  author_kyc?: string;
  author_org_verified?: boolean;
  author_affiliated_org?: AffiliatedOrg | null;
  content: string;
  comments_count: number;
  reposts_count: number;
  quotes_count?: number;
  likes_count: number;
  liked_by_me: boolean;
  reposted_by_me: boolean;
  bookmarked_by_me?: boolean;
  current_user_avatar?: string;
  current_user_alias?: string;
  onOpenProfile?: () => void;
  onOpenPost?: () => void;
  onReply?: () => void;
  onRepost?: () => void;
  onLike?: () => void;
  onBookmark?: () => void;
  onShare?: () => void;
  onReport?: () => void;
  onReplySubmitted?: () => void;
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [videoSpeed, setVideoSpeed] = useState(1);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyFullScreen, setReplyFullScreen] = useState(false);
  const [replyAsAccountId, setReplyAsAccountId] = useState<string | null>(null);
  const [replyAccountMenuOpen, setReplyAccountMenuOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyMedia, setReplyMedia] = useState<PostMediaItem[]>([]);
  const [scanningReplyMedia, setScanningReplyMedia] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showReplyPollBuilder, setShowReplyPollBuilder] = useState(false);
  const [replyPollOptions, setReplyPollOptions] = useState<string[]>(['', '']);
  const [replyPollDuration, setReplyPollDuration] = useState<number>(24);
  const [showReplyScheduleSheet, setShowReplyScheduleSheet] = useState(false);
  const [replyScheduledFor, setReplyScheduledFor] = useState<string | null>(null);
  const [replyRepeatRule, setReplyRepeatRule] = useState<RepeatRule>('once');
  const [replyError, setReplyError] = useState<string | null>(null);
  const replyImageInputRef = useRef<HTMLInputElement | null>(null);
  const replyVideoInputRef = useRef<HTMLInputElement | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyDelta, setReplyDelta] = useState(0);
  const [replySentNotice, setReplySentNotice] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [blackedOut, setBlackedOut] = useState(false);
  const [swipeAspectRatio, setSwipeAspectRatio] = useState<string>('4 / 5');
  const [sensitiveRevealed, setSensitiveRevealed] = useState(false);
  const isSensitiveHidden = Boolean(sensitivity && sensitivity.length > 0 && !sensitiveRevealed);

  useEffect(() => {
    if (viewerIndex === null) {
      setMenuOpen(false);
      setReplyOpen(false);
      setReplyFullScreen(false);
      setReplyAccountMenuOpen(false);
      setShowGifPicker(false);
      setShowEmojiPicker(false);
      setReplyError(null);
      setCaptionExpanded(false);
      return;
    }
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
        (() => {
          const currentItem = mediaList[activeSlide] || mediaList[0];
          const isCurrentVideo = currentItem?.type === 'video';
          const canSaveCurrent = !protectedMedia && Boolean(currentItem?.url);
          const hasMenuActions =
            isCurrentVideo || canSaveCurrent || Boolean(postMeta?.onOpenPost) || Boolean(postMeta?.onShare) || Boolean(postMeta?.onReport);
          const displayedCommentsCount = (postMeta?.comments_count ?? 0) + replyDelta;

          const handleDownloadMedia = () => {
            if (!currentItem?.url || protectedMedia) return;
            try {
              const a = document.createElement('a');
              a.href = currentItem.url;
              a.download = `boo-media-${Date.now()}.${isCurrentVideo ? 'mp4' : 'jpg'}`;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
            } catch {
              window.open(currentItem.url, '_blank', 'noopener,noreferrer');
            }
            setMenuOpen(false);
          };

          const savedAccounts = getSavedAccounts();
          const authActiveId = getAuthState().activeUserId;
          const activeSavedAcct =
            (authActiveId ? savedAccounts.find((a) => a.id === authActiveId) : undefined) || savedAccounts[0];
          const selectedReplyAcct =
            (replyAsAccountId ? savedAccounts.find((a) => a.id === replyAsAccountId) : undefined) || activeSavedAcct;
          const currentUserAvatar = selectedReplyAcct?.avatar_url || postMeta?.current_user_avatar;
          const currentUserAlias = selectedReplyAcct?.display_alias || postMeta?.current_user_alias || 'You';
          const currentUserHandle = selectedReplyAcct?.username;

          const handlePickReplyImages = async (files: FileList | null) => {
            if (!files || files.length === 0) return;
            const remaining = 4 - replyMedia.length;
            if (remaining <= 0) {
              setReplyError('You can attach up to 4 media items.');
              return;
            }
            setReplyError(null);
            setScanningReplyMedia(true);
            try {
              const picked = Array.from(files).slice(0, remaining);
              const next: PostMediaItem[] = [];
              for (const file of picked) {
                const res = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1280 });
                if (!res.ok || !res.dataUrl) {
                  setReplyError(res.error || 'Image blocked by media check.');
                  continue;
                }
                next.push({ type: 'image', url: res.dataUrl });
              }
              if (next.length > 0) {
                setReplyMedia((prev) => [...prev, ...next].slice(0, 4));
              }
            } catch (err) {
              setReplyError(err instanceof Error ? err.message : 'Unable to attach image.');
            } finally {
              setScanningReplyMedia(false);
            }
          };

          const handlePickReplyVideo = async (files: FileList | null) => {
            if (!files || files.length === 0) return;
            if (replyMedia.length >= 4) {
              setReplyError('You can attach up to 4 media items.');
              return;
            }
            setReplyError(null);
            setScanningReplyMedia(true);
            try {
              const res = await analyzeAndPrepareVideo(files[0]);
              if (!res.ok || !res.dataUrl) {
                setReplyError(res.error || 'Video blocked by media check.');
                return;
              }
              setReplyMedia((prev) => [...prev, { type: 'video' as const, url: res.dataUrl! }].slice(0, 4));
            } catch (err) {
              setReplyError(err instanceof Error ? err.message : 'Unable to attach video.');
            } finally {
              setScanningReplyMedia(false);
            }
          };

          const cleanReplyPollOpts = showReplyPollBuilder
            ? replyPollOptions.map((o) => o.trim()).filter(Boolean)
            : [];
          const hasValidReplyPoll = showReplyPollBuilder && cleanReplyPollOpts.length >= 2;
          const canSubmitReply = Boolean(replyText.trim() || replyMedia.length > 0 || hasValidReplyPoll) && !sendingReply && !scanningReplyMedia;

          const handleSubmitQuickReply = async () => {
            if (!postMeta || !canSubmitReply) return;
            setSendingReply(true);
            setReplyError(null);
            try {
              const targetUrl = replyScheduledFor
                ? '/api/drafts'
                : `/api/posts/${postMeta.id}/comments`;
              const payload = replyScheduledFor
                ? {
                    status: 'SCHEDULED',
                    content: replyText.trim(),
                    mediaItems: replyMedia,
                    poll: hasValidReplyPoll
                      ? { options: cleanReplyPollOpts, durationHours: replyPollDuration }
                      : null,
                    replyToPostId: postMeta.id,
                    replyToUsername: postMeta.author_username || null,
                    scheduledFor: replyScheduledFor,
                    repeatRule: replyRepeatRule,
                  }
                : {
                    content: replyText.trim(),
                    mediaItems: replyMedia,
                    ...(hasValidReplyPoll
                      ? {
                          poll: {
                            options: cleanReplyPollOpts.map((label) => ({ label })),
                            durationHours: replyPollDuration,
                          },
                        }
                      : {}),
                  };
              const targetReplyId = selectedReplyAcct?.id;
              if (targetReplyId && authActiveId && targetReplyId !== authActiveId) {
                let acctToken = await getAccountAccessToken(targetReplyId);
                if (!acctToken) acctToken = await refreshAccountAccessToken(targetReplyId);
                if (!acctToken) throw new Error('Account session unavailable');
                const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
                const res = await fetch(`${apiBase}${targetUrl}`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${acctToken}`,
                  },
                  body: JSON.stringify(payload),
                });
                if (!res.ok) throw new Error('Reply failed');
              } else {
                await apiRequest(targetUrl, {
                  method: 'POST',
                  body: payload,
                });
              }
              const wasScheduled = Boolean(replyScheduledFor);
              setReplyText('');
              setReplyMedia([]);
              setReplyOpen(false);
              setReplyFullScreen(false);
              setReplyAccountMenuOpen(false);
              setShowGifPicker(false);
              setShowEmojiPicker(false);
              setShowReplyPollBuilder(false);
              setReplyPollOptions(['', '']);
              setReplyPollDuration(24);
              setReplyScheduledFor(null);
              setReplyRepeatRule('once');
              if (!wasScheduled) {
                setReplyDelta((d) => d + 1);
                postMeta.onReplySubmitted?.();
              }
              setReplySentNotice(true);
              window.setTimeout(() => setReplySentNotice(false), 2400);
            } catch (err) {
              setReplyError(err instanceof Error ? err.message : 'Unable to post reply.');
            } finally {
              setSendingReply(false);
            }
          };

          const hudBtnStyle: React.CSSProperties = {
            width: 38,
            height: 38,
            borderRadius: '50%',
            border: '1px solid rgba(255,255,255,0.14)',
            background: 'rgba(14,17,22,0.72)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          };

          const pillBtnStyle = (active = false): React.CSSProperties => ({
            height: 34,
            padding: '0 12px',
            borderRadius: 999,
            border: active ? '1px solid rgba(16,185,129,0.45)' : '1px solid rgba(255,255,255,0.1)',
            background: active ? 'rgba(16,185,129,0.18)' : 'rgba(255,255,255,0.12)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            color: active ? '#10B981' : '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
          });

          const iconPillStyle = (active = false): React.CSSProperties => ({
            width: 34,
            height: 34,
            borderRadius: '50%',
            border: active ? '1px solid rgba(16,185,129,0.45)' : '1px solid rgba(255,255,255,0.1)',
            background: active ? 'rgba(16,185,129,0.18)' : 'rgba(255,255,255,0.12)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            color: active ? '#10B981' : '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          });

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Full-screen media viewer"
              className={protectedMedia ? 'protected-media-wrap' : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (menuOpen) setMenuOpen(false);
              }}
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
              {/* Top HUD (Back Arrow + Slide Counter + More Options) */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  zIndex: 15,
                  paddingTop: 'calc(var(--safe-top, 0px) + 12px)',
                  paddingBottom: 14,
                  paddingLeft: 14,
                  paddingRight: 14,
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
                  aria-label="Back"
                  onClick={(e) => {
                    e.stopPropagation();
                    setViewerIndex(null);
                  }}
                  style={hudBtnStyle}
                >
                  <ArrowLeft size={20} strokeWidth={2.2} />
                </button>

                {mediaList.length > 1 ? (
                  <span
                    className="tabular"
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: 'rgba(14,17,22,0.68)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      color: 'rgba(255,255,255,0.92)',
                      fontSize: 12.5,
                      fontWeight: 700,
                    }}
                  >
                    {activeSlide + 1} / {mediaList.length}
                  </span>
                ) : (
                  <div />
                )}

                {hasMenuActions ? (
                  <button
                    type="button"
                    aria-label="More media options"
                    aria-expanded={menuOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen((v) => !v);
                    }}
                    style={hudBtnStyle}
                  >
                    <MoreVertical size={19} strokeWidth={2.2} />
                  </button>
                ) : (
                  <div style={{ width: 38 }} />
                )}
              </div>

              {/* Image Overflow Popover Menu */}
              {menuOpen && !isCurrentVideo && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    top: 'calc(var(--safe-top, 0px) + 56px)',
                    right: 14,
                    zIndex: 25,
                    minWidth: 184,
                    borderRadius: 16,
                    background: 'rgba(18, 22, 29, 0.94)',
                    backdropFilter: 'blur(18px)',
                    WebkitBackdropFilter: 'blur(18px)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    boxShadow: '0 14px 36px rgba(0,0,0,0.55)',
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  {canSaveCurrent && (
                    <button
                      type="button"
                      onClick={handleDownloadMedia}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'transparent',
                        color: '#FFFFFF',
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <Download size={16} />
                      <span>Save</span>
                    </button>
                  )}
                  {postMeta?.onOpenPost && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setViewerIndex(null);
                        postMeta.onOpenPost?.();
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'transparent',
                        color: '#FFFFFF',
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <ExternalLink size={16} />
                      <span>Go to Post</span>
                    </button>
                  )}
                  {postMeta?.onReport && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setViewerIndex(null);
                        postMeta.onReport?.();
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'transparent',
                        color: '#F87171',
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <Flag size={16} />
                      <span>Report post</span>
                    </button>
                  )}
                </div>
              )}

              {/* Horizontal Swipe Track */}
              <div
                ref={viewerTrackRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (el.clientWidth > 0) {
                    const idx = Math.round(el.scrollLeft / el.clientWidth);
                    if (idx !== activeSlide && idx >= 0 && idx < mediaList.length) {
                      setActiveSlide(idx);
                      setMenuOpen(false);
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
                    onClick={() => {
                      if (menuOpen) {
                        setMenuOpen(false);
                        return;
                      }
                      if (replyOpen) {
                        setReplyOpen(false);
                        return;
                      }
                      setChromeVisible((v) => !v);
                    }}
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
                        playbackRate={videoSpeed}
                        onPlaybackRateChange={setVideoSpeed}
                        onToggleChrome={() => {
                          if (menuOpen) {
                            setMenuOpen(false);
                            return;
                          }
                          setChromeVisible((v) => !v);
                        }}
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

              {/* Bottom Boo-Styled X-Like Overlay: Author + Write-up + Pill Actions + Reply Bar */}
              {postMeta && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    zIndex: 12,
                    background:
                      'linear-gradient(0deg, rgba(0,0,0,0.94) 0%, rgba(0,0,0,0.74) 68%, transparent 100%)',
                    paddingTop: 32,
                    paddingLeft: 16,
                    paddingRight: 16,
                    paddingBottom: isCurrentVideo
                      ? 'calc(66px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)))'
                      : 'calc(12px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)))',
                    color: '#FFFFFF',
                    opacity: chromeVisible ? 1 : 0,
                    pointerEvents: chromeVisible ? 'auto' : 'none',
                    transition: 'opacity 180ms ease',
                  }}
                >
                  <div style={{ maxWidth: 560, margin: '0 auto' }}>
                    {!replyOpen && (
                      <>
                        {/* Author Identity Row */}
                        <div
                          className="row"
                          style={{
                            gap: 9,
                            marginBottom: 8,
                            cursor: postMeta.onOpenProfile ? 'pointer' : 'default',
                          }}
                          onClick={() => {
                            if (!postMeta.onOpenProfile) return;
                            setViewerIndex(null);
                            postMeta.onOpenProfile();
                          }}
                        >
                          <Avatar
                            name={postMeta.author_alias}
                            avatarUrl={postMeta.author_avatar}
                            size={34}
                          />
                          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
                            <div className="row" style={{ gap: 4 }}>
                              <strong style={{ fontSize: 14.5, color: '#FFFFFF', letterSpacing: '-0.01em' }}>
                                <RichDisplayName name={postMeta.author_alias} emojiSize={15} />
                              </strong>
                              {(postMeta.author_kyc === 'VERIFIED' || postMeta.author_org_verified) && (
                                <VerifiedBadge
                                  isOrg={Boolean(postMeta.author_org_verified)}
                                  size={14}
                                />
                              )}
                              {postMeta.author_affiliated_org && (
                                <AffiliateBadge org={postMeta.author_affiliated_org} size={14} />
                              )}
                            </div>
                            <span style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.68)' }}>
                              @{postMeta.author_username}
                            </span>
                          </div>
                        </div>

                        {/* Post Caption / Write-up with "..." expand to full post */}
                        {postMeta.content && (
                          <div
                            onClick={() => {
                              if (postMeta.onOpenPost) {
                                setViewerIndex(null);
                                postMeta.onOpenPost();
                              } else {
                                setCaptionExpanded((v) => !v);
                              }
                            }}
                            style={{
                              margin: '0 0 12px',
                              cursor: 'pointer',
                            }}
                          >
                            <p
                              style={{
                                margin: 0,
                                fontSize: 14,
                                lineHeight: 1.45,
                                color: 'rgba(255,255,255,0.94)',
                                display: captionExpanded ? 'block' : '-webkit-box',
                                WebkitLineClamp: captionExpanded ? undefined : 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                              }}
                            >
                              {postMeta.content}
                            </p>
                            {!captionExpanded && (postMeta.onOpenPost || postMeta.content.length > 80 || postMeta.content.includes('\n')) && (
                              <span
                                aria-label="Expand post"
                                style={{
                                  display: 'inline-block',
                                  marginTop: 2,
                                  fontSize: 14,
                                  fontWeight: 700,
                                  letterSpacing: '0.06em',
                                  color: 'rgba(255,255,255,0.72)',
                                  lineHeight: 1,
                                }}
                              >
                                •••
                              </span>
                            )}
                          </div>
                        )}

                        {/* Pill Action Bar (Boo Emerald + Frosted Glass) */}
                        <div
                          className="row-between"
                          style={{
                            gap: 6,
                            flexWrap: 'nowrap',
                            marginBottom: isCurrentVideo ? 0 : 10,
                          }}
                        >
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              type="button"
                              aria-label="Reply"
                              style={pillBtnStyle(false)}
                              onClick={() => {
                                if (!isCurrentVideo) {
                                  setReplyOpen(true);
                                } else {
                                  setViewerIndex(null);
                                  postMeta.onReply?.();
                                }
                              }}
                            >
                              <MessageCircle size={15} />
                              <span className="tabular">{formatCompactNumber(displayedCommentsCount)}</span>
                            </button>
                            <button
                              type="button"
                              aria-label="Repost"
                              style={pillBtnStyle(postMeta.reposted_by_me)}
                              onClick={() => postMeta.onRepost?.()}
                            >
                              <Repeat2 size={16} />
                              <span className="tabular">
                                {formatCompactNumber(postMeta.reposts_count + (postMeta.quotes_count ?? 0))}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label="Like"
                              style={pillBtnStyle(postMeta.liked_by_me)}
                              onClick={() => postMeta.onLike?.()}
                            >
                              <Heart size={15} fill={postMeta.liked_by_me ? 'currentColor' : 'none'} />
                              <span className="tabular">{formatCompactNumber(postMeta.likes_count)}</span>
                            </button>
                          </div>

                          <div className="row" style={{ gap: 6 }}>
                            {postMeta.onBookmark && (
                              <button
                                type="button"
                                aria-label="Bookmark"
                                style={iconPillStyle(Boolean(postMeta.bookmarked_by_me))}
                                onClick={() => postMeta.onBookmark?.()}
                              >
                                <Bookmark size={15} fill={postMeta.bookmarked_by_me ? 'currentColor' : 'none'} />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Share"
                              style={iconPillStyle(false)}
                              onClick={() => {
                                setViewerIndex(null);
                                postMeta.onShare?.();
                              }}
                            >
                              <Share2 size={15} />
                            </button>
                          </div>
                        </div>
                      </>
                    )}

                    {/* Inline "Post your reply" Bar on Image Slides */}
                    {!isCurrentVideo && (
                      <div
                        style={{
                          borderTop: replyOpen ? 'none' : '1px solid rgba(255,255,255,0.12)',
                          paddingTop: replyOpen ? 0 : 10,
                        }}
                      >
                        {replySentNotice && (
                          <div
                            style={{
                              marginBottom: 8,
                              fontSize: 12.5,
                              fontWeight: 600,
                              color: '#10B981',
                            }}
                          >
                            Reply posted
                          </div>
                        )}
                        {!replyOpen ? (
                          <div
                            className="row"
                            style={{
                              gap: 10,
                              padding: '8px 12px',
                              borderRadius: 999,
                              background: 'rgba(255,255,255,0.09)',
                              border: '1px solid rgba(255,255,255,0.1)',
                              cursor: 'text',
                            }}
                            onClick={() => setReplyOpen(true)}
                          >
                            <Avatar
                              name={currentUserAlias}
                              avatarUrl={currentUserAvatar}
                              size={26}
                            />
                            <span style={{ flex: 1, fontSize: 14, color: 'rgba(255,255,255,0.62)' }}>
                              Post your reply
                            </span>
                            <button
                              type="button"
                              aria-label="Expand reply composer"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReplyFullScreen(true);
                              }}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'rgba(255,255,255,0.72)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: 4,
                                cursor: 'pointer',
                              }}
                            >
                              <Maximize2 size={15} />
                            </button>
                          </div>
                        ) : (
                          <div
                            style={{
                              borderRadius: 18,
                              background: 'var(--bg-canvas)',
                              border: '1px solid var(--border-hairline)',
                              boxShadow: 'var(--shadow-modal)',
                              padding: 12,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 10,
                            }}
                          >
                            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                              <div style={{ position: 'relative', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  aria-label="Switch reply account"
                                  title={savedAccounts.length > 1 ? `Replying as @${currentUserHandle || currentUserAlias} · Tap to switch` : undefined}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (savedAccounts.length > 1) setReplyAccountMenuOpen((v) => !v);
                                  }}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    padding: 0,
                                    display: 'inline-flex',
                                    cursor: savedAccounts.length > 1 ? 'pointer' : 'default',
                                  }}
                                >
                                  <Avatar
                                    name={currentUserAlias}
                                    avatarUrl={currentUserAvatar}
                                    size={28}
                                  />
                                </button>
                                {replyAccountMenuOpen && savedAccounts.length > 1 && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                      position: 'absolute',
                                      bottom: 'calc(100% + 10px)',
                                      left: 0,
                                      zIndex: 60,
                                      minWidth: 230,
                                      borderRadius: 14,
                                      background: 'var(--bg-canvas)',
                                      border: '1px solid var(--border-strong, var(--border-hairline))',
                                      boxShadow: '0 12px 30px rgba(0,0,0,0.24)',
                                      padding: 6,
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 2,
                                    }}
                                  >
                                    {savedAccounts.map((acct) => {
                                      const isSel = acct.id === selectedReplyAcct?.id;
                                      return (
                                        <button
                                          key={acct.id}
                                          type="button"
                                          onClick={() => {
                                            setReplyAsAccountId(acct.id);
                                            setReplyAccountMenuOpen(false);
                                          }}
                                          style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 9,
                                            padding: '8px 10px',
                                            borderRadius: 10,
                                            border: 'none',
                                            background: isSel ? 'var(--safe-emerald-bg)' : 'transparent',
                                            color: 'var(--ink-primary)',
                                            cursor: 'pointer',
                                            textAlign: 'left',
                                          }}
                                        >
                                          <Avatar name={acct.display_alias} avatarUrl={acct.avatar_url} size={26} />
                                          <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{acct.display_alias}</span>
                                              {(acct.kyc_status === 'VERIFIED' || acct.org_verified) && (
                                                <VerifiedBadge size={13} isOrg={Boolean(acct.org_verified)} />
                                              )}
                                              {acct.affiliated_org && (
                                                <AffiliateBadge org={acct.affiliated_org} size={13} />
                                              )}
                                            </div>
                                            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                                              @{acct.username}
                                            </div>
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                              <textarea
                                autoFocus
                                rows={2}
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Post your reply"
                                style={{
                                  flex: 1,
                                  background: 'transparent',
                                  border: 'none',
                                  outline: 'none',
                                  color: 'var(--ink-primary)',
                                  fontSize: 15,
                                  lineHeight: 1.4,
                                  resize: 'none',
                                  fontFamily: 'inherit',
                                }}
                              />
                              <button
                                type="button"
                                aria-label="Expand reply composer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReplyOpen(false);
                                  setReplyFullScreen(true);
                                }}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: 'var(--ink-secondary)',
                                  padding: 4,
                                  cursor: 'pointer',
                                }}
                              >
                                <Maximize2 size={15} />
                              </button>
                            </div>
                            {replyMedia.length > 0 && (
                              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
                                {replyMedia.map((m, mIdx) => (
                                  <div key={`inline-m-${mIdx}`} style={{ position: 'relative', width: 64, height: 64, flexShrink: 0, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border-hairline)' }}>
                                    {m.type === 'video' ? (
                                      <video src={m.url} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                    ) : (
                                      <img src={m.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                    )}
                                    <button
                                      type="button"
                                      aria-label="Remove attachment"
                                      onClick={() => setReplyMedia((prev) => prev.filter((_, i) => i !== mIdx))}
                                      style={{ position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.72)', color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                            {replyError && (
                              <div style={{ fontSize: 12, color: 'var(--sos-crimson)' }}>{replyError}</div>
                            )}
                            <div className="row-between" style={{ gap: 8 }}>
                              <div className="row" style={{ gap: 4 }}>
                                <button
                                  type="button"
                                  aria-label="Attach image"
                                  disabled={scanningReplyMedia || replyMedia.length >= 4}
                                  onClick={() => replyImageInputRef.current?.click()}
                                  style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--safe-emerald)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: replyMedia.length >= 4 ? 0.4 : 1 }}
                                >
                                  <ImageIcon size={17} />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Attach video"
                                  disabled={scanningReplyMedia || replyMedia.length >= 4}
                                  onClick={() => replyVideoInputRef.current?.click()}
                                  style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--safe-emerald)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: replyMedia.length >= 4 ? 0.4 : 1 }}
                                >
                                  <Video size={17} />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Attach GIF"
                                  disabled={replyMedia.length >= 4}
                                  onClick={() => setShowGifPicker(true)}
                                  style={{
                                    height: 24,
                                    padding: '0 7px',
                                    borderRadius: 6,
                                    border: '1.5px solid var(--safe-emerald)',
                                    background: 'transparent',
                                    color: 'var(--safe-emerald)',
                                    fontSize: 10.5,
                                    fontWeight: 800,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    opacity: replyMedia.length >= 4 ? 0.4 : 1,
                                  }}
                                >
                                  GIF
                                </button>
                                <button
                                  type="button"
                                  aria-label="Insert emoji"
                                  onClick={() => setShowEmojiPicker(true)}
                                  style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--safe-emerald)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                >
                                  <Smile size={17} />
                                </button>
                              </div>
                              <div className="row" style={{ gap: 8 }}>
                                <button
                                  type="button"
                                  onClick={() => setReplyOpen(false)}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--ink-secondary)',
                                    fontSize: 13,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={!canSubmitReply}
                                  onClick={() => void handleSubmitQuickReply()}
                                  style={{
                                    height: 32,
                                    padding: '0 16px',
                                    borderRadius: 999,
                                    border: 'none',
                                    background: 'var(--safe-emerald)',
                                    opacity: canSubmitReply ? 1 : 0.45,
                                    color: '#FFFFFF',
                                    fontSize: 13.5,
                                    fontWeight: 700,
                                    cursor: canSubmitReply ? 'pointer' : 'default',
                                  }}
                                >
                                  {sendingReply ? 'Sending...' : scanningReplyMedia ? 'Scanning...' : 'Reply'}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Video Overflow Bottom Sheet (Speed + Post Actions) */}
              {menuOpen && isCurrentVideo && (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                  }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    zIndex: 30,
                    background: 'rgba(0,0,0,0.48)',
                    display: 'flex',
                    alignItems: 'flex-end',
                  }}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      width: '100%',
                      maxWidth: 560,
                      margin: '0 auto',
                      background: '#141820',
                      borderTopLeftRadius: 22,
                      borderTopRightRadius: 22,
                      borderTop: '1px solid rgba(255,255,255,0.12)',
                      padding: '10px 16px calc(20px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)))',
                      color: '#FFFFFF',
                    }}
                  >
                    <div
                      style={{
                        width: 36,
                        height: 4,
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.22)',
                        margin: '0 auto 14px',
                      }}
                    />

                    {/* Playback Speed Selector */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(5, 1fr)',
                        gap: 6,
                        padding: 4,
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.07)',
                        marginBottom: 14,
                      }}
                    >
                      {[0.5, 1, 1.25, 1.5, 2].map((rate) => {
                        const active = videoSpeed === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => setVideoSpeed(rate)}
                            style={{
                              height: 34,
                              borderRadius: 999,
                              border: 'none',
                              background: active ? '#10B981' : 'transparent',
                              color: active ? '#04120C' : 'rgba(255,255,255,0.88)',
                              fontSize: 13.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {rate}x
                          </button>
                        );
                      })}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {postMeta?.onOpenPost && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setViewerIndex(null);
                            postMeta.onOpenPost?.();
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '12px 8px',
                            border: 'none',
                            background: 'transparent',
                            color: '#FFFFFF',
                            fontSize: 15,
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <ExternalLink size={18} />
                          <span>Go to Post</span>
                        </button>
                      )}
                      {canSaveCurrent && (
                        <button
                          type="button"
                          onClick={handleDownloadMedia}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '12px 8px',
                            border: 'none',
                            background: 'transparent',
                            color: '#FFFFFF',
                            fontSize: 15,
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <Download size={18} />
                          <span>Save video</span>
                        </button>
                      )}
                      {postMeta?.onShare && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setViewerIndex(null);
                            postMeta.onShare?.();
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '12px 8px',
                            border: 'none',
                            background: 'transparent',
                            color: '#FFFFFF',
                            fontSize: 15,
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <Share2 size={18} />
                          <span>Share post</span>
                        </button>
                      )}
                      {postMeta?.onReport && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setViewerIndex(null);
                            postMeta.onReport?.();
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '12px 8px',
                            border: 'none',
                            background: 'transparent',
                            color: '#F87171',
                            fontSize: 15,
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <Flag size={18} />
                          <span>Report post</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {/* Full-Screen X-Style Boo Reply Composer (opened via Expand icon) */}
              {replyFullScreen && postMeta && (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    if (replyAccountMenuOpen) setReplyAccountMenuOpen(false);
                  }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    zIndex: 40,
                    background: 'var(--bg-canvas)',
                    color: 'var(--ink-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    paddingTop: 'var(--safe-top, 0px)',
                    paddingBottom: 'var(--safe-bottom, env(safe-area-inset-bottom, 0px))',
                  }}
                >
                  {/* Top Bar: Close + Boo Emerald Reply Button */}
                  <div
                    className="row-between"
                    style={{
                      padding: '12px 16px',
                      borderBottom: '1px solid var(--border-hairline)',
                    }}
                  >
                    <button
                      type="button"
                      aria-label="Close reply composer"
                      onClick={() => {
                        setReplyFullScreen(false);
                        setReplyAccountMenuOpen(false);
                      }}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--bg-subtle, var(--border-hairline))',
                        color: 'var(--ink-primary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <X size={19} />
                    </button>

                    <button
                      type="button"
                      disabled={!canSubmitReply}
                      onClick={() => void handleSubmitQuickReply()}
                      style={{
                        height: 34,
                        padding: '0 18px',
                        borderRadius: 999,
                        border: 'none',
                        background: 'var(--safe-emerald)',
                        opacity: canSubmitReply ? 1 : 0.45,
                        color: '#FFFFFF',
                        fontSize: 14,
                        fontWeight: 800,
                        cursor: canSubmitReply ? 'pointer' : 'default',
                      }}
                    >
                      {sendingReply
                        ? replyScheduledFor
                          ? 'Scheduling...'
                          : 'Replying...'
                        : scanningReplyMedia
                          ? 'Scanning...'
                          : replyScheduledFor
                            ? 'Schedule'
                            : 'Reply'}
                    </button>
                  </div>

                  {/* Body: Parent Post Preview with Thread Line + Replying-To + Account Switcher + Composer */}
                  <div style={{ flex: 1, overflowY: 'auto', padding: '16px', maxWidth: 600, width: '100%', margin: '0 auto' }}>
                    {/* Parent Post Row */}
                    <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 38, flexShrink: 0 }}>
                        <Avatar
                          name={postMeta.author_alias}
                          avatarUrl={postMeta.author_avatar}
                          size={38}
                        />
                        <div
                          style={{
                            width: 2,
                            flex: 1,
                            minHeight: 22,
                            background: 'var(--border-strong, var(--border-hairline))',
                            marginTop: 6,
                            borderRadius: 999,
                          }}
                        />
                      </div>

                      <div style={{ flex: 1, minWidth: 0, paddingBottom: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 14.5, color: 'var(--ink-primary)' }}>
                                <RichDisplayName name={postMeta.author_alias} emojiSize={15} />
                              </strong>
                              {(postMeta.author_kyc === 'VERIFIED' || postMeta.author_org_verified) && (
                                <VerifiedBadge isOrg={Boolean(postMeta.author_org_verified)} size={14} />
                              )}
                              <span style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                                @{postMeta.author_username}
                              </span>
                            </div>
                            {postMeta.content && (
                              <p
                                style={{
                                  margin: '4px 0 0',
                                  fontSize: 14,
                                  lineHeight: 1.45,
                                  color: 'var(--ink-primary)',
                                  display: '-webkit-box',
                                  WebkitLineClamp: 3,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                }}
                              >
                                {postMeta.content}
                              </p>
                            )}
                          </div>
                          {currentItem?.url && !isCurrentVideo && (
                            <img
                              src={currentItem.url}
                              alt=""
                              style={{
                                width: 54,
                                height: 54,
                                borderRadius: 10,
                                objectFit: 'cover',
                                flexShrink: 0,
                                border: '1px solid var(--border-hairline)',
                              }}
                            />
                          )}
                        </div>
                        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--ink-secondary)' }}>
                          Replying to <span style={{ color: 'var(--safe-emerald)', fontWeight: 600 }}>@{postMeta.author_username}</span>
                        </div>
                      </div>
                    </div>

                    {/* Reply Composer Row */}
                    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 4 }}>
                      <div style={{ position: 'relative', flexShrink: 0 }}>
                        <button
                          type="button"
                          aria-label="Switch reply account"
                          title={savedAccounts.length > 1 ? `Replying as @${currentUserHandle || currentUserAlias} · Tap to switch` : undefined}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (savedAccounts.length > 1) setReplyAccountMenuOpen((v) => !v);
                          }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            display: 'inline-flex',
                            cursor: savedAccounts.length > 1 ? 'pointer' : 'default',
                          }}
                        >
                          <Avatar name={currentUserAlias} avatarUrl={currentUserAvatar} size={38} />
                        </button>
                        {replyAccountMenuOpen && savedAccounts.length > 1 && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 6px)',
                              left: 0,
                              zIndex: 45,
                              minWidth: 220,
                              borderRadius: 14,
                              background: 'var(--bg-canvas)',
                              border: '1px solid var(--border-strong, var(--border-hairline))',
                              boxShadow: '0 12px 30px rgba(0,0,0,0.22)',
                              padding: 6,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 2,
                            }}
                          >
                            {savedAccounts.map((acct) => {
                              const isSel = acct.id === selectedReplyAcct?.id;
                              return (
                                <button
                                  key={acct.id}
                                  type="button"
                                  onClick={() => {
                                    setReplyAsAccountId(acct.id);
                                    setReplyAccountMenuOpen(false);
                                  }}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 9,
                                    padding: '8px 10px',
                                    borderRadius: 10,
                                    border: 'none',
                                    background: isSel ? 'var(--safe-emerald-bg)' : 'transparent',
                                    color: 'var(--ink-primary)',
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                  }}
                                >
                                  <Avatar name={acct.display_alias} avatarUrl={acct.avatar_url} size={26} />
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{acct.display_alias}</span>
                                      {(acct.kyc_status === 'VERIFIED' || acct.org_verified) && (
                                        <VerifiedBadge size={13} isOrg={Boolean(acct.org_verified)} />
                                      )}
                                      {acct.affiliated_org && (
                                        <AffiliateBadge org={acct.affiliated_org} size={13} />
                                      )}
                                    </div>
                                    <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                                      @{acct.username}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <textarea
                          autoFocus
                          rows={6}
                          maxLength={500}
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Post your reply"
                          style={{
                            width: '100%',
                            background: 'transparent',
                            border: 'none',
                            outline: 'none',
                            color: 'var(--ink-primary)',
                            fontSize: 16,
                            lineHeight: 1.5,
                            resize: 'none',
                            fontFamily: 'inherit',
                          }}
                        />
                        {replyScheduledFor && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10 }}>
                            <button
                              type="button"
                              onClick={() => setShowReplyScheduleSheet(true)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '5px 12px',
                                borderRadius: 999,
                                border: '1px solid var(--border-hairline)',
                                background: 'var(--safe-emerald-bg)',
                                color: 'var(--safe-emerald)',
                                fontSize: 12.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <CalendarClock size={14} />
                              <span>
                                Scheduled for{' '}
                                {new Date(replyScheduledFor).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label="Clear schedule"
                              onClick={() => {
                                setReplyScheduledFor(null);
                                setReplyRepeatRule('once');
                              }}
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: '50%',
                                border: 'none',
                                background: 'var(--bg-subtle)',
                                color: 'var(--ink-secondary)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        )}
                        {showReplyPollBuilder && (
                          <div
                            style={{
                              marginTop: 12,
                              background: 'var(--bg-subtle)',
                              border: '1px solid var(--border-hairline)',
                              borderRadius: 14,
                              padding: '10px 12px',
                            }}
                          >
                            <div className="row-between" style={{ marginBottom: 8 }}>
                              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-primary)' }}>
                                Reply Poll
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowReplyPollBuilder(false);
                                  setReplyPollOptions(['', '']);
                                  setReplyPollDuration(24);
                                }}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: 'var(--ink-secondary)',
                                  fontSize: 12.5,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                Remove
                              </button>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {replyPollOptions.map((opt, idx) => (
                                <div key={`fs-poll-opt-${idx}`} className="row" style={{ gap: 6 }}>
                                  <input
                                    type="text"
                                    maxLength={80}
                                    placeholder={`Choice ${idx + 1}`}
                                    value={opt}
                                    onChange={(e) => {
                                      const next = [...replyPollOptions];
                                      next[idx] = e.target.value;
                                      setReplyPollOptions(next);
                                    }}
                                    style={{
                                      flex: 1,
                                      height: 36,
                                      borderRadius: 10,
                                      border: '1px solid var(--border-hairline)',
                                      background: 'var(--bg-canvas)',
                                      color: 'var(--ink-primary)',
                                      padding: '0 10px',
                                      fontSize: 14,
                                      outline: 'none',
                                    }}
                                  />
                                  {replyPollOptions.length > 2 && (
                                    <button
                                      type="button"
                                      aria-label={`Remove choice ${idx + 1}`}
                                      onClick={() => setReplyPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                                      style={{
                                        width: 28,
                                        height: 28,
                                        borderRadius: '50%',
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--ink-secondary)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      <X size={14} />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                            <div className="row-between" style={{ marginTop: 8 }}>
                              {replyPollOptions.length < 4 ? (
                                <button
                                  type="button"
                                  onClick={() => setReplyPollOptions((prev) => [...prev, ''])}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--safe-emerald)',
                                    fontSize: 13,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    padding: 0,
                                  }}
                                >
                                  <Plus size={14} />
                                  <span>Add choice</span>
                                </button>
                              ) : (
                                <span />
                              )}
                              <select
                                aria-label="Poll duration"
                                value={replyPollDuration}
                                onChange={(e) => setReplyPollDuration(Number(e.target.value))}
                                style={{
                                  height: 30,
                                  borderRadius: 8,
                                  border: '1px solid var(--border-hairline)',
                                  background: 'var(--bg-canvas)',
                                  color: 'var(--ink-primary)',
                                  fontSize: 12.5,
                                  padding: '0 8px',
                                }}
                              >
                                <option value={1}>1 hour</option>
                                <option value={6}>6 hours</option>
                                <option value={24}>1 day</option>
                                <option value={72}>3 days</option>
                                <option value={168}>7 days</option>
                              </select>
                            </div>
                          </div>
                        )}
                        {replyMedia.length > 0 && (
                          <div style={{ display: 'grid', gridTemplateColumns: replyMedia.length > 1 ? 'repeat(2, 1fr)' : '1fr', gap: 8, marginTop: 10 }}>
                            {replyMedia.map((m, mIdx) => (
                              <div key={`fs-m-${mIdx}`} style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--border-hairline)', maxHeight: 200 }}>
                                {m.type === 'video' ? (
                                  <video src={m.url} muted playsInline controls style={{ width: '100%', maxHeight: 200, objectFit: 'cover', display: 'block' }} />
                                ) : (
                                  <img src={m.url} alt="" style={{ width: '100%', maxHeight: 200, objectFit: 'cover', display: 'block' }} />
                                )}
                                <button
                                  type="button"
                                  aria-label="Remove attachment"
                                  onClick={() => setReplyMedia((prev) => prev.filter((_, i) => i !== mIdx))}
                                  style={{ position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.75)', color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {replyError && (
                          <div style={{ marginTop: 8, fontSize: 12.5, color: '#EF4444' }}>{replyError}</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Toolbar: Image · Video · GIF · Emoji · Character Count */}
                  <div
                    className="row-between"
                    style={{
                      padding: '8px 14px',
                      borderTop: '1px solid var(--border-hairline)',
                      gap: 8,
                    }}
                  >
                    <div className="row" style={{ gap: 2, minWidth: 0 }}>
                      <button
                        type="button"
                        aria-label="Attach image"
                        disabled={scanningReplyMedia || replyMedia.length >= 4}
                        onClick={() => replyImageInputRef.current?.click()}
                        style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--safe-emerald)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: replyMedia.length >= 4 ? 0.4 : 1 }}
                      >
                        <ImageIcon size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Attach video"
                        disabled={scanningReplyMedia || replyMedia.length >= 4}
                        onClick={() => replyVideoInputRef.current?.click()}
                        style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--safe-emerald)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: replyMedia.length >= 4 ? 0.4 : 1 }}
                      >
                        <Video size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Attach GIF"
                        disabled={replyMedia.length >= 4}
                        onClick={() => setShowGifPicker(true)}
                        style={{ height: 26, padding: '0 7px', borderRadius: 7, border: '1.5px solid var(--safe-emerald)', background: 'transparent', color: 'var(--safe-emerald)', fontSize: 10.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: replyMedia.length >= 4 ? 0.4 : 1 }}
                      >
                        GIF
                      </button>
                      <button
                        type="button"
                        aria-label="Insert emoji"
                        onClick={() => setShowEmojiPicker(true)}
                        style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--safe-emerald)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                      >
                        <Smile size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Add poll"
                        onClick={() => setShowReplyPollBuilder((v) => !v)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          border: 'none',
                          background: showReplyPollBuilder ? 'var(--safe-emerald)' : 'transparent',
                          color: showReplyPollBuilder ? '#FFFFFF' : 'var(--safe-emerald)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <BarChart2 size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Schedule reply"
                        onClick={() => setShowReplyScheduleSheet(true)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          border: 'none',
                          background: replyScheduledFor ? 'var(--safe-emerald)' : 'transparent',
                          color: replyScheduledFor ? '#FFFFFF' : 'var(--safe-emerald)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <CalendarClock size={18} />
                      </button>
                    </div>

                    <div className="row" style={{ gap: 8, flexShrink: 0 }}>
                      <span className="tabular" style={{ fontSize: 12, color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
                        {replyText.length}/500
                      </span>
                      {postMeta.onReply && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplyFullScreen(false);
                            setViewerIndex(null);
                            postMeta.onReply?.();
                          }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--safe-emerald)',
                            fontSize: 12.5,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            padding: 0,
                            cursor: 'pointer',
                          }}
                        >
                          View thread
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Hidden Media File Inputs & Pickers for Comments */}
              <input
                ref={replyImageInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handlePickReplyImages(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={replyVideoInputRef}
                type="file"
                accept="video/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handlePickReplyVideo(e.target.files);
                  e.target.value = '';
                }}
              />
              <GifPickerModal
                open={showGifPicker}
                zIndex={2300}
                onClose={() => setShowGifPicker(false)}
                onSelect={(choice) => {
                  if (replyMedia.length < 4) {
                    setReplyMedia((prev) => [...prev, { type: choice.type, url: choice.url }].slice(0, 4));
                  }
                  setShowGifPicker(false);
                }}
                onToast={(msg) => setReplyError(msg)}
              />
              <EmojiPickerModal
                open={showEmojiPicker}
                zIndex={2300}
                currentUserId={authActiveId || undefined}
                onClose={() => setShowEmojiPicker(false)}
                onSelect={(token) => {
                  setReplyText((prev) => `${prev}${token}`);
                }}
                onToast={(msg) => setReplyError(msg)}
              />
              {showReplyScheduleSheet && (
                <SchedulePostSheet
                  zIndex={2300}
                  initialScheduledFor={replyScheduledFor}
                  initialRepeatRule={replyRepeatRule}
                  onConfirm={({ scheduledFor, repeatRule }) => {
                    setReplyScheduledFor(scheduledFor);
                    setReplyRepeatRule(repeatRule);
                    setShowReplyScheduleSheet(false);
                    setReplyFullScreen(true);
                  }}
                  onClear={() => {
                    setReplyScheduledFor(null);
                    setReplyRepeatRule('once');
                    setShowReplyScheduleSheet(false);
                  }}
                  onClose={() => setShowReplyScheduleSheet(false)}
                />
              )}
            </div>
          );
        })(),
        document.body
      )}
    </>
  );
}

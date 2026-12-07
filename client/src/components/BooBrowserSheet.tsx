import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Heart,
  Loader2,
  MessageCircle,
  MoreVertical,
  Repeat2,
  RotateCw,
  Share2,
  X,
} from 'lucide-react';
import { formatCompactNumber, type FeedPost } from '../api';
import { copyExternalLink, openExternalLink, shareExternalLink } from '../utils/externalLinks';
import { Avatar } from './Avatar';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

export interface BooBrowserPayload {
  url: string;
  post?: FeedPost | null;
}

interface BooBrowserSheetProps {
  onOpenPost?: (postId: string) => void;
  onOpenProfile?: (usernameOrId: string) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

export function BooBrowserSheet({ onOpenPost, onOpenProfile, onToast }: BooBrowserSheetProps) {
  const [payload, setPayload] = useState<BooBrowserPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [postCardMinimized, setPostCardMinimized] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const savedScrollYRef = useRef<number>(0);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<BooBrowserPayload>).detail;
      if (!detail?.url) return;
      savedScrollYRef.current = window.scrollY;
      setPayload(detail);
      setLoading(true);
      setMenuOpen(false);
      setCopied(false);
      setPostCardMinimized(false);
      setReloadKey((k) => k + 1);
    };
    window.addEventListener('boo:open-browser-sheet', onOpen);
    return () => window.removeEventListener('boo:open-browser-sheet', onOpen);
  }, []);

  // Lock background scroll while browser sheet is open and restore exact scroll Y on close
  useEffect(() => {
    if (!payload) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      const y = savedScrollYRef.current;
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      });
    };
  }, [payload]);

  if (!payload) return null;

  const domain = getDomain(payload.url);
  const post = payload.post || null;

  const handleClose = () => {
    setMenuOpen(false);
    setPayload(null);
  };

  const handleReload = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const handleOpenInNativeBrowser = async () => {
    setMenuOpen(false);
    await openExternalLink(payload.url, { forceNative: true });
  };

  const handleCopy = async () => {
    setMenuOpen(false);
    const ok = await copyExternalLink(payload.url);
    if (ok) {
      setCopied(true);
      onToast?.('Link copied');
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleShare = async () => {
    setMenuOpen(false);
    await shareExternalLink(payload.url, post?.content?.slice(0, 80) || domain);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`In-app browser: ${domain}`}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1650,
        background: 'var(--bg-canvas)',
        color: 'var(--ink-primary)',
        display: 'flex',
        flexDirection: 'column',
        paddingTop: 'var(--safe-top, 0px)',
      }}
    >
      {/* Webpage viewport */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          background: '#FFFFFF',
          overflow: 'hidden',
        }}
        onClick={() => {
          if (menuOpen) setMenuOpen(false);
        }}
      >
        {loading && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 4,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              background: 'var(--bg-canvas)',
              color: 'var(--ink-muted)',
            }}
          >
            <Loader2 size={26} className="spin" style={{ color: 'var(--safe-emerald)' }} />
            <span style={{ fontSize: 12.5 }}>Loading {domain}…</span>
          </div>
        )}

        <iframe
          key={`${payload.url}-${reloadKey}`}
          src={payload.url}
          title={domain}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer-when-downgrade"
          onLoad={() => setLoading(false)}
          onError={() => setLoading(false)}
          style={{
            width: '100%',
            height: '100%',
            border: 'none',
            display: 'block',
            background: '#FFFFFF',
          }}
        />

        {/* Floating Bottom Browser Control Bar (X-style in BOO tonal theme: Close | domain ⋮ | Reload) */}
        <div
          style={{
            position: 'absolute',
            left: 14,
            right: 14,
            bottom: post ? 12 : 'calc(16px + var(--safe-bottom, 0px))',
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            pointerEvents: 'none',
          }}
        >
          {/* Close (×) */}
          <button
            type="button"
            id="btn-boo-browser-close"
            aria-label="Close in-app browser"
            onClick={handleClose}
            style={{
              pointerEvents: 'auto',
              width: 38,
              height: 38,
              borderRadius: '50%',
              border: 'none',
              background: 'var(--bg-canvas)',
              color: 'var(--ink-primary)',
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.22)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>

          {/* Center Domain Pill + Menu */}
          <div style={{ position: 'relative', pointerEvents: 'auto', minWidth: 0, maxWidth: 230 }}>
            {menuOpen && (
              <div
                role="menu"
                aria-label="Browser link options"
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 10px)',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 210,
                  background: 'var(--bg-canvas)',
                  color: 'var(--ink-primary)',
                  borderRadius: 16,
                  padding: '6px 0',
                  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.28)',
                  zIndex: 30,
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleOpenInNativeBrowser}
                  style={menuItemStyle}
                >
                  <ExternalLink size={15} style={{ color: 'var(--safe-emerald)' }} />
                  <span>Open in browser</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleCopy}
                  style={menuItemStyle}
                >
                  {copied ? <Check size={15} style={{ color: 'var(--safe-emerald)' }} /> : <Copy size={15} />}
                  <span>{copied ? 'Copied!' : 'Copy link'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleShare}
                  style={menuItemStyle}
                >
                  <Share2 size={15} />
                  <span>Share link</span>
                </button>
              </div>
            )}

            <button
              type="button"
              id="btn-boo-browser-domain"
              aria-label="Link options"
              onClick={() => setMenuOpen((v) => !v)}
              style={{
                height: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: 'none',
                background: 'var(--bg-canvas)',
                color: 'var(--ink-primary)',
                boxShadow: '0 4px 16px rgba(0, 0, 0, 0.22)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                maxWidth: '100%',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {domain}
              </span>
              <MoreVertical size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
            </button>
          </div>

          {/* Reload (↻) */}
          <button
            type="button"
            id="btn-boo-browser-reload"
            aria-label="Reload page"
            onClick={handleReload}
            style={{
              pointerEvents: 'auto',
              width: 38,
              height: 38,
              borderRadius: '50%',
              border: 'none',
              background: 'var(--bg-canvas)',
              color: 'var(--ink-primary)',
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.22)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <RotateCw size={17} />
          </button>
        </div>
      </div>

      {/* Bottom Post Context Peek Card (draggable up to reveal full post, down to minimize — X style in BOO theme) */}
      {post && (
        <div
          onTouchStart={(e) => {
            dragStartYRef.current = e.touches[0]?.clientY ?? null;
            setDragOffsetY(0);
          }}
          onTouchMove={(e) => {
            if (dragStartYRef.current === null) return;
            const dy = (e.touches[0]?.clientY ?? 0) - dragStartYRef.current;
            // Allow dragging upward smoothly (negative dy) or slightly downward
            setDragOffsetY(Math.max(-220, Math.min(80, dy)));
          }}
          onTouchEnd={() => {
            const dy = dragOffsetY;
            dragStartYRef.current = null;
            setDragOffsetY(0);
            if (dy < -75) {
              // Dragged up: if minimized, expand; if already expanded, open/return to full post!
              if (postCardMinimized) {
                setPostCardMinimized(false);
              } else {
                handleClose();
                onOpenPost?.(post.id);
              }
            } else if (dy > 45) {
              setPostCardMinimized(true);
            }
          }}
          style={{
            background: 'var(--bg-canvas)',
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            padding: postCardMinimized
              ? '8px 16px calc(12px + var(--safe-bottom, 0px))'
              : '10px 16px calc(14px + var(--safe-bottom, 0px))',
            flexShrink: 0,
            transform: dragOffsetY !== 0 ? `translateY(${dragOffsetY}px)` : undefined,
            transition: dragStartYRef.current === null ? 'transform 180ms cubic-bezier(0.2, 0.9, 0.2, 1)' : 'none',
            touchAction: 'none',
          }}
        >
          {/* Drag/collapse pill */}
          <div
            role="button"
            tabIndex={0}
            aria-label={postCardMinimized ? 'Expand post bar' : 'Collapse post bar'}
            onClick={() => setPostCardMinimized((v) => !v)}
            style={{
              width: 36,
              height: 4,
              borderRadius: 999,
              background: 'var(--bg-subtle)',
              margin: '0 auto 10px',
              cursor: 'pointer',
            }}
          />

          {!postCardMinimized && (
            <>
              <div
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}
              >
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1, cursor: 'pointer' }}
                  onClick={() => {
                    handleClose();
                    onOpenProfile?.(post.author_username);
                  }}
                >
                  <Avatar
                    name={post.author_alias}
                    avatarUrl={post.author_avatar}
                    size={34}
                    shape={post.author_org_verified ? 'square' : undefined}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 4, flexWrap: 'nowrap', minWidth: 0, overflow: 'hidden' }}>
                      <span style={{ fontSize: 14, fontWeight: 700, flexShrink: 0, whiteSpace: 'nowrap' }}>
                        {post.author_alias}
                      </span>
                      {(post.author_kyc === 'VERIFIED' || post.author_org_verified) && (
                        <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                          <VerifiedBadge size={13} isOrg={Boolean(post.author_org_verified)} />
                        </span>
                      )}
                      {post.author_affiliated_org && (
                        <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                          <AffiliateBadge org={post.author_affiliated_org} size={13} />
                        </span>
                      )}
                    </div>
                    <div
                      className="muted"
                      style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      @{post.author_username}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onOpenPost?.(post.id);
                  }}
                  style={{
                    border: 'none',
                    background: 'var(--bg-subtle)',
                    color: 'var(--ink-primary)',
                    borderRadius: 999,
                    padding: '6px 13px',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  View post
                </button>
              </div>

              {post.content && (
                <div
                  onClick={() => {
                    handleClose();
                    onOpenPost?.(post.id);
                  }}
                  style={{
                    fontSize: 13.5,
                    lineHeight: 1.4,
                    color: 'var(--ink-primary)',
                    marginBottom: 10,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    cursor: 'pointer',
                  }}
                >
                  {post.content}
                </div>
              )}
            </>
          )}

          {/* Engagement Action Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              color: 'var(--ink-muted)',
              fontSize: 12.5,
              padding: '2px 4px',
            }}
          >
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenPost?.(post.id);
              }}
              style={peekActionBtnStyle}
            >
              <MessageCircle size={16} />
              <span>{formatCompactNumber(post.comments_count || 0)}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenPost?.(post.id);
              }}
              style={peekActionBtnStyle}
            >
              <Repeat2 size={17} />
              <span>{formatCompactNumber(post.reposts_count || 0)}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenPost?.(post.id);
              }}
              style={{ ...peekActionBtnStyle, color: post.liked_by_me ? 'var(--sos-crimson)' : 'var(--ink-muted)' }}
            >
              <Heart size={16} fill={post.liked_by_me ? 'currentColor' : 'none'} />
              <span>{formatCompactNumber(post.likes_count || 0)}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenPost?.(post.id);
              }}
              style={{ ...peekActionBtnStyle, color: post.bookmarked_by_me ? 'var(--safe-emerald)' : 'var(--ink-muted)' }}
            >
              <Bookmark size={16} fill={post.bookmarked_by_me ? 'currentColor' : 'none'} />
              <span>{formatCompactNumber(post.bookmarks_count || 0)}</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              style={peekActionBtnStyle}
            >
              <Share2 size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const menuItemStyle: React.CSSProperties = {
  width: '100%',
  border: 'none',
  background: 'transparent',
  color: 'var(--ink-primary)',
  padding: '10px 14px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  fontSize: 13.5,
  fontWeight: 600,
  cursor: 'pointer',
  textAlign: 'left',
};

const peekActionBtnStyle: React.CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: 'var(--ink-muted)',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  fontSize: 12.5,
  fontWeight: 600,
  padding: '4px 6px',
  cursor: 'pointer',
};

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Heart,
  Loader2,
  MessageCircle,
  MoreVertical,
  Printer,
  Repeat2,
  RotateCw,
  Share2,
  X,
} from 'lucide-react';
import { apiRequest, formatCompactNumber, formatRelativeTime, type FeedPost } from '../api';
import { copyExternalLink, openExternalLink, shareExternalLink } from '../utils/externalLinks';
import { Avatar } from './Avatar';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import { PostMediaGrid } from './PostMediaGrid';

export interface BooBrowserPayload {
  url: string;
  post?: FeedPost | null;
}

interface BooBrowserSheetProps {
  onOpenPost?: (postId: string) => void;
  onOpenProfile?: (usernameOrId: string) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}

interface ReaderArticle {
  url: string;
  domain: string;
  siteName: string;
  title: string;
  description: string | null;
  author: string | null;
  publishedTime: string | null;
  blocks: Array<{ type: 'h1' | 'h2' | 'p' | 'li' | 'blockquote'; text: string }>;
}

type PostSheetState = 'collapsed' | 'peek' | 'full';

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
  const [sheetState, setSheetState] = useState<PostSheetState>('peek');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [readerMode, setReaderMode] = useState(false);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerArticle, setReaderArticle] = useState<ReaderArticle | null>(null);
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
      setSheetState('peek');
      setDragOffsetY(0);
      setIsDragging(false);
      setReaderMode(false);
      setReaderArticle(null);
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

  // Safety timeout: never leave the loading overlay stuck forever if a site blocks onLoad
  useEffect(() => {
    if (!payload || !loading || readerMode) return;
    const t = window.setTimeout(() => setLoading(false), 5000);
    return () => window.clearTimeout(t);
  }, [payload, loading, readerMode, reloadKey]);

  if (!payload) return null;

  const domain = getDomain(payload.url);
  const post = payload.post || null;

  const handleClose = () => {
    setMenuOpen(false);
    setPayload(null);
  };

  const handleReload = () => {
    if (readerMode) {
      void loadReaderArticle(payload.url, true);
      return;
    }
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const loadReaderArticle = async (targetUrl: string, force = false) => {
    if (!force && readerArticle && readerArticle.url === targetUrl) return;
    setReaderLoading(true);
    try {
      const res = await apiRequest<{ article: ReaderArticle | null }>(
        `/api/link-reader?url=${encodeURIComponent(targetUrl)}`
      );
      setReaderArticle(res?.article || null);
      if (!res?.article) {
        onToast?.('Unable to extract reader view for this page.', true);
      }
    } catch {
      onToast?.('Unable to load one-page reader view.', true);
    } finally {
      setReaderLoading(false);
    }
  };

  const handleToggleReader = () => {
    const next = !readerMode;
    setReaderMode(next);
    if (next) {
      void loadReaderArticle(payload.url);
    }
  };

  const handleSaveOnePagePdf = () => {
    if (!readerArticle) return;
    const win = window.open('', '_blank', 'noopener,noreferrer');
    if (!win) {
      window.print();
      return;
    }
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const blocksHtml = readerArticle.blocks
      .map((b) => {
        if (b.type === 'h1') return `<h1>${esc(b.text)}</h1>`;
        if (b.type === 'h2') return `<h2>${esc(b.text)}</h2>`;
        if (b.type === 'li') return `<li>${esc(b.text)}</li>`;
        if (b.type === 'blockquote') return `<blockquote>${esc(b.text)}</blockquote>`;
        return `<p>${esc(b.text)}</p>`;
      })
      .join('\n');
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(readerArticle.title)}</title>
      <style>
        body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:740px;margin:32px auto;padding:0 20px;color:#111827;line-height:1.65;}
        .meta{color:#6B7280;font-size:13px;margin-bottom:18px;}
        h1{font-size:26px;line-height:1.25;margin:0 0 10px;}
        h2{font-size:19px;margin:22px 0 8px;}
        p,li{font-size:15px;margin:0 0 12px;}
        blockquote{border-left:3px solid #10B981;margin:14px 0;padding:4px 14px;color:#374151;}
      </style></head><body>
      <div class="meta">${esc(readerArticle.siteName)} · ${esc(readerArticle.domain)}</div>
      <h1>${esc(readerArticle.title)}</h1>
      ${blocksHtml}
      <script>window.onload=function(){window.print();};</script>
      </body></html>`);
    win.document.close();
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

  const handleDragStart = (clientY: number) => {
    dragStartYRef.current = clientY;
    setIsDragging(true);
    setDragOffsetY(0);
  };

  const handleDragMove = (clientY: number) => {
    if (dragStartYRef.current === null) return;
    const dy = clientY - dragStartYRef.current;
    if (sheetState === 'full') {
      // Only allow dragging downward from full state
      setDragOffsetY(Math.max(0, Math.min(window.innerHeight * 0.85, dy)));
    } else if (sheetState === 'peek') {
      setDragOffsetY(Math.max(-window.innerHeight * 0.7, Math.min(140, dy)));
    } else {
      // collapsed: allow dragging upward
      setDragOffsetY(Math.max(-window.innerHeight * 0.75, Math.min(40, dy)));
    }
  };

  const handleDragEnd = () => {
    if (dragStartYRef.current === null) return;
    const dy = dragOffsetY;
    dragStartYRef.current = null;
    setIsDragging(false);
    setDragOffsetY(0);

    if (sheetState === 'full') {
      if (dy > 160) {
        setSheetState('collapsed');
      } else if (dy > 55) {
        setSheetState('peek');
      }
    } else if (sheetState === 'peek') {
      if (dy < -65) {
        setSheetState('full');
      } else if (dy > 45) {
        setSheetState('collapsed');
      }
    } else {
      // collapsed
      if (dy < -160) {
        setSheetState('full');
      } else if (dy < -35) {
        setSheetState('peek');
      }
    }
  };

  const handleCycleDashClick = () => {
    if (sheetState === 'collapsed') setSheetState('peek');
    else if (sheetState === 'peek') setSheetState('full');
    else setSheetState('peek');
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
      {/* Webpage / One-Page Reader Viewport (stays mounted underneath even when Post Sheet is dragged to Full!) */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          background: readerMode ? 'var(--bg-canvas)' : '#FFFFFF',
          overflow: 'hidden',
        }}
        onClick={() => {
          if (menuOpen) setMenuOpen(false);
        }}
      >
        {!readerMode && loading && (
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
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation allow-top-navigation-by-user-activation"
          allow="fullscreen; autoplay; encrypted-media"
          referrerPolicy="no-referrer-when-downgrade"
          onLoad={() => setLoading(false)}
          onError={() => setLoading(false)}
          style={{
            width: '100%',
            height: '100%',
            border: 'none',
            display: readerMode ? 'none' : 'block',
            background: '#FFFFFF',
          }}
        />

        {/* One-Page Clean Reader / PDF View */}
        {readerMode && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              background: 'var(--bg-canvas)',
              color: 'var(--ink-primary)',
              padding: '20px 18px 96px',
            }}
          >
            {readerLoading ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: 120, gap: 10, color: 'var(--ink-muted)' }}>
                <Loader2 size={24} className="spin" style={{ color: 'var(--safe-emerald)' }} />
                <span style={{ fontSize: 13 }}>Formatting one-page document…</span>
              </div>
            ) : readerArticle ? (
              <article style={{ maxWidth: 680, margin: '0 auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-muted)' }}>
                    {readerArticle.siteName} · {readerArticle.domain}
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveOnePagePdf}
                    style={{
                      height: 30,
                      padding: '0 12px',
                      borderRadius: 999,
                      border: 'none',
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                      fontSize: 12,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                    }}
                  >
                    <Printer size={13} /> Save PDF
                  </button>
                </div>

                <h1 style={{ fontSize: 25, fontWeight: 800, lineHeight: 1.24, letterSpacing: -0.4, margin: '0 0 12px' }}>
                  {readerArticle.title}
                </h1>

                {(readerArticle.author || readerArticle.publishedTime) && (
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 18 }}>
                    {[readerArticle.author, readerArticle.publishedTime ? readerArticle.publishedTime.slice(0, 10) : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                  {readerArticle.blocks.map((b, idx) => {
                    if (b.type === 'h1') {
                      return (
                        <h2 key={idx} style={{ fontSize: 21, fontWeight: 800, lineHeight: 1.28, margin: '8px 0 2px' }}>
                          {b.text}
                        </h2>
                      );
                    }
                    if (b.type === 'h2') {
                      return (
                        <h3 key={idx} style={{ fontSize: 17.5, fontWeight: 700, lineHeight: 1.32, margin: '6px 0 2px' }}>
                          {b.text}
                        </h3>
                      );
                    }
                    if (b.type === 'li') {
                      return (
                        <div key={idx} style={{ display: 'flex', gap: 10, fontSize: 15.5, lineHeight: 1.62, paddingLeft: 4 }}>
                          <span style={{ color: 'var(--safe-emerald)', fontWeight: 800 }}>•</span>
                          <span>{b.text}</span>
                        </div>
                      );
                    }
                    if (b.type === 'blockquote') {
                      return (
                        <blockquote
                          key={idx}
                          style={{
                            margin: '4px 0',
                            padding: '8px 14px',
                            borderLeft: '3px solid var(--safe-emerald)',
                            background: 'var(--bg-subtle)',
                            borderRadius: '0 10px 10px 0',
                            fontSize: 15,
                            lineHeight: 1.58,
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          {b.text}
                        </blockquote>
                      );
                    }
                    return (
                      <p key={idx} style={{ margin: 0, fontSize: 15.5, lineHeight: 1.68, color: 'var(--ink-primary)' }}>
                        {b.text}
                      </p>
                    );
                  })}
                </div>
              </article>
            ) : (
              <div style={{ textAlign: 'center', paddingTop: 100, color: 'var(--ink-muted)', fontSize: 14 }}>
                Reader view is unavailable for this page.
              </div>
            )}
          </div>
        )}

        {/* Floating Bottom Browser Control Bar (× | domain ⋮ | Reader PDF | ↻) */}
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
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          {/* Close (×) */}
          <button
            type="button"
            id="btn-boo-browser-close"
            aria-label="Close in-app browser"
            onClick={handleClose}
            style={floatingCircleBtnStyle(false)}
          >
            <X size={18} />
          </button>

          {/* Center Domain Pill + Menu */}
          <div style={{ position: 'relative', pointerEvents: 'auto', minWidth: 0, maxWidth: 200 }}>
            {menuOpen && (
              <div
                role="menu"
                aria-label="Browser link options"
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 10px)',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 215,
                  background: 'var(--bg-canvas)',
                  color: 'var(--ink-primary)',
                  borderRadius: 16,
                  padding: '6px 0',
                  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.28)',
                  zIndex: 30,
                }}
              >
                <button type="button" role="menuitem" onClick={handleOpenInNativeBrowser} style={menuItemStyle}>
                  <ExternalLink size={15} style={{ color: 'var(--safe-emerald)' }} />
                  <span>Open in browser</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    handleToggleReader();
                  }}
                  style={menuItemStyle}
                >
                  <FileText size={15} style={{ color: readerMode ? 'var(--safe-emerald)' : undefined }} />
                  <span>{readerMode ? 'Exit one-page view' : 'One-page reader / PDF'}</span>
                </button>
                <button type="button" role="menuitem" onClick={handleCopy} style={menuItemStyle}>
                  {copied ? <Check size={15} style={{ color: 'var(--safe-emerald)' }} /> : <Copy size={15} />}
                  <span>{copied ? 'Copied!' : 'Copy link'}</span>
                </button>
                <button type="button" role="menuitem" onClick={handleShare} style={menuItemStyle}>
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
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{domain}</span>
              <MoreVertical size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
            </button>
          </div>

          {/* Right Controls: Reader / One-Page PDF + Reload */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, pointerEvents: 'auto' }}>
            <button
              type="button"
              id="btn-boo-browser-reader"
              aria-label={readerMode ? 'Switch back to live webpage' : 'Switch to one-page reader / PDF view'}
              title={readerMode ? 'Live webpage' : 'One-page reader / PDF'}
              onClick={handleToggleReader}
              style={floatingCircleBtnStyle(readerMode)}
            >
              <FileText size={17} />
            </button>
            <button
              type="button"
              id="btn-boo-browser-reload"
              aria-label="Reload page"
              onClick={handleReload}
              style={floatingCircleBtnStyle(false)}
            >
              <RotateCw size={17} />
            </button>
          </div>
        </div>
      </div>

      {/* 3-State Draggable Post Sheet Below Browser (collapsed <-> peek <-> full overlay keeping website mounted underneath) */}
      {post && (
        <div
          style={{
            position: sheetState === 'full' ? 'fixed' : 'relative',
            ...(sheetState === 'full'
              ? {
                  inset: 0,
                  zIndex: 1700,
                  paddingTop: 'var(--safe-top, 0px)',
                  display: 'flex',
                  flexDirection: 'column',
                }
              : {
                  flexShrink: 0,
                  borderTopLeftRadius: 20,
                  borderTopRightRadius: 20,
                }),
            background: 'var(--bg-canvas)',
            paddingBottom: 'calc(10px + var(--safe-bottom, 0px))',
            boxShadow: '0 -6px 24px rgba(0, 0, 0, 0.18)',
            transform: dragOffsetY ? `translateY(${dragOffsetY}px)` : undefined,
            transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            touchAction: 'none',
          }}
        >
          {/* Top Bar when dragged to Full Post view */}
          {sheetState === 'full' && (
            <div
              onTouchStart={(e) => handleDragStart(e.touches[0]?.clientY ?? 0)}
              onTouchMove={(e) => handleDragMove(e.touches[0]?.clientY ?? 0)}
              onTouchEnd={handleDragEnd}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse') {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handleDragStart(e.clientY);
                }
              }}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && isDragging) handleDragMove(e.clientY);
              }}
              onPointerUp={(e) => {
                if (e.pointerType === 'mouse') handleDragEnd();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '6px 14px 8px',
                cursor: 'grab',
              }}
            >
              <button
                type="button"
                aria-label="Leave post and browser"
                onClick={handleClose}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 16,
                  fontWeight: 800,
                  cursor: 'pointer',
                  padding: '4px 0',
                }}
              >
                <ArrowLeft size={20} />
                <span>Post</span>
              </button>
              <button
                type="button"
                onClick={() => setSheetState('peek')}
                style={{
                  border: 'none',
                  background: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                  borderRadius: 999,
                  padding: '5px 11px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Back to {domain}
              </button>
            </div>
          )}

          {/* Interactive Drag Handle (— dash line) */}
          <div
            role="button"
            tabIndex={0}
            aria-label="Drag post sheet up or down"
            onClick={handleCycleDashClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleCycleDashClick();
              }
            }}
            onTouchStart={(e) => handleDragStart(e.touches[0]?.clientY ?? 0)}
            onTouchMove={(e) => handleDragMove(e.touches[0]?.clientY ?? 0)}
            onTouchEnd={handleDragEnd}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse') {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleDragStart(e.clientY);
              }
            }}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse' && isDragging) handleDragMove(e.clientY);
            }}
            onPointerUp={(e) => {
              if (e.pointerType === 'mouse') handleDragEnd();
            }}
            style={{
              width: '100%',
              padding: '9px 0 6px',
              display: 'flex',
              justifyContent: 'center',
              cursor: 'grab',
              userSelect: 'none',
              touchAction: 'none',
            }}
          >
            <span
              style={{
                width: 38,
                height: 4,
                borderRadius: 999,
                background: 'var(--ink-muted)',
                opacity: 0.45,
              }}
            />
          </div>

          {/* Author & Content (hidden when collapsed; snippet in peek; full scrollable post in full) */}
          {sheetState !== 'collapsed' && (
            <div
              style={{
                padding: '2px 16px 10px',
                ...(sheetState === 'full' ? { flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' } : {}),
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onOpenProfile?.(post.author_username);
                  }}
                  style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', flexShrink: 0 }}
                >
                  <Avatar
                    name={post.author_alias}
                    avatarUrl={post.author_avatar}
                    size={sheetState === 'full' ? 40 : 34}
                    shape={post.author_org_verified ? 'square' : undefined}
                  />
                </button>
                <div
                  style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                  onClick={() => {
                    if (sheetState === 'peek') setSheetState('full');
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'nowrap', overflow: 'hidden' }}>
                    <span style={{ fontSize: 14.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {post.author_alias}
                    </span>
                    {(post.author_kyc === 'VERIFIED' || post.author_org_verified) && (
                      <VerifiedBadge size={13} isOrg={Boolean(post.author_org_verified)} />
                    )}
                    {post.author_affiliated_org && <AffiliateBadge org={post.author_affiliated_org} size={13} />}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    @{post.author_username}
                    {sheetState === 'full' && post.created_at ? ` · ${formatRelativeTime(post.created_at)}` : ''}
                  </div>
                </div>
              </div>

              {post.content && (
                <div
                  onClick={() => {
                    if (sheetState === 'peek') setSheetState('full');
                  }}
                  style={{
                    marginTop: 8,
                    fontSize: sheetState === 'full' ? 16 : 14,
                    lineHeight: sheetState === 'full' ? 1.52 : 1.4,
                    color: 'var(--ink-primary)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    ...(sheetState === 'peek'
                      ? {
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                          cursor: 'pointer',
                        }
                      : {}),
                  }}
                >
                  {post.content}
                </div>
              )}

              {sheetState === 'full' && ((post.media_items && post.media_items.length > 0) || Boolean(post.media_url)) && (
                <div style={{ marginTop: 10 }}>
                  <PostMediaGrid
                    items={post.media_items}
                    fallbackUrl={post.media_url}
                    layout={post.media_layout || 'grid'}
                    protectedMedia={Boolean(post.subscribers_only)}
                  />
                </div>
              )}

              {sheetState === 'full' && (
                <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {formatCompactNumber(post.views_count || 0)} Views
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const postId = post.id;
                      handleClose();
                      onOpenPost?.(postId);
                    }}
                    style={{
                      border: 'none',
                      background: 'var(--bg-subtle)',
                      color: 'var(--safe-emerald)',
                      borderRadius: 999,
                      padding: '6px 14px',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Open replies &amp; thread
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Bottom Engagement Stats Bar (ALWAYS visible in collapsed, peek, and full states!) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '4px 18px 2px',
              color: 'var(--ink-muted)',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            <button
              type="button"
              onClick={() => {
                const postId = post.id;
                handleClose();
                onOpenPost?.(postId);
              }}
              style={statBtnStyle}
            >
              <MessageCircle size={16} />
              <span>{formatCompactNumber(post.comments_count || 0)}</span>
            </button>
            <span style={statBtnStyle}>
              <Repeat2 size={16} />
              <span>{formatCompactNumber((post.reposts_count || 0) + (post.quotes_count || 0))}</span>
            </span>
            <span style={{ ...statBtnStyle, color: post.liked_by_me ? 'var(--safe-emerald)' : 'var(--ink-muted)' }}>
              <Heart size={16} fill={post.liked_by_me ? 'currentColor' : 'none'} />
              <span>{formatCompactNumber(post.likes_count || 0)}</span>
            </span>
            <span style={{ ...statBtnStyle, color: post.bookmarked_by_me ? 'var(--safe-emerald)' : 'var(--ink-muted)' }}>
              <Bookmark size={16} fill={post.bookmarked_by_me ? 'currentColor' : 'none'} />
              <span>{formatCompactNumber(post.bookmarks_count || 0)}</span>
            </span>
            <button type="button" onClick={handleShare} aria-label="Share link" style={statBtnStyle}>
              <Share2 size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function floatingCircleBtnStyle(active: boolean): React.CSSProperties {
  return {
    pointerEvents: 'auto',
    width: 38,
    height: 38,
    borderRadius: '50%',
    border: 'none',
    background: active ? 'var(--safe-emerald)' : 'var(--bg-canvas)',
    color: active ? '#FFFFFF' : 'var(--ink-primary)',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.22)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    flexShrink: 0,
  };
}

const statBtnStyle: React.CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: 'inherit',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '4px 2px',
  cursor: 'pointer',
  fontSize: 12.5,
  fontWeight: 600,
};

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

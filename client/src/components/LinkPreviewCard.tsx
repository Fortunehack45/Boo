import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe, Link2, X } from 'lucide-react';
import { apiRequest, type ExternalLinkPreview } from '../api';
import { CashtagInlineCard, extractFirstCashtag } from './CashtagInlineCard';
import { RichPostText } from './RichPostText';
import { isInternalBooUrl, openExternalLink } from '../utils/externalLinks';

const clientPreviewCache = new Map<string, ExternalLinkPreview | null>();
const inflightRequests = new Map<string, Promise<ExternalLinkPreview | null>>();

export function extractFirstExternalUrl(text: string | null | undefined): string | null {
  if (!text || typeof text !== 'string') return null;
  const matches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi);
  if (!matches) return null;
  for (let raw of matches) {
    raw = raw.replace(/[),.!?;:'"]+$/, '');
    try {
      const u = new URL(raw);
      if (/^\/(c|g)\/[a-zA-Z0-9_-]+/i.test(u.pathname)) continue;
      return u.toString();
    } catch {
      continue;
    }
  }
  return null;
}

export function stripFirstExternalUrl(text: string | null | undefined): string {
  if (!text || typeof text !== 'string') return '';
  const matches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi);
  if (!matches) return text.trim();
  for (let raw of matches) {
    const clean = raw.replace(/[),.!?;:'"]+$/, '');
    try {
      const u = new URL(clean);
      if (/^\/(c|g)\/[a-zA-Z0-9_-]+/i.test(u.pathname)) continue;
      const idx = text.indexOf(clean);
      if (idx !== -1) {
        const stripped = (text.slice(0, idx) + text.slice(idx + clean.length))
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        return stripped;
      }
    } catch {
      continue;
    }
  }
  return text.trim();
}

export async function fetchLinkPreviewCached(url: string): Promise<ExternalLinkPreview | null> {
  if (clientPreviewCache.has(url)) {
    return clientPreviewCache.get(url) ?? null;
  }
  const existing = inflightRequests.get(url);
  if (existing) return existing;

  const promise = apiRequest<{ preview: ExternalLinkPreview | null }>(
    `/api/link-preview?url=${encodeURIComponent(url)}`
  )
    .then((res) => {
      const p = res?.preview || null;
      clientPreviewCache.set(url, p);
      return p;
    })
    .catch(() => {
      clientPreviewCache.set(url, null);
      return null;
    })
    .finally(() => {
      inflightRequests.delete(url);
    });

  inflightRequests.set(url, promise);
  return promise;
}

export function useLinkPreviewActive(
  initialPreview: ExternalLinkPreview | null | undefined,
  text: string | null | undefined,
  enabled = true
): boolean {
  const extractedUrl = enabled && !initialPreview ? extractFirstExternalUrl(text) : null;
  const [resolved, setResolved] = useState<boolean>(() => {
    if (!enabled) return false;
    if (initialPreview?.kind === 'link') return true;
    if (extractedUrl && clientPreviewCache.has(extractedUrl)) {
      return Boolean(clientPreviewCache.get(extractedUrl)?.kind === 'link');
    }
    return false;
  });

  useEffect(() => {
    if (!enabled) {
      setResolved(false);
      return;
    }
    if (initialPreview?.kind === 'link') {
      setResolved(true);
      return;
    }
    if (!extractedUrl) {
      setResolved(false);
      return;
    }
    if (clientPreviewCache.has(extractedUrl)) {
      setResolved(Boolean(clientPreviewCache.get(extractedUrl)?.kind === 'link'));
      return;
    }
    let cancelled = false;
    fetchLinkPreviewCached(extractedUrl).then((p) => {
      if (!cancelled) setResolved(Boolean(p && p.kind === 'link'));
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, initialPreview, extractedUrl]);

  return resolved;
}

interface LinkPreviewCardProps {
  preview?: ExternalLinkPreview | null;
  text?: string | null;
  sourcePost?: unknown;
  compact?: boolean;
  chatBubble?: boolean;
  onDarkBubble?: boolean;
  onDismiss?: () => void;
}

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview: initialPreview,
  text,
  sourcePost,
  compact = false,
  chatBubble = false,
  onDarkBubble = false,
  onDismiss,
}) => {
  const extractedUrl = initialPreview ? null : extractFirstExternalUrl(text);
  const [fetchedPreview, setFetchedPreview] = useState<ExternalLinkPreview | null>(() => {
    if (initialPreview) return initialPreview;
    if (extractedUrl && clientPreviewCache.has(extractedUrl)) {
      return clientPreviewCache.get(extractedUrl) ?? null;
    }
    return null;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (initialPreview) {
      setFetchedPreview(initialPreview);
      return;
    }
    if (!extractedUrl) {
      setFetchedPreview(null);
      return;
    }
    if (clientPreviewCache.has(extractedUrl)) {
      setFetchedPreview(clientPreviewCache.get(extractedUrl) ?? null);
      return;
    }
    let cancelled = false;
    fetchLinkPreviewCached(extractedUrl).then((p) => {
      if (!cancelled) setFetchedPreview(p);
    });
    return () => {
      cancelled = true;
    };
  }, [initialPreview, extractedUrl]);

  const preview = initialPreview || fetchedPreview;
  if (!preview || preview.kind !== 'link') return null;

  const showImage = Boolean(preview.image) && !imgFailed;

  const handleOpenPreview = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isInternalBooUrl(preview.url)) {
      try {
        const u = new URL(preview.url);
        if (/^\/(p|u|c|g)\//i.test(u.pathname)) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('boo:internal-link', { detail: { pathname: u.pathname, search: u.search } }));
          return;
        }
      } catch {
        // fall through
      }
    }
    e.preventDefault();
    void openExternalLink(preview.url, { post: sourcePost });
  };

  if (chatBubble) {
    return (
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleOpenPreview}
        style={{
          display: 'block',
          textDecoration: 'none',
          width: '100%',
          boxSizing: 'border-box',
          background: onDarkBubble ? 'rgba(0,0,0,0.16)' : 'var(--bg-hover)',
          color: onDarkBubble ? '#ffffff' : 'var(--ink-primary)',
          overflow: 'hidden',
        }}
      >
        {showImage && (
          <div
            style={{
              width: '100%',
              maxHeight: 210,
              overflow: 'hidden',
              background: 'rgba(0,0,0,0.14)',
            }}
          >
            <img
              src={preview.image!}
              alt={preview.title || preview.domain}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              style={{
                width: '100%',
                height: 'auto',
                maxHeight: 210,
                objectFit: 'cover',
                display: 'block',
              }}
            />
          </div>
        )}
        <div style={{ padding: '9px 11px 10px' }}>
          {preview.title && (
            <div
              style={{
                fontWeight: 700,
                fontSize: 13.5,
                lineHeight: 1.3,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                color: onDarkBubble ? '#ffffff' : 'var(--ink-primary)',
              }}
            >
              {preview.title}
            </div>
          )}
          {preview.description && (
            <div
              style={{
                marginTop: 3,
                fontSize: 12,
                lineHeight: 1.35,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                color: onDarkBubble ? 'rgba(255,255,255,0.82)' : 'var(--ink-secondary)',
              }}
            >
              {preview.description}
            </div>
          )}
          <div
            style={{
              marginTop: 5,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11.5,
              fontWeight: 600,
              color: onDarkBubble ? 'rgba(255,255,255,0.82)' : 'var(--ink-muted)',
            }}
          >
            <Link2 size={12} style={{ flexShrink: 0 }} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                flex: 1,
              }}
            >
              {preview.domain}
            </span>
          </div>
        </div>
      </a>
    );
  }

  return (
    <div style={{ position: 'relative', marginTop: 8 }}>
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleOpenPreview}
        style={{
          display: 'block',
          textDecoration: 'none',
          borderRadius: 12,
          overflow: 'hidden',
          width: '100%',
          maxWidth: compact ? 280 : '100%',
          boxSizing: 'border-box',
          border: onDarkBubble ? '1px solid rgba(255,255,255,0.2)' : '1px solid var(--border-hairline)',
          background: onDarkBubble ? 'rgba(0,0,0,0.22)' : 'var(--bg-subtle)',
          color: onDarkBubble ? '#ffffff' : 'var(--ink-primary)',
        }}
      >
        {showImage && (
          <div
            style={{
              width: '100%',
              height: compact ? 132 : 184,
              overflow: 'hidden',
              background: 'rgba(0,0,0,0.12)',
            }}
          >
            <img
              src={preview.image!}
              alt={preview.title || preview.domain}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          </div>
        )}
        <div style={{ padding: compact ? '8px 10px' : '10px 12px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              fontWeight: 600,
              color: onDarkBubble ? 'rgba(255,255,255,0.78)' : 'var(--ink-muted)',
            }}
          >
            <Globe size={11} style={{ flexShrink: 0 }} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                flex: 1,
              }}
            >
              {preview.domain}
            </span>
            <ExternalLink size={11} style={{ flexShrink: 0, opacity: 0.75 }} />
          </div>
          {preview.title && (
            <div
              style={{
                marginTop: 3,
                fontWeight: 700,
                fontSize: compact ? 13 : 14,
                lineHeight: 1.3,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                color: onDarkBubble ? '#ffffff' : 'var(--ink-primary)',
              }}
            >
              {preview.title}
            </div>
          )}
          {preview.description && (
            <div
              style={{
                marginTop: 2,
                fontSize: compact ? 11.5 : 12.5,
                lineHeight: 1.35,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                color: onDarkBubble ? 'rgba(255,255,255,0.85)' : 'var(--ink-secondary)',
              }}
            >
              {preview.description}
            </div>
          )}
        </div>
      </a>
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss link preview"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDismiss();
          }}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            width: 24,
            height: 24,
            borderRadius: '50%',
            border: 'none',
            background: 'rgba(0,0,0,0.58)',
            color: '#fff',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
};

/**
 * WhatsApp-style chat message body:
 * - If the text contains an external URL with a link preview, renders the full-bleed
 *   link preview card FIRST (edge-to-edge) and strips the raw URL so it isn't duplicated,
 *   showing any remaining caption text cleanly BELOW the preview.
 * - If the text contains a $CASHTAG, also renders a compact live market ticker card.
 */
export const ChatRichBody: React.FC<{
  text: string;
  onDarkBubble?: boolean;
  onOpenProfile?: (username: string) => void;
  hasAboveMedia?: boolean;
}> = ({ text, onDarkBubble = false, onOpenProfile, hasAboveMedia = false }) => {
  const url = extractFirstExternalUrl(text);
  const [preview, setPreview] = useState<ExternalLinkPreview | null>(() =>
    url && clientPreviewCache.has(url) ? (clientPreviewCache.get(url) ?? null) : null
  );

  useEffect(() => {
    if (!url) {
      setPreview(null);
      return;
    }
    if (clientPreviewCache.has(url)) {
      setPreview(clientPreviewCache.get(url) ?? null);
      return;
    }
    let cancelled = false;
    fetchLinkPreviewCached(url).then((p) => {
      if (!cancelled) setPreview(p);
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const cashtag = extractFirstCashtag(text);
  const hasLinkCard = Boolean(preview && preview.kind === 'link');
  const displayText = hasLinkCard ? stripFirstExternalUrl(text) : text;

  if (hasLinkCard) {
    return (
      <div style={{ width: '100%' }}>
        <LinkPreviewCard preview={preview} chatBubble onDarkBubble={onDarkBubble} />
        {(displayText || cashtag) && (
          <div style={{ padding: '7px 10px 8px', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
            {displayText && <RichPostText text={displayText} onOpenProfile={onOpenProfile} />}
            {cashtag && <CashtagInlineCard symbol={cashtag} compact onDarkBubble={onDarkBubble} />}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        wordBreak: 'break-word',
        whiteSpace: 'pre-wrap',
        padding: hasAboveMedia ? '7px 10px 8px' : 0,
      }}
    >
      <RichPostText text={text} onOpenProfile={onOpenProfile} />
      {cashtag && <CashtagInlineCard symbol={cashtag} compact onDarkBubble={onDarkBubble} />}
    </div>
  );
};

/**
 * WhatsApp-style pre-send preview strip rendered right above the DM / Group chat composer
 * when the draft contains a link or a completed $CASHTAG.
 */
export const ComposerRichPreview: React.FC<{
  text: string;
}> = ({ text }) => {
  const url = extractFirstExternalUrl(text);
  const cashtag = !url ? extractFirstCashtag(text, true) : null;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<ExternalLinkPreview | null>(() =>
    url && clientPreviewCache.has(url) ? (clientPreviewCache.get(url) ?? null) : null
  );
  const [imgFailed, setImgFailed] = useState(false);

  const activeKey = url ? `url:${url}` : cashtag ? `sym:${cashtag}` : null;

  useEffect(() => {
    setImgFailed(false);
    if (!url) {
      setPreview(null);
      return;
    }
    if (clientPreviewCache.has(url)) {
      setPreview(clientPreviewCache.get(url) ?? null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      fetchLinkPreviewCached(url).then((p) => {
        if (!cancelled) setPreview(p);
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [url]);

  if (!activeKey || dismissedKey === activeKey) return null;

  if (url && preview && preview.kind === 'link') {
    const showImage = Boolean(preview.image) && !imgFailed;
    return (
      <div
        style={{
          margin: '0 10px 6px',
          padding: 8,
          borderRadius: 12,
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          position: 'relative',
        }}
      >
        {showImage && (
          <img
            src={preview.image!}
            alt={preview.title || preview.domain}
            onError={() => setImgFailed(true)}
            style={{
              width: 54,
              height: 54,
              borderRadius: 8,
              objectFit: 'cover',
              flexShrink: 0,
              background: 'var(--bg-hover)',
            }}
          />
        )}
        <div style={{ minWidth: 0, flex: 1, paddingRight: 22 }}>
          <div
            style={{
              fontWeight: 700,
              fontSize: 13,
              lineHeight: 1.25,
              color: 'var(--ink-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {preview.title || preview.domain}
          </div>
          {preview.description && (
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--ink-secondary)',
                marginTop: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {preview.description}
            </div>
          )}
          <div
            style={{
              fontSize: 11,
              color: 'var(--ink-muted)',
              marginTop: 2,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {preview.domain}
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss link preview"
          onClick={() => setDismissedKey(activeKey)}
          style={{
            position: 'absolute',
            top: 6,
            right: 6,
            width: 22,
            height: 22,
            borderRadius: '50%',
            border: 'none',
            background: 'transparent',
            color: 'var(--ink-muted)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  if (cashtag) {
    return (
      <div style={{ margin: '0 10px 6px' }}>
        <CashtagInlineCard symbol={cashtag} compact onDismiss={() => setDismissedKey(activeKey)} />
      </div>
    );
  }

  return null;
};

import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { apiRequest, type ExternalLinkPreview } from '../api';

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

interface LinkPreviewCardProps {
  preview?: ExternalLinkPreview | null;
  text?: string | null;
  compact?: boolean;
  onDarkBubble?: boolean;
}

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview: initialPreview,
  text,
  compact = false,
  onDarkBubble = false,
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

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'block',
        textDecoration: 'none',
        marginTop: 8,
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
  );
};

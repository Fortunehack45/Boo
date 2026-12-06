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

  const cardBg = onDarkBubble
    ? 'bg-black/20 border-white/15 hover:bg-black/30 text-white'
    : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)]';

  const mutedText = onDarkBubble ? 'text-white/75' : 'text-[var(--text-tertiary)]';
  const descText = onDarkBubble ? 'text-white/85' : 'text-[var(--text-secondary)]';

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`block mt-2 rounded-xl border overflow-hidden transition-colors ${cardBg}`}
    >
      {showImage && (
        <div className={`w-full overflow-hidden bg-black/10 ${compact ? 'max-h-36' : 'max-h-52'}`}>
          <img
            src={preview.image!}
            alt={preview.title || preview.domain}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        </div>
      )}
      <div className={compact ? 'px-3 py-2' : 'px-3.5 py-2.5'}>
        <div className={`flex items-center gap-1.5 text-[11px] font-medium ${mutedText}`}>
          <Globe className="w-3 h-3 shrink-0" />
          <span className="truncate">{preview.domain}</span>
          <ExternalLink className="w-2.5 h-2.5 shrink-0 ml-auto opacity-70" />
        </div>
        {preview.title && (
          <div className={`mt-0.5 font-semibold leading-snug line-clamp-2 ${compact ? 'text-[13px]' : 'text-[14px]'}`}>
            {preview.title}
          </div>
        )}
        {preview.description && (
          <div className={`mt-0.5 leading-snug line-clamp-2 ${compact ? 'text-[11.5px]' : 'text-[12.5px]'} ${descText}`}>
            {preview.description}
          </div>
        )}
      </div>
    </a>
  );
};

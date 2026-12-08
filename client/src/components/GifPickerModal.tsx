import { useEffect, useRef, useState } from 'react';
import { Film, Search, X } from 'lucide-react';
import { apiRequest } from '../api';

export interface GifChoice {
  type: 'image' | 'video';
  url: string;
  isGif: true;
  label?: string;
}

interface GifItem {
  id: string;
  title: string;
  url: string;
  preview: string;
}

const GIF_CATEGORIES = [
  { label: 'Trending', query: '' },
  { label: 'Reactions', query: 'reaction' },
  { label: 'Funny', query: 'funny' },
  { label: 'Love', query: 'love' },
  { label: 'Vibe', query: 'vibe' },
  { label: 'Congrats', query: 'congrats' },
  { label: 'Sports', query: 'sports' },
  { label: 'Tech', query: 'tech' },
];

export function GifPickerModal({
  open,
  onClose,
  onSelect,
  onToast,
  zIndex = 95,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (choice: GifChoice) => void;
  onToast?: (msg: string, isError?: boolean) => void;
  zIndex?: number;
}) {
  const [query, setQuery] = useState('');
  const [gifs, setGifs] = useState<GifItem[]>([]);
  const [loading, setLoading] = useState(false);
  const videoGifInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(
      async () => {
        setLoading(true);
        try {
          const clean = query.trim();
          const path = clean ? `/api/gifs/search?q=${encodeURIComponent(clean)}` : '/api/gifs/trending';
          const res = await apiRequest<{ gifs: GifItem[] }>(path);
          if (!cancelled) setGifs(res.gifs || []);
        } catch {
          if (!cancelled) setGifs([]);
        } finally {
          if (!cancelled) setLoading(false);
        }
      },
      query.trim() ? 220 : 0
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const handleVideoAsGif = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      onToast?.('Please choose a short video file.', true);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onToast?.('Short video GIF must be under 4 MB.', true);
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read video.'));
        reader.readAsDataURL(file);
      });
      onSelect({ type: 'video', url: dataUrl, isGif: true, label: 'Video GIF' });
      onClose();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to attach GIF.', true);
    }
  };

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex, alignItems: 'flex-end', background: 'rgba(0,0,0,0.52)' }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 540,
          height: '74dvh',
          maxHeight: 600,
          background: 'var(--bg-canvas)',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          borderTop: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingBottom: 'var(--safe-bottom, 0px)',
        }}
      >
        {/* Clean X-style Search Header */}
        <div
          style={{
            padding: '12px 14px 10px',
            borderBottom: '1px solid var(--border-hairline)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: 'var(--bg-subtle)',
              borderRadius: 999,
              padding: '0 12px',
              height: 36,
            }}
          >
            <Search size={15} className="muted" style={{ flexShrink: 0 }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search GIFs…"
              style={{
                flex: 1,
                minWidth: 0,
                width: '100%',
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-primary)',
                fontSize: 14,
                outline: 'none',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                style={{ border: 'none', background: 'transparent', padding: 2, color: 'var(--ink-muted)', cursor: 'pointer', flexShrink: 0 }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => videoGifInputRef.current?.click()}
            title="Convert short video to GIF"
            style={{
              height: 36,
              padding: '0 10px',
              borderRadius: 999,
              border: '1px solid var(--border-hairline)',
              background: 'var(--bg-subtle)',
              color: 'var(--ink-primary)',
              fontSize: 12.5,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Film size={14} />
            Clip
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close GIF picker"
            style={{
              width: 34,
              height: 36,
              borderRadius: 999,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink-muted)',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
          <input
            ref={videoGifInputRef}
            type="file"
            accept="video/*"
            style={{ display: 'none' }}
            onChange={(e) => void handleVideoAsGif(e)}
          />
        </div>

        {/* Clean Category Pills */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            overflowX: 'auto',
            scrollbarWidth: 'none',
            borderBottom: '1px solid var(--border-hairline)',
            flexShrink: 0,
          }}
        >
          {GIF_CATEGORIES.map((cat) => {
            const active = query.trim().toLowerCase() === cat.query;
            return (
              <button
                key={cat.label}
                type="button"
                onClick={() => setQuery(cat.query)}
                style={{
                  height: 28,
                  padding: '0 12px',
                  borderRadius: 999,
                  border: '1px solid var(--border-hairline)',
                  background: active ? 'var(--ink-primary)' : 'transparent',
                  color: active ? 'var(--bg-canvas)' : 'var(--ink-secondary)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Clean 2-Column Masonry GIF Grid */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '10px 12px 18px',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {loading ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="boo-skeleton" style={{ height: 130, borderRadius: 10 }} />
              ))}
            </div>
          ) : gifs.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: 36, fontSize: 13 }}>
              No GIFs found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div style={{ columns: 2, columnGap: 8 }}>
              {gifs.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    onSelect({ type: 'image', url: g.url, isGif: true, label: g.title });
                    onClose();
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    marginBottom: 8,
                    padding: 0,
                    border: 'none',
                    borderRadius: 10,
                    overflow: 'hidden',
                    background: 'var(--bg-subtle)',
                    cursor: 'pointer',
                    breakInside: 'avoid',
                  }}
                >
                  <img
                    src={g.preview || g.url}
                    alt={g.title || 'GIF'}
                    loading="lazy"
                    style={{ width: '100%', height: 'auto', display: 'block', objectFit: 'cover' }}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

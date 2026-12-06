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
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (choice: GifChoice) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [gifs, setGifs] = useState<GifItem[]>([]);
  const [loading, setLoading] = useState(false);
  const videoGifInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const clean = query.trim();
        const path = clean
          ? `/api/gifs/search?q=${encodeURIComponent(clean)}`
          : '/api/gifs/trending';
        const res = await apiRequest<{ gifs: GifItem[] }>(path);
        if (!cancelled) setGifs(res.gifs || []);
      } catch {
        if (!cancelled) setGifs([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query.trim() ? 220 : 0);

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
      onSelect({ type: 'video', url: dataUrl, isGif: true, label: file.name });
      onClose();
    } catch {
      onToast?.('Unable to convert video to GIF.', true);
    }
  };

  return (
    <div
      className="drawer-backdrop"
      style={{
        zIndex: 140,
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: 0,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose a GIF"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 540,
          height: '78dvh',
          background: 'var(--bg-canvas)',
          borderTop: '1px solid var(--border-hairline)',
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 -12px 40px rgba(0, 0, 0, 0.35)',
        }}
      >
        <div
          style={{
            padding: '12px 16px 10px',
            borderBottom: '1px solid var(--border-hairline)',
            flexShrink: 0,
          }}
        >
          <div className="row-between" style={{ alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: 16.5, fontWeight: 800 }}>Choose a GIF</strong>
            <div className="row" style={{ gap: 8 }}>
              <input
                ref={videoGifInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                style={{ display: 'none' }}
                onChange={handleVideoAsGif}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{
                  height: 32,
                  borderRadius: 999,
                  padding: '0 12px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  gap: 5,
                  color: '#10B981',
                  borderColor: 'rgba(16, 185, 129, 0.4)',
                }}
                onClick={() => videoGifInputRef.current?.click()}
              >
                <Film size={14} /> Short video as GIF
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close GIF picker"
                onClick={onClose}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              className="input"
              placeholder="Search GIFs…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              style={{
                width: '100%',
                height: 38,
                borderRadius: 999,
                padding: '0 14px 0 36px',
                fontSize: 14,
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              gap: 6,
              overflowX: 'auto',
              paddingTop: 10,
              scrollbarWidth: 'none',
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
                    fontSize: 12.5,
                    fontWeight: active ? 700 : 500,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    border: active ? '1px solid #10B981' : '1px solid var(--border-hairline)',
                    background: active ? 'rgba(16, 185, 129, 0.14)' : 'var(--bg-subtle)',
                    color: active ? '#10B981' : 'var(--ink-secondary)',
                  }}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '10px 12px calc(var(--safe-bottom, 0px) + 16px)',
          }}
        >
          {loading && gifs.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: '40px 16px', fontSize: 13.5 }}>
              Searching GIFs…
            </div>
          ) : gifs.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: '40px 16px', fontSize: 13.5 }}>
              No GIFs found. Try another keyword or upload a short video as GIF.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {gifs.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    onSelect({ type: 'image', url: g.url, isGif: true, label: g.title });
                    onClose();
                  }}
                  style={{
                    position: 'relative',
                    aspectRatio: '16 / 10',
                    borderRadius: 10,
                    overflow: 'hidden',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                    padding: 0,
                    cursor: 'pointer',
                  }}
                >
                  <img
                    src={g.preview || g.url}
                    alt={g.title}
                    loading="lazy"
                    decoding="async"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      left: 6,
                      bottom: 6,
                      padding: '1px 6px',
                      borderRadius: 4,
                      background: 'rgba(0,0,0,0.68)',
                      color: '#FFFFFF',
                      fontSize: 10.5,
                      fontWeight: 800,
                    }}
                  >
                    GIF
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { X } from 'lucide-react';
import type { PostMediaItem } from '../api';

interface PostMediaGridProps {
  items?: PostMediaItem[];
  fallbackUrl?: string;
}

export function PostMediaGrid({ items, fallbackUrl }: PostMediaGridProps) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const mediaList: PostMediaItem[] =
    items && items.length > 0
      ? items
      : fallbackUrl && (fallbackUrl.startsWith('http') || fallbackUrl.startsWith('data:image/'))
        ? [{ type: 'image', url: fallbackUrl }]
        : [];

  if (mediaList.length === 0) return null;

  const images = mediaList.filter((m) => m.type === 'image');
  const videos = mediaList.filter((m) => m.type === 'video');

  return (
    <>
      {images.length > 0 && (
        <div
          className={`post-media-grid count-${Math.min(images.length, 4)}`}
          onClick={(e) => e.stopPropagation()}
        >
          {images.slice(0, 4).map((item, idx) => (
            <div key={idx} className="post-media-tile">
              <img
                src={item.url}
                alt={`Post photo ${idx + 1}`}
                loading="lazy"
                style={{ cursor: 'zoom-in' }}
                onClick={() => setLightboxUrl(item.url)}
              />
            </div>
          ))}
        </div>
      )}

      {videos.map((item, idx) => (
        <div
          key={`vid-${idx}`}
          className="post-media-grid count-1"
          onClick={(e) => e.stopPropagation()}
        >
          <video
            src={item.url}
            controls
            playsInline
            preload="metadata"
            className="post-video"
          />
        </div>
      ))}

      {lightboxUrl && (
        <div
          className="lightbox-backdrop"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxUrl(null);
          }}
        >
          <button
            type="button"
            aria-label="Close image"
            onClick={() => setLightboxUrl(null)}
            style={{
              position: 'fixed',
              top: 16,
              right: 16,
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
          <img
            src={lightboxUrl}
            alt="Full size preview"
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}

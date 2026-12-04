import { useRef, useState } from 'react';
import { CheckCircle2, Globe, Image as ImageIcon, Loader2, Lock, MapPin, Video, X } from 'lucide-react';
import { apiRequest, type User } from '../api';
import {
  analyzeAndPrepareImage,
  analyzeAndPrepareVideo,
  type MediaAudit,
} from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import {
  detectTriggerToken,
  MentionHashtagSuggest,
  type ActiveTrigger,
} from './MentionHashtagSuggest';

interface PendingMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  audit: MediaAudit;
}

interface ProfileComposeModalProps {
  user: User;
  open: boolean;
  onClose: () => void;
  onPublished: () => Promise<void> | void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ProfileComposeModal({
  user,
  open,
  onClose,
  onPublished,
  onToast,
}: ProfileComposeModalProps) {
  const [content, setContent] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [scanningMedia, setScanningMedia] = useState(false);
  const [subscribersOnly, setSubscribersOnly] = useState(false);
  const [hideLocation, setHideLocation] = useState(user.show_location_on_posts === 0);
  const [posting, setPosting] = useState(false);
  const [activeTrigger, setActiveTrigger] = useState<ActiveTrigger | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const locationTag = user.precise_location || user.city;

  const handleSelectPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = 4 - pendingMedia.length;
    if (remaining <= 0) {
      onToast('You can attach up to 4 media items per post.', true);
      return;
    }

    setScanningMedia(true);
    const accepted: PendingMediaItem[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        const res = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1280 });
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Image blocked by SynthID/AI detector.', true);
          continue;
        }
        accepted.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'image',
          url: res.dataUrl,
          audit: res.audit,
        });
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to process image.', true);
      }
    }
    if (accepted.length > 0) {
      setPendingMedia((prev) => [...prev, ...accepted].slice(0, 4));
    }
    setScanningMedia(false);
  };

  const handleSelectVideos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = 4 - pendingMedia.length;
    if (remaining <= 0) {
      onToast('You can attach up to 4 media items per post.', true);
      return;
    }

    setScanningMedia(true);
    const accepted: PendingMediaItem[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        const res = await analyzeAndPrepareVideo(file, 12 * 1024 * 1024);
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Video blocked by SynthID/AI detector.', true);
          continue;
        }
        accepted.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'video',
          url: res.dataUrl,
          audit: res.audit,
        });
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to process video.', true);
      }
    }
    if (accepted.length > 0) {
      setPendingMedia((prev) => [...prev, ...accepted].slice(0, 4));
    }
    setScanningMedia(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!content.trim() && pendingMedia.length === 0) || scanningMedia || posting) return;
    setPosting(true);
    try {
      await apiRequest('/api/posts', {
        method: 'POST',
        body: {
          content: content.trim(),
          mediaItems: pendingMedia.map((m) => ({
            type: m.type,
            url: m.url,
            audit: m.audit,
          })),
          hideLocation,
          subscribersOnly,
        },
      });
      setContent('');
      setPendingMedia([]);
      setSubscribersOnly(false);
      setActiveTrigger(null);
      await onPublished();
      onToast(subscribersOnly ? 'Subscribers-only post published.' : 'Post published.');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post.', true);
    } finally {
      setPosting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create new post"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        background: 'rgba(10, 13, 18, 0.62)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '24px 12px',
        overflowY: 'auto',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 500,
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-modal)',
          overflow: 'hidden',
        }}
      >
        <div
          className="row-between"
          style={{
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close composer"
            onClick={onClose}
          >
            <X size={18} />
          </button>
          <strong style={{ fontSize: 15 }}>New Post</strong>
          <button
            id="btn-profile-publish-post"
            type="button"
            className="btn btn-primary btn-sm"
            style={{ borderRadius: 999, padding: '0 16px' }}
            disabled={posting || scanningMedia || (!content.trim() && pendingMedia.length === 0)}
            onClick={handleSubmit}
          >
            {posting ? 'Posting…' : 'Post'}
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 14 }}>
          <div className="row" style={{ alignItems: 'flex-start', gap: 11 }}>
            <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <textarea
                ref={textareaRef}
                id="input-profile-post-content"
                className="composer-textarea"
                rows={4}
                maxLength={500}
                autoFocus
                placeholder="What's happening? Use @username to tag or #hashtags…"
                value={content}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setContent(nextVal);
                  setActiveTrigger(detectTriggerToken(nextVal, e.target.selectionStart ?? nextVal.length));
                }}
                onClick={(e) => {
                  const el = e.currentTarget;
                  setActiveTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                }}
                onKeyUp={(e) => {
                  if (e.key === 'Escape') {
                    setActiveTrigger(null);
                    return;
                  }
                  const el = e.currentTarget;
                  setActiveTrigger(detectTriggerToken(el.value, el.selectionStart ?? el.value.length));
                }}
                onBlur={() => {
                  window.setTimeout(() => setActiveTrigger(null), 120);
                }}
              />

              <MentionHashtagSuggest
                trigger={activeTrigger}
                onSelect={(replacement, start, end) => {
                  const nextVal = content.slice(0, start) + replacement + content.slice(end);
                  const nextCaret = start + replacement.length;
                  setContent(nextVal.slice(0, 500));
                  setActiveTrigger(null);
                  window.requestAnimationFrame(() => {
                    const el = textareaRef.current;
                    if (el) {
                      el.focus();
                      el.setSelectionRange(nextCaret, nextCaret);
                    }
                  });
                }}
              />

              {scanningMedia && (
                <div className="authenticity-status scanning" style={{ marginTop: 8 }}>
                  <Loader2 size={14} />
                  <span>Scanning media with SynthID / AI authenticity detector…</span>
                </div>
              )}

              {pendingMedia.length > 0 && (
                <div className={`composer-media-strip ${pendingMedia.length === 1 ? 'single' : ''}`}>
                  {pendingMedia.map((item) => (
                    <div key={item.id} className="composer-media-item">
                      {item.type === 'image' ? (
                        <img src={item.url} alt="Attached photo" />
                      ) : (
                        <video src={item.url} controls playsInline preload="metadata" />
                      )}
                      <button
                        type="button"
                        className="composer-media-remove"
                        aria-label="Remove media"
                        onClick={() => setPendingMedia((prev) => prev.filter((x) => x.id !== item.id))}
                      >
                        <X size={14} />
                      </button>
                      <span className="composer-media-badge">
                        <CheckCircle2 size={11} /> Authentic
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${subscribersOnly ? 'btn-safe' : 'btn-secondary'}`}
                  style={{ height: 28, fontSize: 12, padding: '0 10px', borderRadius: 999 }}
                  onClick={() => setSubscribersOnly((v) => !v)}
                >
                  {subscribersOnly ? (
                    <>
                      <Lock size={12} /> Subscribers only
                    </>
                  ) : (
                    <>
                      <Globe size={12} /> Everyone can see
                    </>
                  )}
                </button>
                {subscribersOnly && (
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    Blurred for non-subscribers (₦{(user.subscription_price_ngn ?? 5000).toLocaleString('en-NG')}/mo)
                  </span>
                )}
              </div>

              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={handleSelectPhotos}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                multiple
                style={{ display: 'none' }}
                onChange={handleSelectVideos}
              />

              <div
                className="row"
                style={{
                  gap: 4,
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-hairline)',
                }}
              >
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  title="Add photo(s)"
                  disabled={scanningMedia || pendingMedia.length >= 4}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <ImageIcon size={17} />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  title="Add video(s)"
                  disabled={scanningMedia || pendingMedia.length >= 4}
                  onClick={() => videoInputRef.current?.click()}
                >
                  <Video size={17} />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{
                    fontSize: 12,
                    color: hideLocation ? 'var(--ink-muted)' : 'var(--safe-emerald)',
                    maxWidth: 180,
                    overflow: 'hidden',
                  }}
                  onClick={() => setHideLocation((v) => !v)}
                >
                  <MapPin size={12} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {hideLocation ? 'Hidden' : locationTag}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

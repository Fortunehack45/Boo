import { useRef, useState } from 'react';
import { CheckCircle2, Globe, Image as ImageIcon, Loader2, Lock, MapPin, Video, X } from 'lucide-react';
import { apiRequest, type FeedPost, type User } from '../api';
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
import { QuotedPostEmbed } from './QuotedPostEmbed';
import { XVideoPlayer } from './XVideoPlayer';

interface PendingMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  audit: MediaAudit;
}

interface ProfileComposeModalProps {
  user: User;
  open: boolean;
  quotedPost?: FeedPost | null;
  onClose: () => void;
  onPublished: () => Promise<void> | void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ProfileComposeModal({
  user,
  open,
  quotedPost = null,
  onClose,
  onPublished,
  onToast,
}: ProfileComposeModalProps) {
  const [content, setContent] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [mediaLayout, setMediaLayout] = useState<'grid' | 'carousel'>('grid');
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

    const remaining = 6 - pendingMedia.length;
    if (remaining <= 0) {
      onToast('You can attach up to 6 media items per post.', true);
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
      setPendingMedia((prev) => [...prev, ...accepted].slice(0, 6));
    }
    setScanningMedia(false);
  };

  const handleSelectVideos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = 6 - pendingMedia.length;
    if (remaining <= 0) {
      onToast('You can attach up to 6 media items per post.', true);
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
      setPendingMedia((prev) => [...prev, ...accepted].slice(0, 6));
    }
    setScanningMedia(false);
  };

  const resolvedQuoted = quotedPost
    ? quotedPost.post_type === 'REPOST' && quotedPost.original_post
      ? quotedPost.original_post
      : quotedPost
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!content.trim() && pendingMedia.length === 0 && !resolvedQuoted) || scanningMedia || posting) return;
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
          mediaLayout,
          quotedPostId: resolvedQuoted ? resolvedQuoted.id : null,
          hideLocation,
          subscribersOnly,
        },
      });
      setContent('');
      setPendingMedia([]);
      setMediaLayout('grid');
      setSubscribersOnly(false);
      setActiveTrigger(null);
      await onPublished();
      onToast(
        resolvedQuoted
          ? 'Quote post published.'
          : subscribersOnly
            ? 'Subscribers-only post published.'
            : 'Post published.'
      );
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
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 140,
        background: 'var(--bg-canvas)',
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: '100%',
          maxWidth: 580,
          height: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--bg-canvas)',
          paddingBottom: 'var(--safe-bottom, 0px)',
        }}
      >
        {/* Top Compose Bar */}
        <div
          className="row-between"
          style={{
            minHeight: 'calc(54px + var(--safe-top, 0px))',
            paddingTop: 'var(--safe-top, 0px)',
            paddingLeft: 14,
            paddingRight: 14,
            borderBottom: '1px solid var(--border-hairline)',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '0 6px', fontSize: 15, fontWeight: 500, color: 'var(--ink-primary)' }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            id="btn-profile-publish-post"
            type="submit"
            className="btn btn-primary btn-sm"
            style={{ borderRadius: 999, padding: '0 18px', height: 34, fontSize: 14, fontWeight: 600 }}
            disabled={posting || scanningMedia || (!content.trim() && pendingMedia.length === 0 && !resolvedQuoted)}
          >
            {posting ? 'Posting…' : 'Post'}
          </button>
        </div>

        {/* Scrollable Compose Area */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 16px 24px',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
            <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}>
              {/* X-style Audience Pill above text */}
              <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${subscribersOnly ? 'btn-safe' : 'btn-secondary'}`}
                  style={{
                    height: 26,
                    fontSize: 12,
                    fontWeight: 600,
                    padding: '0 10px',
                    borderRadius: 999,
                  }}
                  onClick={() => setSubscribersOnly((v) => !v)}
                >
                  {subscribersOnly ? (
                    <>
                      <Lock size={11} /> Subscribers only
                    </>
                  ) : (
                    <>
                      <Globe size={11} /> Everyone
                    </>
                  )}
                </button>
                {subscribersOnly && (
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    Blurred for non-subscribers · ₦{(user.subscription_price_ngn ?? 5000).toLocaleString('en-NG')}/mo
                  </span>
                )}
              </div>

              <textarea
                ref={(el) => {
                  textareaRef.current = el;
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = `${el.scrollHeight}px`;
                  }
                }}
                id="input-profile-post-content"
                className="composer-textarea"
                rows={1}
                maxLength={500}
                autoFocus
                placeholder="What's happening?"
                value={content}
                style={{
                  fontSize: 17,
                  lineHeight: 1.45,
                  minHeight: 30,
                  height: 'auto',
                  overflow: 'hidden',
                  resize: 'none',
                  width: '100%',
                  padding: 0,
                }}
                onChange={(e) => {
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  el.style.height = `${el.scrollHeight}px`;
                  const nextVal = el.value;
                  setContent(nextVal);
                  setActiveTrigger(detectTriggerToken(nextVal, el.selectionStart ?? nextVal.length));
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
                <div className="authenticity-status scanning" style={{ marginTop: 10 }}>
                  <Loader2 size={14} />
                  <span>Verifying media authenticity…</span>
                </div>
              )}

              {pendingMedia.length >= 2 && (
                <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                  <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Layout:</span>
                  {([
                    { id: 'grid', label: 'Grid' },
                    { id: 'carousel', label: 'Swipe' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${mediaLayout === opt.id ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ height: 24, fontSize: 11.5, padding: '0 9px', borderRadius: 999 }}
                      onClick={() => setMediaLayout(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {pendingMedia.length > 0 && (
                <div className={`composer-media-strip ${pendingMedia.length === 1 ? 'single' : ''}`} style={{ marginTop: 10 }}>
                  {pendingMedia.map((item) => (
                    <div key={item.id} className="composer-media-item">
                      {item.type === 'image' ? (
                        <img src={item.url} alt="Attached photo" />
                      ) : (
                        <div style={{ width: '100%', height: pendingMedia.length === 1 ? 240 : 160 }}>
                          <XVideoPlayer src={item.url} mode="inline" />
                        </div>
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

              {resolvedQuoted && (
                <QuotedPostEmbed quoted={resolvedQuoted} interactive={false} />
              )}
            </div>
          </div>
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

        {/* Pinned Bottom Toolbar (sits cleanly above mobile keyboard) */}
        <div
          className="row-between"
          style={{
            padding: '10px 14px calc(10px + env(safe-area-inset-bottom))',
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--bg-canvas)',
            flexShrink: 0,
          }}
        >
          <div className="row" style={{ gap: 4, minWidth: 0 }}>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              title="Add photo(s)"
              disabled={scanningMedia || pendingMedia.length >= 6}
              onClick={() => photoInputRef.current?.click()}
            >
              <ImageIcon size={19} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              title="Add video(s)"
              disabled={scanningMedia || pendingMedia.length >= 6}
              onClick={() => videoInputRef.current?.click()}
            >
              <Video size={19} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{
                fontSize: 12.5,
                color: hideLocation ? 'var(--ink-muted)' : 'var(--safe-emerald)',
                maxWidth: 180,
                overflow: 'hidden',
              }}
              onClick={() => setHideLocation((v) => !v)}
            >
              <MapPin size={13} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {hideLocation ? 'Location hidden' : locationTag}
              </span>
            </button>
          </div>
          <span
            className="muted tabular"
            style={{
              fontSize: 12,
              color: content.length >= 460 ? 'var(--warn-amber)' : 'var(--ink-muted)',
              flexShrink: 0,
            }}
          >
            {content.length}/500
          </span>
        </div>
      </form>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { AtSign, CheckCircle2, Globe, Image as ImageIcon, Loader2, Lock, MapPin, Users, Video, X } from 'lucide-react';
import { apiRequest, type FeedPost, type ProfileSummary, type User } from '../api';
import {
  analyzeAndPrepareImage,
  analyzeAndPrepareVideo,
  type MediaAudit,
} from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';
import {
  detectTriggerToken,
  MentionHashtagSuggest,
  type ActiveTrigger,
} from './MentionHashtagSuggest';
import { PostCard } from './PostCard';
import type { ReportTarget } from './ReportUserModal';
import type { SubscribeTarget } from './SubscribeModal';

interface HomeFeedProps {
  user: User;
  profiles: ProfileSummary[];
  refreshKey?: number;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onQuotePost?: (post: FeedPost) => void;
  onClickHashtag: (tag: string) => void;
  onRequestSubscribe?: (target: SubscribeTarget) => void;
  onReportUser?: (target: ReportTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

interface PendingMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  audit: MediaAudit;
}

export function HomeFeed({
  user,
  profiles,
  refreshKey = 0,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onQuotePost,
  onClickHashtag,
  onRequestSubscribe,
  onReportUser,
  onToast,
}: HomeFeedProps) {
  const [feedTab, setFeedTab] = useState<'for_you' | 'subscribers'>('for_you');
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);

  const [content, setContent] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [mediaLayout, setMediaLayout] = useState<'grid' | 'side-by-side' | 'carousel'>('grid');
  const [scanningMedia, setScanningMedia] = useState(false);
  const [collabUserId, setCollabUserId] = useState('');
  const [taggedUserIds, setTaggedUserIds] = useState<string[]>([]);
  const [showTagPicker, setShowTagPicker] = useState(false);
  const locationTag = user.precise_location || user.city;
  const [hideLocation, setHideLocation] = useState(user.show_location_on_posts === 0);
  const [subscribersOnly, setSubscribersOnly] = useState(false);
  const [showCollabSelect, setShowCollabSelect] = useState(false);
  const [posting, setPosting] = useState(false);
  const [activeTrigger, setActiveTrigger] = useState<ActiveTrigger | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHideLocation(user.show_location_on_posts === 0);
  }, [user.show_location_on_posts]);

  const loadFeed = async (tab = feedTab, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ posts: FeedPost[] }>(`/api/feed?tab=${tab}`);
      setPosts(res.posts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load feed.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed(feedTab, false);
  }, [feedTab]);

  useEffect(() => {
    if (refreshKey > 0) loadFeed(feedTab, true);
  }, [refreshKey]);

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

  const removeMedia = (id: string) => {
    setPendingMedia((prev) => prev.filter((item) => item.id !== id));
  };

  const toggleTaggedUser = (uid: string) => {
    setTaggedUserIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!content.trim() && pendingMedia.length === 0) || scanningMedia) return;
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
          collabUserId: showCollabSelect && collabUserId ? collabUserId : null,
          taggedUserIds,
          hideLocation,
          subscribersOnly,
        },
      });
      setContent('');
      setPendingMedia([]);
      setMediaLayout('grid');
      setCollabUserId('');
      setTaggedUserIds([]);
      setShowTagPicker(false);
      setShowCollabSelect(false);
      setSubscribersOnly(false);
      await loadFeed(feedTab, true);
      onToast(
        subscribersOnly
          ? 'Subscribers-only post published.'
          : collabUserId
            ? 'Collab post published.'
            : 'Post published.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post.', true);
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (postId: string) => {
    try {
      await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
      await loadFeed(feedTab, true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update like.', true);
    }
  };

  const handleRepost = async (postId: string) => {
    try {
      const res = await apiRequest<{ reposted: boolean }>(`/api/posts/${postId}/repost`, { method: 'POST' });
      await loadFeed(feedTab, true);
      onToast(res.reposted ? 'Reposted to your profile.' : 'Repost removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not repost.', true);
    }
  };

  const handleBookmark = async (postId: string) => {
    try {
      const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
      await loadFeed(feedTab, true);
      onToast(res.bookmarked ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update bookmark.', true);
    }
  };

  const collabOptions = [
    { value: '', label: 'Standard Post (No Collaborator)' },
    ...profiles.map((p) => ({
      value: p.id,
      label: p.display_alias,
      sublabel: `@${p.username} · ${p.city}`,
    })),
  ];

  return (
    <div>
      {/* Native Underline Tabs: For You | Subscribers */}
      <div className="underline-tabs" role="tablist" aria-label="Feed filter">
        <button
          id="tab-for-you"
          type="button"
          role="tab"
          aria-selected={feedTab === 'for_you'}
          className={`underline-tab ${feedTab === 'for_you' ? 'active' : ''}`}
          onClick={() => setFeedTab('for_you')}
        >
          For You
        </button>
        <button
          id="tab-subscribers"
          type="button"
          role="tab"
          aria-selected={feedTab === 'subscribers'}
          className={`underline-tab ${feedTab === 'subscribers' ? 'active' : ''}`}
          onClick={() => setFeedTab('subscribers')}
        >
          Subscribers
        </button>
      </div>

      {/* Edge-to-Edge Composer */}
      <form className="composer-box" onSubmit={handlePublish}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
          <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={40} onClick={() => onOpenProfile(user.username)} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <textarea
              ref={composerRef}
              id="input-post-content"
              className="composer-textarea"
              rows={2}
              maxLength={500}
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
                  const el = composerRef.current;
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

            {pendingMedia.length >= 2 && (
              <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Layout:</span>
                {([
                  { id: 'grid', label: 'Grid' },
                  { id: 'side-by-side', label: 'Side-by-side' },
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
                      onClick={() => removeMedia(item.id)}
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

            {showTagPicker && (
              <div className="card-subtle" style={{ margin: '8px 0', padding: 10 }}>
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>Tag people in this post</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowTagPicker(false)}>
                    Done
                  </button>
                </div>
                <div className="row-wrap" style={{ gap: 6 }}>
                  {profiles.map((p) => {
                    const selected = taggedUserIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`btn btn-sm ${selected ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ height: 28, fontSize: 12, padding: '0 10px' }}
                        onClick={() => toggleTaggedUser(p.id)}
                      >
                        @{p.username}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {taggedUserIds.length > 0 && !showTagPicker && (
              <div className="row-wrap muted" style={{ gap: 6, marginTop: 6, fontSize: 12 }}>
                <AtSign size={12} color="#1D9BF0" />
                <span>Tagged:</span>
                {taggedUserIds.map((uid) => {
                  const p = profiles.find((x) => x.id === uid);
                  if (!p) return null;
                  return (
                    <button
                      key={uid}
                      type="button"
                      className="badge"
                      style={{ cursor: 'pointer', border: 'none' }}
                      onClick={() => toggleTaggedUser(uid)}
                    >
                      @{p.username} ×
                    </button>
                  );
                })}
              </div>
            )}

            {showCollabSelect && (
              <div style={{ margin: '8px 0 10px' }}>
                <Dropdown
                  id="dd-collab-select"
                  value={collabUserId}
                  options={collabOptions}
                  onChange={setCollabUserId}
                  placeholder="Tag a verified collaborator…"
                />
              </div>
            )}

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

            {/* Audience Pill: Everyone vs Subscribers Only */}
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button
                id="btn-toggle-subscribers-only"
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

            <div className="row-between" style={{ marginTop: 8, paddingTop: 10, borderTop: '1px solid var(--border-hairline)', gap: 4 }}>
              <div className="row" style={{ gap: 2, minWidth: 0, overflow: 'hidden' }}>
                <button
                  id="btn-attach-post-photo"
                  type="button"
                  className="btn btn-ghost btn-icon"
                  title="Add photo(s) (up to 6)"
                  disabled={scanningMedia || pendingMedia.length >= 6}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <ImageIcon size={17} />
                </button>
                <button
                  id="btn-attach-post-video"
                  type="button"
                  className="btn btn-ghost btn-icon"
                  title="Add video(s) (up to 6)"
                  disabled={scanningMedia || pendingMedia.length >= 6}
                  onClick={() => videoInputRef.current?.click()}
                >
                  <Video size={17} />
                </button>
                <button
                  id="btn-toggle-tag"
                  type="button"
                  className={`btn btn-ghost btn-icon ${showTagPicker || taggedUserIds.length > 0 ? 'active' : ''}`}
                  style={showTagPicker || taggedUserIds.length > 0 ? { color: '#1D9BF0' } : undefined}
                  title="Tag users in this post"
                  onClick={() => setShowTagPicker((v) => !v)}
                >
                  <AtSign size={17} />
                </button>
                <button
                  id="btn-toggle-collab"
                  type="button"
                  className={`btn btn-sm ${showCollabSelect ? 'btn-safe' : 'btn-ghost'}`}
                  style={{ padding: '0 7px' }}
                  onClick={() => setShowCollabSelect((v) => !v)}
                >
                  <Users size={14} /> Collab
                </button>
                <button
                  id="btn-toggle-post-location"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{
                    fontSize: 12,
                    color: hideLocation ? 'var(--ink-muted)' : 'var(--safe-emerald)',
                    maxWidth: 110,
                    padding: '0 5px',
                    overflow: 'hidden',
                  }}
                  title="Toggle showing your detected location on this post"
                  onClick={() => setHideLocation((v) => !v)}
                >
                  <MapPin size={12} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {hideLocation ? 'Hidden' : locationTag}
                  </span>
                </button>
              </div>
              <button
                id="btn-publish-post"
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={posting || scanningMedia || (!content.trim() && pendingMedia.length === 0)}
              >
                {posting ? 'Posting…' : 'Post'}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Feed List */}
      {loading && posts.length === 0 ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          Loading {feedTab === 'for_you' ? 'For You' : 'Subscribers'}…
        </div>
      ) : posts.length === 0 ? (
        <div className="section-pad" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ fontWeight: 600 }}>No posts yet</div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>
            {feedTab === 'subscribers'
              ? 'Subscribe to verified members in Search to see their updates here.'
              : 'Share the first post with the community.'}
          </p>
        </div>
      ) : (
        posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            currentUserId={user.id}
            onOpenProfile={onOpenProfile}
            onOpenPost={onOpenPost}
            onSharePost={onSharePost}
            onClickHashtag={onClickHashtag}
            onLike={handleLike}
            onRepost={handleRepost}
            onQuotePost={onQuotePost}
            onBookmark={handleBookmark}
            onEdit={async (postId, payload) => {
              try {
                await apiRequest(`/api/posts/${postId}`, { method: 'PATCH', body: payload });
                await loadFeed(feedTab, true);
                onToast('Post updated.');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to edit post.', true);
              }
            }}
            onDelete={async (postId) => {
              try {
                await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
                await loadFeed(feedTab, true);
                onToast('Post deleted.');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to delete post.', true);
              }
            }}
            onReportUser={onReportUser}
            onRequestSubscribe={onRequestSubscribe}
          />
        ))
      )}
    </div>
  );
}

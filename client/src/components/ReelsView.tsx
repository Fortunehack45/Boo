import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Heart,
  MessageCircle,
  Play,
  Repeat2,
  Send,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
  Film,
} from 'lucide-react';
import { apiRequest, type SocialPost as Post, type PostComment, type User } from '../api';

interface ReelsViewProps {
  posts: Post[];
  currentUser: User;
  onLike: (postId: string) => void;
  onBookmark: (postId: string) => void;
  onRepost: (postId: string) => void;
  onOpenProfile: (userId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

function extractVideoUrl(post: Post): string | null {
  if (Array.isArray(post.media_items)) {
    const vid = post.media_items.find((m: { type: string; url: string }) => m.type === 'video' && m.url);
    if (vid) return vid.url;
  }
  if (post.media_url && /\.(mp4|webm|mov)(\?|$)/i.test(post.media_url)) {
    return post.media_url;
  }
  return null;
}

export function ReelsView({
  posts,
  currentUser,
  onLike,
  onBookmark,
  onRepost,
  onOpenProfile,
  onToast,
}: ReelsViewProps) {
  const videoPosts = posts.filter((p) => extractVideoUrl(p) !== null);
  const [muted, setMuted] = useState(true);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [activeCommentPost, setActiveCommentPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const video = entry.target as HTMLVideoElement;
          if (entry.isIntersecting) {
            video.play().catch(() => {});
          } else {
            video.pause();
          }
        }
      },
      { threshold: 0.65 }
    );

    for (const el of Object.values(videoRefs.current)) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [videoPosts.length]);

  async function openComments(post: Post) {
    setActiveCommentPost(post);
    setReplyTo(null);
    setCommentText('');
    setLoadingComments(true);
    try {
      const res = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${post.id}/comments`);
      setComments(res.comments || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load comments', true);
    } finally {
      setLoadingComments(false);
    }
  }

  async function handleSubmitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCommentPost || !commentText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/posts/${activeCommentPost.id}/comments`, {
        method: 'POST',
        body: {
          content: commentText.trim(),
          parentCommentId: replyTo?.id || null,
        },
      });
      setCommentText('');
      setReplyTo(null);
      const res = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${activeCommentPost.id}/comments`);
      setComments(res.comments || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post comment', true);
    } finally {
      setSubmitting(false);
    }
  }

  function togglePlay(postId: string) {
    const el = videoRefs.current[postId];
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setPausedMap((prev) => ({ ...prev, [postId]: false }));
    } else {
      el.pause();
      setPausedMap((prev) => ({ ...prev, [postId]: true }));
    }
  }

  if (videoPosts.length === 0) {
    return (
      <div
        style={{
          height: 'calc(100dvh - 120px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: 24,
          background: '#0a0a0c',
          color: '#fff',
          borderRadius: 16,
        }}
      >
        <Film size={44} strokeWidth={1.6} style={{ opacity: 0.7, marginBottom: 12 }} />
        <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>No Reels Yet</h3>
        <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.68)', maxWidth: 280 }}>
          Video posts from creators will appear here in a full-screen TikTok &amp; YouTube Shorts-style feed.
        </p>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', height: 'calc(100dvh - 116px)', background: '#000', borderRadius: 14, overflow: 'hidden' }}>
      {/* Vertical Snap-Scroll Feed */}
      <div
        style={{
          height: '100%',
          overflowY: 'scroll',
          scrollSnapType: 'y mandatory',
          scrollbarWidth: 'none',
        }}
      >
        {videoPosts.map((post) => {
          const videoUrl = extractVideoUrl(post)!;
          const isPaused = !!pausedMap[post.id];

          return (
            <div
              key={post.id}
              style={{
                position: 'relative',
                height: '100%',
                width: '100%',
                scrollSnapAlign: 'start',
                background: '#000',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onClick={() => togglePlay(post.id)}
            >
              <video
                ref={(el) => {
                  videoRefs.current[post.id] = el;
                }}
                src={videoUrl}
                loop
                playsInline
                muted={muted}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />

              {isPaused && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                    background: 'rgba(0,0,0,0.18)',
                  }}
                >
                  <div
                    style={{
                      width: 60,
                      height: 60,
                      borderRadius: '50%',
                      background: 'rgba(0,0,0,0.55)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fff',
                    }}
                  >
                    <Play size={28} fill="#fff" />
                  </div>
                </div>
              )}

              {/* Top-right Mute Toggle */}
              <button
                type="button"
                aria-label={muted ? 'Unmute' : 'Mute'}
                onClick={(e) => {
                  e.stopPropagation();
                  setMuted((m) => !m);
                }}
                style={{
                  position: 'absolute',
                  top: 14,
                  right: 14,
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(0,0,0,0.5)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>

              {/* Right-side TikTok / YouTube Shorts Action Rail */}
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  right: 12,
                  bottom: 84,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 18,
                  zIndex: 5,
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenProfile(post.author_id)}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    border: '2px solid #fff',
                    background: '#1f2937',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 15,
                    cursor: 'pointer',
                    overflow: 'hidden',
                  }}
                >
                  {post.author_alias?.slice(0, 2).toUpperCase() || 'BO'}
                </button>

                <button
                  type="button"
                  onClick={() => onLike(post.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: post.viewer_liked ? '#ff2d55' : '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                  }}
                >
                  <Heart size={28} fill={post.viewer_liked ? '#ff2d55' : 'none'} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#fff' }}>{post.likes_count || 0}</span>
                </button>

                <button
                  type="button"
                  onClick={() => openComments(post)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                  }}
                >
                  <MessageCircle size={28} />
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{post.comments_count || 0}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onRepost(post.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                  }}
                >
                  <Repeat2 size={26} />
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{post.reposts_count || 0}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onBookmark(post.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: post.viewer_bookmarked ? '#facc15' : '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                  }}
                >
                  <Bookmark size={26} fill={post.viewer_bookmarked ? '#facc15' : 'none'} />
                </button>
              </div>

              {/* Bottom-left Creator & Caption Overlay */}
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: 14,
                  right: 72,
                  bottom: 20,
                  color: '#fff',
                  textShadow: '0 1px 4px rgba(0,0,0,0.75)',
                  zIndex: 5,
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenProfile(post.author_id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 15,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: 0,
                    marginBottom: 6,
                    cursor: 'pointer',
                  }}
                >
                  @{post.author_username}
                  {post.author_kyc === 'VERIFIED' && <ShieldCheck size={15} color="#34d399" />}
                </button>
                {post.content && (
                  <p style={{ fontSize: 14, lineHeight: 1.35, margin: 0, maxHeight: 60, overflow: 'hidden' }}>
                    {post.content}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* TikTok / YouTube Shorts Bottom-Sheet Comment Drawer */}
      {activeCommentPost && (
        <div
          onClick={() => setActiveCommentPost(null)}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'flex-end',
            zIndex: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              height: '68%',
              background: '#141418',
              color: '#fff',
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid rgba(255,255,255,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                Comments ({comments.length})
              </span>
              <button
                type="button"
                onClick={() => setActiveCommentPost(null)}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {loadingComments ? (
                <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', textAlign: 'center', marginTop: 24 }}>
                  Loading comments...
                </p>
              ) : comments.length === 0 ? (
                <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', textAlign: 'center', marginTop: 24 }}>
                  No comments yet. Be the first to comment!
                </p>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      paddingLeft: c.parent_comment_id ? 20 : 0,
                      borderLeft: c.parent_comment_id ? '2px solid rgba(255,255,255,0.12)' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.85)' }}>
                        @{c.author_username}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyTo(c)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'rgba(255,255,255,0.6)',
                          fontSize: 11,
                          cursor: 'pointer',
                        }}
                      >
                        Reply
                      </button>
                    </div>
                    <p style={{ fontSize: 13.5, margin: 0, color: 'rgba(255,255,255,0.95)', lineHeight: 1.35 }}>
                      {c.content}
                    </p>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleSubmitComment}
              style={{
                padding: '10px 14px',
                borderTop: '1px solid rgba(255,255,255,0.1)',
                background: '#1c1c22',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {replyTo && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#9ca3af' }}>
                  <span>Replying to @{replyTo.author_username}</span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    style={{ background: 'none', border: 'none', color: '#9ca3af', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={`Comment as @${currentUser.username}...`}
                  style={{
                    flex: 1,
                    height: 38,
                    borderRadius: 999,
                    border: '1px solid rgba(255,255,255,0.15)',
                    background: '#101014',
                    color: '#fff',
                    padding: '0 14px',
                    fontSize: 13.5,
                  }}
                />
                <button
                  type="submit"
                  disabled={!commentText.trim() || submitting}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: '50%',
                    border: 'none',
                    background: '#10b981',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Send size={16} />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

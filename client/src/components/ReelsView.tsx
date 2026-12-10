import { getRegisteredAvatarShape } from '../avatarShapes';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BarChart2,
  Bookmark,
  CalendarClock,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Music,
  Pause,
  Play,
  Plus,
  Repeat2,
  Send,
  Share2,
  Smile,
  Video,
  Volume2,
  VolumeX,
  X,
  Film,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { EmojiPickerModal } from './EmojiPickerModal';
import { GifPickerModal } from './GifPickerModal';
import { PollCard } from './PollCard';
import { PostMediaGrid } from './PostMediaGrid';
import { RichDisplayName, RichPostText } from './RichPostText';
import { SchedulePostSheet } from './SchedulePostSheet';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import {
  apiRequest,
  formatRelativeTime,
  getAccountAccessToken,
  getPublicOrigin,
  getSavedAccounts,
  refreshAccountAccessToken,
  type FeedPost,
  type PostComment,
  type PostMediaItem,
  type RepeatRule,
  type SavedAccount,
  type User,
} from '../api';
import { analyzeAndPrepareImage, analyzeAndPrepareVideo } from '../utils/mediaAuthenticity';
import type { SubscribeTarget } from './SubscribeModal';
import { VideoStudioModal, type MusicTrack, type VideoStudioResult } from './VideoStudioModal';
const ProfileComposeModal = lazy(() => import('./ProfileComposeModal').then((m) => ({ default: m.ProfileComposeModal })));

interface ReelsViewProps {
  currentUser: User;
  onOpenProfile: (userId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onRequestSubscribe: (target: SubscribeTarget) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

interface ReelAudioInfo {
  key: string;
  isOriginal: boolean;
  title: string;
  artist: string;
  label: string;
  artworkUrl?: string;
  authorId: string;
  authorUsername: string;
}

function parseReelAudio(post: FeedPost): ReelAudioInfo {
  const raw = String(post.content || '');
  const match = raw.match(/♪\s*([^\n—–-]+?)(?:\s*[—–-]\s*([^\n#]+))?(?:\n|$)/);
  if (match && match[1]?.trim()) {
    const title = match[1].trim();
    const artist = (match[2] || '').trim() || `@${post.author_username}`;
    return {
      key: `track:${title.toLowerCase()}::${artist.toLowerCase()}`,
      isOriginal: false,
      title,
      artist,
      label: `${title} — ${artist}`,
      artworkUrl: '',
      authorId: post.author_id,
      authorUsername: post.author_username,
    };
  }
  return {
    key: `orig:${post.author_id}`,
    isOriginal: true,
    title: 'Original audio',
    artist: `@${post.author_username}`,
    label: `Original audio — @${post.author_username}`,
    artworkUrl: post.author_avatar || '',
    authorId: post.author_id,
    authorUsername: post.author_username,
  };
}

function stripMusicLine(content: string): string {
  return String(content || '')
    .replace(/(?:^|\n)♪\s*[^\n]+/g, '')
    .trim();
}

function extractVideoUrl(post: FeedPost): string | null {
  if (Array.isArray(post.media_items)) {
    const vid = post.media_items.find((m: { type: string; url: string }) => m.type === 'video' && m.url);
    if (vid) return vid.url;
  }
  if (post.media_url && /\.(mp4|webm|mov)(\?|$)/i.test(post.media_url)) {
    return post.media_url;
  }
  return null;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function ReelsView({
  currentUser,
  onOpenProfile,
  onSharePost,
  onRequestSubscribe: _onRequestSubscribe,
  onToast,
}: ReelsViewProps) {
  const [feedMode, setFeedMode] = useState<'for_you' | 'subscribers'>('for_you');
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(false);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [readyMap, setReadyMap] = useState<Record<string, boolean>>({});
  const [activeCommentPost, setActiveCommentPost] = useState<FeedPost | null>(null);
  const [activeAudio, setActiveAudio] = useState<ReelAudioInfo | null>(null);
  const [resolvedAudioTrack, setResolvedAudioTrack] = useState<MusicTrack | null>(null);
  const [studioInitialTrack, setStudioInitialTrack] = useState<MusicTrack | null>(null);
  const [savedAudioKeys, setSavedAudioKeys] = useState<Record<string, boolean>>({});
  const [followedAuthors, setFollowedAuthors] = useState<Record<string, boolean>>({});
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [savedAccounts] = useState<SavedAccount[]>(() => getSavedAccounts());
  const [replyAsAccountId, setReplyAsAccountId] = useState<string>(currentUser.id);
  const [commentAccountMenuOpen, setCommentAccountMenuOpen] = useState(false);
  const [commentMedia, setCommentMedia] = useState<PostMediaItem[]>([]);
  const [scanningCommentMedia, setScanningCommentMedia] = useState(false);
  const [showCommentGifPicker, setShowCommentGifPicker] = useState(false);
  const [showCommentEmojiPicker, setShowCommentEmojiPicker] = useState(false);
  const [showCommentPollBuilder, setShowCommentPollBuilder] = useState(false);
  const [commentPollOptions, setCommentPollOptions] = useState<string[]>(['', '']);
  const [commentPollDuration, setCommentPollDuration] = useState<number>(24);
  const [showCommentScheduleSheet, setShowCommentScheduleSheet] = useState(false);
  const [commentScheduledFor, setCommentScheduledFor] = useState<string | null>(null);
  const [commentRepeatRule, setCommentRepeatRule] = useState<RepeatRule>('once');
  const commentImageInputRef = useRef<HTMLInputElement | null>(null);
  const commentVideoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!activeAudio || activeAudio.isOriginal) {
      setResolvedAudioTrack(null);
      return;
    }
    let cancelled = false;
    apiRequest<{ tracks: MusicTrack[] }>(
      `/api/music/search?q=${encodeURIComponent(`${activeAudio.title} ${activeAudio.artist}`)}`
    )
      .then((res) => {
        if (!cancelled && res.tracks?.length) {
          setResolvedAudioTrack(res.tracks[0]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeAudio]);
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [expandedReplies, setExpandedReplies] = useState<Record<string, boolean>>({});
  const [studioOpen, setStudioOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [studioResult, setStudioResult] = useState<VideoStudioResult | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiRequest<{ posts: FeedPost[] }>(`/api/reels?tab=${feedMode}`)
      .then((res) => {
        if (!cancelled) {
          setPosts((res.posts || []).filter((p) => extractVideoUrl(p) !== null));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onToast(err instanceof Error ? err.message : 'Failed to load reels', true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [feedMode, reloadNonce]);

  const [trackArtworkByKey, setTrackArtworkByKey] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const missing: Array<{ key: string; query: string }> = [];
    const seen = new Set<string>();
    for (const p of posts) {
      const info = parseReelAudio(p);
      if (!info.isOriginal && !info.artworkUrl && !trackArtworkByKey[info.key] && !seen.has(info.key)) {
        seen.add(info.key);
        missing.push({ key: info.key, query: `${info.title} ${info.artist}`.trim() });
      }
    }
    if (!missing.length) return;

    (async () => {
      for (const item of missing.slice(0, 12)) {
        if (cancelled) return;
        try {
          const res = await apiRequest<{ tracks?: MusicTrack[] }>(
            `/api/music/search?q=${encodeURIComponent(item.query)}`
          );
          const art = res.tracks?.[0]?.artworkUrl;
          if (!cancelled && art) {
            setTrackArtworkByKey((prev) => (prev[item.key] ? prev : { ...prev, [item.key]: art }));
          }
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [posts]);

  const soundAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);

  const stopSoundPreview = () => {
    if (soundAudioRef.current) {
      soundAudioRef.current.pause();
      soundAudioRef.current.currentTime = 0;
      soundAudioRef.current = null;
    }
    setIsSoundPlaying(false);
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
  };

  useEffect(() => {
    if (!activeAudio) {
      stopSoundPreview();
    }
    return () => {
      stopSoundPreview();
    };
  }, [activeAudio]);

  const toggleSoundPlayback = (src: string, title: string, artist: string, artworkUrl: string) => {
    if (!src) {
      onToast('Audio preview is still loading...', true);
      return;
    }
    // Pause any playing reel videos behind the Sound Page
    for (const el of Object.values(videoRefs.current)) {
      if (el && !el.paused) el.pause();
    }

    if (soundAudioRef.current && soundAudioRef.current.src === src) {
      if (soundAudioRef.current.paused) {
        soundAudioRef.current.play().then(() => {
          setIsSoundPlaying(true);
          if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
        }).catch(() => {});
      } else {
        soundAudioRef.current.pause();
        setIsSoundPlaying(false);
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      }
      return;
    }

    stopSoundPreview();
    const audio = new Audio(src);
    audio.crossOrigin = 'anonymous';
    audio.onended = () => {
      setIsSoundPlaying(false);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    };
    audio.onpause = () => {
      setIsSoundPlaying(false);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    };
    audio.onplay = () => {
      setIsSoundPlaying(true);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    };
    soundAudioRef.current = audio;

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: title || 'Boo Sound',
          artist: artist || 'Boo',
          album: 'Boo Sound',
          artwork: artworkUrl
            ? [{ src: artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
            : [{ src: `${getPublicOrigin()}/favicon-192.png`, sizes: '192x192', type: 'image/png' }],
        });
        navigator.mediaSession.setActionHandler('play', () => {
          audio.play().catch(() => {});
        });
        navigator.mediaSession.setActionHandler('pause', () => {
          audio.pause();
        });
        navigator.mediaSession.setActionHandler('stop', () => {
          stopSoundPreview();
        });
      } catch {
        // Ignore MediaSession errors on unsupported WebViews
      }
    }

    audio.play().catch(() => {
      onToast('Could not play audio preview.', true);
    });
  };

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
  }, [posts.length]);

  async function handleLike(postId: string) {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const nextLiked = !target.liked_by_me;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, liked_by_me: nextLiked, likes_count: Math.max(0, (p.likes_count || 0) + (nextLiked ? 1 : -1)) }
          : p
      )
    );
    try {
      await apiRequest<{ liked: boolean }>(`/api/posts/${postId}/like`, { method: 'POST' });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, liked_by_me: !nextLiked, likes_count: Math.max(0, (p.likes_count || 0) + (nextLiked ? -1 : 1)) }
            : p
        )
      );
      onToast(err instanceof Error ? err.message : 'Failed to like', true);
    }
  }

  async function handleBookmark(postId: string) {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const nextSaved = !target.bookmarked_by_me;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              bookmarked_by_me: nextSaved,
              bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (nextSaved ? 1 : -1)),
            }
          : p
      )
    );
    onToast(nextSaved ? 'Saved to Bookmarks' : 'Removed from Bookmarks');
    try {
      await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                bookmarked_by_me: !nextSaved,
                bookmarks_count: Math.max(0, (p.bookmarks_count || 0) + (nextSaved ? -1 : 1)),
              }
            : p
        )
      );
      onToast(err instanceof Error ? err.message : 'Failed to bookmark', true);
    }
  }

  async function handleRepost(postId: string) {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const nextReposted = !target.reposted_by_me;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              reposted_by_me: nextReposted,
              reposts_count: Math.max(0, (p.reposts_count || 0) + (nextReposted ? 1 : -1)),
            }
          : p
      )
    );
    try {
      await apiRequest<{ reposted: boolean }>(`/api/posts/${postId}/repost`, { method: 'POST' });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                reposted_by_me: !nextReposted,
                reposts_count: Math.max(0, (p.reposts_count || 0) + (nextReposted ? -1 : 1)),
              }
            : p
        )
      );
      onToast(err instanceof Error ? err.message : 'Failed to repost', true);
    }
  }

  async function openComments(post: FeedPost) {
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

  async function handlePickCommentImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    const remaining = 4 - commentMedia.length;
    if (remaining <= 0) return;
    setScanningCommentMedia(true);
    try {
      const accepted: PostMediaItem[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const prepared = await analyzeAndPrepareImage(file, { requireFace: false });
        if (!prepared.ok || !prepared.dataUrl) {
          onToast(prepared.error || 'Unable to attach image.', true);
          continue;
        }
        accepted.push({ type: 'image', url: prepared.dataUrl });
      }
      if (accepted.length > 0) {
        setCommentMedia((prev) => [...prev, ...accepted].slice(0, 4));
      }
    } finally {
      setScanningCommentMedia(false);
    }
  }

  async function handlePickCommentVideo(files: FileList | null) {
    if (!files || files.length === 0) return;
    const remaining = 4 - commentMedia.length;
    if (remaining <= 0) return;
    setScanningCommentMedia(true);
    try {
      const accepted: PostMediaItem[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const prepared = await analyzeAndPrepareVideo(file);
        if (!prepared.ok || !prepared.dataUrl) {
          onToast(prepared.error || 'Unable to attach video.', true);
          continue;
        }
        accepted.push({ type: 'video', url: prepared.dataUrl });
      }
      if (accepted.length > 0) {
        setCommentMedia((prev) => [...prev, ...accepted].slice(0, 4));
      }
    } finally {
      setScanningCommentMedia(false);
    }
  }

  async function handleSubmitComment(e?: React.FormEvent) {
    e?.preventDefault();
    const cleanPollOpts = showCommentPollBuilder
      ? commentPollOptions.map((o) => o.trim()).filter(Boolean)
      : [];
    const hasValidPoll = showCommentPollBuilder && cleanPollOpts.length >= 2;
    if (!activeCommentPost || (!commentText.trim() && commentMedia.length === 0 && !hasValidPoll) || submitting || scanningCommentMedia) return;
    setSubmitting(true);
    try {
      const targetUrl = commentScheduledFor
        ? '/api/drafts'
        : `/api/posts/${activeCommentPost.id}/comments`;
      const payload = commentScheduledFor
        ? {
            status: 'SCHEDULED',
            content: commentText.trim(),
            mediaItems: commentMedia,
            poll: hasValidPoll
              ? { options: cleanPollOpts, durationHours: commentPollDuration }
              : null,
            replyToPostId: activeCommentPost.id,
            replyToUsername: activeCommentPost.author_username || null,
            scheduledFor: commentScheduledFor,
            repeatRule: commentRepeatRule,
          }
        : {
            content: commentText.trim(),
            parentCommentId: replyTo?.id || null,
            mediaItems: commentMedia,
            ...(hasValidPoll
              ? {
                  poll: {
                    options: cleanPollOpts.map((label) => ({ label })),
                    durationHours: commentPollDuration,
                  },
                }
              : {}),
          };

      const selectedAcct = savedAccounts.find((a) => a.id === replyAsAccountId) || null;
      if (selectedAcct && selectedAcct.id !== currentUser.id) {
        let acctToken = await getAccountAccessToken(selectedAcct.id);
        if (!acctToken) acctToken = await refreshAccountAccessToken(selectedAcct.id);
        if (!acctToken) throw new Error(`Session expired for @${selectedAcct.username}`);
        const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
        const resp = await fetch(`${apiBase}${targetUrl}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${acctToken}`,
          },
          body: JSON.stringify(payload),
        });
        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Failed to post comment');
        }
      } else {
        await apiRequest(targetUrl, {
          method: 'POST',
          body: payload,
        });
      }

      const wasScheduled = Boolean(commentScheduledFor);
      setCommentText('');
      setCommentMedia([]);
      setShowCommentGifPicker(false);
      setShowCommentEmojiPicker(false);
      setShowCommentPollBuilder(false);
      setCommentPollOptions(['', '']);
      setCommentPollDuration(24);
      setCommentScheduledFor(null);
      setCommentRepeatRule('once');
      setCommentAccountMenuOpen(false);
      const parentId = replyTo?.id || null;
      setReplyTo(null);
      if (wasScheduled) {
        onToast('Reply scheduled');
      } else {
        if (parentId) {
          setExpandedReplies((prev) => ({ ...prev, [parentId]: true }));
        }
        const res = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${activeCommentPost.id}/comments`);
        setComments(res.comments || []);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === activeCommentPost.id ? { ...p, comments_count: (p.comments_count || 0) + 1 } : p
          )
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post comment', true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLikeComment(commentId: string) {
    try {
      const res = await apiRequest<{ liked: boolean }>(`/api/comments/${commentId}/like`, { method: 'POST' });
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                liked_by_me: res.liked,
                likes_count: Math.max(0, (c.likes_count || 0) + (res.liked ? 1 : -1)),
              }
            : c
        )
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to like comment', true);
    }
  }

  async function handleBookmarkComment(commentId: string) {
    try {
      const res = await apiRequest<{ bookmarked: boolean }>(`/api/comments/${commentId}/bookmark`, { method: 'POST' });
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                bookmarked_by_me: res.bookmarked,
                bookmarks_count: Math.max(0, (c.bookmarks_count || 0) + (res.bookmarked ? 1 : -1)),
              }
            : c
        )
      );
      onToast(res.bookmarked ? 'Comment bookmarked' : 'Bookmark removed');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to bookmark comment', true);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!activeCommentPost) return;
    try {
      await apiRequest(`/api/comments/${commentId}`, { method: 'DELETE' });
      const res = await apiRequest<{ comments: PostComment[] }>(`/api/posts/${activeCommentPost.id}/comments`);
      setComments(res.comments || []);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === activeCommentPost.id
            ? { ...p, comments_count: (res.comments || []).length }
            : p
        )
      );
      onToast('Comment deleted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete comment', true);
    }
  }

  function startReplyTo(comment: PostComment) {
    setReplyTo(comment);
    setTimeout(() => commentInputRef.current?.focus(), 30);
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

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 'calc(58px + var(--safe-bottom, 0px))',
        background: '#050608',
        zIndex: 46,
        overflow: 'hidden',
      }}
    >
      {/* Floating Instagram-style Top Overlay (Boo style) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingTop: 'calc(var(--safe-top, 10px) + 8px)',
          paddingLeft: 16,
          paddingRight: 16,
          paddingBottom: 24,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background:
            'linear-gradient(to bottom, rgba(5,6,8,0.52) 0%, rgba(5,6,8,0.34) 32%, rgba(5,6,8,0.16) 62%, rgba(5,6,8,0.04) 84%, rgba(5,6,8,0) 100%)',
          zIndex: 12,
          pointerEvents: 'none',
        }}
      >
        <button
          type="button"
          aria-label="Create reel"
          onClick={() => setStudioOpen(true)}
          style={{
            pointerEvents: 'auto',
            width: 36,
            height: 36,
            borderRadius: '50%',
            border: 'none',
            background: 'rgba(0,0,0,0.45)',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Plus size={20} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 18, pointerEvents: 'auto' }}>
          <button
            type="button"
            onClick={() => setFeedMode('for_you')}
            style={{
              background: 'none',
              border: 'none',
              color: feedMode === 'for_you' ? '#ffffff' : 'rgba(255,255,255,0.6)',
              fontSize: 17,
              fontWeight: feedMode === 'for_you' ? 800 : 600,
              cursor: 'pointer',
              textShadow: '0 1px 4px rgba(0,0,0,0.7)',
              borderBottom: feedMode === 'for_you' ? '2px solid #10b981' : '2px solid transparent',
              paddingBottom: 3,
            }}
          >
            Reels
          </button>
          <button
            type="button"
            onClick={() => setFeedMode('subscribers')}
            style={{
              background: 'none',
              border: 'none',
              color: feedMode === 'subscribers' ? '#ffffff' : 'rgba(255,255,255,0.6)',
              fontSize: 17,
              fontWeight: feedMode === 'subscribers' ? 800 : 600,
              cursor: 'pointer',
              textShadow: '0 1px 4px rgba(0,0,0,0.7)',
              borderBottom: feedMode === 'subscribers' ? '2px solid #10b981' : '2px solid transparent',
              paddingBottom: 3,
            }}
          >
            Following
          </button>
        </div>

        <button
          type="button"
          aria-label={muted ? 'Unmute' : 'Mute'}
          onClick={() => setMuted((m) => !m)}
          style={{
            pointerEvents: 'auto',
            width: 36,
            height: 36,
            borderRadius: '50%',
            border: 'none',
            background: 'rgba(0,0,0,0.45)',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      </div>

      {loading ? (
        <div
          className="boo-skeleton-dark"
          style={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div className="x-vid-loading-spinner" />
        </div>
      ) : posts.length === 0 ? (
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: 28,
            color: '#fff',
          }}
        >
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: '50%',
              background: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 14,
            }}
          >
            <Film size={32} color="#10b981" strokeWidth={1.8} />
          </div>
          <h3 style={{ fontSize: 19, fontWeight: 700, marginBottom: 6 }}>No Reels Yet</h3>
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.68)', maxWidth: 270, lineHeight: 1.45 }}>
            {feedMode === 'subscribers'
              ? 'Video posts from creators you subscribe to will appear here.'
              : 'Video posts from Boo creators will appear here in full-screen Reels.'}
          </p>
        </div>
      ) : (
        <div
          style={{
            height: '100%',
            overflowY: 'scroll',
            scrollSnapType: 'y mandatory',
            scrollbarWidth: 'none',
          }}
        >
          {posts.map((post) => {
            const videoUrl = extractVideoUrl(post)!;
            const isPaused = !!pausedMap[post.id];
            const isReady = !!readyMap[post.id];
            const isSelf = post.author_id === currentUser.id;

            return (
              <div
                key={post.id}
                style={{
                  position: 'relative',
                  height: '100%',
                  width: '100%',
                  scrollSnapAlign: 'start',
                  background: '#050608',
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
                  poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
                  loop
                  playsInline
                  muted={muted}
                  onLoadedData={() => setReadyMap((prev) => (prev[post.id] ? prev : { ...prev, [post.id]: true }))}
                  onCanPlay={() => setReadyMap((prev) => (prev[post.id] ? prev : { ...prev, [post.id]: true }))}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />

                {!isReady && (
                  <div
                    className="boo-skeleton-dark"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'none',
                      zIndex: 2,
                    }}
                  >
                    <div className="x-vid-loading-spinner" />
                  </div>
                )}

                {isPaused && isReady && (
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
                        width: 64,
                        height: 64,
                        borderRadius: '50%',
                        background: 'rgba(0,0,0,0.55)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fff',
                      }}
                    >
                      <Play size={30} fill="#fff" />
                    </div>
                  </div>
                )}

                {/* Bottom Gradient Scrim */}
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: 220,
                    background: 'linear-gradient(to top, rgba(0,0,0,0.82), rgba(0,0,0,0))',
                    pointerEvents: 'none',
                  }}
                />

                {/* Right-side Instagram/TikTok Action Rail (shifted up above audio disc) */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    right: 12,
                    bottom: 76,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 15,
                    zIndex: 6,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleLike(post.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: post.liked_by_me ? '#10B981' : '#fff',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      cursor: 'pointer',
                    }}
                  >
                    <Heart size={27} fill={post.liked_by_me ? '#10B981' : 'none'} />
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#fff' }}>
                      {formatCompactCount(post.likes_count || 0)}
                    </span>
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
                    <MessageCircle size={27} />
                    <span style={{ fontSize: 12, fontWeight: 600 }}>
                      {formatCompactCount(post.comments_count || 0)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRepost(post.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: post.reposted_by_me ? '#10b981' : '#fff',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      cursor: 'pointer',
                    }}
                  >
                    <Repeat2 size={25} />
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#fff' }}>
                      {formatCompactCount(post.reposts_count || 0)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSharePost(post)}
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
                    <Share2 size={24} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleBookmark(post.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: post.bookmarked_by_me ? '#facc15' : '#fff',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      cursor: 'pointer',
                    }}
                  >
                    <Bookmark size={25} fill={post.bookmarked_by_me ? '#facc15' : 'none'} />
                  </button>
                </div>

                {/* Bottom-right Audio Disc */}
                {(() => {
                  const audioInfo = parseReelAudio(post);
                  const discArt = trackArtworkByKey[audioInfo.key] || audioInfo.artworkUrl;
                  return (
                    <button
                      type="button"
                      aria-label={audioInfo.label}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveAudio(audioInfo);
                      }}
                      style={{
                        position: 'absolute',
                        right: 12,
                        bottom: 18,
                        width: 40,
                        height: 40,
                        borderRadius: '50%',
                        border: '2px solid rgba(255,255,255,0.6)',
                        background: '#11141a',
                        padding: 0,
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        zIndex: 6,
                      }}
                    >
                      {discArt ? (
                        <img
                          src={discArt}
                          alt={audioInfo.title}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <Music size={18} color="#10b981" />
                      )}
                    </button>
                  );
                })()}

                {/* Bottom-left Creator, Subscribe Pill, Caption & Audio Row */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    left: 14,
                    right: 76,
                    bottom: 18,
                    color: '#fff',
                    zIndex: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <button
                      type="button"
                      onClick={() => onOpenProfile(post.author_id)}
                      style={{
                        padding: 0,
                        borderRadius: getRegisteredAvatarShape(post.author_avatar) === 'square' ? '22%' : '50%',
                        border: '2px solid #10b981',
                        background: 'transparent',
                        cursor: 'pointer',
                        flexShrink: 0,
                        display: 'inline-flex',
                        overflow: 'hidden',
                      }}
                    >
                      <Avatar name={post.author_alias || post.author_username} avatarUrl={post.author_avatar} size={36} />
                    </button>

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
                        gap: 4,
                        padding: 0,
                        cursor: 'pointer',
                        textShadow: '0 1px 4px rgba(0,0,0,0.75)',
                      }}
                    >
                      @{post.author_username}
                      {(post.author_kyc === 'VERIFIED' || post.author_org_verified) && (
                        <VerifiedBadge size={15} isOrg={Boolean(post.author_org_verified)} />
                      )}
                      {post.author_affiliated_org && (
                        <AffiliateBadge org={post.author_affiliated_org} size={14} />
                      )}
                    </button>

                    {!isSelf && (() => {
                      const isFollowing =
                        post.author_id in followedAuthors
                          ? Boolean(followedAuthors[post.author_id])
                          : Boolean(post.author_is_following);
                      const followsMe = Boolean(post.author_follows_me);
                      return (
                        <button
                          type="button"
                          onClick={async () => {
                            const nextVal = !isFollowing;
                            setFollowedAuthors((prev) => ({ ...prev, [post.author_id]: nextVal }));
                            try {
                              const res = await apiRequest<{ following: boolean }>(
                                `/api/users/${post.author_id}/follow`,
                                { method: 'POST' }
                              );
                              setFollowedAuthors((prev) => ({ ...prev, [post.author_id]: res.following }));
                              onToast(res.following ? `Following @${post.author_username}` : `Unfollowed @${post.author_username}`);
                            } catch (err) {
                              setFollowedAuthors((prev) => ({ ...prev, [post.author_id]: isFollowing }));
                              onToast(err instanceof Error ? err.message : 'Failed to follow', true);
                            }
                          }}
                          style={{
                            padding: '5px 14px',
                            borderRadius: 999,
                            border: isFollowing ? '1px solid #334155' : 'none',
                            background: isFollowing ? '#1e242e' : '#10b981',
                            color: isFollowing ? '#ffffff' : '#04120c',
                            fontSize: 12,
                            fontWeight: 800,
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                          }}
                        >
                          {isFollowing ? 'Following' : followsMe ? 'Follow back' : 'Follow'}
                        </button>
                      );
                    })()}
                  </div>

                  {post.content && (() => {
                    const cleanCaption = stripMusicLine(post.content);
                    if (!cleanCaption) return null;
                    const isLong = cleanCaption.length > 75 || cleanCaption.includes('\n');
                    const isExpanded = Boolean(expandedCaptions[post.id]);
                    return (
                      <div
                        style={{
                          margin: '0 0 8px',
                          ...(isExpanded
                            ? {
                                background: 'rgba(5,6,8,0.74)',
                                padding: '8px 10px',
                                borderRadius: 10,
                                maxHeight: '36vh',
                                overflowY: 'auto',
                              }
                            : {}),
                        }}
                      >
                        <p
                          style={{
                            fontSize: 14,
                            lineHeight: 1.4,
                            margin: 0,
                            textShadow: '0 1px 4px rgba(0,0,0,0.85)',
                            whiteSpace: 'pre-wrap',
                            ...(isLong && !isExpanded
                              ? {
                                  display: '-webkit-box',
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                }
                              : {}),
                          }}
                        >
                          <RichPostText text={cleanCaption} onOpenProfile={onOpenProfile} emojiSize={18} />
                        </p>
                        {isLong && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCaptions((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                            }
                            style={{
                              marginTop: 2,
                              padding: 0,
                              border: 'none',
                              background: 'none',
                              color: '#10b981',
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {isExpanded ? 'less' : '...more'}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {(() => {
                    const audioInfo = parseReelAudio(post);
                    return (
                      <button
                        type="button"
                        onClick={() => setActiveAudio(audioInfo)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          maxWidth: '100%',
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          color: '#fff',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                          textShadow: '0 1px 4px rgba(0,0,0,0.85)',
                        }}
                      >
                        <Music size={13} color="#10b981" style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {audioInfo.label}
                        </span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Boo Sound Page (TikTok-style audio page in Boo style + Spotify redirect) */}
      {activeAudio && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 30,
            background: '#050608',
            color: '#ffffff',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Top Bar */}
          <div
            style={{
              padding: 'calc(var(--safe-top, 10px) + 10px) 14px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              borderBottom: '1px solid rgba(255,255,255,0.08)',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              aria-label="Back to reels"
              onClick={() => setActiveAudio(null)}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: 'none',
                background: 'rgba(255,255,255,0.08)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <span style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {activeAudio.isOriginal ? 'Original audio' : activeAudio.title}
            </span>
            <button
              type="button"
              aria-label="Share sound"
              onClick={() => {
                const url = `${getPublicOrigin()}/?tab=reels`;
                if (navigator.share) {
                  navigator.share({ title: activeAudio.label, url }).catch(() => {});
                } else {
                  navigator.clipboard?.writeText(url).catch(() => {});
                  onToast('Sound link copied.');
                }
              }}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: 'none',
                background: 'rgba(255,255,255,0.08)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Share2 size={16} />
            </button>
          </div>

          {/* Sound Info + Actions + Reels Grid */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '18px 16px 90px' }}>
            {(() => {
              const matchingReels = posts.filter((p) => parseReelAudio(p).key === activeAudio.key);
              const isSaved = Boolean(savedAudioKeys[activeAudio.key]);
              const spotifyUrl = `https://open.spotify.com/search/${encodeURIComponent(`${activeAudio.title} ${activeAudio.artist}`)}`;
              return (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
                    {(() => {
                      const coverArt = resolvedAudioTrack?.artworkUrl || activeAudio.artworkUrl;
                      const previewSrc =
                        resolvedAudioTrack?.previewUrl ||
                        (activeAudio.isOriginal && matchingReels[0] ? extractVideoUrl(matchingReels[0]) || '' : '');
                      return (
                        <button
                          type="button"
                          aria-label={isSoundPlaying ? 'Pause sound' : 'Play sound'}
                          onClick={() => toggleSoundPlayback(previewSrc, activeAudio.title, activeAudio.artist, coverArt || '')}
                          style={{
                            position: 'relative',
                            width: 76,
                            height: 76,
                            borderRadius: 16,
                            overflow: 'hidden',
                            background: '#11141a',
                            border: isSoundPlaying ? '2px solid #10b981' : '1px solid rgba(255,255,255,0.12)',
                            padding: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            cursor: 'pointer',
                          }}
                        >
                          {coverArt ? (
                            <img src={coverArt} alt={activeAudio.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <Music size={28} color="#10b981" />
                          )}
                          <span
                            style={{
                              position: 'absolute',
                              inset: 0,
                              background: isSoundPlaying ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.32)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <span
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: '50%',
                                background: 'rgba(16, 185, 129, 0.92)',
                                color: '#04120c',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
                              }}
                            >
                              {isSoundPlaying ? <Pause size={15} fill="#04120c" /> : <Play size={15} fill="#04120c" style={{ marginLeft: 2 }} />}
                            </span>
                          </span>
                        </button>
                      );
                    })()}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25 }}>
                        {activeAudio.title}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeAudio.isOriginal) {
                            setActiveAudio(null);
                            onOpenProfile(activeAudio.authorId);
                          }
                        }}
                        style={{
                          marginTop: 4,
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          color: activeAudio.isOriginal ? '#10b981' : 'rgba(255,255,255,0.72)',
                          fontSize: 13.5,
                          fontWeight: 600,
                          cursor: activeAudio.isOriginal ? 'pointer' : 'default',
                        }}
                      >
                        {activeAudio.artist}
                      </button>
                      <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.55)', marginTop: 4 }}>
                        {matchingReels.length} {matchingReels.length === 1 ? 'reel' : 'reels'} on Boo
                      </div>
                    </div>
                  </div>

                  {/* Spotify + Save Buttons */}
                  <div style={{ display: 'grid', gridTemplateColumns: activeAudio.isOriginal ? '1fr' : '1fr 1fr', gap: 10, marginBottom: 20 }}>
                    {!activeAudio.isOriginal && (
                      <a
                        href={spotifyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          height: 40,
                          borderRadius: 12,
                          background: '#11141a',
                          border: '1px solid rgba(255,255,255,0.12)',
                          color: '#fff',
                          fontSize: 13.5,
                          fontWeight: 700,
                          textDecoration: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 7,
                        }}
                      >
                        <ExternalLink size={15} color="#1DB954" />
                        <span>Open in Spotify</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSavedAudioKeys((prev) => ({ ...prev, [activeAudio.key]: !prev[activeAudio.key] }));
                        onToast(isSaved ? 'Removed from saved sounds.' : 'Sound saved.');
                      }}
                      style={{
                        height: 40,
                        borderRadius: 12,
                        background: isSaved ? 'rgba(16,185,129,0.16)' : '#11141a',
                        border: isSaved ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.12)',
                        color: isSaved ? '#10b981' : '#fff',
                        fontSize: 13.5,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        cursor: 'pointer',
                      }}
                    >
                      <Bookmark size={15} fill={isSaved ? '#10b981' : 'none'} />
                      <span>{isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                  </div>

                  {/* 3-Column Reels Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 3 }}>
                    {matchingReels.map((rp) => {
                      const vUrl = extractVideoUrl(rp);
                      return (
                        <button
                          key={rp.id}
                          type="button"
                          onClick={() => {
                            setActiveAudio(null);
                            const el = videoRefs.current[rp.id];
                            if (el) el.scrollIntoView({ behavior: 'smooth' });
                          }}
                          style={{
                            position: 'relative',
                            aspectRatio: '9 / 14',
                            background: '#11141a',
                            border: 'none',
                            padding: 0,
                            overflow: 'hidden',
                            cursor: 'pointer',
                          }}
                        >
                          {vUrl && (
                            <video
                              src={vUrl}
                              muted
                              playsInline
                              preload="metadata"
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          )}
                          <span
                            style={{
                              position: 'absolute',
                              left: 6,
                              bottom: 6,
                              fontSize: 11,
                              fontWeight: 700,
                              color: '#fff',
                              textShadow: '0 1px 4px rgba(0,0,0,0.9)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                          >
                            <Play size={10} fill="#fff" /> {formatCompactCount(rp.views_count || 0)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>

          {/* Bottom Use Sound CTA */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              padding: '12px 16px calc(16px + var(--safe-bottom, 0px))',
              background: 'linear-gradient(to top, #050608 65%, transparent)',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (!activeAudio.isOriginal) {
                  setStudioInitialTrack(
                    resolvedAudioTrack || {
                      id: activeAudio.key,
                      title: activeAudio.title,
                      artist: activeAudio.artist,
                      artworkUrl: '',
                      previewUrl: '',
                      durationSec: 30,
                    }
                  );
                } else {
                  setStudioInitialTrack(null);
                }
                setActiveAudio(null);
                setStudioOpen(true);
              }}
              style={{
                height: 44,
                padding: '0 28px',
                borderRadius: 999,
                border: 'none',
                background: '#10b981',
                color: '#04120c',
                fontSize: 14.5,
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <Music size={16} />
              <span>Use sound</span>
            </button>
          </div>
        </div>
      )}

      {/* Native Theme-Aware Bottom-Sheet Comment Drawer */}
      {activeCommentPost && createPortal((() => {
        const selectedCommentAcct = savedAccounts.find((a) => a.id === replyAsAccountId) || null;
        const activeCommentAuthorAlias = selectedCommentAcct?.display_alias || currentUser.display_alias;
        const activeCommentAuthorUsername = selectedCommentAcct?.username || currentUser.username;
        const activeCommentAuthorAvatar = selectedCommentAcct ? selectedCommentAcct.avatar_url : currentUser.avatar_url;
        const cleanPollOpts = showCommentPollBuilder
          ? commentPollOptions.map((o) => o.trim()).filter(Boolean)
          : [];
        const hasValidPoll = showCommentPollBuilder && cleanPollOpts.length >= 2;
        const canSubmitComment = Boolean(commentText.trim() || commentMedia.length > 0 || hasValidPoll) && !submitting && !scanningCommentMedia;

        return (
          <div
            onClick={() => {
              setCommentAccountMenuOpen(false);
              setActiveCommentPost(null);
            }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0, 0, 0, 0.5)',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
              padding: 0,
              zIndex: 1200,
              animation: 'fadeBackdrop 140ms ease-out',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 580,
                height: '74dvh',
                background: 'var(--bg-canvas)',
                color: 'var(--ink-primary)',
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                borderBottomLeftRadius: 0,
                borderBottomRightRadius: 0,
                boxShadow: '0 -8px 32px rgba(0, 0, 0, 0.22)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                overscrollBehavior: 'contain',
                animation: 'sheetSlideUp 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform, opacity',
              }}
            >
              {/* Native Drag Handle + Header */}
              <div
                style={{
                  padding: '8px 16px 10px',
                  borderBottom: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: 36,
                    height: 4,
                    borderRadius: 999,
                    background: 'var(--border-strong)',
                  }}
                />
                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ width: 28 }} />
                  <span style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--ink-primary)' }}>
                    {comments.length > 0 ? `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}` : 'Comments'}
                  </span>
                  <button
                    type="button"
                    aria-label="Close comments"
                    onClick={() => {
                      setCommentAccountMenuOpen(false);
                      setActiveCommentPost(null);
                    }}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background: 'var(--bg-subtle)',
                      border: 'none',
                      color: 'var(--ink-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Scrollable Comment List */}
              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  padding: '12px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                {loadingComments ? (
                  <p style={{ fontSize: 13, color: 'var(--ink-muted)', textAlign: 'center', marginTop: 28 }}>
                    Loading comments...
                  </p>
                ) : comments.length === 0 ? (
                  <p style={{ fontSize: 13.5, color: 'var(--ink-muted)', textAlign: 'center', marginTop: 28 }}>
                    No comments yet. Start the conversation!
                  </p>
                ) : (() => {
                  const byParent = new Map<string | null, PostComment[]>();
                  for (const c of comments) {
                    const key = c.parent_comment_id || null;
                    const arr = byParent.get(key) || [];
                    arr.push(c);
                    byParent.set(key, arr);
                  }

                  const renderNode = (c: PostComment, depth: number) => {
                    const children = byParent.get(c.id) || [];
                    const isExpanded = !!expandedReplies[c.id];
                    const isMine = c.author_id === currentUser.id;
                    const indent = Math.min(depth, 3) * 18;

                    return (
                      <div
                        key={c.id}
                        style={{
                          marginLeft: indent,
                          paddingLeft: depth > 0 ? 10 : 0,
                          borderLeft: depth > 0 ? '2px solid var(--border-hairline)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCommentPost(null);
                              onOpenProfile(c.author_id);
                            }}
                            style={{
                              padding: 0,
                              borderRadius: getRegisteredAvatarShape(c.author_avatar) === 'square' ? '22%' : '50%',
                              border: 'none',
                              background: 'transparent',
                              flexShrink: 0,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              overflow: 'hidden',
                            }}
                          >
                            <Avatar
                              name={c.author_alias || c.author_username || 'Boo'}
                              avatarUrl={c.author_avatar}
                              size={depth > 0 ? 26 : 32}
                            />
                          </button>

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveCommentPost(null);
                                  onOpenProfile(c.author_id);
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  color: 'var(--ink-primary)',
                                  fontSize: 13,
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  cursor: 'pointer',
                                }}
                              >
                                <RichDisplayName name={c.author_alias || `@${c.author_username}`} emojiSize={13} />
                                {(c.author_kyc === 'VERIFIED' || c.author_org_verified) && (
                                  <VerifiedBadge size={12} isOrg={Boolean(c.author_org_verified)} />
                                )}
                                {c.author_affiliated_org && (
                                  <AffiliateBadge org={c.author_affiliated_org} size={12} />
                                )}
                              </button>
                              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                                {formatRelativeTime(c.created_at)}
                              </span>
                            </div>

                            {c.content && (
                              <p style={{ fontSize: 14, margin: 0, color: 'var(--ink-primary)', lineHeight: 1.4 }}>
                                <RichPostText text={c.content} onOpenProfile={onOpenProfile} emojiSize={17} />
                              </p>
                            )}

                            {c.media_items && c.media_items.length > 0 && (
                              <div style={{ marginTop: 6 }}>
                                <PostMediaGrid items={c.media_items} />
                              </div>
                            )}

                            {c.poll && (
                              <div style={{ marginTop: 6 }}>
                                <PollCard
                                  postId={c.id}
                                  poll={c.poll}
                                  voteUrl={`/api/comments/${encodeURIComponent(c.id)}/vote`}
                                />
                              </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 6 }}>
                              <button
                                type="button"
                                onClick={() => startReplyTo(c)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  color: 'var(--ink-secondary)',
                                  fontSize: 12,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                Reply
                              </button>

                              <button
                                type="button"
                                onClick={() => handleBookmarkComment(c.id)}
                                aria-label="Bookmark comment"
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  color: c.bookmarked_by_me ? '#eab308' : 'var(--ink-muted)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  cursor: 'pointer',
                                }}
                              >
                                <Bookmark size={13} fill={c.bookmarked_by_me ? '#eab308' : 'none'} />
                              </button>

                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(c.id)}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    padding: 0,
                                    color: 'var(--ink-secondary)',
                                    fontSize: 12,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Right-side Like heart + count */}
                          <button
                            type="button"
                            onClick={() => handleLikeComment(c.id)}
                            aria-label="Like comment"
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: '2px 4px',
                              color: c.liked_by_me ? 'var(--safe-emerald)' : 'var(--ink-muted)',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: 2,
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            <Heart size={15} fill={c.liked_by_me ? 'var(--safe-emerald)' : 'none'} />
                            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                              {formatCompactCount(c.likes_count || 0)}
                            </span>
                          </button>
                        </div>

                        {children.length > 0 && (
                          <div style={{ marginTop: 8 }}>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedReplies((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                              }
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: '2px 0 6px 42px',
                                color: 'var(--ink-secondary)',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              {isExpanded
                                ? 'Hide replies'
                                : `View ${children.length} ${children.length === 1 ? 'reply' : 'replies'}`}
                            </button>
                            {isExpanded && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                {children.map((child) => renderNode(child, depth + 1))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  };

                  return (byParent.get(null) || []).map((root) => renderNode(root, 0));
                })()}
              </div>

              {/* Theme-Aware Native Bottom Composer */}
              <div
                style={{
                  padding: '10px 14px calc(10px + var(--safe-bottom, 0px))',
                  borderTop: '1px solid var(--border-hairline)',
                  background: 'var(--bg-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  flexShrink: 0,
                }}
              >
                {replyTo && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--ink-secondary)' }}>
                    <span>
                      Replying to <strong style={{ color: 'var(--safe-emerald)' }}>@{replyTo.author_username}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      style={{ background: 'none', border: 'none', color: 'var(--ink-secondary)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {commentScheduledFor && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => setShowCommentScheduleSheet(true)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 10px',
                        borderRadius: 999,
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--safe-emerald-bg)',
                        color: 'var(--safe-emerald)',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <CalendarClock size={13} />
                      <span>
                        Scheduled for{' '}
                        {new Date(commentScheduledFor).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Clear schedule"
                      onClick={() => {
                        setCommentScheduledFor(null);
                        setCommentRepeatRule('once');
                      }}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        border: 'none',
                        background: 'var(--bg-subtle)',
                        color: 'var(--ink-secondary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}

                {showCommentPollBuilder && (
                  <div
                    style={{
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      borderRadius: 14,
                      padding: '10px 12px',
                    }}
                  >
                    <div className="row-between" style={{ marginBottom: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                        Comment Poll
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCommentPollBuilder(false);
                          setCommentPollOptions(['', '']);
                          setCommentPollDuration(24);
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--ink-secondary)',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Remove
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {commentPollOptions.map((opt, idx) => (
                        <div key={`reel-poll-opt-${idx}`} className="row" style={{ gap: 6 }}>
                          <input
                            type="text"
                            maxLength={80}
                            placeholder={`Choice ${idx + 1}`}
                            value={opt}
                            onChange={(e) => {
                              const next = [...commentPollOptions];
                              next[idx] = e.target.value;
                              setCommentPollOptions(next);
                            }}
                            style={{
                              flex: 1,
                              height: 34,
                              borderRadius: 10,
                              border: '1px solid var(--border-hairline)',
                              background: 'var(--bg-canvas)',
                              color: 'var(--ink-primary)',
                              padding: '0 10px',
                              fontSize: 13.5,
                              outline: 'none',
                            }}
                          />
                          {commentPollOptions.length > 2 && (
                            <button
                              type="button"
                              aria-label={`Remove choice ${idx + 1}`}
                              onClick={() => setCommentPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: '50%',
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--ink-secondary)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="row-between" style={{ marginTop: 8 }}>
                      {commentPollOptions.length < 4 ? (
                        <button
                          type="button"
                          onClick={() => setCommentPollOptions((prev) => [...prev, ''])}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--safe-emerald)',
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          <Plus size={14} />
                          <span>Add choice</span>
                        </button>
                      ) : (
                        <span />
                      )}
                      <select
                        aria-label="Poll duration"
                        value={commentPollDuration}
                        onChange={(e) => setCommentPollDuration(Number(e.target.value))}
                        style={{
                          height: 28,
                          borderRadius: 8,
                          border: '1px solid var(--border-hairline)',
                          background: 'var(--bg-canvas)',
                          color: 'var(--ink-primary)',
                          fontSize: 12,
                          padding: '0 8px',
                        }}
                      >
                        <option value={1}>1 hour</option>
                        <option value={6}>6 hours</option>
                        <option value={24}>1 day</option>
                        <option value={72}>3 days</option>
                        <option value={168}>7 days</option>
                      </select>
                    </div>
                  </div>
                )}

                {commentMedia.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
                    {commentMedia.map((m, idx) => (
                      <div
                        key={`reel-c-m-${idx}`}
                        style={{
                          position: 'relative',
                          width: 58,
                          height: 58,
                          borderRadius: 10,
                          overflow: 'hidden',
                          border: '1px solid var(--border-hairline)',
                          flexShrink: 0,
                        }}
                      >
                        {m.type === 'video' ? (
                          <video src={m.url} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <img src={m.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        )}
                        <button
                          type="button"
                          aria-label="Remove attachment"
                          onClick={() => setCommentMedia((prev) => prev.filter((_, i) => i !== idx))}
                          style={{
                            position: 'absolute',
                            top: 2,
                            right: 2,
                            width: 18,
                            height: 18,
                            borderRadius: '50%',
                            border: 'none',
                            background: 'rgba(0,0,0,0.7)',
                            color: '#fff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tonal Input Pill + Tappable Avatar Account Switcher */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <button
                      type="button"
                      aria-label="Switch comment account"
                      title={savedAccounts.length > 1 ? `Commenting as @${activeCommentAuthorUsername} · Tap to switch` : undefined}
                      onClick={() => {
                        if (savedAccounts.length > 1) setCommentAccountMenuOpen((v) => !v);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        display: 'inline-flex',
                        cursor: savedAccounts.length > 1 ? 'pointer' : 'default',
                      }}
                    >
                      <Avatar name={activeCommentAuthorAlias} avatarUrl={activeCommentAuthorAvatar} size={32} />
                    </button>
                    {commentAccountMenuOpen && savedAccounts.length > 1 && (
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 'calc(100% + 8px)',
                          left: 0,
                          zIndex: 60,
                          minWidth: 210,
                          borderRadius: 14,
                          background: 'var(--bg-canvas)',
                          border: '1px solid var(--border-strong, var(--border-hairline))',
                          boxShadow: 'var(--shadow-popover)',
                          padding: 6,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                        }}
                      >
                        {savedAccounts.map((acct) => {
                          const isSel = acct.id === replyAsAccountId;
                          return (
                            <button
                              key={acct.id}
                              type="button"
                              onClick={() => {
                                setReplyAsAccountId(acct.id);
                                setCommentAccountMenuOpen(false);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                padding: '7px 9px',
                                borderRadius: 10,
                                border: 'none',
                                background: isSel ? 'var(--safe-emerald-bg)' : 'transparent',
                                color: 'var(--ink-primary)',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <Avatar name={acct.display_alias} avatarUrl={acct.avatar_url} size={24} />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 700, color: 'var(--ink-primary)' }}>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{acct.display_alias}</span>
                                  {(acct.kyc_status === 'VERIFIED' || acct.org_verified) && (
                                    <VerifiedBadge size={12} isOrg={Boolean(acct.org_verified)} />
                                  )}
                                  {acct.affiliated_org && (
                                    <AffiliateBadge org={acct.affiliated_org} size={12} />
                                  )}
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>@{acct.username}</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <textarea
                    ref={commentInputRef}
                    rows={1}
                    name="boo-reel-comment"
                    autoComplete="off"
                    autoCorrect="on"
                    spellCheck
                    data-form-type="other"
                    data-lpignore="true"
                    enterKeyHint="send"
                    value={commentText}
                    onChange={(e) => {
                      const el = e.currentTarget;
                      el.style.height = 'auto';
                      el.style.height = `${Math.min(96, Math.max(38, el.scrollHeight))}px`;
                      setCommentText(el.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSubmitComment();
                      }
                    }}
                    placeholder={replyTo ? `Reply to @${replyTo.author_username}...` : 'Add a comment...'}
                    style={{
                      flex: 1,
                      minHeight: 38,
                      maxHeight: 96,
                      borderRadius: 20,
                      border: 'none',
                      outline: 'none',
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                      padding: '9px 14px',
                      fontSize: 14,
                      lineHeight: 1.35,
                      resize: 'none',
                      fontFamily: 'inherit',
                      overflowY: 'auto',
                    }}
                  />

                  <button
                    type="button"
                    aria-label={commentScheduledFor ? 'Schedule comment' : 'Post comment'}
                    disabled={!canSubmitComment}
                    onClick={() => void handleSubmitComment()}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      border: 'none',
                      background: canSubmitComment ? 'var(--safe-emerald)' : 'var(--bg-subtle)',
                      color: canSubmitComment ? '#fff' : 'var(--ink-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: canSubmitComment ? 'pointer' : 'default',
                      flexShrink: 0,
                      transition: 'background-color 140ms ease, transform 110ms ease',
                    }}
                  >
                    <Send size={16} />
                  </button>
                </div>

                {/* Clean, Evenly Spaced Action Toolbar */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingLeft: 40,
                    paddingRight: 4,
                    maxWidth: 280,
                    gap: 4,
                  }}
                >
                  <button
                    type="button"
                    aria-label="Attach photo"
                    disabled={scanningCommentMedia || commentMedia.length >= 4}
                    onClick={() => commentImageInputRef.current?.click()}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      opacity: commentMedia.length >= 4 ? 0.4 : 1,
                    }}
                  >
                    <ImageIcon size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Attach video"
                    disabled={scanningCommentMedia || commentMedia.length >= 4}
                    onClick={() => commentVideoInputRef.current?.click()}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      opacity: commentMedia.length >= 4 ? 0.4 : 1,
                    }}
                  >
                    <Video size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Add GIF"
                    disabled={commentMedia.length >= 4}
                    onClick={() => setShowCommentGifPicker(true)}
                    style={{
                      height: 24,
                      padding: '0 8px',
                      borderRadius: 6,
                      border: 'none',
                      background: showCommentGifPicker ? 'var(--safe-emerald)' : 'var(--bg-subtle)',
                      color: showCommentGifPicker ? '#fff' : 'var(--safe-emerald)',
                      fontSize: 10.5,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      opacity: commentMedia.length >= 4 ? 0.4 : 1,
                    }}
                  >
                    GIF
                  </button>
                  <button
                    type="button"
                    aria-label="Insert emoji"
                    onClick={() => setShowCommentEmojiPicker(true)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Smile size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Add poll"
                    onClick={() => setShowCommentPollBuilder((v) => !v)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      border: 'none',
                      background: showCommentPollBuilder ? 'var(--safe-emerald)' : 'transparent',
                      color: showCommentPollBuilder ? '#fff' : 'var(--safe-emerald)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <BarChart2 size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Schedule comment"
                    onClick={() => setShowCommentScheduleSheet(true)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      border: 'none',
                      background: commentScheduledFor ? 'var(--safe-emerald)' : 'transparent',
                      color: commentScheduledFor ? '#fff' : 'var(--safe-emerald)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <CalendarClock size={18} />
                  </button>
                </div>

                <input
                  ref={commentImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handlePickCommentImages(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={commentVideoInputRef}
                  type="file"
                  accept="video/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handlePickCommentVideo(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <GifPickerModal
              open={showCommentGifPicker}
              zIndex={2300}
              onClose={() => setShowCommentGifPicker(false)}
              onSelect={(choice) => {
                if (commentMedia.length < 4) {
                  setCommentMedia((prev) => [...prev, { type: choice.type, url: choice.url }].slice(0, 4));
                }
                setShowCommentGifPicker(false);
              }}
              onToast={(msg) => onToast(msg, true)}
            />
            <EmojiPickerModal
              open={showCommentEmojiPicker}
              zIndex={2300}
              currentUserId={replyAsAccountId || currentUser.id}
              onClose={() => setShowCommentEmojiPicker(false)}
              onSelect={(token) => setCommentText((prev) => `${prev}${token}`)}
              onToast={(msg) => onToast(msg, true)}
            />
            {showCommentScheduleSheet && (
              <SchedulePostSheet
                zIndex={2300}
                initialScheduledFor={commentScheduledFor}
                initialRepeatRule={commentRepeatRule}
                onConfirm={({ scheduledFor, repeatRule }) => {
                  setCommentScheduledFor(scheduledFor);
                  setCommentRepeatRule(repeatRule);
                  setShowCommentScheduleSheet(false);
                }}
                onClear={() => {
                  setCommentScheduledFor(null);
                  setCommentRepeatRule('once');
                  setShowCommentScheduleSheet(false);
                }}
                onClose={() => setShowCommentScheduleSheet(false)}
              />
            )}
          </div>
        );
      })(), document.body)}

      <VideoStudioModal
        open={studioOpen}
        initialMusicTrack={studioInitialTrack}
        onClose={() => {
          setStudioOpen(false);
          setStudioInitialTrack(null);
        }}
        onSwitchToPost={() => {
          setStudioOpen(false);
          setStudioInitialTrack(null);
          setStudioResult(null);
          setComposeOpen(true);
        }}
        onComplete={(result) => {
          setStudioOpen(false);
          setStudioInitialTrack(null);
          setStudioResult(result);
          setComposeOpen(true);
        }}
        onToast={onToast}
      />

      {composeOpen && (
        <Suspense fallback={null}>
          <ProfileComposeModal
            user={currentUser}
            open={composeOpen}
            initialVideoFile={studioResult?.file || null}
            initialSoundCredit={
              studioResult?.musicTrack
                ? `${studioResult.musicTrack.title} — ${studioResult.musicTrack.artist}`
                : null
            }
            onClose={() => {
              setComposeOpen(false);
              setStudioResult(null);
            }}
            onPublished={() => {
              setStudioResult(null);
              setReloadNonce((n) => n + 1);
            }}
            onToast={onToast}
          />
        </Suspense>
      )}
    </div>
  );
}

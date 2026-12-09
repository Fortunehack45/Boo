import { useEffect, useRef, useState } from 'react';
import { BarChart2, CalendarClock, CheckCircle2, Clapperboard, EyeOff, Globe, Image as ImageIcon, Loader2, Lock, MapPin, Plus, Scissors, Smile, Sparkles, Users, Video, X } from 'lucide-react';
import { apiRequest, type CommunitySummary, type FeedPost, type PostComment, type PostDraft, type RepeatRule, type User } from '../api';
import {
  analyzeAndPrepareImage,
  analyzeAndPrepareVideo,
  type MediaAudit,
} from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';
import { EmojiPickerModal } from './EmojiPickerModal';
import { GifPickerModal } from './GifPickerModal';
import {
  detectTriggerToken,
  MentionHashtagSuggest,
  type ActiveTrigger,
} from './MentionHashtagSuggest';
import { QuotedPostEmbed } from './QuotedPostEmbed';
import { XVideoPlayer } from './XVideoPlayer';
import { VideoStudioModal, type MusicTrack, type VideoStudioResult } from './VideoStudioModal';
import { RichEmojiComposer, type RichEmojiComposerHandle } from './RichEmojiComposer';
import { CashtagInlineCard, extractFirstCashtag } from './CashtagInlineCard';
import { LinkPreviewCard } from './LinkPreviewCard';
import { formatScheduleSummary, SchedulePostSheet } from './SchedulePostSheet';
import {
  ContentDisclosuresSheet,
  MediaSensitivitySheet,
  ReplyPolicySheet,
  getReplyPolicyLabel,
  type MediaSensitivityFlag,
  type ReplyPolicy,
} from './PostControlsSheets';

const UNFINISHED_DRAFT_KEY = 'boo_unfinished_draft_v1';

interface PendingMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  isGif?: boolean;
  audit?: MediaAudit;
  sourceFile?: File;
  musicTrack?: MusicTrack | null;
  durationSec?: number;
}

interface ProfileComposeModalProps {
  user: User;
  open: boolean;
  quotedPost?: FeedPost | null;
  quotedComment?: PostComment | null;
  defaultCommunity?: CommunitySummary | null;
  initialVideoFile?: File | null;
  initialSoundCredit?: string | null;
  initialMention?: string | null;
  initialDraft?: PostDraft | null;
  initialChartSymbol?: string | null;
  onOpenDrafts?: () => void;
  onClose: () => void;
  onPublished: () => Promise<void> | void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ProfileComposeModal({
  user,
  open,
  quotedPost = null,
  quotedComment = null,
  defaultCommunity = null,
  initialVideoFile = null,
  initialSoundCredit = null,
  initialMention = null,
  initialDraft = null,
  initialChartSymbol = null,
  onOpenDrafts,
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
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingMediaItem, setEditingMediaItem] = useState<PendingMediaItem | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [targetCommunity, setTargetCommunity] = useState<CommunitySummary | null>(defaultCommunity);
  const [pollOpen, setPollOpen] = useState(false);
  const [threadPosts, setThreadPosts] = useState<Array<{ id: string; text: string }>>([]);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [repeatRule, setRepeatRule] = useState<RepeatRule>('once');
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [dismissedLinkPreview, setDismissedLinkPreview] = useState(false);
  const [chartMode, setChartMode] = useState<'compact' | 'chart'>('compact');
  const [dismissedChartTicker, setDismissedChartTicker] = useState<string | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabQuery, setCollabQuery] = useState('');
  const [collabSearching, setCollabSearching] = useState(false);
  const [collabResults, setCollabResults] = useState<Array<{ id: string; username: string; display_alias: string; avatar_url?: string }>>([]);
  const [selectedCollabs, setSelectedCollabs] = useState<Array<{ id: string; username: string; display_alias: string; avatar_url?: string }>>([]);

  useEffect(() => {
    if (!collabOpen) return;
    const q = collabQuery.trim().replace(/^@/, '');
    if (!q) {
      setCollabResults([]);
      return;
    }
    let cancelled = false;
    setCollabSearching(true);
    const t = window.setTimeout(() => {
      apiRequest<{ users: Array<{ id: string; username: string; display_alias: string; avatar_url?: string }> }>(
        `/api/search?q=${encodeURIComponent(q)}`
      )
        .then((res) => {
          if (cancelled) return;
          setCollabResults(
            (res.users || []).filter(
              (u) => u.id !== user.id && !selectedCollabs.some((sc) => sc.id === u.id)
            )
          );
        })
        .catch(() => {
          if (!cancelled) setCollabResults([]);
        })
        .finally(() => {
          if (!cancelled) setCollabSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [collabOpen, collabQuery, user.id, selectedCollabs]);

  useEffect(() => {
    if (open) {
      setTargetCommunity(defaultCommunity || null);
      if (initialChartSymbol) {
        const clean = initialChartSymbol.replace(/^\$/, '').toUpperCase();
        setContent(`$${clean} `);
        setChartMode('chart');
        setDismissedChartTicker(null);
      } else {
        setChartMode('compact');
        setDismissedChartTicker(null);
      }
    }
  }, [open, defaultCommunity, initialChartSymbol]);

  // Hydrate composer when opening a saved draft or scheduled post
  useEffect(() => {
    if (!open || !initialDraft) return;
    setDraftId(initialDraft.id);
    setContent(initialDraft.content || '');
    setThreadPosts(
      (initialDraft.thread_items || []).map((item, idx) => ({
        id: `tp_draft_${idx}_${Date.now()}`,
        text: typeof item === 'string' ? item : String(item?.content || ''),
      }))
    );
    setPendingMedia(
      (initialDraft.media_items || []).map((m, idx) => ({
        id: `m_draft_${idx}_${Date.now()}`,
        type: m.type === 'video' ? 'video' : 'image',
        url: m.url,
      }))
    );
    setMediaLayout(initialDraft.media_layout === 'carousel' ? 'carousel' : 'grid');
    setSubscribersOnly(Boolean(initialDraft.subscribers_only));
    setScheduledFor(initialDraft.scheduled_for || null);
    setRepeatRule(initialDraft.repeat_rule || 'once');
  }, [open, initialDraft]);

  // Auto-save unfinished draft snapshot if user leaves/backgrounds app so 5-min reminder fires
  useEffect(() => {
    if (!open) return;
    const onVisChange = () => {
      if (document.visibilityState === 'hidden' && content.trim()) {
        try {
          localStorage.setItem(
            UNFINISHED_DRAFT_KEY,
            JSON.stringify({
              userId: user.id,
              draftId,
              content: content.trim(),
              threadPosts: threadPosts.map((tp) => tp.text).filter(Boolean),
              savedAt: Date.now(),
              reminded: false,
            })
          );
        } catch {
          // ignore quota errors
        }
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, [open, content, threadPosts, draftId, user.id]);
  const [pollOptions, setPollOptions] = useState<Array<{ label: string; imageUrl: string }>>([
    { label: '', imageUrl: '' },
    { label: '', imageUrl: '' },
  ]);
  const [pollDurationHours, setPollDurationHours] = useState(24);
  const [replyPolicy, setReplyPolicy] = useState<ReplyPolicy>('everyone');
  const [replyPolicyOpen, setReplyPolicyOpen] = useState(false);
  const [paidPartnership, setPaidPartnership] = useState(false);
  const [madeWithAi, setMadeWithAi] = useState(false);
  const [disclosuresOpen, setDisclosuresOpen] = useState(false);
  const [mediaSensitivity, setMediaSensitivity] = useState<MediaSensitivityFlag[]>([]);
  const [sensitivityOpen, setSensitivityOpen] = useState(false);
  const pollImgTargetIdxRef = useRef(0);
  const pollImgInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (pendingMedia.some((m) => m.audit?.isAiGenerated)) {
      setMadeWithAi(true);
    }
  }, [pendingMedia]);

  const richComposerRef = useRef<RichEmojiComposerHandle | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const handledInitialFileRef = useRef<File | null>(null);

  useEffect(() => {
    if (!open || !initialVideoFile || handledInitialFileRef.current === initialVideoFile) return;
    handledInitialFileRef.current = initialVideoFile;
    let cancelled = false;
    setScanningMedia(true);
    analyzeAndPrepareVideo(initialVideoFile, 75 * 1024 * 1024)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Video blocked by SynthID/AI detector.', true);
          return;
        }
        setPendingMedia((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: 'video' as const,
            url: res.dataUrl!,
            audit: res.audit,
            sourceFile: initialVideoFile,
          },
        ].slice(0, 6));
        if (initialSoundCredit) {
          setContent((prev) => (prev.trim() ? prev : `♪ ${initialSoundCredit}`));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onToast(err instanceof Error ? err.message : 'Unable to process video.', true);
        }
      })
      .finally(() => {
        if (!cancelled) setScanningMedia(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialVideoFile, initialSoundCredit, onToast]);

  useEffect(() => {
    const cleanMention = initialMention ? initialMention.replace(/^@+/, '').trim() : '';
    if (open && cleanMention) {
      const prefix = `@${cleanMention} `;
      setContent((prev) => {
        if (!prev.trim()) return prefix;
        if (prev.toLowerCase().includes(`@${cleanMention.toLowerCase()}`)) return prev;
        return `${prefix}${prev}`.slice(0, 500);
      });
      window.setTimeout(() => {
        richComposerRef.current?.focus();
      }, 40);
    } else if (!open && cleanMention) {
      setContent((prev) => (prev.trim().toLowerCase() === `@${cleanMention.toLowerCase()}` ? '' : prev));
    }
  }, [open, initialMention]);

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
          sourceFile: file,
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
        const res = await analyzeAndPrepareVideo(file, 75 * 1024 * 1024);
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Video blocked by SynthID/AI detector.', true);
          continue;
        }
        accepted.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'video',
          url: res.dataUrl,
          audit: res.audit,
          sourceFile: file,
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

  const handleStudioComplete = async (result: VideoStudioResult) => {
    const targetEditId = editingMediaItem?.id || null;
    setStudioOpen(false);
    setEditingMediaItem(null);
    setScanningMedia(true);
    const isImage = result.file.type.startsWith('image/');
    try {
      if (isImage) {
        const res = await analyzeAndPrepareImage(result.file, { requireFace: false, maxDim: 1280 });
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Image blocked by SynthID/AI detector.', true);
          return;
        }
        const nextItem: PendingMediaItem = {
          id: targetEditId || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'image',
          url: res.dataUrl,
          audit: res.audit,
          sourceFile: result.file,
        };
        setPendingMedia((prev) =>
          targetEditId
            ? prev.map((x) => (x.id === targetEditId ? nextItem : x))
            : [...prev, nextItem].slice(0, 6)
        );
        onToast(targetEditId ? 'Photo updated.' : 'Photo ready to post.');
      } else {
        const res = await analyzeAndPrepareVideo(result.file, 75 * 1024 * 1024);
        if (!res.ok || !res.dataUrl) {
          onToast(res.error || 'Video blocked by SynthID/AI detector.', true);
          return;
        }
        const nextItem: PendingMediaItem = {
          id: targetEditId || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'video',
          url: res.dataUrl,
          audit: res.audit,
          sourceFile: result.file,
          musicTrack: result.musicTrack,
          durationSec: result.durationSec,
        };
        setPendingMedia((prev) =>
          targetEditId
            ? prev.map((x) => (x.id === targetEditId ? nextItem : x))
            : [...prev, nextItem].slice(0, 6)
        );
        if (result.musicTrack) {
          const credit = `♪ ${result.musicTrack.title} — ${result.musicTrack.artist}`;
          setContent((prev) => {
            const trimmed = prev.trim();
            if (!trimmed) return credit;
            if (trimmed.includes('♪')) return prev;
            return `${trimmed}\n${credit}`.slice(0, 500);
          });
        }
        onToast(targetEditId ? 'Video updated.' : 'Video ready to post.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to process media.', true);
    } finally {
      setScanningMedia(false);
    }
  };

  const resolvedQuoted = quotedPost
    ? quotedPost.post_type === 'REPOST' && quotedPost.original_post
      ? quotedPost.original_post
      : quotedPost
    : null;

  const extractVideoCover = (videoSrc: string): Promise<string | undefined> =>
    new Promise((resolve) => {
      try {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        if (!videoSrc.startsWith('data:') && !videoSrc.startsWith('blob:')) {
          video.crossOrigin = 'anonymous';
        }
        video.preload = 'auto';
        let settled = false;
        const finish = (val?: string) => {
          if (settled) return;
          settled = true;
          video.src = '';
          resolve(val);
        };
        const captureFrame = (): string | undefined => {
          try {
            const vw = video.videoWidth || 720;
            const vh = video.videoHeight || 1280;
            const scale = Math.min(1, 720 / Math.max(vw, vh));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vw * scale));
            canvas.height = Math.max(1, Math.round(vh * scale));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              return canvas.toDataURL('image/jpeg', 0.78);
            }
          } catch {
            // ignore
          }
          return undefined;
        };
        const timer = window.setTimeout(() => {
          finish(video.readyState >= 2 ? captureFrame() : undefined);
        }, 4000);
        video.onloadeddata = () => {
          try {
            video.currentTime = Math.min(0.25, (video.duration || 1) * 0.1);
            window.setTimeout(() => {
              if (!settled && video.readyState >= 2) {
                const frame = captureFrame();
                if (frame) {
                  window.clearTimeout(timer);
                  finish(frame);
                }
              }
            }, 900);
          } catch {
            const frame = captureFrame();
            window.clearTimeout(timer);
            finish(frame);
          }
        };
        video.onseeked = () => {
          const frame = captureFrame();
          window.clearTimeout(timer);
          finish(frame);
        };
        video.onerror = () => {
          window.clearTimeout(timer);
          finish(undefined);
        };
        video.src = videoSrc;
        video.load();
      } catch {
        resolve(undefined);
      }
    });

  const validPollOptions = pollOpen
    ? pollOptions
        .map((o) => ({ label: o.label.trim(), imageUrl: o.imageUrl }))
        .filter((o) => o.label.length > 0 || Boolean(o.imageUrl))
    : [];
  const hasValidPoll = pollOpen && validPollOptions.length >= 2;

  const handleSelectPollOptionImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const idx = pollImgTargetIdxRef.current;
    setScanningMedia(true);
    try {
      const res = await analyzeAndPrepareImage(file, { requireFace: false });
      if (!res.ok || !res.dataUrl) {
        onToast(res.error || 'Image rejected by AI detector.', true);
        return;
      }
      setPollOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, imageUrl: res.dataUrl! } : o)));
    } finally {
      setScanningMedia(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!content.trim() && pendingMedia.length === 0 && !resolvedQuoted && !quotedComment && !hasValidPoll) || scanningMedia || posting) return;
    if (pollOpen && !hasValidPoll) {
      onToast('Add text or an image to at least 2 poll choices.', true);
      return;
    }
    setPosting(true);
    try {
      const preparedMedia = await Promise.all(
        pendingMedia.map(async (m) => {
          const poster = m.type === 'video' ? await extractVideoCover(m.url) : undefined;
          return {
            type: m.type,
            url: m.url,
            ...(m.isGif ? { isGif: true } : {}),
            ...(poster ? { poster } : {}),
            audit: m.audit,
          };
        })
      );
      const nonEmptyThread = threadPosts.map((tp) => tp.text.trim()).filter(Boolean);

      // If user scheduled this post, save it to /api/drafts as SCHEDULED instead of publishing now
      if (scheduledFor) {
        await apiRequest('/api/drafts', {
          method: 'POST',
          body: {
            id: draftId,
            status: 'SCHEDULED',
            content: content.trim(),
            threadItems: nonEmptyThread.map((text) => ({ content: text })),
            mediaItems: preparedMedia,
            mediaLayout,
            quotedPostId: resolvedQuoted ? resolvedQuoted.id : null,
            locationTag: hideLocation ? '' : locationTag,
            subscribersOnly,
            communityId: targetCommunity ? targetCommunity.id : null,
            poll: hasValidPoll ? { options: validPollOptions, durationHours: pollDurationHours } : null,
            collabUserIds: selectedCollabs.map((c) => c.id),
            scheduledFor,
            repeatRule,
          },
        });
        try { localStorage.removeItem(UNFINISHED_DRAFT_KEY); } catch {}
        const hadCollabs = selectedCollabs.length > 0;
        resetComposerState();
        onToast(
          hadCollabs
            ? `Scheduled collab invites sent · ${formatScheduleSummary(scheduledFor, repeatRule)}`
            : `Post scheduled · ${formatScheduleSummary(scheduledFor, repeatRule)}`
        );
        onClose();
        return;
      }

      const publishTicker = extractFirstCashtag(content.trim(), true) || (initialChartSymbol ? initialChartSymbol.replace(/^\$/, '').toUpperCase() : null);
      const marketChartPayload =
        publishTicker && (dismissedChartTicker === publishTicker || chartMode === 'chart')
          ? {
              symbol: publishTicker,
              mode: dismissedChartTicker === publishTicker ? 'suppressed' : 'chart',
            }
          : undefined;

      const created = await apiRequest<{ post?: { id: string }; id?: string; pendingCollab?: boolean; message?: string }>('/api/posts', {
        method: 'POST',
        body: {
          content: content.trim(),
          mediaItems: preparedMedia,
          mediaLayout,
          quotedPostId: resolvedQuoted ? resolvedQuoted.id : null,
          quotedCommentId: quotedComment ? quotedComment.id : null,
          collabUserIds: selectedCollabs.map((c) => c.id),
          hideLocation,
          subscribersOnly,
          communityId: targetCommunity ? targetCommunity.id : null,
          suppressLinkPreview: dismissedLinkPreview,
          isAiGenerated: madeWithAi,
          paidPartnership,
          replyPolicy,
          mediaSensitivity,
          ...(marketChartPayload ? { marketChart: marketChartPayload } : {}),
          ...(hasValidPoll ? { poll: { options: validPollOptions, durationHours: pollDurationHours } } : {}),
        },
      });
      if (created?.pendingCollab) {
        if (draftId) {
          apiRequest(`/api/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' }).catch(() => {});
        }
        try { localStorage.removeItem(UNFINISHED_DRAFT_KEY); } catch {}
        resetComposerState();
        onToast(created.message || 'Collab invites sent. Post will go live once everyone accepts.');
        onClose();
        return;
      }
      const rootPostId = created?.post?.id || created?.id;
      if (rootPostId && nonEmptyThread.length > 0) {
        let parentCommentId: string | null = null;
        for (const replyText of nonEmptyThread) {
          const replyRes: { comment?: { id: string }; id?: string } = await apiRequest(
            `/api/posts/${encodeURIComponent(rootPostId)}/comments`,
            {
              method: 'POST',
              body: {
                content: replyText,
                ...(parentCommentId ? { parentCommentId } : {}),
              },
            }
          );
          parentCommentId = replyRes?.comment?.id || replyRes?.id || parentCommentId;
        }
      }
      // If published from a saved draft, remove the draft row
      if (draftId) {
        apiRequest(`/api/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' }).catch(() => {});
      }
      try { localStorage.removeItem(UNFINISHED_DRAFT_KEY); } catch {}
      resetComposerState();
      await onPublished();
      onToast(
        nonEmptyThread.length > 0
          ? `Thread published (${nonEmptyThread.length + 1} posts).`
          : resolvedQuoted
            ? 'Quote post published.'
            : hasValidPoll
              ? 'Poll published.'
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

  const resetComposerState = () => {
    setReplyPolicy('everyone');
    setPaidPartnership(false);
    setMadeWithAi(false);
    setMediaSensitivity([]);
    setDraftId(null);
    setContent('');
    setThreadPosts([]);
    setPendingMedia([]);
    setMediaLayout('grid');
    setSubscribersOnly(false);
    setPollOpen(false);
    setPollOptions([{ label: '', imageUrl: '' }, { label: '', imageUrl: '' }]);
    setPollDurationHours(24);
    setActiveTrigger(null);
    setScheduledFor(null);
    setRepeatRule('once');
    setSavePromptOpen(false);
    setCollabOpen(false);
    setCollabQuery('');
    setCollabResults([]);
    setSelectedCollabs([]);
  };

  const hasUnsavedContent = Boolean(
    content.trim() ||
    pendingMedia.length > 0 ||
    threadPosts.some((tp) => tp.text.trim()) ||
    hasValidPoll
  );

  const handleRequestClose = () => {
    if (hasUnsavedContent && !posting) {
      setSavePromptOpen(true);
      return;
    }
    resetComposerState();
    onClose();
  };

  const handleDiscardAndClose = () => {
    try { localStorage.removeItem(UNFINISHED_DRAFT_KEY); } catch {}
    resetComposerState();
    onClose();
  };

  const handleSaveDraftAndClose = async () => {
    if (savingDraft) return;
    setSavingDraft(true);
    try {
      const nonEmptyThread = threadPosts.map((tp) => tp.text.trim()).filter(Boolean);
      const savedRes = await apiRequest<{ draft?: PostDraft }>('/api/drafts', {
        method: 'POST',
        body: {
          id: draftId,
          status: scheduledFor ? 'SCHEDULED' : 'DRAFT',
          content: content.trim(),
          threadItems: nonEmptyThread.map((text) => ({ content: text })),
          mediaItems: pendingMedia.map((m) => ({ type: m.type, url: m.url })),
          mediaLayout,
          quotedPostId: resolvedQuoted ? resolvedQuoted.id : null,
          locationTag: hideLocation ? '' : locationTag,
          subscribersOnly,
          communityId: targetCommunity ? targetCommunity.id : null,
          poll: hasValidPoll ? { options: validPollOptions, durationHours: pollDurationHours } : null,
          scheduledFor: scheduledFor || null,
          repeatRule,
        },
      });
      // Also record local timestamp for 5-minute unfinished draft dropdown reminder
      if (!scheduledFor) {
        try {
          localStorage.setItem(
            UNFINISHED_DRAFT_KEY,
            JSON.stringify({
              userId: user.id,
              draftId: savedRes?.draft?.id || draftId,
              content: content.trim(),
              savedAt: Date.now(),
              reminded: false,
            })
          );
        } catch {}
      }
      resetComposerState();
      onToast(scheduledFor ? 'Scheduled post saved.' : 'Saved to Drafts.');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save draft.', true);
    } finally {
      setSavingDraft(false);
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
            onClick={handleRequestClose}
          >
            Cancel
          </button>
          <div className="row" style={{ gap: 10 }}>
            <button
              type="button"
              id="btn-composer-open-drafts"
              className="btn btn-ghost btn-sm"
              style={{
                padding: '0 8px',
                fontSize: 14,
                fontWeight: 700,
                color: 'var(--safe-emerald)',
              }}
              onClick={() => {
                onClose();
                if (onOpenDrafts) onOpenDrafts();
                else window.dispatchEvent(new CustomEvent('boo:open-drafts'));
              }}
            >
              Drafts
            </button>
            <button
              id="btn-profile-publish-post"
              type="submit"
              className="btn btn-primary btn-sm"
              style={{
                borderRadius: 999,
                padding: '0 16px',
                height: 34,
                fontSize: 14,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
              disabled={posting || scanningMedia || (!content.trim() && pendingMedia.length === 0 && !resolvedQuoted && !quotedComment && !hasValidPoll)}
            >
              {scheduledFor && <CalendarClock size={14} />}
              <span>
                {posting
                  ? scheduledFor
                    ? 'Scheduling…'
                    : 'Posting…'
                  : scheduledFor
                    ? 'Schedule'
                    : threadPosts.some((tp) => tp.text.trim())
                      ? 'Post all'
                      : 'Post'}
              </span>
            </button>
          </div>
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
          <div className="row" style={{ alignItems: threadPosts.length > 0 ? 'stretch' : 'flex-start', gap: 12 }}>
            <div style={{ width: 40, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={40} />
              {threadPosts.length > 0 && (
                <div
                  aria-hidden="true"
                  style={{
                    width: 2,
                    flex: 1,
                    minHeight: 24,
                    marginTop: 6,
                    marginBottom: -12,
                    borderRadius: 2,
                    background: 'var(--border-strong)',
                  }}
                />
              )}
            </div>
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
                  onClick={() => {
                    if (user.role === 'client') {
                      onToast('Switch to a Creator account in Settings to post for subscribers only.');
                      return;
                    }
                    setSubscribersOnly((v) => !v);
                  }}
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
                {targetCommunity && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    style={{ height: 26, fontSize: 12, fontWeight: 600, padding: '0 10px', borderRadius: 999, color: '#10B981' }}
                    onClick={() => setTargetCommunity(null)}
                    title="Click to post to main feed instead"
                  >
                    <Users size={11} /> {targetCommunity.name} <X size={11} />
                  </button>
                )}
                {subscribersOnly && (
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    Blurred for non-subscribers · ₦{(user.subscription_price_ngn ?? 5000).toLocaleString('en-NG')}/mo
                  </span>
                )}
              </div>

              <RichEmojiComposer
                ref={richComposerRef}
                id="input-profile-post-content"
                value={content}
                maxLength={500}
                autoFocus
                placeholder="What's happening?"
                onChange={(nextVal, caret) => {
                  setContent(nextVal);
                  setActiveTrigger(detectTriggerToken(nextVal, caret));
                }}
                onCaretChange={(val, caret) => {
                  setActiveTrigger(detectTriggerToken(val, caret));
                }}
                onEscape={() => setActiveTrigger(null)}
                onBlur={() => {
                  window.setTimeout(() => setActiveTrigger(null), 120);
                }}
              />

              <MentionHashtagSuggest
                trigger={activeTrigger}
                onSelect={(replacement, start, end) => {
                  richComposerRef.current?.replaceRange(start, end, replacement);
                  setActiveTrigger(null);
                }}
              />

              {(() => {
                const draftTicker = !activeTrigger ? extractFirstCashtag(content, true) : null;
                if (!draftTicker || dismissedChartTicker === draftTicker) return null;
                return (
                  <CashtagInlineCard
                    symbol={draftTicker}
                    compact={chartMode === 'compact'}
                    toggleable
                    defaultExpanded={chartMode === 'chart'}
                    cardSurface
                    onModeChange={setChartMode}
                    onDismiss={() => setDismissedChartTicker(draftTicker)}
                  />
                );
              })()}
              {pendingMedia.length === 0 && !quotedPost && !dismissedLinkPreview && (
                <LinkPreviewCard text={content} onDismiss={() => setDismissedLinkPreview(true)} />
              )}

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
                        onClick={() => {
                          setEditingMediaItem(item);
                          setStudioOpen(true);
                        }}
                        style={{
                          position: 'absolute',
                          top: 8,
                          left: 8,
                          height: 28,
                          padding: '0 10px',
                          borderRadius: 999,
                          border: '1px solid rgba(255,255,255,0.2)',
                          background: 'rgba(5,6,8,0.72)',
                          backdropFilter: 'blur(8px)',
                          color: '#fff',
                          fontSize: 12,
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          cursor: 'pointer',
                          zIndex: 4,
                        }}
                      >
                        <Scissors size={12} style={{ color: '#10b981' }} />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        className="composer-media-remove"
                        aria-label="Remove media"
                        onClick={() => setPendingMedia((prev) => prev.filter((x) => x.id !== item.id))}
                      >
                        <X size={14} />
                      </button>
                      <span className="composer-media-badge">
                        <CheckCircle2 size={11} /> {item.isGif ? 'GIF' : 'Authentic'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {pollOpen && (
                <div
                  style={{
                    marginTop: 12,
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 14,
                    padding: 14,
                    background: 'var(--bg-subtle)',
                  }}
                >
                  <div className="row-between" style={{ alignItems: 'center', marginBottom: 12 }}>
                    <strong style={{ fontSize: 13.5, color: '#10B981' }}>Poll</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 26, fontSize: 12, color: 'var(--ink-muted)', padding: '0 6px' }}
                      onClick={() => setPollOpen(false)}
                    >
                      Remove poll
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="row" style={{ gap: 10, alignItems: 'center' }}>
                        <input
                          type="text"
                          className="input"
                          maxLength={60}
                          placeholder={`Choice ${idx + 1}${idx >= 2 ? ' (optional)' : ''}`}
                          value={opt.label}
                          onChange={(e) =>
                            setPollOptions((prev) =>
                              prev.map((o, i) => (i === idx ? { ...o, label: e.target.value } : o))
                            )
                          }
                          style={{ flex: 1, height: 42, borderRadius: 10, fontSize: 14, padding: '0 12px' }}
                        />
                        {opt.imageUrl ? (
                          <div
                            style={{
                              position: 'relative',
                              width: 42,
                              height: 42,
                              borderRadius: 10,
                              overflow: 'hidden',
                              border: '1px solid var(--border-hairline)',
                              flexShrink: 0,
                            }}
                          >
                            <img
                              src={opt.imageUrl}
                              alt={`Choice ${idx + 1}`}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                            <button
                              type="button"
                              aria-label="Remove choice image"
                              onClick={() =>
                                setPollOptions((prev) =>
                                  prev.map((o, i) => (i === idx ? { ...o, imageUrl: '' } : o))
                                )
                              }
                              style={{
                                position: 'absolute',
                                top: 2,
                                right: 2,
                                width: 17,
                                height: 17,
                                borderRadius: 999,
                                border: 'none',
                                background: 'rgba(0,0,0,0.72)',
                                color: '#fff',
                                display: 'grid',
                                placeItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary btn-icon"
                            title="Add image to choice"
                            style={{ width: 42, height: 42, borderRadius: 10, flexShrink: 0 }}
                            onClick={() => {
                              pollImgTargetIdxRef.current = idx;
                              pollImgInputRef.current?.click();
                            }}
                          >
                            <ImageIcon size={17} />
                          </button>
                        )}
                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            aria-label={`Remove choice ${idx + 1}`}
                            title="Remove choice"
                            style={{ width: 34, height: 34, borderRadius: 10, color: 'var(--ink-muted)', flexShrink: 0 }}
                            onClick={() =>
                              setPollOptions((prev) => (prev.length > 2 ? prev.filter((_, i) => i !== idx) : prev))
                            }
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div
                    className="row-between"
                    style={{
                      marginTop: 12,
                      paddingTop: 10,
                      borderTop: '1px solid var(--border-hairline)',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    {pollOptions.length < 4 ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ height: 32, fontSize: 13, color: '#10B981', fontWeight: 600, padding: '0 6px' }}
                        onClick={() => setPollOptions((prev) => [...prev, { label: '', imageUrl: '' }])}
                      >
                        <Plus size={15} /> Add choice
                      </button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>Max 4 choices</span>
                    )}
                    <Dropdown
                      id="dd-poll-duration"
                      title="Poll length"
                      ariaLabel="Poll length"
                      compact
                      inline
                      alignRight
                      value={String(pollDurationHours)}
                      onChange={(v) => setPollDurationHours(Number(v))}
                      options={[
                        { value: '12', label: '12 hours' },
                        { value: '24', label: '1 day' },
                        { value: '72', label: '3 days' },
                        { value: '168', label: '7 days' },
                      ]}
                    />
                  </div>
                </div>
              )}

              {resolvedQuoted && (
                <QuotedPostEmbed quoted={resolvedQuoted} interactive={false} />
              )}
              {quotedComment && (
                <div
                  style={{
                    marginTop: 8,
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 12,
                    padding: '10px 12px',
                    background: 'var(--bg-subtle)',
                  }}
                >
                  <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                    <Avatar name={quotedComment.author_alias} avatarUrl={quotedComment.author_avatar} size={18} />
                    <strong style={{ fontSize: 13 }}>{quotedComment.author_alias}</strong>
                    <span className="muted" style={{ fontSize: 12.5 }}>@{quotedComment.author_username}</span>
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--ink-primary)', lineHeight: 1.4 }}>
                    {quotedComment.content || '[Media reply]'}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Chained Thread Posts */}
          {threadPosts.map((tp, idx) => {
            const isLast = idx === threadPosts.length - 1;
            return (
              <div
                key={tp.id}
                className="row"
                style={{ alignItems: isLast ? 'flex-start' : 'stretch', gap: 12, marginTop: 14 }}
              >
                <div style={{ width: 40, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={40} />
                  {!isLast && (
                    <div
                      aria-hidden="true"
                      style={{
                        width: 2,
                        flex: 1,
                        minHeight: 20,
                        marginTop: 6,
                        marginBottom: -12,
                        borderRadius: 2,
                        background: 'var(--border-strong)',
                      }}
                    />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <textarea
                    rows={3}
                    maxLength={500}
                    autoFocus={isLast}
                    placeholder="Add another post"
                    value={tp.text}
                    onChange={(e) => {
                      const el = e.currentTarget;
                      el.style.height = 'auto';
                      el.style.height = `${Math.max(72, el.scrollHeight)}px`;
                      const val = el.value;
                      setThreadPosts((prev) => prev.map((item) => (item.id === tp.id ? { ...item, text: val } : item)));
                    }}
                    style={{
                      flex: 1,
                      minHeight: 72,
                      border: 'none',
                      outline: 'none',
                      resize: 'none',
                      overflow: 'hidden',
                      background: 'transparent',
                      color: 'var(--ink-primary)',
                      fontSize: 16,
                      lineHeight: 1.45,
                      fontFamily: 'inherit',
                      padding: '4px 0',
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Remove thread post"
                    className="btn btn-ghost btn-icon"
                    style={{ width: 28, height: 28, color: 'var(--ink-muted)', flexShrink: 0, marginTop: 2 }}
                    onClick={() => setThreadPosts((prev) => prev.filter((item) => item.id !== tp.id))}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <input
          ref={pollImgInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleSelectPollOptionImage}
        />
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

        {/* Pinned Bottom Composer Dock (2 spacious rows above mobile keyboard) */}
        <div
          style={{
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--bg-canvas)',
            flexShrink: 0,
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          }}
        >
          {/* Row 1: Who can reply? (left) + Location toggle (right) */}
          <div
            className="row-between"
            style={{
              padding: '8px 16px',
              gap: 12,
              borderBottom: '1px solid var(--border-hairline)',
            }}
          >
            <button
              type="button"
              title="Who can reply?"
              onClick={() => setReplyPolicyOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: 'none',
                border: 'none',
                padding: '2px 0',
                fontSize: 13.5,
                fontWeight: 700,
                color: 'var(--safe-emerald)',
                cursor: 'pointer',
                minWidth: 0,
              }}
            >
              <Globe size={15} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {getReplyPolicyLabel(replyPolicy)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setHideLocation((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'none',
                border: 'none',
                padding: '2px 0',
                fontSize: 12.5,
                fontWeight: 600,
                color: hideLocation ? 'var(--ink-muted)' : 'var(--ink-secondary)',
                maxWidth: 140,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <MapPin size={13.5} style={{ flexShrink: 0, color: hideLocation ? 'var(--ink-muted)' : 'var(--safe-emerald)' }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {hideLocation ? 'Location hidden' : (locationTag || 'Location')}
              </span>
            </button>
          </div>

          {(collabOpen || selectedCollabs.length > 0) && (
            <div
              style={{
                padding: '8px 14px',
                background: 'var(--bg-subtle)',
                borderTop: '1px solid var(--border-hairline)',
              }}
            >
              <div className="row-between" style={{ marginBottom: selectedCollabs.length > 0 || collabOpen ? 6 : 0 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-primary)' }}>
                  Collaborators ({selectedCollabs.length}/5 · max 6 total)
                </span>
                {collabOpen && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 24, fontSize: 11.5, padding: '0 6px', color: 'var(--ink-muted)' }}
                    onClick={() => setCollabOpen(false)}
                  >
                    Done
                  </button>
                )}
              </div>
              {selectedCollabs.length > 0 && (
                <>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: collabOpen ? 8 : 4 }}>
                    {selectedCollabs.map((c) => (
                      <span
                        key={c.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '3px 8px 3px 4px',
                          borderRadius: 999,
                          background: 'var(--bg-canvas)',
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        <Avatar name={c.display_alias} avatarUrl={c.avatar_url} size={18} />
                        <span>@{c.username}</span>
                        <button
                          type="button"
                          aria-label={`Remove @${c.username}`}
                          onClick={() => setSelectedCollabs((prev) => prev.filter((x) => x.id !== c.id))}
                          style={{
                            border: 'none',
                            background: 'none',
                            padding: 0,
                            display: 'inline-flex',
                            color: 'var(--ink-muted)',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginBottom: collabOpen ? 6 : 0 }}>
                    Every invited collaborator must accept in Notifications before this post goes live.
                  </div>
                </>
              )}
              {collabOpen && selectedCollabs.length < 5 && (
                <div>
                  <input
                    type="text"
                    className="input"
                    value={collabQuery}
                    onChange={(e) => setCollabQuery(e.target.value)}
                    placeholder="Search @username to invite collaborator…"
                    style={{ width: '100%', height: 34, fontSize: 13, borderRadius: 999, padding: '0 12px' }}
                  />
                  {collabSearching && (
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 4px' }}>Searching…</div>
                  )}
                  {!collabSearching && collabResults.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, maxHeight: 150, overflowY: 'auto' }}>
                      {collabResults.slice(0, 6).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            if (selectedCollabs.length >= 5) return;
                            setSelectedCollabs((prev) => [...prev, u]);
                            setCollabQuery('');
                            setCollabResults([]);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: 10,
                            border: 'none',
                            background: 'var(--bg-canvas)',
                            color: 'var(--ink-primary)',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={26} />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.display_alias}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>@{u.username}</div>
                          </div>
                          <Plus size={14} style={{ color: 'var(--safe-emerald)', flexShrink: 0 }} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Row 2: Scrollable Action Icons (left) + Divider + Character Count & Thread + (right) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 14px 10px',
              gap: 10,
            }}
          >
            <div
              className="no-scrollbar"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flex: 1,
                minWidth: 0,
                overflowX: 'auto',
                WebkitOverflowScrolling: 'touch',
                scrollbarWidth: 'none',
                paddingRight: 4,
              }}
            >
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Add photo(s)"
                style={{ flexShrink: 0, width: 34, height: 34 }}
                disabled={scanningMedia || pendingMedia.length >= 6}
                onClick={() => photoInputRef.current?.click()}
              >
                <ImageIcon size={20} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Add video(s)"
                style={{ flexShrink: 0, width: 34, height: 34 }}
                disabled={scanningMedia || pendingMedia.length >= 6}
                onClick={() => videoInputRef.current?.click()}
              >
                <Video size={20} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Add GIF or short video as GIF"
                disabled={scanningMedia || pendingMedia.length >= 6}
                onClick={() => setGifPickerOpen(true)}
                style={{
                  flexShrink: 0,
                  width: 36,
                  height: 34,
                  fontSize: 10.5,
                  fontWeight: 800,
                  color: 'var(--safe-emerald)',
                }}
              >
                <span
                  style={{
                    border: '1.5px solid var(--safe-emerald)',
                    borderRadius: 5,
                    padding: '1px 4px',
                    lineHeight: 1.1,
                  }}
                >
                  GIF
                </span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Add poll"
                onClick={() => setPollOpen((v) => !v)}
                style={{ flexShrink: 0, width: 34, height: 34, color: pollOpen ? '#10B981' : undefined }}
              >
                <BarChart2 size={20} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Insert emoji or custom live emoji"
                style={{ flexShrink: 0, width: 34, height: 34 }}
                onClick={() => setEmojiPickerOpen(true)}
              >
                <Smile size={20} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Boo Video Studio"
                style={{ flexShrink: 0, width: 34, height: 34, color: 'var(--safe-emerald)' }}
                disabled={scanningMedia || pendingMedia.length >= 6}
                onClick={() => {
                  setEditingMediaItem(null);
                  setStudioOpen(true);
                }}
              >
                <Clapperboard size={20} />
              </button>
              <button
                type="button"
                id="btn-composer-schedule"
                className="btn btn-ghost btn-icon"
                title="Schedule post"
                aria-label="Schedule post"
                style={{ flexShrink: 0, width: 34, height: 34, color: scheduledFor ? 'var(--safe-emerald)' : 'var(--ink-secondary)' }}
                onClick={() => setScheduleSheetOpen(true)}
              >
                <CalendarClock size={20} />
              </button>
              <button
                type="button"
                id="btn-composer-collab"
                className="btn btn-ghost btn-icon"
                title="Invite collaborators (up to 5)"
                aria-label="Invite collaborators"
                style={{
                  flexShrink: 0,
                  width: 34,
                  height: 34,
                  color: collabOpen || selectedCollabs.length > 0 ? 'var(--safe-emerald)' : 'var(--ink-secondary)',
                }}
                onClick={() => setCollabOpen((v) => !v)}
              >
                <Users size={20} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Content disclosures (Paid partnership, Made with AI)"
                aria-label="Content disclosures"
                style={{ flexShrink: 0, width: 34, height: 34, color: madeWithAi || paidPartnership ? 'var(--safe-emerald)' : 'var(--ink-secondary)' }}
                onClick={() => setDisclosuresOpen(true)}
              >
                <Sparkles size={20} />
              </button>
              {pendingMedia.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  title="Mark media as sensitive"
                  aria-label="Mark media as sensitive"
                  style={{ flexShrink: 0, width: 34, height: 34, color: mediaSensitivity.length > 0 ? 'var(--safe-emerald)' : 'var(--ink-secondary)' }}
                  onClick={() => setSensitivityOpen(true)}
                >
                  <EyeOff size={19} />
                </button>
              )}
            </div>

            <div
              className="row"
              style={{
                gap: 10,
                flexShrink: 0,
                paddingLeft: 10,
                borderLeft: '1px solid var(--border-hairline)',
              }}
            >
              <span
                className="muted tabular"
                style={{
                  fontSize: 12.5,
                  color: content.length >= 460 ? 'var(--warn-amber)' : 'var(--ink-muted)',
                  flexShrink: 0,
                }}
              >
                {content.length}/500
              </span>
              {(() => {
                const canAddThread =
                  threadPosts.length === 0
                    ? Boolean(content.trim() || pendingMedia.length > 0 || hasValidPoll)
                    : threadPosts.length < 15 && threadPosts[threadPosts.length - 1].text.trim().length > 0;
                return (
                <button
                  id="btn-add-thread-post"
                  type="button"
                  title={canAddThread ? 'Add another post to thread' : 'Write something first to add a thread post'}
                  aria-label="Add another post to thread"
                  disabled={!canAddThread}
                  onClick={() => {
                    if (!canAddThread) return;
                    setThreadPosts((prev) => [...prev, { id: `tp_${Date.now()}_${prev.length}`, text: '' }]);
                  }}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    border: 'none',
                    background: canAddThread ? 'var(--safe-emerald)' : 'var(--bg-subtle)',
                    color: canAddThread ? '#FFFFFF' : 'var(--ink-muted)',
                    opacity: canAddThread ? 1 : 0.45,
                    cursor: canAddThread ? 'pointer' : 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    transition: 'opacity 140ms ease, background 140ms ease',
                  }}
                >
                  <Plus size={15} strokeWidth={2.5} />
                </button>
              );
            })()}
            </div>
          </div>
        </div>

        {/* Scheduled Post Tonal Bar (Boo theme) */}
        {scheduledFor && (
          <div
            style={{
              order: -1,
              margin: '0 14px 10px',
              padding: '10px 14px',
              borderRadius: 14,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--safe-emerald)',
                  flexShrink: 0,
                }}
              >
                <CalendarClock size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink-primary)' }}>
                  Scheduled
                </div>
                <div
                  style={{
                    fontSize: 12.5,
                    color: 'var(--ink-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatScheduleSummary(scheduledFor, repeatRule)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setScheduleSheetOpen(true)}
              style={{
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-canvas)',
                color: 'var(--ink-primary)',
                borderRadius: 999,
                padding: '6px 14px',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Edit
            </button>
          </div>
        )}
      </form>

      {/* Schedule Post 2-step Bottom Sheet */}
      {scheduleSheetOpen && (
        <SchedulePostSheet
          initialScheduledFor={scheduledFor}
          initialRepeatRule={repeatRule}
          onConfirm={({ scheduledFor: iso, repeatRule: rep }) => {
            setScheduledFor(iso);
            setRepeatRule(rep);
            setScheduleSheetOpen(false);
          }}
          onClear={() => {
            setScheduledFor(null);
            setRepeatRule('once');
            setScheduleSheetOpen(false);
          }}
          onClose={() => setScheduleSheetOpen(false)}
        />
      )}

      {/* Save post? Dialog (Boo theme) */}
      {savePromptOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1500,
            background: 'rgba(0, 0, 0, 0.56)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
          onClick={() => setSavePromptOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Save post?"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 320,
              background: 'var(--bg-canvas)',
              color: 'var(--ink-primary)',
              borderRadius: 20,
              border: '1px solid var(--border-hairline)',
              padding: '20px 20px 16px',
              boxShadow: '0 16px 48px rgba(0,0,0,0.32)',
            }}
          >
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Save post?</div>
            <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.45, marginBottom: 20 }}>
              You can save this to send later from your Drafts.
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={handleDiscardAndClose}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--sos-crimson)',
                  fontSize: 14,
                  fontWeight: 700,
                  padding: '8px 14px',
                  borderRadius: 999,
                  cursor: 'pointer',
                }}
              >
                Delete
              </button>
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraftAndClose}
                style={{
                  border: 'none',
                  background: 'var(--ink-primary)',
                  color: 'var(--bg-canvas)',
                  fontSize: 14,
                  fontWeight: 700,
                  padding: '8px 18px',
                  borderRadius: 999,
                  cursor: 'pointer',
                }}
              >
                {savingDraft ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      <EmojiPickerModal
        open={emojiPickerOpen}
        currentUserId={user.id}
        onClose={() => setEmojiPickerOpen(false)}
        onSelect={(token) => richComposerRef.current?.insertToken(token)}
        onToast={onToast}
      />

      <GifPickerModal
        open={gifPickerOpen}
        onClose={() => setGifPickerOpen(false)}
        onSelect={(choice) => {
          setPendingMedia((prev) =>
            [
              ...prev,
              {
                id: `gif_${Date.now()}_${Math.random().toString(36).slice(2)}`,
                type: choice.type,
                url: choice.url,
                isGif: true,
              },
            ].slice(0, 6)
          );
        }}
        onToast={onToast}
      />

      <VideoStudioModal
        open={studioOpen}
        initialFile={editingMediaItem?.sourceFile || null}
        initialVideoUrl={!editingMediaItem?.sourceFile ? editingMediaItem?.url || null : null}
        initialMusicTrack={editingMediaItem?.musicTrack || null}
        initialDurationSec={editingMediaItem?.durationSec || null}
        sensitivityFlags={mediaSensitivity}
        onChangeSensitivity={setMediaSensitivity}
        onClose={() => {
          setStudioOpen(false);
          setEditingMediaItem(null);
        }}
        onSwitchToPost={() => {
          setStudioOpen(false);
          setEditingMediaItem(null);
        }}
        onComplete={handleStudioComplete}
        onToast={onToast}
      />

      <ReplyPolicySheet
        open={replyPolicyOpen}
        value={replyPolicy}
        onClose={() => setReplyPolicyOpen(false)}
        onApply={setReplyPolicy}
      />

      <ContentDisclosuresSheet
        open={disclosuresOpen}
        paidPartnership={paidPartnership}
        madeWithAi={madeWithAi}
        onChangePaidPartnership={setPaidPartnership}
        onChangeMadeWithAi={setMadeWithAi}
        onClose={() => setDisclosuresOpen(false)}
      />

      <MediaSensitivitySheet
        open={sensitivityOpen}
        flags={mediaSensitivity}
        onChange={setMediaSensitivity}
        onClose={() => setSensitivityOpen(false)}
      />
    </div>
  );
}

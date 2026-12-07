import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CalendarCheck,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDown,
  Clock,
  Copy,
  Edit3,
  Flag,
  Gift,
  Image as ImageIcon,
  Lock,
  MapPin,
  Mic,
  Pause,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { EmojiPickerModal, getCachedCustomEmojis, subscribeCustomEmojis } from './EmojiPickerModal';
import { GifPickerModal } from './GifPickerModal';
import { GroupChatView } from './GroupChatView';
import { ChatRichBody, ComposerRichPreview, extractFirstExternalUrl } from './LinkPreviewCard';
import { MentionHashtagSuggest, detectTriggerToken } from './MentionHashtagSuggest';
import { MessageReactionPills, QuickReactionBar, ReactionDetailsSheet } from './MessageReactionsBar';
import { TypingBubble } from './TypingBubble';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';
import {
  apiRequest,
  formatNgn,
  formatRelativeTime,
  type AffiliatedOrg,
  type CustomEmoji,
  type DirectMessage,
  type GroupChatSummary,
  type MessageReaction,
  type MessageReactionDetail,
  type MessageThread,
  type ProfileSummary,
  type User,
  type WalletInfo,
} from '../api';
import {
  analyzeAndPrepareImage,
  analyzeAndPrepareVideo,
  analyzeAudioBlob,
  type MediaAudit,
} from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';
import { RichPostText } from './RichPostText';
import { VideoStudioModal, type MusicTrack, type VideoStudioResult } from './VideoStudioModal';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { XVideoPlayer } from './XVideoPlayer';

export function formatChatDateLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMsgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfMsgDay) / 86_400_000);
  if (diffDays > 1 && diffDays <= 6) {
    return d.toLocaleDateString('en-US', { weekday: 'long' });
  }
  const day = d.getDate();
  const month = d.toLocaleDateString('en-US', { month: 'long' });
  if (d.getFullYear() === now.getFullYear()) {
    return `${day} ${month}`;
  }
  return `${day} ${month}, ${d.getFullYear()}`;
}

interface MessagesPanelProps {
  user: User;
  profiles: ProfileSummary[];
  initialPeerId?: string | null;
  initialGroupId?: string | null;
  onClearInitialPeer?: () => void;
  onClearInitialGroup?: () => void;
  onActivePeerChange?: (peerId: string | null) => void;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onBookWithUser: (userId: string) => void;
  onShareGroupLink?: (url: string, groupName: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const MAX_MEDIA_BYTES = 3.5 * 1024 * 1024;

const PAYMENT_MODES = [
  { value: 'ESCROW', label: 'Safety Escrow (Recommended)', sublabel: 'Held in pending balance until confirmed' },
  { value: 'INSTANT', label: 'Instant Wallet Transfer', sublabel: 'Credited immediately to recipient balance' },
];

const REPORT_REASONS = [
  { value: 'Harassment or abusive behavior', label: 'Harassment or abusive behavior' },
  { value: 'Non-consensual or unsafe conduct', label: 'Non-consensual or unsafe conduct' },
  { value: 'Impersonation or fake identity', label: 'Impersonation or fake identity' },
  { value: 'Scam or payment fraud', label: 'Scam or payment fraud' },
  { value: 'Spam or unsolicited content', label: 'Spam or unsolicited content' },
];

const QUICK_PAY_AMOUNTS = [10000, 25000, 50000, 100000];

export function MessagesPanel({
  user,
  profiles: _profiles,
  initialPeerId,
  initialGroupId,
  onClearInitialGroup,
  onActivePeerChange,
  onOpenProfile,
  onOpenPost,
  onBookWithUser,
  onShareGroupLink,
  onToast,
}: MessagesPanelProps) {
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [groups, setGroups] = useState<GroupChatSummary[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupAvatar, setNewGroupAvatar] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [mutualSuggestions, setMutualSuggestions] = useState<
    Array<{
      id: string;
      display_alias: string;
      username: string;
      avatar_url: string;
      kyc_status: string;
      org_verified?: boolean | number;
      affiliated_org?: AffiliatedOrg | null;
      city?: string;
      precise_location?: string;
    }>
  >([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(initialPeerId || null);
  const [peerInfo, setPeerInfo] = useState<(MessageThread['peer'] & { bio?: string }) | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<DirectMessage[]>([]);
  const [pinIndex, setPinIndex] = useState(0);
  const [disappearingSeconds, setDisappearingSeconds] = useState(0);
  const [isBlockedByMe, setIsBlockedByMe] = useState(false);
  const [hasBlockedMe, setHasBlockedMe] = useState(false);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [reactTargetMsgId, setReactTargetMsgId] = useState<string | null>(null);
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(() => getCachedCustomEmojis());
  const [dmReactionDetailsMsg, setDmReactionDetailsMsg] = useState<DirectMessage | null>(null);
  const [dmReactionDetailsList, setDmReactionDetailsList] = useState<MessageReactionDetail[]>([]);
  const [dmReactionDetailsLoading, setDmReactionDetailsLoading] = useState(false);
  const [expandedTimeId, setExpandedTimeId] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const lastDmTypingRef = useRef(0);

  useEffect(() => subscribeCustomEmojis(setCustomEmojis), []);

  const openDmReactionDetails = async (msg: DirectMessage) => {
    setDmReactionDetailsMsg(msg);
    setDmReactionDetailsList([]);
    setDmReactionDetailsLoading(true);
    try {
      const res = await apiRequest<{ reactors: MessageReactionDetail[] }>(
        `/api/messages/${encodeURIComponent(msg.id)}/reactions`
      );
      setDmReactionDetailsList(res.reactors || []);
    } catch {
      setDmReactionDetailsList([]);
    } finally {
      setDmReactionDetailsLoading(false);
    }
  };

  const handleToggleDmReaction = async (msgId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        const prevList = m.reactions ? [...m.reactions] : [];
        const target = prevList.find((r) => r.emoji === emoji);
        if (target?.reacted_by_me) {
          const next = prevList
            .map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, reacted_by_me: false } : r))
            .filter((r) => r.count > 0);
          return { ...m, reactions: next };
        }
        const stripped = prevList
          .map((r) => (r.reacted_by_me ? { ...r, count: r.count - 1, reacted_by_me: false } : r))
          .filter((r) => r.count > 0);
        const existingIdx = stripped.findIndex((r) => r.emoji === emoji);
        if (existingIdx >= 0) {
          stripped[existingIdx] = { ...stripped[existingIdx], count: stripped[existingIdx].count + 1, reacted_by_me: true };
        } else {
          stripped.push({ emoji, count: 1, reacted_by_me: true });
        }
        return { ...m, reactions: stripped };
      })
    );
    try {
      const res = await apiRequest<{ reactions: MessageReaction[] }>(
        `/api/messages/${encodeURIComponent(msgId)}/reactions`,
        { method: 'POST', body: { emoji } }
      );
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to react.', true);
    }
  };

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [vpStyle, setVpStyle] = useState<{ height?: number; top?: number }>({});
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  // Conversation Info Drawer (Shared Media, Report, Block, View Profile, Pay)
  const [showDetails, setShowDetails] = useState<boolean>(() => {
    const peer = initialPeerId || '';
    return peer ? sessionStorage.getItem(`boo_chat_details_${peer}`) === '1' : false;
  });
  useEffect(() => {
    if (!activePeerId) return;
    if (showDetails) {
      sessionStorage.setItem(`boo_chat_details_${activePeerId}`, '1');
    } else {
      sessionStorage.removeItem(`boo_chat_details_${activePeerId}`);
    }
  }, [activePeerId, showDetails]);
  const [detailsMediaTab, setDetailsMediaTab] = useState<'media' | 'voice'>('media');

  // Modals: Pay directly from chat & Report user
  const [showPayModal, setShowPayModal] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [payAmount, setPayAmount] = useState('25000');
  const [payMode, setPayMode] = useState<'ESCROW' | 'INSTANT'>('ESCROW');
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);

  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0].value);
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);

  // Long-press action sheet, edit mode, reply mode, multi-select delete, optimistic sends & tap-to-reveal receipt
  const [menuMsg, setMenuMsg] = useState<DirectMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<DirectMessage | null>(null);

  useEffect(() => {
    if (!activePeerId) return;
    // Restore saved draft message for this peer
    try {
      const raw = localStorage.getItem('boo_dm_drafts_v1');
      if (raw) {
        const map = JSON.parse(raw) as Record<string, { userId?: string; text?: string }>;
        const entry = map[activePeerId];
        if (entry && entry.userId === user.id && entry.text) {
          setDraft(entry.text);
        } else {
          setDraft('');
        }
      }
    } catch {
      // ignore
    }
  }, [activePeerId, user.id]);

  useEffect(() => {
    if (!activePeerId || editingMsg) return;
    // Persist or clear DM draft in localStorage (also feeds 5-min reminder dropdown)
    try {
      const raw = localStorage.getItem('boo_dm_drafts_v1');
      const map: Record<string, { userId: string; peerId: string; peerAlias: string; text: string; savedAt: number; reminded: boolean }> = raw ? JSON.parse(raw) : {};
      const trimmed = draft.trim();
      if (trimmed) {
        map[activePeerId] = {
          userId: user.id,
          peerId: activePeerId,
          peerAlias: peerInfo?.display_alias || 'chat',
          text: draft,
          savedAt: Date.now(),
          reminded: false,
        };
      } else {
        delete map[activePeerId];
      }
      localStorage.setItem('boo_dm_drafts_v1', JSON.stringify(map));
    } catch {
      // ignore storage errors
    }

    const hasText = draft.trim().length > 0;
    if (!hasText) {
      if (lastDmTypingRef.current > 0) {
        lastDmTypingRef.current = 0;
        apiRequest('/api/messages/typing', {
          method: 'POST',
          body: { peerId: activePeerId, typing: false },
        }).catch(() => {});
      }
      return;
    }
    const now = Date.now();
    if (now - lastDmTypingRef.current >= 2000) {
      lastDmTypingRef.current = now;
      apiRequest('/api/messages/typing', {
        method: 'POST',
        body: { peerId: activePeerId, typing: true },
      }).catch(() => {});
    }
  }, [draft, activePeerId, editingMsg, peerInfo?.display_alias, user.id]);
  const [replyingTo, setReplyingTo] = useState<DirectMessage | null>(null);
  const [swipeMsgId, setSwipeMsgId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [localMsgs, setLocalMsgs] = useState<
    Array<
      DirectMessage & {
        localStatus: 'sending' | 'failed';
        retryPayload: {
          peerId: string;
          body: string;
          mediaType: 'text' | 'image' | 'video' | 'voice';
          mediaData: string;
          durationSec?: number;
          mediaAudit?: MediaAudit;
          replyToId: string | null;
        };
      }
    >
  >([]);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Media attachment preview (image or video) + full-bleed Boo Media Studio
  const [pendingMedia, setPendingMedia] = useState<{
    type: 'image' | 'video';
    dataUrl: string;
    name: string;
    audit?: MediaAudit;
    sourceFile?: File;
    musicTrack?: MusicTrack | null;
    durationSec?: number;
  } | null>(null);
  const [studioFile, setStudioFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Voice note recording
  const [recording, setRecording] = useState(false);
  const [recordPaused, setRecordPaused] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);
  const recordAccumRef = useRef<number>(0);

  const [showScrollDown, setShowScrollDown] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const chatListRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<number | null>(null);
  const swipeStartRef = useRef<{ id: string; x: number; y: number; locked?: 'h' | 'v'; vibrated?: boolean } | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!activePeerId || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      setVpStyle({ height: vv.height, top: vv.offsetTop });
      if (!showDetails) {
        window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'auto' }), 60);
      }
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      setVpStyle({});
    };
  }, [activePeerId, showDetails]);

  const loadThreads = async () => {
    try {
      const [res, grpRes] = await Promise.all([
        apiRequest<{
          threads: MessageThread[];
          mutualSuggestions?: Array<{
            id: string;
            display_alias: string;
            username: string;
            avatar_url: string;
            kyc_status: string;
            org_verified?: boolean | number;
            affiliated_org?: AffiliatedOrg | null;
            city?: string;
            precise_location?: string;
          }>;
        }>('/api/messages/threads'),
        apiRequest<{ groups: GroupChatSummary[] }>('/api/groups').catch(() => ({ groups: [] })),
      ]);
      setThreads(res.threads || []);
      setMutualSuggestions(res.mutualSuggestions || []);
      setGroups(grpRes.groups || []);
    } finally {
      setLoadingThreads(false);
    }
  };

  const loadChat = async (peerId: string) => {
    const res = await apiRequest<{
      peer: MessageThread['peer'] & { bio?: string };
      messages: DirectMessage[];
      pinnedMessages?: DirectMessage[];
      threadSettings?: { disappearing_seconds: number; block_screenshots: boolean };
      isBlockedByMe: boolean;
      hasBlockedMe: boolean;
      peerTyping?: boolean;
    }>(`/api/messages/${peerId}`);
    setPeerInfo(res.peer);
    setMessages(res.messages);
    setPinnedMessages(res.pinnedMessages || []);
    setDisappearingSeconds(Number(res.threadSettings?.disappearing_seconds || 0));
    setIsBlockedByMe(Boolean(res.isBlockedByMe));
    setHasBlockedMe(Boolean(res.hasBlockedMe));
    setPeerTyping(Boolean(res.peerTyping));
  };

  useEffect(() => {
    loadThreads().catch(() => {});
    if (activePeerId) return;
    const timer = window.setInterval(() => {
      loadThreads().catch(() => {});
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activePeerId]);

  useEffect(() => {
    if (initialPeerId && initialPeerId !== activePeerId) {
      setActivePeerId(initialPeerId);
      setShowDetails(false);
    }
  }, [initialPeerId]);

  useEffect(() => {
    if (initialGroupId && initialGroupId !== activeGroupId) {
      setActivePeerId(null);
      setActiveGroupId(initialGroupId);
      setShowDetails(false);
      onClearInitialGroup?.();
    }
  }, [initialGroupId]);

  useEffect(() => {
    onActivePeerChange?.(activePeerId);
  }, [activePeerId, onActivePeerChange]);

  useEffect(() => {
    if (!activePeerId) return;
    let active = true;
    setPeerTyping(false);
    loadChat(activePeerId).catch((err) => {
      if (active) onToast(err instanceof Error ? err.message : 'Unable to load conversation.', true);
    });
    const timer = window.setInterval(() => {
      loadChat(activePeerId).catch(() => {});
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activePeerId]);

  useEffect(() => {
    if (!showDetails) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, localMsgs.length, showDetails]);

  const sharedVisualMedia = useMemo(
    () => messages.filter((m) => (m.media_type === 'image' || m.media_type === 'video') && m.media_data),
    [messages]
  );
  const sharedVoiceNotes = useMemo(
    () => messages.filter((m) => m.media_type === 'voice' && m.media_data),
    [messages]
  );

  const openPayModal = async () => {
    setShowPayModal(true);
    try {
      const w = await apiRequest<{ wallet: WalletInfo }>('/api/wallet');
      setWalletBalance(w.wallet.available_balance_ngn);
    } catch {
      setWalletBalance(null);
    }
  };

  const handleSendPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePeerId || paying) return;
    setPaying(true);
    try {
      const amountNgn = Number(payAmount);
      const res = await apiRequest<{ reference: string; wallet: WalletInfo }>('/api/wallet/transfer', {
        method: 'POST',
        body: {
          recipientId: activePeerId,
          amountNgn,
          mode: payMode,
          note: payNote.trim(),
        },
      });
      setWalletBalance(res.wallet.available_balance_ngn);
      setShowPayModal(false);
      setShowDetails(false);
      setPayNote('');
      await loadChat(activePeerId);
      await loadThreads();
      onToast(`Sent ${formatNgn(amountNgn)} (${payMode === 'ESCROW' ? 'Safety Escrow' : 'Instant'}) · ${res.reference}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Payment failed.', true);
    } finally {
      setPaying(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!activePeerId || !peerInfo) return;
    try {
      const res = await apiRequest<{ blocked: boolean }>(`/api/users/${activePeerId}/block`, { method: 'POST' });
      setIsBlockedByMe(res.blocked);
      onToast(res.blocked ? `Blocked @${peerInfo.username}.` : `Unblocked @${peerInfo.username}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update block status.', true);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePeerId || !peerInfo || reporting) return;
    setReporting(true);
    try {
      await apiRequest(`/api/users/${activePeerId}/report`, {
        method: 'POST',
        body: { reason: reportReason, details: reportDetails.trim() },
      });
      setShowReportModal(false);
      setReportDetails('');
      onToast(`Report submitted for @${peerInfo.username}. Our safety team will review it.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit report.', true);
    } finally {
      setReporting(false);
    }
  };

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const startLongPress = (msg: DirectMessage) => {
    if (selectMode) return;
    clearLongPress();
    longPressTimer.current = window.setTimeout(() => {
      setMenuMsg(msg);
      if (navigator.vibrate) navigator.vibrate(15);
    }, 450);
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleDeleteSingle = async (msg: DirectMessage, scope: 'me' | 'everyone' = 'me') => {
    setMenuMsg(null);
    try {
      await apiRequest(`/api/messages/${msg.id}?scope=${scope}`, { method: 'DELETE' });
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setDraft('');
      }
      if (activePeerId) await loadChat(activePeerId);
      await loadThreads();
      onToast(scope === 'everyone' ? 'Deleted for everyone.' : 'Deleted for you.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete message.', true);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    try {
      await Promise.all(selectedIds.map((id) => apiRequest(`/api/messages/${id}`, { method: 'DELETE' })));
      const count = selectedIds.length;
      setSelectedIds([]);
      setSelectMode(false);
      if (activePeerId) await loadChat(activePeerId);
      await loadThreads();
      onToast(`Deleted ${count} ${count === 1 ? 'message' : 'messages'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete selected messages.', true);
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isImage && !isVideo) {
      onToast('Please choose an image or video file.', true);
      return;
    }
    setStudioFile(file);
  };

  const handleDmStudioComplete = async (studioRes: VideoStudioResult) => {
    const file = studioRes.file;
    setStudioFile(null);
    const isImage = file.type.startsWith('image/');
    try {
      if (isImage) {
        const result = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1280 });
        if (!result.ok || !result.dataUrl) {
          onToast(result.error || 'Image blocked by SynthID/AI detector.', true);
          return;
        }
        setPendingMedia({
          type: 'image',
          dataUrl: result.dataUrl,
          name: file.name,
          audit: result.audit,
          sourceFile: file,
        });
      } else {
        const result = await analyzeAndPrepareVideo(file, MAX_MEDIA_BYTES);
        if (!result.ok || !result.dataUrl) {
          onToast(result.error || 'Video blocked by SynthID/AI detector.', true);
          return;
        }
        setPendingMedia({
          type: 'video',
          dataUrl: result.dataUrl,
          name: file.name,
          audit: result.audit,
          sourceFile: file,
          musicTrack: studioRes.musicTrack,
          durationSec: studioRes.durationSec,
        });
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to inspect media file.', true);
    }
  };

  const startVoiceRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onToast('Voice recording is not supported in this browser.', true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorderRef.current = recorder;
      recordAccumRef.current = 0;
      recordStartRef.current = Date.now();
      setRecordSec(0);
      setRecordPaused(false);
      setRecording(true);
      recorder.start();
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = recordAccumRef.current + (Date.now() - recordStartRef.current);
        setRecordSec(Math.floor(elapsed / 1000));
      }, 350);
    } catch {
      onToast('Microphone permission denied.', true);
    }
  };

  const togglePauseVoiceRecording = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recordPaused) {
      try {
        if (recorder.state === 'paused') recorder.resume();
      } catch {
        // ignore
      }
      recordStartRef.current = Date.now();
      setRecordPaused(false);
      if (recordTimerRef.current === null) {
        recordTimerRef.current = window.setInterval(() => {
          const elapsed = recordAccumRef.current + (Date.now() - recordStartRef.current);
          setRecordSec(Math.floor(elapsed / 1000));
        }, 350);
      }
    } else {
      try {
        if (recorder.state === 'recording') recorder.pause();
      } catch {
        // ignore
      }
      recordAccumRef.current += Date.now() - recordStartRef.current;
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setRecordPaused(true);
    }
  };

  const stopVoiceRecording = (shouldSend: boolean) => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    const totalMs = recordPaused
      ? recordAccumRef.current
      : recordAccumRef.current + (Date.now() - recordStartRef.current);
    const durationSec = Math.max(1, Math.round(totalMs / 1000));
    setRecording(false);
    setRecordPaused(false);
    setRecordSec(0);
    recordAccumRef.current = 0;
    if (!recorder) return;

    recorder.onstop = async () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      if (!shouldSend || !activePeerId) return;
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      if (blob.size === 0) return;
      if (blob.size > MAX_MEDIA_BYTES) {
        onToast('Voice note is too long (max 3.5 MB).', true);
        return;
      }

      const audioCheck = await analyzeAudioBlob(blob);
      if (!audioCheck.ok) {
        onToast(audioCheck.error || 'Voice note blocked by SynthID/AI detector.', true);
        return;
      }

      const reader = new FileReader();
      reader.onload = async () => {
        if (typeof reader.result !== 'string') return;
        setSending(true);
        try {
          await apiRequest(`/api/messages/${activePeerId}`, {
            method: 'POST',
            body: {
              body: '',
              mediaType: 'voice',
              mediaData: reader.result,
              durationSec,
              mediaAudit: audioCheck.audit,
              replyToId: replyingTo?.id || null,
            },
          });
          setReplyingTo(null);
          await loadChat(activePeerId);
          await loadThreads();
        } catch (err) {
          onToast(err instanceof Error ? err.message : 'Failed to send voice note.', true);
        } finally {
          setSending(false);
        }
      };
      reader.readAsDataURL(blob);
    };

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const getReplyPreviewText = (target: { body?: string; media_type?: string }) => {
    if (target.body && target.body.trim()) return target.body.trim();
    switch (target.media_type) {
      case 'image':
        return '📷 Photo';
      case 'video':
        return '🎬 Video';
      case 'voice':
        return '🎤 Voice note';
      case 'payment':
        return '₦ Payment';
      case 'shared_post':
        return 'Shared post';
      default:
        return 'Message';
    }
  };

  const startReplyingTo = (msg: DirectMessage) => {
    setEditingMsg(null);
    setMenuMsg(null);
    setReplyingTo(msg);
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 40);
  };

  const jumpToMessage = (targetId: string) => {
    const el = msgRefs.current[targetId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId(null);
      highlightTimerRef.current = null;
    }, 1600);
  };

  const startEditingMessage = (msg: DirectMessage) => {
    setPendingMedia(null);
    setReplyingTo(null);
    setEditingMsg(msg);
    setDraft(msg.body || '');
    setMenuMsg(null);
    window.setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const len = (msg.body || '').length;
        el.setSelectionRange(len, len);
      }
    }, 40);
  };

  const handleSend = async () => {
    if (!activePeerId || sending) return;

    if (editingMsg) {
      const nextBody = draft.trim();
      if (!nextBody) return;
      if (nextBody === (editingMsg.body || '').trim()) {
        setEditingMsg(null);
        setDraft('');
        return;
      }
      setSending(true);
      try {
        const res = await apiRequest<{ message: DirectMessage }>(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: { body: nextBody },
        });
        setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? res.message : m)));
        setEditingMsg(null);
        setDraft('');
        await loadThreads();
        onToast('Message edited.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to edit message.', true);
      } finally {
        setSending(false);
      }
      return;
    }

    if (!draft.trim() && !pendingMedia) return;
    const peerId = activePeerId;
    const bodyText = draft.trim();
    const mediaType = pendingMedia ? pendingMedia.type : 'text';
    const mediaData = pendingMedia ? pendingMedia.dataUrl : '';
    const mediaAudit = pendingMedia?.audit;
    const replySnapshot = replyingTo
      ? {
          id: replyingTo.id,
          sender_id: replyingTo.sender_id,
          body: replyingTo.body || '',
          media_type: replyingTo.media_type || 'text',
        }
      : null;
    const replyToId = replyingTo?.id || null;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const optimistic: (typeof localMsgs)[number] = {
      id: tempId,
      sender_id: user.id,
      recipient_id: peerId,
      body: bodyText,
      media_type: mediaType,
      media_data: mediaData,
      reply_to_id: replyToId,
      reply_to: replySnapshot,
      is_read: 0,
      created_at: new Date().toISOString(),
      localStatus: 'sending',
      retryPayload: {
        peerId,
        body: bodyText,
        mediaType,
        mediaData,
        mediaAudit,
        replyToId,
      },
    };

    setLocalMsgs((prev) => [...prev, optimistic]);
    setDraft('');
    setPendingMedia(null);
    setReplyingTo(null);

    try {
      await apiRequest(`/api/messages/${peerId}`, {
        method: 'POST',
        body: {
          body: bodyText,
          mediaType,
          mediaData,
          mediaAudit,
          replyToId,
        },
      });
      setLocalMsgs((prev) => prev.filter((x) => x.id !== tempId));
      await loadChat(peerId);
      await loadThreads();
    } catch {
      setLocalMsgs((prev) =>
        prev.map((x) => (x.id === tempId ? { ...x, localStatus: 'failed' } : x))
      );
    }
  };

  const handleRetryMessage = async (tempId: string) => {
    const target = localMsgs.find((x) => x.id === tempId);
    if (!target || target.localStatus === 'sending') return;
    setLocalMsgs((prev) =>
      prev.map((x) => (x.id === tempId ? { ...x, localStatus: 'sending' } : x))
    );
    const p = target.retryPayload;
    try {
      await apiRequest(`/api/messages/${p.peerId}`, {
        method: 'POST',
        body: {
          body: p.body,
          mediaType: p.mediaType,
          mediaData: p.mediaData,
          durationSec: p.durationSec,
          mediaAudit: p.mediaAudit,
          replyToId: p.replyToId,
        },
      });
      setLocalMsgs((prev) => prev.filter((x) => x.id !== tempId));
      if (activePeerId === p.peerId) {
        await loadChat(p.peerId);
      }
      await loadThreads();
    } catch {
      setLocalMsgs((prev) =>
        prev.map((x) => (x.id === tempId ? { ...x, localStatus: 'failed' } : x))
      );
    }
  };

  const displayedMessages = useMemo(
    () => [
      ...messages,
      ...localMsgs.filter((lm) => lm.recipient_id === activePeerId),
    ],
    [messages, localMsgs, activePeerId]
  );

  const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  const formatMessageTime = (iso: string) => {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return timeStr;
    const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `${dateStr}, ${timeStr}`;
  };

  const [escrowBusyId, setEscrowBusyId] = useState<string | null>(null);

  const handleEscrowAction = async (
    escrowId: string,
    action: 'deliver' | 'release' | 'dispute' | 'refund'
  ) => {
    if (escrowBusyId) return;
    setEscrowBusyId(escrowId);
    try {
      await apiRequest(`/api/escrow/${escrowId}/${action}`, {
        method: 'POST',
        body: action === 'dispute' ? { reason: 'Dispute opened in chat — funds frozen for review.' } : undefined,
      });
      if (activePeerId) await loadChat(activePeerId);
      const msgs: Record<typeof action, string> = {
        deliver: 'Marked service as done. Payer has been notified to confirm & release funds.',
        release: 'Service confirmed! Escrow funds released to recipient wallet.',
        dispute: 'Escrow funds frozen for safety review. Neither party can withdraw.',
        refund: 'Escrow payment refunded back to payer wallet.',
      };
      onToast(msgs[action]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update escrow status.', true);
    } finally {
      setEscrowBusyId(null);
    }
  };

  const renderPaymentReceipt = (m: DirectMessage, isSelected: boolean) => {
    let meta: { amountNgn?: number; mode?: string; reference?: string; note?: string; escrowId?: string } = {};
    try {
      meta = JSON.parse(m.media_data || '{}');
    } catch {
      meta = {};
    }
    const escrow = m.escrow || null;
    const isEscrow = meta.mode === 'ESCROW' || Boolean(escrow);
    const status = escrow?.status || (isEscrow ? 'HELD' : 'RELEASED');
    const isPayer = escrow ? escrow.payer_id === user.id : m.sender_id === user.id;
    const isRecipient = escrow ? escrow.recipient_id === user.id : m.recipient_id === user.id;
    const busy = Boolean(escrow && escrowBusyId === escrow.id);

    const statusMeta: Record<string, { label: string; dot: string }> = {
      HELD: { label: 'Held in Escrow', dot: '#F59E0B' },
      DELIVERED: { label: 'Delivered · Confirm Release', dot: '#0EA5E9' },
      RELEASED: { label: isEscrow ? 'Released' : 'Completed', dot: '#10B981' },
      DISPUTED: { label: 'Under Dispute', dot: '#F04438' },
      REFUNDED: { label: 'Refunded', dot: '#9CA3AF' },
    };
    const st = statusMeta[status] || statusMeta.HELD;

    return (
      <div
        className={`chat-card-shell ${isSelected ? 'selected' : ''}`}
        onClick={(e) => {
          if (selectMode) return;
          e.stopPropagation();
        }}
      >
        <div style={{ height: 3, background: st.dot }} />
        <div style={{ padding: '12px 14px' }}>
          <div className="row-between" style={{ gap: 8 }}>
            <span className="row" style={{ gap: 5, fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              <VerifiedBadge size={14} />
              {isEscrow ? 'Safety Escrow' : 'Wallet Transfer'}
            </span>
            <span className="row" style={{ gap: 5, fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.dot }} />
              {st.label}
            </span>
          </div>

          <div
            className="tabular"
            style={{ fontSize: 23, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--ink-primary)', marginTop: 8 }}
          >
            {formatNgn(meta.amountNgn || escrow?.amount_ngn || 0)}
          </div>

          {meta.note && (
            <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 4, lineHeight: 1.4 }}>
              {meta.note}
            </div>
          )}

          {isEscrow && (status === 'HELD' || status === 'DELIVERED') && (
            <div className="muted" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.4 }}>
              {isPayer
                ? status === 'DELIVERED'
                  ? 'Marked done by provider. Confirm to release funds.'
                  : 'Locked safely in escrow until service is confirmed.'
                : status === 'DELIVERED'
                  ? 'Awaiting payer confirmation to release to your wallet.'
                  : 'Secured in escrow. Mark done once service is rendered.'}
            </div>
          )}

          {escrow && isPayer && (status === 'HELD' || status === 'DELIVERED') && (
            <div className="row" style={{ gap: 6, marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-safe btn-sm"
                style={{ height: 32, fontSize: 12, flex: 1, borderRadius: 999 }}
                disabled={busy}
                onClick={() => handleEscrowAction(escrow.id, 'release')}
              >
                <CheckCircle2 size={13} /> Release
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ height: 32, fontSize: 12, borderRadius: 999, color: 'var(--sos-crimson)' }}
                disabled={busy}
                onClick={() => handleEscrowAction(escrow.id, 'dispute')}
              >
                Dispute
              </button>
            </div>
          )}

          {escrow && isRecipient && status === 'HELD' && (
            <div className="row" style={{ gap: 6, marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ height: 32, fontSize: 12, flex: 1, borderRadius: 999 }}
                disabled={busy}
                onClick={() => handleEscrowAction(escrow.id, 'deliver')}
              >
                <Check size={13} /> Mark Done
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ height: 32, fontSize: 12, borderRadius: 999 }}
                disabled={busy}
                onClick={() => handleEscrowAction(escrow.id, 'refund')}
              >
                Refund
              </button>
            </div>
          )}

          {escrow && isRecipient && status === 'DELIVERED' && (
            <div className="row" style={{ gap: 6, marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ height: 30, fontSize: 11.5, flex: 1, borderRadius: 999 }}
                disabled={busy}
                onClick={() => handleEscrowAction(escrow.id, 'refund')}
              >
                Refund Payer
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ height: 30, fontSize: 11.5, borderRadius: 999, color: 'var(--sos-crimson)' }}
                disabled={busy}
                onClick={() => handleEscrowAction(escrow.id, 'dispute')}
              >
                Dispute
              </button>
            </div>
          )}

          {meta.reference && (
            <div
              className="tabular muted"
              style={{
                fontSize: 10.5,
                marginTop: 8,
                paddingTop: 7,
                borderTop: '1px solid var(--border-hairline)',
                display: 'flex',
                justifyContent: 'space-between',
              }}
            >
              <span>Ref {meta.reference}</span>
              <span>Boo Pay</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderSharedPost = (m: DirectMessage, mine: boolean, isSelected: boolean, sameAsPrev = false) => {
    let snap: {
      postId?: string;
      authorAlias?: string;
      authorUsername?: string;
      authorAvatar?: string;
      authorKyc?: string;
      authorOrgVerified?: boolean;
      authorAffiliatedOrg?: AffiliatedOrg | null;
      content?: string;
      subscribersOnly?: boolean;
      mediaUrl?: string;
      mediaType?: 'image' | 'video' | '';
      mediaCount?: number;
    } = {};
    try {
      snap = JSON.parse(m.media_data || '{}');
    } catch {
      snap = {};
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>
        <div
          className={`chat-card-shell ${!sameAsPrev ? (mine ? 'media-tail-mine' : 'media-tail-theirs') : ''} ${isSelected ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          onClick={(e) => {
            if (selectMode) return;
            e.stopPropagation();
            if (snap.postId) onOpenPost(snap.postId);
          }}
          style={{ cursor: 'pointer' }}
        >
          {/* Optional full-bleed top media thumbnail */}
          {snap.mediaUrl && !snap.subscribersOnly && (
            <div style={{ position: 'relative', width: '100%', height: 152, background: '#000000', overflow: 'hidden' }}>
              {snap.mediaType === 'video' ? (
                <XVideoPlayer src={snap.mediaUrl} mode="inline" />
              ) : (
                <img
                  src={snap.mediaUrl}
                  alt="Shared post media"
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
              {(snap.mediaCount ?? 0) > 1 && (
                <span
                  className="tabular"
                  style={{
                    position: 'absolute',
                    top: 8,
                    right: 8,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'rgba(0,0,0,0.68)',
                    color: '#FFFFFF',
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  1 / {snap.mediaCount}
                </span>
              )}
            </div>
          )}

          <div style={{ padding: '10px 12px' }}>
            <div
              className="row"
              style={{ gap: 6, minWidth: 0, cursor: snap.authorUsername ? 'pointer' : 'default' }}
              onClick={(e) => {
                if (!snap.authorUsername) return;
                e.stopPropagation();
                onOpenProfile(snap.authorUsername);
              }}
            >
              <Avatar name={snap.authorAlias || 'User'} avatarUrl={snap.authorAvatar} size={22} />
              <strong style={{ fontSize: 13, color: 'var(--ink-primary)', flexShrink: 0, whiteSpace: 'nowrap' }}>
                {snap.authorAlias || 'Post'}
              </strong>
              {(snap.authorKyc === 'VERIFIED' || snap.authorOrgVerified) && (
                <VerifiedBadge size={12} isOrg={Boolean(snap.authorOrgVerified)} />
              )}
              {snap.authorAffiliatedOrg && (
                <AffiliateBadge org={snap.authorAffiliatedOrg} size={12} />
              )}
              {snap.authorUsername && (
                <span className="muted" style={{ fontSize: 12, minWidth: 0, flexShrink: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  @{snap.authorUsername}
                </span>
              )}
            </div>

            {snap.subscribersOnly ? (
              <div className="row muted" style={{ gap: 5, fontSize: 12.5, marginTop: 7 }}>
                <Lock size={12} /> Subscribers-only post
              </div>
            ) : snap.content ? (
              <div
                style={{
                  fontSize: 13.5,
                  lineHeight: 1.42,
                  color: 'var(--ink-primary)',
                  marginTop: 6,
                  display: '-webkit-box',
                  WebkitLineClamp: 3,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                }}
              >
                {snap.content}
              </div>
            ) : null}

            <div
              className="row-between muted"
              style={{
                fontSize: 11.5,
                fontWeight: 500,
                marginTop: 8,
                paddingTop: 7,
                borderTop: '1px solid var(--border-hairline)',
              }}
            >
              <span>Shared post</span>
              <ChevronRight size={13} />
            </div>
          </div>
        </div>

        {m.body && (
          <div className={`chat-bubble ${mine ? 'mine' : 'theirs'}`} style={{ marginTop: 2 }}>
            <div style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
              <RichPostText text={m.body} onOpenProfile={onOpenProfile} />
            </div>
          </div>
        )}
      </div>
    );
  };

  if (activeGroupId) {
    return (
      <GroupChatView
        groupId={activeGroupId}
        currentUser={user}
        vpStyle={vpStyle}
        onBack={() => {
          setActiveGroupId(null);
          loadThreads().catch(() => {});
        }}
        onOpenProfile={onOpenProfile}
        onShareLinkAsPost={onShareGroupLink}
        onToast={onToast}
      />
    );
  }

  if (activePeerId && peerInfo) {
    return (
      <div
        className="chat-screen"
        style={vpStyle.height ? { height: `${vpStyle.height}px`, top: `${vpStyle.top ?? 0}px` } : undefined}
      >
        {showDetails ? (
          /* ===================================================================
             CONVERSATION DETAILS SCREEN (Shared Media, Pay, Profile, Report, Block)
             =================================================================== */
          <>
            <div className="chat-header">
              <div className="row" style={{ gap: 8 }}>
                <button
                  id="btn-details-back"
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Back to chat"
                  onClick={() => setShowDetails(false)}
                >
                  <ArrowLeft size={18} />
                </button>
                <span style={{ fontWeight: 600, fontSize: 16 }}>Details</span>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto' }}>
              {/* Centered Peer Summary */}
              <div style={{ padding: '24px 16px 18px', textAlign: 'center', borderBottom: '1px solid var(--border-hairline)' }}>
                <div style={{ display: 'inline-block' }}>
                  <Avatar name={peerInfo.display_alias} avatarUrl={peerInfo.avatar_url} size={74} />
                </div>
                <div className="row" style={{ justifyContent: 'center', gap: 5, marginTop: 10 }}>
                  <strong style={{ fontSize: 19 }}>{peerInfo.display_alias}</strong>
                  {(peerInfo.kyc_status === 'VERIFIED' || peerInfo.org_verified) && (
                    <VerifiedBadge size={16} isOrg={Boolean(peerInfo.org_verified)} />
                  )}
                  {peerInfo.affiliated_org && <AffiliateBadge org={peerInfo.affiliated_org} size={15} />}
                </div>
                <div className="muted" style={{ fontSize: 13.5, marginTop: 2 }}>@{peerInfo.username}</div>
                {peerInfo.precise_location && (
                  <div className="row muted" style={{ justifyContent: 'center', gap: 4, fontSize: 12.5, marginTop: 6 }}>
                    <MapPin size={12} /> {peerInfo.precise_location}
                  </div>
                )}

                {/* Quick Action Row: Profile · Pay · Book */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 18 }}>
                  <button
                    id="btn-details-profile"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setShowDetails(false);
                      onOpenProfile(peerInfo.username);
                    }}
                  >
                    <UserIcon size={14} /> Profile
                  </button>
                  <button
                    id="btn-details-pay"
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isBlockedByMe || hasBlockedMe}
                    onClick={openPayModal}
                  >
                    <Gift size={14} /> Gift
                  </button>
                  <button
                    id="btn-details-book"
                    type="button"
                    className="btn btn-safe btn-sm"
                    onClick={() => {
                      setShowDetails(false);
                      onBookWithUser(peerInfo.id);
                    }}
                  >
                    <CalendarCheck size={14} /> Check-In
                  </button>
                </div>
              </div>

              {/* Shared Media & Voice Notes */}
              <div className="underline-tabs static-tabs">
                <button
                  type="button"
                  className={`underline-tab ${detailsMediaTab === 'media' ? 'active' : ''}`}
                  onClick={() => setDetailsMediaTab('media')}
                >
                  Media ({sharedVisualMedia.length})
                </button>
                <button
                  type="button"
                  className={`underline-tab ${detailsMediaTab === 'voice' ? 'active' : ''}`}
                  onClick={() => setDetailsMediaTab('voice')}
                >
                  Voice notes ({sharedVoiceNotes.length})
                </button>
              </div>

              <div style={{ padding: 14, borderBottom: '1px solid var(--border-hairline)' }}>
                {detailsMediaTab === 'media' ? (
                  sharedVisualMedia.length === 0 ? (
                    <div className="muted" style={{ textAlign: 'center', padding: '18px 0', fontSize: 13 }}>
                      No photos or videos shared in this chat yet.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                      {sharedVisualMedia.map((m) =>
                        m.media_type === 'image' ? (
                          <img
                            key={m.id}
                            src={m.media_data}
                            alt="Shared media"
                            style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 8 }}
                          />
                        ) : (
                          <video
                            key={m.id}
                            src={m.media_data}
                            controls
                            playsInline
                            style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 8 }}
                          />
                        )
                      )}
                    </div>
                  )
                ) : sharedVoiceNotes.length === 0 ? (
                  <div className="muted" style={{ textAlign: 'center', padding: '18px 0', fontSize: 13 }}>
                    No voice notes shared in this chat yet.
                  </div>
                ) : (
                  <div className="form-stack" style={{ gap: 10 }}>
                    {sharedVoiceNotes.map((m) => (
                      <div key={m.id} className="card-subtle" style={{ padding: 10 }}>
                        <div className="row-between" style={{ fontSize: 12, marginBottom: 6 }}>
                          <strong>{m.sender_id === user.id ? 'You' : peerInfo.display_alias}</strong>
                          <span className="muted tabular">{formatMessageTime(m.created_at)}</span>
                        </div>
                        <audio src={m.media_data} controls style={{ width: '100%', height: 34 }} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Disappearing Messages Setting (DM) */}
              <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-hairline)' }}>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <span className="row" style={{ gap: 8, fontSize: 13.5, fontWeight: 600 }}>
                    <Clock size={15} color="#10B981" /> Disappearing messages
                  </span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {disappearingSeconds === 86400 ? '24h' : disappearingSeconds === 604800 ? '7d' : disappearingSeconds === 2592000 ? '30d' : 'Off'}
                  </span>
                </div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { sec: 0, label: 'Off' },
                    { sec: 86400, label: '24h' },
                    { sec: 604800, label: '7 days' },
                    { sec: 2592000, label: '30 days' },
                  ].map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      className={`btn btn-sm ${disappearingSeconds === opt.sec ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ borderRadius: 999, height: 28, fontSize: 12 }}
                      onClick={async () => {
                        if (!activePeerId) return;
                        try {
                          await apiRequest(`/api/messages/thread/${encodeURIComponent(activePeerId)}/settings`, {
                            method: 'PUT',
                            body: { disappearingSeconds: opt.sec },
                          });
                          setDisappearingSeconds(opt.sec);
                          onToast(opt.sec === 0 ? 'Disappearing messages turned off.' : `Messages will disappear after ${opt.label}.`);
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Unable to update setting.', true);
                        }
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Privacy & Safety Actions: Report & Block */}
              <div style={{ padding: '8px 10px 24px' }}>
                <button
                  id="btn-report-user"
                  type="button"
                  className="drawer-item danger"
                  onClick={() => setShowReportModal(true)}
                >
                  <span className="drawer-item-left"><Flag size={17} /> Report @{peerInfo.username}</span>
                </button>
                <button
                  id="btn-block-user"
                  type="button"
                  className="drawer-item danger"
                  onClick={handleToggleBlock}
                >
                  <span className="drawer-item-left">
                    <Ban size={17} /> {isBlockedByMe ? `Unblock @${peerInfo.username}` : `Block @${peerInfo.username}`}
                  </span>
                </button>
              </div>
            </div>
          </>
        ) : (
          /* ===================================================================
             ACTIVE CHAT SCREEN
             =================================================================== */
          <>
            {selectMode ? (
              <div className="chat-header">
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => {
                      setSelectMode(false);
                      setSelectedIds([]);
                    }}
                  >
                    <X size={18} />
                  </button>
                  <strong>{selectedIds.length} selected</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={selectedIds.length === 0}
                  onClick={handleBulkDelete}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            ) : searchOpen ? (
              <div className="chat-header" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Close message search"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchQuery('');
                    setSearchMatchIdx(0);
                  }}
                >
                  <ArrowLeft size={18} />
                </button>
                <div
                  className="row"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 999,
                    padding: '0 10px',
                    height: 36,
                    gap: 6,
                  }}
                >
                  <Search size={14} className="muted" />
                  <input
                    type="text"
                    autoFocus
                    placeholder="Search messages…"
                    value={searchQuery}
                    onChange={(e) => {
                      const q = e.target.value;
                      setSearchQuery(q);
                      const needle = q.trim().toLowerCase();
                      if (!needle) {
                        setSearchMatchIdx(0);
                        return;
                      }
                      const matches = displayedMessages.filter(
                        (m) => !m.deleted_for_everyone && (m.body || '').toLowerCase().includes(needle)
                      );
                      if (matches.length > 0) {
                        const lastIdx = matches.length - 1;
                        setSearchMatchIdx(lastIdx);
                        jumpToMessage(matches[lastIdx].id);
                      } else {
                        setSearchMatchIdx(0);
                      }
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--ink-primary)',
                      fontSize: 13.5,
                      outline: 'none',
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchMatchIdx(0);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ink-muted)',
                        padding: 2,
                        display: 'grid',
                        placeItems: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                {(() => {
                  const needle = searchQuery.trim().toLowerCase();
                  const matches = needle
                    ? displayedMessages.filter(
                        (m) => !m.deleted_for_everyone && (m.body || '').toLowerCase().includes(needle)
                      )
                    : [];
                  const safeIdx = matches.length > 0 ? Math.min(searchMatchIdx, matches.length - 1) : 0;
                  return (
                    <div className="row" style={{ gap: 2, flexShrink: 0 }}>
                      {needle && (
                        <span className="muted tabular" style={{ fontSize: 11.5, marginRight: 2 }}>
                          {matches.length > 0 ? `${safeIdx + 1}/${matches.length}` : '0/0'}
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label="Previous match"
                        disabled={matches.length === 0}
                        onClick={() => {
                          if (matches.length === 0) return;
                          const prevIdx = (safeIdx - 1 + matches.length) % matches.length;
                          setSearchMatchIdx(prevIdx);
                          jumpToMessage(matches[prevIdx].id);
                        }}
                      >
                        <ChevronUp size={18} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label="Next match"
                        disabled={matches.length === 0}
                        onClick={() => {
                          if (matches.length === 0) return;
                          const nextIdx = (safeIdx + 1) % matches.length;
                          setSearchMatchIdx(nextIdx);
                          jumpToMessage(matches[nextIdx].id);
                        }}
                      >
                        <ChevronDown size={18} />
                      </button>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="chat-header">
                <div className="row" style={{ gap: 8, minWidth: 0, overflow: 'hidden', flex: 1 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label="Back to messages"
                    onClick={() => {
                      setActivePeerId(null);
                      setPeerInfo(null);
                      setEditingMsg(null);
                      setPendingMedia(null);
                      setSearchOpen(false);
                      setSearchQuery('');
                      loadThreads().catch(() => {});
                    }}
                  >
                    <ArrowLeft size={18} />
                  </button>
                  {/* Clicking avatar/name opens Conversation Details (not public profile directly) */}
                  <button
                    id="btn-open-chat-details"
                    type="button"
                    className="row"
                    style={{
                      gap: 10,
                      minWidth: 0,
                      overflow: 'hidden',
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                    onClick={() => setShowDetails(true)}
                  >
                    <Avatar name={peerInfo.display_alias} avatarUrl={peerInfo.avatar_url} size={36} />
                    <div style={{ minWidth: 0, overflow: 'hidden' }}>
                      <div className="row" style={{ gap: 4 }}>
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: 14.5,
                            color: 'var(--ink-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {peerInfo.display_alias}
                        </span>
                        {(peerInfo.kyc_status === 'VERIFIED' || peerInfo.org_verified) && (
                          <VerifiedBadge size={13} isOrg={Boolean(peerInfo.org_verified)} />
                        )}
                        {peerInfo.affiliated_org && <AffiliateBadge org={peerInfo.affiliated_org} size={13} />}
                      </div>
                      <div
                        className={peerTyping ? undefined : 'muted'}
                        style={{
                          fontSize: 12,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          color: peerTyping ? '#10B981' : undefined,
                          fontWeight: peerTyping ? 600 : undefined,
                        }}
                      >
                        {peerTyping ? 'typing…' : `@${peerInfo.username}`}
                      </div>
                    </div>
                  </button>
                </div>

                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label="Search messages"
                    title="Search messages"
                    onClick={() => {
                      setSearchOpen(true);
                      setSearchQuery('');
                      setSearchMatchIdx(0);
                    }}
                  >
                    <Search size={18} />
                  </button>
                  <button
                    id="btn-chat-pay"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={isBlockedByMe || hasBlockedMe}
                    onClick={openPayModal}
                  >
                    <Gift size={13} /> Gift
                  </button>
                  {peerInfo.role === 'provider' && (
                    <button
                      type="button"
                      className="btn btn-safe btn-sm"
                      onClick={() => onBookWithUser(peerInfo.id)}
                    >
                      <CalendarCheck size={13} /> Check-In
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Pinned Message #1..#5 Banner */}
            {pinnedMessages.length > 0 && (() => {
              const cur = pinnedMessages[pinIndex % pinnedMessages.length];
              return (
                <div
                  className="row-between clickable"
                  onClick={() => {
                    if (pinnedMessages.length > 1) setPinIndex((i) => (i + 1) % pinnedMessages.length);
                    else setMenuMsg(cur);
                  }}
                  style={{
                    padding: '8px 14px',
                    borderBottom: '1px solid var(--border-hairline)',
                    background: 'var(--bg-subtle)',
                    gap: 10,
                    flexShrink: 0,
                  }}
                >
                  <div style={{ borderLeft: '3px solid #10B981', paddingLeft: 10, minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#10B981' }}>
                      Pinned message #{(pinIndex % pinnedMessages.length) + 1}
                      {pinnedMessages.length > 1 ? ` of ${pinnedMessages.length}` : ''}
                    </div>
                    <div className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {cur.body || (cur.media_type === 'image' ? 'Photo / GIF' : 'Media')}
                    </div>
                  </div>
                  <Pin size={14} className="muted" />
                </div>
              );
            })()}

            {/* Message Stream */}
            <div
              ref={chatListRef}
              className="chat-list"
              onScroll={(e) => {
                const el = e.currentTarget;
                const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                setShowScrollDown(distFromBottom > 140);
              }}
            >
              {displayedMessages.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: '52px 20px', fontSize: 13.5, lineHeight: 1.5 }}>
                  <div style={{ fontWeight: 600, color: 'var(--ink-primary)', marginBottom: 4 }}>
                    {peerInfo.display_alias}
                  </div>
                  Say hi to start the conversation. Tap their name above for media, payment, or safety options.
                </div>
              ) : (
                displayedMessages.map((m, idx) => {
                  const localStatus = (m as { localStatus?: 'sending' | 'failed' }).localStatus;
                  const mine = m.sender_id === user.id;
                  const isSelected = selectedIds.includes(m.id);
                  const isEditingThis = editingMsg?.id === m.id;
                  const isStandaloneCard = m.media_type === 'payment' || m.media_type === 'shared_post';

                  const prev = idx > 0 ? displayedMessages[idx - 1] : null;
                  const next = idx < displayedMessages.length - 1 ? displayedMessages[idx + 1] : null;
                  const prevDate = prev ? formatChatDateLabel(prev.created_at) : '';
                  const currDate = formatChatDateLabel(m.created_at);
                  const showDateDivider = !prev || prevDate !== currDate;

                  const sameAsPrev =
                    Boolean(prev) &&
                    !showDateDivider &&
                    !isStandaloneCard &&
                    prev!.media_type !== 'payment' &&
                    prev!.media_type !== 'shared_post' &&
                    prev!.sender_id === m.sender_id &&
                    new Date(m.created_at).getTime() - new Date(prev!.created_at).getTime() < 3 * 60 * 1000;

                  const sameAsNext =
                    Boolean(next) &&
                    formatChatDateLabel(next!.created_at) === currDate &&
                    !isStandaloneCard &&
                    next!.media_type !== 'payment' &&
                    next!.media_type !== 'shared_post' &&
                    next!.sender_id === m.sender_id &&
                    new Date(next!.created_at).getTime() - new Date(m.created_at).getTime() < 3 * 60 * 1000;

                  const grpClass =
                    sameAsPrev && sameAsNext
                      ? 'grp-mid'
                      : sameAsPrev
                        ? 'grp-last'
                        : sameAsNext
                          ? 'grp-first'
                          : '';

                  const isMediaOnly =
                    (m.media_type === 'image' || m.media_type === 'video') &&
                    Boolean(m.media_data) &&
                    !m.body;
                  const hasLinkPreview =
                    !m.deleted_for_everyone &&
                    !m.media_data &&
                    Boolean(extractFirstExternalUrl(m.body));
                  const isLastMsg = !next;
                  const showMetaRow =
                    isLastMsg ||
                    expandedTimeId === m.id ||
                    localStatus === 'sending' ||
                    localStatus === 'failed';

                  const isSwipingThis = swipeMsgId === m.id && swipeOffset < 0;
                  const isHighlighted = highlightedMsgId === m.id;
                  const swipeProgress = isSwipingThis ? Math.min(1, Math.abs(swipeOffset) / 44) : 0;

                  return (
                    <div key={m.id} style={{ display: 'contents' }}>
                      {showDateDivider && <div className="chat-date-divider">{currDate}</div>}
                      <div
                        ref={(el) => {
                          msgRefs.current[m.id] = el;
                        }}
                        className={`chat-row ${mine ? 'mine' : 'theirs'} ${sameAsPrev ? 'grouped' : ''}`}
                        style={{
                          position: 'relative',
                          borderRadius: 14,
                          background: isHighlighted ? 'rgba(16, 185, 129, 0.16)' : 'transparent',
                          transition: 'background 0.35s ease',
                        }}
                        onTouchStart={(e) => {
                          startLongPress(m);
                          if (selectMode) return;
                          const touch = e.touches[0];
                          if (!touch) return;
                          swipeStartRef.current = { id: m.id, x: touch.clientX, y: touch.clientY };
                        }}
                        onTouchMove={(e) => {
                          const start = swipeStartRef.current;
                          if (!start || start.id !== m.id || selectMode) {
                            clearLongPress();
                            return;
                          }
                          const touch = e.touches[0];
                          if (!touch) return;
                          const dx = touch.clientX - start.x;
                          const dy = touch.clientY - start.y;

                          if (!start.locked) {
                            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                              if (dx < -6 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                                start.locked = 'h';
                                clearLongPress();
                              } else {
                                start.locked = 'v';
                                clearLongPress();
                              }
                            }
                          }

                          if (start.locked === 'h') {
                            const clamped = Math.max(-66, Math.min(0, dx * 0.85));
                            setSwipeMsgId(m.id);
                            setSwipeOffset(clamped);
                            if (clamped <= -44 && !start.vibrated) {
                              start.vibrated = true;
                              if (navigator.vibrate) navigator.vibrate(12);
                            }
                          }
                        }}
                        onTouchEnd={() => {
                          clearLongPress();
                          const start = swipeStartRef.current;
                          if (start && start.id === m.id && start.locked === 'h' && swipeOffset <= -42) {
                            startReplyingTo(m);
                          }
                          swipeStartRef.current = null;
                          setSwipeMsgId(null);
                          setSwipeOffset(0);
                        }}
                        onTouchCancel={() => {
                          clearLongPress();
                          swipeStartRef.current = null;
                          setSwipeMsgId(null);
                          setSwipeOffset(0);
                        }}
                        onMouseDown={() => startLongPress(m)}
                        onMouseUp={clearLongPress}
                        onMouseLeave={clearLongPress}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setMenuMsg(m);
                        }}
                        onClick={() => {
                          if (selectMode) {
                            if (!localStatus) toggleSelectId(m.id);
                            return;
                          }
                          if (localStatus === 'failed') {
                            handleRetryMessage(m.id);
                            return;
                          }
                          setExpandedTimeId((prev) => (prev === m.id ? null : m.id));
                        }}
                      >
                        {/* Slide-left reply icon indicator */}
                        {isSwipingThis && (
                          <div
                            style={{
                              position: 'absolute',
                              right: 8,
                              top: '50%',
                              transform: `translateY(-50%) scale(${0.65 + swipeProgress * 0.35})`,
                              opacity: swipeProgress,
                              width: 30,
                              height: 30,
                              borderRadius: '50%',
                              background: swipeProgress >= 1 ? '#10b981' : 'rgba(16, 185, 129, 0.16)',
                              color: swipeProgress >= 1 ? '#ffffff' : '#10b981',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              pointerEvents: 'none',
                              transition: 'background 0.12s ease, color 0.12s ease',
                            }}
                          >
                            <Reply size={15} />
                          </div>
                        )}

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: mine ? 'flex-end' : 'flex-start',
                            maxWidth: '100%',
                            transform: isSwipingThis ? `translateX(${swipeOffset}px)` : 'translateX(0)',
                            transition: isSwipingThis ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
                          }}
                        >
                          {m.media_type === 'payment' ? (
                            renderPaymentReceipt(m, isSelected)
                          ) : m.media_type === 'shared_post' ? (
                            renderSharedPost(m, mine, isSelected, sameAsPrev)
                          ) : (
                            (() => {
                              const hasTopMedia =
                                !m.reply_to &&
                                (isMediaOnly ||
                                  hasLinkPreview ||
                                  ((m.media_type === 'image' || m.media_type === 'video') && Boolean(m.media_data)));
                              const useMediaTail = !sameAsPrev && hasTopMedia;
                              return (
                            <div style={{ position: 'relative', maxWidth: '100%' }}>
                              {!sameAsPrev && !hasTopMedia && (
                                <svg
                                  viewBox="0 0 9 13"
                                  width="9"
                                  height="13"
                                  aria-hidden="true"
                                  style={{
                                    position: 'absolute',
                                    top: 0,
                                    ...(mine ? { right: -7.5 } : { left: -7.5, transform: 'scaleX(-1)' }),
                                    fill: mine ? 'var(--bubble-mine-bg)' : 'var(--bg-subtle)',
                                    pointerEvents: 'none',
                                    zIndex: 1,
                                  }}
                                >
                                  <path d="M0 0h7.4c1.15 0 1.72 1.38.92 2.2L0 11.4V0z" />
                                </svg>
                              )}
                            <div
                              className={`chat-bubble ${mine ? 'mine' : 'theirs'} ${grpClass} ${isMediaOnly && !m.reply_to ? 'media-only' : hasLinkPreview ? 'has-link-preview' : (m.media_type === 'image' || m.media_type === 'video') && m.media_data ? 'has-media' : ''} ${useMediaTail ? (mine ? 'media-tail-mine' : 'media-tail-theirs') : ''} ${isSelected ? 'selected' : ''}`}
                              style={{
                                ...(isEditingThis || isHighlighted ? { boxShadow: '0 0 0 2px var(--safe-emerald)' } : {}),
                                ...((m.media_type === 'image' || m.media_type === 'video') && m.media_data && !(isMediaOnly && !m.reply_to)
                                  ? { maxWidth: 260 }
                                  : {}),
                              }}
                            >

                              {m.reply_to && (
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => {
                                    if (selectMode) return;
                                    e.stopPropagation();
                                    jumpToMessage(m.reply_to!.id);
                                  }}
                                  style={{
                                    margin: (m.media_type === 'image' || m.media_type === 'video') && m.media_data ? '6px 8px' : '0 0 6px',
                                    padding: '6px 9px',
                                    borderRadius: 9,
                                    borderLeft: mine ? '3px solid rgba(255,255,255,0.85)' : '3px solid #10b981',
                                    background: mine ? 'rgba(0, 0, 0, 0.16)' : 'rgba(16, 185, 129, 0.1)',
                                    cursor: 'pointer',
                                    maxWidth: '100%',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: 11.5,
                                      fontWeight: 700,
                                      color: mine ? '#ffffff' : '#10b981',
                                      marginBottom: 2,
                                    }}
                                  >
                                    {m.reply_to.sender_id === user.id ? 'You' : peerInfo.display_alias}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 12,
                                      opacity: mine ? 0.88 : 0.78,
                                      display: '-webkit-box',
                                      WebkitLineClamp: 2,
                                      WebkitBoxOrient: 'vertical',
                                      overflow: 'hidden',
                                      wordBreak: 'break-word',
                                    }}
                                  >
                                    {getReplyPreviewText(m.reply_to)}
                                  </div>
                                </div>
                              )}

                              {m.deleted_for_everyone ? (
                                <div className="row" style={{ gap: 6, fontStyle: 'italic', opacity: 0.78, fontSize: 13.5 }}>
                                  <Ban size={13} />
                                  <span>{mine ? 'You deleted this message' : 'This message was deleted'}</span>
                                </div>
                              ) : (
                                <>
                                  {m.media_type === 'image' && m.media_data && (
                                    <img
                                      src={m.media_data}
                                      alt="Sent photo"
                                      className="chat-media-img"
                                      style={{
                                        cursor: 'zoom-in',
                                        borderRadius: useMediaTail ? 0 : isMediaOnly && !m.reply_to ? 13 : 0,
                                      }}
                                      onClick={(e) => {
                                        if (selectMode) return;
                                        e.stopPropagation();
                                        setLightboxImg(m.media_data || null);
                                      }}
                                    />
                                  )}
                                  {m.media_type === 'video' && m.media_data && (
                                    <div
                                      style={{
                                        width: 260,
                                        maxWidth: '100%',
                                        height: 220,
                                        borderRadius: useMediaTail ? 0 : isMediaOnly && !m.reply_to ? 13 : 0,
                                        overflow: 'hidden',
                                        background: '#000000',
                                      }}
                                    >
                                      <XVideoPlayer src={m.media_data} mode="inline" />
                                    </div>
                                  )}
                                  {m.media_type === 'voice' && m.media_data && (
                                    <div style={{ marginBottom: m.body ? 4 : 0 }}>
                                      <VoiceNotePlayer
                                        src={m.media_data}
                                        durationSec={m.duration_sec}
                                        isMine={mine}
                                        avatarName={mine ? user.display_alias : peerInfo.display_alias}
                                        avatarUrl={mine ? user.avatar_url : peerInfo.avatar_url}
                                      />
                                    </div>
                                  )}
                                  {m.body && (
                                    <ChatRichBody
                                      text={m.body}
                                      onDarkBubble={mine}
                                      onOpenProfile={onOpenProfile}
                                      hasAboveMedia={(m.media_type === 'image' || m.media_type === 'video') && Boolean(m.media_data)}
                                    />
                                  )}
                                </>
                              )}
                            </div>
                            </div>
                              );
                            })()
                          )}

                          {showMetaRow && (
                            <div
                              className="chat-meta-row tabular"
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: mine ? 'flex-end' : 'flex-start',
                                gap: 5,
                                marginTop: 4,
                                fontSize: 11,
                                color: 'var(--ink-muted)',
                              }}
                            >
                              {localStatus === 'failed' ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRetryMessage(m.id);
                                  }}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    padding: 0,
                                    color: 'var(--sos-crimson)',
                                    fontSize: 11.5,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Failed · Tap to retry
                                </button>
                              ) : (
                                <>
                                  {m.edited_at && <span style={{ fontStyle: 'italic' }}>Edited ·</span>}
                                  <span>{formatMessageTime(m.created_at)}</span>
                                  {mine && (
                                    <span
                                      style={{
                                        fontWeight: 600,
                                        color: m.is_read ? 'var(--safe-emerald)' : 'var(--ink-muted)',
                                      }}
                                    >
                                      · {localStatus === 'sending' ? 'Sending…' : m.is_read ? 'Seen' : 'Delivered'}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                          <MessageReactionPills
                            reactions={m.reactions}
                            customEmojis={customEmojis}
                            align={mine ? 'right' : 'left'}
                            onToggle={(emoji) => void handleToggleDmReaction(m.id, emoji)}
                            onOpenDetails={() => void openDmReactionDetails(m)}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {peerTyping && <TypingBubble />}
              <div ref={endRef} />
            </div>

            {/* Clean Full-Screen Chat Photo Lightbox */}
            {lightboxImg && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Full-screen chat photo"
                onClick={() => setLightboxImg(null)}
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: 200,
                  background: 'rgba(0, 0, 0, 0.96)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 16,
                }}
              >
                <button
                  type="button"
                  aria-label="Close photo"
                  className="x-vid-clean-btn"
                  style={{ position: 'absolute', top: 'calc(var(--safe-top, 0px) + 14px)', left: 14, width: 36, height: 36 }}
                  onClick={() => setLightboxImg(null)}
                >
                  <X size={24} />
                </button>
                <img
                  src={lightboxImg}
                  alt="Full-size chat photo"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    maxWidth: '100vw',
                    maxHeight: '92dvh',
                    objectFit: 'contain',
                    borderRadius: 8,
                  }}
                />
              </div>
            )}

            {replyingTo && !editingMsg && (
              <div
                className="chat-banner"
                style={{
                  borderLeft: '3px solid #10b981',
                  padding: '8px 12px',
                  background: 'var(--bg-elevated)',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: 5, fontSize: 12, fontWeight: 700, color: '#10b981' }}>
                    <Reply size={12} />
                    <span>
                      Replying to {replyingTo.sender_id === user.id ? 'yourself' : peerInfo.display_alias}
                    </span>
                  </div>
                  <div
                    className="muted"
                    style={{
                      fontSize: 12.5,
                      marginTop: 2,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {getReplyPreviewText(replyingTo)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Cancel reply"
                  style={{ width: 28, height: 28 }}
                  onClick={() => setReplyingTo(null)}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {editingMsg && (
              <div
                className="chat-banner"
                style={{
                  borderLeft: '3px solid var(--safe-emerald)',
                  padding: '8px 12px',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--safe-emerald)' }}>
                    <Edit3 size={12} /> Editing message
                  </div>
                  <div
                    className="muted"
                    style={{
                      fontSize: 12.5,
                      marginTop: 2,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {editingMsg.body || 'Caption'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Cancel edit"
                  style={{ width: 28, height: 28 }}
                  onClick={() => {
                    setEditingMsg(null);
                    setDraft('');
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {pendingMedia && (
              <div className="chat-banner">
                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                  {pendingMedia.type === 'image' ? (
                    <img src={pendingMedia.dataUrl} alt="Preview" style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover' }} />
                  ) : (
                    <video src={pendingMedia.dataUrl} style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover' }} />
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {pendingMedia.name}
                  </span>
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  {pendingMedia.sourceFile && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 28, padding: '0 8px', fontSize: 12, color: 'var(--safe-emerald)', fontWeight: 700 }}
                      onClick={() => setStudioFile(pendingMedia.sourceFile || null)}
                    >
                      <Edit3 size={13} /> Edit
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost btn-icon" style={{ width: 28, height: 28 }} onClick={() => setPendingMedia(null)}>
                    <X size={15} />
                  </button>
                </div>
              </div>
            )}

            <VideoStudioModal
              open={Boolean(studioFile)}
              initialFile={studioFile}
              initialMusicTrack={studioFile === pendingMedia?.sourceFile ? pendingMedia?.musicTrack || null : null}
              initialDurationSec={studioFile === pendingMedia?.sourceFile ? pendingMedia?.durationSec || null : null}
              confirmLabel="Done"
              onClose={() => setStudioFile(null)}
              onComplete={handleDmStudioComplete}
              onToast={onToast}
            />

            <GifPickerModal
              open={gifPickerOpen}
              onClose={() => setGifPickerOpen(false)}
              onSelect={(choice) =>
                setPendingMedia({
                  type: choice.type,
                  dataUrl: choice.url,
                  name: choice.label || 'GIF',
                })
              }
              onToast={onToast}
            />

            <EmojiPickerModal
              open={emojiPickerOpen}
              currentUserId={user.id}
              onClose={() => {
                setEmojiPickerOpen(false);
                setReactTargetMsgId(null);
              }}
              onSelect={(token) => {
                if (reactTargetMsgId) {
                  const targetId = reactTargetMsgId;
                  setReactTargetMsgId(null);
                  setEmojiPickerOpen(false);
                  void handleToggleDmReaction(targetId, token);
                  return;
                }
                setDraft((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token} `);
              }}
              onToast={onToast}
            />

            <ReactionDetailsSheet
              open={Boolean(dmReactionDetailsMsg)}
              onClose={() => setDmReactionDetailsMsg(null)}
              reactions={dmReactionDetailsMsg?.reactions || []}
              reactors={dmReactionDetailsList}
              loading={dmReactionDetailsLoading}
              customEmojis={customEmojis}
              onOpenProfile={onOpenProfile}
              onRemoveMyReaction={(emoji) => {
                if (!dmReactionDetailsMsg) return;
                const targetId = dmReactionDetailsMsg.id;
                setDmReactionDetailsMsg(null);
                void handleToggleDmReaction(targetId, emoji);
              }}
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              style={{ display: 'none' }}
              onChange={handleFileSelected}
            />

            {showScrollDown && (
              <button
                type="button"
                aria-label="Scroll to latest message"
                onClick={() => {
                  endRef.current?.scrollIntoView({ behavior: 'smooth' });
                  setShowScrollDown(false);
                }}
                style={{
                  position: 'absolute',
                  right: 14,
                  bottom: recording ? 124 : 74,
                  zIndex: 25,
                  width: 38,
                  height: 38,
                  borderRadius: '50%',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--ink-primary)',
                  display: 'grid',
                  placeItems: 'center',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
                  cursor: 'pointer',
                }}
              >
                <ChevronsDown size={18} />
              </button>
            )}

            {/* Blocked Banner or Composer */}
            {isBlockedByMe || hasBlockedMe ? (
              <div className="chat-composer" style={{ justifyContent: 'space-between' }}>
                <span className="muted" style={{ fontSize: 13 }}>
                  {isBlockedByMe ? `You blocked @${peerInfo.username}.` : 'You cannot message this account.'}
                </span>
                {isBlockedByMe && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleToggleBlock}>
                    Unblock
                  </button>
                )}
              </div>
            ) : recording ? (
              <div
                style={{
                  padding: '10px 14px calc(10px + env(safe-area-inset-bottom))',
                  background: 'var(--bg-canvas)',
                  borderTop: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div className="row-between" style={{ gap: 12 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span
                      className="chat-recording-dot"
                      style={recordPaused ? { animation: 'none', opacity: 0.45 } : undefined}
                    />
                    <span className="tabular" style={{ fontWeight: 700, fontSize: 15 }}>
                      {formatTimer(recordSec)}
                    </span>
                  </div>
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                      gap: 3,
                      height: 20,
                      overflow: 'hidden',
                    }}
                  >
                    {Array.from({ length: 24 }, (_, i) => {
                      const active = !recordPaused && (i + recordSec) % 3 === 0;
                      const h = recordPaused ? 4 : active ? 16 : 6 + ((i * 5) % 9);
                      return (
                        <span
                          key={i}
                          style={{
                            width: 2.5,
                            height: h,
                            borderRadius: 99,
                            background: recordPaused ? 'var(--ink-muted)' : '#10B981',
                            opacity: recordPaused ? 0.4 : 0.85,
                            transition: 'height 180ms ease',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="row-between" style={{ gap: 10 }}>
                  <button
                    type="button"
                    aria-label="Discard voice note"
                    onClick={() => stopVoiceRecording(false)}
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'rgba(217, 45, 32, 0.14)',
                      color: '#F04438',
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Trash2 size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={togglePauseVoiceRecording}
                    style={{
                      flex: 1,
                      height: 40,
                      borderRadius: 999,
                      border: '1px solid var(--border-hairline)',
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                      fontSize: 13.5,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      cursor: 'pointer',
                    }}
                  >
                    {recordPaused ? <Mic size={16} /> : <Pause size={16} />}
                    <span>{recordPaused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Send voice note"
                    onClick={() => stopVoiceRecording(true)}
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: '50%',
                      border: 'none',
                      background: '#10B981',
                      color: '#FFFFFF',
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Send size={17} />
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ width: '100%' }}>
                <div style={{ padding: '0 8px' }}>
                  <MentionHashtagSuggest
                    trigger={detectTriggerToken(draft, textareaRef.current?.selectionStart ?? draft.length)}
                    onSelect={(rep, s, e) => {
                      const next = draft.slice(0, s) + rep + draft.slice(e);
                      setDraft(next);
                      window.requestAnimationFrame(() => {
                        const el = textareaRef.current;
                        if (el) {
                          el.focus();
                          const pos = s + rep.length;
                          el.setSelectionRange(pos, pos);
                        }
                      });
                    }}
                  />
                </div>
                <ComposerRichPreview text={draft} />
                <div className="chat-composer">
                {!editingMsg && (
                  <>
                    <button
                      id="btn-attach-media"
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="Attach image or video"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImageIcon size={19} />
                    </button>
                    <button
                      id="btn-attach-dm-gif"
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="Send GIF"
                      title="Send GIF"
                      onClick={() => setGifPickerOpen(true)}
                      style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--safe-emerald)' }}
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
                      aria-label="Insert emoji"
                      title="Insert emoji or custom live emoji"
                      onClick={() => setEmojiPickerOpen(true)}
                    >
                      <Smile size={18} />
                    </button>
                  </>
                )}
                <textarea
                  ref={(el) => {
                    textareaRef.current = el;
                    if (el) {
                      el.style.height = 'auto';
                      const next = Math.min(el.scrollHeight, 120);
                      el.style.height = `${next}px`;
                      el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden';
                    }
                  }}
                  id="input-chat-message"
                  className="chat-textarea"
                  rows={1}
                  placeholder={editingMsg ? 'Edit your message…' : 'Message…'}
                  value={draft}
                  onChange={(e) => {
                    const el = e.currentTarget;
                    el.style.height = 'auto';
                    const next = Math.min(el.scrollHeight, 120);
                    el.style.height = `${next}px`;
                    el.style.overflowY = el.scrollHeight > 120 ? 'auto' : 'hidden';
                    setDraft(el.value);
                  }}
                  enterKeyHint="enter"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && editingMsg) {
                      e.preventDefault();
                      setEditingMsg(null);
                      setDraft('');
                    }
                  }}
                />
                {editingMsg ? (
                  <button
                    id="btn-save-edit-chat"
                    type="button"
                    className="btn btn-safe btn-icon"
                    style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }}
                    disabled={sending || !draft.trim()}
                    aria-label="Save edited message"
                    onClick={handleSend}
                  >
                    <Check size={18} />
                  </button>
                ) : draft.trim() || pendingMedia ? (
                  <button
                    id="btn-send-chat"
                    type="button"
                    className="btn btn-primary btn-icon"
                    style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }}
                    disabled={sending}
                    aria-label="Send message"
                    onClick={handleSend}
                  >
                    <Send size={15} />
                  </button>
                ) : (
                  <button
                    id="btn-record-voice"
                    type="button"
                    className="btn btn-ghost btn-icon"
                    style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }}
                    aria-label="Record voice note"
                    onClick={startVoiceRecording}
                  >
                    <Mic size={19} />
                  </button>
                )}
                </div>
              </div>
            )}

            {/* Long-Press Message Action Sheet */}
            {menuMsg && (
              <div className="modal-backdrop" onClick={() => setMenuMsg(null)}>
                <div className="modal-sheet" style={{ padding: 12 }} onClick={(e) => e.stopPropagation()}>
                  {!menuMsg.deleted_for_everyone && (
                    <>
                      <QuickReactionBar
                        onPick={(em) => {
                          const targetId = menuMsg.id;
                          setMenuMsg(null);
                          void handleToggleDmReaction(targetId, em);
                        }}
                        onOpenMore={() => {
                          setReactTargetMsgId(menuMsg.id);
                          setMenuMsg(null);
                          setEmojiPickerOpen(true);
                        }}
                      />
                      <button
                        type="button"
                        className="drawer-item"
                        onClick={() => startReplyingTo(menuMsg)}
                      >
                        <span className="drawer-item-left"><Reply size={17} /> Reply</span>
                      </button>
                      <button
                        type="button"
                        className="drawer-item"
                        onClick={async () => {
                          const target = menuMsg;
                          setMenuMsg(null);
                          try {
                            if (target.is_pinned) {
                              await apiRequest(`/api/messages/${encodeURIComponent(target.id)}/pin`, { method: 'DELETE' });
                              onToast('Unpinned message.');
                            } else {
                              await apiRequest(`/api/messages/${encodeURIComponent(target.id)}/pin`, { method: 'POST' });
                              onToast('Pinned message.');
                            }
                            if (activePeerId) await loadChat(activePeerId);
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to update pin.', true);
                          }
                        }}
                      >
                        <span className="drawer-item-left">
                          <Pin size={17} /> {menuMsg.is_pinned ? 'Unpin message' : 'Pin message (max 5)'}
                        </span>
                      </button>
                      {menuMsg.body && menuMsg.media_type !== 'payment' && (
                        <button
                          type="button"
                          className="drawer-item"
                          onClick={() => {
                            navigator.clipboard?.writeText(menuMsg.body).catch(() => {});
                            setMenuMsg(null);
                            onToast('Copied.');
                          }}
                        >
                          <span className="drawer-item-left"><Copy size={17} /> Copy text</span>
                        </button>
                      )}
                      {menuMsg.sender_id === user.id &&
                        menuMsg.media_type !== 'voice' &&
                        menuMsg.media_type !== 'payment' &&
                        menuMsg.media_type !== 'shared_post' &&
                        Date.now() - new Date(menuMsg.created_at).getTime() <= 15 * 60 * 1000 && (
                          <button
                            type="button"
                            className="drawer-item"
                            onClick={() => startEditingMessage(menuMsg)}
                          >
                            <span className="drawer-item-left">
                              <Edit3 size={17} /> {menuMsg.media_type === 'text' ? 'Edit message' : 'Edit caption'}
                            </span>
                          </button>
                        )}
                    </>
                  )}
                  <button
                    type="button"
                    className="drawer-item"
                    onClick={() => {
                      setSelectMode(true);
                      setSelectedIds([menuMsg.id]);
                      setMenuMsg(null);
                    }}
                  >
                    <span className="drawer-item-left"><CheckSquare size={17} /> Select messages</span>
                  </button>
                  {!menuMsg.deleted_for_everyone && menuMsg.sender_id === user.id && (
                    <button
                      type="button"
                      className="drawer-item danger"
                      onClick={() => handleDeleteSingle(menuMsg, 'everyone')}
                    >
                      <span className="drawer-item-left"><Trash2 size={17} /> Delete for everyone</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="drawer-item danger"
                    onClick={() => handleDeleteSingle(menuMsg, 'me')}
                  >
                    <span className="drawer-item-left"><Trash2 size={17} /> Delete for me</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Modal: Direct In-Chat Gift */}
        {showPayModal && (
          <div className="modal-backdrop" onClick={() => setShowPayModal(false)}>
            <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
              <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>Gift {peerInfo.display_alias}</h2>
              <div className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
                Wallet balance: <strong className="tabular">{walletBalance !== null ? formatNgn(walletBalance) : '…'}</strong>
              </div>
              <form className="form-stack" onSubmit={handleSendPayment} autoComplete="off">
                <div className="field">
                  <label htmlFor="input-pay-amount">Amount (NGN)</label>
                  <input
                    id="input-pay-amount"
                    className="input tabular"
                    type="number"
                    min={1000}
                    step={500}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </div>
                <div className="row-wrap" style={{ gap: 6 }}>
                  {QUICK_PAY_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className={`btn btn-sm ${Number(payAmount) === amt ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setPayAmount(String(amt))}
                    >
                      {formatNgn(amt)}
                    </button>
                  ))}
                </div>
                <div className="field">
                  <label>Payment protection</label>
                  <Dropdown
                    id="dd-pay-mode"
                    value={payMode}
                    options={PAYMENT_MODES}
                    onChange={(v) => setPayMode(v as 'ESCROW' | 'INSTANT')}
                  />
                </div>
                <div className="field">
                  <label htmlFor="input-pay-note">What is this payment for? (optional)</label>
                  <input
                    id="input-pay-note"
                    className="input"
                    placeholder="e.g. Creator support"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                  />
                  <div className="row-wrap" style={{ gap: 6, marginTop: 6 }}>
                    {['Creator support', 'Collab / Shoot', 'Event / Meetup', 'Consultation'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={`btn btn-sm ${payNote === tag ? 'btn-safe' : 'btn-secondary'}`}
                        style={{ height: 26, fontSize: 11.5, padding: '0 10px', borderRadius: 999 }}
                        onClick={() => setPayNote(tag)}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid-2" style={{ marginTop: 6 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowPayModal(false)}>Cancel</button>
                  <button id="btn-confirm-pay" type="submit" className="btn btn-primary" disabled={paying}>
                    {paying ? 'Sending…' : `Gift ${formatNgn(Number(payAmount) || 0)}`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Report User */}
        {showReportModal && (
          <div className="modal-backdrop" onClick={() => setShowReportModal(false)}>
            <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
              <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>Report @{peerInfo.username}</h2>
              <p className="muted" style={{ fontSize: 13, margin: '0 0 14px' }}>
                Reports are confidential and reviewed by our safety team.
              </p>
              <form className="form-stack" onSubmit={handleSubmitReport}>
                <div className="field">
                  <label>Reason</label>
                  <Dropdown
                    id="dd-report-reason"
                    value={reportReason}
                    options={REPORT_REASONS}
                    onChange={setReportReason}
                  />
                </div>
                <div className="field">
                  <label htmlFor="input-report-details">Additional details (optional)</label>
                  <textarea
                    id="input-report-details"
                    className="textarea"
                    rows={3}
                    maxLength={500}
                    placeholder="Describe what happened…"
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                  />
                </div>
                <div className="grid-2" style={{ marginTop: 6 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowReportModal(false)}>Cancel</button>
                  <button id="btn-submit-report" type="submit" className="btn btn-danger" disabled={reporting}>
                    {reporting ? 'Submitting…' : 'Submit report'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  const isVerifiedUser = user.kyc_status === 'VERIFIED' || Boolean(user.org_verified);

  return (
    <div>
      <div className="row-between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
        <h1 className="page-title">Messages</h1>
        {isVerifiedUser && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ borderRadius: 999, height: 30, fontSize: 12.5 }}
            onClick={() => setCreateGroupOpen(true)}
          >
            <Plus size={14} /> New Group
          </button>
        )}
      </div>

      {groups.length > 0 && (
        <div>
          {groups.map((g) => (
            <div
              key={g.id}
              className="list-row clickable"
              onClick={() => setActiveGroupId(g.id)}
            >
              <div className="row" style={{ gap: 12 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    overflow: 'hidden',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {g.avatar_url ? (
                    <img src={g.avatar_url} alt={g.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Users size={19} color="#10B981" />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {g.name}
                    </strong>
                    <span className="muted" style={{ fontSize: 11.5, flexShrink: 0 }}>
                      {g.member_count} members
                    </span>
                  </div>
                  <div
                    className={g.typing_users && g.typing_users.length > 0 ? undefined : 'muted'}
                    style={{
                      fontSize: 13,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      color: g.typing_users && g.typing_users.length > 0 ? '#10B981' : undefined,
                      fontWeight: g.typing_users && g.typing_users.length > 0 ? 600 : undefined,
                    }}
                  >
                    {g.typing_users && g.typing_users.length > 0
                      ? g.typing_users.length === 1
                        ? `${g.typing_users[0].display_alias} is typing…`
                        : `${g.typing_users[0].display_alias} & ${g.typing_users.length - 1} other typing…`
                      : g.last_message ? (
                          <>
                            {g.last_message.sender_alias}:{' '}
                            <RichPostText text={g.last_message.text} disableLinks emojiSize={15} />
                          </>
                        ) : (
                          'Group chat'
                        )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {createGroupOpen && (
        <div
          className="drawer-backdrop"
          style={{ zIndex: 170, alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
          onClick={() => setCreateGroupOpen(false)}
        >
          <form
            className="sheet-slide-up"
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newGroupName.trim() || creatingGroup) return;
              setCreatingGroup(true);
              try {
                const res = await apiRequest<{ group: GroupChatSummary }>('/api/groups', {
                  method: 'POST',
                  body: {
                    name: newGroupName.trim(),
                    description: newGroupDesc.trim(),
                    avatarUrl: newGroupAvatar,
                  },
                });
                setCreateGroupOpen(false);
                setNewGroupName('');
                setNewGroupDesc('');
                setNewGroupAvatar('');
                await loadThreads();
                setActiveGroupId(res.group.id);
                onToast(`Created group ${res.group.name}!`);
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to create group.', true);
              } finally {
                setCreatingGroup(false);
              }
            }}
            style={{
              width: '100%',
              maxWidth: 500,
              background: 'var(--bg-canvas)',
              borderTop: '1px solid var(--border-hairline)',
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              padding: '16px 16px calc(20px + env(safe-area-inset-bottom))',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div className="row-between">
              <strong style={{ fontSize: 16 }}>Create Group Chat</strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setCreateGroupOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="row" style={{ gap: 12 }}>
              <label
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: '50%',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  overflow: 'hidden',
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {newGroupAvatar ? (
                  <img src={newGroupAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <ImageIcon size={20} className="muted" />
                )}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={async (ev) => {
                    const f = ev.target.files?.[0];
                    ev.target.value = '';
                    if (!f) return;
                    const res = await analyzeAndPrepareImage(f, { requireFace: false });
                    if (res.ok && res.dataUrl) setNewGroupAvatar(res.dataUrl);
                  }}
                />
              </label>
              <input
                type="text"
                className="input"
                placeholder="Group name"
                maxLength={60}
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                required
                style={{ flex: 1, height: 42, borderRadius: 10 }}
              />
            </div>
            <input
              type="text"
              className="input"
              placeholder="Description (optional)"
              maxLength={240}
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              style={{ width: '100%', height: 40, borderRadius: 10 }}
            />
            <button type="submit" className="btn btn-primary" disabled={creatingGroup || !newGroupName.trim()} style={{ borderRadius: 999, height: 42 }}>
              {creatingGroup ? 'Creating…' : 'Create Group'}
            </button>
          </form>
        </div>
      )}

      {loadingThreads && threads.length === 0 && (
        <div aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={`sk-${i}`} className="list-row" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="skeleton" style={{ width: 46, height: 46, borderRadius: '50%', flexShrink: 0, background: 'var(--bg-subtle)' }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ width: '40%', height: 12, borderRadius: 6, background: 'var(--bg-subtle)', marginBottom: 8 }} />
                <div style={{ width: '70%', height: 10, borderRadius: 6, background: 'var(--bg-subtle)' }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {threads.length > 0 && (
        <div>
          {threads.map((t) => (
            <div
              key={t.peer.id}
              className={`list-row clickable ${t.unreadCount > 0 ? 'unread' : ''}`}
              onClick={() => {
                setShowDetails(false);
                setActivePeerId(t.peer.id);
              }}
            >
              <div className="row" style={{ gap: 12 }}>
                <Avatar name={t.peer.display_alias} avatarUrl={t.peer.avatar_url} size={44} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="row" style={{ gap: 5, minWidth: 0, overflow: 'hidden' }}>
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.peer.display_alias}
                      </strong>
                      {(t.peer.kyc_status === 'VERIFIED' || t.peer.org_verified) && (
                        <VerifiedBadge size={13} isOrg={Boolean(t.peer.org_verified)} />
                      )}
                      {t.peer.affiliated_org && <AffiliateBadge org={t.peer.affiliated_org} size={13} />}
                      <span className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        @{t.peer.username}
                      </span>
                    </div>
                    <span
                      className="muted"
                      style={{
                        fontSize: 12,
                        flexShrink: 0,
                        whiteSpace: 'nowrap',
                        fontWeight: t.unreadCount > 0 ? 700 : 400,
                        color: t.unreadCount > 0 ? '#10b981' : undefined,
                      }}
                    >
                      {formatRelativeTime(t.lastAt)}
                    </span>
                  </div>
                  <div className="row-between" style={{ marginTop: 3, gap: 10 }}>
                    <span
                      className={t.peer_typing || t.unreadCount > 0 ? undefined : 'muted'}
                      style={{
                        fontSize: 13.5,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        fontWeight: t.peer_typing ? 600 : t.unreadCount > 0 ? 700 : 400,
                        color: t.peer_typing ? '#10b981' : t.unreadCount > 0 ? 'var(--ink-primary)' : undefined,
                      }}
                    >
                      {(() => {
                        if (t.peer_typing) return `${t.peer.display_alias} is typing…`;
                        let savedDraftText = '';
                        try {
                          const raw = localStorage.getItem('boo_dm_drafts_v1');
                          if (raw) {
                            const map = JSON.parse(raw) as Record<string, { userId?: string; text?: string }>;
                            const entry = map[t.peer.id];
                            if (entry && entry.userId === user.id && entry.text?.trim()) {
                              savedDraftText = entry.text.trim();
                            }
                          }
                        } catch {
                          savedDraftText = '';
                        }
                        if (savedDraftText) {
                          return (
                            <>
                              <span style={{ color: 'var(--safe-emerald)', fontWeight: 700 }}>Draft: </span>
                              <span>{savedDraftText}</span>
                            </>
                          );
                        }
                        return t.lastMessage ? (
                          <RichPostText text={t.lastMessage} disableLinks emojiSize={15} />
                        ) : (
                          ''
                        );
                      })()}
                    </span>
                    {t.unreadCount > 0 && (
                      <span
                        className="tabular"
                        aria-label={`${t.unreadCount} unread messages`}
                        style={{
                          flexShrink: 0,
                          color: '#10b981',
                          fontSize: 13.5,
                          fontWeight: 800,
                          lineHeight: 1,
                        }}
                      >
                        {t.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {(() => {
        const activeIds = new Set(threads.map((t) => t.peer.id));
        const suggestions = mutualSuggestions.filter((p) => !activeIds.has(p.id));
        if (suggestions.length === 0) {
          if (threads.length === 0) {
            return (
              <div className="section-pad muted" style={{ textAlign: 'center', padding: '44px 20px', fontSize: 13.5 }}>
                No conversations yet. Mutual subscribers will appear here to start chatting.
              </div>
            );
          }
          return null;
        }
        return (
          <div>
            <div className="section-heading" style={{ padding: '14px 16px 4px', margin: 0 }}>
              Start a conversation
            </div>
            {suggestions.map((p) => (
              <div key={p.id} className="list-row row-between">
                <div className="row" style={{ gap: 10, minWidth: 0, overflow: 'hidden' }}>
                  <Avatar name={p.display_alias} avatarUrl={p.avatar_url} size={38} onClick={() => onOpenProfile(p.username)} />
                  <div style={{ minWidth: 0, overflow: 'hidden' }}>
                    <div className="row" style={{ gap: 4, fontWeight: 600, fontSize: 14 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.display_alias}</span>
                      {(p.kyc_status === 'VERIFIED' || p.org_verified) && (
                        <VerifiedBadge size={13} isOrg={Boolean(p.org_verified)} />
                      )}
                      {p.affiliated_org && <AffiliateBadge org={p.affiliated_org} size={13} />}
                    </div>
                    <div className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      @{p.username}{p.city ? ` · ${p.city}` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={() => {
                    setShowDetails(false);
                    setActivePeerId(p.id);
                  }}
                >
                  Message
                </button>
              </div>
            ))}
          </div>
        );
      })()}
    </div>
  );
}

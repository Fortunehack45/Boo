import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Ban, BarChart2, Check, ChevronDown, ChevronsDown, ChevronUp, Edit3, Eye, Image as ImageIcon, Info, Lock, Pin, Reply, Search, Send, Smile, Trash2, Users, X } from 'lucide-react';
import { apiRequest, formatRelativeTime, type CustomEmoji, type GroupChatMessage, type GroupChatPoll, type GroupChatSummary, type MessageReaction, type MessageReactionDetail, type User } from '../api';
import { analyzeAndPrepareImage } from '../utils/mediaAuthenticity';
import { Avatar } from './Avatar';
import { EmojiPickerModal, getCachedCustomEmojis, subscribeCustomEmojis } from './EmojiPickerModal';
import { GifPickerModal } from './GifPickerModal';
import { GroupInfoModal } from './GroupInfoModal';
import { ChatRichBody, ComposerRichPreview, extractFirstExternalUrl } from './LinkPreviewCard';
import { MentionHashtagSuggest, detectTriggerToken } from './MentionHashtagSuggest';
import { MessageReactionPills, QuickReactionBar, ReactionDetailsSheet } from './MessageReactionsBar';
import { formatChatDateLabel } from './MessagesPanel';
import { TypingBubble } from './TypingBubble';
import { VerifiedBadge } from './VerifiedBadge';

export function GroupChatView({
  groupId,
  currentUser,
  vpStyle,
  onBack,
  onOpenProfile,
  onShareLinkAsPost,
  onToast,
}: {
  groupId: string;
  currentUser: User;
  vpStyle?: { height?: number; top?: number };
  onBack: () => void;
  onOpenProfile: (username: string) => void;
  onShareLinkAsPost?: (url: string, groupName: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [group, setGroup] = useState<GroupChatSummary | null>(null);
  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<GroupChatMessage[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [pinIndex, setPinIndex] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<GroupChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<GroupChatMessage | null>(null);
  const [menuMsg, setMenuMsg] = useState<GroupChatMessage | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactTargetMsgId, setReactTargetMsgId] = useState<string | null>(null);
  const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(() => getCachedCustomEmojis());
  const [reactionDetailsMsg, setReactionDetailsMsg] = useState<GroupChatMessage | null>(null);
  const [reactionDetailsList, setReactionDetailsList] = useState<MessageReactionDetail[]>([]);
  const [reactionDetailsLoading, setReactionDetailsLoading] = useState(false);
  const [seenDetailsMsg, setSeenDetailsMsg] = useState<GroupChatMessage | null>(null);
  const [expandedTimeId, setExpandedTimeId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const [typingUsers, setTypingUsers] = useState<Array<{ user_id: string; display_alias: string; avatar_url?: string; avatar_shape?: 'auto' | 'circle' | 'square' }>>([]);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef(0);
  const imgRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const draftInputRef = useRef<HTMLInputElement | null>(null);

  const jumpToGroupMessage = (targetId: string) => {
    const el = msgRefs.current[targetId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedMsgId(null), 1600);
  };

  const handleDeleteGroupMessage = async (msg: GroupChatMessage, scope: 'me' | 'everyone') => {
    setMenuMsg(null);
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(msg.id)}?scope=${scope}`, {
        method: 'DELETE',
      });
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setDraft('');
      }
      await loadGroup();
      onToast(scope === 'everyone' ? 'Deleted for everyone.' : 'Deleted for you.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete message.', true);
    }
  };

  const handleVotePoll = async (msgId: string, optionIndex: number) => {
    try {
      const res = await apiRequest<{ poll: GroupChatPoll }>(
        `/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(msgId)}/vote`,
        { method: 'POST', body: { optionIndex } }
      );
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, poll: res.poll } : m)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to vote.', true);
    }
  };

  useEffect(() => subscribeCustomEmojis(setCustomEmojis), []);

  useEffect(() => {
    const hasText = draft.trim().length > 0 && !editingMsg;
    if (!hasText) {
      if (lastTypingSentRef.current > 0) {
        lastTypingSentRef.current = 0;
        apiRequest(`/api/groups/${encodeURIComponent(groupId)}/typing`, {
          method: 'POST',
          body: { typing: false },
        }).catch(() => {});
      }
      return;
    }
    const now = Date.now();
    if (now - lastTypingSentRef.current >= 2000) {
      lastTypingSentRef.current = now;
      apiRequest(`/api/groups/${encodeURIComponent(groupId)}/typing`, {
        method: 'POST',
        body: { typing: true },
      }).catch(() => {});
    }
  }, [draft, groupId, editingMsg]);

  const openReactionDetails = async (msg: GroupChatMessage) => {
    setReactionDetailsMsg(msg);
    setReactionDetailsList([]);
    setReactionDetailsLoading(true);
    try {
      const res = await apiRequest<{ reactors: MessageReactionDetail[] }>(
        `/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(msg.id)}/reactions`
      );
      setReactionDetailsList(res.reactors || []);
    } catch {
      setReactionDetailsList([]);
    } finally {
      setReactionDetailsLoading(false);
    }
  };

  const handleToggleReaction = async (msgId: string, emoji: string) => {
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
        `/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(msgId)}/reactions`,
        { method: 'POST', body: { emoji } }
      );
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to react.', true);
    }
  };

  const loadGroup = async () => {
    try {
      const res = await apiRequest<{
        group: GroupChatSummary;
        messages: GroupChatMessage[];
        pinnedMessages: GroupChatMessage[];
        members: any[];
        typingUsers?: Array<{ user_id: string; display_alias: string; avatar_url?: string; avatar_shape?: 'auto' | 'circle' | 'square' }>;
      }>(`/api/groups/${encodeURIComponent(groupId)}`);
      setGroup(res.group);
      setMessages(res.messages || []);
      setPinnedMessages(res.pinnedMessages || []);
      setMembers(res.members || []);
      setTypingUsers(res.typingUsers || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load group.', true);
    }
  };

  useEffect(() => {
    loadGroup();
    const timer = window.setInterval(loadGroup, 2500);
    return () => window.clearInterval(timer);
  }, [groupId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (payload: { content?: string; mediaUrl?: string; mediaType?: string }) => {
    if (sending) return;
    setSending(true);
    try {
      await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/messages`, {
        method: 'POST',
        body: {
          content: payload.content || '',
          mediaUrl: payload.mediaUrl || '',
          mediaType: payload.mediaType || 'text',
          replyToId: replyTo?.id || null,
        },
      });
      setDraft('');
      setReplyTo(null);
      await loadGroup();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send message.', true);
    } finally {
      setSending(false);
    }
  };

  const handlePinToggle = async (m: GroupChatMessage) => {
    setMenuMsg(null);
    try {
      if (m.is_pinned) {
        await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(m.id)}/pin`, {
          method: 'DELETE',
        });
        onToast('Unpinned message.');
      } else {
        await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(m.id)}/pin`, {
          method: 'POST',
        });
        onToast('Pinned message.');
      }
      await loadGroup();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update pin.', true);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const res = await analyzeAndPrepareImage(file, { requireFace: false });
    if (!res.ok || !res.dataUrl) {
      onToast(res.error || 'Image rejected.', true);
      return;
    }
    await sendMessage({ mediaUrl: res.dataUrl, mediaType: 'image' });
  };

  const currentPinned = pinnedMessages.length > 0 ? pinnedMessages[pinIndex % pinnedMessages.length] : null;

  return (
    <div
      className="chat-screen"
      style={vpStyle?.height ? { height: `${vpStyle.height}px`, top: `${vpStyle.top ?? 0}px` } : undefined}
    >
      {/* Header */}
      {searchOpen ? (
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
                const matches = messages.filter(
                  (m) =>
                    !m.deleted_for_everyone &&
                    ((m.content || '').toLowerCase().includes(needle) ||
                      (m.sender_alias || '').toLowerCase().includes(needle))
                );
                if (matches.length > 0) {
                  const lastIdx = matches.length - 1;
                  setSearchMatchIdx(lastIdx);
                  jumpToGroupMessage(matches[lastIdx].id);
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
              ? messages.filter(
                  (m) =>
                    !m.deleted_for_everyone &&
                    ((m.content || '').toLowerCase().includes(needle) ||
                      (m.sender_alias || '').toLowerCase().includes(needle))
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
                    jumpToGroupMessage(matches[prevIdx].id);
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
                    jumpToGroupMessage(matches[nextIdx].id);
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
          <div
            className="row clickable"
            style={{ gap: 10, minWidth: 0, flex: 1 }}
            onClick={() => group && setInfoOpen(true)}
          >
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={(e) => {
                e.stopPropagation();
                onBack();
              }}
            >
              <ArrowLeft size={20} />
            </button>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: '50%',
                overflow: 'hidden',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              {group?.avatar_url ? (
                <img src={group.avatar_url} alt={group.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <Users size={18} color="#10B981" />
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {group?.name || 'Group Chat'}
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>
                {members.length} {members.length === 1 ? 'member' : 'members'}
                {group && group.disappearing_seconds > 0 ? ' · Disappearing on' : ''}
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 4, flexShrink: 0 }}>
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
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setInfoOpen(true)} aria-label="Group info">
              <Info size={19} />
            </button>
          </div>
        </div>
      )}

      {/* Pinned Message #1..#5 Banner (X-style) */}
      {currentPinned && (
        <div
          className="row-between clickable"
          onClick={() => {
            if (pinnedMessages.length > 1) setPinIndex((i) => (i + 1) % pinnedMessages.length);
            else setMenuMsg(currentPinned);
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
              {currentPinned.content || (currentPinned.media_type === 'gif' ? 'GIF' : 'Media')}
            </div>
          </div>
          <Pin size={14} className="muted" />
        </div>
      )}

      {/* Messages */}
      <div
        style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 0 }}
        onScroll={(e) => {
          const el = e.currentTarget;
          setShowScrollDown(el.scrollHeight - el.scrollTop - el.clientHeight > 140);
        }}
      >
        {messages.map((m, idx) => {
          const isMine = m.sender_id === currentUser.id;
          const prev = idx > 0 ? messages[idx - 1] : null;
          const next = idx < messages.length - 1 ? messages[idx + 1] : null;
          const currDate = formatChatDateLabel(m.created_at);
          const prevDate = prev ? formatChatDateLabel(prev.created_at) : '';
          const showDateDivider = currDate !== prevDate;
          const sameAsPrev = Boolean(prev && !showDateDivider && prev.sender_id === m.sender_id);
          const sameAsNext = Boolean(next && formatChatDateLabel(next.created_at) === currDate && next.sender_id === m.sender_id);
          const grpClass =
            !sameAsPrev && !sameAsNext
              ? ''
              : !sameAsPrev && sameAsNext
                ? 'grp-first'
                : sameAsPrev && sameAsNext
                  ? 'grp-mid'
                  : 'grp-last';
          const isMediaOnly =
            Boolean(m.media_url) &&
            !m.content &&
            !m.reply_to &&
            !m.poll &&
            !m.deleted_for_everyone;
          const hasLinkPreview =
            !m.deleted_for_everyone &&
            !m.media_url &&
            !m.poll &&
            Boolean(extractFirstExternalUrl(m.content));
          const isLastMsg = !next;
          const showMetaRow = isLastMsg || expandedTimeId === m.id;

          return (
            <div key={m.id} style={{ display: 'contents' }}>
              {showDateDivider && <div className="chat-date-divider">{currDate}</div>}
              <div
                ref={(el) => {
                  msgRefs.current[m.id] = el;
                }}
                onTouchStart={() => {
                  if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = window.setTimeout(() => {
                    longPressTimerRef.current = null;
                    setMenuMsg(m);
                  }, 380);
                }}
                onTouchEnd={() => {
                  if (longPressTimerRef.current) {
                    window.clearTimeout(longPressTimerRef.current);
                    longPressTimerRef.current = null;
                  }
                }}
                onTouchMove={() => {
                  if (longPressTimerRef.current) {
                    window.clearTimeout(longPressTimerRef.current);
                    longPressTimerRef.current = null;
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuMsg(m);
                }}
                onClick={() => setExpandedTimeId((prev) => (prev === m.id ? null : m.id))}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isMine ? 'flex-end' : 'flex-start',
                  marginTop: sameAsPrev ? 3 : 10,
                  borderRadius: 14,
                  background: highlightedMsgId === m.id ? 'rgba(16, 185, 129, 0.18)' : 'transparent',
                  transition: 'background 0.35s ease',
                }}
              >
              <div className="row" style={{ gap: 8, alignItems: 'flex-start', maxWidth: '84%' }}>
                {!isMine && (
                  !sameAsPrev ? (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenProfile(m.sender_username);
                      }}
                      style={{ cursor: 'pointer', flexShrink: 0, lineHeight: 0 }}
                    >
                      <Avatar
                        name={m.sender_alias}
                        avatarUrl={m.sender_avatar || undefined}
                        shape={m.sender_avatar_shape === 'square' ? 'square' : m.sender_avatar_shape === 'circle' ? 'circle' : undefined}
                        size={28}
                      />
                    </div>
                  ) : (
                    <div style={{ width: 28, flexShrink: 0 }} />
                  )
                )}
                {(() => {
                  const hasTopMedia =
                    !m.reply_to &&
                    (isMine || isMediaOnly) &&
                    (isMediaOnly || hasLinkPreview || Boolean(m.media_url));
                  const useMediaTail = !sameAsPrev && hasTopMedia;
                  return (
                <div style={{ position: 'relative', minWidth: 0, maxWidth: '100%' }}>
                  {!sameAsPrev && !hasTopMedia && (
                    <svg
                      viewBox="0 0 9 13"
                      width="9"
                      height="13"
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: 0,
                        ...(isMine ? { right: -7.5 } : { left: -7.5, transform: 'scaleX(-1)' }),
                        fill: isMine ? 'var(--bubble-mine-bg)' : 'var(--bg-subtle)',
                        pointerEvents: 'none',
                        zIndex: 1,
                      }}
                    >
                      <path d="M0 0h7.4c1.15 0 1.72 1.38.92 2.2L0 11.4V0z" />
                    </svg>
                  )}
                <div
                  className={`chat-bubble ${isMine ? 'mine' : 'theirs'} ${grpClass} ${isMediaOnly ? 'media-only' : hasLinkPreview ? 'has-link-preview' : m.media_url ? 'has-media' : ''} ${useMediaTail ? (isMine ? 'media-tail-mine' : 'media-tail-theirs') : ''}`}
                  style={{
                    minWidth: 0,
                    maxWidth: m.media_url && !isMediaOnly ? 260 : '100%',
                  }}
                >

                  {!isMine && !sameAsPrev && !isMediaOnly && (
                    <div
                      className="row"
                      style={{
                        gap: 4,
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#10B981',
                        marginBottom: 3,
                        padding: m.media_url ? '6px 10px 0' : 0,
                        cursor: 'pointer',
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenProfile(m.sender_username);
                      }}
                    >
                      <span>{m.sender_alias}</span>
                      {(m.sender_kyc === 'VERIFIED' || m.sender_org_verified) && (
                        <VerifiedBadge isOrg={Boolean(m.sender_org_verified)} size={11} />
                      )}
                    </div>
                  )}

                  {m.reply_to && (
                    <div
                      style={{
                        fontSize: 12,
                        padding: '5px 9px',
                        margin: m.media_url ? '4px 8px 6px' : '0 0 6px',
                        borderRadius: 9,
                        borderLeft: isMine ? '3px solid rgba(255,255,255,0.85)' : '3px solid #10B981',
                        background: isMine ? 'rgba(0,0,0,0.18)' : 'rgba(16, 185, 129, 0.1)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 11.5, color: isMine ? '#ffffff' : '#10B981', marginBottom: 1 }}>
                        {m.reply_to.sender_alias}
                      </div>
                      <div style={{ opacity: 0.85, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.reply_to.content || 'Media'}
                      </div>
                    </div>
                  )}
                  {m.deleted_for_everyone ? (
                    <div className="row" style={{ gap: 6, fontStyle: 'italic', opacity: 0.78, fontSize: 13.5 }}>
                      <Ban size={13} />
                      <span>{isMine ? 'You deleted this message' : 'This message was deleted'}</span>
                    </div>
                  ) : (
                    <>
                      {m.media_url && (m.media_type === 'video' || /\.(mp4|webm)(\?|$)/i.test(m.media_url)) ? (
                        <video
                          src={m.media_url}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="chat-media-video"
                          style={{
                            maxHeight: 240,
                            borderRadius: isMediaOnly ? 13 : 0,
                          }}
                        />
                      ) : m.media_url ? (
                        <img
                          src={m.media_url}
                          alt=""
                          className="chat-media-img"
                          style={{
                            maxHeight: 240,
                            borderRadius: isMediaOnly ? 13 : 0,
                          }}
                        />
                      ) : null}
                      {m.poll ? (
                        <div style={{ minWidth: 210, maxWidth: 260 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>📊 {m.poll.question}</div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {m.poll.options.map((opt, idx) => {
                              const isSelected = m.poll!.myVoteIndex === idx;
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleVotePoll(m.id, idx);
                                  }}
                                  style={{
                                    position: 'relative',
                                    overflow: 'hidden',
                                    textAlign: 'left',
                                    padding: '7px 10px',
                                    borderRadius: 10,
                                    border: isSelected
                                      ? isMine
                                        ? '1.5px solid #ffffff'
                                        : '1.5px solid #10B981'
                                      : isMine
                                        ? '1px solid rgba(255,255,255,0.28)'
                                        : '1px solid var(--border-hairline)',
                                    background: isMine ? 'rgba(0,0,0,0.18)' : 'var(--bg-canvas)',
                                    color: isMine ? '#ffffff' : 'var(--ink-primary)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: 0,
                                      bottom: 0,
                                      left: 0,
                                      width: `${opt.pct}%`,
                                      background: isMine ? 'rgba(255,255,255,0.22)' : 'rgba(16,185,129,0.16)',
                                      transition: 'width 200ms ease',
                                    }}
                                  />
                                  <div className="row-between" style={{ position: 'relative', zIndex: 1, gap: 8, fontSize: 12.5 }}>
                                    <span className="row" style={{ gap: 5, fontWeight: isSelected ? 700 : 500 }}>
                                      {isSelected && <Check size={12} />}
                                      {opt.label}
                                    </span>
                                    <span style={{ fontSize: 11, opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>
                                      {opt.pct}% ({opt.count})
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                          <div style={{ fontSize: 11, opacity: 0.78, marginTop: 6 }}>
                            {m.poll.totalVotes} {m.poll.totalVotes === 1 ? 'vote' : 'votes'}
                          </div>
                        </div>
                      ) : m.content ? (
                        <ChatRichBody
                          text={m.content}
                          onDarkBubble={isMine}
                          onOpenProfile={onOpenProfile}
                          hasAboveMedia={Boolean(m.media_url)}
                        />
                      ) : null}
                    </>
                  )}
                </div>
                </div>
                  );
                })()}
                {isMine && (
                  <Avatar
                    name={currentUser.display_alias}
                    avatarUrl={currentUser.avatar_url || undefined}
                    shape={currentUser.avatar_shape === 'square' ? 'square' : currentUser.avatar_shape === 'circle' ? 'circle' : undefined}
                    size={26}
                  />
                )}
              </div>
              {showMetaRow && (
                <div
                  className="chat-meta-row tabular"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: isMine ? 'flex-end' : 'flex-start',
                    gap: 6,
                    marginTop: 4,
                    marginLeft: !isMine ? 36 : 0,
                    marginRight: isMine ? 34 : 0,
                    fontSize: 11,
                    color: 'var(--ink-muted)',
                  }}
                >
                  <span>
                    {m.is_pinned ? '📌 ' : ''}
                    {m.edited_at ? 'Edited · ' : ''}
                    {formatRelativeTime(m.created_at)}
                  </span>
                  {isMine && (
                    (m.seen_count || 0) > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSeenDetailsMsg(m);
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          color: 'var(--safe-emerald)',
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                        title={`Seen by ${m.seen_count}`}
                      >
                        <span>· Seen by {m.seen_count}</span>
                      </button>
                    ) : (
                      <span style={{ fontWeight: 600 }}>· Sent</span>
                    )
                  )}
                </div>
              )}
              {m.reactions && m.reactions.length > 0 && (
                <div style={{ marginLeft: !isMine ? 34 : 0, marginRight: isMine ? 34 : 0, maxWidth: '82%' }}>
                  <MessageReactionPills
                    reactions={m.reactions}
                    customEmojis={customEmojis}
                    align={m.sender_id === currentUser.id ? 'right' : 'left'}
                    onToggle={(emoji) => void handleToggleReaction(m.id, emoji)}
                    onOpenDetails={() => void openReactionDetails(m)}
                  />
                </div>
              )}
              </div>
            </div>
          );
        })}
        {typingUsers.length > 0 && (
          <TypingBubble
            avatarName={typingUsers[0].display_alias}
            avatarUrl={typingUsers[0].avatar_url}
            avatarShape={
              typingUsers[0].avatar_shape === 'square'
                ? 'square'
                : typingUsers[0].avatar_shape === 'circle'
                  ? 'circle'
                  : undefined
            }
            label={
              typingUsers.length === 1
                ? `${typingUsers[0].display_alias} is typing…`
                : `${typingUsers[0].display_alias} and ${typingUsers.length - 1} ${typingUsers.length - 1 === 1 ? 'other' : 'others'} typing…`
            }
          />
        )}
        <div ref={endRef} />
      </div>

      {/* Reply Bar */}
      {replyTo && (
        <div className="row-between" style={{ padding: '6px 14px', borderTop: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
          <div style={{ fontSize: 12, minWidth: 0 }}>
            <strong style={{ color: '#10B981' }}>Replying to {replyTo.sender_alias}:</strong>{' '}
            <span className="muted">{replyTo.content || 'Media'}</span>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setReplyTo(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Editing Bar */}
      {editingMsg && (
        <div className="row-between" style={{ padding: '6px 14px', borderTop: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
          <div style={{ fontSize: 12, minWidth: 0 }}>
            <strong style={{ color: '#10B981' }}>Editing message:</strong>{' '}
            <span className="muted">{editingMsg.content}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => {
              setEditingMsg(null);
              setDraft('');
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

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
            bottom: 74,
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

      {/* Composer */}
      {group?.only_admins_send && group?.my_role !== 'admin' ? (
        <div
          className="row"
          style={{
            justifyContent: 'center',
            gap: 6,
            padding: '12px 14px calc(12px + env(safe-area-inset-bottom))',
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--bg-subtle)',
            color: 'var(--ink-secondary)',
            fontSize: 13,
            flexShrink: 0,
          }}
        >
          <Lock size={14} />
          <span>Only group admins can send messages</span>
        </div>
      ) : (
        <div style={{ flexShrink: 0, background: 'var(--bg-canvas)' }}>
          <div style={{ padding: '0 10px' }}>
            <MentionHashtagSuggest
              trigger={detectTriggerToken(draft, draftInputRef.current?.selectionStart ?? draft.length)}
              onSelect={(rep, s, e) => {
                const next = draft.slice(0, s) + rep + draft.slice(e);
                setDraft(next);
                window.requestAnimationFrame(() => {
                  const el = draftInputRef.current;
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
          <form
            onSubmit={async (e) => {
            e.preventDefault();
            const text = draft.trim();
            if (!text) return;
            if (editingMsg) {
              const target = editingMsg;
              setSending(true);
              try {
                const res = await apiRequest<{ content: string; edited_at: string }>(
                  `/api/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(target.id)}`,
                  { method: 'PATCH', body: { content: text } }
                );
                setMessages((prev) =>
                  prev.map((m) => (m.id === target.id ? { ...m, content: res.content, edited_at: res.edited_at } : m))
                );
                setEditingMsg(null);
                setDraft('');
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to edit message.', true);
              } finally {
                setSending(false);
              }
              return;
            }
            sendMessage({ content: text, mediaType: 'text' });
          }}
          className="row"
          style={{
            padding: '8px 12px calc(8px + env(safe-area-inset-bottom))',
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--bg-canvas)',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <input ref={imgRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => imgRef.current?.click()} title="Photo">
            <ImageIcon size={18} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setGifOpen(true)}
            title="GIF"
            style={{ fontSize: 10.5, fontWeight: 800, color: '#10B981' }}
          >
            GIF
          </button>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setEmojiOpen(true)} title="Emojis">
            <Smile size={18} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => {
              setPollQuestion('');
              setPollOptions(['', '']);
              setPollOpen(true);
            }}
            title="Create poll"
          >
            <BarChart2 size={18} />
          </button>
          <input
            ref={draftInputRef}
            type="text"
            className="input"
            placeholder="Message group…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            style={{ flex: 1, height: 38, borderRadius: 999, padding: '0 14px', fontSize: 14 }}
          />
          <button type="submit" className="btn btn-primary btn-icon" disabled={sending || !draft.trim()} style={{ borderRadius: '50%' }}>
            <Send size={16} />
          </button>
        </form>
        </div>
      )}

      {/* Message Action Sheet (Reply / Pin up to 5) */}
      {menuMsg && (
        <div
          className="drawer-backdrop"
          style={{ zIndex: 175, alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
          onClick={() => setMenuMsg(null)}
        >
          <div
            className="sheet-slide-up"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              background: 'var(--bg-canvas)',
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              borderTop: '1px solid var(--border-hairline)',
              padding: '8px 0 calc(12px + env(safe-area-inset-bottom))',
            }}
          >
            {!menuMsg.deleted_for_everyone && (
              <>
                <QuickReactionBar
                  onPick={(em) => {
                    const targetId = menuMsg.id;
                    setMenuMsg(null);
                    void handleToggleReaction(targetId, em);
                  }}
                  onOpenMore={() => {
                    setReactTargetMsgId(menuMsg.id);
                    setMenuMsg(null);
                    setEmojiOpen(true);
                  }}
                />
                <button
                  type="button"
                  className="list-row clickable"
                  style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left' }}
                  onClick={() => {
                    setReplyTo(menuMsg);
                    setEditingMsg(null);
                    setMenuMsg(null);
                  }}
                >
                  <span className="row" style={{ gap: 10 }}><Reply size={16} /> Reply</span>
                </button>
                {menuMsg.sender_id === currentUser.id && Boolean(menuMsg.content) && !menuMsg.poll && (
                  <button
                    type="button"
                    className="list-row clickable"
                    style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left' }}
                    onClick={() => {
                      setEditingMsg(menuMsg);
                      setReplyTo(null);
                      setDraft(menuMsg.content);
                      setMenuMsg(null);
                    }}
                  >
                    <span className="row" style={{ gap: 10 }}><Edit3 size={16} /> Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  className="list-row clickable"
                  style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left' }}
                  onClick={() => handlePinToggle(menuMsg)}
                >
                  <span className="row" style={{ gap: 10 }}>
                    <Pin size={16} /> {menuMsg.is_pinned ? 'Unpin message' : 'Pin message (max 5)'}
                  </span>
                </button>
                <button
                  type="button"
                  className="list-row clickable"
                  style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left' }}
                  onClick={() => {
                    setSeenDetailsMsg(menuMsg);
                    setMenuMsg(null);
                  }}
                >
                  <span className="row" style={{ gap: 10 }}>
                    <Eye size={16} /> Seen by {menuMsg.seen_count || 0} {(menuMsg.seen_count || 0) === 1 ? 'person' : 'people'}
                  </span>
                </button>
              </>
            )}
            {!menuMsg.deleted_for_everyone && (menuMsg.sender_id === currentUser.id || group?.my_role === 'admin') && (
              <button
                type="button"
                className="list-row clickable"
                style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left', color: '#D92D20' }}
                onClick={() => void handleDeleteGroupMessage(menuMsg, 'everyone')}
              >
                <span className="row" style={{ gap: 10 }}>
                  <Trash2 size={16} /> Delete for everyone
                </span>
              </button>
            )}
            <button
              type="button"
              className="list-row clickable"
              style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left', color: '#D92D20' }}
              onClick={() => void handleDeleteGroupMessage(menuMsg, 'me')}
            >
              <span className="row" style={{ gap: 10 }}>
                <Trash2 size={16} /> Delete for me
              </span>
            </button>
          </div>
        </div>
      )}

      <ReactionDetailsSheet
        open={Boolean(reactionDetailsMsg)}
        onClose={() => setReactionDetailsMsg(null)}
        reactions={reactionDetailsMsg?.reactions || []}
        reactors={reactionDetailsList}
        loading={reactionDetailsLoading}
        customEmojis={customEmojis}
        onOpenProfile={onOpenProfile}
        onRemoveMyReaction={(emoji) => {
          if (!reactionDetailsMsg) return;
          const targetId = reactionDetailsMsg.id;
          setReactionDetailsMsg(null);
          void handleToggleReaction(targetId, emoji);
        }}
      />

      {seenDetailsMsg && (
        <div
          className="drawer-backdrop"
          style={{ zIndex: 185, alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
          onClick={() => setSeenDetailsMsg(null)}
        >
          <div
            className="sheet-slide-up"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              maxHeight: '65dvh',
              background: 'var(--bg-canvas)',
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              borderTop: '1px solid var(--border-hairline)',
              padding: '12px 16px calc(16px + env(safe-area-inset-bottom))',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="row-between">
              <strong style={{ fontSize: 16 }}>
                Seen by {seenDetailsMsg.seen_count || 0} {(seenDetailsMsg.seen_count || 0) === 1 ? 'person' : 'people'}
              </strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setSeenDetailsMsg(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {(!seenDetailsMsg.seen_by || seenDetailsMsg.seen_by.length === 0) ? (
                <div className="muted" style={{ textAlign: 'center', padding: 20, fontSize: 13 }}>
                  No one else has seen this message yet.
                </div>
              ) : (
                seenDetailsMsg.seen_by.map((viewer) => (
                  <div
                    key={viewer.user_id}
                    className="row-between clickable"
                    onClick={() => {
                      setSeenDetailsMsg(null);
                      onOpenProfile(viewer.username);
                    }}
                    style={{ padding: '8px 4px', borderRadius: 10 }}
                  >
                    <div className="row" style={{ gap: 10, minWidth: 0 }}>
                      <Avatar name={viewer.display_alias} avatarUrl={viewer.avatar_url || undefined} size={36} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {viewer.display_alias}
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>@{viewer.username}</div>
                      </div>
                    </div>
                    <span className="muted" style={{ fontSize: 11.5, flexShrink: 0 }}>
                      {(() => {
                        const d = new Date(viewer.seen_at);
                        if (Number.isNaN(d.getTime())) return formatRelativeTime(viewer.seen_at);
                        const isToday = d.toDateString() === new Date().toDateString();
                        const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                        return isToday ? timeStr : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
                      })()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <GifPickerModal
        open={gifOpen}
        onClose={() => setGifOpen(false)}
        onSelect={(choice) => {
          sendMessage({ mediaUrl: choice.url, mediaType: choice.type === 'video' ? 'video' : 'gif' });
        }}
        onToast={onToast}
      />

      <EmojiPickerModal
        open={emojiOpen}
        currentUserId={currentUser.id}
        onClose={() => {
          setEmojiOpen(false);
          setReactTargetMsgId(null);
        }}
        onSelect={(token) => {
          if (reactTargetMsgId) {
            const targetId = reactTargetMsgId;
            setReactTargetMsgId(null);
            setEmojiOpen(false);
            void handleToggleReaction(targetId, token);
            return;
          }
          setDraft((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token} `);
        }}
        onToast={onToast}
      />

      {infoOpen && group && (
        <GroupInfoModal
          group={group}
          members={members}
          currentUser={currentUser}
          onClose={() => setInfoOpen(false)}
          onRefresh={loadGroup}
          onLeftGroup={() => {
            setInfoOpen(false);
            onBack();
          }}
          onOpenProfile={onOpenProfile}
          onShareLinkAsPost={onShareLinkAsPost}
          onToast={onToast}
        />
      )}

      {pollOpen && (
        <div className="modal-backdrop" style={{ zIndex: 185 }} onClick={() => setPollOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Create Group Poll</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setPollOpen(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                placeholder="Ask a question…"
                maxLength={180}
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
              />
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="row" style={{ gap: 6 }}>
                  <input
                    className="input"
                    placeholder={`Option ${idx + 1}`}
                    maxLength={80}
                    value={opt}
                    onChange={(e) => {
                      const next = [...pollOptions];
                      next[idx] = e.target.value;
                      setPollOptions(next);
                    }}
                    style={{ flex: 1 }}
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))}
              {pollOptions.length < 4 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPollOptions([...pollOptions, ''])}
                >
                  + Add option
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                style={{ borderRadius: 999, marginTop: 4 }}
                disabled={sending || pollQuestion.trim().length < 2 || pollOptions.filter((o) => o.trim()).length < 2}
                onClick={async () => {
                  if (sending) return;
                  setSending(true);
                  try {
                    await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/messages`, {
                      method: 'POST',
                      body: {
                        mediaType: 'poll',
                        poll: {
                          question: pollQuestion.trim(),
                          options: pollOptions.map((o) => o.trim()).filter(Boolean),
                        },
                      },
                    });
                    setPollOpen(false);
                    await loadGroup();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Unable to send poll.', true);
                  } finally {
                    setSending(false);
                  }
                }}
              >
                {sending ? 'Sending…' : 'Send Poll'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

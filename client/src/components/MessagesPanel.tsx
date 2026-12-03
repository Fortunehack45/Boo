import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CalendarCheck, Send, ShieldCheck } from 'lucide-react';
import { apiRequest, formatRelativeTime, type DirectMessage, type MessageThread, type ProfileSummary, type User } from '../api';
import { Avatar } from './Avatar';

interface MessagesPanelProps {
  user: User;
  profiles: ProfileSummary[];
  initialPeerId?: string | null;
  onClearInitialPeer: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onBookWithUser: (userId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function MessagesPanel({
  user,
  profiles,
  initialPeerId,
  onClearInitialPeer,
  onOpenProfile,
  onBookWithUser,
  onToast,
}: MessagesPanelProps) {
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(initialPeerId || null);
  const [peerInfo, setPeerInfo] = useState<MessageThread['peer'] | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [vpStyle, setVpStyle] = useState<{ height?: number; top?: number }>({});
  const endRef = useRef<HTMLDivElement>(null);

  // Sync chat container strictly to the visible viewport above mobile keyboards
  useEffect(() => {
    if (!activePeerId || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      setVpStyle({ height: vv.height, top: vv.offsetTop });
      window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'auto' }), 60);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      setVpStyle({});
    };
  }, [activePeerId]);

  const loadThreads = async () => {
    const res = await apiRequest<{ threads: MessageThread[] }>('/api/messages/threads');
    setThreads(res.threads);
  };

  const loadChat = async (peerId: string) => {
    const res = await apiRequest<{ peer: MessageThread['peer']; messages: DirectMessage[] }>(`/api/messages/${peerId}`);
    setPeerInfo(res.peer);
    setMessages(res.messages);
  };

  useEffect(() => {
    loadThreads().catch(() => {});
  }, []);

  useEffect(() => {
    if (initialPeerId) {
      setActivePeerId(initialPeerId);
      onClearInitialPeer();
    }
  }, [initialPeerId, onClearInitialPeer]);

  useEffect(() => {
    if (!activePeerId) return;
    let active = true;
    loadChat(activePeerId).catch((err) => {
      if (active) onToast(err instanceof Error ? err.message : 'Unable to load conversation.', true);
    });
    const timer = window.setInterval(() => {
      loadChat(activePeerId).catch(() => {});
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activePeerId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async () => {
    if (!activePeerId || !draft.trim() || sending) return;
    setSending(true);
    try {
      await apiRequest(`/api/messages/${activePeerId}`, {
        method: 'POST',
        body: { body: draft.trim() },
      });
      setDraft('');
      await loadChat(activePeerId);
      await loadThreads();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send message.', true);
    } finally {
      setSending(false);
    }
  };

  if (activePeerId && peerInfo) {
    return (
      <div
        className="chat-screen"
        style={vpStyle.height ? { height: `${vpStyle.height}px`, top: `${vpStyle.top ?? 0}px` } : undefined}
      >
        {/* Frosted Chat Header */}
        <div className="chat-header">
          <div className="row" style={{ gap: 10, minWidth: 0, overflow: 'hidden' }}>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Back to messages"
              onClick={() => {
                setActivePeerId(null);
                setPeerInfo(null);
                loadThreads().catch(() => {});
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <Avatar name={peerInfo.display_alias} avatarUrl={peerInfo.avatar_url} size={36} onClick={() => onOpenProfile(peerInfo.username)} />
            <div style={{ minWidth: 0, overflow: 'hidden' }}>
              <div className="row" style={{ gap: 4 }}>
                <button
                  type="button"
                  className="author-name-btn"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  onClick={() => onOpenProfile(peerInfo.username)}
                >
                  {peerInfo.display_alias}
                </button>
                {peerInfo.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" style={{ flexShrink: 0 }} />}
              </div>
              <div
                className="muted"
                style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                @{peerInfo.username}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-safe btn-sm"
            style={{ flexShrink: 0 }}
            onClick={() => onBookWithUser(peerInfo.id)}
          >
            <CalendarCheck size={13} /> Book
          </button>
        </div>

        {/* Full-Height Scrollable Message Stream */}
        <div className="chat-list">
          {messages.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: '48px 16px', fontSize: 13.5 }}>
              Say hi to {peerInfo.display_alias}.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_id === user.id;
              return (
                <div key={m.id} className={`chat-bubble ${mine ? 'mine' : 'theirs'}`}>
                  <div style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{m.body}</div>
                  <div style={{ fontSize: 10.5, opacity: 0.65, marginTop: 4, textAlign: mine ? 'right' : 'left' }}>
                    {formatRelativeTime(m.created_at)}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Flush Bottom Composer (textarea outside <form> avoids Chrome autofill/payment accessory bar) */}
        <div className="chat-composer">
          <textarea
            id="input-chat-message"
            className="chat-textarea"
            rows={1}
            placeholder="Message…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <button
            id="btn-send-chat"
            type="button"
            className="btn btn-primary btn-icon"
            style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }}
            disabled={sending || !draft.trim()}
            aria-label="Send message"
            onClick={handleSend}
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
        <h1 className="page-title">Messages</h1>
      </div>

      {threads.length > 0 && (
        <div>
          {threads.map((t) => (
            <div
              key={t.peer.id}
              className={`list-row clickable ${t.unreadCount > 0 ? 'unread' : ''}`}
              onClick={() => setActivePeerId(t.peer.id)}
            >
              <div className="row" style={{ gap: 12 }}>
                <Avatar name={t.peer.display_alias} avatarUrl={t.peer.avatar_url} size={44} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="row" style={{ gap: 5, minWidth: 0, overflow: 'hidden' }}>
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.peer.display_alias}
                      </strong>
                      {t.peer.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" style={{ flexShrink: 0 }} />}
                      <span className="muted" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        @{t.peer.username}
                      </span>
                    </div>
                    <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
                      {formatRelativeTime(t.lastAt)}
                    </span>
                  </div>
                  <div className="row-between" style={{ marginTop: 3, gap: 8 }}>
                    <span
                      className="muted"
                      style={{
                        fontSize: 13.5,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        fontWeight: t.unreadCount > 0 ? 600 : 400,
                        color: t.unreadCount > 0 ? 'var(--ink-primary)' : undefined,
                      }}
                    >
                      {t.lastMessage}
                    </span>
                    {t.unreadCount > 0 && <span className="badge badge-sos">{t.unreadCount}</span>}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="section-heading" style={{ padding: '14px 16px 4px', margin: 0 }}>
          Start a conversation
        </div>
        {profiles.map((p) => (
          <div key={p.id} className="list-row row-between">
            <div className="row" style={{ gap: 10, minWidth: 0, overflow: 'hidden' }}>
              <Avatar name={p.display_alias} avatarUrl={p.avatar_url} size={38} onClick={() => onOpenProfile(p.username)} />
              <div style={{ minWidth: 0, overflow: 'hidden' }}>
                <div className="row" style={{ gap: 4, fontWeight: 600, fontSize: 14 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.display_alias}</span>
                  {p.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" style={{ flexShrink: 0 }} />}
                </div>
                <div className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  @{p.username} · {p.city}
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" style={{ flexShrink: 0 }} onClick={() => setActivePeerId(p.id)}>
              Message
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

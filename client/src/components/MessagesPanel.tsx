import { useEffect, useState } from 'react';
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
    loadChat(activePeerId).catch((err) => onToast(err instanceof Error ? err.message : 'Unable to load chat.', true));
    const timer = window.setInterval(() => {
      loadChat(activePeerId).catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activePeerId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePeerId || !draft.trim()) return;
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
      <div className="form-stack" style={{ gap: 12 }}>
        <div className="card" style={{ padding: 12 }}>
          <div className="row-between">
            <div className="row" style={{ gap: 8 }}>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setActivePeerId(null);
                  setPeerInfo(null);
                  loadThreads().catch(() => {});
                }}
              >
                <ArrowLeft size={16} />
              </button>
              <Avatar name={peerInfo.display_alias} avatarUrl={peerInfo.avatar_url} size={36} onClick={() => onOpenProfile(peerInfo.username)} />
              <div>
                <div className="row" style={{ gap: 4 }}>
                  <button type="button" className="author-name-btn" onClick={() => onOpenProfile(peerInfo.username)}>
                    {peerInfo.display_alias}
                  </button>
                  {peerInfo.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="#0F6E52" />}
                </div>
                <div className="muted" style={{ fontSize: 11.5 }}>@{peerInfo.username} · {peerInfo.precise_location}</div>
              </div>
            </div>
            <button className="btn btn-safe btn-sm" onClick={() => onBookWithUser(peerInfo.id)}>
              <CalendarCheck size={13} /> Book Safe
            </button>
          </div>
        </div>

        <div className="chat-list">
          {messages.length === 0 ? (
            <div className="card-subtle muted" style={{ textAlign: 'center', padding: 20, fontSize: 13 }}>
              Start a verified conversation with {peerInfo.display_alias}.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_id === user.id;
              return (
                <div key={m.id} className={`chat-bubble ${mine ? 'mine' : 'theirs'}`}>
                  <div>{m.body}</div>
                  <div style={{ fontSize: 10.5, opacity: 0.7, marginTop: 4, textAlign: mine ? 'right' : 'left' }}>
                    {formatRelativeTime(m.created_at)}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form className="row" onSubmit={handleSend} style={{ gap: 8 }}>
          <input
            id="input-chat-message"
            className="input"
            placeholder="Write a message…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button id="btn-send-chat" type="submit" className="btn btn-primary" disabled={sending || !draft.trim()}>
            <Send size={15} />
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="form-stack" style={{ gap: 14 }}>
      <div>
        <h1 className="page-title">Messages</h1>
        <p className="muted" style={{ margin: '2px 0 0', fontSize: 13.5 }}>
          Private chats with verified members. Book a safety-checked appointment directly from any chat.
        </p>
      </div>

      {threads.length > 0 && (
        <div className="form-stack" style={{ gap: 8 }}>
          {threads.map((t) => (
            <div
              key={t.peer.id}
              className="card"
              style={{ padding: 13, cursor: 'pointer' }}
              onClick={() => setActivePeerId(t.peer.id)}
            >
              <div className="row" style={{ gap: 10 }}>
                <Avatar name={t.peer.display_alias} avatarUrl={t.peer.avatar_url} size={42} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row-between">
                    <div className="row" style={{ gap: 5 }}>
                      <strong>{t.peer.display_alias}</strong>
                      {t.peer.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="#0F6E52" />}
                      <span className="muted" style={{ fontSize: 12 }}>@{t.peer.username}</span>
                    </div>
                    <span className="muted" style={{ fontSize: 11.5 }}>{formatRelativeTime(t.lastAt)}</span>
                  </div>
                  <div className="row-between" style={{ marginTop: 4 }}>
                    <span className="muted" style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
        <div className="section-heading">Start New Chat</div>
        <div className="form-stack" style={{ gap: 8 }}>
          {profiles.map((p) => (
            <div key={p.id} className="card-subtle row-between" style={{ padding: 11 }}>
              <div className="row" style={{ gap: 9 }}>
                <Avatar name={p.display_alias} avatarUrl={p.avatar_url} size={34} />
                <div>
                  <div className="row" style={{ gap: 4, fontWeight: 600, fontSize: 13.5 }}>
                    {p.display_alias} {p.kyc_status === 'VERIFIED' && <ShieldCheck size={12} color="#0F6E52" />}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>@{p.username} · {p.city}</div>
                </div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setActivePeerId(p.id)}>
                Message
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

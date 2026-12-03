import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  CheckSquare,
  Copy,
  Edit3,
  Image as ImageIcon,
  Mic,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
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

const MAX_MEDIA_BYTES = 3.5 * 1024 * 1024; // 3.5 MB safe limit for serverless JSON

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

  // Long-press action sheet, edit mode, multi-select delete
  const [menuMsg, setMenuMsg] = useState<DirectMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<DirectMessage | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Media attachment preview (image or video)
  const [pendingMedia, setPendingMedia] = useState<{ type: 'image' | 'video'; dataUrl: string; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Voice note recording
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  const longPressTimer = useRef<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Sync chat container strictly to visible viewport above mobile keyboard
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

  const handleDeleteSingle = async (msg: DirectMessage) => {
    setMenuMsg(null);
    try {
      await apiRequest(`/api/messages/${msg.id}`, { method: 'DELETE' });
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setDraft('');
      }
      if (activePeerId) await loadChat(activePeerId);
      await loadThreads();
      onToast('Message deleted.');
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
    if (file.size > MAX_MEDIA_BYTES) {
      onToast('File too large. Keep images/videos under 3.5 MB.', true);
      return;
    }
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isImage && !isVideo) {
      onToast('Please choose an image or video file.', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingMedia({ type: isVideo ? 'video' : 'image', dataUrl: reader.result, name: file.name });
      }
    };
    reader.readAsDataURL(file);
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
      recordStartRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);
      recorder.start();
      recordTimerRef.current = window.setInterval(() => {
        setRecordSec(Math.floor((Date.now() - recordStartRef.current) / 1000));
      }, 500);
    } catch {
      onToast('Microphone permission denied.', true);
    }
  };

  const stopVoiceRecording = (shouldSend: boolean) => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
    setRecording(false);
    setRecordSec(0);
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
      const reader = new FileReader();
      reader.onload = async () => {
        if (typeof reader.result !== 'string') return;
        setSending(true);
        try {
          await apiRequest(`/api/messages/${activePeerId}`, {
            method: 'POST',
            body: { body: '', mediaType: 'voice', mediaData: reader.result, durationSec },
          });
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

  const handleSend = async () => {
    if (!activePeerId || sending) return;

    // Save edit
    if (editingMsg) {
      if (!draft.trim()) return;
      setSending(true);
      try {
        await apiRequest(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: { body: draft.trim() },
        });
        setEditingMsg(null);
        setDraft('');
        await loadChat(activePeerId);
        await loadThreads();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to edit message.', true);
      } finally {
        setSending(false);
      }
      return;
    }

    if (!draft.trim() && !pendingMedia) return;
    setSending(true);
    try {
      await apiRequest(`/api/messages/${activePeerId}`, {
        method: 'POST',
        body: {
          body: draft.trim(),
          mediaType: pendingMedia ? pendingMedia.type : 'text',
          mediaData: pendingMedia ? pendingMedia.dataUrl : '',
        },
      });
      setDraft('');
      setPendingMedia(null);
      await loadChat(activePeerId);
      await loadThreads();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send message.', true);
    } finally {
      setSending(false);
    }
  };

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

  if (activePeerId && peerInfo) {
    return (
      <div
        className="chat-screen"
        style={vpStyle.height ? { height: `${vpStyle.height}px`, top: `${vpStyle.top ?? 0}px` } : undefined}
      >
        {/* Chat Header (switches to Multi-Select bar when selecting messages) */}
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
        ) : (
          <div className="chat-header">
            <div className="row" style={{ gap: 10, minWidth: 0, overflow: 'hidden' }}>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Back to messages"
                onClick={() => {
                  setActivePeerId(null);
                  setPeerInfo(null);
                  setEditingMsg(null);
                  setPendingMedia(null);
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
                <div className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
        )}

        {/* Scrollable Message Stream (Long-press or right-click any bubble for options) */}
        <div className="chat-list">
          {messages.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: '48px 16px', fontSize: 13.5 }}>
              Say hi to {peerInfo.display_alias}. Long-press any message to edit or delete.
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_id === user.id;
              const isSelected = selectedIds.includes(m.id);
              return (
                <div
                  key={m.id}
                  className={`chat-bubble ${mine ? 'mine' : 'theirs'} ${isSelected ? 'selected' : ''}`}
                  onTouchStart={() => startLongPress(m)}
                  onTouchEnd={clearLongPress}
                  onTouchMove={clearLongPress}
                  onMouseDown={() => startLongPress(m)}
                  onMouseUp={clearLongPress}
                  onMouseLeave={clearLongPress}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenuMsg(m);
                  }}
                  onClick={() => {
                    if (selectMode) toggleSelectId(m.id);
                  }}
                >
                  {m.media_type === 'image' && m.media_data && (
                    <img src={m.media_data} alt="Sent photo" className="chat-media-img" />
                  )}
                  {m.media_type === 'video' && m.media_data && (
                    <video src={m.media_data} controls playsInline className="chat-media-video" />
                  )}
                  {m.media_type === 'voice' && m.media_data && (
                    <div style={{ marginBottom: m.body ? 6 : 0 }}>
                      <audio src={m.media_data} controls className="chat-audio" />
                      {m.duration_sec ? (
                        <div style={{ fontSize: 11, opacity: 0.72, marginTop: 2 }}>
                          Voice note · {formatTimer(m.duration_sec)}
                        </div>
                      ) : null}
                    </div>
                  )}
                  {m.body && (
                    <div style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{m.body}</div>
                  )}
                  <div
                    className="tabular"
                    style={{ fontSize: 11, opacity: 0.68, marginTop: 4, textAlign: 'right', whiteSpace: 'nowrap' }}
                  >
                    {m.edited_at ? 'edited · ' : ''}
                    {formatMessageTime(m.created_at)}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Editing Banner */}
        {editingMsg && (
          <div className="chat-banner">
            <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Editing message
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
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

        {/* Pending Image / Video Preview Banner */}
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
            <button type="button" className="btn btn-ghost btn-icon" style={{ width: 28, height: 28 }} onClick={() => setPendingMedia(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        {/* Hidden Image/Video File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          style={{ display: 'none' }}
          onChange={handleFileSelected}
        />

        {/* Composer or Voice Recording Bar */}
        {recording ? (
          <div className="chat-composer" style={{ justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => stopVoiceRecording(false)}>
              Cancel
            </button>
            <div className="row" style={{ gap: 8 }}>
              <span className="chat-recording-dot" />
              <span className="tabular" style={{ fontWeight: 600, fontSize: 14 }}>
                {formatTimer(recordSec)}
              </span>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => stopVoiceRecording(true)}>
              <Square size={12} fill="currentColor" /> Send
            </button>
          </div>
        ) : (
          <div className="chat-composer">
            {!editingMsg && (
              <button
                id="btn-attach-media"
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Attach image or video"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={19} />
              </button>
            )}
            <textarea
              id="input-chat-message"
              className="chat-textarea"
              rows={1}
              placeholder={editingMsg ? 'Edit message…' : 'Message…'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
            {draft.trim() || pendingMedia || editingMsg ? (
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
        )}

        {/* Long-Press Message Action Sheet */}
        {menuMsg && (
          <div className="modal-backdrop" onClick={() => setMenuMsg(null)}>
            <div className="modal-sheet" style={{ padding: 12 }} onClick={(e) => e.stopPropagation()}>
              {menuMsg.body && (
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
              {menuMsg.sender_id === user.id && menuMsg.media_type !== 'voice' && (
                <button
                  type="button"
                  className="drawer-item"
                  onClick={() => {
                    setEditingMsg(menuMsg);
                    setDraft(menuMsg.body || '');
                    setMenuMsg(null);
                  }}
                >
                  <span className="drawer-item-left"><Edit3 size={17} /> Edit message</span>
                </button>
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
              <button
                type="button"
                className="drawer-item danger"
                onClick={() => handleDeleteSingle(menuMsg)}
              >
                <span className="drawer-item-left"><Trash2 size={17} /> Delete message</span>
              </button>
            </div>
          </div>
        )}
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

import { AtSign, Bell, CheckCheck, CornerDownRight, Heart, MessageCircle, Repeat2, ShieldAlert, UserPlus, Users } from 'lucide-react';
import { apiRequest, formatRelativeTime, type NotificationItem } from '../api';
import { Avatar } from './Avatar';

interface NotificationsPanelProps {
  items: NotificationItem[];
  onRefresh: () => Promise<void>;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onOpenChat: (userId: string) => void;
}

export function NotificationsPanel({
  items,
  onRefresh,
  onOpenProfile,
  onOpenPost,
  onOpenChat,
}: NotificationsPanelProps) {
  const handleReadAll = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await onRefresh();
  };

  const renderIcon = (type: NotificationItem['type']) => {
    switch (type) {
      case 'SUBSCRIBE': return <UserPlus size={14} color="#0B7A5C" />;
      case 'LIKE': return <Heart size={14} color="#D92D20" />;
      case 'REPOST': return <Repeat2 size={14} color="#0B7A5C" />;
      case 'COLLAB': return <Users size={14} color="#0B7A5C" />;
      case 'TAG': return <AtSign size={14} color="var(--safe-emerald)" />;
      case 'COMMENT': return <MessageCircle size={14} color="var(--ink-primary)" />;
      case 'REPLY': return <CornerDownRight size={14} color="var(--ink-primary)" />;
      case 'MESSAGE': return <MessageCircle size={14} color="var(--ink-primary)" />;
      case 'SAFETY': return <ShieldAlert size={14} color="#D92D20" />;
      default: return <Bell size={14} color="var(--ink-secondary)" />;
    }
  };

  return (
    <div>
      <div className="row-between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
        <h1 className="page-title">Notifications</h1>
        {items.some((i) => i.is_read === 0) && (
          <button
            id="btn-read-all"
            className="btn btn-ghost btn-sm"
            style={{ color: 'var(--safe-emerald)', fontWeight: 600 }}
            onClick={handleReadAll}
          >
            <CheckCheck size={14} /> Mark read
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          You&apos;re all caught up.
        </div>
      ) : (
        items.map((n) => (
          <div
            key={n.id}
            className={`list-row ${n.target_id || n.actor_username || n.actor_id ? 'clickable' : ''} ${n.is_read === 0 ? 'unread' : ''}`}
            onClick={() => {
              if (n.type === 'MESSAGE' && n.actor_id) {
                onOpenChat(n.actor_id);
              } else if (
                ['TAG', 'LIKE', 'REPOST', 'COLLAB', 'COMMENT', 'REPLY'].includes(n.type) &&
                n.target_id
              ) {
                onOpenPost(n.target_id);
              } else if (n.actor_username) {
                onOpenProfile(n.actor_username);
              }
            }}
          >
            <div className="row" style={{ alignItems: 'flex-start', gap: 11 }}>
              {n.actor_alias ? (
                <Avatar name={n.actor_alias} avatarUrl={n.actor_avatar || undefined} size={38} />
              ) : (
                <div className="brand-mark" style={{ width: 38, height: 38 }}>{renderIcon(n.type)}</div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row-between" style={{ gap: 8 }}>
                  <span className="row" style={{ gap: 6, fontWeight: 700, fontSize: 13.5 }}>
                    {renderIcon(n.type)} {n.title}
                  </span>
                  <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
                    {formatRelativeTime(n.created_at)}
                  </span>
                </div>
                <p style={{ margin: '3px 0 0', fontSize: 13.5, color: 'var(--ink-secondary)', wordBreak: 'break-word' }}>
                  {n.body}
                </p>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

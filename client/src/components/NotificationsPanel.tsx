import { Bell, CheckCheck, CornerDownRight, Heart, MessageCircle, Repeat2, ShieldAlert, UserPlus, Users } from 'lucide-react';
import { apiRequest, formatRelativeTime, type NotificationItem } from '../api';
import { Avatar } from './Avatar';

interface NotificationsPanelProps {
  items: NotificationItem[];
  onRefresh: () => Promise<void>;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenChat: (userId: string) => void;
}

export function NotificationsPanel({ items, onRefresh, onOpenProfile, onOpenChat }: NotificationsPanelProps) {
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
      case 'COMMENT': return <MessageCircle size={14} color="#0F1115" />;
      case 'REPLY': return <CornerDownRight size={14} color="#0F1115" />;
      case 'MESSAGE': return <MessageCircle size={14} color="#0F1115" />;
      case 'SAFETY': return <ShieldAlert size={14} color="#D92D20" />;
      default: return <Bell size={14} color="#525866" />;
    }
  };

  return (
    <div>
      <div className="section-pad row-between" style={{ borderBottom: '1px solid var(--border-hairline)', flexDirection: 'row' }}>
        <div>
          <h1 className="page-title">Notifications</h1>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>
            Subscribers, comments, replies, collabs, and safety alerts.
          </p>
        </div>
        {items.some((i) => i.is_read === 0) && (
          <button id="btn-read-all" className="btn btn-secondary btn-sm" onClick={handleReadAll}>
            <CheckCheck size={14} /> Mark Read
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
            className={`list-row ${n.actor_username || n.actor_id ? 'clickable' : ''} ${n.is_read === 0 ? 'unread' : ''}`}
            onClick={() => {
              if (n.type === 'MESSAGE' && n.actor_id) onOpenChat(n.actor_id);
              else if (n.actor_username) onOpenProfile(n.actor_username);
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

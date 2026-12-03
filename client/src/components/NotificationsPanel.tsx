import { Bell, CheckCheck, Heart, MessageCircle, Repeat2, ShieldAlert, UserPlus, Users } from 'lucide-react';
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
      case 'SUBSCRIBE': return <UserPlus size={15} color="#0F6E52" />;
      case 'LIKE': return <Heart size={15} color="#C82333" />;
      case 'REPOST': return <Repeat2 size={15} color="#0F6E52" />;
      case 'COLLAB': return <Users size={15} color="#0F6E52" />;
      case 'MESSAGE': return <MessageCircle size={15} color="#16181D" />;
      case 'SAFETY': return <ShieldAlert size={15} color="#C82333" />;
      default: return <Bell size={15} color="#585E6B" />;
    }
  };

  return (
    <div className="form-stack" style={{ gap: 14 }}>
      <div className="row-between">
        <div>
          <h1 className="page-title">Notifications</h1>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: 13.5 }}>
            Subscribers, collabs, reposts, messages, and safety updates.
          </p>
        </div>
        {items.some((i) => i.is_read === 0) && (
          <button id="btn-read-all" className="btn btn-secondary btn-sm" onClick={handleReadAll}>
            <CheckCheck size={14} /> Mark Read
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="card-subtle muted" style={{ textAlign: 'center', padding: 24 }}>
          You&apos;re all caught up!
        </div>
      ) : (
        <div className="form-stack" style={{ gap: 8 }}>
          {items.map((n) => (
            <div
              key={n.id}
              className="card"
              style={{
                padding: 13,
                background: n.is_read === 0 ? '#FFFFFF' : 'var(--bg-subtle)',
                borderColor: n.is_read === 0 ? 'var(--border-strong)' : 'var(--border-hairline)',
                cursor: n.actor_username || n.actor_id ? 'pointer' : 'default',
              }}
              onClick={() => {
                if (n.type === 'MESSAGE' && n.actor_id) onOpenChat(n.actor_id);
                else if (n.actor_username) onOpenProfile(n.actor_username);
              }}
            >
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                {n.actor_alias ? (
                  <Avatar name={n.actor_alias} avatarUrl={n.actor_avatar || undefined} size={36} />
                ) : (
                  <div className="brand-mark" style={{ width: 36, height: 36 }}>{renderIcon(n.type)}</div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row-between">
                    <span className="row" style={{ gap: 6, fontWeight: 700, fontSize: 13.5 }}>
                      {renderIcon(n.type)} {n.title}
                    </span>
                    <span className="muted" style={{ fontSize: 11.5 }}>{formatRelativeTime(n.created_at)}</span>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#393E47' }}>{n.body}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

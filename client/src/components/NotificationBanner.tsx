import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AtSign,
  Bell,
  CornerDownRight,
  Heart,
  MessageCircle,
  Repeat2,
  ShieldAlert,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatRelativeTime, type NotificationItem } from '../api';
import { Avatar } from './Avatar';
import { RichPostText } from './RichPostText';

interface AndroidNotifyBridge {
  showNotification: (id: string, type: string, title: string, body: string, route: string) => void;
  requestPermission?: () => void;
  syncSession?: (apiBase: string, authToken: string) => void;
  syncNotifyRefreshToken?: (refreshToken: string) => void;
  clearSession?: () => void;
  markSeen?: (csvIds: string) => void;
}

let lastProvisionedNotifyForToken: string | null = null;

export function syncAndroidNotificationSession(apiBase: string, authToken: string | null) {
  const win = window as unknown as { AndroidNotify?: AndroidNotifyBridge };
  if (!win.AndroidNotify) return;
  try {
    if (authToken && apiBase) {
      win.AndroidNotify.syncSession?.(apiBase, authToken);
      if (win.AndroidNotify.syncNotifyRefreshToken && lastProvisionedNotifyForToken !== authToken) {
        lastProvisionedNotifyForToken = authToken;
        const cleanBase = apiBase.replace(/\/+$/, '');
        void fetch(`${cleanBase}/api/auth/notify-session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
            'X-Boo-Platform': 'android',
          },
          body: '{}',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.refreshToken) {
              win.AndroidNotify?.syncNotifyRefreshToken?.(String(data.refreshToken));
            }
          })
          .catch(() => {});
      }
    } else {
      lastProvisionedNotifyForToken = null;
      win.AndroidNotify.clearSession?.();
    }
  } catch {
    // ignore
  }
}

export function clearAndroidNotificationSession() {
  const win = window as unknown as { AndroidNotify?: AndroidNotifyBridge };
  try {
    win.AndroidNotify?.clearSession?.();
  } catch {
    // ignore
  }
}

export function markAndroidNotificationsSeen(ids: string[]) {
  if (!ids.length) return;
  const win = window as unknown as { AndroidNotify?: AndroidNotifyBridge };
  try {
    win.AndroidNotify?.markSeen?.(ids.slice(0, 80).join(','));
  } catch {
    // ignore
  }
}

export function buildNotificationRoute(n: NotificationItem): string {
  if (n.type === 'MESSAGE' && n.target_id) return `group:${n.target_id}`;
  if (n.type === 'MESSAGE' && n.actor_id) return `chat:${n.actor_id}`;
  if (['TAG', 'LIKE', 'REPOST', 'COLLAB', 'COMMENT', 'REPLY', 'POST'].includes(n.type) && n.target_id) {
    return `post:${n.target_id}`;
  }
  if (n.actor_username) return `profile:${n.actor_username}`;
  if (n.actor_id) return `profile:${n.actor_id}`;
  return 'notifications';
}

export function playNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.close().catch(() => {});
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, now);
    osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
    window.setTimeout(() => ctx.close().catch(() => {}), 320);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

export function dispatchOsNotification(
  n: NotificationItem,
  onClickWeb?: () => void
): boolean {
  const route = buildNotificationRoute(n);
  const win = window as unknown as { AndroidNotify?: AndroidNotifyBridge };

  // 1. Native Android heads-up dropdown notification
  if (win.AndroidNotify && typeof win.AndroidNotify.showNotification === 'function') {
    try {
      win.AndroidNotify.showNotification(n.id, n.type, n.title || 'Boo', n.body || '', route);
      return true;
    } catch {
      // fall through
    }
  }

  // 2. Web Browser OS notification (when tab is hidden or backgrounded)
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted' &&
    document.hidden
  ) {
    try {
      const notif = new Notification(n.title || 'Boo', {
        body: n.body || '',
        icon: n.actor_avatar || '/favicon.png',
        tag: n.id,
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
        onClickWeb?.();
      };
      return true;
    } catch {
      // ignore
    }
  }

  return false;
}

function getBadgeStyle(type: NotificationItem['type']): { bg: string; icon: React.ReactNode } {
  switch (type) {
    case 'FOLLOW':
    case 'SUBSCRIBE':
      return { bg: '#10b981', icon: <UserPlus size={11} color="#fff" /> };
    case 'LIKE':
      return { bg: '#f43f5e', icon: <Heart size={11} color="#fff" fill="#fff" /> };
    case 'COMMENT':
      return { bg: '#0ea5e9', icon: <MessageCircle size={11} color="#fff" /> };
    case 'REPLY':
      return { bg: '#6366f1', icon: <CornerDownRight size={11} color="#fff" /> };
    case 'MESSAGE':
      return { bg: '#10b981', icon: <MessageCircle size={11} color="#fff" fill="#fff" /> };
    case 'REPOST':
      return { bg: '#10b981', icon: <Repeat2 size={11} color="#fff" /> };
    case 'COLLAB':
      return { bg: '#059669', icon: <Users size={11} color="#fff" /> };
    case 'TAG':
      return { bg: '#10b981', icon: <AtSign size={11} color="#fff" /> };
    case 'SAFETY':
      return { bg: '#dc2626', icon: <ShieldAlert size={11} color="#fff" /> };
    default:
      return { bg: '#52525b', icon: <Bell size={11} color="#fff" /> };
  }
}

interface NotificationBannerProps {
  notification: NotificationItem | null;
  onOpen: (n: NotificationItem) => void;
  onDismiss: () => void;
}

export function NotificationBanner({ notification, onOpen, onDismiss }: NotificationBannerProps) {
  const [visible, setVisible] = useState(false);
  const [dragY, setDragY] = useState(0);
  const touchStartYRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!notification) {
      setVisible(false);
      setDragY(0);
      return;
    }

    const raf = window.requestAnimationFrame(() => setVisible(true));
    timerRef.current = window.setTimeout(() => {
      setVisible(false);
      window.setTimeout(onDismiss, 220);
    }, 4800);

    return () => {
      window.cancelAnimationFrame(raf);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [notification, onDismiss]);

  if (!notification) return null;

  const badge = getBadgeStyle(notification.type);

  const triggerDismiss = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setVisible(false);
    window.setTimeout(onDismiss, 200);
  };

  const node = (
    <div
      role="status"
      aria-live="polite"
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? null;
        if (timerRef.current) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      }}
      onTouchMove={(e) => {
        if (touchStartYRef.current === null) return;
        const delta = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
        if (delta < 0) {
          setDragY(Math.max(-90, delta));
        }
      }}
      onTouchEnd={() => {
        if (dragY < -28) {
          triggerDismiss();
        } else {
          setDragY(0);
        }
        touchStartYRef.current = null;
      }}
      style={{
        position: 'fixed',
        top: 'calc(var(--safe-top, 10px) + 10px)',
        left: 12,
        right: 12,
        zIndex: 220,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        onClick={() => {
          const current = notification;
          triggerDismiss();
          onOpen(current);
        }}
        style={{
          pointerEvents: 'auto',
          width: '100%',
          maxWidth: 420,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '11px 12px',
          borderRadius: 18,
          background: 'var(--bg-surface)',
          color: 'var(--ink-primary)',
          border: '1px solid var(--border-subtle)',
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.24), 0 2px 8px rgba(0, 0, 0, 0.12)',
          backdropFilter: 'blur(16px)',
          cursor: 'pointer',
          transform: visible ? `translateY(${dragY}px)` : 'translateY(-130%)',
          opacity: visible ? Math.max(0.2, 1 + dragY / 90) : 0,
          transition:
            dragY !== 0
              ? 'none'
              : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease',
        }}
      >
        {/* Avatar + Type mini-badge */}
        <div style={{ position: 'relative', flexShrink: 0 }}>
          {notification.actor_alias ? (
            <Avatar
              name={notification.actor_alias}
              avatarUrl={notification.actor_avatar || undefined}
              size={42}
            />
          ) : (
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: '50%',
                background: 'var(--bg-elevated)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--safe-emerald)',
              }}
            >
              <Bell size={18} />
            </div>
          )}
          <span
            style={{
              position: 'absolute',
              right: -2,
              bottom: -2,
              width: 20,
              height: 20,
              borderRadius: '50%',
              background: badge.bg,
              border: '2px solid var(--bg-surface)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {badge.icon}
          </span>
        </div>

        {/* Text */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 700,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {notification.title}
            </span>
            <span className="muted" style={{ fontSize: 11, flexShrink: 0 }}>
              {formatRelativeTime(notification.created_at)}
            </span>
          </div>
          <div
            style={{
              marginTop: 2,
              fontSize: 13,
              lineHeight: 1.35,
              color: 'var(--ink-secondary)',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              wordBreak: 'break-word',
            }}
          >
            <RichPostText text={notification.body} disableLinks emojiSize={16} />
          </div>
        </div>

        {/* Dismiss button */}
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={(e) => {
            e.stopPropagation();
            triggerDismiss();
          }}
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: 'none',
            background: 'transparent',
            color: 'var(--ink-muted)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}

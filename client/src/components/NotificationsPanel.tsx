import { useMemo, useState } from 'react';
import { AtSign, Bell, BellRing, Building2, CornerDownRight, Heart, MessageCircle, Repeat2, ShieldAlert, UserPlus, Users } from 'lucide-react';
import { apiRequest, formatRelativeTime, type GroupedNotification, type NotificationItem } from '../api';
import { Avatar } from './Avatar';
import { RichPostText } from './RichPostText';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

interface NotificationsPanelProps {
  items: NotificationItem[];
  groupedItems?: GroupedNotification[];
  onRefresh: () => Promise<void>;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onOpenChat: (userId: string) => void;
  onOpenOrgSettings?: () => void;
}

export function NotificationsPanel({
  items,
  groupedItems,
  onRefresh,
  onOpenProfile,
  onOpenPost,
  onOpenChat,
  onOpenOrgSettings,
}: NotificationsPanelProps) {
  const isAndroidBridge = Boolean((window as unknown as { AndroidNotify?: unknown }).AndroidNotify);
  const [webPerm, setWebPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (isAndroidBridge || typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  });
  const [notifTab, setNotifTab] = useState<'all' | 'priority' | 'mentions'>('all');
  const [collabRespondState, setCollabRespondState] = useState<Record<string, 'loading' | 'ACCEPTED' | 'DECLINED' | 'PUBLISHED'>>({});

  const handleCollabRespond = async (draftId: string, action: 'accept' | 'decline') => {
    setCollabRespondState((prev) => ({ ...prev, [draftId]: 'loading' }));
    try {
      const res = await apiRequest<{ status: string; published?: boolean; postId?: string }>(
        `/api/collab-invites/${encodeURIComponent(draftId)}/respond`,
        {
          method: 'POST',
          body: { action },
        }
      );
      setCollabRespondState((prev) => ({
        ...prev,
        [draftId]: res.published ? 'PUBLISHED' : action === 'accept' ? 'ACCEPTED' : 'DECLINED',
      }));
      await onRefresh();
    } catch {
      setCollabRespondState((prev) => {
        const next = { ...prev };
        delete next[draftId];
        return next;
      });
    }
  };

  const handleEnableWebAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setWebPerm(res);
    } catch {
      // ignore
    }
  };

  const handleReadAll = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await onRefresh();
  };

  const normalizedGroups: GroupedNotification[] = useMemo(() => {
    if (groupedItems && groupedItems.length > 0) return groupedItems;
    return items.map((n) => ({
      group_id: n.id,
      kind: 'SINGLE' as const,
      type: n.type,
      ids: [n.id],
      actors: n.actor_id
        ? [
            {
              id: n.actor_id,
              display_alias: n.actor_alias || 'Boo Member',
              username: n.actor_username || '',
              avatar_url: n.actor_avatar || '',
              kyc_status: n.actor_kyc || '',
              org_verified: Boolean(n.actor_org_verified),
              affiliated_org: n.actor_affiliated_org || null,
            },
          ]
        : [],
      actor_count: n.actor_id ? 1 : 0,
      total_count: 1,
      target_id: n.target_id,
      target_ids: n.target_id ? [n.target_id] : [],
      title: n.title,
      snippet: n.body,
      collab_invite_status: n.collab_invite_status,
      collab_draft_status: n.collab_draft_status,
      collab_published_post_id: n.collab_published_post_id,
      collab_draft_content: n.collab_draft_content,
      collab_draft_scheduled_for: n.collab_draft_scheduled_for,
      is_read: n.is_read,
      created_at: n.created_at,
    }));
  }, [groupedItems, items]);

  const filteredGroups = useMemo(() => {
    if (notifTab === 'mentions') {
      return normalizedGroups.filter((g) => ['TAG', 'COMMENT', 'REPLY'].includes(g.type));
    }
    if (notifTab === 'priority') {
      return normalizedGroups.filter(
        (g) =>
          ['TAG', 'REPLY', 'COLLAB', 'SAFETY', 'POST'].includes(g.type) ||
          g.actors.some((a) => a.kyc_status === 'VERIFIED' || a.org_verified)
      );
    }
    return normalizedGroups;
  }, [normalizedGroups, notifTab]);

  const handleOpenGroup = (g: GroupedNotification) => {
    if (g.is_read === 0 && g.ids.length > 0) {
      apiRequest('/api/notifications/read-batch', { method: 'POST', body: { ids: g.ids } })
        .then(() => onRefresh())
        .catch(() => {});
    }
    const titleLower = String(g.title || '').toLowerCase();
    if (titleLower.includes('organization verified') || titleLower.includes('organization review')) {
      if (onOpenOrgSettings) {
        onOpenOrgSettings();
        return;
      }
    }
    const leadActor = g.actors[0];
    if (titleLower.includes('organization affiliation')) {
      const orgTarget = leadActor?.username || g.target_id || leadActor?.id;
      if (orgTarget) {
        onOpenProfile(orgTarget);
        return;
      }
    }
    if (g.type === 'COLLAB' && (g.collab_invite_status || g.collab_draft_status || String(g.title || '').includes('on hold'))) {
      if (g.collab_published_post_id) {
        onOpenPost(g.collab_published_post_id);
      } else if (leadActor?.username) {
        onOpenProfile(leadActor.username);
      }
      return;
    }
    if (g.type === 'MESSAGE' && leadActor?.id) {
      onOpenChat(leadActor.id);
    } else if (['TAG', 'LIKE', 'REPOST', 'COLLAB', 'COMMENT', 'REPLY', 'POST'].includes(g.type) && g.target_id) {
      onOpenPost(g.target_id);
    } else if (leadActor?.username) {
      onOpenProfile(leadActor.username);
    } else if (leadActor?.id) {
      onOpenProfile(leadActor.id);
    }
  };

  const renderGroupIcon = (g: GroupedNotification) => {
    if (String(g.title || '').toLowerCase().startsWith('organization')) {
      return <Building2 size={18} color="var(--safe-emerald)" />;
    }
    switch (g.type) {
      case 'FOLLOW':
      case 'SUBSCRIBE':
        return <UserPlus size={18} color="#10B981" />;
      case 'LIKE':
        return <Heart size={18} color="#10B981" fill="#10B981" />;
      case 'REPOST':
        return <Repeat2 size={18} color="#10B981" />;
      case 'POST':
        return <Bell size={18} color="#10B981" fill="#10B981" />;
      case 'COLLAB':
        return (
          <Users
            size={18}
            color={
              String(g.title || '').includes('hold') || String(g.title || '').includes('Declined')
                ? 'var(--ink-secondary)'
                : '#10B981'
            }
          />
        );
      case 'TAG':
        return <AtSign size={18} color="#10B981" />;
      case 'COMMENT':
        return <MessageCircle size={18} color="var(--ink-primary)" />;
      case 'REPLY':
        return <CornerDownRight size={18} color="var(--ink-primary)" />;
      case 'MESSAGE':
        return <MessageCircle size={18} color="#10B981" />;
      case 'SAFETY':
        return <ShieldAlert size={18} color="#D92D20" />;
      default:
        return <Bell size={18} color="var(--ink-secondary)" />;
    }
  };

  const renderGroupHeadline = (g: GroupedNotification) => {
    const first = g.actors[0];
    const second = g.actors[1];
    const renderActorName = (actor: GroupedNotification['actors'][number]) => (
      <span style={{ fontWeight: 700, color: 'var(--ink-primary)', display: 'inline-flex', alignItems: 'center', gap: 3, verticalAlign: 'bottom' }}>
        <span>{actor.display_alias}</span>
        {(actor.kyc_status === 'VERIFIED' || actor.org_verified) && (
          <VerifiedBadge isOrg={Boolean(actor.org_verified)} size={13} />
        )}
        {actor.affiliated_org && <AffiliateBadge org={actor.affiliated_org} size={13} />}
      </span>
    );
    const firstNode = first ? renderActorName(first) : null;
    const secondNode = second ? renderActorName(second) : null;

    if (g.kind === 'POST_BELL_GROUP') {
      const others = Math.max(0, g.actor_count - 1);
      return (
        <>
          New post notifications for {firstNode}
          {others === 1 && secondNode ? (
            <>
              {' '}and {secondNode}
            </>
          ) : others > 1 ? (
            <>
              {' '}and <strong>{others} others</strong>
            </>
          ) : null}
        </>
      );
    }

    if (g.kind === 'ACTOR_MULTI_LIKE' && firstNode) {
      return (
        <>
          {firstNode} liked <strong>{g.total_count}</strong> of your posts
        </>
      );
    }

    if (g.kind === 'TARGET_GROUP' && firstNode) {
      const others = Math.max(0, g.actor_count - 1);
      const verb = g.type === 'REPOST' ? 'reposted' : 'liked';
      return (
        <>
          {firstNode}
          {others === 1 && secondNode ? (
            <>
              {' '}and {secondNode}
            </>
          ) : others > 1 ? (
            <>
              {' '}and <strong>{others} others</strong>
            </>
          ) : null}{' '}
          {verb} your post
        </>
      );
    }

    if (g.title) {
      return <strong>{g.title}</strong>;
    }
    return firstNode || <strong>Notification</strong>;
  };

  const hasUnread = items.some((i) => i.is_read === 0);

  return (
    <div>
      {(webPerm === 'default' || hasUnread) && (
        <div className="row" style={{ justifyContent: 'flex-end', padding: '8px 16px 4px', gap: 8 }}>
          {webPerm === 'default' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ borderRadius: 999, height: 28, fontSize: 12, fontWeight: 600 }}
              onClick={handleEnableWebAlerts}
            >
              <BellRing size={13} /> Enable alerts
            </button>
          )}
          {hasUnread && (
            <button
              id="btn-read-all"
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--safe-emerald)', fontWeight: 600, height: 28 }}
              onClick={handleReadAll}
            >
              Mark read
            </button>
          )}
        </div>
      )}

      {/* X-style All / Priority / Mentions tabs */}
      <div className="underline-tabs static-tabs" role="tablist" aria-label="Notification filter">
        {(['all', 'priority', 'mentions'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={notifTab === t}
            className={`underline-tab ${notifTab === t ? 'active' : ''}`}
            onClick={() => setNotifTab(t)}
          >
            {t === 'all' ? 'All' : t === 'priority' ? 'Priority' : 'Mentions'}
          </button>
        ))}
      </div>

      {filteredGroups.length === 0 ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>
          You&apos;re all caught up.
        </div>
      ) : (
        filteredGroups.map((g) => (
          <div
            key={g.group_id}
            className={`list-row clickable ${g.is_read === 0 ? 'unread' : ''}`}
            onClick={() => handleOpenGroup(g)}
            style={{ padding: '12px 16px' }}
          >
            <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
              <div style={{ width: 28, display: 'flex', justifyContent: 'flex-end', paddingTop: 4, flexShrink: 0 }}>
                {renderGroupIcon(g)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                {g.actors.length > 0 &&
                  !['verification status update', 'organization verified', 'organization review update', 'wallet credited', 'wallet adjusted'].includes(
                    String(g.title || '').toLowerCase()
                  ) && (
                  <div className="notif-avatar-stack">
                    {g.actors.slice(0, 8).map((actor, i) => (
                      <div
                        key={actor.id || i}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          lineHeight: 0,
                          flexShrink: 0,
                          marginLeft: i > 0 && g.actors.length > 4 ? -8 : 0,
                        }}
                        onClick={(e) => {
                          if (actor.username) {
                            e.stopPropagation();
                            onOpenProfile(actor.username);
                          }
                        }}
                      >
                        <Avatar name={actor.display_alias} avatarUrl={actor.avatar_url || undefined} size={30} />
                      </div>
                    ))}
                  </div>
                )}

                <div className="row-between" style={{ gap: 8, alignItems: 'baseline' }}>
                  <div style={{ fontSize: 14, lineHeight: 1.35, color: 'var(--ink-primary)' }}>
                    {renderGroupHeadline(g)}
                  </div>
                  <span className="muted" style={{ fontSize: 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
                    {formatRelativeTime(g.created_at)}
                  </span>
                </div>

                {g.snippet && (
                  <p
                    style={{
                      margin: '4px 0 0',
                      fontSize: 13.5,
                      color: 'var(--ink-secondary)',
                      wordBreak: 'break-word',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    <RichPostText text={g.snippet} disableLinks emojiSize={16} />
                  </p>
                )}

                {g.type === 'COLLAB' && g.collab_invite_status && g.target_id && (
                  <div
                    className="row"
                    style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(() => {
                      const localState = collabRespondState[g.target_id!];
                      const effectiveStatus =
                        localState && localState !== 'loading'
                          ? localState
                          : g.collab_draft_status === 'PUBLISHED'
                            ? 'PUBLISHED'
                            : g.collab_invite_status || 'PENDING';
                      const isBusy = localState === 'loading';

                      if (effectiveStatus === 'PENDING') {
                        return (
                          <>
                            <button
                              type="button"
                              className="btn btn-safe btn-sm"
                              disabled={isBusy}
                              style={{ height: 32, padding: '0 14px', fontSize: 12.5 }}
                              onClick={() => void handleCollabRespond(g.target_id!, 'accept')}
                            >
                              {isBusy ? 'Saving…' : 'Accept Collab'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={isBusy}
                              style={{ height: 32, padding: '0 14px', fontSize: 12.5 }}
                              onClick={() => void handleCollabRespond(g.target_id!, 'decline')}
                            >
                              Decline
                            </button>
                          </>
                        );
                      }
                      return (
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: 'var(--bg-subtle)',
                            color: effectiveStatus === 'DECLINED' ? 'var(--ink-muted)' : 'var(--safe-emerald)',
                          }}
                        >
                          {effectiveStatus === 'PUBLISHED'
                            ? 'Accepted · Post is live'
                            : effectiveStatus === 'ACCEPTED'
                              ? 'Accepted · Waiting for other collaborators'
                              : 'Declined'}
                        </span>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

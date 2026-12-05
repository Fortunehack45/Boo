import { useEffect, useState } from 'react';
import { Hash } from 'lucide-react';
import { VerifiedBadge, AffiliateBadge } from './VerifiedBadge';
import { apiRequest } from '../api';
import { Avatar } from './Avatar';

export interface ActiveTrigger {
  type: 'mention' | 'hashtag';
  query: string;
  start: number;
  end: number;
}

export function detectTriggerToken(text: string, caretPos: number): ActiveTrigger | null {
  const safeCaret = Math.max(0, Math.min(caretPos, text.length));
  const before = text.slice(0, safeCaret);
  const match = before.match(/(?:^|\s)([@#])([a-zA-Z0-9_]*)$/);
  if (!match) return null;
  const symbol = match[1];
  const query = match[2] || '';
  const start = safeCaret - query.length - 1;
  return {
    type: symbol === '@' ? 'mention' : 'hashtag',
    query,
    start,
    end: safeCaret,
  };
}

interface SuggestUser {
  id: string;
  display_alias: string;
  username: string;
  avatar_url?: string | null;
  kyc_status?: string;
  subscribers_count?: number;
  org_verified?: boolean;
  affiliated_org?: { id: string; display_alias: string; username: string; avatar_url: string; role_label?: string } | null;
}

interface SuggestHashtag {
  tag: string;
  count: number;
}

interface MentionHashtagSuggestProps {
  trigger: ActiveTrigger | null;
  onSelect: (replacement: string, start: number, end: number) => void;
  onDismiss?: () => void;
}

export function MentionHashtagSuggest({
  trigger,
  onSelect,
}: MentionHashtagSuggestProps) {
  const [users, setUsers] = useState<SuggestUser[]>([]);
  const [hashtags, setHashtags] = useState<SuggestHashtag[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!trigger) {
      setUsers([]);
      setHashtags([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const prefix = trigger.type === 'mention' ? '@' : '#';
        const q = encodeURIComponent(`${prefix}${trigger.query}`);
        const res = await apiRequest<{
          users?: SuggestUser[];
          hashtags?: SuggestHashtag[];
        }>(`/api/search/suggestions?q=${q}`);
        if (!cancelled) {
          setUsers(res.users || []);
          setHashtags(res.hashtags || []);
        }
      } catch {
        if (!cancelled) {
          setUsers([]);
          setHashtags([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [trigger?.type, trigger?.query]);

  if (!trigger) return null;

  const isMention = trigger.type === 'mention';
  const cleanTag = trigger.query.toLowerCase().replace(/[^a-z0-9_]/g, '');
  const exactTagExists = hashtags.some((h) => h.tag.toLowerCase() === cleanTag);

  const hasItems = isMention
    ? users.length > 0
    : hashtags.length > 0 || cleanTag.length > 0;

  if (!loading && !hasItems) return null;

  return (
    <div
      role="listbox"
      aria-label={isMention ? 'Mention suggestions' : 'Hashtag suggestions'}
      style={{
        marginTop: 6,
        marginBottom: 4,
        background: 'var(--bg-canvas)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-md)',
        boxShadow: 'var(--shadow-popover)',
        overflow: 'hidden',
        maxHeight: 240,
        overflowY: 'auto',
      }}
    >
      <div
        className="muted"
        style={{
          padding: '6px 12px',
          fontSize: 11.5,
          fontWeight: 600,
          borderBottom: '1px solid var(--border-hairline)',
          background: 'var(--bg-subtle)',
        }}
      >
        {isMention ? 'Tag someone' : 'Suggested hashtags'}
      </div>

      {loading && !hasItems && (
        <div className="muted" style={{ padding: '10px 12px', fontSize: 12.5 }}>
          Searching…
        </div>
      )}

      {isMention &&
        users.map((u) => (
          <button
            key={u.id}
            type="button"
            role="option"
            onMouseDown={(e) => {
              // Prevent textarea blur before selection fires
              e.preventDefault();
              onSelect(`@${u.username} `, trigger.start, trigger.end);
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '8px 12px',
              border: 'none',
              borderBottom: '1px solid var(--border-hairline)',
              background: 'transparent',
              color: 'var(--ink-primary)',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <div className="row" style={{ gap: 9, minWidth: 0, flex: 1 }}>
              <Avatar name={u.display_alias} avatarUrl={u.avatar_url || undefined} size={32} />
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 4 }}>
                  <strong
                    style={{
                      fontSize: 13.5,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {u.display_alias}
                  </strong>
                  {u.kyc_status === 'VERIFIED' && (
                    <><VerifiedBadge size={13} isOrg={Boolean(u.org_verified)} />{u.affiliated_org && <AffiliateBadge org={u.affiliated_org} size={13} />}</>
                  )}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  @{u.username}
                  {typeof u.subscribers_count === 'number'
                    ? ` · ${u.subscribers_count} ${u.subscribers_count === 1 ? 'subscriber' : 'subscribers'}`
                    : ''}
                </div>
              </div>
            </div>
          </button>
        ))}

      {!isMention &&
        hashtags.map((h) => (
          <button
            key={h.tag}
            type="button"
            role="option"
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(`#${h.tag} `, trigger.start, trigger.end);
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '9px 12px',
              border: 'none',
              borderBottom: '1px solid var(--border-hairline)',
              background: 'transparent',
              color: 'var(--ink-primary)',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <div className="row" style={{ gap: 9, minWidth: 0 }}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  background: 'var(--bg-subtle)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--safe-emerald)',
                  flexShrink: 0,
                }}
              >
                <Hash size={14} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>#{h.tag}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {h.count} {h.count === 1 ? 'post' : 'posts'}
                </div>
              </div>
            </div>
          </button>
        ))}

      {!isMention && cleanTag.length > 0 && !exactTagExists && (
        <button
          type="button"
          role="option"
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(`#${cleanTag} `, trigger.start, trigger.end);
          }}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '9px 12px',
            border: 'none',
            background: 'transparent',
            color: 'var(--ink-primary)',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div className="row" style={{ gap: 9, minWidth: 0 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                background: 'var(--bg-subtle)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--ink-secondary)',
                flexShrink: 0,
              }}
            >
              <Hash size={14} />
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>#{cleanTag}</div>
              <div className="muted" style={{ fontSize: 12 }}>
                New hashtag · 0 posts
              </div>
            </div>
          </div>
        </button>
      )}
    </div>
  );
}

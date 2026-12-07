import { useEffect, useState } from 'react';
import { Hash, TrendingUp } from 'lucide-react';
import { VerifiedBadge, AffiliateBadge } from './VerifiedBadge';
import { apiRequest } from '../api';
import { Avatar } from './Avatar';
import { MarketSparkline, formatMarketPrice } from './MarketSparkline';

export interface ActiveTrigger {
  type: 'mention' | 'hashtag' | 'cashtag';
  query: string;
  start: number;
  end: number;
}

export function detectTriggerToken(text: string, caretPos: number): ActiveTrigger | null {
  const safeCaret = Math.max(0, Math.min(caretPos, text.length));
  const before = text.slice(0, safeCaret);
  const match = before.match(/(?:^|\s)([@#$])([a-zA-Z0-9_]*)$/);
  if (!match) return null;
  const symbol = match[1];
  const query = match[2] || '';
  if (symbol === '$' && /[^a-zA-Z]/.test(query)) return null;
  const start = safeCaret - query.length - 1;
  return {
    type: symbol === '@' ? 'mention' : symbol === '$' ? 'cashtag' : 'hashtag',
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

interface SuggestMarket {
  symbol: string;
  name: string;
  type: 'crypto' | 'stock' | 'etf';
  exchange?: string;
  price: number | null;
  changePct: number | null;
  sparkline?: number[];
  image?: string | null;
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
  const [markets, setMarkets] = useState<SuggestMarket[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!trigger) {
      setUsers([]);
      setHashtags([]);
      setMarkets([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        if (trigger.type === 'cashtag') {
          const res = await apiRequest<{ items?: SuggestMarket[] }>(
            `/api/markets/search?q=${encodeURIComponent(trigger.query)}`
          );
          if (!cancelled) {
            setMarkets(res.items || []);
            setUsers([]);
            setHashtags([]);
          }
        } else {
          const prefix = trigger.type === 'mention' ? '@' : '#';
          const q = encodeURIComponent(`${prefix}${trigger.query}`);
          const res = await apiRequest<{
            users?: SuggestUser[];
            hashtags?: SuggestHashtag[];
          }>(`/api/search/suggestions?q=${q}`);
          if (!cancelled) {
            setUsers(res.users || []);
            setHashtags(res.hashtags || []);
            setMarkets([]);
          }
        }
      } catch {
        if (!cancelled) {
          setUsers([]);
          setHashtags([]);
          setMarkets([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [trigger?.type, trigger?.query]);

  if (!trigger) return null;

  const isMention = trigger.type === 'mention';
  const isCashtag = trigger.type === 'cashtag';
  const cleanTag = trigger.query.toLowerCase().replace(/[^a-z0-9_]/g, '');
  const exactTagExists = hashtags.some((h) => h.tag.toLowerCase() === cleanTag);

  const hasItems = isMention
    ? users.length > 0
    : isCashtag
    ? markets.length > 0 || trigger.query.length > 0
    : hashtags.length > 0 || cleanTag.length > 0;

  if (!loading && !hasItems) return null;

  return (
    <div
      role="listbox"
      aria-label={isMention ? 'Mention suggestions' : isCashtag ? 'Market cashtag suggestions' : 'Hashtag suggestions'}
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
        {isMention ? 'Tag someone' : isCashtag ? 'Stocks & Crypto' : 'Suggested hashtags'}
      </div>

      {loading && !hasItems && (
        <div className="muted" style={{ padding: '10px 12px', fontSize: 12.5 }}>
          {isCashtag ? 'Loading live markets…' : 'Searching…'}
        </div>
      )}

      {isCashtag &&
        markets.map((m, idx) => {
          const up = (m.changePct ?? 0) >= 0;
          return (
            <button
              key={`${m.type}:${m.symbol}:${idx}`}
              type="button"
              role="option"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(`$${m.symbol} `, trigger.start, trigger.end);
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
                {m.image ? (
                  <img src={m.image} alt={m.symbol} style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                ) : (
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: '#10B981',
                      flexShrink: 0,
                    }}
                  >
                    <TrendingUp size={13} />
                  </div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 13.5 }}>${m.symbol}</strong>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        padding: '1px 6px',
                        borderRadius: 999,
                        background: 'var(--bg-subtle)',
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase',
                      }}
                    >
                      {m.type}
                    </span>
                  </div>
                  <div
                    className="muted"
                    style={{
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {m.name}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                {m.sparkline && m.sparkline.length >= 2 && (
                  <MarketSparkline values={m.sparkline} positive={up} width={44} height={18} />
                )}
                <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {m.price != null ? `$${formatMarketPrice(m.price)}` : '—'}
                  </div>
                  {m.changePct != null && (
                    <div style={{ fontSize: 11, fontWeight: 700, color: up ? '#10B981' : '#EF4444' }}>
                      {up ? '+' : ''}
                      {m.changePct.toFixed(2)}%
                    </div>
                  )}
                </div>
              </div>
            </button>
          );
        })}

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

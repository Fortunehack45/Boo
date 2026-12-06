import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { CustomEmoji, MessageReaction, MessageReactionDetail } from '../api';
import { Avatar } from './Avatar';

export const QUICK_REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '🔥'] as const;

export function MessageReactionPills({
  reactions,
  customEmojis,
  align = 'left',
  onToggle,
  onOpenDetails,
}: {
  reactions?: MessageReaction[];
  customEmojis: CustomEmoji[];
  align?: 'left' | 'right';
  onToggle: (emoji: string) => void;
  onOpenDetails?: () => void;
}) {
  if (!reactions || reactions.length === 0) return null;

  const totalCount = reactions.reduce((sum, r) => sum + Number(r.count || 0), 0);
  const anyMine = reactions.some((r) => r.reacted_by_me);

  return (
    <div
      style={{
        display: 'flex',
        marginTop: -8,
        marginBottom: 4,
        paddingLeft: align === 'left' ? 6 : 0,
        paddingRight: align === 'right' ? 6 : 0,
        position: 'relative',
        zIndex: 2,
        justifyContent: align === 'right' ? 'flex-end' : 'flex-start',
      }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          if (onOpenDetails) onOpenDetails();
          else if (reactions[0]) onToggle(reactions[0].emoji);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          height: 24,
          padding: '0 8px',
          borderRadius: 999,
          border: anyMine ? '1.5px solid rgba(16, 185, 129, 0.55)' : '1.5px solid var(--bg-canvas)',
          background: 'var(--bg-subtle)',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.28)',
          color: 'var(--ink-primary)',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        {reactions.map((r) => {
          const custom =
            r.emoji.startsWith(':') && r.emoji.endsWith(':')
              ? customEmojis.find((em) => `:${em.shortcode}:` === r.emoji)
              : null;
          return (
            <span
              key={r.emoji}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {custom ? (
                <img
                  src={custom.image_url}
                  alt={custom.shortcode}
                  style={{ width: 15, height: 15, objectFit: 'contain' }}
                />
              ) : (
                <span style={{ fontSize: 14, lineHeight: 1 }}>{r.emoji}</span>
              )}
            </span>
          );
        })}
        {totalCount > 1 && (
          <span
            style={{
              fontVariantNumeric: 'tabular-nums',
              fontSize: 11.5,
              marginLeft: 2,
              color: anyMine ? '#10B981' : 'var(--ink-secondary)',
            }}
          >
            {totalCount}
          </span>
        )}
      </div>
    </div>
  );
}

export function ReactionDetailsSheet({
  open,
  onClose,
  reactions,
  reactors,
  loading,
  customEmojis,
  onRemoveMyReaction,
  onOpenProfile,
}: {
  open: boolean;
  onClose: () => void;
  reactions: MessageReaction[];
  reactors: MessageReactionDetail[];
  loading: boolean;
  customEmojis: CustomEmoji[];
  onRemoveMyReaction: (emoji: string) => void;
  onOpenProfile?: (username: string) => void;
}) {
  const [filterEmoji, setFilterEmoji] = useState<string | null>(null);
  if (!open) return null;

  const totalCount = reactors.length || reactions.reduce((s, r) => s + Number(r.count || 0), 0);
  const visibleReactors = filterEmoji ? reactors.filter((r) => r.emoji === filterEmoji) : reactors;

  const renderEmojiNode = (emojiStr: string, size = 18) => {
    const custom =
      emojiStr.startsWith(':') && emojiStr.endsWith(':')
        ? customEmojis.find((em) => `:${em.shortcode}:` === emojiStr)
        : null;
    if (custom) {
      return <img src={custom.image_url} alt={custom.shortcode} style={{ width: size, height: size, objectFit: 'contain' }} />;
    }
    return <span style={{ fontSize: size, lineHeight: 1 }}>{emojiStr}</span>;
  };

  return (
    <div
      className="drawer-backdrop"
      style={{ zIndex: 185, alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
      onClick={onClose}
    >
      <div
        className="sheet-slide-up"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 480,
          maxHeight: '68dvh',
          background: 'var(--bg-canvas)',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          borderTop: '1px solid var(--border-hairline)',
          padding: '12px 16px calc(16px + env(safe-area-inset-bottom))',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div className="row-between">
          <strong style={{ fontSize: 16 }}>
            {totalCount} {totalCount === 1 ? 'reaction' : 'reactions'}
          </strong>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Filter Chips */}
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
          <button
            type="button"
            onClick={() => setFilterEmoji(null)}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 999,
              border: filterEmoji === null ? '1.5px solid #10B981' : '1px solid var(--border-hairline)',
              background: filterEmoji === null ? 'rgba(16,185,129,0.14)' : 'var(--bg-subtle)',
              color: filterEmoji === null ? '#10B981' : 'var(--ink-primary)',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            All {totalCount}
          </button>
          {reactions.map((r) => (
            <button
              key={r.emoji}
              type="button"
              onClick={() => setFilterEmoji((cur) => (cur === r.emoji ? null : r.emoji))}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 32,
                padding: '0 12px',
                borderRadius: 999,
                border: filterEmoji === r.emoji ? '1.5px solid #10B981' : '1px solid var(--border-hairline)',
                background: filterEmoji === r.emoji ? 'rgba(16,185,129,0.14)' : 'var(--bg-subtle)',
                color: 'var(--ink-primary)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {renderEmojiNode(r.emoji, 15)}
              <span>{r.count}</span>
            </button>
          ))}
        </div>

        {/* Reactor List */}
        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {loading ? (
            <div className="muted" style={{ textAlign: 'center', padding: 20, fontSize: 13 }}>Loading reactions…</div>
          ) : visibleReactors.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', padding: 20, fontSize: 13 }}>No reactions yet.</div>
          ) : (
            visibleReactors.map((item) => (
              <div
                key={`${item.user_id}-${item.emoji}`}
                className="row-between clickable"
                onClick={() => {
                  if (item.is_me) {
                    onRemoveMyReaction(item.emoji);
                  } else if (onOpenProfile) {
                    onClose();
                    onOpenProfile(item.username);
                  }
                }}
                style={{
                  padding: '9px 6px',
                  borderRadius: 10,
                  background: item.is_me ? 'rgba(16, 185, 129, 0.08)' : 'transparent',
                }}
              >
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <Avatar name={item.display_alias} avatarUrl={item.avatar_url || undefined} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.is_me ? 'You' : item.display_alias}
                    </div>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {item.is_me ? 'Tap to remove' : `@${item.username}`}
                    </div>
                  </div>
                </div>
                <div style={{ flexShrink: 0 }}>{renderEmojiNode(item.emoji, 20)}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function QuickReactionBar({
  onPick,
  onOpenMore,
}: {
  onPick: (emoji: string) => void;
  onOpenMore: () => void;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 4,
        padding: '8px 10px',
        borderBottom: '1px solid var(--border-hairline)',
      }}
    >
      {QUICK_REACTION_EMOJIS.map((em) => (
        <button
          key={em}
          type="button"
          onClick={() => onPick(em)}
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            border: 'none',
            background: 'transparent',
            fontSize: 22,
            display: 'grid',
            placeItems: 'center',
            cursor: 'pointer',
            touchAction: 'manipulation',
          }}
        >
          {em}
        </button>
      ))}
      <button
        type="button"
        onClick={onOpenMore}
        aria-label="More emojis"
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          border: '1px solid var(--border-hairline)',
          background: 'var(--bg-subtle)',
          color: 'var(--ink-primary)',
          display: 'grid',
          placeItems: 'center',
          cursor: 'pointer',
          touchAction: 'manipulation',
        }}
      >
        <Plus size={16} />
      </button>
    </div>
  );
}

import { Plus } from 'lucide-react';
import type { CustomEmoji, MessageReaction } from '../api';

export const QUICK_REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '🔥'] as const;

export function MessageReactionPills({
  reactions,
  customEmojis,
  align = 'left',
  onToggle,
}: {
  reactions?: MessageReaction[];
  customEmojis: CustomEmoji[];
  align?: 'left' | 'right';
  onToggle: (emoji: string) => void;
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
        }}
      >
        {reactions.map((r) => {
          const custom =
            r.emoji.startsWith(':') && r.emoji.endsWith(':')
              ? customEmojis.find((em) => `:${em.shortcode}:` === r.emoji)
              : null;
          return (
            <button
              key={r.emoji}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggle(r.emoji);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                touchAction: 'manipulation',
                WebkitTapHighlightColor: 'transparent',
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
            </button>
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

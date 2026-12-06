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

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 4,
        marginTop: -6,
        marginBottom: 2,
        paddingLeft: align === 'left' ? 8 : 0,
        paddingRight: align === 'right' ? 8 : 0,
        position: 'relative',
        zIndex: 2,
        justifyContent: align === 'right' ? 'flex-end' : 'flex-start',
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
              gap: 4,
              height: 22,
              padding: '0 7px',
              borderRadius: 999,
              border: r.reacted_by_me
                ? '1px solid rgba(16, 185, 129, 0.6)'
                : '1px solid var(--border-hairline)',
              background: r.reacted_by_me ? 'var(--bg-canvas)' : 'var(--bg-canvas)',
              boxShadow: '0 1px 4px rgba(0, 0, 0, 0.22)',
              color: r.reacted_by_me ? '#10B981' : 'var(--ink-secondary)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              touchAction: 'manipulation',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            {custom ? (
              <img
                src={custom.image_url}
                alt={custom.shortcode}
                style={{ width: 14, height: 14, objectFit: 'contain' }}
              />
            ) : (
              <span style={{ fontSize: 13, lineHeight: 1 }}>{r.emoji}</span>
            )}
            {r.count > 1 && (
              <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 11 }}>{r.count}</span>
            )}
          </button>
        );
      })}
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

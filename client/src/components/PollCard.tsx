import { useState } from 'react';
import { Check } from 'lucide-react';
import { apiRequest, type PostPoll } from '../api';

function formatPollRemaining(endsAt: string, isEnded: boolean): string {
  if (isEnded) return 'Final results';
  const diffMs = new Date(endsAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Final results';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m left`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h left`;
  const days = Math.floor(hrs / 24);
  return `${days}d left`;
}

export function PollCard({
  postId,
  poll: initialPoll,
  onVoted,
  onToast,
}: {
  postId: string;
  poll: PostPoll;
  onVoted?: (nextPoll: PostPoll) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}) {
  const [poll, setPoll] = useState<PostPoll>(initialPoll);
  const [votingId, setVotingId] = useState<string | null>(null);

  const showResults = Boolean(poll.my_vote) || poll.is_ended;
  const hasImages = poll.options.some((o) => Boolean(o.image_url));
  const maxPct = Math.max(0, ...poll.options.map((o) => o.pct));

  const handleVote = async (optionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (showResults || votingId) return;
    setVotingId(optionId);
    try {
      const res = await apiRequest<{ poll: PostPoll }>(`/api/posts/${encodeURIComponent(postId)}/vote`, {
        method: 'POST',
        body: { optionId },
      });
      setPoll(res.poll);
      onVoted?.(res.poll);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to submit vote.', true);
    } finally {
      setVotingId(null);
    }
  };

  return (
    <div
      style={{ marginTop: 10 }}
      onClick={(e) => e.stopPropagation()}
    >
      {hasImages ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
          }}
        >
          {poll.options.map((opt, idx) => {
            const isMine = poll.my_vote === opt.id;
            const isWinner = showResults && opt.pct > 0 && opt.pct === maxPct;
            const displayLabel = opt.label || `Option ${idx + 1}`;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={showResults || Boolean(votingId)}
                onClick={(e) => handleVote(opt.id, e)}
                style={{
                  position: 'relative',
                  borderRadius: 12,
                  overflow: 'hidden',
                  border: isMine
                    ? '2px solid #10B981'
                    : '1px solid var(--border-hairline)',
                  background: 'var(--bg-subtle)',
                  padding: 0,
                  cursor: showResults ? 'default' : 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {opt.image_url ? (
                  <div style={{ width: '100%', aspectRatio: '4 / 3', overflow: 'hidden', background: '#000' }}>
                    <img
                      src={opt.image_url}
                      alt={displayLabel}
                      loading="lazy"
                      decoding="async"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  </div>
                ) : (
                  <div
                    className="muted"
                    style={{
                      width: '100%',
                      aspectRatio: '4 / 3',
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: 12,
                    }}
                  >
                    No image
                  </div>
                )}

                <div style={{ position: 'relative', padding: '9px 10px', overflow: 'hidden' }}>
                  {showResults && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: '0 auto 0 0',
                        width: `${opt.pct}%`,
                        background: isWinner ? 'rgba(16, 185, 129, 0.22)' : 'var(--bg-hover)',
                        transition: 'width 260ms ease',
                      }}
                    />
                  )}
                  <div
                    className="row-between"
                    style={{ position: 'relative', zIndex: 1, gap: 6, alignItems: 'center' }}
                  >
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: isMine || isWinner ? 700 : 500,
                        color: opt.label ? 'var(--ink-primary)' : 'var(--ink-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {displayLabel}
                    </span>
                    {showResults && (
                      <span
                        className="row"
                        style={{
                          gap: 4,
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: isMine || isWinner ? '#10B981' : 'var(--ink-secondary)',
                          flexShrink: 0,
                        }}
                      >
                        {isMine && <Check size={13} strokeWidth={3} />}
                        {opt.pct}%
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {poll.options.map((opt) => {
            const isMine = poll.my_vote === opt.id;
            const isWinner = showResults && opt.pct > 0 && opt.pct === maxPct;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={showResults || Boolean(votingId)}
                onClick={(e) => handleVote(opt.id, e)}
                style={{
                  position: 'relative',
                  width: '100%',
                  minHeight: 40,
                  padding: '9px 14px',
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: showResults
                    ? isMine
                      ? '1.5px solid #10B981'
                      : '1px solid var(--border-hairline)'
                    : '1.5px solid rgba(16, 185, 129, 0.55)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--ink-primary)',
                  cursor: showResults ? 'default' : 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                {showResults && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: '0 auto 0 0',
                      width: `${opt.pct}%`,
                      background: isWinner ? 'rgba(16, 185, 129, 0.22)' : 'var(--bg-hover)',
                      transition: 'width 260ms ease',
                    }}
                  />
                )}
                <span
                  className="row"
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    gap: 6,
                    fontSize: 14,
                    fontWeight: isMine || isWinner ? 700 : 500,
                    minWidth: 0,
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {opt.label}
                  </span>
                  {isMine && <Check size={14} strokeWidth={3} style={{ color: '#10B981', flexShrink: 0 }} />}
                </span>
                {showResults && (
                  <span
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      fontSize: 13.5,
                      fontWeight: 700,
                      color: isMine || isWinner ? '#10B981' : 'var(--ink-secondary)',
                      flexShrink: 0,
                    }}
                  >
                    {opt.pct}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
        {poll.total_votes} {poll.total_votes === 1 ? 'vote' : 'votes'} · {formatPollRemaining(poll.ends_at, poll.is_ended)}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckSquare,
  MessageCircle,
  Pause,
  PenLine,
  Play,
  Repeat,
  Send,
  Square,
  SquareCheckBig,
  StopCircle,
  Trash2,
} from 'lucide-react';
import { apiRequest, type PostDraft } from '../api';
import { formatScheduleSummary } from './SchedulePostSheet';

interface DraftsPanelProps {
  initialTab?: 'saved' | 'scheduled';
  onBack: () => void;
  onOpenDraftInComposer: (draft: PostDraft) => void;
  onPostPublished?: (postId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

function formatShortDate(iso: string) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getMonth() + 1}/${dt.getDate()}/${String(dt.getFullYear()).slice(-2)}`;
}

export function DraftsPanel({
  initialTab = 'saved',
  onBack,
  onOpenDraftInComposer,
  onPostPublished,
  onToast,
}: DraftsPanelProps) {
  const [tab, setTab] = useState<'saved' | 'scheduled'>(initialTab);
  const [saved, setSaved] = useState<PostDraft[]>([]);
  const [scheduled, setScheduled] = useState<PostDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadDrafts = async () => {
    try {
      const res = await apiRequest<{ saved: PostDraft[]; scheduled: PostDraft[] }>('/api/drafts');
      setSaved(res.saved || []);
      setScheduled(res.scheduled || []);
    } catch {
      onToast('Could not load drafts', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDrafts();
  }, []);

  const currentList = tab === 'saved' ? saved : scheduled;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      await apiRequest('/api/drafts/bulk-delete', {
        method: 'POST',
        body: { ids: Array.from(selectedIds) },
      });
      setSelectedIds(new Set());
      setEditMode(false);
      onToast('Selected drafts deleted');
      await loadDrafts();
    } catch {
      onToast('Could not delete selected drafts', true);
    }
  };

  const handlePauseToggle = async (draft: PostDraft) => {
    setBusyId(draft.id);
    try {
      const endpoint = draft.status === 'PAUSED' ? `/api/drafts/${draft.id}/resume` : `/api/drafts/${draft.id}/pause`;
      await apiRequest(endpoint, { method: 'POST' });
      onToast(draft.status === 'PAUSED' ? 'Scheduled post resumed' : 'Scheduled post paused');
      await loadDrafts();
    } catch {
      onToast('Could not update schedule state', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleStopSchedule = async (draft: PostDraft) => {
    setBusyId(draft.id);
    try {
      await apiRequest(`/api/drafts/${draft.id}/stop`, { method: 'POST' });
      onToast('Schedule stopped — moved to Saved drafts');
      await loadDrafts();
    } catch {
      onToast('Could not stop schedule', true);
    } finally {
      setBusyId(null);
    }
  };

  const handlePublishNow = async (draft: PostDraft) => {
    setBusyId(draft.id);
    try {
      const res = await apiRequest<{ postId: string }>(`/api/drafts/${draft.id}/publish-now`, { method: 'POST' });
      onToast('Post published now');
      await loadDrafts();
      if (res.postId) onPostPublished?.(res.postId);
    } catch {
      onToast('Could not publish post', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteOne = async (draft: PostDraft) => {
    setBusyId(draft.id);
    try {
      await apiRequest(`/api/drafts/${draft.id}`, { method: 'DELETE' });
      onToast('Deleted');
      await loadDrafts();
    } catch {
      onToast('Could not delete item', true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-canvas)', color: 'var(--ink-primary)' }}>
      {/* Sticky Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: 'var(--bg-canvas)',
          borderBottom: '1px solid var(--border-hairline)',
          paddingTop: 'var(--safe-top, 0px)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            height: 52,
            padding: '0 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <button
              type="button"
              aria-label="Back"
              onClick={onBack}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-primary)',
                cursor: 'pointer',
                padding: 4,
                display: 'inline-flex',
              }}
            >
              <ArrowLeft size={20} />
            </button>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Drafts</h1>
          </div>

          {currentList.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setEditMode((v) => !v);
                setSelectedIds(new Set());
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--safe-emerald)',
                fontSize: 14.5,
                fontWeight: 700,
                cursor: 'pointer',
                padding: '6px 8px',
              }}
            >
              {editMode ? 'Done' : 'Edit'}
            </button>
          )}
        </div>

        {/* Saved | Scheduled Tabs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
          <button
            type="button"
            onClick={() => {
              setTab('saved');
              setEditMode(false);
              setSelectedIds(new Set());
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '12px 8px',
              border: 'none',
              background: 'transparent',
              color: tab === 'saved' ? 'var(--ink-primary)' : 'var(--ink-muted)',
              fontWeight: tab === 'saved' ? 700 : 600,
              fontSize: 14,
              borderBottom: tab === 'saved' ? '2.5px solid var(--ink-primary)' : '2.5px solid transparent',
              cursor: 'pointer',
            }}
          >
            <PenLine size={15} />
            <span>Saved{saved.length > 0 ? ` (${saved.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('scheduled');
              setEditMode(false);
              setSelectedIds(new Set());
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '12px 8px',
              border: 'none',
              background: 'transparent',
              color: tab === 'scheduled' ? 'var(--ink-primary)' : 'var(--ink-muted)',
              fontWeight: tab === 'scheduled' ? 700 : 600,
              fontSize: 14,
              borderBottom: tab === 'scheduled' ? '2.5px solid var(--ink-primary)' : '2.5px solid transparent',
              cursor: 'pointer',
            }}
          >
            <CalendarClock size={15} />
            <span>Scheduled{scheduled.length > 0 ? ` (${scheduled.length})` : ''}</span>
          </button>
        </div>
      </header>

      {/* Body */}
      <div style={{ paddingBottom: editMode ? 84 : 40 }}>
        {loading ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 14 }}>
            Loading drafts…
          </div>
        ) : currentList.length === 0 ? (
          <div style={{ padding: '56px 24px', textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
              {tab === 'saved' ? 'No saved drafts yet' : 'No scheduled posts'}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
              {tab === 'saved'
                ? 'Unfinished posts you save from the composer will appear here so you can finish them anytime.'
                : 'Schedule a post from the composer using the calendar icon — set a one-time date or repeat hourly, daily, weekly, monthly, or yearly.'}
            </div>
          </div>
        ) : (
          currentList.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const isPaused = item.status === 'PAUSED';
            const threadCount = item.thread_items?.length || 0;
            const mediaCount = item.media_items?.length || 0;

            return (
              <div
                key={item.id}
                onClick={() => {
                  if (editMode) toggleSelect(item.id);
                  else onOpenDraftInComposer(item);
                }}
                style={{
                  padding: '14px 16px',
                  borderBottom: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                  display: 'flex',
                  gap: 12,
                  alignItems: 'flex-start',
                  background: isSelected ? 'var(--bg-subtle)' : 'transparent',
                }}
              >
                {editMode && (
                  <div style={{ paddingTop: 2, color: isSelected ? 'var(--safe-emerald)' : 'var(--ink-muted)' }}>
                    {isSelected ? <SquareCheckBig size={19} /> : <Square size={19} />}
                  </div>
                )}

                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Context row: Reply or Scheduled time */}
                  {item.reply_to_username && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 12.5,
                        color: 'var(--ink-muted)',
                        marginBottom: 4,
                      }}
                    >
                      <MessageCircle size={12} />
                      <span>Replying to @{item.reply_to_username}</span>
                    </div>
                  )}

                  {tab === 'scheduled' && item.scheduled_for && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                        marginBottom: 5,
                        fontSize: 12.5,
                        color: isPaused ? 'var(--ink-muted)' : 'var(--safe-emerald)',
                        fontWeight: 600,
                      }}
                    >
                      <CalendarClock size={13} />
                      <span>{formatScheduleSummary(item.scheduled_for, item.repeat_rule)}</span>
                      {isPaused && (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: 'var(--bg-subtle)',
                            border: '1px solid var(--border-strong)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          Paused
                        </span>
                      )}
                      {item.repeat_rule && item.repeat_rule !== 'once' && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            fontSize: 11,
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: 'var(--bg-subtle)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          <Repeat size={10} /> {item.repeat_rule}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Post content preview */}
                  <div
                    style={{
                      fontSize: 14.5,
                      fontWeight: 600,
                      lineHeight: 1.42,
                      color: 'var(--ink-primary)',
                      display: '-webkit-box',
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {item.content || (mediaCount > 0 ? `[${mediaCount} media attachment${mediaCount > 1 ? 's' : ''}]` : 'Untitled draft')}
                  </div>

                  {/* Meta line */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      marginTop: 6,
                      fontSize: 12.5,
                      color: 'var(--ink-muted)',
                    }}
                  >
                    <span>{formatShortDate(item.updated_at)}</span>
                    {threadCount > 0 && <span>+{threadCount} thread {threadCount === 1 ? 'post' : 'posts'}</span>}
                    {mediaCount > 0 && <span>{mediaCount} media</span>}
                  </div>

                  {/* Scheduled Controls: Pause/Resume, Stop, Post Now, Delete */}
                  {tab === 'scheduled' && !editMode && (
                    <div
                      style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handlePauseToggle(item)}
                        style={actionPillStyle}
                      >
                        {isPaused ? <Play size={12} /> : <Pause size={12} />}
                        <span>{isPaused ? 'Resume' : 'Pause'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleStopSchedule(item)}
                        style={actionPillStyle}
                      >
                        <StopCircle size={12} />
                        <span>Stop</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handlePublishNow(item)}
                        style={actionPillStyle}
                      >
                        <Send size={12} />
                        <span>Post now</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleDeleteOne(item)}
                        style={{ ...actionPillStyle, color: 'var(--sos-crimson)' }}
                      >
                        <Trash2 size={12} />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bulk delete bar in Edit mode */}
      {editMode && (
        <div
          style={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 40,
            background: 'var(--bg-canvas)',
            borderTop: '1px solid var(--border-hairline)',
            padding: '10px 16px calc(10px + var(--safe-bottom, 0px))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (selectedIds.size === currentList.length) setSelectedIds(new Set());
              else setSelectedIds(new Set(currentList.map((d) => d.id)));
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink-primary)',
              fontSize: 13.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <CheckSquare size={15} />
            <span>{selectedIds.size === currentList.length ? 'Deselect all' : 'Select all'}</span>
          </button>

          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={handleBulkDelete}
            style={{
              border: 'none',
              background: selectedIds.size > 0 ? 'var(--sos-crimson)' : 'var(--bg-subtle)',
              color: selectedIds.size > 0 ? '#FFFFFF' : 'var(--ink-muted)',
              padding: '8px 16px',
              borderRadius: 999,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: selectedIds.size > 0 ? 'pointer' : 'not-allowed',
            }}
          >
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </button>
        </div>
      )}
    </div>
  );
}

const actionPillStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '6px 11px',
  borderRadius: 999,
  border: 'none',
  background: 'var(--bg-subtle)',
  color: 'var(--ink-primary)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

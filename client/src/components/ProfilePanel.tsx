import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CalendarCheck,
  Camera,
  CheckCircle2,
  CornerDownRight,
  Edit3,
  FlaskConical,
  Heart,
  History,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, formatRelativeTime, type FeedPost, type FullProfileResponse, type User } from '../api';
import { analyzeAndPrepareImage, type MediaAudit } from '../utils/mediaAuthenticity';
import { Avatar, BANNER_PRESETS, getBannerStyle } from './Avatar';
import { Dropdown } from './Dropdown';
import { ImageEditorModal } from './ImageEditorModal';
import { PostCard } from './PostCard';

interface ProfilePanelProps {
  currentUser: User;
  profileIdentifier: string;
  isViewingOther: boolean;
  onBack?: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onOpenPost: (postId: string) => void;
  onSharePost: (post: FeedPost) => void;
  onClickHashtag: (tag: string) => void;
  onMessageUser: (userId: string) => void;
  onBookWithUser: (userId: string) => void;
  onOpenWallet: () => void;
  onProfileUpdated: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const BANNER_DROPDOWN_OPTIONS = Object.entries(BANNER_PRESETS).map(([value, meta]) => ({
  value,
  label: meta.label,
  swatch: meta.css,
}));

export function ProfilePanel({
  currentUser,
  profileIdentifier,
  isViewingOther,
  onBack,
  onOpenProfile,
  onOpenPost,
  onSharePost,
  onClickHashtag,
  onMessageUser,
  onBookWithUser,
  onOpenWallet,
  onProfileUpdated,
  onToast,
}: ProfilePanelProps) {
  const [data, setData] = useState<FullProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'posts' | 'replies' | 'reposts' | 'collabs' | 'likes'>('posts');
  const [showHistory, setShowHistory] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editAlias, setEditAlias] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editAvatar, setEditAvatar] = useState('preset:emerald');
  const [editBanner, setEditBanner] = useState('banner:lagos-dusk');
  const [avatarAudit, setAvatarAudit] = useState<MediaAudit | null>(null);
  const [bannerAudit, setBannerAudit] = useState<MediaAudit | null>(null);
  const [avatarCheck, setAvatarCheck] = useState<{ state: 'idle' | 'scanning' | 'ok' | 'error'; text: string }>({
    state: 'idle',
    text: '',
  });
  const [bannerCheck, setBannerCheck] = useState<{ state: 'idle' | 'scanning' | 'ok' | 'error'; text: string }>({
    state: 'idle',
    text: '',
  });
  const [saving, setSaving] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ mode: 'avatar' | 'banner'; src: string } | null>(null);
  const [subsModal, setSubsModal] = useState<'subscribers' | 'subscribing' | null>(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsHidden, setSubsHidden] = useState(false);
  const [subsData, setSubsData] = useState<{
    subscribers: Array<{ id: string; display_alias: string; username: string; avatar_url: string; kyc_status: string; precise_location: string; city: string; is_subscribed: boolean }>;
    subscribing: Array<{ id: string; display_alias: string; username: string; avatar_url: string; kyc_status: string; precise_location: string; city: string; is_subscribed: boolean }>;
  }>({ subscribers: [], subscribing: [] });

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  const loadProfile = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<FullProfileResponse>(`/api/users/${encodeURIComponent(profileIdentifier)}/profile`);
      setData(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load profile.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile(false);
    setSubTab('posts');
    setShowHistory(false);
    setSubsModal(null);
  }, [profileIdentifier]);

  const openSubsModal = async (initialTab: 'subscribers' | 'subscribing') => {
    if (!data) return;
    setSubsModal(initialTab);
    setSubsLoading(true);
    try {
      const res = await apiRequest<{
        hidden: boolean;
        subscribers: typeof subsData.subscribers;
        subscribing: typeof subsData.subscribing;
      }>(`/api/users/${encodeURIComponent(data.profile.id)}/subscriptions`);
      setSubsHidden(res.hidden);
      setSubsData({ subscribers: res.subscribers || [], subscribing: res.subscribing || [] });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load list.', true);
    } finally {
      setSubsLoading(false);
    }
  };

  const openEditModal = () => {
    if (!data) return;
    setEditAlias(data.profile.display_alias);
    setEditUsername(data.profile.username);
    setEditBio(data.profile.bio);
    setEditAvatar(data.profile.avatar_url || 'preset:emerald');
    setEditBanner(data.profile.banner_url || 'banner:lagos-dusk');
    setAvatarAudit(null);
    setBannerAudit(null);
    setAvatarCheck({ state: 'idle', text: '' });
    setBannerCheck({ state: 'idle', text: '' });
    setEditing(true);
  };

  const handleSelectAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarCheck({ state: 'scanning', text: 'Scanning face & SynthID / AI authenticity…' });
    try {
      const result = await analyzeAndPrepareImage(file, { requireFace: true, maxDim: 1200 });
      if (!result.ok || !result.dataUrl) {
        setAvatarAudit(result.audit);
        setAvatarCheck({ state: 'error', text: result.error || 'Profile photo rejected.' });
        onToast(result.error || 'Profile photo rejected.', true);
        return;
      }
      setAvatarAudit(result.audit);
      setAvatarCheck({
        state: 'ok',
        text: 'Face & authentic photo verified. Adjust framing below.',
      });
      setCropTarget({ mode: 'avatar', src: result.dataUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to inspect profile photo.';
      setAvatarCheck({ state: 'error', text: msg });
      onToast(msg, true);
    }
  };

  const handleSelectBannerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBannerCheck({ state: 'scanning', text: 'Scanning banner for SynthID / AI generation…' });
    try {
      const result = await analyzeAndPrepareImage(file, { requireFace: false, maxDim: 1600 });
      if (!result.ok || !result.dataUrl) {
        setBannerAudit(result.audit);
        setBannerCheck({ state: 'error', text: result.error || 'Banner image rejected.' });
        onToast(result.error || 'Banner image rejected.', true);
        return;
      }
      setBannerAudit(result.audit);
      setBannerCheck({
        state: 'ok',
        text: 'Authentic banner verified. Adjust crop & framing below.',
      });
      setCropTarget({ mode: 'banner', src: result.dataUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to inspect banner photo.';
      setBannerCheck({ state: 'error', text: msg });
      onToast(msg, true);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (avatarCheck.state === 'scanning' || bannerCheck.state === 'scanning') return;
    setSaving(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: {
          displayAlias: editAlias,
          username: editUsername.toLowerCase().trim(),
          bio: editBio,
          avatarUrl: editAvatar,
          bannerUrl: editBanner,
          avatarAudit: avatarAudit || undefined,
          bannerAudit: bannerAudit || undefined,
        },
      });
      setEditing(false);
      await onProfileUpdated();
      if (res.user.username !== profileIdentifier && !isViewingOther) {
        onOpenProfile(res.user.username);
      } else {
        await loadProfile(true);
      }
      onToast('Profile updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update profile.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleSubscribe = async () => {
    if (!data) return;
    try {
      await apiRequest(`/api/users/${data.profile.id}/subscribe`, { method: 'POST' });
      await loadProfile(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to subscribe.', true);
    }
  };

  const handleLike = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    await loadProfile(true);
  };

  const handleRepost = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/repost`, { method: 'POST' });
    await loadProfile(true);
  };

  const handleBookmark = async (postId: string) => {
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST' });
    await loadProfile(true);
    onToast(res.bookmarked ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
  };

  if (loading && !data) {
    return <div className="section-pad muted" style={{ textAlign: 'center', padding: 36 }}>Loading profile…</div>;
  }

  if (!data) {
    return <div className="section-pad muted">Profile not found.</div>;
  }

  const { profile } = data;
  const isMe = profile.id === currentUser.id;
  const joinedFormatted = new Date(profile.created_at).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const effectiveTab = !isMe && subTab === 'likes' ? 'posts' : subTab;
  const activePostList =
    effectiveTab === 'posts'
      ? data.posts
      : effectiveTab === 'reposts'
        ? data.reposts
        : effectiveTab === 'collabs'
          ? data.collabs
          : effectiveTab === 'likes' && isMe
            ? data.likes || []
            : [];

  return (
    <div>
      {isViewingOther && onBack && (
        <div className="row" style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-hairline)' }}>
          <button id="btn-profile-back" className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={16} /> Back
          </button>
        </div>
      )}

      {/* Full-Bleed Profile Banner */}
      <div className="profile-banner-wrap">
        <div className="profile-banner" style={getBannerStyle(profile.banner_url)} />
        {isMe && (
          <button
            type="button"
            className="profile-camera-chip"
            onClick={openEditModal}
            aria-label="Change banner"
          >
            <Camera size={13} /> Banner
          </button>
        )}
      </div>

      {/* Profile Info Block */}
      <div className="profile-body">
        <div className="profile-avatar-row">
          <div className="profile-avatar-edit-wrap">
            <Avatar name={profile.display_alias} avatarUrl={profile.avatar_url} size={78} />
            {isMe && (
              <button
                type="button"
                className="profile-avatar-camera-btn"
                onClick={openEditModal}
                aria-label="Change profile photo"
              >
                <Camera size={13} />
              </button>
            )}
          </div>
          <div className="row" style={{ gap: 6 }}>
            {isMe ? (
              <>
                <button id="btn-profile-wallet" className="btn btn-secondary btn-sm" onClick={onOpenWallet}>
                  <Wallet size={14} /> Wallet
                </button>
                <button id="btn-edit-profile" className="btn btn-primary btn-sm" onClick={openEditModal}>
                  <Edit3 size={14} /> Edit Profile
                </button>
              </>
            ) : (
              <>
                <button
                  id="btn-subscribe-profile"
                  className={`btn btn-sm ${profile.is_subscribed ? 'btn-secondary' : 'btn-primary'}`}
                  onClick={handleSubscribe}
                >
                  {profile.is_subscribed ? <><UserCheck size={14} /> Subscribed</> : <><UserPlus size={14} /> Subscribe</>}
                </button>
                <button className="btn btn-secondary btn-icon" title="Message" onClick={() => onMessageUser(profile.id)}>
                  <MessageCircle size={15} />
                </button>
                <button className="btn btn-safe btn-icon" title="Book Safe Appointment" onClick={() => onBookWithUser(profile.id)}>
                  <CalendarCheck size={15} />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Name, @username & Verification */}
        <div className="row" style={{ gap: 7, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 21, fontWeight: 700 }}>{profile.display_alias}</h1>
          {profile.kyc_status === 'VERIFIED' ? (
            <span className="badge badge-safe">
              <ShieldCheck size={12} /> Verified 18+
            </span>
          ) : (
            <span className="badge badge-warn">{profile.kyc_status}</span>
          )}
          {profile.health_pass?.status === 'VALID' && (
            <span className="badge badge-safe">
              <FlaskConical size={11} /> Lab Pass
            </span>
          )}
        </div>
        <div className="muted mono" style={{ fontSize: 13, marginTop: 2 }}>@{profile.username}</div>

        {/* Bio */}
        {profile.bio && (
          <p style={{ margin: '10px 0 0', fontSize: 14.5, lineHeight: 1.5, wordBreak: 'break-word' }}>{profile.bio}</p>
        )}

        {/* Precise Nigeria Location, Account Created Date, Username Change Count */}
        <div className="profile-meta-list">
          <div className="profile-meta-item">
            <MapPin size={14} color="#0B7A5C" style={{ flexShrink: 0 }} />
            <span>{profile.precise_location || profile.city}</span>
          </div>
          <div className="profile-meta-item">
            <Calendar size={14} style={{ flexShrink: 0 }} />
            <span>Joined {joinedFormatted}</span>
          </div>
          <div className="profile-meta-item">
            <History size={14} color={profile.username_change_count > 0 ? '#B54708' : '#868C98'} style={{ flexShrink: 0 }} />
            <span>
              Username changed{' '}
              <strong>
                {profile.username_change_count} {profile.username_change_count === 1 ? 'time' : 'times'}
              </strong>
            </span>
            {profile.username_history.length > 0 && (
              <button
                type="button"
                className="link-inline"
                style={{ fontSize: 12, color: 'var(--safe-emerald)', marginLeft: 4 }}
                onClick={() => setShowHistory((v) => !v)}
              >
                {showHistory ? 'Hide history' : 'View history'}
              </button>
            )}
          </div>
        </div>

        {showHistory && profile.username_history.length > 0 && (
          <div className="card-subtle" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Username Change Log</div>
            {profile.username_history.map((h, i) => (
              <div key={i} className="row-between mono" style={{ marginTop: 3 }}>
                <span>@{h.old_username} → @{h.new_username}</span>
                <span className="muted">{new Date(h.changed_at).toLocaleDateString('en-NG')}</span>
              </div>
            ))}
          </div>
        )}

        <div className="profile-stats">
          <button
            id="btn-view-subscribers"
            type="button"
            className="link-inline"
            style={{ color: 'var(--ink-primary)', fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 4 }}
            onClick={() => openSubsModal('subscribers')}
          >
            <strong>{profile.subscribers_count}</strong>
            <span className="muted">{profile.subscribers_count === 1 ? 'Subscriber' : 'Subscribers'}</span>
          </button>
          <button
            id="btn-view-subscribing"
            type="button"
            className="link-inline"
            style={{ color: 'var(--ink-primary)', fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 4 }}
            onClick={() => openSubsModal('subscribing')}
          >
            <strong>{profile.subscribing_count}</strong>
            <span className="muted">Subscribing</span>
          </button>
          {!isMe && profile.show_subscriptions_public === 0 && (
            <span className="muted" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <Lock size={11} /> Private
            </span>
          )}
        </div>
      </div>

      {/* Native Underline Tabs: Posts | Replies | Reposts | Collabs | Likes (Private to Owner) */}
      <div className="underline-tabs static-tabs scrollable-tabs" role="tablist" aria-label="Profile content tabs">
        <button
          id="profile-tab-posts"
          type="button"
          className={`underline-tab ${effectiveTab === 'posts' ? 'active' : ''}`}
          onClick={() => setSubTab('posts')}
        >
          Posts ({data.posts.length})
        </button>
        <button
          id="profile-tab-replies"
          type="button"
          className={`underline-tab ${effectiveTab === 'replies' ? 'active' : ''}`}
          onClick={() => setSubTab('replies')}
        >
          Replies ({(data.replies || []).length})
        </button>
        <button
          id="profile-tab-reposts"
          type="button"
          className={`underline-tab ${effectiveTab === 'reposts' ? 'active' : ''}`}
          onClick={() => setSubTab('reposts')}
        >
          Reposts ({data.reposts.length})
        </button>
        <button
          id="profile-tab-collabs"
          type="button"
          className={`underline-tab ${effectiveTab === 'collabs' ? 'active' : ''}`}
          onClick={() => setSubTab('collabs')}
        >
          Collabs ({data.collabs.length})
        </button>
        {isMe && (
          <button
            id="profile-tab-likes"
            type="button"
            className={`underline-tab ${effectiveTab === 'likes' ? 'active' : ''}`}
            onClick={() => setSubTab('likes')}
          >
            <span className="row" style={{ gap: 4, justifyContent: 'center' }}>
              <Lock size={11} /> Likes ({(data.likes || []).length})
            </span>
          </button>
        )}
      </div>

      {effectiveTab === 'likes' && isMe && (
        <div
          className="row muted"
          style={{
            gap: 6,
            padding: '8px 16px',
            fontSize: 12,
            background: 'var(--bg-subtle)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <Lock size={12} />
          <span>Your liked posts are private — only you can see this tab.</span>
        </div>
      )}

      {effectiveTab === 'replies' ? (
        (data.replies || []).length === 0 ? (
          <div className="section-pad muted" style={{ textAlign: 'center', padding: 36, fontSize: 13.5 }}>
            No replies yet.
          </div>
        ) : (
          (data.replies || []).map((rep) => (
            <article
              key={rep.id}
              className="feed-item"
              style={{ cursor: 'pointer' }}
              onClick={() => onOpenPost(rep.post_id)}
            >
              <div className="row muted" style={{ gap: 6, fontSize: 12.5, marginBottom: 6 }}>
                <CornerDownRight size={13} />
                <span>
                  Replying to <strong style={{ color: '#1D9BF0' }}>@{rep.post_author_username}</strong>
                </span>
                <span>·</span>
                <span>{formatRelativeTime(rep.created_at)}</span>
              </div>
              <p className="post-body" style={{ marginTop: 0 }}>{rep.content}</p>
              <div
                className="card-subtle muted"
                style={{
                  marginTop: 8,
                  padding: '8px 10px',
                  fontSize: 12.5,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <strong>{rep.post_author_alias}:</strong> {rep.post_content || 'Media post'}
              </div>
              {rep.likes_count > 0 && (
                <div className="row muted" style={{ gap: 4, marginTop: 6, fontSize: 12 }}>
                  <Heart size={12} /> {rep.likes_count}
                </div>
              )}
            </article>
          ))
        )
      ) : activePostList.length === 0 ? (
        <div className="section-pad muted" style={{ textAlign: 'center', padding: 36, fontSize: 13.5 }}>
          No {effectiveTab} yet.
        </div>
      ) : (
        activePostList.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onOpenProfile={onOpenProfile}
            onOpenPost={onOpenPost}
            onSharePost={onSharePost}
            onClickHashtag={onClickHashtag}
            onLike={handleLike}
            onRepost={handleRepost}
            onBookmark={handleBookmark}
          />
        ))
      )}

      {/* Edit Profile Modal (Real Face PFP + Banner Upload + SynthID/AI Check) */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxHeight: '90dvh', overflowY: 'auto' }}>
            <h2 style={{ fontSize: 18, marginBottom: 14 }}>Edit Profile</h2>
            <form className="form-stack" onSubmit={handleSaveProfile} autoComplete="off">
              {/* Banner Preview + Upload */}
              <div className="field">
                <label>Profile Banner</label>
                <div
                  style={{
                    ...getBannerStyle(editBanner),
                    height: 92,
                    borderRadius: 10,
                    position: 'relative',
                    border: '1px solid var(--border-hairline)',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ position: 'absolute', bottom: 8, right: 10, display: 'flex', gap: 6 }}>
                    {(editBanner.startsWith('data:image/') || editBanner.startsWith('http')) && (
                      <button
                        type="button"
                        className="profile-camera-chip"
                        style={{ position: 'static' }}
                        onClick={() => setCropTarget({ mode: 'banner', src: editBanner })}
                      >
                        <SlidersHorizontal size={12} /> Adjust
                      </button>
                    )}
                    <button
                      type="button"
                      className="profile-camera-chip"
                      style={{ position: 'static' }}
                      onClick={() => bannerInputRef.current?.click()}
                    >
                      <ImageIcon size={13} /> Upload photo
                    </button>
                  </div>
                </div>
                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleSelectBannerFile}
                />
                {bannerCheck.state !== 'idle' && (
                  <div className={`authenticity-status ${bannerCheck.state}`}>
                    {bannerCheck.state === 'scanning' && <Loader2 size={14} />}
                    {bannerCheck.state === 'ok' && <CheckCircle2 size={14} />}
                    {bannerCheck.state === 'error' && <AlertTriangle size={14} />}
                    <span>{bannerCheck.text}</span>
                  </div>
                )}
                <Dropdown
                  id="dd-edit-banner"
                  value={editBanner.startsWith('banner:') ? editBanner : ''}
                  options={BANNER_DROPDOWN_OPTIONS}
                  onChange={(v) => {
                    setEditBanner(v);
                    setBannerAudit(null);
                    setBannerCheck({ state: 'idle', text: '' });
                  }}
                  placeholder="Or choose a preset gradient…"
                />
              </div>

              {/* Profile Picture (Mandatory Real Face Photo + AI Check) */}
              <div className="field">
                <label>Profile Picture (Must show your real face)</label>
                <div className="card-subtle" style={{ padding: 12 }}>
                  <div className="row" style={{ gap: 12 }}>
                    <Avatar name={editAlias || profile.display_alias} avatarUrl={editAvatar} size={58} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <button
                          id="btn-upload-avatar"
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => avatarInputRef.current?.click()}
                        >
                          <ImageIcon size={13} /> Upload photo
                        </button>
                        <button
                          id="btn-selfie-avatar"
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => selfieInputRef.current?.click()}
                        >
                          <Camera size={13} /> Take selfie
                        </button>
                        {(editAvatar.startsWith('data:image/') || editAvatar.startsWith('http')) && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setCropTarget({ mode: 'avatar', src: editAvatar })}
                          >
                            <SlidersHorizontal size={13} /> Adjust
                          </button>
                        )}
                      </div>
                      <p className="muted" style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.4 }}>
                        Must be a real photo showing your face (makeup &amp; glasses are fine). AI-generated images are blocked.
                      </p>
                    </div>
                  </div>

                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleSelectAvatarFile}
                  />
                  <input
                    ref={selfieInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    style={{ display: 'none' }}
                    onChange={handleSelectAvatarFile}
                  />

                  {avatarCheck.state !== 'idle' && (
                    <div className={`authenticity-status ${avatarCheck.state}`} style={{ marginTop: 10 }}>
                      {avatarCheck.state === 'scanning' && <Loader2 size={14} />}
                      {avatarCheck.state === 'ok' && <CheckCircle2 size={14} />}
                      {avatarCheck.state === 'error' && <AlertTriangle size={14} />}
                      <span>{avatarCheck.text}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="field">
                <label htmlFor="edit-alias">Display Name</label>
                <input id="edit-alias" className="input" value={editAlias} onChange={(e) => setEditAlias(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="edit-username">
                  @username (changes increment your public transparency counter)
                </label>
                <input
                  id="edit-username"
                  className="input mono"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value.replace(/^@/, ''))}
                  required
                />
              </div>
              <div className="field">
                <label>Detected Location (auto-verified in Settings)</label>
                <div className="card-subtle" style={{ padding: '9px 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  {profile.precise_location || profile.city}
                </div>
              </div>
              <div className="field">
                <label htmlFor="edit-bio">Bio</label>
                <textarea id="edit-bio" className="textarea" rows={3} maxLength={300} value={editBio} onChange={(e) => setEditBio(e.target.value)} />
              </div>
              <div className="grid-2" style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
                <button
                  id="btn-save-profile"
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving || avatarCheck.state === 'scanning' || bannerCheck.state === 'scanning'}
                >
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Image Crop & Adjustment Studio Modal */}
      {cropTarget && (
        <ImageEditorModal
          src={cropTarget.src}
          mode={cropTarget.mode}
          onCancel={() => setCropTarget(null)}
          onApply={(croppedDataUrl) => {
            if (cropTarget.mode === 'avatar') {
              setEditAvatar(croppedDataUrl);
              setAvatarCheck({ state: 'ok', text: 'Face & framing ready. Tap Save Changes.' });
            } else {
              setEditBanner(croppedDataUrl);
              setBannerCheck({ state: 'ok', text: 'Banner framing ready. Tap Save Changes.' });
            }
            setCropTarget(null);
          }}
        />
      )}

      {/* Subscribers / Subscribing Modal (Respects Public/Private Visibility Setting) */}
      {subsModal && (
        <div className="modal-backdrop" onClick={() => setSubsModal(null)}>
          <div
            className="modal-sheet"
            style={{ maxHeight: '82dvh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>@{profile.username}</div>
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => setSubsModal(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="underline-tabs static-tabs" role="tablist">
              <button
                type="button"
                className={`underline-tab ${subsModal === 'subscribers' ? 'active' : ''}`}
                onClick={() => setSubsModal('subscribers')}
              >
                Subscribers ({profile.subscribers_count})
              </button>
              <button
                type="button"
                className={`underline-tab ${subsModal === 'subscribing' ? 'active' : ''}`}
                onClick={() => setSubsModal('subscribing')}
              >
                Subscribing ({profile.subscribing_count})
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto' }}>
              {subsLoading ? (
                <div className="section-pad muted" style={{ textAlign: 'center', padding: 32 }}>
                  Loading…
                </div>
              ) : subsHidden ? (
                <div className="section-pad" style={{ textAlign: 'center', padding: 38 }}>
                  <Lock size={26} color="var(--ink-muted)" style={{ marginBottom: 8 }} />
                  <div style={{ fontWeight: 600 }}>List is private</div>
                  <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
                    @{profile.username} chose to hide their Subscribers and Subscribing lists from the public.
                  </p>
                </div>
              ) : (subsModal === 'subscribers' ? subsData.subscribers : subsData.subscribing).length === 0 ? (
                <div className="section-pad muted" style={{ textAlign: 'center', padding: 32, fontSize: 13.5 }}>
                  No {subsModal} yet.
                </div>
              ) : (
                (subsModal === 'subscribers' ? subsData.subscribers : subsData.subscribing).map((u) => (
                  <div
                    key={u.id}
                    className="list-row clickable"
                    onClick={() => {
                      setSubsModal(null);
                      onOpenProfile(u.username);
                    }}
                  >
                    <div className="row" style={{ gap: 11 }}>
                      <Avatar name={u.display_alias} avatarUrl={u.avatar_url} size={40} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row" style={{ gap: 5 }}>
                          <strong style={{ fontSize: 14 }}>{u.display_alias}</strong>
                          {u.kyc_status === 'VERIFIED' && <ShieldCheck size={13} color="#0E7C5F" />}
                        </div>
                        <div className="muted" style={{ fontSize: 12.5 }}>
                          @{u.username} · {u.city}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

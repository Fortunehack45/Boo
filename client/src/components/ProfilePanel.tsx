import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarCheck,
  Edit3,
  FlaskConical,
  History,
  MapPin,
  MessageCircle,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiRequest, type FullProfileResponse, type User } from '../api';
import { AVATAR_PRESETS, Avatar, BANNER_PRESETS, getBannerStyle } from './Avatar';
import { PostCard } from './PostCard';

interface ProfilePanelProps {
  currentUser: User;
  profileIdentifier: string;
  isViewingOther: boolean;
  onBack?: () => void;
  onOpenProfile: (usernameOrId: string) => void;
  onMessageUser: (userId: string) => void;
  onBookWithUser: (userId: string) => void;
  onProfileUpdated: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ProfilePanel({
  currentUser,
  profileIdentifier,
  isViewingOther,
  onBack,
  onOpenProfile,
  onMessageUser,
  onBookWithUser,
  onProfileUpdated,
  onToast,
}: ProfilePanelProps) {
  const [data, setData] = useState<FullProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'posts' | 'reposts' | 'collabs'>('posts');
  const [showHistory, setShowHistory] = useState(false);

  // Edit profile modal state
  const [editing, setEditing] = useState(false);
  const [editAlias, setEditAlias] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editAvatar, setEditAvatar] = useState('');
  const [editBanner, setEditBanner] = useState('');
  const [saving, setSaving] = useState(false);

  const loadProfile = async () => {
    setLoading(true);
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
    loadProfile();
    setSubTab('posts');
    setShowHistory(false);
  }, [profileIdentifier]);

  const openEditModal = () => {
    if (!data) return;
    setEditAlias(data.profile.display_alias);
    setEditUsername(data.profile.username);
    setEditBio(data.profile.bio);
    setEditLocation(data.profile.precise_location);
    setEditAvatar(data.profile.avatar_url || 'preset:emerald');
    setEditBanner(data.profile.banner_url || 'banner:lagos-dusk');
    setEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: {
          displayAlias: editAlias,
          username: editUsername.toLowerCase().trim(),
          bio: editBio,
          preciseLocation: editLocation,
          avatarUrl: editAvatar,
          bannerUrl: editBanner,
        },
      });
      setEditing(false);
      await onProfileUpdated();
      if (res.user.username !== profileIdentifier && !isViewingOther) {
        onOpenProfile(res.user.username);
      } else {
        await loadProfile();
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
      await loadProfile();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to subscribe.', true);
    }
  };

  const handleLike = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/like`, { method: 'POST' });
    await loadProfile();
  };

  const handleRepost = async (postId: string) => {
    await apiRequest(`/api/posts/${postId}/repost`, { method: 'POST' });
    await loadProfile();
  };

  if (loading && !data) {
    return <div className="card-subtle muted" style={{ textAlign: 'center', padding: 28 }}>Loading profile…</div>;
  }

  if (!data) {
    return <div className="card-subtle muted">Profile not found.</div>;
  }

  const { profile } = data;
  const isMe = profile.id === currentUser.id;
  const joinedFormatted = new Date(profile.created_at).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const activeList = subTab === 'posts' ? data.posts : subTab === 'reposts' ? data.reposts : data.collabs;

  return (
    <div className="form-stack" style={{ gap: 14 }}>
      {isViewingOther && onBack && (
        <div className="row">
          <button id="btn-profile-back" className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={16} /> Back
          </button>
        </div>
      )}

      {/* Profile Header Card: Banner, PFP, Name, @username, Verified, Bio, Stats, Nigeria Location, Joined Date, Username Changes */}
      <div className="profile-card">
        <div className="profile-banner" style={getBannerStyle(profile.banner_url)} />
        <div className="profile-body">
          <div className="profile-avatar-row">
            <Avatar name={profile.display_alias} avatarUrl={profile.avatar_url} size={74} />
            <div className="row" style={{ gap: 6 }}>
              {isMe ? (
                <button id="btn-edit-profile" className="btn btn-secondary btn-sm" onClick={openEditModal}>
                  <Edit3 size={14} /> Edit Profile
                </button>
              ) : (
                <>
                  <button
                    id="btn-subscribe-profile"
                    className={`btn btn-sm ${profile.is_subscribed ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={handleSubscribe}
                  >
                    {profile.is_subscribed ? <><UserCheck size={14} /> Subscribed</> : <><UserPlus size={14} /> Subscribe</>}
                  </button>
                  <button className="btn btn-secondary btn-sm" title="Message" onClick={() => onMessageUser(profile.id)}>
                    <MessageCircle size={14} />
                  </button>
                  <button className="btn btn-safe btn-sm" title="Book Safe Appointment" onClick={() => onBookWithUser(profile.id)}>
                    <CalendarCheck size={14} />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Name, @username & Verification Badges */}
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: 20, fontWeight: 700 }}>{profile.display_alias}</h1>
            {profile.kyc_status === 'VERIFIED' ? (
              <span className="badge badge-safe">
                <ShieldCheck size={12} /> Verified 18+
              </span>
            ) : (
              <span className="badge badge-warn">{profile.kyc_status}</span>
            )}
            {profile.health_pass?.status === 'VALID' && (
              <span className="badge badge-safe">
                <FlaskConical size={11} /> Lab Pass Valid
              </span>
            )}
          </div>
          <div className="muted mono" style={{ fontSize: 13, marginTop: 1 }}>@{profile.username}</div>

          {/* Bio */}
          {profile.bio && (
            <p style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.5 }}>{profile.bio}</p>
          )}

          {/* Transparency Metadata: Precise Nigeria Location, Account Created Date, Username Change Count */}
          <div className="profile-meta-list">
            <div className="profile-meta-item">
              <MapPin size={14} color="#0F6E52" />
              <span>
                <strong>Nigeria Location:</strong> {profile.precise_location || profile.city}
              </span>
            </div>
            <div className="profile-meta-item">
              <Calendar size={14} />
              <span>Account created <strong>{joinedFormatted}</strong></span>
            </div>
            <div className="profile-meta-item">
              <History size={14} color={profile.username_change_count > 0 ? '#A65E0B' : '#585E6B'} />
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
                  style={{ fontSize: 12, color: '#0F6E52', marginLeft: 4 }}
                  onClick={() => setShowHistory((v) => !v)}
                >
                  {showHistory ? 'Hide log' : 'View log'}
                </button>
              )}
            </div>
          </div>

          {showHistory && profile.username_history.length > 0 && (
            <div className="card-subtle" style={{ marginTop: 8, padding: 10, fontSize: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Username Change Transparency Log</div>
              {profile.username_history.map((h, i) => (
                <div key={i} className="row-between mono" style={{ marginTop: 3 }}>
                  <span>@{h.old_username} → @{h.new_username}</span>
                  <span className="muted">{new Date(h.changed_at).toLocaleDateString('en-NG')}</span>
                </div>
              ))}
            </div>
          )}

          {/* Subscribers & Subscribing Counts */}
          <div className="profile-stats">
            <span>
              <strong>{profile.subscribers_count}</strong>{' '}
              <span className="muted">{profile.subscribers_count === 1 ? 'Subscriber' : 'Subscribers'}</span>
            </span>
            <span>
              <strong>{profile.subscribing_count}</strong>{' '}
              <span className="muted">Subscribing</span>
            </span>
          </div>
        </div>
      </div>

      {/* Profile Content Tabs: Posts | Reposts | Collabs */}
      <div className="seg-tabs" role="tablist" aria-label="Profile content tabs">
        <button
          id="profile-tab-posts"
          type="button"
          className={`seg-tab ${subTab === 'posts' ? 'active' : ''}`}
          onClick={() => setSubTab('posts')}
        >
          Posts ({data.posts.length})
        </button>
        <button
          id="profile-tab-reposts"
          type="button"
          className={`seg-tab ${subTab === 'reposts' ? 'active' : ''}`}
          onClick={() => setSubTab('reposts')}
        >
          Reposts ({data.reposts.length})
        </button>
        <button
          id="profile-tab-collabs"
          type="button"
          className={`seg-tab ${subTab === 'collabs' ? 'active' : ''}`}
          onClick={() => setSubTab('collabs')}
        >
          Collabs ({data.collabs.length})
        </button>
      </div>

      {activeList.length === 0 ? (
        <div className="card-subtle muted" style={{ textAlign: 'center', padding: 24, fontSize: 13.5 }}>
          No {subTab} yet.
        </div>
      ) : (
        <div className="form-stack" style={{ gap: 10 }}>
          {activeList.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              onOpenProfile={onOpenProfile}
              onLike={handleLike}
              onRepost={handleRepost}
            />
          ))}
        </div>
      )}

      {/* Edit Profile Modal */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, marginBottom: 12 }}>Edit Profile</h2>
            <form className="form-stack" onSubmit={handleSaveProfile}>
              <div className="field">
                <label htmlFor="edit-alias">Display Name</label>
                <input id="edit-alias" className="input" value={editAlias} onChange={(e) => setEditAlias(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="edit-username">
                  @username (changing this increments your public username change counter)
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
                <label htmlFor="edit-location">Precise Location inside Nigeria</label>
                <input
                  id="edit-location"
                  className="input"
                  placeholder="e.g. Victoria Island, Eti-Osa, Lagos"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="edit-bio">Bio</label>
                <textarea id="edit-bio" className="textarea" rows={3} maxLength={300} value={editBio} onChange={(e) => setEditBio(e.target.value)} />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="edit-avatar">Profile Picture (PFP)</label>
                  <select id="edit-avatar" className="select" value={editAvatar} onChange={(e) => setEditAvatar(e.target.value)}>
                    {Object.entries(AVATAR_PRESETS).map(([key, val]) => (
                      <option key={key} value={key}>{val.label}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="edit-banner">Profile Banner</label>
                  <select id="edit-banner" className="select" value={editBanner} onChange={(e) => setEditBanner(e.target.value)}>
                    {Object.entries(BANNER_PRESETS).map(([key, val]) => (
                      <option key={key} value={key}>{val.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid-2" style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
                <button id="btn-save-profile" type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

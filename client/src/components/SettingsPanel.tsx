import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, type CommunitySummary, type User } from '../api';
import { Avatar } from './Avatar';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

interface SettingsPanelProps {
  user: User;
  locationAccess: 'granted' | 'denied' | 'prompt';
  initialSection?: SettingsSection | null;
  onClearInitialSection?: () => void;
  onRefresh: () => Promise<void>;
  onOpenSafetyTab: (sub: 'contacts' | 'kyc') => void;
  onLogout: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type SettingsSection = 'menu' | 'profile_details' | 'account' | 'organization' | 'affiliates' | 'privacy' | 'pricing' | 'pins' | 'password' | 'links' | 'featured_community';

function SwitchToggle({
  id,
  checked,
  disabled,
  onClick,
}: {
  id: string;
  checked: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 44,
        height: 26,
        borderRadius: 999,
        border: 'none',
        padding: 2,
        background: checked ? 'var(--safe-emerald)' : 'var(--border-strong)',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: checked ? 'flex-end' : 'flex-start',
        transition: 'background-color 0.16s ease',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: 22,
          height: 22,
          borderRadius: '50%',
          background: '#FFFFFF',
          boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
        }}
      />
    </button>
  );
}

export function SettingsPanel({
  user,
  locationAccess: _locationAccess,
  initialSection = null,
  onClearInitialSection,
  onRefresh,
  onOpenSafetyTab,
  onLogout,
  onToast,
}: SettingsPanelProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection || 'menu');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [showChangePasswords, setShowChangePasswords] = useState(false);

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
      onClearInitialSection?.();
    }
  }, [initialSection, onClearInitialSection]);
  const [subPriceInput, setSubPriceInput] = useState(String(user.subscription_price_ngn ?? 5000));
  const [savingSubPrice, setSavingSubPrice] = useState(false);
  const [safePin, setSafePin] = useState('');
  const [duressPin, setDuressPin] = useState('');
  const [savingPins, setSavingPins] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [orgNameInput, setOrgNameInput] = useState(user.org_name || user.display_alias || '');
  const [orgRegInput, setOrgRegInput] = useState(user.org_registration_number || '');
  const [savingOrg, setSavingOrg] = useState(false);
  const [affiliates, setAffiliates] = useState<
    Array<{ id: string; display_alias: string; username: string; avatar_url: string; role_label?: string }>
  >([]);
  const [affHandle, setAffHandle] = useState('');
  const [affRole, setAffRole] = useState('');
  const [addingAff, setAddingAff] = useState(false);
  const [editingAffId, setEditingAffId] = useState<string | null>(null);
  const [editingAffRole, setEditingAffRole] = useState('');
  const [savingAffRole, setSavingAffRole] = useState(false);
  const [affFilter, setAffFilter] = useState('');
  const [joinedCommunities, setJoinedCommunities] = useState<CommunitySummary[]>([]);
  const [loadingCommunities, setLoadingCommunities] = useState(false);
  const [savingFeaturedCommunity, setSavingFeaturedCommunity] = useState(false);

  useEffect(() => {
    if (section !== 'featured_community') return;
    setLoadingCommunities(true);
    apiRequest<{ joined: CommunitySummary[] }>('/api/communities')
      .then((res) => setJoinedCommunities(res.joined || []))
      .catch(() => setJoinedCommunities([]))
      .finally(() => setLoadingCommunities(false));
  }, [section]);

  const isCreator = user.role !== 'client';
  const isOrgVerified = Boolean(user.org_verified);
  const isOrgAccount = isOrgVerified || Boolean(user.is_organization);

  const [linksWebsite, setLinksWebsite] = useState('');
  const [linksList, setLinksList] = useState<Array<{ label: string; url: string }>>([
    { label: '', url: '' },
    { label: '', url: '' },
    { label: '', url: '' },
  ]);
  const [linksShape, setLinksShape] = useState<'auto' | 'circle' | 'square'>('auto');
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [savingLinks, setSavingLinks] = useState(false);

  useEffect(() => {
    if (section !== 'links') return;
    let cancelled = false;
    apiRequest<{
      profile: {
        website_url?: string;
        profile_links?: Array<{ label?: string; url: string }>;
        avatar_shape?: 'auto' | 'circle' | 'square';
      };
    }>(`/api/users/${user.id}/profile`)
      .then((res) => {
        if (cancelled) return;
        setLinksWebsite(res.profile.website_url || '');
        const existing = (res.profile.profile_links || []).map((l) => ({ label: l.label || '', url: l.url }));
        setLinksList([...existing, { label: '', url: '' }, { label: '', url: '' }, { label: '', url: '' }].slice(0, 3));
        setLinksShape(res.profile.avatar_shape || 'auto');
        setLinksLoaded(true);
      })
      .catch(() => setLinksLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [section, user.id]);

  const handleSaveLinks = async () => {
    setSavingLinks(true);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: {
          websiteUrl: linksWebsite,
          profileLinks: linksList,
          ...(isOrgAccount ? { avatarShape: linksShape } : {}),
        },
      });
      await onRefresh();
      onToast('Profile links saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save links.', true);
    } finally {
      setSavingLinks(false);
    }
  };

  useEffect(() => {
    if ((section !== 'organization' && section !== 'affiliates') || !isOrgVerified) return;
    apiRequest<{ affiliates: typeof affiliates }>('/api/organization/affiliates')
      .then((res) => setAffiliates(res.affiliates || []))
      .catch(() => {});
  }, [section, isOrgVerified]);

  useEffect(() => {
    const win = window as unknown as { __booSubBack?: (() => boolean) | null };
    win.__booSubBack = () => {
      if (section !== 'menu') {
        setSection('menu');
        return true;
      }
      return false;
    };
    return () => {
      win.__booSubBack = null;
    };
  }, [section]);

  const [optLoc, setOptLoc] = useState(user.show_location_on_posts !== 0);
  const [optSubscribers, setOptSubscribers] = useState((user.show_subscribers_public ?? user.show_subscriptions_public) !== 0);
  const [optSubscribing, setOptSubscribing] = useState((user.show_subscribing_public ?? user.show_subscriptions_public) !== 0);
  const [optAllowTags, setOptAllowTags] = useState(user.allow_tags !== 0);
  const [optMsgPrivacy, setOptMsgPrivacy] = useState(user.message_privacy || 'everyone');

  useEffect(() => {
    setOptLoc(user.show_location_on_posts !== 0);
    setOptSubscribers((user.show_subscribers_public ?? user.show_subscriptions_public) !== 0);
    setOptSubscribing((user.show_subscribing_public ?? user.show_subscriptions_public) !== 0);
    setOptAllowTags(user.allow_tags !== 0);
    setOptMsgPrivacy(user.message_privacy || 'everyone');
  }, [
    user.show_location_on_posts,
    user.show_subscribers_public,
    user.show_subscribing_public,
    user.show_subscriptions_public,
    user.allow_tags,
    user.message_privacy,
  ]);

  const showLocOnPosts = optLoc;
  const showSubscribersPublic = optSubscribers;
  const showSubscribingPublic = optSubscribing;
  const currentPrice = user.subscription_price_ngn ?? 5000;

  const handleTogglePostLocation = async () => {
    const prev = optLoc;
    const next = !prev;
    setOptLoc(next);
    onToast(next ? 'Location will appear on new posts.' : 'Location hidden on new posts.');
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { showLocationOnPosts: next },
      });
      void onRefresh();
    } catch (err) {
      setOptLoc(prev);
      onToast(err instanceof Error ? err.message : 'Unable to update setting.', true);
    }
  };

  const handleToggleSubscribersPublic = async () => {
    const prev = optSubscribers;
    const next = !prev;
    setOptSubscribers(next);
    onToast(next ? 'Subscribers list is now public.' : 'Subscribers list is now private.');
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { showSubscribersPublic: next },
      });
      void onRefresh();
    } catch (err) {
      setOptSubscribers(prev);
      onToast(err instanceof Error ? err.message : 'Unable to update setting.', true);
    }
  };

  const handleToggleSubscribingPublic = async () => {
    const prev = optSubscribing;
    const next = !prev;
    setOptSubscribing(next);
    onToast(next ? 'Subscribing list is now public.' : 'Subscribing list is now private.');
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { showSubscribingPublic: next },
      });
      void onRefresh();
    } catch (err) {
      setOptSubscribing(prev);
      onToast(err instanceof Error ? err.message : 'Unable to update setting.', true);
    }
  };

  const handleSaveSubPrice = async () => {
    const amount = Math.round(Number(subPriceInput));
    if (!Number.isFinite(amount) || amount < 500 || amount > 500000) {
      onToast('Enter a monthly price between ₦500 and ₦500,000.', true);
      return;
    }
    setSavingSubPrice(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { subscriptionPriceNgn: amount },
      });
      await onRefresh();
      onToast(`Monthly price set to ₦${amount.toLocaleString('en-NG')}/mo.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update price.', true);
    } finally {
      setSavingSubPrice(false);
    }
  };

  const handleUpdatePins = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPins(true);
    try {
      await apiRequest('/api/settings/pins', {
        method: 'POST',
        body: { safePin, duressPin },
      });
      await onRefresh();
      setSafePin('');
      setDuressPin('');
      onToast('Safety PINs saved to your profile.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update PINs.', true);
    } finally {
      setSavingPins(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      onToast('New password must be at least 8 characters.', true);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onToast('New passwords do not match.', true);
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiRequest<{ ok: boolean; message?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onToast(res.message || 'Password updated successfully.');
      setSection('menu');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update password.', true);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSwitchAccountType = async (target: 'creator' | 'member') => {
    setSwitchingAccount(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { accountType: target },
      });
      await onRefresh();
      onToast(
        target === 'creator'
          ? 'Switched to Creator account. You can now enable subscriptions and set your price.'
          : 'Switched to Personal account. People can follow you for free.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to switch account type.', true);
    } finally {
      setSwitchingAccount(false);
    }
  };

  const renderSubHeader = (title: string) => (
    <div
      className="row"
      style={{
        padding: '12px 12px',
        borderBottom: '1px solid var(--border-hairline)',
        gap: 10,
      }}
    >
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        aria-label="Back to settings"
        onClick={() => setSection('menu')}
      >
        <ArrowLeft size={20} />
      </button>
      <h1 className="page-title" style={{ margin: 0, fontSize: 17 }}>{title}</h1>
    </div>
  );

  // Subpage 0: Account Type (Personal vs Creator)
  if (section === 'account') {
    return (
      <div>
        {renderSubHeader('Account Type')}
        <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
            Choose how people connect with your profile on Boo. Following is always free on both account types.
          </p>

          <button
            type="button"
            disabled={switchingAccount || !isCreator}
            onClick={() => { if (isCreator) void handleSwitchAccountType('member'); }}
            className="card-subtle"
            style={{
              width: '100%',
              textAlign: 'left',
              padding: 14,
              cursor: isCreator && !switchingAccount ? 'pointer' : 'default',
              border: !isCreator ? '1.5px solid var(--safe-emerald)' : '1px solid var(--border-hairline)',
            }}
          >
            <div className="row-between" style={{ marginBottom: 4 }}>
              <strong style={{ fontSize: 15, color: 'var(--ink-primary)' }}>Personal Account</strong>
              {!isCreator && (
                <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--safe-emerald)' }}>Current</span>
              )}
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
              Free profile. Anyone can follow you for free, and you can follow or subscribe to creators. Paid subscriptions are disabled.
            </p>
          </button>

          <button
            type="button"
            disabled={switchingAccount || isCreator}
            onClick={() => { if (!isCreator) void handleSwitchAccountType('creator'); }}
            className="card-subtle"
            style={{
              width: '100%',
              textAlign: 'left',
              padding: 14,
              cursor: !isCreator && !switchingAccount ? 'pointer' : 'default',
              border: isCreator ? '1.5px solid var(--safe-emerald)' : '1px solid var(--border-hairline)',
            }}
          >
            <div className="row-between" style={{ marginBottom: 4 }}>
              <strong style={{ fontSize: 15, color: 'var(--ink-primary)' }}>Creator Account</strong>
              {isCreator && (
                <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--safe-emerald)' }}>Current</span>
              )}
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
              Unlocks paid monthly subscriptions, custom subscription pricing, and subscribers-only posts — while still letting anyone follow you for free.
            </p>
          </button>

          <button
            id="btn-switch-account-type"
            type="button"
            className={`btn ${isCreator ? 'btn-secondary' : 'btn-safe'} btn-block`}
            disabled={switchingAccount}
            onClick={() => handleSwitchAccountType(isCreator ? 'member' : 'creator')}
          >
            {switchingAccount
              ? 'Updating account…'
              : isCreator
                ? 'Switch to Personal Account'
                : 'Switch to Creator Account'}
          </button>
        </div>
      </div>
    );
  }

  // Subpage 0b: Organization Verification & Affiliates
  if (section === 'organization') {
    const handleRegisterOrg = async (e: React.FormEvent) => {
      e.preventDefault();
      setSavingOrg(true);
      try {
        const res = await apiRequest<{ message: string }>('/api/organization/register', {
          method: 'POST',
          body: { orgName: orgNameInput.trim(), registrationNumber: orgRegInput.trim() },
        });
        await onRefresh();
        onToast(res.message || 'Organization registration saved.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to register organization.', true);
      } finally {
        setSavingOrg(false);
      }
    };

    return (
      <div>
        {renderSubHeader('Organization Verification')}
        <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card-subtle" style={{ padding: 14 }}>
            <div className="row" style={{ gap: 8, marginBottom: 6 }}>
              <VerifiedBadge size={20} isOrg />
              <strong style={{ fontSize: 15 }}>
                {isOrgVerified ? 'Verified Organization Active' : 'Boo Verified Organizations'}
              </strong>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              {isOrgVerified
                ? `${user.org_name || user.display_alias} (${user.org_registration_number}) is a verified organization on Boo.`
                : 'Register your organization to receive the verified organization badge.'}
            </p>
          </div>

          {!isOrgVerified && user.org_status === 'PENDING' ? (
            <div className="card-subtle" style={{ padding: 14 }}>
              <strong style={{ fontSize: 14, display: 'block', marginBottom: 4 }}>Application Pending Review</strong>
              <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
                Your verification request for <strong>{user.org_name || user.display_alias}</strong> ({user.org_registration_number}) is currently being reviewed by an admin.
              </p>
            </div>
          ) : !isOrgVerified && user.org_status !== 'APPROVED' ? (
            <form onSubmit={handleRegisterOrg} className="form-stack">
              <div className="field">
                <label htmlFor="input-org-name">Organization name</label>
                <input
                  id="input-org-name"
                  className="input"
                  placeholder="e.g. Boo Technologies Ltd"
                  value={orgNameInput}
                  onChange={(e) => setOrgNameInput(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="input-org-reg">Registration / CAC number</label>
                <input
                  id="input-org-reg"
                  className="input"
                  placeholder="e.g. RC-1928475"
                  value={orgRegInput}
                  onChange={(e) => setOrgRegInput(e.target.value)}
                  required
                />
              </div>
              <button
                id="btn-register-org"
                type="submit"
                className="btn btn-safe btn-block"
                disabled={savingOrg}
              >
                {savingOrg ? 'Registering…' : 'Register Organization'}
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => setSection('affiliates')}
            >
              Manage Organization Affiliates ({affiliates.length} / 20)
            </button>
          )}
        </div>
      </div>
    );
  }

  if (section === 'affiliates' && isOrgVerified) {
    const handleAddAffiliate = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!affHandle.trim()) return;
      setAddingAff(true);
      try {
        const res = await apiRequest<{ affiliate: (typeof affiliates)[number] }>('/api/organization/affiliates', {
          method: 'POST',
          body: { username: affHandle.trim(), roleLabel: affRole.trim() },
        });
        setAffiliates((prev) => [res.affiliate, ...prev.filter((a) => a.id !== res.affiliate.id)]);
        setAffHandle('');
        setAffRole('');
        onToast(`Added @${res.affiliate.username} as a verified affiliate.`);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to add affiliate.', true);
      } finally {
        setAddingAff(false);
      }
    };

    const handleRemoveAffiliate = async (affiliateId: string) => {
      try {
        await apiRequest(`/api/organization/affiliates/${encodeURIComponent(affiliateId)}`, { method: 'DELETE' });
        setAffiliates((prev) => prev.filter((a) => a.id !== affiliateId));
        if (editingAffId === affiliateId) setEditingAffId(null);
        onToast('Affiliate removed.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to remove affiliate.', true);
      }
    };

    const handleSaveAffRole = async (affiliateId: string) => {
      setSavingAffRole(true);
      try {
        const res = await apiRequest<{ role_label: string }>(
          `/api/organization/affiliates/${encodeURIComponent(affiliateId)}`,
          { method: 'PATCH', body: { roleLabel: editingAffRole.trim() } }
        );
        setAffiliates((prev) =>
          prev.map((a) => (a.id === affiliateId ? { ...a, role_label: res.role_label } : a))
        );
        setEditingAffId(null);
        onToast('Affiliate role updated.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to update role.', true);
      } finally {
        setSavingAffRole(false);
      }
    };

    const handleMoveAffiliate = async (index: number, delta: -1 | 1) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= affiliates.length) return;
      const next = [...affiliates];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      setAffiliates(next);
      try {
        await apiRequest('/api/organization/affiliates/reorder', {
          method: 'PUT',
          body: { orderedUserIds: next.map((a) => a.id) },
        });
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to save order.', true);
      }
    };

    const q = affFilter.trim().toLowerCase();
    const visibleAffiliates = q
      ? affiliates.filter(
          (a) =>
            a.display_alias.toLowerCase().includes(q) ||
            a.username.toLowerCase().includes(q) ||
            (a.role_label || '').toLowerCase().includes(q)
        )
      : affiliates;

    return (
      <div>
        {renderSubHeader('Organization Affiliates')}
        <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div className="row-between" style={{ marginBottom: 4 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Affiliated Accounts</h2>
              <span className="muted tabular" style={{ fontSize: 12.5, fontWeight: 600 }}>
                {affiliates.length} / 20
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
              Add, edit roles, reorder, or remove up to 20 verified accounts to display your organization&apos;s badge next to their checkmark and list them under your Affiliates tab.
            </p>
          </div>

          <form onSubmit={handleAddAffiliate} className="form-stack">
            <div className="field">
              <label htmlFor="input-aff-username">Verified member @username</label>
              <input
                id="input-aff-username"
                className="input"
                placeholder="@username"
                value={affHandle}
                onChange={(e) => setAffHandle(e.target.value)}
                disabled={affiliates.length >= 20}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="input-aff-role">Role / Title (optional)</label>
              <input
                id="input-aff-role"
                className="input"
                maxLength={60}
                placeholder="e.g. CEO, Community Lead"
                value={affRole}
                onChange={(e) => setAffRole(e.target.value)}
                disabled={affiliates.length >= 20}
              />
            </div>
            <button
              id="btn-add-affiliate"
              type="submit"
              className="btn btn-primary btn-block"
              disabled={addingAff || !affHandle.trim() || affiliates.length >= 20}
            >
              {affiliates.length >= 20
                ? 'Limit reached (20 / 20)'
                : addingAff
                  ? 'Adding…'
                  : 'Add Verified Affiliate'}
            </button>
          </form>

          {affiliates.length > 0 && (
            <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {affiliates.length > 3 && (
                <div
                  className="row"
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 10,
                    padding: '0 10px',
                    height: 36,
                    gap: 8,
                  }}
                >
                  <Search size={14} color="var(--ink-muted)" />
                  <input
                    type="text"
                    placeholder="Filter affiliates by name, @handle, or role…"
                    value={affFilter}
                    onChange={(e) => setAffFilter(e.target.value)}
                    style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 13, color: 'var(--ink-primary)' }}
                  />
                </div>
              )}

              {visibleAffiliates.map((a) => {
                const realIdx = affiliates.findIndex((item) => item.id === a.id);
                const isEditing = editingAffId === a.id;
                return (
                  <div
                    key={a.id}
                    className="list-row"
                    style={{ padding: '10px 0', display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    <div className="row-between" style={{ gap: 10 }}>
                      <div className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                        <Avatar name={a.display_alias} avatarUrl={a.avatar_url} size={36} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="row" style={{ gap: 4, fontWeight: 600, fontSize: 14 }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.display_alias}</span>
                            <VerifiedBadge size={13} />
                            <AffiliateBadge
                              org={{
                                id: user.id,
                                display_alias: user.org_name || user.display_alias,
                                username: user.username,
                                avatar_url: user.avatar_url || '',
                              }}
                              size={13}
                            />
                          </div>
                          <div className="muted" style={{ fontSize: 12.5 }}>
                            @{a.username}{a.role_label ? ` · ${a.role_label}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="row" style={{ gap: 2, flexShrink: 0 }}>
                        {!q && (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              aria-label={`Move @${a.username} up`}
                              disabled={realIdx <= 0}
                              onClick={() => handleMoveAffiliate(realIdx, -1)}
                              style={{ width: 28, height: 28, opacity: realIdx <= 0 ? 0.35 : 1 }}
                            >
                              <ChevronUp size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              aria-label={`Move @${a.username} down`}
                              disabled={realIdx >= affiliates.length - 1}
                              onClick={() => handleMoveAffiliate(realIdx, 1)}
                              style={{ width: 28, height: 28, opacity: realIdx >= affiliates.length - 1 ? 0.35 : 1 }}
                            >
                              <ChevronDown size={15} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label={`Edit role for @${a.username}`}
                          style={{ width: 30, height: 30 }}
                          onClick={() => {
                            if (isEditing) {
                              setEditingAffId(null);
                            } else {
                              setEditingAffId(a.id);
                              setEditingAffRole(a.role_label || '');
                            }
                          }}
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label={`Remove @${a.username}`}
                          style={{ width: 30, height: 30, color: 'var(--sos-crimson)' }}
                          onClick={() => handleRemoveAffiliate(a.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="row" style={{ gap: 8, paddingLeft: 46 }}>
                        <input
                          className="input"
                          maxLength={60}
                          placeholder="Role / Title (e.g. Lead Engineer)"
                          value={editingAffRole}
                          onChange={(e) => setEditingAffRole(e.target.value)}
                          style={{ flex: 1, height: 34, fontSize: 13 }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={savingAffRole}
                          onClick={() => handleSaveAffRole(a.id)}
                          style={{ height: 34, padding: '0 10px' }}
                        >
                          <Check size={14} /> Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label="Cancel editing role"
                          onClick={() => setEditingAffId(null)}
                          style={{ width: 32, height: 32 }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Subpage 1: Location & Privacy
  if (section === 'privacy') {
    return (
      <div>
        {renderSubHeader('Location & Privacy')}

        <div style={{ padding: '16px', borderBottom: '1px solid var(--border-hairline)' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 14.5 }}>Profile location</div>
            <div className="muted" style={{ fontSize: 13.5, marginTop: 3 }}>
              {user.precise_location || user.city || 'Not set'}
            </div>
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Edit your profile location anytime from Edit Profile.
          </div>
        </div>

        <div className="list-row" style={{ padding: '15px 16px' }}>
          <div className="row-between" style={{ gap: 14 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 500, fontSize: 14.5 }}>Show location on posts</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                Tag your area on new posts you publish.
              </div>
            </div>
            <SwitchToggle
              id="toggle-post-location"
              checked={showLocOnPosts}
              disabled={false}
              onClick={handleTogglePostLocation}
            />
          </div>
        </div>

        <div className="list-row" style={{ padding: '15px 16px' }}>
          <div className="row-between" style={{ gap: 14 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 500, fontSize: 14.5 }}>Public Subscribers</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                Allow others to see who subscribes to you.
              </div>
            </div>
            <SwitchToggle
              id="toggle-subscribers-public"
              checked={showSubscribersPublic}
              disabled={false}
              onClick={handleToggleSubscribersPublic}
            />
          </div>
        </div>

        <div className="list-row" style={{ padding: '15px 16px' }}>
          <div className="row-between" style={{ gap: 14 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 500, fontSize: 14.5 }}>Public Subscribing</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                Allow others to see who you subscribe to.
              </div>
            </div>
            <SwitchToggle
              id="toggle-subscribing-public"
              checked={showSubscribingPublic}
              disabled={false}
              onClick={handleToggleSubscribingPublic}
            />
          </div>
        </div>

        <div className="list-row" style={{ padding: '15px 16px' }}>
          <div className="row-between" style={{ gap: 14 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 500, fontSize: 14.5 }}>Allow tagging in posts &amp; comments</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                Turn off to block others from tagging you in posts or comments. Profile bio mentions still work without notifying you.
              </div>
            </div>
            <SwitchToggle
              id="toggle-allow-tags"
              checked={optAllowTags}
              disabled={false}
              onClick={async () => {
                const prev = optAllowTags;
                const next = !prev;
                setOptAllowTags(next);
                onToast(next ? 'Others can now tag you in posts.' : 'Tagging disabled for posts & comments.');
                try {
                  await apiRequest('/api/settings', { method: 'PATCH', body: { allowTags: next } });
                  void onRefresh();
                } catch (err) {
                  setOptAllowTags(prev);
                  onToast(err instanceof Error ? err.message : 'Unable to update tagging privacy.', true);
                }
              }}
            />
          </div>
        </div>

        <div style={{ padding: '16px', borderBottom: '1px solid var(--border-hairline)' }}>
          <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Who can message you</div>
          <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
            Control who can start a new direct message conversation with you.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {([
              { id: 'everyone', label: 'Everyone', desc: 'Anyone on Boo can message you.' },
              { id: 'following', label: 'People you follow', desc: 'Only accounts you follow or subscribe to.' },
              { id: 'verified', label: 'Verified accounts only', desc: 'Only verified users and verified organizations.' },
            ] as const).map((opt) => {
              const active = optMsgPrivacy === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={async () => {
                    if (active) return;
                    const prev = optMsgPrivacy;
                    setOptMsgPrivacy(opt.id);
                    onToast(`Message privacy set to ${opt.label}.`);
                    try {
                      await apiRequest('/api/settings', { method: 'PATCH', body: { messagePrivacy: opt.id } });
                      void onRefresh();
                    } catch (err) {
                      setOptMsgPrivacy(prev);
                      onToast(err instanceof Error ? err.message : 'Unable to update message privacy.', true);
                    }
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '11px 13px',
                    borderRadius: 12,
                    border: active ? '1.5px solid var(--safe-emerald)' : '1px solid var(--border-hairline)',
                    background: active ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-subtle)',
                    cursor: 'pointer',
                  }}
                >
                  <div className="row-between">
                    <strong style={{ fontSize: 13.5, color: 'var(--ink-primary)' }}>{opt.label}</strong>
                    {active && <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--safe-emerald)' }}>Active</span>}
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Subpage: Profile links (+ photo shape for organizations)
  if (section === 'links') {
    return (
      <div>
        {renderSubHeader(isOrgAccount ? 'Links & Photo Shape' : 'Profile Links')}
        <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="field" style={{ gap: 6 }}>
            <label htmlFor="set-website" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              Website
            </label>
            <input
              id="set-website"
              className="input"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              maxLength={200}
              placeholder="yourwebsite.com"
              value={linksWebsite}
              onChange={(e) => setLinksWebsite(e.target.value)}
              disabled={!linksLoaded}
            />
          </div>
          <div className="field" style={{ gap: 8 }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>More links</label>
            {linksList.map((l, i) => (
              <div key={`sl-${i}`} style={{ display: 'flex', gap: 8, minWidth: 0 }}>
                <input
                  className="input"
                  style={{ flex: '0 0 32%', minWidth: 0 }}
                  maxLength={30}
                  placeholder="Label"
                  value={l.label}
                  onChange={(e) => setLinksList((p) => p.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                />
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 0 }}
                  inputMode="url"
                  autoCapitalize="none"
                  maxLength={200}
                  placeholder="https://…"
                  value={l.url}
                  onChange={(e) => setLinksList((p) => p.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
                />
              </div>
            ))}
          </div>
          {isOrgAccount && (
            <div className="field" style={{ gap: 8 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                Profile photo shape <span className="muted" style={{ fontWeight: 400 }}>(organizations only)</span>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                {([
                  ['auto', 'Default'],
                  ['square', 'Rounded square'],
                  ['circle', 'Circle'],
                ] as const).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`btn btn-sm ${linksShape === val ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ flex: 1, whiteSpace: 'nowrap' }}
                    onClick={() => setLinksShape(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={savingLinks || !linksLoaded}
            onClick={handleSaveLinks}
          >
            {savingLinks ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    );
  }

  // Subpage 2: Subscription Price
  if (section === 'pricing') {
    return (
      <div>
        {renderSubHeader('Subscription Price')}
        <div style={{ padding: '18px 16px' }}>
          <p className="muted" style={{ margin: '0 0 16px', fontSize: 13.5, lineHeight: 1.5 }}>
            Set the monthly price members pay from their wallet to unlock your subscriber-only posts, photos, and videos.
          </p>

          <div className="row-wrap" style={{ gap: 8, marginBottom: 14 }}>
            {[2000, 5000, 10000, 25000].map((preset) => (
              <button
                key={preset}
                type="button"
                className={`btn btn-sm ${Number(subPriceInput) === preset ? 'btn-safe' : 'btn-secondary'}`}
                onClick={() => setSubPriceInput(String(preset))}
              >
                ₦{preset.toLocaleString('en-NG')}
              </button>
            ))}
          </div>

          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="input-subscription-price">Custom monthly amount (NGN)</label>
            <input
              id="input-subscription-price"
              type="number"
              min={500}
              max={500000}
              step={500}
              className="input tabular"
              value={subPriceInput}
              onChange={(e) => setSubPriceInput(e.target.value)}
              placeholder="5000"
            />
          </div>

          <button
            id="btn-save-subscription-price"
            type="button"
            className="btn btn-primary btn-block"
            disabled={savingSubPrice}
            onClick={handleSaveSubPrice}
          >
            {savingSubPrice ? 'Saving…' : 'Save Price'}
          </button>
        </div>
      </div>
    );
  }

  // Subpage 3: Safety PINs
  if (section === 'pins') {
    return (
      <div>
        {renderSubHeader('Safety PINs')}
        <div style={{ padding: '18px 16px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '12px 13px',
              borderRadius: 12,
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              marginBottom: 16,
            }}
          >
            <ShieldAlert size={18} style={{ color: '#059669', flexShrink: 0, marginTop: 1 }} />
            <div style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--ink-secondary)' }}>
              <strong style={{ display: 'block', color: 'var(--ink-primary)', marginBottom: 2 }}>
                Keep your Safe PIN very safe and private
              </strong>
              Never share your Safe PIN and make sure no one can see your screen while typing it. Anyone with your Safe PIN can stand down SOS alerts on your account.
            </div>
          </div>
          <p className="muted" style={{ margin: '0 0 16px', fontSize: 13.5, lineHeight: 1.5 }}>
            Your <strong>Safe PIN</strong> confirms check-outs and stands down SOS alerts. Your <strong>Silent Duress PIN</strong> silently alerts your emergency contacts if you are ever forced to check out.
          </p>
          <form className="form-stack" style={{ gap: 14 }} onSubmit={handleUpdatePins} autoComplete="off">
            <div className="field">
              <label htmlFor="set-safe-pin">Safe PIN (4–6 digits)</label>
              <input
                id="set-safe-pin"
                className="input tabular"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={6}
                placeholder="Enter 4–6 digits"
                value={safePin}
                onChange={(e) => setSafePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="set-duress-pin">Silent Duress PIN (must differ)</label>
              <input
                id="set-duress-pin"
                className="input tabular"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={6}
                placeholder="Enter 4–6 digits"
                value={duressPin}
                onChange={(e) => setDuressPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
            </div>
            <button type="submit" className="btn btn-safe btn-block" disabled={savingPins}>
              <Lock size={14} /> {savingPins ? 'Saving…' : 'Save Safety PINs'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Subpage: Change / Reset Password in account
  if (section === 'password') {
    return (
      <div>
        {renderSubHeader('Change Password')}
        <div style={{ padding: '18px 16px' }}>
          <p className="muted" style={{ margin: '0 0 16px', fontSize: 13.5, lineHeight: 1.5 }}>
            Update your Boo account password. Use at least 8 characters with a mix of letters, numbers, or symbols.
          </p>
          <form className="form-stack" style={{ gap: 14 }} onSubmit={handleChangePassword} autoComplete="off">
            <div className="field">
              <label htmlFor="change-pw-current">Current password</label>
              <div style={{ position: 'relative' }}>
                <input
                  id="change-pw-current"
                  className="input"
                  type={showChangePasswords ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter current password"
                  style={{ width: '100%', paddingRight: 40 }}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={showChangePasswords ? 'Hide passwords' : 'Show passwords'}
                  onClick={() => setShowChangePasswords((v) => !v)}
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-muted)',
                    padding: 4,
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  {showChangePasswords ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="change-pw-new">New password</label>
              <input
                id="change-pw-new"
                className="input"
                type={showChangePasswords ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="change-pw-confirm">Confirm new password</label>
              <input
                id="change-pw-confirm"
                className="input"
                type={showChangePasswords ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-safe btn-block" disabled={savingPassword}>
              <KeyRound size={14} /> {savingPassword ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Subpage: Account & Profile Details
  if (section === 'profile_details') {
    const joinedStr = user.created_at
      ? new Date(user.created_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
      : '—';
    const kycLabel = isOrgVerified
      ? 'Verified Organization'
      : user.kyc_status === 'VERIFIED'
        ? 'Verified'
        : user.kyc_status === 'PENDING'
          ? 'Pending Review'
          : 'Not verified';
    const detailRow = (label: string, value: string, copyValue?: string) => (
      <div
        key={label}
        className="list-row row-between"
        style={{ padding: '13px 16px', gap: 12 }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="muted" style={{ fontSize: 12, fontWeight: 500 }}>{label}</div>
          <div style={{ fontSize: 14.5, fontWeight: 500, color: 'var(--ink-primary)', marginTop: 2, wordBreak: 'break-word' }}>
            {value || '—'}
          </div>
        </div>
        {copyValue && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={`Copy ${label}`}
            style={{ flexShrink: 0, color: 'var(--safe-emerald)' }}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(copyValue);
                onToast(`${label} copied.`);
              } catch {
                onToast(copyValue);
              }
            }}
          >
            <Copy size={14} />
          </button>
        )}
      </div>
    );

    return (
      <div style={{ paddingBottom: 28 }}>
        {renderSubHeader('Account & Profile Details')}
        <div style={{ padding: '16px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {user.avatar_url && (user.avatar_url.startsWith('http') || user.avatar_url.startsWith('data:image/')) ? (
              <img src={user.avatar_url} alt={user.display_alias} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <UserIcon size={22} color="var(--ink-secondary)" />
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 16 }}>{user.display_alias}</strong>
              {(user.kyc_status === 'VERIFIED' || user.org_verified) && (
                <VerifiedBadge size={15} isOrg={Boolean(user.org_verified)} />
              )}
              {user.affiliated_org && <AffiliateBadge org={user.affiliated_org} size={15} />}
            </div>
            <div className="muted" style={{ fontSize: 13.5, marginTop: 1 }}>@{user.username}</div>
          </div>
        </div>

        <div className="uh-section-label">Sign-in &amp; Contact</div>
        {detailRow('Account Email', user.email, user.email)}
        {detailRow('Phone Number', user.phone || 'Not added', user.phone || undefined)}

        <div className="uh-section-label">Account Information</div>
        {detailRow('Display Name', user.display_alias)}
        {detailRow('Username', `@${user.username}`, `@${user.username}`)}
        {detailRow('Account Type', user.role === 'admin' ? 'Administrator' : isCreator ? 'Creator' : 'Personal')}
        {detailRow('Verification Status', kycLabel)}
        {user.affiliated_org && detailRow('Affiliated Organization', `${user.affiliated_org.display_alias} (@${user.affiliated_org.username})`)}
        {detailRow('Location', user.precise_location || user.city || 'Not set')}
        {detailRow('Safety PINs', user.safety_pins_configured ? 'Configured' : 'Not configured')}
        {detailRow('Username Changes', `${user.username_change_count ?? 0} ${(user.username_change_count ?? 0) === 1 ? 'time' : 'times'}`)}
        {detailRow('Account Created', joinedStr)}
      </div>
    );
  }

  if (section === 'featured_community') {
    const currentFeaturedId = (user as User & { featured_community_id?: string | null }).featured_community_id || '';
    const selectFeatured = async (communityId: string, label?: string) => {
      setSavingFeaturedCommunity(true);
      try {
        await apiRequest('/api/profile/featured-community', {
          method: 'PUT',
          body: { communityId },
        });
        await onRefresh();
        onToast(communityId ? `Featuring ${label || 'community'} on your profile.` : 'Removed featured community from your profile.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to update featured community.', true);
      } finally {
        setSavingFeaturedCommunity(false);
      }
    };

    return (
      <div>
        {renderSubHeader('Profile Community')}
        <div style={{ padding: '12px 16px', fontSize: 13 }} className="muted">
          Choose up to 1 community you&apos;ve joined to display on your profile. If none is selected, no community section appears on your profile.
        </div>
        {currentFeaturedId && (
          <button
            type="button"
            disabled={savingFeaturedCommunity}
            className="list-row clickable"
            style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left', color: '#D92D20', fontWeight: 600 }}
            onClick={() => void selectFeatured('')}
          >
            Remove featured community
          </button>
        )}
        {loadingCommunities ? (
          <div className="muted" style={{ textAlign: 'center', padding: 28, fontSize: 13 }}>Loading your communities…</div>
        ) : joinedCommunities.length === 0 ? (
          <div className="muted" style={{ textAlign: 'center', padding: 28, fontSize: 13 }}>
            You haven&apos;t joined any communities yet. Join a community from the Home feed to feature it here.
          </div>
        ) : (
          joinedCommunities.map((c) => {
            const selected = currentFeaturedId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                disabled={savingFeaturedCommunity}
                className="list-row clickable row-between"
                style={{ width: '100%', border: 'none', background: 'transparent', textAlign: 'left' }}
                onClick={() => void selectFeatured(c.id, c.name)}
              >
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      overflow: 'hidden',
                      background: 'var(--bg-subtle)',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {c.avatar_url ? (
                      <img src={c.avatar_url} alt={c.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Users size={16} color="#10B981" />
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink-primary)' }}>{c.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{c.member_count} {c.member_count === 1 ? 'member' : 'members'}</div>
                  </div>
                </div>
                {selected && <Check size={16} color="#10B981" />}
              </button>
            );
          })
        )}
      </div>
    );
  }

  // Clean Main Settings Menu
  const rowStyle = {
    width: '100%',
    padding: '15px 16px',
    borderLeft: 'none',
    borderRight: 'none',
    borderTop: 'none',
    textAlign: 'left' as const,
  };

  return (
    <div style={{ paddingBottom: 28 }}>
      <div style={{ padding: '16px 16px 14px', borderBottom: '1px solid var(--border-hairline)' }}>
        <h1 className="page-title" style={{ margin: 0 }}>Settings</h1>
      </div>

      <div className="uh-section-label">Account</div>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('profile_details')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <Mail size={18} color="var(--safe-emerald)" style={{ flexShrink: 0 }} />
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Account &amp; Profile Details
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user.email} · @{user.username}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <div className="uh-section-label">Preferences</div>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('privacy')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <MapPin size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Location &amp; Privacy
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user.precise_location || user.city}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('account')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <Sparkles size={18} color={isCreator ? 'var(--safe-emerald)' : 'var(--ink-secondary)'} style={{ flexShrink: 0 }} />
          <span>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Account Type
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
              {isCreator ? 'Creator · Subscriptions enabled' : 'Personal · Switch to Creator for subscriptions'}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      {isOrgVerified ? (
        <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('affiliates')}>
          <span className="row" style={{ gap: 12, minWidth: 0 }}>
            <Users size={18} color="var(--safe-emerald)" style={{ flexShrink: 0 }} />
            <span>
              <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
                Organization Affiliates
              </span>
              <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
                {user.org_name || 'Verified Organization'} · {affiliates.length} / 20 affiliates
              </span>
            </span>
          </span>
          <span className="row" style={{ gap: 6, flexShrink: 0 }}>
            <VerifiedBadge size={16} isOrg />
            <ChevronRight size={16} color="var(--ink-muted)" />
          </span>
        </button>
      ) : (
        <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('organization')}>
          <span className="row" style={{ gap: 12, minWidth: 0 }}>
            <Building2 size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
            <span>
              <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
                Organization Verification
              </span>
              <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
                {user.org_status === 'PENDING'
                  ? 'Application pending admin review'
                  : 'Apply for verified organization badge'}
              </span>
            </span>
          </span>
          <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
        </button>
      )}

      <button
        type="button"
        className="list-row clickable row-between"
        style={rowStyle}
        onClick={() => setSection(isCreator ? 'pricing' : 'account')}
      >
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <CreditCard size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Subscription Price
            </span>
            <span className="muted tabular" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
              {isCreator
                ? `₦${currentPrice.toLocaleString('en-NG')} / month`
                : 'Switch to Creator account to enable'}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('password')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <KeyRound size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Change Password
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
              Update your account password anytime
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('pins')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <Lock size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Safety PINs
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
              {user.safety_pins_configured ? 'Safe & Duress PINs active' : 'Set your personal PINs'}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('links')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <Link2 size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              {isOrgAccount ? 'Links & photo shape' : 'Profile links'}
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
              {isOrgAccount ? 'Website, links and square or round photo' : 'Add your website and other links'}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => setSection('featured_community')}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <Users size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span>
            <span style={{ display: 'block', fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
              Profile Community
            </span>
            <span className="muted" style={{ display: 'block', fontSize: 12.5, marginTop: 1 }}>
              {(user as User & { featured_community_id?: string | null }).featured_community_id
                ? '1 community featured on your profile'
                : 'Choose a community you joined to display'}
            </span>
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
      </button>

      <div className="uh-section-label">Safety &amp; Identity</div>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => onOpenSafetyTab('kyc')}>
        <span className="row" style={{ gap: 12 }}>
          <ShieldCheck size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span style={{ fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
            Account verification
          </span>
        </span>
        <span className="row" style={{ gap: 6, fontSize: 13 }}>
          {user.kyc_status === 'VERIFIED' ? (
            <VerifiedBadge size={16} />
          ) : (
            <span className="muted">{user.kyc_status}</span>
          )}
          <ChevronRight size={16} color="var(--ink-muted)" />
        </span>
      </button>

      <button type="button" className="list-row clickable row-between" style={rowStyle} onClick={() => onOpenSafetyTab('contacts')}>
        <span className="row" style={{ gap: 12 }}>
          <Users size={18} color="var(--ink-secondary)" style={{ flexShrink: 0 }} />
          <span style={{ fontWeight: 500, fontSize: 15, color: 'var(--ink-primary)' }}>
            Trusted emergency contacts
          </span>
        </span>
        <ChevronRight size={16} color="var(--ink-muted)" />
      </button>

      <div style={{ padding: '20px 16px 8px' }}>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 14, textAlign: 'center' }}>
          Signed in as <strong style={{ color: 'var(--ink-primary)' }}>@{user.username}</strong> · {user.email}
          <div style={{ marginTop: 6, fontSize: 12 }}>
            Boo {(window as any).AndroidTheme?.getAppVersion?.() || (import.meta as any).env?.VITE_APP_VERSION || 'v1.0 (Web)'}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          style={{ color: 'var(--sos-crimson)', borderColor: 'rgba(217,45,32,0.22)' }}
          onClick={onLogout}
        >
          <LogOut size={15} /> Sign out
        </button>
      </div>
    </div>
  );
}

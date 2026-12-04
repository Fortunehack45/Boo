import { useState } from 'react';
import { ChevronRight, EyeOff, Lock, LogOut, MapPin, Navigation, ShieldCheck, Users } from 'lucide-react';
import { apiRequest, getRealDevicePosition, type User } from '../api';

interface SettingsPanelProps {
  user: User;
  locationAccess: 'granted' | 'denied' | 'prompt';
  onRefresh: () => Promise<void>;
  onOpenSafetyTab: (sub: 'contacts' | 'kyc') => void;
  onQuickHide: () => void;
  onLogout: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function SettingsPanel({
  user,
  locationAccess,
  onRefresh,
  onOpenSafetyTab,
  onQuickHide,
  onLogout,
  onToast,
}: SettingsPanelProps) {
  const [detecting, setDetecting] = useState(false);
  const [togglingLoc, setTogglingLoc] = useState(false);
  const [togglingSubscribers, setTogglingSubscribers] = useState(false);
  const [togglingSubscribing, setTogglingSubscribing] = useState(false);
  const [subPriceInput, setSubPriceInput] = useState(String(user.subscription_price_ngn ?? 5000));
  const [savingSubPrice, setSavingSubPrice] = useState(false);
  const [safePin, setSafePin] = useState('');
  const [duressPin, setDuressPin] = useState('');
  const [savingPins, setSavingPins] = useState(false);

  const showLocOnPosts = user.show_location_on_posts !== 0;
  const showSubscribersPublic = (user.show_subscribers_public ?? user.show_subscriptions_public) !== 0;
  const showSubscribingPublic = (user.show_subscribing_public ?? user.show_subscriptions_public) !== 0;

  const handleDetectLocation = async () => {
    setDetecting(true);
    try {
      const pos = await getRealDevicePosition();
      const res = await apiRequest<{ detected: { name: string } }>('/api/location/detect', {
        method: 'POST',
        body: { lat: pos.lat, lng: pos.lng },
      });
      await onRefresh();
      onToast(`Real location verified: ${res.detected.name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to detect real device location.', true);
    } finally {
      setDetecting(false);
    }
  };

  const handleTogglePostLocation = async () => {
    setTogglingLoc(true);
    try {
      const next = !showLocOnPosts;
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { showLocationOnPosts: next },
      });
      await onRefresh();
      onToast(next ? 'Location will appear on your new posts.' : 'Location hidden on your new posts.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update setting.', true);
    } finally {
      setTogglingLoc(false);
    }
  };

  const handleToggleSubscribersPublic = async () => {
    setTogglingSubscribers(true);
    try {
      const next = !showSubscribersPublic;
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { showSubscribersPublic: next },
      });
      await onRefresh();
      onToast(
        next
          ? 'Your Subscribers list is now visible to everyone.'
          : 'Your Subscribers list is now hidden from other users.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update privacy setting.', true);
    } finally {
      setTogglingSubscribers(false);
    }
  };

  const handleToggleSubscribingPublic = async () => {
    setTogglingSubscribing(true);
    try {
      const next = !showSubscribingPublic;
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: { showSubscribingPublic: next },
      });
      await onRefresh();
      onToast(
        next
          ? 'Your Subscribing list is now visible to everyone.'
          : 'Your Subscribing list is now hidden from other users.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update privacy setting.', true);
    } finally {
      setTogglingSubscribing(false);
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
      setSafePin('');
      setDuressPin('');
      onToast('Safety PINs updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update PINs.', true);
    } finally {
      setSavingPins(false);
    }
  };

  return (
    <div>
      <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
        <h1 className="page-title">Settings</h1>
      </div>

      {/* Location & Privacy */}
      <div className="section-heading" style={{ padding: '16px 16px 6px', margin: 0 }}>
        Location &amp; Privacy
      </div>

      <div className="list-row">
        <div className="row-between" style={{ gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 6, fontWeight: 500, fontSize: 14 }}>
              <MapPin size={15} color="#0E7C5F" /> Auto-detected location
              {locationAccess === 'granted' && <span className="badge badge-safe">Live GPS</span>}
              {locationAccess === 'denied' && <span className="badge badge-warn">Permission off</span>}
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
              {user.precise_location || user.city}
            </div>
            <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
              {locationAccess === 'denied'
                ? 'Allow location access in your browser so the app can verify your real area.'
                : 'Detected automatically from your real device GPS.'}
            </div>
          </div>
          <button
            id="btn-detect-location"
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ flexShrink: 0 }}
            disabled={detecting}
            onClick={handleDetectLocation}
          >
            <Navigation size={13} /> {detecting ? 'Locating…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="list-row">
        <div className="row-between" style={{ gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500, fontSize: 14 }}>Show location on posts</div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              {showLocOnPosts ? 'Your detected area is tagged on new posts.' : 'New posts are published without a location tag.'}
            </div>
          </div>
          <button
            id="toggle-post-location"
            type="button"
            role="switch"
            aria-checked={showLocOnPosts}
            disabled={togglingLoc}
            onClick={handleTogglePostLocation}
            style={{
              width: 44,
              height: 26,
              borderRadius: 999,
              border: 'none',
              padding: 2,
              background: showLocOnPosts ? 'var(--safe-emerald)' : 'var(--border-strong)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: showLocOnPosts ? 'flex-end' : 'flex-start',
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
        </div>
      </div>

      <div className="list-row">
        <div className="row-between" style={{ gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500, fontSize: 14 }}>Public Subscribers</div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              {showSubscribersPublic
                ? 'Everyone can view who subscribes to you.'
                : 'Hidden from other users — only you can view your Subscribers.'}
            </div>
          </div>
          <button
            id="toggle-subscribers-public"
            type="button"
            role="switch"
            aria-checked={showSubscribersPublic}
            disabled={togglingSubscribers}
            onClick={handleToggleSubscribersPublic}
            style={{
              width: 44,
              height: 26,
              borderRadius: 999,
              border: 'none',
              padding: 2,
              background: showSubscribersPublic ? 'var(--safe-emerald)' : 'var(--border-strong)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: showSubscribersPublic ? 'flex-end' : 'flex-start',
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
        </div>
      </div>

      <div className="list-row">
        <div className="row-between" style={{ gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500, fontSize: 14 }}>Public Subscribing</div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              {showSubscribingPublic
                ? 'Everyone can view who you subscribe to.'
                : 'Hidden from other users — only you can view who you subscribe to.'}
            </div>
          </div>
          <button
            id="toggle-subscribing-public"
            type="button"
            role="switch"
            aria-checked={showSubscribingPublic}
            disabled={togglingSubscribing}
            onClick={handleToggleSubscribingPublic}
            style={{
              width: 44,
              height: 26,
              borderRadius: 999,
              border: 'none',
              padding: 2,
              background: showSubscribingPublic ? 'var(--safe-emerald)' : 'var(--border-strong)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: showSubscribingPublic ? 'flex-end' : 'flex-start',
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
        </div>
      </div>

      {/* Paid Subscription Pricing */}
      <div className="section-heading" style={{ padding: '18px 16px 6px', margin: 0 }}>
        Monthly Subscription Price
      </div>
      <div className="list-row">
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
          Set how much people pay per month from their wallet to subscribe to you and unlock your subscriber-only posts, photos, and videos.
        </div>
        <div className="row-wrap" style={{ gap: 6, marginBottom: 10 }}>
          {[2000, 5000, 10000, 25000].map((preset) => (
            <button
              key={preset}
              type="button"
              className={`btn btn-sm ${Number(subPriceInput) === preset ? 'btn-safe' : 'btn-secondary'}`}
              style={{ height: 30, fontSize: 12 }}
              onClick={() => setSubPriceInput(String(preset))}
            >
              ₦{preset.toLocaleString('en-NG')}
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input
            id="input-subscription-price"
            type="number"
            min={500}
            max={500000}
            step={500}
            className="input tabular"
            style={{ flex: 1 }}
            value={subPriceInput}
            onChange={(e) => setSubPriceInput(e.target.value)}
            placeholder="5000"
          />
          <button
            id="btn-save-subscription-price"
            type="button"
            className="btn btn-primary btn-sm"
            disabled={savingSubPrice}
            onClick={async () => {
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
                onToast(`Monthly subscription price set to ₦${amount.toLocaleString('en-NG')}/mo.`);
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to update price.', true);
              } finally {
                setSavingSubPrice(false);
              }
            }}
          >
            {savingSubPrice ? 'Saving…' : 'Save Price'}
          </button>
        </div>
      </div>

      {/* Safety PINs */}
      <div className="section-heading" style={{ padding: '18px 16px 6px', margin: 0 }}>
        Safety PINs
      </div>
      <div className="list-row">
        <form className="form-stack" onSubmit={handleUpdatePins} autoComplete="off">
          <div className="grid-2">
            <div className="field">
              <label htmlFor="set-safe-pin">New Safe PIN</label>
              <input
                id="set-safe-pin"
                className="input tabular"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                placeholder="4–6 digits"
                value={safePin}
                onChange={(e) => setSafePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="set-duress-pin">New Duress PIN</label>
              <input
                id="set-duress-pin"
                className="input tabular"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                placeholder="4–6 digits"
                value={duressPin}
                onChange={(e) => setDuressPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} disabled={savingPins}>
            <Lock size={13} /> {savingPins ? 'Updating…' : 'Update PINs'}
          </button>
        </form>
      </div>

      {/* Safety & Account Shortcuts */}
      <div className="section-heading" style={{ padding: '18px 16px 6px', margin: 0 }}>
        Account &amp; Safety
      </div>
      <button type="button" className="list-row clickable row-between" style={{ width: '100%', borderLeft: 'none', borderRight: 'none', borderTop: 'none', textAlign: 'left' }} onClick={() => onOpenSafetyTab('kyc')}>
        <span className="row" style={{ gap: 10, fontWeight: 500 }}>
          <ShieldCheck size={16} color="#0E7C5F" /> Identity verification (18+)
        </span>
        <span className="row muted" style={{ gap: 4, fontSize: 13 }}>
          {user.kyc_status} <ChevronRight size={15} />
        </span>
      </button>
      <button type="button" className="list-row clickable row-between" style={{ width: '100%', borderLeft: 'none', borderRight: 'none', borderTop: 'none', textAlign: 'left' }} onClick={() => onOpenSafetyTab('contacts')}>
        <span className="row" style={{ gap: 10, fontWeight: 500 }}>
          <Users size={16} /> Trusted emergency contacts
        </span>
        <ChevronRight size={15} color="#8C93A0" />
      </button>
      <button type="button" className="list-row clickable row-between" style={{ width: '100%', borderLeft: 'none', borderRight: 'none', borderTop: 'none', textAlign: 'left' }} onClick={onQuickHide}>
        <span className="row" style={{ gap: 10, fontWeight: 500 }}>
          <EyeOff size={16} /> Quick hide screen
        </span>
        <ChevronRight size={15} color="#8C93A0" />
      </button>

      <div className="list-row muted" style={{ fontSize: 12.5 }}>
        <div>Signed in as <strong style={{ color: 'var(--ink-primary)' }}>{user.email}</strong></div>
        <div style={{ marginTop: 2 }}>@{user.username} · {user.username_change_count} username {user.username_change_count === 1 ? 'change' : 'changes'}</div>
      </div>

      <div style={{ padding: 16 }}>
        <button type="button" className="btn btn-secondary btn-block" style={{ color: 'var(--sos-crimson)', borderColor: 'rgba(217,45,32,0.25)' }} onClick={onLogout}>
          <LogOut size={15} /> Sign out
        </button>
      </div>
    </div>
  );
}

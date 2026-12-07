import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Eye, EyeOff } from 'lucide-react';
import { apiRequest, formatCompactNumber, setSessionCredentials, type AffiliatedOrg, type User } from '../api';
import { Avatar } from './Avatar';
import { BooLogo } from './BooLogo';
import { Dropdown } from './Dropdown';
import { AffiliateBadge, VerifiedBadge } from './VerifiedBadge';

interface OnboardingSuggestion {
  id: string;
  display_alias: string;
  username: string;
  avatar_url: string;
  bio: string;
  kyc_status: string;
  org_verified?: boolean;
  affiliated_org?: AffiliatedOrg | null;
  followers_count: number;
  is_following: boolean;
  is_featured?: boolean;
}

const INTEREST_BUBBLES = [
  'Afrobeats',
  'Music',
  'Tech & AI',
  'Crypto & Web3',
  'Comedy',
  'Fashion',
  'Football',
  'Food',
  'Movies',
  'Gaming',
  'Business',
  'Design',
  'News',
  'Photography',
  'Fitness',
  'Travel',
  'Lifestyle',
  'Finance',
  'Art',
  'Science',
  'Podcasts',
  'Sports',
];

export interface AuthViewProps {
  onAuthenticated: (user: User) => void;
  initialMode?: 'login' | 'register';
  onBackToWelcome?: () => void;
}

const ROLE_OPTIONS = [
  { value: 'provider', label: 'Creator' },
  { value: 'client', label: 'Personal' },
];

// All 36 Nigerian states + FCT (Abuja) with major cities
const NIGERIA_STATE_CITIES: Record<string, string[]> = {
  'Abia': ['Umuahia', 'Aba', 'Ohafia'],
  'Adamawa': ['Yola', 'Mubi', 'Jimeta'],
  'Akwa Ibom': ['Uyo', 'Eket', 'Ikot Ekpene'],
  'Anambra': ['Awka', 'Onitsha', 'Nnewi'],
  'Bauchi': ['Bauchi', 'Azare', 'Misau'],
  'Bayelsa': ['Yenagoa', 'Brass', 'Sagbama'],
  'Benue': ['Makurdi', 'Gboko', 'Otukpo'],
  'Borno': ['Maiduguri', 'Biu', 'Bama'],
  'Cross River': ['Calabar', 'Ikom', 'Ogoja'],
  'Delta': ['Asaba', 'Warri', 'Sapele', 'Ughelli'],
  'Ebonyi': ['Abakaliki', 'Afikpo', 'Onueke'],
  'Edo': ['Benin City', 'Auchi', 'Ekpoma'],
  'Ekiti': ['Ado-Ekiti', 'Ikere-Ekiti', 'Oye-Ekiti'],
  'Enugu': ['Enugu', 'Nsukka', 'Agbani'],
  'FCT (Abuja)': ['Abuja', 'Wuse II', 'Maitama', 'Gwarinpa', 'Garki', 'Lugbe'],
  'Gombe': ['Gombe', 'Kumo', 'Billiri'],
  'Imo': ['Owerri', 'Orlu', 'Okigwe'],
  'Jigawa': ['Dutse', 'Hadejia', 'Gumel'],
  'Kaduna': ['Kaduna', 'Zaria', 'Kafanchan'],
  'Kano': ['Kano', 'Wudil', 'Bichi'],
  'Katsina': ['Katsina', 'Funtua', 'Daura'],
  'Kebbi': ['Birnin Kebbi', 'Argungu', 'Yauri'],
  'Kogi': ['Lokoja', 'Okene', 'Idah'],
  'Kwara': ['Ilorin', 'Offa', 'Omu-Aran'],
  'Lagos': ['Lagos', 'Victoria Island', 'Lekki', 'Ikeja', 'Yaba', 'Surulere', 'Ikoyi'],
  'Nasarawa': ['Lafia', 'Keffi', 'Akwanga'],
  'Niger': ['Minna', 'Suleja', 'Bida'],
  'Ogun': ['Abeokuta', 'Sagamu', 'Ijebu Ode', 'Ota'],
  'Ondo': ['Akure', 'Ondo City', 'Owo'],
  'Osun': ['Osogbo', 'Ilesa', 'Ile-Ife', 'Ede'],
  'Oyo': ['Ibadan', 'Ogbomoso', 'Oyo'],
  'Plateau': ['Jos', 'Bukuru', 'Pankshin'],
  'Rivers': ['Port Harcourt', 'Bonny', 'Obio-Akpor', 'Eleme'],
  'Sokoto': ['Sokoto', 'Tambuwal', 'Gwadabawa'],
  'Taraba': ['Jalingo', 'Wukari', 'Takum'],
  'Yobe': ['Damaturu', 'Potiskum', 'Gashua'],
  'Zamfara': ['Gusau', 'Kaura Namoda', 'Talata Mafara'],
};

const STATE_OPTIONS = Object.keys(NIGERIA_STATE_CITIES).map((state) => ({
  value: state,
  label: state,
}));

export function AuthView({ onAuthenticated, initialMode, onBackToWelcome }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode ?? 'login');
  const [regStep, setRegStep] = useState<1 | 2 | 3 | 4>(1);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<OnboardingSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [followedIds, setFollowedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
      setRegStep(1);
      setError(null);
    }
  }, [initialMode]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [regRole, setRegRole] = useState<'provider' | 'client'>('provider');
  const [regSex, setRegSex] = useState<'female' | 'male'>('female');
  const [regAlias, setRegAlias] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regState, setRegState] = useState('Lagos');
  const [regCity, setRegCity] = useState('Lagos');
  const [regDob, setRegDob] = useState('1996-05-15');
  const [regPassword, setRegPassword] = useState('');
  const [regSafePin, setRegSafePin] = useState('2468');
  const [regDuressPin, setRegDuressPin] = useState('9110');

  const cityOptions = (NIGERIA_STATE_CITIES[regState] || ['Lagos']).map((c) => ({
    value: c,
    label: c,
  }));

  const handleStateChange = (nextState: string) => {
    setRegState(nextState);
    const cities = NIGERIA_STATE_CITIES[nextState] || [];
    setRegCity(cities[0] || nextState);
  };

  const handleLogin = async (loginEmail = email, loginPassword = password) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; refreshToken?: string; user: User }>('/api/auth/login', {
        method: 'POST',
        auth: false,
        body: { email: loginEmail, password: loginPassword },
      });
      setSessionCredentials(res.token, res.refreshToken || null, res.user.id);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleNextStep = () => {
    setError(null);
    if (regAlias.trim().length < 2) {
      setError('Enter a display name (at least 2 characters).');
      return;
    }
    const cleanUsername = regUsername.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      setError('Enter a username (3–24 lowercase letters, numbers, or underscores).');
      return;
    }
    if (!regDob) {
      setError('Please select your date of birth.');
      return;
    }
    setRegStep(2);
  };

  const loadSuggestions = async (interests: string[]) => {
    setLoadingSuggestions(true);
    try {
      const q = interests.length > 0 ? `?interests=${encodeURIComponent(interests.join(','))}` : '';
      const res = await apiRequest<{ accounts: OnboardingSuggestion[] }>(`/api/onboarding/suggestions${q}`);
      setSuggestions(res.accounts || []);
      const already = (res.accounts || []).filter((a) => a.is_following).map((a) => a.id);
      setFollowedIds(already);
    } catch {
      setSuggestions([]);
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const toggleInterest = (id: string) => {
    setSelectedInterests((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleContinueFromInterests = async (skip = false) => {
    const chosen = skip ? [] : selectedInterests;
    setLoading(true);
    try {
      if (chosen.length > 0) {
        await apiRequest('/api/onboarding/interests', {
          method: 'POST',
          body: { interests: chosen },
        }).catch(() => {});
      }
      setRegStep(4);
      await loadSuggestions(chosen);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleFollowSuggestion = async (accountId: string) => {
    const isFollowed = followedIds.includes(accountId);
    if (!isFollowed) setError(null);
    setFollowedIds((prev) => (isFollowed ? prev.filter((id) => id !== accountId) : [...prev, accountId]));
    try {
      await apiRequest(`/api/users/${accountId}/follow`, { method: 'POST' });
    } catch {
      setFollowedIds((prev) => (isFollowed ? [...prev, accountId] : prev.filter((id) => id !== accountId)));
    }
  };

  const handleFollowAllSuggestions = async () => {
    const toFollow = suggestions.filter((s) => !followedIds.includes(s.id)).map((s) => s.id);
    if (toFollow.length === 0) return;
    setError(null);
    setFollowedIds((prev) => [...new Set([...prev, ...toFollow])]);
    await Promise.all(
      toFollow.map((id) => apiRequest(`/api/users/${id}/follow`, { method: 'POST' }).catch(() => {}))
    );
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regStep === 1) {
      handleNextStep();
      return;
    }
    if (regStep === 3) {
      await handleContinueFromInterests(false);
      return;
    }
    if (regStep === 4) {
      if (suggestions.length > 0 && followedIds.length === 0) {
        setError('Please follow at least 1 account to continue.');
        return;
      }
      if (pendingUser) onAuthenticated(pendingUser);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const stateLabel = regState === 'FCT (Abuja)' ? 'Abuja FCT' : regState;
      const preciseLocation = regCity === regState ? `${regCity}, Nigeria` : `${regCity}, ${stateLabel}, Nigeria`;
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        auth: false,
        body: {
          email: regEmail,
          phone: regPhone.trim(),
          password: regPassword,
          role: regRole,
          sex: regSex,
          displayAlias: regAlias.trim(),
          username: regUsername.trim().toLowerCase(),
          city: regCity,
          preciseLocation,
          dob: regDob,
          safePin: regSafePin,
          duressPin: regDuressPin,
        },
      });
      setSessionCredentials(res.token, (res as { refreshToken?: string }).refreshToken || null, res.user.id);
      setPendingUser(res.user);
      setRegStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const isOnboarding = mode === 'register' && regStep >= 3;

  return (
    <div
      className="auth-page boo-auth-page"
      style={{
        position: 'relative',
        justifyContent: isOnboarding || onBackToWelcome ? 'flex-start' : 'center',
        ...(isOnboarding
          ? {
              height: '100dvh',
              minHeight: '100dvh',
              overflow: 'hidden',
              paddingTop: 'calc(var(--safe-top, 0px) + 12px)',
              paddingBottom: 0,
            }
          : {
              paddingTop: 'calc(var(--safe-top, 0px) + 16px)',
              paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)',
            }),
      }}
    >
      <style>{`
        @keyframes booAuthFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .boo-auth-enter {
          position: relative;
          z-index: 1;
          animation: booAuthFade 220ms ease-out;
        }
        .boo-auth-step {
          animation: booAuthFade 180ms ease-out;
        }
        .boo-auth-card {
          background: transparent;
          border: none;
          border-radius: 0;
          padding: 4px 0 0;
          box-shadow: none;
        }
        .boo-auth-cta {
          background: #10B981;
          color: #FFFFFF;
          border: none;
          box-shadow: none;
          transition: opacity 140ms ease, transform 110ms ease;
        }
        .boo-auth-cta:hover:not(:disabled) {
          opacity: 0.94;
        }
        .boo-auth-cta:active:not(:disabled) {
          transform: scale(0.98);
        }
        .boo-auth-cta:disabled {
          opacity: 0.42;
          cursor: not-allowed;
        }
        @media (prefers-reduced-motion: reduce) {
          .boo-auth-enter,
          .boo-auth-step {
            animation: none !important;
          }
        }
      `}</style>

      <div
        className="auth-inner boo-auth-enter"
        style={{
          maxWidth: isOnboarding ? 460 : 420,
          margin: '0 auto',
          ...(isOnboarding
            ? {
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                minHeight: 0,
              }
            : {}),
        }}
      >
        {/* Aligned Top Bar: Back Button + Centered BooLogo */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '40px 1fr 40px',
            alignItems: 'center',
            marginBottom: isOnboarding ? 12 : 18,
            flexShrink: 0,
          }}
        >
          {isOnboarding && regStep === 4 ? (
            <button
              type="button"
              aria-label="Back to Interests"
              onClick={() => {
                setRegStep(3);
                setError(null);
              }}
              style={{
                width: 36,
                height: 36,
                borderRadius: 999,
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-subtle)',
                color: 'var(--ink-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={17} strokeWidth={2.2} />
            </button>
          ) : !isOnboarding && onBackToWelcome ? (
            <button
              id="btn-back-to-welcome"
              type="button"
              aria-label="Back to Welcome"
              onClick={onBackToWelcome}
              style={{
                width: 38,
                height: 38,
                borderRadius: 999,
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-subtle)',
                color: 'var(--ink-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={18} strokeWidth={2.2} />
            </button>
          ) : (
            <div />
          )}
          <div className="welcome-splash-logo-wrap" style={{ display: 'flex', justifyContent: 'center' }}>
            <BooLogo height={32} animated />
          </div>
          <div />
        </div>

        {/* Crisp Heading */}
        {isOnboarding ? (
          <div style={{ marginBottom: 14, flexShrink: 0 }}>
            <div
              aria-hidden="true"
              style={{
                height: 3,
                borderRadius: 999,
                background: 'var(--border-hairline)',
                overflow: 'hidden',
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  width: regStep === 3 ? '75%' : '100%',
                  height: '100%',
                  background: '#10B981',
                  transition: 'width 220ms ease',
                }}
              />
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', margin: '0 0 4px', textAlign: 'left' }}>
              {regStep === 3 ? 'What are you interested in?' : 'Who to follow'}
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13.5, textAlign: 'left' }}>
              {regStep === 3
                ? 'Select topics to personalize your For You feed.'
                : 'Follow at least 1 account to get started.'}
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: 20 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.025em', margin: '0 0 4px' }}>
              {mode === 'login' ? 'Sign in to Boo' : 'Create your account'}
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
              {mode === 'login'
                ? 'Verified 18+ community & personal safety'
                : regStep === 1
                  ? 'Step 1 of 2 · Tell us about yourself'
                  : 'Step 2 of 2 · Login & safety PINs'}
            </p>

            {mode === 'register' && (
              <div
                aria-hidden="true"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 6,
                  width: 112,
                  marginTop: 12,
                }}
              >
                <div style={{ height: 4, borderRadius: 999, background: '#10B981' }} />
                <div
                  style={{
                    height: 4,
                    borderRadius: 999,
                    background: regStep === 2 ? '#0E7C5F' : 'var(--border-hairline)',
                    transition: 'background 200ms ease',
                  }}
                />
              </div>
            )}
          </div>
        )}

        <div
          className="boo-auth-card"
          style={
            isOnboarding
              ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: 0 }
              : undefined
          }
        >
          {/* Clean Segmented Mode Switcher (hidden during post-signup onboarding) */}
          {(mode === 'login' || regStep <= 2) && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 4,
              padding: 4,
              borderRadius: 12,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              marginBottom: 20,
            }}
          >
            <button
              id="tab-login"
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              style={{
                height: 36,
                borderRadius: 9,
                border: 'none',
                background: mode === 'login' ? 'var(--bg-canvas)' : 'transparent',
                color: mode === 'login' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: mode === 'login' ? 600 : 500,
                fontSize: 13.5,
                boxShadow: mode === 'login' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                cursor: 'pointer',
                transition: 'background 140ms ease, color 140ms ease',
              }}
            >
              Sign in
            </button>
            <button
              id="tab-register"
              type="button"
              onClick={() => {
                setMode('register');
                setRegStep(1);
                setError(null);
              }}
              style={{
                height: 36,
                borderRadius: 9,
                border: 'none',
                background: mode === 'register' ? 'var(--bg-canvas)' : 'transparent',
                color: mode === 'register' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: mode === 'register' ? 600 : 500,
                fontSize: 13.5,
                boxShadow: mode === 'register' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                cursor: 'pointer',
                transition: 'background 140ms ease, color 140ms ease',
              }}
            >
              Create account
            </button>
          </div>
          )}

          {error && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--sos-crimson-bg)',
                color: 'var(--sos-crimson)',
                fontSize: 13,
                fontWeight: 500,
                marginBottom: 16,
                lineHeight: 1.4,
              }}
            >
              {error}
            </div>
          )}

          {mode === 'login' ? (
            <form
              key="login"
              className="form-stack boo-auth-step"
              style={{ gap: 16 }}
              name="login"
              autoComplete="on"
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin();
              }}
            >
              <div className="field" style={{ gap: 6 }}>
                <label htmlFor="login-email" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  Email
                </label>
                <input
                  id="login-email"
                  name="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="input"
                  type="email"
                  placeholder="you@example.com"
                  style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="field" style={{ gap: 6 }}>
                <label htmlFor="login-password" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  Password
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="login-password"
                    name="password"
                    autoComplete="current-password"
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    style={{ height: 46, borderRadius: 11, padding: '0 42px 0 14px', fontSize: 15, width: '100%' }}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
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
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <button
                id="btn-login-submit"
                className="btn btn-safe btn-block boo-auth-cta"
                style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, marginTop: 4 }}
                type="submit"
                disabled={loading}
              >
                {loading ? 'Signing in…' : 'Sign in'}
              </button>

          </form>
        ) : (
          <form
            key={`register-${regStep}`}
            className="form-stack boo-auth-step"
            style={
              isOnboarding
                ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 0 }
                : { gap: 15 }
            }
            onSubmit={handleRegister}
            autoComplete="on"
          >
            {regStep === 1 && (
              <>
                <div className="field" style={{ gap: 6 }}>
                  <div className="row-between">
                    <label htmlFor="reg-alias" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Display name
                    </label>
                    <span className="muted tabular" style={{ fontSize: 12 }}>
                      {regAlias.length}/15
                    </span>
                  </div>
                  <input
                    id="reg-alias"
                    className="input"
                    minLength={2}
                    maxLength={15}
                    placeholder="How others see you"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={regAlias}
                    onChange={(e) => setRegAlias(e.target.value.slice(0, 15))}
                    required
                  />
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <div className="row-between">
                    <label htmlFor="reg-username" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Username
                    </label>
                    <span className="muted tabular" style={{ fontSize: 12 }}>
                      {regUsername.length}/15
                    </span>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: 14,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--ink-muted)',
                        fontSize: 15,
                        fontWeight: 600,
                        pointerEvents: 'none',
                      }}
                    >
                      @
                    </span>
                    <input
                      id="reg-username"
                      className="input"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      minLength={3}
                      maxLength={15}
                      placeholder="your_handle"
                      style={{ height: 46, borderRadius: 11, padding: '0 14px 0 30px', fontSize: 15, width: '100%' }}
                      value={regUsername}
                      onChange={(e) =>
                        setRegUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 15))
                      }
                      required
                    />
                  </div>
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Account type
                  </label>
                  <Dropdown
                    id="dd-reg-role"
                    title="Account type"
                    value={regRole}
                    options={ROLE_OPTIONS}
                    onChange={(v) => setRegRole(v as 'provider' | 'client')}
                  />
                </div>

                <div className="grid-2" style={{ gap: 10 }}>
                  <div className="field" style={{ gap: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      State (Nigeria)
                    </label>
                    <Dropdown
                      id="dd-reg-state"
                      title="Select State"
                      searchable
                      value={regState}
                      options={STATE_OPTIONS}
                      onChange={handleStateChange}
                    />
                  </div>
                  <div className="field" style={{ gap: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      City
                    </label>
                    <Dropdown
                      id="dd-reg-city"
                      title="Select City"
                      value={regCity}
                      options={cityOptions}
                      onChange={setRegCity}
                      alignRight
                    />
                  </div>
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Gender
                  </label>
                  <Dropdown
                    id="dd-reg-sex"
                    title="Select Gender"
                    value={regSex}
                    onChange={(v) => setRegSex(v as 'female' | 'male')}
                    options={[
                      { value: 'female', label: 'Female' },
                      { value: 'male', label: 'Male' },
                    ]}
                  />
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-dob" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Date of birth (18+ required)
                  </label>
                  <input
                    id="reg-dob"
                    className="input"
                    type="date"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={regDob}
                    onChange={(e) => setRegDob(e.target.value)}
                    required
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-safe btn-block boo-auth-cta"
                  style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, marginTop: 4 }}
                  onClick={handleNextStep}
                >
                  Continue
                </button>
              </>
            )}

            {regStep === 2 && (
              <>
                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-email" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Email
                  </label>
                  <input
                    id="reg-email"
                    name="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="input"
                    type="email"
                    placeholder="you@example.com"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-phone" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Phone number <span className="muted" style={{ fontWeight: 400 }}>(optional)</span>
                  </label>
                  <input
                    id="reg-phone"
                    className="input"
                    type="tel"
                    autoComplete="tel"
                    placeholder="+2348031234567"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                  />
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-password" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Password
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="reg-password"
                      name="new-password"
                      autoComplete="new-password"
                      className="input"
                      type={showPassword ? 'text' : 'password'}
                      minLength={8}
                      placeholder="At least 8 characters"
                      style={{ height: 46, borderRadius: 11, padding: '0 42px 0 14px', fontSize: 15, width: '100%' }}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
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
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                <div className="grid-2" style={{ gap: 10 }}>
                  <div className="field" style={{ gap: 6 }}>
                    <label htmlFor="reg-safe-pin" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Safe PIN
                    </label>
                    <input
                      id="reg-safe-pin"
                      className="input tabular"
                      autoComplete="off"
                      maxLength={6}
                      style={{ height: 44, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                      value={regSafePin}
                      onChange={(e) => setRegSafePin(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field" style={{ gap: 6 }}>
                    <label htmlFor="reg-duress-pin" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Silent Duress PIN
                    </label>
                    <input
                      id="reg-duress-pin"
                      className="input tabular"
                      autoComplete="off"
                      maxLength={6}
                      style={{ height: 44, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                      value={regDuressPin}
                      onChange={(e) => setRegDuressPin(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <p className="muted" style={{ margin: '-6px 0 0', fontSize: 12, lineHeight: 1.4 }}>
                  Use your Safe PIN for normal check-outs; entering your Duress PIN silently alerts your emergency contacts.
                </p>

                <div className="row" style={{ gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 46, borderRadius: 999, padding: '0 16px' }}
                    onClick={() => {
                      setRegStep(1);
                      setError(null);
                    }}
                  >
                    <ArrowLeft size={16} /> Back
                  </button>
                  <button
                    id="btn-register-submit"
                    className="btn btn-safe boo-auth-cta"
                    style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, flex: 1 }}
                    type="submit"
                    disabled={loading}
                  >
                    {loading ? 'Creating account…' : 'Create account'}
                  </button>
                </div>
              </>
            )}

            {regStep === 3 && (
              <>
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    paddingBottom: 16,
                    WebkitOverflowScrolling: 'touch',
                  }}
                >
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 9,
                    }}
                  >
                    {INTEREST_BUBBLES.map((topic) => {
                      const active = selectedInterests.includes(topic);
                      return (
                        <button
                          key={topic}
                          type="button"
                          onClick={() => toggleInterest(topic)}
                          style={{
                            height: 46,
                            padding: '0 13px',
                            borderRadius: 12,
                            fontSize: 13.5,
                            fontWeight: active ? 700 : 500,
                            cursor: 'pointer',
                            textAlign: 'left',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            border: active ? '1.5px solid #10B981' : '1px solid var(--border-hairline)',
                            background: active ? 'rgba(16, 185, 129, 0.14)' : 'var(--bg-subtle)',
                            color: active ? '#10B981' : 'var(--ink-primary)',
                            transition: 'all 120ms ease',
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{topic}</span>
                          <span
                            style={{
                              width: 18,
                              height: 18,
                              borderRadius: '50%',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: active ? '#10B981' : 'transparent',
                              border: active ? 'none' : '1.5px solid var(--border-strong)',
                              color: '#FFFFFF',
                              flexShrink: 0,
                            }}
                          >
                            {active && <Check size={11} strokeWidth={3} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  style={{
                    flexShrink: 0,
                    borderTop: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                    padding: '12px 0 calc(var(--safe-bottom, 0px) + 16px)',
                  }}
                >
                  <div className="row" style={{ gap: 10 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 46, borderRadius: 999, padding: '0 20px', fontSize: 14, fontWeight: 600 }}
                      onClick={() => handleContinueFromInterests(true)}
                    >
                      Skip
                    </button>
                    <button
                      id="btn-interests-continue"
                      type="submit"
                      className="btn btn-safe boo-auth-cta"
                      style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, flex: 1 }}
                      disabled={loading}
                    >
                      {loading ? 'Loading…' : selectedInterests.length > 0 ? `Next (${selectedInterests.length})` : 'Next'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {regStep === 4 && (
              <>
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    margin: '0 -20px',
                    borderTop: '1px solid var(--border-hairline)',
                    WebkitOverflowScrolling: 'touch',
                  }}
                >
                  {loadingSuggestions ? (
                    <div className="muted" style={{ textAlign: 'center', padding: '36px 20px', fontSize: 13.5 }}>
                      Loading accounts…
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="muted" style={{ textAlign: 'center', padding: '32px 20px', fontSize: 13.5 }}>
                      You&apos;re all set.
                    </div>
                  ) : (
                    suggestions.map((acct) => {
                      const isFollowing = followedIds.includes(acct.id);
                      return (
                        <div
                          key={acct.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '13px 20px',
                            borderBottom: '1px solid var(--border-hairline)',
                          }}
                        >
                          <Avatar name={acct.display_alias} avatarUrl={acct.avatar_url} size={44} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="row" style={{ gap: 5, alignItems: 'center' }}>
                              <strong
                                style={{
                                  fontSize: 14.5,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {acct.display_alias}
                              </strong>
                              {(acct.kyc_status === 'VERIFIED' || acct.org_verified) && (
                                <VerifiedBadge size={13} isOrg={Boolean(acct.org_verified)} />
                              )}
                              {acct.affiliated_org && <AffiliateBadge org={acct.affiliated_org} size={13} />}
                            </div>
                            <div className="muted" style={{ fontSize: 12.5, marginTop: 1 }}>
                              @{acct.username} · {formatCompactNumber(acct.followers_count)}{' '}
                              {acct.followers_count === 1 ? 'follower' : 'followers'}
                            </div>
                            {acct.bio && (
                              <div
                                className="muted"
                                style={{
                                  fontSize: 12.5,
                                  marginTop: 3,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {acct.bio}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleFollowSuggestion(acct.id)}
                            style={{
                              height: 34,
                              padding: '0 16px',
                              borderRadius: 999,
                              fontSize: 13,
                              fontWeight: 700,
                              cursor: 'pointer',
                              flexShrink: 0,
                              border: isFollowing ? '1px solid var(--border-strong)' : 'none',
                              background: isFollowing ? 'transparent' : 'var(--ink-primary)',
                              color: isFollowing ? 'var(--ink-primary)' : 'var(--bg-canvas)',
                            }}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div
                  style={{
                    flexShrink: 0,
                    borderTop: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                    padding: '10px 0 calc(var(--safe-bottom, 0px) + 16px)',
                  }}
                >
                  {suggestions.length > 0 && followedIds.length === 0 && (
                    <div className="muted" style={{ fontSize: 12, textAlign: 'center', marginBottom: 8 }}>
                      Follow at least 1 account to continue
                    </div>
                  )}
                  <div className="row" style={{ gap: 10 }}>
                    {suggestions.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 46, borderRadius: 999, padding: '0 18px', fontSize: 13.5, fontWeight: 600 }}
                        onClick={handleFollowAllSuggestions}
                      >
                        Follow all
                      </button>
                    )}
                    <button
                      id="btn-finish-onboarding"
                      type="submit"
                      className="btn btn-safe boo-auth-cta"
                      style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, flex: 1 }}
                      disabled={suggestions.length > 0 && followedIds.length === 0}
                    >
                      {followedIds.length > 0 ? `Continue (${followedIds.length})` : 'Continue'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>
        )}
        </div>
      </div>
    </div>
  );
}

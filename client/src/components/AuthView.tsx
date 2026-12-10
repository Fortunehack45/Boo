import { useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Eye, EyeOff, Lock, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiRequest, formatCompactNumber, markAuthAuthenticated, setSessionCredentials, type AffiliatedOrg, type User } from '../api';
import { Avatar } from './Avatar';
import { BooLogo } from './BooLogo';
import { Dropdown } from './Dropdown';
import { LocationPickerModal } from './LocationPickerModal';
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

export function AuthView({ onAuthenticated, initialMode, onBackToWelcome }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode ?? 'login');
  const [regStep, setRegStep] = useState<1 | 2 | 3 | 4>(1);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<OnboardingSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [followedIds, setFollowedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPins, setShowRegPins] = useState(false);
  const [authDirection, setAuthDirection] = useState<'forward' | 'back'>('forward');

  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMethod, setForgotMethod] = useState<'code' | 'safePin'>('safePin');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotSafePin, setForgotSafePin] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotDevCode, setForgotDevCode] = useState<string | null>(null);
  const [forgotEmailSent, setForgotEmailSent] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  useEffect(() => {
    if (initialMode) {
      setAuthDirection(initialMode === 'register' ? 'forward' : 'back');
      setMode(initialMode);
      setRegStep(1);
      setError(null);
      setSuccessNotice(null);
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
  const [regLocation, setRegLocation] = useState('');
  const [regLocationPickerOpen, setRegLocationPickerOpen] = useState(false);
  const [regDob, setRegDob] = useState('2000-01-01');
  const [regPassword, setRegPassword] = useState('');
  const [regSafePin, setRegSafePin] = useState('');
  const [regDuressPin, setRegDuressPin] = useState('');

  const handleForgotRequest = async () => {
    setError(null);
    setSuccessNotice(null);
    const clean = forgotEmail.trim().toLowerCase();
    if (!clean || clean.length < 2) {
      setError('Enter the email address or @username for your Boo account.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; emailSent?: boolean; devCode?: string; message?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', auth: false, body: { email: clean } }
      );
      setForgotDevCode(res.devCode || null);
      setForgotEmailSent(Boolean(res.emailSent));
      setForgotMethod(res.emailSent || res.devCode ? 'code' : 'safePin');
      setSuccessNotice(res.message || 'Choose a verification method below to reset your password.');
      setForgotStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start password reset.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setError(null);
    setSuccessNotice(null);
    if (forgotNewPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (forgotMethod === 'code' && !/^\d{6}$/.test(forgotCode.trim())) {
      setError('Enter the 6-digit reset code.');
      return;
    }
    if (forgotMethod === 'safePin' && !/^\d{4,6}$/.test(forgotSafePin.trim())) {
      setError('Enter your 4–6 digit Account Safe PIN.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; message?: string }>('/api/auth/reset-password', {
        method: 'POST',
        auth: false,
        body: {
          email: forgotEmail.trim().toLowerCase(),
          newPassword: forgotNewPassword,
          ...(forgotMethod === 'code' ? { code: forgotCode.trim() } : { safePin: forgotSafePin.trim() }),
        },
      });
      if (forgotEmail.includes('@')) {
        setEmail(forgotEmail.trim().toLowerCase());
      }
      setPassword('');
      setAuthDirection('back');
      setMode('login');
      setForgotStep(1);
      setForgotCode('');
      setForgotSafePin('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotDevCode(null);
      setForgotEmailSent(false);
      setSuccessNotice(res.message || 'Password updated! Sign in with your new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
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
      await setSessionCredentials(res.token, res.refreshToken || null, res.user.id);
      markAuthAuthenticated(res.user.id);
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
    if (!/^\d{4,6}$/.test(regSafePin.trim()) || !/^\d{4,6}$/.test(regDuressPin.trim())) {
      setError('Both Safe PIN and Silent Duress PIN must be 4–6 digits.');
      return;
    }
    if (regSafePin.trim() === regDuressPin.trim()) {
      setError('Safe PIN and Silent Duress PIN must be different.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const cleanLoc = regLocation.trim();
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
          city: cleanLoc ? cleanLoc.split(',')[0].trim() : '',
          preciseLocation: cleanLoc,
          dob: regDob,
          safePin: regSafePin,
          duressPin: regDuressPin,
        },
      });
      await setSessionCredentials(res.token, (res as { refreshToken?: string }).refreshToken || null, res.user.id);
      markAuthAuthenticated(res.user.id);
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
        justifyContent: isOnboarding || mode === 'register' ? 'flex-start' : 'center',
        ...(isOnboarding
          ? {
              height: '100dvh',
              minHeight: '100dvh',
              overflow: 'hidden',
              paddingTop: 'calc(var(--safe-top, 0px) + 12px)',
              paddingBottom: 0,
            }
          : {
              paddingTop: 'calc(var(--safe-top, 0px) + 20px)',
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

      {!isOnboarding && onBackToWelcome && (
        <button
          id="btn-back-to-welcome"
          type="button"
          aria-label="Back to Welcome"
          onClick={onBackToWelcome}
          style={{
            position: 'absolute',
            top: 'calc(var(--safe-top, 0px) + 14px)',
            left: 16,
            zIndex: 10,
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
      )}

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
        {/* Aligned Top Bar: Back Button (onboarding) + Centered BooLogo */}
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
              {mode === 'login'
                ? 'Sign in to Boo'
                : mode === 'forgot'
                  ? 'Reset your password'
                  : 'Create your account'}
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
              {mode === 'login'
                ? 'Social community & personal safety'
                : mode === 'forgot'
                  ? forgotStep === 1
                    ? 'Enter your email to verify your account'
                    : 'Verify your identity and choose a new password'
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
          {/* Clean Sliding Segmented Mode Switcher (hidden during post-signup onboarding or password reset) */}
          {mode !== 'forgot' && (mode === 'login' || regStep <= 2) && (
          <div className="boo-auth-segmented" style={{ marginBottom: 20 }}>
            <div className={`boo-auth-segmented-thumb${mode === 'register' ? ' is-right' : ''}`} />
            <button
              id="tab-login"
              type="button"
              className="boo-auth-segmented-btn"
              onClick={() => {
                setAuthDirection('back');
                setMode('login');
                setError(null);
              }}
              style={{
                color: mode === 'login' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: mode === 'login' ? 600 : 500,
                fontSize: 13.5,
              }}
            >
              Sign in
            </button>
            <button
              id="tab-register"
              type="button"
              className="boo-auth-segmented-btn"
              onClick={() => {
                setAuthDirection('forward');
                setMode('register');
                setRegStep(1);
                setError(null);
              }}
              style={{
                color: mode === 'register' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: mode === 'register' ? 600 : 500,
                fontSize: 13.5,
              }}
            >
              Create account
            </button>
          </div>
          )}

          {successNotice && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.28)',
                color: '#059669',
                fontSize: 13,
                fontWeight: 500,
                marginBottom: 16,
                lineHeight: 1.4,
              }}
            >
              {successNotice}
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
              className={`form-stack ${authDirection === 'back' ? 'boo-auth-step-back' : 'boo-auth-step'}`}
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
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <label htmlFor="login-password" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Password
                  </label>
                  <button
                    id="btn-forgot-password"
                    type="button"
                    onClick={() => {
                      setForgotEmail(email.trim());
                      setForgotStep(1);
                      setForgotCode('');
                      setForgotSafePin('');
                      setForgotNewPassword('');
                      setForgotConfirmPassword('');
                      setForgotDevCode(null);
                      setError(null);
                      setSuccessNotice(null);
                      setMode('forgot');
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#10B981',
                      fontSize: 12.5,
                      fontWeight: 600,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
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

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  paddingTop: 6,
                  color: 'var(--ink-muted)',
                  fontSize: 12,
                }}
              >
                <ShieldCheck size={14} style={{ color: '#10B981', flexShrink: 0 }} />
                <span>End-to-end protected sessions · Safe PIN verified</span>
              </div>
          </form>
        ) : mode === 'forgot' ? (
          <form
            key={`forgot-${forgotStep}`}
            className="form-stack boo-auth-step"
            style={{ gap: 15 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (forgotStep === 1) void handleForgotRequest();
              else void handleResetPassword();
            }}
          >
            {forgotStep === 1 ? (
              <>
                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="forgot-email" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Account email or @username
                  </label>
                  <input
                    id="forgot-email"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="input"
                    placeholder="you@example.com or @username"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    required
                  />
                </div>

                <button
                  id="btn-forgot-continue"
                  className="btn btn-safe btn-block boo-auth-cta"
                  style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, marginTop: 2 }}
                  type="submit"
                  disabled={loading}
                >
                  {loading ? 'Checking account…' : 'Continue'}
                </button>
              </>
            ) : (
              <>
                {forgotDevCode && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      fontSize: 12.5,
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    Dev reset code: <strong className="mono">{forgotDevCode}</strong>
                  </div>
                )}

                <div className="boo-auth-segmented">
                  <div className={`boo-auth-segmented-thumb${forgotMethod === 'code' ? ' is-right' : ''}`} />
                  <button
                    type="button"
                    className="boo-auth-segmented-btn"
                    onClick={() => setForgotMethod('safePin')}
                    style={{
                      height: 34,
                      color: forgotMethod === 'safePin' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                      fontWeight: forgotMethod === 'safePin' ? 600 : 500,
                      fontSize: 12.5,
                    }}
                  >
                    Use Safe PIN
                  </button>
                  <button
                    type="button"
                    className="boo-auth-segmented-btn"
                    onClick={() => setForgotMethod('code')}
                    style={{
                      height: 34,
                      color: forgotMethod === 'code' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                      fontWeight: forgotMethod === 'code' ? 600 : 500,
                      fontSize: 12.5,
                    }}
                  >
                    6-Digit Email Code
                  </button>
                </div>

                {forgotMethod === 'safePin' ? (
                  <div className="field" style={{ gap: 6 }}>
                    <label htmlFor="forgot-safepin" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Account Safe PIN (4–6 digits)
                    </label>
                    <input
                      id="forgot-safepin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      className="input mono"
                      placeholder="Enter your Safe PIN"
                      style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15, letterSpacing: '0.18em' }}
                      value={forgotSafePin}
                      onChange={(e) => setForgotSafePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                ) : (
                  <div className="field" style={{ gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <label htmlFor="forgot-code" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        6-Digit Email Reset Code
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleForgotRequest()}
                        disabled={loading}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#10B981',
                          fontSize: 12,
                          fontWeight: 600,
                          padding: 0,
                          cursor: 'pointer',
                        }}
                      >
                        Resend code
                      </button>
                    </div>
                    <input
                      id="forgot-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      className="input mono"
                      placeholder="123456"
                      style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15, letterSpacing: '0.2em' }}
                      value={forgotCode}
                      onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                    {!forgotEmailSent && !forgotDevCode && (
                      <p className="muted" style={{ margin: '2px 0 0', fontSize: 12, lineHeight: 1.4 }}>
                        Email code delivery is unavailable on this server right now. Switch to <strong>Use Safe PIN</strong> above to reset immediately.
                      </p>
                    )}
                  </div>
                )}

                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="forgot-new-pw" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    New password
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="forgot-new-pw"
                      type={showForgotPassword ? 'text' : 'password'}
                      className="input"
                      placeholder="At least 8 characters"
                      style={{ height: 46, borderRadius: 11, padding: '0 42px 0 14px', fontSize: 15, width: '100%' }}
                      value={forgotNewPassword}
                      onChange={(e) => setForgotNewPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      aria-label={showForgotPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowForgotPassword((v) => !v)}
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
                      {showForgotPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="forgot-confirm-pw" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Confirm new password
                  </label>
                  <input
                    id="forgot-confirm-pw"
                    type={showForgotPassword ? 'text' : 'password'}
                    className="input"
                    placeholder="Re-enter new password"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={forgotConfirmPassword}
                    onChange={(e) => setForgotConfirmPassword(e.target.value)}
                    required
                  />
                </div>

                <button
                  id="btn-forgot-submit"
                  className="btn btn-safe btn-block boo-auth-cta"
                  style={{ height: 46, borderRadius: 999, fontSize: 15, fontWeight: 600, marginTop: 2 }}
                  type="submit"
                  disabled={loading}
                >
                  {loading ? 'Updating password…' : 'Update password'}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setAuthDirection('back');
                setMode('login');
                setForgotStep(1);
                setError(null);
                setSuccessNotice(null);
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--ink-secondary)',
                fontSize: 13,
                fontWeight: 600,
                padding: '6px 0',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <Lock size={13} />
              <span>Back to Sign in</span>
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

                <div className="field" style={{ gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Location (optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => setRegLocationPickerOpen(true)}
                    className="row-between"
                    style={{
                      width: '100%',
                      height: 46,
                      padding: '0 14px',
                      borderRadius: 11,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      fontSize: 15,
                      color: regLocation ? 'var(--ink-primary)' : 'var(--ink-tertiary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span className="row" style={{ gap: 8, minWidth: 0, overflow: 'hidden' }}>
                      <MapPin size={15} color="var(--safe-emerald)" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {regLocation || 'Search city or type anything (e.g. Earth)'}
                      </span>
                    </span>
                    <ChevronRight size={16} color="var(--ink-tertiary)" style={{ flexShrink: 0 }} />
                  </button>
                  <LocationPickerModal
                    open={regLocationPickerOpen}
                    initialValue={regLocation}
                    onCancel={() => setRegLocationPickerOpen(false)}
                    onDone={(loc) => {
                      setRegLocation(loc);
                      setRegLocationPickerOpen(false);
                    }}
                  />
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
                    Date of birth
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

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: -4 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Private Safety PINs (4–6 digits)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRegPins((v) => !v)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--ink-muted)',
                      fontSize: 12,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    {showRegPins ? <EyeOff size={14} /> : <Eye size={14} />}
                    {showRegPins ? 'Hide PINs' : 'Show PINs'}
                  </button>
                </div>

                <div className="grid-2" style={{ gap: 10 }}>
                  <div className="field" style={{ gap: 6 }}>
                    <label htmlFor="reg-safe-pin" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Safe PIN
                    </label>
                    <input
                      id="reg-safe-pin"
                      type={showRegPins ? 'text' : 'password'}
                      inputMode="numeric"
                      className="input tabular"
                      autoComplete="new-password"
                      maxLength={6}
                      placeholder="4–6 digits"
                      style={{ height: 44, borderRadius: 11, padding: '0 14px', fontSize: 15, letterSpacing: showRegPins ? '0.12em' : '0.2em' }}
                      value={regSafePin}
                      onChange={(e) => setRegSafePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                  <div className="field" style={{ gap: 6 }}>
                    <label htmlFor="reg-duress-pin" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Silent Duress PIN
                    </label>
                    <input
                      id="reg-duress-pin"
                      type={showRegPins ? 'text' : 'password'}
                      inputMode="numeric"
                      className="input tabular"
                      autoComplete="new-password"
                      maxLength={6}
                      placeholder="4–6 digits"
                      style={{ height: 44, borderRadius: 11, padding: '0 14px', fontSize: 15, letterSpacing: showRegPins ? '0.12em' : '0.2em' }}
                      value={regDuressPin}
                      onChange={(e) => setRegDuressPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '11px 12px',
                    borderRadius: 12,
                    background: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                  }}
                >
                  <ShieldAlert size={18} style={{ color: '#059669', flexShrink: 0, marginTop: 1 }} />
                  <div style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--ink-secondary)' }}>
                    <strong style={{ display: 'block', color: 'var(--ink-primary)', marginBottom: 2 }}>
                      Keep your Safe PIN very safe and private
                    </strong>
                    Never share your Safe PIN with anyone and make sure no one can see your screen when you enter it. Anyone with your Safe PIN can stand down your SOS alerts and reset your password.
                  </div>
                </div>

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

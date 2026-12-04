import { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { apiRequest, setStoredToken, type User } from '../api';
import { BooLogo } from './BooLogo';
import { Dropdown } from './Dropdown';

export interface AuthViewProps {
  onAuthenticated: (user: User) => void;
  initialMode?: 'login' | 'register';
  onBackToWelcome?: () => void;
}

const ROLE_OPTIONS = [
  { value: 'provider', label: 'Creator / Provider' },
  { value: 'client', label: 'Member' },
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
  const [regStep, setRegStep] = useState<1 | 2>(1);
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

  const [email, setEmail] = useState('amara@aegisng.demo');
  const [password, setPassword] = useState('SafetyFirst2026!');

  const [regRole, setRegRole] = useState<'provider' | 'client'>('provider');
  const [regSex, setRegSex] = useState<'female' | 'male'>('female');
  const [regAlias, setRegAlias] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('+23480');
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
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        auth: false,
        body: { email: loginEmail, password: loginPassword },
      });
      setStoredToken(res.token);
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
    if (!regDob) {
      setError('Please select your date of birth.');
      return;
    }
    setRegStep(2);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regStep === 1) {
      handleNextStep();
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
          phone: regPhone,
          password: regPassword,
          role: regRole,
          sex: regSex,
          displayAlias: regAlias.trim(),
          city: regCity,
          preciseLocation,
          dob: regDob,
          safePin: regSafePin,
          duressPin: regDuressPin,
        },
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="auth-page boo-auth-page"
      style={{
        position: 'relative',
        justifyContent: onBackToWelcome ? 'flex-start' : 'center',
        paddingTop: 'calc(var(--safe-top, 0px) + 20px)',
        paddingBottom: 'calc(var(--safe-bottom, 0px) + 32px)',
      }}
    >
      <style>{`
        @keyframes booAuthEnter {
          0% {
            opacity: 0;
            transform: translate3d(0, 14px, 0) scale(0.985);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes booAuthStepIn {
          0% {
            opacity: 0;
            transform: translate3d(0, 8px, 0);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        .boo-auth-page::before {
          content: '';
          position: absolute;
          inset: 0 0 auto 0;
          height: 280px;
          background: radial-gradient(520px 220px at 50% 0%, rgba(16, 185, 129, 0.10), transparent 72%);
          pointer-events: none;
          z-index: 0;
        }
        .boo-auth-enter {
          position: relative;
          z-index: 1;
          animation: booAuthEnter 420ms cubic-bezier(0.22, 1.12, 0.36, 1) both;
          will-change: transform, opacity;
        }
        .boo-auth-step {
          animation: booAuthStepIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
          will-change: transform, opacity;
        }
        .boo-auth-back {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 34px;
          padding: 0 13px 0 10px;
          border-radius: 999px;
          border: 1px solid var(--border-hairline);
          background: var(--bg-subtle);
          color: var(--ink-secondary);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: transform 160ms ease, border-color 160ms ease, color 160ms ease, background 160ms ease;
        }
        .boo-auth-back:hover {
          color: var(--ink-primary);
          border-color: var(--border-strong);
          background: var(--bg-hover);
          transform: translate3d(-2px, 0, 0);
        }
        .boo-auth-card {
          background: var(--bg-canvas);
          border: 1px solid var(--border-hairline);
          border-radius: 20px;
          padding: 22px 20px;
          box-shadow: 0 10px 32px rgba(17, 19, 23, 0.06);
        }
        [data-theme='dark'] .boo-auth-card {
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
        }
        .boo-auth-cta {
          background: linear-gradient(135deg, #10B981 0%, #0E7C5F 100%);
          color: #FFFFFF;
          box-shadow: 0 6px 18px rgba(16, 185, 129, 0.24);
          transition: transform 140ms ease, filter 140ms ease, box-shadow 140ms ease;
        }
        .boo-auth-cta:hover:not(:disabled) {
          filter: brightness(1.03);
          box-shadow: 0 8px 22px rgba(16, 185, 129, 0.32);
          transform: translate3d(0, -1px, 0);
        }
        .boo-auth-cta:active:not(:disabled) {
          transform: translate3d(0, 0, 0) scale(0.99);
        }
        @media (prefers-reduced-motion: reduce) {
          .boo-auth-enter,
          .boo-auth-step {
            animation: none !important;
          }
          .boo-auth-back,
          .boo-auth-cta {
            transition: none !important;
          }
        }
      `}</style>

      <div className="auth-inner boo-auth-enter" style={{ maxWidth: 420, margin: '0 auto', paddingTop: 'var(--safe-top, 0px)' }}>
        {/* Aligned Top Bar: Back Button + Centered BooLogo */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '40px 1fr 40px',
            alignItems: 'center',
            marginBottom: 18,
          }}
        >
          {onBackToWelcome ? (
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
            <BooLogo height={34} animated />
          </div>
          <div />
        </div>

        {/* Crisp Heading */}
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
              <div
                style={{
                  height: 4,
                  borderRadius: 999,
                  background: '#10B981',
                  transition: 'background 200ms ease',
                }}
              />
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

        <div className="boo-auth-card">
          {/* Clean Segmented Mode Switcher */}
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
                gap: 10,
                margin: '10px 0 2px',
              }}
            >
              <div style={{ flex: 1, height: 1, background: 'var(--border-hairline)' }} />
              <span className="muted" style={{ fontSize: 11.5 }}>Demo accounts</span>
              <div style={{ flex: 1, height: 1, background: 'var(--border-hairline)' }} />
            </div>

            <div className="grid-2" style={{ gap: 8 }}>
              <button
                id="btn-demo-amara"
                type="button"
                className="btn btn-secondary"
                style={{ height: 38, borderRadius: 10, fontSize: 13 }}
                disabled={loading}
                onClick={() => handleLogin('amara@aegisng.demo', 'SafetyFirst2026!')}
              >
                Amara
              </button>
              <button
                id="btn-demo-tunde"
                type="button"
                className="btn btn-secondary"
                style={{ height: 38, borderRadius: 10, fontSize: 13 }}
                disabled={loading}
                onClick={() => handleLogin('tunde@aegisng.demo', 'SafetyFirst2026!')}
              >
                Tunde
              </button>
            </div>
          </form>
        ) : (
          <form
            key={`register-${regStep}`}
            className="form-stack boo-auth-step"
            style={{ gap: 15 }}
            onSubmit={handleRegister}
            autoComplete="off"
          >
            {regStep === 1 ? (
              <>
                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-alias" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Display name
                  </label>
                  <input
                    id="reg-alias"
                    className="input"
                    placeholder="How others see you"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={regAlias}
                    onChange={(e) => setRegAlias(e.target.value)}
                    required
                  />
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
            ) : (
              <>
                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-email" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Email
                  </label>
                  <input
                    id="reg-email"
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
                    Phone number
                  </label>
                  <input
                    id="reg-phone"
                    className="input"
                    placeholder="+2348031234567"
                    style={{ height: 46, borderRadius: 11, padding: '0 14px', fontSize: 15 }}
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    required
                  />
                </div>

                <div className="field" style={{ gap: 6 }}>
                  <label htmlFor="reg-password" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    Password
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="reg-password"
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
          </form>
        )}
        </div>
      </div>
    </div>
  );
}

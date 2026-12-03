import { useState } from 'react';
import { apiRequest, setStoredToken, type User } from '../api';
import { Dropdown } from './Dropdown';

interface AuthViewProps {
  onAuthenticated: (user: User) => void;
}

const ROLE_OPTIONS = [
  { value: 'provider', label: 'Service Provider' },
  { value: 'client', label: 'Member' },
];

const CITY_OPTIONS = [
  { value: 'Lagos', label: 'Lagos' },
  { value: 'Abuja', label: 'Abuja' },
  { value: 'Port Harcourt', label: 'Port Harcourt' },
  { value: 'Ibadan', label: 'Ibadan' },
];

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState('amara@aegisng.demo');
  const [password, setPassword] = useState('SafetyFirst2026!');

  const [regRole, setRegRole] = useState<'provider' | 'client'>('provider');
  const [regAlias, setRegAlias] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('+23480');
  const [regCity, setRegCity] = useState('Lagos');
  const [regDob, setRegDob] = useState('1996-05-15');
  const [regPassword, setRegPassword] = useState('');
  const [regSafePin, setRegSafePin] = useState('2468');
  const [regDuressPin, setRegDuressPin] = useState('9110');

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

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        auth: false,
        body: {
          email: regEmail,
          phone: regPhone,
          password: regPassword,
          role: regRole,
          displayAlias: regAlias,
          city: regCity,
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
    <div className="auth-page">
      <div className="auth-inner">
        <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.03em' }}>Aegis</div>
          <h1 style={{ fontSize: 22, fontWeight: 600, marginTop: 18 }}>
            {mode === 'login' ? 'Sign in to your account' : 'Create an account'}
          </h1>
        </div>

        {error && (
          <div style={{ color: 'var(--sos-crimson)', fontSize: 13.5, marginBottom: 14 }}>
            {error}
          </div>
        )}

        {mode === 'login' ? (
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              handleLogin();
            }}
          >
            <div className="field">
              <label htmlFor="login-email">Email</label>
              <input id="login-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="login-password">Password</label>
              <input id="login-password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <button id="btn-login-submit" className="btn btn-primary btn-block" style={{ marginTop: 4 }} type="submit" disabled={loading}>
              {loading ? 'Signing in…' : 'Continue'}
            </button>

            <div className="muted" style={{ fontSize: 13, marginTop: 16, textAlign: 'center' }}>
              Don&apos;t have an account?{' '}
              <button
                id="tab-register"
                type="button"
                className="link-inline"
                onClick={() => { setMode('register'); setError(null); }}
              >
                Sign up
              </button>
            </div>

            <div className="divider" style={{ margin: '18px 0 12px' }} />

            <div className="muted" style={{ fontSize: 12.5, textAlign: 'center' }}>
              Quick demo:{' '}
              <button
                id="btn-demo-amara"
                type="button"
                className="link-inline"
                style={{ fontWeight: 500 }}
                disabled={loading}
                onClick={() => handleLogin('amara@aegisng.demo', 'SafetyFirst2026!')}
              >
                Amara
              </button>
              {' · '}
              <button
                id="btn-demo-tunde"
                type="button"
                className="link-inline"
                style={{ fontWeight: 500 }}
                disabled={loading}
                onClick={() => handleLogin('tunde@aegisng.demo', 'SafetyFirst2026!')}
              >
                Tunde
              </button>
            </div>
          </form>
        ) : (
          <form className="form-stack" onSubmit={handleRegister} autoComplete="off">
            <div className="field">
              <label htmlFor="reg-alias">Display name</label>
              <input id="reg-alias" className="input" placeholder="How others see you" value={regAlias} onChange={(e) => setRegAlias(e.target.value)} required />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Account type</label>
                <Dropdown
                  id="dd-reg-role"
                  value={regRole}
                  options={ROLE_OPTIONS}
                  onChange={(v) => setRegRole(v as 'provider' | 'client')}
                />
              </div>
              <div className="field">
                <label>City</label>
                <Dropdown
                  id="dd-reg-city"
                  value={regCity}
                  options={CITY_OPTIONS}
                  onChange={setRegCity}
                  alignRight
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="reg-email">Email</label>
              <input id="reg-email" className="input" type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required />
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="reg-phone">Phone</label>
                <input id="reg-phone" className="input" placeholder="+2348031234567" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="reg-dob">Date of birth (18+)</label>
                <input id="reg-dob" className="input" type="date" value={regDob} onChange={(e) => setRegDob(e.target.value)} required />
              </div>
            </div>
            <div className="field">
              <label htmlFor="reg-password">Password</label>
              <input id="reg-password" className="input" type="password" minLength={8} placeholder="At least 8 characters" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required />
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="reg-safe-pin">Safe PIN</label>
                <input id="reg-safe-pin" className="input tabular" autoComplete="off" maxLength={6} value={regSafePin} onChange={(e) => setRegSafePin(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="reg-duress-pin">Duress PIN</label>
                <input id="reg-duress-pin" className="input tabular" autoComplete="off" maxLength={6} value={regDuressPin} onChange={(e) => setRegDuressPin(e.target.value)} required />
              </div>
            </div>
            <button id="btn-register-submit" className="btn btn-primary btn-block" style={{ marginTop: 4 }} type="submit" disabled={loading}>
              {loading ? 'Creating account…' : 'Create account'}
            </button>

            <div className="muted" style={{ fontSize: 13, marginTop: 14, textAlign: 'center' }}>
              Already have an account?{' '}
              <button
                id="tab-login"
                type="button"
                className="link-inline"
                onClick={() => { setMode('login'); setError(null); }}
              >
                Sign in
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

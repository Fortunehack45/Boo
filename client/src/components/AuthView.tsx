import { useState } from 'react';
import { ShieldCheck, Lock, UserCheck } from 'lucide-react';
import { apiRequest, setStoredToken, type User } from '../api';
import { Dropdown } from './Dropdown';

interface AuthViewProps {
  onAuthenticated: (user: User) => void;
}

const ROLE_OPTIONS = [
  { value: 'provider', label: 'Service Provider', sublabel: 'Independent verified host' },
  { value: 'client', label: 'Verified Client', sublabel: 'Verified 18+ member' },
];

const CITY_OPTIONS = [
  { value: 'Lagos', label: 'Lagos' },
  { value: 'Abuja', label: 'Abuja FCT' },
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
    <div className="app-shell">
      <main className="main-content">
        <div className="section-pad" style={{ paddingTop: 28, gap: 18 }}>
          <div className="brand-lockup">
            <div className="brand-mark">
              <ShieldCheck size={18} />
            </div>
            <div>
              <div className="brand-name" style={{ fontSize: 17 }}>AegisNG</div>
              <div className="brand-sub">Safety-First Community · Nigeria</div>
            </div>
          </div>

          <div>
            <h1 className="page-title" style={{ fontSize: 24 }}>
              Verified connections, built around personal safety.
            </h1>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>
              18+ consenting adults only. Pseudonymous verified profiles, live GPS check-ins, and instant SOS alerts.
            </p>
          </div>

          {error && (
            <div className="card-sos" style={{ color: 'var(--sos-crimson-dark)', fontSize: 13.5, fontWeight: 500 }}>
              {error}
            </div>
          )}

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="underline-tabs static-tabs">
              <button
                id="tab-login"
                type="button"
                className={`underline-tab ${mode === 'login' ? 'active' : ''}`}
                onClick={() => { setMode('login'); setError(null); }}
              >
                Sign In
              </button>
              <button
                id="tab-register"
                type="button"
                className={`underline-tab ${mode === 'register' ? 'active' : ''}`}
                onClick={() => { setMode('register'); setError(null); }}
              >
                Create Account (18+)
              </button>
            </div>

            <div style={{ padding: 18 }}>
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
                  <button id="btn-login-submit" className="btn btn-primary btn-block" type="submit" disabled={loading}>
                    <Lock size={15} /> {loading ? 'Signing in…' : 'Sign In'}
                  </button>

                  <div className="divider" />
                  <div className="section-heading" style={{ marginBottom: 4 }}>Demo Accounts</div>
                  <div className="form-stack" style={{ gap: 8 }}>
                    <button
                      id="btn-demo-amara"
                      type="button"
                      className="btn btn-secondary btn-sm btn-block"
                      disabled={loading}
                      onClick={() => handleLogin('amara@aegisng.demo', 'SafetyFirst2026!')}
                    >
                      <UserCheck size={14} /> Amara V. (@amara_vi · Lagos)
                    </button>
                    <button
                      id="btn-demo-tunde"
                      type="button"
                      className="btn btn-secondary btn-sm btn-block"
                      disabled={loading}
                      onClick={() => handleLogin('tunde@aegisng.demo', 'SafetyFirst2026!')}
                    >
                      <UserCheck size={14} /> Tunde K. (@tunde_ikoyi · Lagos)
                    </button>
                  </div>
                </form>
              ) : (
                <form className="form-stack" onSubmit={handleRegister} autoComplete="off">
                  <div className="grid-2">
                    <div className="field">
                      <label>Account Role</label>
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
                    <label htmlFor="reg-alias">Public Display Name (never your legal name)</label>
                    <input id="reg-alias" className="input" placeholder="e.g. Adaora M." value={regAlias} onChange={(e) => setRegAlias(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-email">Email</label>
                    <input id="reg-email" className="input" type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="reg-phone">Nigerian Phone</label>
                      <input id="reg-phone" className="input" placeholder="+2348031234567" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} required />
                    </div>
                    <div className="field">
                      <label htmlFor="reg-dob">Date of Birth (18+)</label>
                      <input id="reg-dob" className="input" type="date" value={regDob} onChange={(e) => setRegDob(e.target.value)} required />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-password">Password (min 8 chars)</label>
                    <input id="reg-password" className="input" type="password" minLength={8} value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="reg-safe-pin">Safe Check-Out PIN</label>
                      <input id="reg-safe-pin" className="input mono" autoComplete="off" maxLength={6} value={regSafePin} onChange={(e) => setRegSafePin(e.target.value)} required />
                    </div>
                    <div className="field">
                      <label htmlFor="reg-duress-pin">Silent Duress PIN</label>
                      <input id="reg-duress-pin" className="input mono" autoComplete="off" maxLength={6} value={regDuressPin} onChange={(e) => setRegDuressPin(e.target.value)} required />
                    </div>
                  </div>
                  <button id="btn-register-submit" className="btn btn-primary btn-block" type="submit" disabled={loading}>
                    {loading ? 'Creating account…' : 'Create Verified Account'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

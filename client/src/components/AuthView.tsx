import { useState } from 'react';
import { ShieldCheck, Lock, UserCheck } from 'lucide-react';
import { apiRequest, setStoredToken, type User } from '../api';

interface AuthViewProps {
  onAuthenticated: (user: User) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login state
  const [email, setEmail] = useState('amara@aegisng.demo');
  const [password, setPassword] = useState('SafetyFirst2026!');

  // Register state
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
      <main className="main-content" style={{ paddingTop: 28 }}>
        <div className="brand-lockup" style={{ marginBottom: 4 }}>
          <div className="brand-mark">
            <ShieldCheck size={20} />
          </div>
          <div>
            <div className="brand-name" style={{ fontSize: 19 }}>AegisNG</div>
            <div className="brand-sub">Safety-First Adult Services Protection · Nigeria</div>
          </div>
        </div>

        <h1 className="page-title">Consent, verification, and real-time personal safety.</h1>
        <p className="muted" style={{ margin: '-6px 0 4px', fontSize: 14 }}>
          Built for consenting adults (18+). Verified pseudonymous profiles, live GPS check-ins, and instant SOS alerts to trusted contacts.
        </p>

        {error && <div className="toast toast-error">{error}</div>}

        <div className="card">
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <button
              id="tab-login"
              type="button"
              className={`btn btn-sm ${mode === 'login' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => { setMode('login'); setError(null); }}
            >
              Sign In
            </button>
            <button
              id="tab-register"
              type="button"
              className={`btn btn-sm ${mode === 'register' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => { setMode('register'); setError(null); }}
            >
              Create Account (18+)
            </button>
          </div>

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
              <div className="section-heading" style={{ marginBottom: 4 }}>Quick Demo Accounts</div>
              <div className="form-stack" style={{ gap: 8 }}>
                <button
                  id="btn-demo-amara"
                  type="button"
                  className="btn btn-secondary btn-sm btn-block"
                  disabled={loading}
                  onClick={() => handleLogin('amara@aegisng.demo', 'SafetyFirst2026!')}
                >
                  <UserCheck size={14} /> Amara V. (Verified Provider · Lagos)
                </button>
                <button
                  id="btn-demo-tunde"
                  type="button"
                  className="btn btn-secondary btn-sm btn-block"
                  disabled={loading}
                  onClick={() => handleLogin('tunde@aegisng.demo', 'SafetyFirst2026!')}
                >
                  <UserCheck size={14} /> Tunde K. (Verified Client · Lagos)
                </button>
              </div>
            </form>
          ) : (
            <form className="form-stack" onSubmit={handleRegister}>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="reg-role">Account Role</label>
                  <select id="reg-role" className="select" value={regRole} onChange={(e) => setRegRole(e.target.value as 'provider' | 'client')}>
                    <option value="provider">Service Provider</option>
                    <option value="client">Verified Client</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="reg-city">City</label>
                  <select id="reg-city" className="select" value={regCity} onChange={(e) => setRegCity(e.target.value)}>
                    <option value="Lagos">Lagos</option>
                    <option value="Abuja">Abuja</option>
                    <option value="Port Harcourt">Port Harcourt</option>
                    <option value="Ibadan">Ibadan</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="reg-alias">Public Display Alias (never your legal name)</label>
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
                  <input id="reg-safe-pin" className="input mono" maxLength={6} value={regSafePin} onChange={(e) => setRegSafePin(e.target.value)} required />
                </div>
                <div className="field">
                  <label htmlFor="reg-duress-pin">Silent Duress PIN</label>
                  <input id="reg-duress-pin" className="input mono" maxLength={6} value={regDuressPin} onChange={(e) => setRegDuressPin(e.target.value)} required />
                </div>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                Entering your Silent Duress PIN during checkout displays a normal screen while silently dispatching an urgent SOS alert to your trusted contacts.
              </p>
              <button id="btn-register-submit" className="btn btn-primary btn-block" type="submit" disabled={loading}>
                {loading ? 'Creating account…' : 'Create Verified Account'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

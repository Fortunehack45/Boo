import { useEffect, useState } from 'react';
import { Check, ExternalLink, ShieldCheck, X } from 'lucide-react';
import { apiRequest, type User } from '../api';
import { BooLogo } from './BooLogo';

interface OAuthClientMeta {
  client_id: string;
  name: string;
  description: string;
  website_url: string;
  scopes: string;
  owner_alias: string;
  owner_username: string;
}

const SCOPE_LABELS: Record<string, string> = {
  'profile:read': 'Read your Boo profile (username, display name, bio, verification status)',
  'posts:read': 'Read public posts and replies',
  'posts:write': 'Create posts and replies on your behalf',
};

export function OAuthAuthorizeView({
  user,
  onRequireLogin,
}: {
  user: User | null;
  onRequireLogin: () => void;
}) {
  const params = new URLSearchParams(window.location.search);
  const clientId = params.get('client_id') || '';
  const redirectUri = params.get('redirect_uri') || '';
  const scope = params.get('scope') || 'profile:read';
  const state = params.get('state') || '';
  const codeChallenge = params.get('code_challenge') || '';
  const codeChallengeMethod = (params.get('code_challenge_method') || '') as '' | 'S256' | 'plain';

  const [clientMeta, setClientMeta] = useState<OAuthClientMeta | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(false);

  useEffect(() => {
    if (!clientId || !redirectUri) {
      setError('Missing client_id or redirect_uri in OAuth request.');
      setLoading(false);
      return;
    }
    apiRequest<OAuthClientMeta>(
      `/api/oauth/client/${encodeURIComponent(clientId)}?redirect_uri=${encodeURIComponent(redirectUri)}`
    )
      .then((res) => {
        setClientMeta(res);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load OAuth application.');
        setLoading(false);
      });
  }, [clientId, redirectUri]);

  const requestedScopes = scope.split(/[\s,]+/).filter(Boolean);

  const isSafeOAuthRedirect = (rawUrl: string): boolean => {
    try {
      const u = new URL(String(rawUrl || '').trim());
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  };

  const handleApprove = async () => {
    setApproving(true);
    setError('');
    try {
      const res = await apiRequest<{ redirectUrl: string }>('/api/oauth/approve', {
        method: 'POST',
        body: {
          client_id: clientId,
          redirect_uri: redirectUri,
          scope,
          state,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
        },
      });
      if (!isSafeOAuthRedirect(res.redirectUrl)) {
        throw new Error('Blocked unsafe OAuth redirect URL returned by server.');
      }
      window.location.href = res.redirectUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization failed.');
      setApproving(false);
    }
  };

  const handleCancel = () => {
    if (!redirectUri || !isSafeOAuthRedirect(redirectUri)) {
      window.location.href = '/';
      return;
    }
    try {
      const u = new URL(redirectUri);
      u.searchParams.set('error', 'access_denied');
      if (state) u.searchParams.set('state', state);
      window.location.href = u.toString();
    } catch {
      window.location.href = '/';
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--bg-canvas)',
        color: 'var(--ink-primary)',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-hairline)',
          borderRadius: 18,
          padding: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <BooLogo height={24} />
          <span style={{ fontWeight: 800, fontSize: 17 }}>Sign in with Boo</span>
        </div>

        {loading ? (
          <div className="muted" style={{ fontSize: 14, padding: '18px 0' }}>
            Verifying application…
          </div>
        ) : error ? (
          <div style={{ fontSize: 14, color: '#D92D20', lineHeight: 1.5 }}>{error}</div>
        ) : clientMeta ? (
          <>
            <h2 style={{ fontSize: 19, fontWeight: 800, margin: '0 0 6px' }}>{clientMeta.name}</h2>
            <div className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
              By @{clientMeta.owner_username}
              {clientMeta.website_url && (
                <>
                  {' · '}
                  <a
                    href={clientMeta.website_url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--safe-emerald)', inlineSize: 'auto' }}
                  >
                    {clientMeta.website_url} <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                  </a>
                </>
              )}
            </div>
            {clientMeta.description && (
              <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', margin: '0 0 16px', lineHeight: 1.45 }}>
                {clientMeta.description}
              </p>
            )}

            <div
              style={{
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 12,
                padding: 14,
                marginBottom: 18,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', color: 'var(--ink-muted)', marginBottom: 8 }}>
                This app will be able to
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {requestedScopes.map((sc) => (
                  <div key={sc} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13.5 }}>
                    <Check size={15} style={{ color: 'var(--safe-emerald)', marginTop: 2, flexShrink: 0 }} />
                    <span>{SCOPE_LABELS[sc] || sc}</span>
                  </div>
                ))}
              </div>
            </div>

            {user ? (
              <>
                <div className="muted" style={{ fontSize: 12.5, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldCheck size={14} style={{ color: 'var(--safe-emerald)' }} />
                  Signed in as <strong style={{ color: 'var(--ink-primary)' }}>{user.display_alias}</strong> (@{user.username})
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, height: 42, borderRadius: 10 }}
                    onClick={handleCancel}
                    disabled={approving}
                  >
                    <X size={15} /> Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, height: 42, borderRadius: 10 }}
                    onClick={() => void handleApprove()}
                    disabled={approving}
                  >
                    {approving ? 'Authorizing…' : 'Authorize'}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', height: 44, borderRadius: 10 }}
                onClick={onRequireLogin}
              >
                Sign in to Boo to Continue
              </button>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

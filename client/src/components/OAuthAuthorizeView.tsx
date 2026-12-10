import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, ExternalLink, Lock, ShieldCheck, X } from 'lucide-react';
import { apiRequest, type User } from '../api';
import { Avatar } from './Avatar';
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

const SCOPE_LABELS: Record<string, { title: string; desc: string }> = {
  'profile:read': {
    title: 'Read your Boo profile',
    desc: 'Username, display name, avatar, bio, and verification status',
  },
  'posts:read': {
    title: 'Read public posts & replies',
    desc: 'View public posts, threads, and search results',
  },
  'posts:write': {
    title: 'Publish posts & replies',
    desc: 'Create posts and comments on your behalf',
  },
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

  const appInitial = (clientMeta?.name || 'B').trim().charAt(0).toUpperCase();
  const redirectHost = (() => {
    try {
      return new URL(redirectUri).host;
    } catch {
      return redirectUri;
    }
  })();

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
          borderRadius: 22,
          padding: 26,
          boxShadow: '0 20px 50px rgba(15, 20, 25, 0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BooLogo height={22} />
            <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink-muted)' }}>Continue with Boo</span>
          </div>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11.5,
              fontWeight: 600,
              color: 'var(--safe-emerald)',
              background: 'rgba(16, 185, 129, 0.10)',
              padding: '4px 10px',
              borderRadius: 999,
            }}
          >
            <Lock size={11} /> OAuth 2.0
          </span>
        </div>

        {loading ? (
          <div className="muted" style={{ fontSize: 14, padding: '28px 0', textAlign: 'center' }}>
            Verifying application…
          </div>
        ) : error ? (
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 14,
              background: 'rgba(217, 45, 32, 0.08)',
              border: '1px solid rgba(217, 45, 32, 0.22)',
              fontSize: 13.5,
              color: '#D92D20',
              lineHeight: 1.5,
            }}
          >
            {error}
          </div>
        ) : clientMeta ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 14,
                  background: 'var(--safe-emerald)',
                  color: '#FFFFFF',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 20,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                {appInitial}
              </div>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0, letterSpacing: '-0.015em' }}>
                  {clientMeta.name}
                </h2>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>
                  By @{clientMeta.owner_username}
                  {clientMeta.website_url && (
                    <>
                      {' · '}
                      <a
                        href={clientMeta.website_url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--safe-emerald)', inlineSize: 'auto', textDecoration: 'none', fontWeight: 600 }}
                      >
                        {clientMeta.website_url.replace(/^https?:\/\//, '')}{' '}
                        <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>

            {clientMeta.description && (
              <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', margin: '0 0 16px', lineHeight: 1.5 }}>
                {clientMeta.description}
              </p>
            )}

            <div
              style={{
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 14,
                padding: 15,
                marginBottom: 16,
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                  color: 'var(--ink-muted)',
                  marginBottom: 10,
                }}
              >
                Permissions requested
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {requestedScopes.map((sc) => {
                  const meta = SCOPE_LABELS[sc];
                  return (
                    <div key={sc} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 999,
                          background: 'rgba(16, 185, 129, 0.12)',
                          color: 'var(--safe-emerald)',
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                          marginTop: 1,
                        }}
                      >
                        <Check size={12} strokeWidth={2.6} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-primary)' }}>
                          {meta ? meta.title : sc}
                        </div>
                        {meta && (
                          <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 1, lineHeight: 1.4 }}>
                            {meta.desc}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {user ? (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-hairline)',
                    marginBottom: 16,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <Avatar name={user.display_alias} avatarUrl={user.avatar_url} size={34} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user.display_alias}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>@{user.username}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--safe-emerald)',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: '4px 6px',
                      flexShrink: 0,
                    }}
                  >
                    <ArrowLeftRight size={12} /> Switch
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, height: 44, borderRadius: 999, fontWeight: 600 }}
                    onClick={handleCancel}
                    disabled={approving}
                  >
                    <X size={15} /> Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-safe"
                    style={{ flex: 1.5, height: 44, borderRadius: 999, fontWeight: 700 }}
                    onClick={() => void handleApprove()}
                    disabled={approving}
                  >
                    {approving ? 'Authorizing…' : `Continue as @${user.username}`}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-safe"
                style={{ width: '100%', height: 46, borderRadius: 999, fontWeight: 700, fontSize: 15 }}
                onClick={onRequireLogin}
              >
                Sign in to Continue with Boo
              </button>
            )}

            <div
              className="muted"
              style={{
                marginTop: 14,
                fontSize: 11.5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                textAlign: 'center',
              }}
            >
              <ShieldCheck size={13} style={{ color: 'var(--safe-emerald)', flexShrink: 0 }} />
              <span>Redirects to <strong>{redirectHost}</strong></span>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

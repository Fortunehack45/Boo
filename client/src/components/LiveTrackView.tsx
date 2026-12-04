import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, MapPin, Radio } from 'lucide-react';
import { VerifiedBadge } from './VerifiedBadge';
import { apiRequest, type LocationPing } from '../api';

interface TrackResponse {
  appointment: {
    id: string;
    area: string;
    venue_note: string;
    scheduled_start: string;
    duration_minutes: number;
    checkin_interval_minutes: number;
    status: string;
    checked_in_at: string | null;
    last_safe_ping_at: string | null;
    next_checkin_due_at: string | null;
    checked_out_at: string | null;
    provider_alias: string;
    provider_kyc: string;
    client_alias: string;
    client_kyc: string;
  };
  pings: LocationPing[];
  activeSos: {
    id: string;
    trigger_type: string;
    status: string;
    lat: number | null;
    lng: number | null;
    message: string;
    triggered_at: string;
  } | null;
}

export function LiveTrackView({ shareToken, onBack }: { shareToken: string; onBack: () => void }) {
  const [data, setData] = useState<TrackResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('');

  const load = async () => {
    try {
      const res = await apiRequest<TrackResponse>(`/api/track/${shareToken}`, { auth: false });
      setData(res);
      setError(null);
      setLastRefreshed(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live safety link.');
    }
  };

  useEffect(() => {
    load();
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, [shareToken]);

  const latest = data?.pings?.[0] ?? null;

  const renderTrail = (pings: LocationPing[]) => {
    if (pings.length === 0) return null;
    const ordered = [...pings].reverse();
    const lats = ordered.map((p) => p.lat);
    const lngs = ordered.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max(0.002, (maxLat - minLat) * 0.25);
    const padLng = Math.max(0.002, (maxLng - minLng) * 0.25);

    const toXY = (p: LocationPing) => {
      const x = 24 + ((p.lng - (minLng - padLng)) / (maxLng - minLng + 2 * padLng)) * 272;
      const y = 126 - ((p.lat - (minLat - padLat)) / (maxLat - minLat + 2 * padLat)) * 102;
      return { x, y };
    };

    const pts = ordered.map(toXY);
    const polyline = pts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const current = pts[pts.length - 1];

    return (
      <svg className="gps-svg" viewBox="0 0 320 150" role="img" aria-label="Live GPS breadcrumb trail">
        <line x1="16" y1="75" x2="304" y2="75" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
        <line x1="160" y1="12" x2="160" y2="138" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
        {pts.length > 1 && (
          <polyline fill="none" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={polyline} />
        )}
        {pts.slice(0, -1).map((pt, i) => (
          <circle key={i} cx={pt.x} cy={pt.y} r="3" fill="rgba(52,211,153,0.55)" />
        ))}
        <circle cx={current.x} cy={current.y} r="11" fill={data?.activeSos ? 'rgba(217,45,32,0.35)' : 'rgba(52,211,153,0.28)'} />
        <circle cx={current.x} cy={current.y} r="5.5" fill={data?.activeSos ? '#EF4444' : '#10B981'} stroke="#FFFFFF" strokeWidth="2" />
      </svg>
    );
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="header-left">
          <button id="btn-track-back" type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 4 }} onClick={onBack}>
            <ArrowLeft size={16} /> Back
          </button>
        </div>
        <div className="header-center">
          <span style={{ fontWeight: 600, fontSize: 15, whiteSpace: 'nowrap' }}>Live Safety</span>
        </div>
        <div className="header-right">
          <span className="badge badge-safe tabular">
            <Radio size={11} /> {lastRefreshed || 'Syncing'}
          </span>
        </div>
      </header>

      <main className="main-content">
        <div className="section-pad">
          {error && (
            <div className="card-sos" style={{ color: 'var(--sos-crimson-dark)', fontSize: 13.5 }}>
              {error}
            </div>
          )}

          {data?.activeSos && (
            <div className="card-sos">
              <div className="row" style={{ color: 'var(--sos-crimson-dark)', fontWeight: 700, marginBottom: 6 }}>
                <AlertTriangle size={18} /> SOS ACTIVE ({data.activeSos.trigger_type.replace('_', ' ')})
              </div>
              <p style={{ margin: '0 0 8px', fontSize: 13.5, color: '#7A271A', wordBreak: 'break-word' }}>
                {data.activeSos.message}
              </p>
              <div className="tabular" style={{ fontSize: 12, color: '#7A271A' }}>
                Triggered {new Date(data.activeSos.triggered_at).toLocaleString()}
              </div>
            </div>
          )}

          {data && (
            <>
              <div className="card">
                <div className="row-between" style={{ alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <h1 style={{ fontSize: 18, fontWeight: 600 }}>{data.appointment.area}</h1>
                    {data.appointment.venue_note && (
                      <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
                        {data.appointment.venue_note}
                      </div>
                    )}
                  </div>
                  <span
                    className={`badge ${
                      data.appointment.status === 'SOS_ACTIVE' || data.appointment.status === 'OVERDUE'
                        ? 'badge-sos'
                        : data.appointment.status === 'COMPLETED'
                          ? 'badge-neutral'
                          : 'badge-safe'
                    }`}
                  >
                    {data.appointment.status.replace('_', ' ')}
                  </span>
                </div>

                <div className="grid-2" style={{ marginTop: 14 }}>
                  <div className="card-subtle" style={{ padding: 12 }}>
                    <div className="muted" style={{ fontSize: 11.5 }}>Checked-in member</div>
                    <div className="row" style={{ gap: 5, marginTop: 4 }}>
                      <strong style={{ fontSize: 14 }}>{data.appointment.provider_alias}</strong>
                      {data.appointment.provider_kyc === 'VERIFIED' && <VerifiedBadge size={13} />}
                    </div>
                  </div>
                  <div className="card-subtle" style={{ padding: 12 }}>
                    <div className="muted" style={{ fontSize: 11.5 }}>Counterparty</div>
                    <div className="row" style={{ gap: 5, marginTop: 4 }}>
                      <strong style={{ fontSize: 14 }}>{data.appointment.client_alias}</strong>
                      {data.appointment.client_kyc === 'VERIFIED' && <VerifiedBadge size={13} />}
                    </div>
                  </div>
                </div>

                <div className="divider" />

                <div className="row-between" style={{ fontSize: 13 }}>
                  <span className="muted">Last safe ping</span>
                  <span className="tabular" style={{ fontWeight: 500 }}>
                    {data.appointment.last_safe_ping_at ? new Date(data.appointment.last_safe_ping_at).toLocaleTimeString() : '—'}
                  </span>
                </div>
                <div className="row-between" style={{ fontSize: 13, marginTop: 6 }}>
                  <span className="muted">Next check-in due</span>
                  <span className="tabular" style={{ fontWeight: 500 }}>
                    {data.appointment.next_checkin_due_at ? new Date(data.appointment.next_checkin_due_at).toLocaleTimeString() : '—'}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
                  Trusted contact view · refreshes automatically every 5s
                </div>
              </div>

              <div className="gps-map-box">
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <span className="row" style={{ fontSize: 13, fontWeight: 600 }}>
                    <MapPin size={14} color="#34D399" /> Live GPS Trail
                  </span>
                  <span className="tabular" style={{ fontSize: 12, opacity: 0.72 }}>
                    {data.pings.length} {data.pings.length === 1 ? 'ping' : 'pings'}
                  </span>
                </div>
                {latest ? (
                  <>
                    {renderTrail(data.pings)}
                    <div className="row-between" style={{ marginTop: 8, fontSize: 12.5 }}>
                      <span className="tabular">{latest.lat.toFixed(5)}, {latest.lng.toFixed(5)}</span>
                      <a
                        href={`https://maps.google.com/?q=${latest.lat},${latest.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#6EE7B7', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}
                      >
                        Google Maps <ExternalLink size={12} />
                      </a>
                    </div>
                  </>
                ) : (
                  <div style={{ padding: '24px 0', textAlign: 'center', opacity: 0.7, fontSize: 13 }}>
                    Waiting for first GPS ping…
                  </div>
                )}
              </div>

              {data.appointment.status === 'COMPLETED' && (
                <div className="card-safe row">
                  <CheckCircle2 size={18} color="#0E7C5F" />
                  <div style={{ fontSize: 13.5 }}>
                    Safely checked out at {data.appointment.checked_out_at ? new Date(data.appointment.checked_out_at).toLocaleTimeString() : '—'}.
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

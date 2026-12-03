import { CloudSun, MapPin } from 'lucide-react';

export function DiscreetCover({ onExit }: { onExit: () => void }) {
  return (
    <div className="cover-screen">
      <div className="row-between" style={{ marginBottom: 24 }}>
        <div className="row" style={{ fontWeight: 700, fontSize: 17 }}>
          <CloudSun size={22} color="#2563EB" /> Lagos Metro Weather
        </div>
        <button id="btn-exit-cover" className="btn btn-ghost btn-sm" onClick={onExit}>
          Resume
        </button>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ color: '#475467', fontSize: 13, marginBottom: 6 }}>
          <MapPin size={14} /> Victoria Island, Lagos
        </div>
        <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: '-0.03em' }}>29°C</div>
        <div className="muted" style={{ fontSize: 14 }}>Partly Cloudy · Humidity 74% · Light coastal breeze</div>
      </div>

      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 10 }}>Evening Commute Advisory</div>
        <div className="form-stack" style={{ gap: 8, fontSize: 13.5, color: '#475467' }}>
          <div className="row-between"><span>Lekki-Epe Expressway</span><strong>Moderate</strong></div>
          <div className="row-between"><span>Third Mainland Bridge</span><strong>Clear</strong></div>
          <div className="row-between"><span>Falomo / Ikoyi Link</span><strong>Light traffic</strong></div>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { BellRing, MessageSquare, Phone, Plus, Trash2, UserPlus } from 'lucide-react';
import { apiRequest, type NotificationLog, type TrustedContact } from '../api';

interface ContactsPanelProps {
  contacts: TrustedContact[];
  logs: NotificationLog[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ContactsPanel({ contacts, logs, onRefresh, onToast }: ContactsPanelProps) {
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('Trusted Friend');
  const [phone, setPhone] = useState('+23480');
  const [channelSms, setChannelSms] = useState(true);
  const [channelWhatsapp, setChannelWhatsapp] = useState(true);
  const [isPrimary, setIsPrimary] = useState(contacts.length === 0);
  const [busy, setBusy] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/contacts', {
        method: 'POST',
        body: { name, relationship, phone, channelSms, channelWhatsapp, isPrimary },
      });
      setName('');
      setPhone('+23480');
      await onRefresh();
      onToast('Trusted contact added.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add contact.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/contacts/${id}`, { method: 'DELETE' });
      await onRefresh();
      onToast('Contact removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to remove contact.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleTestAlert = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ dispatched: unknown[] }>('/api/contacts/test-alert', { method: 'POST' });
      await onRefresh();
      onToast(`Dispatched ${res.dispatched.length} test SMS/WhatsApp message(s).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Test alert failed.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack" style={{ gap: 16 }}>
      <div className="row-between">
        <div>
          <h1 className="page-title">Trusted Contacts</h1>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: 13.5 }}>
            Notified automatically on Check-In, Missed Ping, or Emergency SOS.
          </p>
        </div>
        <button id="btn-test-alert" className="btn btn-secondary btn-sm" onClick={handleTestAlert} disabled={busy || contacts.length === 0}>
          <BellRing size={14} /> Test Alert
        </button>
      </div>

      <div className="form-stack" style={{ gap: 10 }}>
        {contacts.length === 0 ? (
          <div className="card-subtle" style={{ textAlign: 'center', padding: 20 }}>
            <div style={{ fontWeight: 600 }}>No trusted contacts yet</div>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
              Add at least one trusted friend or family member in Nigeria to activate SOS alerts.
            </p>
          </div>
        ) : (
          contacts.map((c) => (
            <div key={c.id} className="card">
              <div className="row-between">
                <div>
                  <div className="row" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 15 }}>{c.name}</strong>
                    {c.is_primary === 1 && <span className="badge badge-safe">Primary</span>}
                  </div>
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                    {c.relationship} · <span className="mono">{c.phone}</span>
                  </div>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  aria-label={`Remove ${c.name}`}
                  onClick={() => handleDelete(c.id)}
                  disabled={busy}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="row-wrap" style={{ marginTop: 10 }}>
                {c.channel_sms === 1 && <span className="badge badge-neutral"><Phone size={11} /> SMS (Termii)</span>}
                {c.channel_whatsapp === 1 && <span className="badge badge-neutral"><MessageSquare size={11} /> WhatsApp</span>}
              </div>
            </div>
          ))
        )}
      </div>

      {contacts.length < 5 && (
        <div className="card">
          <div className="row" style={{ fontWeight: 700, marginBottom: 12 }}>
            <UserPlus size={16} /> Add Emergency Contact ({contacts.length}/5)
          </div>
          <form className="form-stack" onSubmit={handleAdd}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="contact-name">Full Name</label>
                <input id="contact-name" className="input" placeholder="e.g. Chidinma O." value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="contact-rel">Relationship</label>
                <input id="contact-rel" className="input" value={relationship} onChange={(e) => setRelationship(e.target.value)} required />
              </div>
            </div>
            <div className="field">
              <label htmlFor="contact-phone">Nigerian Phone (+234...)</label>
              <input id="contact-phone" className="input mono" placeholder="+2348023334455" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </div>
            <div className="row-wrap" style={{ gap: 14, fontSize: 13 }}>
              <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={channelSms} onChange={(e) => setChannelSms(e.target.checked)} /> SMS Alert
              </label>
              <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={channelWhatsapp} onChange={(e) => setChannelWhatsapp(e.target.checked)} /> WhatsApp Alert
              </label>
              <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} /> Primary
              </label>
            </div>
            <button id="btn-add-contact" className="btn btn-primary btn-block" type="submit" disabled={busy}>
              <Plus size={15} /> Save Trusted Contact
            </button>
          </form>
        </div>
      )}

      <div>
        <div className="section-heading">SMS & WhatsApp Dispatch Log</div>
        {logs.length === 0 ? (
          <div className="card-subtle muted" style={{ fontSize: 13 }}>
            No alerts dispatched yet. Check in to an appointment or send a test alert to inspect live payloads.
          </div>
        ) : (
          <div className="form-stack" style={{ gap: 8 }}>
            {logs.slice(0, 8).map((log) => (
              <div key={log.id} className="card" style={{ padding: 12 }}>
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    {log.contact_name} <span className="mono muted">{log.contact_phone}</span>
                  </span>
                  <span className={`badge ${log.channel === 'WHATSAPP' ? 'badge-safe' : 'badge-neutral'}`}>
                    {log.channel}
                  </span>
                </div>
                <p style={{ margin: '4px 0 6px', fontSize: 12.5, color: '#393E47' }}>{log.payload}</p>
                <div className="row-between mono muted" style={{ fontSize: 11 }}>
                  <span>{log.provider}</span>
                  <span>{new Date(log.sent_at).toLocaleTimeString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

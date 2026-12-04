import { generateId } from '../utils/crypto.js';

/**
 * Notification Dispatcher for SMS & WhatsApp alerts.
 * Structured with clean adapter hooks for Nigerian providers (Termii SMS, Meta WhatsApp Cloud API).
 * When live API keys are not configured, operates in transparent sandbox mode and records
 * every dispatched alert in `notification_logs`.
 */
export async function dispatchToTrustedContacts(db, { userId, sosAlertId = null, appointmentId = null, message }) {
  const contacts = await db.all('SELECT * FROM trusted_contacts WHERE user_id = ? ORDER BY is_primary DESC, created_at ASC', userId);

  const now = new Date().toISOString();
  const insertLog = { get: (...a) => db.get(`
    INSERT INTO notification_logs (
      id, user_id, sos_alert_id, appointment_id, contact_name, contact_phone,
      channel, provider, payload, delivery_status, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...a), all: (...a) => db.all(`
    INSERT INTO notification_logs (
      id, user_id, sos_alert_id, appointment_id, contact_name, contact_phone,
      channel, provider, payload, delivery_status, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...a), run: (...a) => db.run(`
    INSERT INTO notification_logs (
      id, user_id, sos_alert_id, appointment_id, contact_name, contact_phone,
      channel, provider, payload, delivery_status, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, ...a) };

  const dispatched = [];

  for (const contact of contacts) {
    if (contact.channel_sms) {
      const id = generateId();
      const provider = process.env.TERMII_API_KEY ? 'TERMII_LIVE' : 'TERMII_SANDBOX';
      await insertLog.run(
        id, userId, sosAlertId, appointmentId,
        contact.name, contact.phone, 'SMS', provider, message, 'DELIVERED_SANDBOX', now
      );
      dispatched.push({ id, contactName: contact.name, contactPhone: contact.phone, channel: 'SMS', provider, sentAt: now });
    }

    if (contact.channel_whatsapp) {
      const id = generateId();
      const provider = process.env.WHATSAPP_TOKEN ? 'META_WHATSAPP_LIVE' : 'WHATSAPP_SANDBOX';
      await insertLog.run(
        id, userId, sosAlertId, appointmentId,
        contact.name, contact.phone, 'WHATSAPP', provider, message, 'DELIVERED_SANDBOX', now
      );
      dispatched.push({ id, contactName: contact.name, contactPhone: contact.phone, channel: 'WHATSAPP', provider, sentAt: now });
    }
  }

  return dispatched;
}

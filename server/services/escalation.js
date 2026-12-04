import { generateId } from '../utils/crypto.js';
import { dispatchToTrustedContacts } from './notifier.js';

/**
 * Checks for active CHECKED_IN appointments whose next_checkin_due_at has elapsed.
 * Marks them OVERDUE and automatically dispatches a MISSED_CHECKIN SOS alert to trusted contacts.
 */
export async function runOverdueCheck(db, baseUrl = 'http://localhost:5173') {
  const nowIso = new Date().toISOString();
  const overdueAppts = await db.all(`
    SELECT a.*, p.display_alias as provider_alias, c.display_alias as client_alias
    FROM appointments a
    JOIN users p ON p.id = a.provider_id
    JOIN users c ON c.id = a.client_id
    WHERE a.status = 'CHECKED_IN'
      AND a.next_checkin_due_at IS NOT NULL
      AND a.next_checkin_due_at < ?
  `, nowIso);

  const escalated = [];

  for (const appt of overdueAppts) {
    await db.run(`UPDATE appointments SET status = 'OVERDUE' WHERE id = ?`, appt.id);

    const latestPing = await db.get(`
      SELECT lat, lng FROM location_pings
      WHERE appointment_id = ?
      ORDER BY recorded_at DESC LIMIT 1
    `, appt.id);

    const sosId = generateId();
    const coordsText = latestPing
      ? `Last GPS: ${latestPing.lat.toFixed(5)}, ${latestPing.lng.toFixed(5)}`
      : 'No GPS ping recorded yet';

    const message = `[AEGIS-NG AUTO-ALERT] ${appt.provider_alias} missed a scheduled safety check-in in ${appt.area} (with verified member ${appt.client_alias}). ${coordsText}. Live Safety Link: ${baseUrl}/track/${appt.share_token}`;

    await db.run(`
      INSERT INTO sos_alerts (id, user_id, appointment_id, trigger_type, status, lat, lng, message, triggered_at)
      VALUES (?, ?, ?, 'MISSED_CHECKIN', 'ACTIVE', ?, ?, ?, ?)
    `, sosId, appt.provider_id, appt.id, latestPing?.lat ?? null, latestPing?.lng ?? null, message, nowIso);

    await dispatchToTrustedContacts(db, {
      userId: appt.provider_id,
      sosAlertId: sosId,
      appointmentId: appt.id,
      message,
    });

    escalated.push({ appointmentId: appt.id, sosId });
  }

  return escalated;
}

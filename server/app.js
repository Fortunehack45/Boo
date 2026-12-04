import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { z } from 'zod';
import {
  hashSecret,
  verifySecret,
  hashDocumentNumber,
  signToken,
  generateId,
  generateShareToken,
  isAdult18Plus,
} from './utils/crypto.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { dispatchToTrustedContacts } from './services/notifier.js';
import { runOverdueCheck } from './services/escalation.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerSocialRoutes } from './routes/social.js';
import { registerAdminRoutes } from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const NG_PHONE_REGEX = /^\+234[789][01]\d{8}$/;

export function createApp(db, options = {}) {
  const app = express();
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const fallbackBaseUrl =
    options.clientBaseUrl ||
    process.env.CLIENT_URL ||
    (vercelUrl ? `https://${vercelUrl}` : 'http://localhost:5173');
  const getBaseUrl = (req) => {
    if (process.env.CLIENT_URL) return process.env.CLIENT_URL;
    const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
    if (host && !String(host).startsWith('127.0.0.1:')) {
      const proto = req?.headers?.['x-forwarded-proto'] || (String(host).includes('localhost') ? 'http' : 'https');
      return `${proto}://${host}`;
    }
    return fallbackBaseUrl;
  };
  const requireAuth = createAuthMiddleware(db);

  const allowedOrigins = new Set([
    'http://localhost:5173',
    'http://localhost:4173',
    'http://localhost',
    'https://localhost',
    'capacitor://localhost',
    ...(process.env.CLIENT_URL ? [process.env.CLIENT_URL] : []),
    ...(vercelUrl ? [`https://${vercelUrl}`] : []),
    ...(process.env.CORS_ORIGINS
      ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
      : []),
  ]);

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );
  app.use(express.json({ limit: '20mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'aegis-ng-api', timestamp: new Date().toISOString() });
  });

  // ---------------------------------------------------------------------------
  // 1. AUTHENTICATION & PROFILES
  // ---------------------------------------------------------------------------
  const registerSchema = z.object({
    email: z.string().email(),
    phone: z.string().regex(NG_PHONE_REGEX, 'Use Nigerian E.164 format, e.g. +2348031234567'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    role: z.enum(['provider', 'client']),
    sex: z.enum(['male', 'female']).optional().default('female'),
    displayAlias: z.string().min(2).max(40),
    username: z.string().regex(/^[a-z0-9_]{3,24}$/, 'Username must be 3-24 lowercase letters, numbers, or underscores').optional(),
    city: z.string().min(2).max(40).default('Lagos'),
    preciseLocation: z.string().min(2).max(100).optional(),
    bio: z.string().max(300).optional().default(''),
    dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    safePin: z.string().regex(/^\d{4,6}$/, 'Safe PIN must be 4-6 digits').optional().default('2468'),
    duressPin: z.string().regex(/^\d{4,6}$/, 'Duress PIN must be 4-6 digits').optional().default('9110'),
  });

  app.post('/api/auth/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    }
    const data = parsed.data;
    if (!isAdult18Plus(data.dob)) {
      return res.status(403).json({ error: 'Strict 18+ requirement: You must be at least 18 years old.' });
    }
    if (data.safePin === data.duressPin) {
      return res.status(400).json({ error: 'Safe PIN and Silent Duress PIN must be different.' });
    }

    const baseHandle = (data.username || data.displayAlias.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'member').slice(0, 18);
    let finalUsername = baseHandle.length >= 3 ? baseHandle : `${baseHandle}_ng`;
    if (db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(finalUsername)) {
      if (data.username) {
        return res.status(409).json({ error: 'That @username is already taken.' });
      }
      finalUsername = `${finalUsername}_${Math.floor(100 + Math.random() * 900)}`;
    }

    const exists = db.prepare('SELECT id FROM users WHERE email = ? OR phone = ?').get(data.email.toLowerCase(), data.phone);
    if (exists) {
      return res.status(409).json({ error: 'An account with this email or phone number already exists.' });
    }

    const id = generateId();
    const now = new Date().toISOString();
    const preciseLoc = (data.preciseLocation || `${data.city.trim()}, Nigeria`).trim();
    db.prepare(`
      INSERT INTO users (
        id, email, phone, password_hash, role, sex, display_alias, username, username_change_count,
        city, precise_location, bio, avatar_url, banner_url, dob,
        kyc_status, safe_pin_hash, duress_pin_hash, last_active_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'preset:emerald', 'banner:lagos-dusk', ?, 'UNVERIFIED', ?, ?, ?, ?)
    `).run(
      id, data.email.toLowerCase(), data.phone, hashSecret(data.password), data.role, data.sex,
      data.displayAlias.trim(), finalUsername, data.city.trim(), preciseLoc, data.bio.trim(), data.dob,
      hashSecret(data.safePin), hashSecret(data.duressPin), now, now
    );

    const token = signToken({ sub: id, role: data.role });
    const user = db.prepare(`
      SELECT id, email, phone, role, sex, display_alias, username, username_change_count,
             city, precise_location, bio, avatar_url, banner_url, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `).get(id);

    return res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
    if (!row || !verifySecret(String(password), row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken({ sub: row.id, role: row.role });
    const { password_hash, safe_pin_hash, duress_pin_hash, ...user } = row;
    return res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const kyc = db.prepare(`
      SELECT id, document_type, document_last4, provider_ref, status, submitted_at, reviewed_at
      FROM kyc_submissions WHERE user_id = ? ORDER BY submitted_at DESC LIMIT 1
    `).get(req.user.id);

    const healthPass = db.prepare(`
      SELECT hp.pass_token, hp.status, hp.screened_at, hp.expires_at, l.name as lab_name, l.city as lab_city
      FROM health_passes hp
      JOIN accredited_labs l ON l.id = hp.lab_id
      WHERE hp.user_id = ?
      ORDER BY hp.screened_at DESC LIMIT 1
    `).get(req.user.id);

    res.json({ user: req.user, kyc: kyc || null, healthPass: healthPass || null });
  });

  // Verified Profiles Directory (Pseudonymous aliases + safety badges only)
  app.get('/api/profiles', requireAuth, (req, res) => {
    const rows = db.prepare(`
      SELECT
        u.id, u.role, u.display_alias, u.username, u.username_change_count,
        u.city, u.precise_location, u.bio, u.avatar_url, u.kyc_status, u.created_at,
        hp.status as health_pass_status, hp.expires_at as health_pass_expires_at, l.name as health_lab_name
      FROM users u
      LEFT JOIN health_passes hp ON hp.user_id = u.id AND hp.status = 'VALID'
      LEFT JOIN accredited_labs l ON l.id = hp.lab_id
      WHERE u.id != ?
      ORDER BY CASE WHEN u.kyc_status = 'VERIFIED' THEN 0 ELSE 1 END, u.created_at DESC
    `).all(req.user.id);

    res.json({ profiles: rows });
  });

  // ---------------------------------------------------------------------------
  // 2. IDENTITY & AGE VERIFICATION (KYC — NDPA 2023 PRIVACY-MINIMIZED)
  // ---------------------------------------------------------------------------
  const kycSchema = z.object({
    documentType: z.enum(['NIN', 'DRIVERS_LICENSE', 'INTL_PASSPORT', 'VOTERS_CARD']),
    documentNumber: z.string().min(6).max(24),
    selfieLivenessConfirmed: z.literal(true, { errorMap: () => ({ message: 'Liveness check confirmation is required.' }) }),
    consentNdpa: z.literal(true, { errorMap: () => ({ message: 'NDPA 2023 data processing consent is required.' }) }),
    sandboxAutoApprove: z.boolean().optional().default(false),
  });

  app.post('/api/kyc/submit', requireAuth, (req, res) => {
    const parsed = kycSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid KYC payload' });
    }
    const { documentType, documentNumber, sandboxAutoApprove } = parsed.data;
    const cleanNum = documentNumber.replace(/[\s-]/g, '');
    if (documentType === 'NIN' && !/^\d{11}$/.test(cleanNum)) {
      return res.status(400).json({ error: 'Nigerian NIN must be exactly 11 digits.' });
    }

    const docHash = hashDocumentNumber(documentType, cleanNum);
    const last4 = cleanNum.slice(-4);
    const now = new Date().toISOString();
    const kycId = generateId();
    const providerRef = `prembly_sandbox_${kycId.slice(0, 8)}`;
    const nextStatus = sandboxAutoApprove ? 'VERIFIED' : 'PENDING';

    db.prepare(`
      INSERT INTO kyc_submissions (
        id, user_id, document_type, document_hash, document_last4,
        selfie_liveness_token, consent_ndpa_at, provider_ref, status, submitted_at, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      kycId, req.user.id, documentType, docHash, last4,
      `liveness_${kycId.slice(0, 8)}`, now, providerRef, nextStatus, now,
      sandboxAutoApprove ? now : null
    );

    db.prepare('UPDATE users SET kyc_status = ? WHERE id = ?').run(nextStatus, req.user.id);

    const kyc = db.prepare(`
      SELECT id, document_type, document_last4, provider_ref, status, submitted_at, reviewed_at
      FROM kyc_submissions WHERE id = ?
    `).get(kycId);

    return res.status(201).json({
      kyc,
      kyc_status: nextStatus,
      message: sandboxAutoApprove
        ? 'Identity verified via sandbox provider (Prembly/SmileID adapter). Raw ID number was hashed and discarded.'
        : 'Verification submitted for review. Raw ID number was hashed and discarded.',
    });
  });

  // Sandbox helper to approve pending KYC
  app.post('/api/kyc/sandbox-approve', requireAuth, (req, res) => {
    const now = new Date().toISOString();
    const latest = db.prepare('SELECT id FROM kyc_submissions WHERE user_id = ? ORDER BY submitted_at DESC LIMIT 1').get(req.user.id);
    if (!latest) {
      return res.status(404).json({ error: 'No KYC submission found to approve.' });
    }
    db.prepare(`UPDATE kyc_submissions SET status = 'VERIFIED', reviewed_at = ? WHERE id = ?`).run(now, latest.id);
    db.prepare(`UPDATE users SET kyc_status = 'VERIFIED' WHERE id = ?`).run(req.user.id);
    return res.json({ kyc_status: 'VERIFIED', reviewed_at: now });
  });

  // ---------------------------------------------------------------------------
  // 3. TRUSTED EMERGENCY CONTACTS
  // ---------------------------------------------------------------------------
  const contactSchema = z.object({
    name: z.string().min(2).max(60),
    relationship: z.string().min(2).max(40),
    phone: z.string().regex(NG_PHONE_REGEX, 'Use Nigerian E.164 format, e.g. +2348031234567'),
    channelSms: z.boolean().default(true),
    channelWhatsapp: z.boolean().default(true),
    isPrimary: z.boolean().default(false),
  });

  app.get('/api/contacts', requireAuth, (req, res) => {
    const contacts = db.prepare(`
      SELECT * FROM trusted_contacts WHERE user_id = ? ORDER BY is_primary DESC, created_at ASC
    `).all(req.user.id);
    res.json({ contacts });
  });

  app.post('/api/contacts', requireAuth, (req, res) => {
    const count = db.prepare('SELECT COUNT(*) as c FROM trusted_contacts WHERE user_id = ?').get(req.user.id).c;
    if (count >= 5) {
      return res.status(400).json({ error: 'Maximum of 5 trusted emergency contacts allowed.' });
    }
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contact data' });
    }
    const d = parsed.data;
    if (!d.channelSms && !d.channelWhatsapp) {
      return res.status(400).json({ error: 'Enable at least one alert channel (SMS or WhatsApp).' });
    }
    const id = generateId();
    const now = new Date().toISOString();
    if (d.isPrimary) {
      db.prepare('UPDATE trusted_contacts SET is_primary = 0 WHERE user_id = ?').run(req.user.id);
    }
    db.prepare(`
      INSERT INTO trusted_contacts (id, user_id, name, relationship, phone, channel_sms, channel_whatsapp, is_primary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.user.id, d.name.trim(), d.relationship.trim(), d.phone, d.channelSms ? 1 : 0, d.channelWhatsapp ? 1 : 0, d.isPrimary ? 1 : 0, now);

    const contact = db.prepare('SELECT * FROM trusted_contacts WHERE id = ?').get(id);
    res.status(201).json({ contact });
  });

  app.delete('/api/contacts/:id', requireAuth, (req, res) => {
    const result = db.prepare('DELETE FROM trusted_contacts WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Contact not found.' });
    }
    res.json({ deleted: true });
  });

  app.post('/api/contacts/test-alert', requireAuth, (req, res) => {
    const dispatched = dispatchToTrustedContacts(db, {
      userId: req.user.id,
      message: `[AEGIS-NG TEST] ${req.user.display_alias} added you as a Trusted Safety Contact on AegisNG. You will only receive alerts during active safety check-ins or emergencies.`,
    });
    if (dispatched.length === 0) {
      return res.status(400).json({ error: 'Add at least one trusted contact before sending a test alert.' });
    }
    res.json({ dispatched });
  });

  // ---------------------------------------------------------------------------
  // 4. APPOINTMENTS, CHECK-IN / CHECK-OUT & LIVE LOCATION TRACKING
  // ---------------------------------------------------------------------------
  const appointmentSchema = z.object({
    counterpartyId: z.string().min(1),
    scheduledStart: z.string().min(10),
    durationMinutes: z.number().int().min(30).max(720).default(60),
    area: z.string().min(2).max(80),
    venueNote: z.string().max(160).optional().default(''),
    checkinIntervalMinutes: z.number().int().min(5).max(120).default(30),
  });

  app.get('/api/appointments', requireAuth, (req, res) => {
    // Run lightweight overdue check on fetch so UI stays synchronized
    runOverdueCheck(db, getBaseUrl(req));

    const rows = db.prepare(`
      SELECT
        a.*,
        p.display_alias as provider_alias, p.kyc_status as provider_kyc,
        c.display_alias as client_alias, c.kyc_status as client_kyc,
        (SELECT lat FROM location_pings lp WHERE lp.appointment_id = a.id ORDER BY lp.recorded_at DESC LIMIT 1) as last_lat,
        (SELECT lng FROM location_pings lp WHERE lp.appointment_id = a.id ORDER BY lp.recorded_at DESC LIMIT 1) as last_lng,
        (SELECT recorded_at FROM location_pings lp WHERE lp.appointment_id = a.id ORDER BY lp.recorded_at DESC LIMIT 1) as last_ping_at
      FROM appointments a
      JOIN users p ON p.id = a.provider_id
      JOIN users c ON c.id = a.client_id
      WHERE a.provider_id = ? OR a.client_id = ?
      ORDER BY a.created_at DESC
    `).all(req.user.id, req.user.id);

    res.json({ appointments: rows });
  });

  app.post('/api/appointments', requireAuth, (req, res) => {
    const parsed = appointmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid appointment details' });
    }
    const d = parsed.data;
    const other = db.prepare('SELECT id, role, kyc_status FROM users WHERE id = ?').get(d.counterpartyId);
    if (!other || other.id === req.user.id) {
      return res.status(404).json({ error: 'Selected member not found.' });
    }

    const providerId = req.user.role === 'provider' ? req.user.id : other.id;
    const clientId = req.user.role === 'client' ? req.user.id : other.id;
    const id = generateId();
    const shareToken = generateShareToken();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO appointments (
        id, provider_id, client_id, scheduled_start, duration_minutes, area, venue_note,
        checkin_interval_minutes, status, share_token, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?, ?)
    `).run(id, providerId, clientId, d.scheduledStart, d.durationMinutes, d.area.trim(), d.venueNote.trim(), d.checkinIntervalMinutes, shareToken, now);

    const appointment = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
    res.status(201).json({ appointment });
  });

  app.post('/api/appointments/:id/confirm', requireAuth, (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt || (appt.provider_id !== req.user.id && appt.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (appt.status !== 'REQUESTED') {
      return res.status(400).json({ error: `Cannot confirm appointment in ${appt.status} state.` });
    }
    db.prepare(`UPDATE appointments SET status = 'CONFIRMED' WHERE id = ?`).run(appt.id);
    res.json({ status: 'CONFIRMED' });
  });

  app.post('/api/appointments/:id/cancel', requireAuth, (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt || (appt.provider_id !== req.user.id && appt.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(appt.status)) {
      return res.status(400).json({ error: 'Appointment is already closed.' });
    }
    db.prepare(`UPDATE appointments SET status = 'CANCELLED' WHERE id = ?`).run(appt.id);
    res.json({ status: 'CANCELLED' });
  });

  // Check-In: Starts active safety monitoring, records initial GPS, shares live link with trusted contacts
  app.post('/api/appointments/:id/checkin', requireAuth, (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt || (appt.provider_id !== req.user.id && appt.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (!['CONFIRMED', 'REQUESTED'].includes(appt.status)) {
      return res.status(400).json({ error: `Cannot check in from ${appt.status} state.` });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nextDueIso = new Date(now.getTime() + appt.checkin_interval_minutes * 60 * 1000).toISOString();
    const shareToken = appt.share_token || generateShareToken();

    db.prepare(`
      UPDATE appointments
      SET status = 'CHECKED_IN', share_token = ?, checked_in_at = ?, last_safe_ping_at = ?, next_checkin_due_at = ?
      WHERE id = ?
    `).run(shareToken, nowIso, nowIso, nextDueIso, appt.id);

    const { lat, lng, accuracy, batteryPct, source } = req.body || {};
    if (typeof lat === 'number' && typeof lng === 'number') {
      db.prepare(`
        INSERT INTO location_pings (id, appointment_id, user_id, lat, lng, accuracy_m, battery_pct, source, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(generateId(), appt.id, req.user.id, lat, lng, accuracy ?? 15, batteryPct ?? 88, source || 'GPS', nowIso);
    }

    const trackingUrl = `${getBaseUrl(req)}/track/${shareToken}`;
    const dispatched = dispatchToTrustedContacts(db, {
      userId: req.user.id,
      appointmentId: appt.id,
      message: `[AEGIS-NG CHECK-IN] ${req.user.display_alias} checked in for a verified appointment in ${appt.area} (${appt.duration_minutes} mins). Next safety ping due in ${appt.checkin_interval_minutes}m. Live Safety Link: ${trackingUrl}`,
    });

    res.json({
      status: 'CHECKED_IN',
      share_token: shareToken,
      tracking_url: trackingUrl,
      next_checkin_due_at: nextDueIso,
      dispatched,
    });
  });

  // Periodic "I'm Safe" ping extends the next check-in deadline
  app.post('/api/appointments/:id/safe-ping', requireAuth, (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt || (appt.provider_id !== req.user.id && appt.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (!['CHECKED_IN', 'OVERDUE'].includes(appt.status)) {
      return res.status(400).json({ error: 'Appointment is not currently active.' });
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const nextDueIso = new Date(now.getTime() + appt.checkin_interval_minutes * 60 * 1000).toISOString();

    db.prepare(`
      UPDATE appointments
      SET status = 'CHECKED_IN', last_safe_ping_at = ?, next_checkin_due_at = ?
      WHERE id = ?
    `).run(nowIso, nextDueIso, appt.id);

    const { lat, lng, accuracy, batteryPct, source } = req.body || {};
    if (typeof lat === 'number' && typeof lng === 'number') {
      db.prepare(`
        INSERT INTO location_pings (id, appointment_id, user_id, lat, lng, accuracy_m, battery_pct, source, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(generateId(), appt.id, req.user.id, lat, lng, accuracy ?? 15, batteryPct ?? 85, source || 'GPS', nowIso);
    }

    res.json({ status: 'CHECKED_IN', last_safe_ping_at: nowIso, next_checkin_due_at: nextDueIso });
  });

  // Record a live GPS location ping
  app.post('/api/appointments/:id/location', requireAuth, (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt || (appt.provider_id !== req.user.id && appt.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    const { lat, lng, accuracy, batteryPct, source } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number' || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Valid numeric lat and lng coordinates are required.' });
    }
    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO location_pings (id, appointment_id, user_id, lat, lng, accuracy_m, battery_pct, source, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, appt.id, req.user.id, lat, lng, accuracy ?? 12, batteryPct ?? 84, source || 'GPS', now);

    res.status(201).json({ id, lat, lng, recorded_at: now });
  });

  // Check-Out: Supports Safe PIN (normal completion) AND Silent Duress PIN (appears completed on screen while silently firing SOS!)
  app.post('/api/appointments/:id/checkout', requireAuth, (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt || (appt.provider_id !== req.user.id && appt.client_id !== req.user.id)) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (!['CHECKED_IN', 'OVERDUE', 'SOS_ACTIVE'].includes(appt.status)) {
      return res.status(400).json({ error: 'Appointment is not active.' });
    }

    const { pin, lat, lng } = req.body || {};
    const userRow = db.prepare('SELECT safe_pin_hash, duress_pin_hash, display_alias FROM users WHERE id = ?').get(req.user.id);
    const nowIso = new Date().toISOString();

    // Check Silent Duress PIN first!
    if (pin && userRow.duress_pin_hash && verifySecret(String(pin), userRow.duress_pin_hash)) {
      const sosId = generateId();
      const latestPing = db.prepare('SELECT lat, lng FROM location_pings WHERE appointment_id = ? ORDER BY recorded_at DESC LIMIT 1').get(appt.id);
      const useLat = typeof lat === 'number' ? lat : latestPing?.lat ?? null;
      const useLng = typeof lng === 'number' ? lng : latestPing?.lng ?? null;
      const coords = useLat !== null ? `${useLat.toFixed(5)}, ${useLng.toFixed(5)}` : 'Location unavailable';
      const trackingUrl = `${getBaseUrl(req)}/track/${appt.share_token}`;
      const message = `[URGENT SILENT DURESS SOS] ${userRow.display_alias} entered their DURESS PIN during checkout in ${appt.area} (${appt.venue_note || 'private venue'}). GPS: ${coords}. Do NOT call directly if unsafe—monitor live location & contact help: ${trackingUrl}`;

      db.prepare(`UPDATE appointments SET status = 'SOS_ACTIVE' WHERE id = ?`).run(appt.id);
      db.prepare(`
        INSERT INTO sos_alerts (id, user_id, appointment_id, trigger_type, status, lat, lng, message, triggered_at)
        VALUES (?, ?, ?, 'SILENT_DURESS', 'ACTIVE', ?, ?, ?, ?)
      `).run(sosId, req.user.id, appt.id, useLat, useLng, message, nowIso);

      dispatchToTrustedContacts(db, {
        userId: req.user.id,
        sosAlertId: sosId,
        appointmentId: appt.id,
        message,
      });

      // Intentionally return a calm "COMPLETED" UI response so an attacker looking over the user's shoulder sees a normal checkout!
      return res.json({ status: 'COMPLETED', checked_out_at: nowIso, discreet: true });
    }

    // If a PIN was provided and safe_pin_hash exists, verify it
    if (pin && userRow.safe_pin_hash && !verifySecret(String(pin), userRow.safe_pin_hash)) {
      return res.status(403).json({ error: 'Incorrect safety PIN.' });
    }

    db.prepare(`UPDATE appointments SET status = 'COMPLETED', checked_out_at = ? WHERE id = ?`).run(nowIso, appt.id);

    dispatchToTrustedContacts(db, {
      userId: req.user.id,
      appointmentId: appt.id,
      message: `[AEGIS-NG SAFE CHECK-OUT] ${userRow.display_alias} has safely checked out from their appointment in ${appt.area}. Live tracking is now closed.`,
    });

    res.json({ status: 'COMPLETED', checked_out_at: nowIso });
  });

  // Public Trusted Contact Live Tracking Endpoint (No login required; secured by unguessable shareToken)
  app.get('/api/track/:shareToken', (req, res) => {
    runOverdueCheck(db, getBaseUrl(req));

    const appt = db.prepare(`
      SELECT
        a.id, a.area, a.venue_note, a.scheduled_start, a.duration_minutes,
        a.checkin_interval_minutes, a.status, a.checked_in_at, a.last_safe_ping_at,
        a.next_checkin_due_at, a.checked_out_at,
        p.display_alias as provider_alias, p.kyc_status as provider_kyc,
        c.display_alias as client_alias, c.kyc_status as client_kyc
      FROM appointments a
      JOIN users p ON p.id = a.provider_id
      JOIN users c ON c.id = a.client_id
      WHERE a.share_token = ?
    `).get(req.params.shareToken);

    if (!appt) {
      return res.status(404).json({ error: 'Live safety link not found or expired.' });
    }

    const pings = db.prepare(`
      SELECT lat, lng, accuracy_m, battery_pct, source, recorded_at
      FROM location_pings
      WHERE appointment_id = ?
      ORDER BY recorded_at DESC LIMIT 30
    `).all(appt.id);

    const activeSos = db.prepare(`
      SELECT id, trigger_type, status, lat, lng, message, triggered_at
      FROM sos_alerts
      WHERE appointment_id = ? AND status = 'ACTIVE'
      ORDER BY triggered_at DESC LIMIT 1
    `).get(appt.id);

    res.json({ appointment: appt, pings, activeSos: activeSos || null });
  });

  // ---------------------------------------------------------------------------
  // 5. EMERGENCY SOS PANIC TRIGGER & NOTIFICATION AUDIT LOG
  // ---------------------------------------------------------------------------
  app.get('/api/sos', requireAuth, (req, res) => {
    const alerts = db.prepare(`
      SELECT * FROM sos_alerts WHERE user_id = ? ORDER BY triggered_at DESC LIMIT 20
    `).all(req.user.id);
    const logs = db.prepare(`
      SELECT * FROM notification_logs WHERE user_id = ? ORDER BY sent_at DESC LIMIT 40
    `).all(req.user.id);
    res.json({ alerts, notificationLogs: logs });
  });

  app.post('/api/sos/trigger', requireAuth, (req, res) => {
    const { appointmentId = null, lat = null, lng = null, note = '', triggerType = 'MANUAL_PANIC' } = req.body || {};
    const validType = ['MANUAL_PANIC', 'SILENT_DURESS', 'MISSED_CHECKIN'].includes(triggerType)
      ? triggerType
      : 'MANUAL_PANIC';

    const sosId = generateId();
    const nowIso = new Date().toISOString();

    let apptContext = '';
    if (appointmentId) {
      const appt = db.prepare(`
        SELECT a.*, p.display_alias as provider_alias, c.display_alias as client_alias
        FROM appointments a
        JOIN users p ON p.id = a.provider_id
        JOIN users c ON c.id = a.client_id
        WHERE a.id = ? AND (a.provider_id = ? OR a.client_id = ?)
      `).get(appointmentId, req.user.id, req.user.id);

      if (appt) {
        db.prepare(`UPDATE appointments SET status = 'SOS_ACTIVE' WHERE id = ?`).run(appt.id);
        apptContext = ` Active appointment in ${appt.area} (${appt.venue_note || 'no venue note'}). Live Safety Link: ${getBaseUrl(req)}/track/${appt.share_token}`;
        if (typeof lat === 'number' && typeof lng === 'number') {
          db.prepare(`
            INSERT INTO location_pings (id, appointment_id, user_id, lat, lng, accuracy_m, battery_pct, source, recorded_at)
            VALUES (?, ?, ?, ?, ?, 10, NULL, 'SOS', ?)
          `).run(generateId(), appt.id, req.user.id, lat, lng, nowIso);
        }
      }
    }

    const coordsText = typeof lat === 'number' && typeof lng === 'number'
      ? `GPS: https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`
      : 'GPS unavailable';

    const message = `[EMERGENCY SOS - AEGIS-NG] ${req.user.display_alias} (${req.user.phone}) triggered an emergency alert! ${coordsText}.${apptContext}${note ? ` Note: ${note}` : ''}`;

    db.prepare(`
      INSERT INTO sos_alerts (id, user_id, appointment_id, trigger_type, status, lat, lng, message, triggered_at)
      VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)
    `).run(sosId, req.user.id, appointmentId, validType, lat, lng, message, nowIso);

    const dispatched = dispatchToTrustedContacts(db, {
      userId: req.user.id,
      sosAlertId: sosId,
      appointmentId,
      message,
    });

    const alert = db.prepare('SELECT * FROM sos_alerts WHERE id = ?').get(sosId);
    res.status(201).json({ alert, dispatched });
  });

  app.post('/api/sos/:id/resolve', requireAuth, (req, res) => {
    const alert = db.prepare('SELECT * FROM sos_alerts WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!alert) {
      return res.status(404).json({ error: 'SOS alert not found.' });
    }
    const { pin, resolution = 'RESOLVED' } = req.body || {};
    const userRow = db.prepare('SELECT safe_pin_hash, display_alias FROM users WHERE id = ?').get(req.user.id);
    if (userRow.safe_pin_hash && (!pin || !verifySecret(String(pin), userRow.safe_pin_hash))) {
      return res.status(403).json({ error: 'Enter your Safe PIN to confirm you are safe and stand down this SOS alert.' });
    }

    const status = resolution === 'FALSE_ALARM' ? 'FALSE_ALARM' : 'RESOLVED';
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE sos_alerts SET status = ?, resolved_at = ? WHERE id = ?').run(status, nowIso, alert.id);

    if (alert.appointment_id) {
      db.prepare(`UPDATE appointments SET status = 'COMPLETED', checked_out_at = ? WHERE id = ? AND status = 'SOS_ACTIVE'`).run(nowIso, alert.appointment_id);
    }

    dispatchToTrustedContacts(db, {
      userId: req.user.id,
      sosAlertId: alert.id,
      appointmentId: alert.appointment_id,
      message: `[AEGIS-NG ALL CLEAR] ${userRow.display_alias} confirmed they are safe using their verified Safe PIN. Emergency alert #${alert.id.slice(0, 6)} is now ${status}.`,
    });

    res.json({ status, resolved_at: nowIso });
  });

  // Trigger overdue escalation check manually (also runs on background timer)
  app.post('/api/system/check-overdue', requireAuth, (req, res) => {
    const escalated = runOverdueCheck(db, getBaseUrl(req));
    res.json({ escalated });
  });

  // Mount social feed, profile, search, notifications & messaging routes
  registerSocialRoutes(app, db, requireAuth);

  // Mount Admin API
  registerAdminRoutes(app, db, requireAuth);

  return app;
}

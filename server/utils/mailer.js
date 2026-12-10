import net from 'node:net';
import tls from 'node:tls';

function parseEmailAddress(fromHeader) {
  const str = String(fromHeader || '').trim();
  const match = str.match(/<([^>]+)>/);
  return (match ? match[1] : str).trim();
}

function parseFromParts(fromHeader) {
  const str = String(fromHeader || '').trim();
  const match = str.match(/^(.*?)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^["']|["']$/g, '') || 'Boo',
      email: match[2].trim(),
    };
  }
  return { name: 'Boo', email: str };
}

function sendViaSmtp({ host, port, secure, user, pass, from, to, subject, text, html }) {
  return new Promise((resolve) => {
    const fromAddr = parseEmailAddress(from);
    const toAddr = parseEmailAddress(to);
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });

    socket.setTimeout(12_000, () => {
      socket.destroy();
      done({ ok: false, provider: 'smtp', error: 'SMTP connection timed out' });
    });

    socket.on('error', (err) => {
      done({ ok: false, provider: 'smtp', error: err.message || 'SMTP socket error' });
    });

    let activeSocket = socket;
    let buffer = '';
    const queue = [];
    let currentResolve = null;

    const attachDataHandler = (sock) => {
      sock.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line) continue;
          // Multi-line SMTP responses have '-' at index 3; final line has ' ' or end
          if (line.length >= 4 && line[3] === '-') continue;
          if (currentResolve) {
            const cb = currentResolve;
            currentResolve = null;
            cb(line);
          } else {
            queue.push(line);
          }
        }
      });
    };

    const nextLine = () =>
      new Promise((res) => {
        if (queue.length > 0) {
          res(queue.shift());
        } else {
          currentResolve = res;
        }
      });

    const sendCmd = async (cmd, expectedPrefix) => {
      if (cmd !== null) {
        activeSocket.write(`${cmd}\r\n`);
      }
      const line = await nextLine();
      if (expectedPrefix && !String(line).startsWith(expectedPrefix)) {
        throw new Error(`SMTP unexpected response: ${line}`);
      }
      return line;
    };

    attachDataHandler(activeSocket);

    (async () => {
      try {
        await sendCmd(null, '220');
        await sendCmd(`EHLO boo.local`, '250');

        if (!secure && port === 587) {
          await sendCmd('STARTTLS', '220');
          activeSocket = tls.connect({ socket: activeSocket, servername: host });
          activeSocket.on('error', (err) => {
            done({ ok: false, provider: 'smtp', error: err.message || 'SMTP TLS error' });
          });
          attachDataHandler(activeSocket);
          await sendCmd(`EHLO boo.local`, '250');
        }

        if (user && pass) {
          const authToken = Buffer.from(`\u0000${user}\u0000${pass}`, 'utf8').toString('base64');
          try {
            await sendCmd(`AUTH PLAIN ${authToken}`, '235');
          } catch {
            await sendCmd('AUTH LOGIN', '334');
            await sendCmd(Buffer.from(user, 'utf8').toString('base64'), '334');
            await sendCmd(Buffer.from(pass, 'utf8').toString('base64'), '235');
          }
        }

        await sendCmd(`MAIL FROM:<${fromAddr}>`, '250');
        await sendCmd(`RCPT TO:<${toAddr}>`, '250');
        await sendCmd('DATA', '354');

        const boundary = `boo_${Date.now().toString(36)}`;
        const headers = [
          `From: ${from}`,
          `To: <${toAddr}>`,
          `Subject: ${subject}`,
          'MIME-Version: 1.0',
          html
            ? `Content-Type: multipart/alternative; boundary="${boundary}"`
            : 'Content-Type: text/plain; charset=utf-8',
        ];

        const bodyParts = html
          ? [
              `--${boundary}`,
              'Content-Type: text/plain; charset=utf-8',
              '',
              text,
              `--${boundary}`,
              'Content-Type: text/html; charset=utf-8',
              '',
              html,
              `--${boundary}--`,
            ]
          : [text];

        const payload = [...headers, '', ...bodyParts]
          .join('\r\n')
          .replace(/^\./gm, '..');

        await sendCmd(`${payload}\r\n.`, '250');
        await sendCmd('QUIT', '221').catch(() => {});
        activeSocket.end();
        done({ ok: true, provider: 'smtp' });
      } catch (err) {
        activeSocket.destroy();
        done({ ok: false, provider: 'smtp', error: err instanceof Error ? err.message : 'SMTP failed' });
      }
    })();
  });
}

/**
 * Send a transactional email using whichever provider is configured in environment variables:
 * 1. RESEND_API_KEY (Resend)
 * 2. BREVO_API_KEY (Brevo / Sendinblue)
 * 3. SENDGRID_API_KEY (SendGrid)
 * 4. SMTP_HOST + SMTP_USER + SMTP_PASS (Gmail, Zoho, Outlook, or any standard SMTP server)
 */
export async function sendTransactionalEmail({ to, subject, text, html }) {
  const fromHeader = (
    process.env.EMAIL_FROM ||
    process.env.RESEND_FROM_EMAIL ||
    process.env.SMTP_FROM ||
    (process.env.SMTP_USER ? `Boo <${process.env.SMTP_USER.trim()}>` : 'Boo <onboarding@resend.dev>')
  ).trim();

  // 1. Resend
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [to],
          subject,
          text,
          ...(html ? { html } : {}),
        }),
      });
      if (res.ok) return { ok: true, provider: 'resend' };
      const errBody = await res.text().catch(() => '');
      console.error(`[Boo Mailer] Resend HTTP ${res.status}:`, errBody.slice(0, 300));
      return { ok: false, provider: 'resend', error: `Resend HTTP ${res.status}` };
    } catch (err) {
      console.error('[Boo Mailer] Resend error:', err?.message || err);
      return { ok: false, provider: 'resend', error: err?.message || 'Resend request failed' };
    }
  }

  // 2. Brevo
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  if (brevoKey) {
    try {
      const sender = parseFromParts(fromHeader);
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender,
          to: [{ email: to }],
          subject,
          textContent: text,
          ...(html ? { htmlContent: html } : {}),
        }),
      });
      if (res.ok) return { ok: true, provider: 'brevo' };
      const errBody = await res.text().catch(() => '');
      console.error(`[Boo Mailer] Brevo HTTP ${res.status}:`, errBody.slice(0, 300));
      return { ok: false, provider: 'brevo', error: `Brevo HTTP ${res.status}` };
    } catch (err) {
      console.error('[Boo Mailer] Brevo error:', err?.message || err);
      return { ok: false, provider: 'brevo', error: err?.message || 'Brevo request failed' };
    }
  }

  // 3. SendGrid
  const sendgridKey = (process.env.SENDGRID_API_KEY || '').trim();
  if (sendgridKey) {
    try {
      const sender = parseFromParts(fromHeader);
      const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: to }] }],
          from: sender,
          subject,
          content: [
            { type: 'text/plain', value: text },
            ...(html ? [{ type: 'text/html', value: html }] : []),
          ],
        }),
      });
      if (res.ok) return { ok: true, provider: 'sendgrid' };
      const errBody = await res.text().catch(() => '');
      console.error(`[Boo Mailer] SendGrid HTTP ${res.status}:`, errBody.slice(0, 300));
      return { ok: false, provider: 'sendgrid', error: `SendGrid HTTP ${res.status}` };
    } catch (err) {
      console.error('[Boo Mailer] SendGrid error:', err?.message || err);
      return { ok: false, provider: 'sendgrid', error: err?.message || 'SendGrid request failed' };
    }
  }

  // 4. Standard SMTP (Gmail App Password, Zoho, Outlook, etc.)
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  if (smtpHost) {
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === 'true'
      : port === 465;
    const res = await sendViaSmtp({
      host: smtpHost,
      port,
      secure,
      user: smtpUser,
      pass: smtpPass,
      from: fromHeader,
      to,
      subject,
      text,
      html,
    });
    if (!res.ok) {
      console.error('[Boo Mailer] SMTP error:', res.error);
    }
    return res;
  }

  return { ok: false, provider: 'none', error: 'No email provider configured' };
}

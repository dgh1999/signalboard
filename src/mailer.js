/**
 * Outbox-based mail delivery. Emails are written to the database first (so a crash never loses one)
 * and a background loop hands them to the configured transport.
 */
export function createTransport(mailConfig, { fetchImpl = globalThis.fetch, logger = console } = {}) {
  switch (mailConfig.transport) {
    case 'none':
      return async () => {};
    case 'resend':
      if (!mailConfig.resendApiKey) throw new Error('MAIL_TRANSPORT=resend requires RESEND_API_KEY');
      return async ({ to, subject, html }) => {
        const res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${mailConfig.resendApiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: mailConfig.from, to: [to], subject, html }),
        });
        if (!res.ok) throw new Error(`Resend responded ${res.status}: ${await res.text()}`);
      };
    case 'log':
    default:
      return async ({ to, subject }) => {
        logger.log(`[mail] to=${to} subject=${JSON.stringify(subject)}`);
      };
  }
}

export async function flushOutbox(store, transport, { limit = 20 } = {}) {
  let sent = 0;
  for (const mail of store.pendingEmails(limit)) {
    try {
      await transport({ to: mail.to_email, subject: mail.subject, html: mail.html });
      store.markEmailSent(mail.id);
      sent += 1;
    } catch (err) {
      store.markEmailFailed(mail.id, err.message);
    }
  }
  return sent;
}

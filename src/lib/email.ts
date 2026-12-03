/**
 * Small Resend client for magic links. Resend has a free tier; when
 * RESEND_API_KEY is unset the passwordless email option is hidden. No PII is
 * logged. The external call is capped and never blocks browsing.
 */
export type EmailResult = { ok: true } | { ok: false; code: 'not_configured' | 'timeout' | 'rejected' | 'unavailable' };

export async function sendMagicLinkEmail(input: {
  apiKey: string;
  from: string;
  to: string;
  link: string;
  shopName: string;
}): Promise<EmailResult> {
  if (!input.apiKey || !input.from) return { ok: false, code: 'not_configured' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: input.from,
        to: [input.to],
        subject: `Sign in to ${input.shopName}`,
        text: `Open this link to sign in. It expires in 15 minutes:\n\n${input.link}\n\nIf you did not request this, ignore this email.`,
        html: `<p>Open this link to sign in. It expires in 15 minutes:</p><p><a href="${input.link}">Sign in</a></p><p>If you did not request this, ignore this email.</p>`,
      }),
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, code: 'rejected' };
    }
    if (response.status === 429 || response.status >= 500) {
      return { ok: false, code: 'unavailable' };
    }
    if (!response.ok) return { ok: false, code: 'rejected' };
    return { ok: true };
  } catch (error) {
    const aborted =
      error instanceof Error &&
      (error.name === 'AbortError' || /abort/i.test(error.message));
    return { ok: false, code: aborted ? 'timeout' : 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

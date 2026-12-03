import { EMAIL_LOGIN_TTL_MINUTES } from './customer-login';

/**
 * Small Resend client for magic links. Resend has a free tier; when
 * RESEND_API_KEY is unset the passwordless email option is hidden. No PII is
 * logged. The external call is capped and never blocks browsing.
 */
export type EmailResult = { ok: true } | { ok: false; code: 'not_configured' | 'timeout' | 'rejected' | 'unavailable' };

const COPY = {
  en: {
    subject: (shop: string) => `Sign in to ${shop}`,
    text: (link: string) =>
      `Open this link to sign in. It expires in ${EMAIL_LOGIN_TTL_MINUTES} minutes:\n\n${link}\n\nIf you did not request this, ignore this email.`,
    html: (link: string) =>
      `<p>Open this link to sign in. It expires in ${EMAIL_LOGIN_TTL_MINUTES} minutes:</p><p><a href="${link}">Sign in</a></p><p>If you did not request this, ignore this email.</p>`,
  },
  bn: {
    subject: (shop: string) => `${shop}-এ সাইন ইন করুন`,
    text: (link: string) =>
      `সাইন ইন করতে এই লিংকটি খুলুন। ${EMAIL_LOGIN_TTL_MINUTES} মিনিটে মেয়াদ শেষ হবে:\n\n${link}\n\nআপনি অনুরোধ না করলে এই ইমেইল উপেক্ষা করুন।`,
    html: (link: string) =>
      `<p>সাইন ইন করতে এই লিংকটি খুলুন। ${EMAIL_LOGIN_TTL_MINUTES} মিনিটে মেয়াদ শেষ হবে:</p><p><a href="${link}">সাইন ইন</a></p><p>আপনি অনুরোধ না করলে এই ইমেইল উপেক্ষা করুন।</p>`,
  },
} as const;

export async function sendMagicLinkEmail(input: {
  apiKey: string;
  from: string;
  to: string;
  link: string;
  shopName: string;
  locale?: 'bn' | 'en';
}): Promise<EmailResult> {
  if (!input.apiKey || !input.from) return { ok: false, code: 'not_configured' };
  const copy = COPY[input.locale === 'bn' ? 'bn' : 'en'];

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
        subject: copy.subject(input.shopName),
        text: copy.text(input.link),
        html: copy.html(input.link),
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

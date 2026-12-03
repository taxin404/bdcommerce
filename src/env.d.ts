interface Env {
  /** Secret. When unset, admin login is disabled with a configuration error. */
  ADMIN_PASSPHRASE?: string;
  /** Optional Turnstile site key. Turnstile runs only when both keys are set. */
  TURNSTILE_SITE_KEY?: string;
  /** Optional Turnstile secret key. Turnstile runs only when both keys are set. */
  TURNSTILE_SECRET_KEY?: string;
  /** Optional UddoktaPay API key. Checkout is hidden unless this and the panel URL are set. */
  UDDOKTAPAY_API_KEY?: string;
  /** Optional Google OAuth client secret. Customer sign-in is hidden unless this and the client id are set. */
  GOOGLE_CLIENT_SECRET?: string;
  /** Optional Resend API key for email magic links. */
  RESEND_API_KEY?: string;
  /** Optional Steadfast API key. Courier buttons are hidden unless both keys are set. */
  STEADFAST_API_KEY?: string;
  /** Optional Steadfast secret key. Courier buttons are hidden unless both keys are set. */
  STEADFAST_SECRET_KEY?: string;
  /** Optional Meta Conversions API token. Server Purchase events run only when this is set. */
  FB_CAPI_ACCESS_TOKEN?: string;
  /** Optional Meta Test Events code. Leave unset in production. */
  FB_CAPI_TEST_EVENT_CODE?: string;
  /**
   * Optional public R2 URL (r2.dev or a custom domain). Unset/empty means
   * images are streamed through the Worker `/img/*` route.
   */
  R2_PUBLIC_URL?: string;
}

declare namespace Cloudflare {
  interface Env {
    /** Secret. When unset, admin login is disabled with a configuration error. */
    ADMIN_PASSPHRASE?: string;
    /** Optional Turnstile site key. Turnstile runs only when both keys are set. */
    TURNSTILE_SITE_KEY?: string;
    /** Optional Turnstile secret key. Turnstile runs only when both keys are set. */
    TURNSTILE_SECRET_KEY?: string;
    /** Optional UddoktaPay API key. Checkout is hidden unless this and the panel URL are set. */
    UDDOKTAPAY_API_KEY?: string;
    /** Optional Google OAuth client secret. Customer sign-in is hidden unless this and the client id are set. */
    GOOGLE_CLIENT_SECRET?: string;
    /** Optional Resend API key for email magic links. */
    RESEND_API_KEY?: string;
    /** Optional Steadfast API key. Courier buttons are hidden unless both keys are set. */
    STEADFAST_API_KEY?: string;
    /** Optional Steadfast secret key. Courier buttons are hidden unless both keys are set. */
    STEADFAST_SECRET_KEY?: string;
    /** Optional Meta Conversions API token. Server Purchase events run only when this is set. */
    FB_CAPI_ACCESS_TOKEN?: string;
    /** Optional Meta Test Events code. Leave unset in production. */
    FB_CAPI_TEST_EVENT_CODE?: string;
    /**
     * Optional public R2 URL (r2.dev or a custom domain). Unset/empty means
     * images are streamed through the Worker `/img/*` route.
     */
    R2_PUBLIC_URL?: string;
  }
}

declare namespace App {
  interface Locals {
    admin?: import('./lib/auth').AdminSession;
  }
}

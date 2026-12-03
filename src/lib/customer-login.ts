export const EMAIL_LOGIN_TTL_MINUTES = 15;
const TOKEN_TTL_MS = EMAIL_LOGIN_TTL_MINUTES * 60 * 1000;

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  );
  return toHex(new Uint8Array(digest));
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toHex(bytes);
}

/** Creates a single-use, 15-minute email login token and stores only its hash. */
export async function createEmailLoginToken(input: {
  db: D1Database;
  email: string;
  now?: number;
}): Promise<{ token: string; nonce: string; expiresAt: string }> {
  const now = input.now ?? Date.now();
  const token = randomToken();
  const nonce = randomToken();
  const tokenHash = await hashToken(token);
  const nonceHash = await hashToken(nonce);
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + TOKEN_TTL_MS).toISOString();

  await input.db
    .prepare(
      `INSERT INTO customer_login_tokens (
         token_hash, email, nonce_hash, expires_at, created_at, used_at
       ) VALUES (?, ?, ?, ?, ?, NULL)`,
    )
    .bind(tokenHash, input.email, nonceHash, expiresAt, createdAt)
    .run();

  // Best-effort cleanup; login writes are cheap and infrequent.
  await input.db
    .prepare(`DELETE FROM customer_login_tokens WHERE expires_at < ?`)
    .bind(createdAt)
    .run()
    .catch(() => undefined);

  return { token, nonce, expiresAt };
}

/** Atomically consumes a token; a second click cannot sign in twice. */
export async function consumeEmailLoginToken(input: {
  db: D1Database;
  token: string;
  nonce: string;
  now?: number;
}): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/i.test(input.token) || !/^[a-f0-9]{64}$/i.test(input.nonce)) {
    return null;
  }
  const tokenHash = await hashToken(input.token);
  const nonceHash = await hashToken(input.nonce);
  const now = new Date(input.now ?? Date.now()).toISOString();
  const result = await input.db
    .prepare(
      `UPDATE customer_login_tokens
          SET used_at = ?
        WHERE token_hash = ? AND nonce_hash = ?
          AND used_at IS NULL AND expires_at > ?
        RETURNING email`,
    )
    .bind(now, tokenHash, nonceHash, now)
    .first<{ email: string }>();
  return result?.email ?? null;
}

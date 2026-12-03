import { parseCookieHeader } from './auth';

/**
 * Signed, HttpOnly customer sessions. Verification is pure HMAC work: no D1
 * read or write on normal requests. The signing key is derived from
 * ADMIN_PASSPHRASE, the only required secret, so no extra secret is needed.
 * Changing the passphrase invalidates every customer session.
 */

export const CUSTOMER_COOKIE_NAME = 'bd_customer';
export const CUSTOMER_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export interface CustomerSession {
  v: 1;
  id: number;
  email: string;
  name: string | null;
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

const CUSTOMER_SESSION_INFO = encoder.encode('bdcommerce/customer-session/v1');
const CUSTOMER_SESSION_SALT = encoder.encode('bdcommerce/customer-session-salt/v1');

async function signingKey(passphrase: string): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: CUSTOMER_SESSION_SALT,
      info: CUSTOMER_SESSION_INFO,
    },
    baseKey,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

function isSession(value: unknown): value is CustomerSession {
  if (typeof value !== 'object' || value === null) return false;
  const session = value as Partial<CustomerSession>;
  return (
    session.v === 1 &&
    typeof session.id === 'number' &&
    Number.isSafeInteger(session.id) &&
    session.id > 0 &&
    typeof session.email === 'string' &&
    (session.name === null || typeof session.name === 'string') &&
    typeof session.exp === 'number' &&
    Number.isFinite(session.exp)
  );
}

export async function createCustomerToken(input: {
  passphrase: string;
  session: Omit<CustomerSession, 'v' | 'exp'>;
  now?: number;
}): Promise<string> {
  const now = input.now ?? Date.now();
  const payload: CustomerSession = {
    v: 1,
    id: input.session.id,
    email: input.session.email,
    name: input.session.name,
    exp: Math.floor(now / 1000) + CUSTOMER_SESSION_TTL_SECONDS,
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await signingKey(input.passphrase);
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(encoded)),
  );
  return `${encoded}.${bytesToBase64Url(signature)}`;
}

export async function verifyCustomerToken(input: {
  passphrase: string;
  token: string | null | undefined;
  now?: number;
}): Promise<CustomerSession | null> {
  if (!input.token || !input.passphrase) return null;
  const separator = input.token.lastIndexOf('.');
  if (separator <= 0) return null;
  const payloadPart = input.token.slice(0, separator);
  const signaturePart = input.token.slice(separator + 1);
  if (!payloadPart || !signaturePart) return null;

  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = base64UrlToBytes(signaturePart);
  } catch {
    return null;
  }

  const key = await signingKey(input.passphrase);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    signature,
    encoder.encode(payloadPart),
  );
  if (!valid) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(base64UrlToBytes(payloadPart))) as unknown;
  } catch {
    return null;
  }
  if (!isSession(parsed)) return null;
  if (parsed.exp <= Math.floor((input.now ?? Date.now()) / 1000)) return null;
  return parsed;
}

export async function readCustomerSession(
  request: Request,
  env: Pick<Env, 'ADMIN_PASSPHRASE'>,
): Promise<CustomerSession | null> {
  const passphrase = env.ADMIN_PASSPHRASE ?? '';
  if (!passphrase) return null;
  const token = parseCookieHeader(request.headers.get('cookie'), CUSTOMER_COOKIE_NAME);
  return verifyCustomerToken({ passphrase, token });
}

export function serializeCustomerCookie(input: {
  token: string;
  secure: boolean;
}): string {
  const attributes = [
    `${CUSTOMER_COOKIE_NAME}=${input.token}`,
    'Path=/',
    `Max-Age=${CUSTOMER_SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (input.secure) attributes.push('Secure');
  return attributes.join('; ');
}

export function serializeClearedCustomerCookie(secure: boolean): string {
  const attributes = [
    `${CUSTOMER_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) attributes.push('Secure');
  return attributes.join('; ');
}

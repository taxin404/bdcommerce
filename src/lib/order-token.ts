const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ORDER_TOKEN_INFO = encoder.encode('bdcommerce/order-token/v1');
const ORDER_SALT_KEY = 'ip_hash_salt';

/** Fifteen minutes: long enough to survive a refresh, short enough to expire. */
export const ORDER_TOKEN_TTL_SECONDS = 15 * 60;

export function orderCookieName(number: string): string {
  return `ot_${number}`;
}

export function orderCookiePath(number: string): string {
  return `/order/${number}`;
}

interface OrderTokenPayload {
  v: 1;
  n: string;
  exp: number;
}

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

/** `ip_hash_salt` is stored as a JSON string (or a raw legacy string). */
export function parseSaltValue(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed === 'string' && parsed.trim().length >= 32) return parsed.trim();
  } catch {
    // Raw values are accepted below.
  }
  return value.trim().length >= 32 ? value.trim() : null;
}

export function saltFromRows(rows: { key: string; value: string }[]): string | null {
  return parseSaltValue(rows.find((row) => row.key === ORDER_SALT_KEY)?.value);
}

export async function readOrderSalt(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
    .bind(ORDER_SALT_KEY)
    .first<{ value: string }>();
  return parseSaltValue(row?.value);
}

async function deriveOrderKey(passphrase: string, salt: string): Promise<CryptoKey> {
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
      salt: encoder.encode(salt),
      info: ORDER_TOKEN_INFO,
    },
    baseKey,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

export async function createOrderToken(input: {
  passphrase: string;
  salt: string;
  number: string;
  now?: number;
}): Promise<string> {
  const now = input.now ?? Date.now();
  const payload: OrderTokenPayload = {
    v: 1,
    n: input.number,
    exp: Math.floor(now / 1000) + ORDER_TOKEN_TTL_SECONDS,
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await deriveOrderKey(input.passphrase, input.salt);
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(encoded)),
  );
  return `${encoded}.${bytesToBase64Url(signature)}`;
}

function isPayload(value: unknown): value is OrderTokenPayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Partial<OrderTokenPayload>;
  return (
    payload.v === 1 &&
    typeof payload.n === 'string' &&
    typeof payload.exp === 'number' &&
    Number.isFinite(payload.exp)
  );
}

export async function verifyOrderToken(input: {
  passphrase: string;
  salt: string;
  number: string;
  token: string | null | undefined;
  now?: number;
}): Promise<boolean> {
  if (!input.token) return false;

  const separator = input.token.lastIndexOf('.');
  if (separator <= 0) return false;
  const payloadPart = input.token.slice(0, separator);
  const signaturePart = input.token.slice(separator + 1);
  if (!payloadPart || !signaturePart) return false;

  let signatureBytes: Uint8Array<ArrayBuffer>;
  try {
    signatureBytes = base64UrlToBytes(signaturePart);
  } catch {
    return false;
  }

  const key = await deriveOrderKey(input.passphrase, input.salt);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    signatureBytes,
    encoder.encode(payloadPart),
  );
  if (!valid) return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(base64UrlToBytes(payloadPart))) as unknown;
  } catch {
    return false;
  }

  if (!isPayload(parsed)) return false;
  if (parsed.n !== input.number) return false;
  return parsed.exp > Math.floor((input.now ?? Date.now()) / 1000);
}

export function serializeOrderCookie(input: {
  name: string;
  value: string;
  path: string;
  secure: boolean;
}): string {
  const attributes = [
    `${input.name}=${input.value}`,
    `Path=${input.path}`,
    `Max-Age=${ORDER_TOKEN_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (input.secure) attributes.push('Secure');
  return attributes.join('; ');
}
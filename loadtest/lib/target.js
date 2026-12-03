/**
 * Load tests may only run against a throwaway `bdcommerce-ci-*` Worker.
 * Any other host is refused in the init context, before a request is sent.
 *
 * k6 v1.4 does not expose the WHATWG `URL` global, so this parser is
 * deliberately small and strict: https origin, optional single trailing slash.
 */

const HTTPS_ORIGIN = /^https:\/\/([^/?#@\s]+)\/?$/;
const ALLOWED_HOST = /^bdcommerce-ci-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev$/;

export function assertThrowawayUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error(
      'BASE_URL is required, for example https://bdcommerce-ci-load.<account>.workers.dev',
    );
  }
  if (raw.trim() !== raw) {
    throw new Error('BASE_URL must not contain leading or trailing whitespace');
  }

  if (raw.includes('@')) {
    throw new Error('Refusing to load test a URL with credentials');
  }

  const match = HTTPS_ORIGIN.exec(raw);
  if (!match) {
    throw new Error(
      'BASE_URL must be an https origin only (no path, query, fragment, or credentials)',
    );
  }

  const hostAndPort = match[1];
  if (hostAndPort.includes(':')) {
    throw new Error(`Refusing to load test ${raw}: explicit ports are not allowed`);
  }

  const hostname = hostAndPort.toLowerCase();
  if (!ALLOWED_HOST.test(hostname)) {
    throw new Error(
      `Refusing to load test ${hostname}: only bdcommerce-ci-*.workers.dev is allowed`,
    );
  }

  return `https://${hostname}`;
}

export function targetBaseUrl(env) {
  const source = env || (typeof __ENV !== 'undefined' ? __ENV : {});
  return assertThrowawayUrl(source.BASE_URL);
}

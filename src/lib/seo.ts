export const META_DESCRIPTION_MAX = 160;

/**
 * Search engines truncate long descriptions themselves, often mid-word. Do it
 * here at a word boundary so every page has the same, readable snippet.
 */
export function truncateMeta(value: string | null | undefined, max = META_DESCRIPTION_MAX): string {
  // Plain text only: tag-shaped text is dropped from meta attributes so a
  // description can never look like markup to a scanner or a social parser.
  const text = (value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;

  const cut = text.slice(0, max - 1);
  const boundary = cut.lastIndexOf(' ');
  const head = boundary > Math.floor(max * 0.6) ? cut.slice(0, boundary) : cut;
  return `${head.trimEnd()}…`;
}

/** Builds an absolute URL from a site-relative path that may include a query. */
export function absoluteUrl(path: string, origin: string): string {
  try {
    return new URL(path, origin).href;
  } catch {
    return origin;
  }
}

export interface AlternateLink {
  hreflang: string;
  href: string;
}

/**
 * hreflang alternates for the canonical URL. The canonical never carries
 * `?lang`, so the locale variants stay consistent with it.
 */
export function buildAlternates(
  canonical: string,
  available: readonly string[],
): AlternateLink[] {
  if (available.length < 2) return [];

  let base: URL;
  try {
    base = new URL(canonical);
  } catch {
    return [];
  }

  const links: AlternateLink[] = available.map((locale) => {
    const url = new URL(base);
    url.searchParams.set('lang', locale);
    return { hreflang: locale, href: url.href };
  });
  links.push({ hreflang: 'x-default', href: base.href });
  return links;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
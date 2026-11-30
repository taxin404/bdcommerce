export const STATIC_PAGE_SLUGS = ['about', 'delivery', 'returns'] as const;

export type StaticPageSlug = (typeof STATIC_PAGE_SLUGS)[number];

export function isStaticPageSlug(value: string): value is StaticPageSlug {
  return (STATIC_PAGE_SLUGS as readonly string[]).includes(value);
}

/** An empty page is not published, linked, or listed in the sitemap. */
export function hasStaticPageContent(
  content: { en: string; bn: string } | null | undefined,
): boolean {
  return Boolean(content && (content.en.trim() || content.bn.trim()));
}
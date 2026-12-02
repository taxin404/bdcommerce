import type { SiteConfig } from './config';
import type { Locale } from './i18n';
import { pickLocalized } from './locale';

export const STATIC_PAGE_SLUGS = ['about', 'delivery', 'returns'] as const;

export type StaticPageSlug = (typeof STATIC_PAGE_SLUGS)[number];

export interface StaticPageContent {
  en: string;
  bn: string;
}

export function isStaticPageSlug(value: string): value is StaticPageSlug {
  return (STATIC_PAGE_SLUGS as readonly string[]).includes(value);
}

/** An empty page is not published, linked, or listed in the sitemap. */
export function hasStaticPageContent(
  content: StaticPageContent | null | undefined,
): boolean {
  return Boolean(content && (content.en.trim() || content.bn.trim()));
}

/** The locale's text, falling back to the other language, or '' when empty. */
export function staticPageText(
  content: StaticPageContent | null | undefined,
  locale: Locale,
): string {
  if (!content || !hasStaticPageContent(content)) return '';
  return pickLocalized(content.en, content.bn, locale);
}

export function staticPageTitleKey(slug: StaticPageSlug): string {
  return `pages.${slug}.title`;
}

/** Pages that should appear in the footer menu and the sitemap. */
export function publishedStaticPages(
  config: Pick<SiteConfig, 'pages'>,
): StaticPageSlug[] {
  return STATIC_PAGE_SLUGS.filter((slug) => hasStaticPageContent(config.pages[slug]));
}
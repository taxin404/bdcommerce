import defaultConfig from '../../site.config';
import { t, type Locale } from './i18n';
import { imageUrl } from './image';
import { pickLocalized, resolveLocale } from './locale';
import { formatBdt, formatPlainNumber, toBanglaDigits } from './money';
import { normalizePhone } from './phone';
import {
  hasStaticPageContent,
  isStaticPageSlug,
  staticPageText,
  staticPageTitleKey,
} from './static-pages';
import type { HomeSection } from './sections';
import type {
  SnapshotConfig,
  SnapshotProduct,
  SnapshotVariant,
  StorefrontSnapshot,
} from './snapshot';

/**
 * Server-rendered read-only pages used while D1 is unavailable.
 *
 * These pages never touch the database, never include forms that write, and
 * always send `no-store`. They are intentionally plain: browsing and contact
 * links keep working, while ordering is paused and falls back to the saved
 * Messenger/WhatsApp/phone links.
 */

export interface DegradedPageInput {
  snapshot: StorefrontSnapshot;
  url: URL;
  locale: Locale;
  publicUrl: string;
}

const ORDERING_PATHS = ['/cart', '/checkout', '/orders', '/track'];
const ORDERING_PREFIXES = ['/order/', '/orders/'];

export function isOrderingPath(pathname: string): boolean {
  return (
    ORDERING_PATHS.includes(pathname) ||
    ORDERING_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

export function resolveDegradedLocale(
  snapshot: StorefrontSnapshot,
  url: URL,
  cookie: string | null | undefined,
): Locale {
  return resolveLocale(
    snapshot.config.locale.default,
    snapshot.config.locale.available,
    url.searchParams.get('lang'),
    cookie,
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}

function safeHref(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) {
    return value;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function toPhoneHref(value: string): string | null {
  const normalized = normalizePhone(value);
  if (normalized) return `tel:+88${normalized}`;
  const digits = value.replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : null;
}

function toWhatsAppHref(value: string | null | undefined, phone: string): string | null {
  const direct = safeHref(value);
  if (direct) return direct;
  const normalized = normalizePhone(phone);
  return normalized ? `https://wa.me/88${normalized}` : null;
}

function money(locale: Locale, config: SnapshotConfig, amount: number): string {
  return formatBdt(amount, {
    locale,
    symbol: config.currency.symbol,
    bnDigits: config.currency.bnDigits,
  });
}

function localized(
  en: string | null | undefined,
  bn: string | null | undefined,
  locale: Locale,
): string {
  return pickLocalized(en, bn, locale);
}

function shopName(config: SnapshotConfig, locale: Locale): string {
  return localized(config.name.en, config.name.bn, locale) || config.name.en;
}

function tagline(config: SnapshotConfig, locale: Locale): string {
  return localized(config.tagline.en, config.tagline.bn, locale) || config.tagline.en;
}

function langHref(url: URL, locale: Locale): string {
  const other: Locale = locale === 'bn' ? 'en' : 'bn';
  const next = new URL(url);
  next.searchParams.set('lang', other);
  return `${next.pathname}${next.search}`;
}

function styles(config: SnapshotConfig): string {
  return `
:root{--color-primary:${config.theme.primary};--color-accent:${config.theme.accent};--radius:${config.theme.radius};--font-family:${config.theme.font}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:#f8fafc;color:#0f172a;font-family:var(--font-family),system-ui,sans-serif;line-height:1.6}
a{color:inherit}
img{max-width:100%}
.wrap{width:100%;max-width:72rem;margin:0 auto;padding:0 1rem}
.banner{background:#fef3c7;color:#78350f;border-bottom:1px solid #fde68a;padding:.7rem 1rem;font-size:.875rem;text-align:center}
.banner a{margin-left:.4rem;font-weight:600;text-decoration:underline}
header{background:var(--color-primary);color:#fff}
header .wrap{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;padding-top:.9rem;padding-bottom:.9rem}
.brand{font-weight:700;font-size:1.15rem;text-decoration:none}
nav{display:flex;align-items:center;gap:1rem;font-size:.9rem}
main{padding:1.5rem 0 3rem}
h1,h2,h3{line-height:1.25}
h1{font-size:1.9rem;margin:0 0 .5rem}
h2{font-size:1.3rem;margin:0 0 .75rem}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
@media(min-width:640px){.grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:1024px){.grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:var(--radius);overflow:hidden}
.product a{text-decoration:none}
.product img{display:block;aspect-ratio:1;width:100%;object-fit:cover;background:#f1f5f9}
.product .body{padding:.75rem}
.product h3{font-size:.925rem;margin:0 0 .35rem;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.price{font-weight:600;color:var(--color-primary);margin:0}
.compare{color:#64748b;font-size:.8rem;text-decoration:line-through;margin-left:.35rem}
.muted{color:#64748b;font-size:.85rem}
.hero{background:var(--color-primary);color:#fff;border-radius:var(--radius);padding:2.5rem 1.5rem;margin-bottom:1.5rem}
.hero p{margin:.5rem 0 0;opacity:.9}
.button{display:inline-block;background:#fff;color:var(--color-primary);padding:.55rem 1rem;border-radius:var(--radius);font-weight:600;text-decoration:none;margin-top:1rem}
.chips{display:flex;gap:.5rem;flex-wrap:wrap;margin:1rem 0}
.chip{border:1px solid #cbd5e1;border-radius:999px;padding:.3rem .75rem;text-decoration:none;font-size:.85rem;background:#fff}
.chip.active{background:var(--color-primary);color:#fff;border-color:var(--color-primary)}
.search{display:flex;gap:.5rem;flex-wrap:wrap;margin:1rem 0}
.search input{flex:1 1 18rem;padding:.6rem .8rem;border:1px solid #cbd5e1;border-radius:var(--radius);font:inherit}
.search button{padding:.6rem 1rem;border:0;border-radius:var(--radius);background:var(--color-primary);color:#fff;font:inherit;font-weight:600;cursor:pointer}
.notice{background:#fff7ed;border:1px solid #fed7aa;border-radius:var(--radius);padding:1rem;margin:1.5rem 0}
.notice h2{font-size:1.1rem;margin:0 0 .35rem}
.notice p{margin:0}
.notice .actions{display:flex;gap:.75rem;flex-wrap:wrap;margin-top:.75rem}
.notice .actions a{text-decoration:underline;font-weight:600}
.badge{display:inline-block;background:var(--color-accent);color:#fff;border-radius:999px;padding:.15rem .55rem;font-size:.7rem;font-weight:700;text-transform:uppercase}
.breadcrumb{display:flex;gap:.5rem;font-size:.85rem;color:#64748b;margin-bottom:1rem;flex-wrap:wrap}
.product-detail{display:grid;gap:1.5rem}
@media(min-width:768px){.product-detail{grid-template-columns:1.1fr .9fr}}
.product-images{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
.product-images img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:var(--radius);background:#f1f5f9}
.product-images img:first-child{grid-column:1/-1}
.description{white-space:normal;margin-top:1rem}
.variants{list-style:none;padding:0;margin:1rem 0}
.variants li{display:flex;justify-content:space-between;gap:1rem;border-top:1px solid #e2e8f0;padding:.5rem 0;font-size:.9rem}
.attributes{display:grid;grid-template-columns:auto 1fr;gap:.35rem 1rem;font-size:.9rem;margin:1rem 0}
.attributes dt{color:#64748b}
.attributes dd{margin:0}
footer{border-top:1px solid #e2e8f0;padding:1.5rem 0;color:#475569;font-size:.85rem}
footer a{display:inline-block;margin:0 1rem .4rem 0}
footer .more{margin-top:.75rem;color:#64748b}
`;
}

function header(
  config: SnapshotConfig,
  locale: Locale,
  url: URL,
): string {
  const other: Locale = locale === 'bn' ? 'en' : 'bn';
  return `<header><div class="wrap">
    <a class="brand" href="/">${escapeHtml(shopName(config, locale))}</a>
    <nav>
      <a href="/">${escapeHtml(t(locale, 'common.home'))}</a>
      <a href="/shop">${escapeHtml(t(locale, 'common.shop'))}</a>
      <a href="${escapeAttr(langHref(url, locale))}" hreflang="${other}">${other === 'bn' ? 'বাংলা' : 'English'}</a>
    </nav>
  </div></header>`;
}

function footer(config: SnapshotConfig, locale: Locale): string {
  const links: string[] = [];
  for (const slug of ['about', 'delivery', 'returns'] as const) {
    if (!hasStaticPageContent(config.pages[slug])) continue;
    links.push(
      `<a href="/page/${slug}">${escapeHtml(t(locale, staticPageTitleKey(slug)))}</a>`,
    );
  }

  if (config.contact.phone) {
    const href = toPhoneHref(config.contact.phone);
    if (href) {
      links.push(
        `<a href="${escapeAttr(href)}">${escapeHtml(config.contact.phone)}</a>`,
      );
    }
  }
  if (config.contact.email) {
    links.push(
      `<a href="mailto:${escapeAttr(config.contact.email)}">${escapeHtml(config.contact.email)}</a>`,
    );
  }

  const socials = [
    [config.social.facebook, 'Facebook'],
    [config.social.messenger, t(locale, 'storefront.messenger')],
    [config.social.whatsapp, t(locale, 'storefront.whatsapp')],
    [config.social.instagram, 'Instagram'],
  ] as const;
  for (const [value, label] of socials) {
    const href = safeHref(value);
    if (href) {
      links.push(
        `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
      );
    }
  }

  const address = localized(
    config.contact.address.en,
    config.contact.address.bn,
    locale,
  );

  return `<footer><div class="wrap">
    <div>${links.join('')}</div>
    ${address ? `<p>${escapeHtml(address)}</p>` : ''}
    <p class="more">${escapeHtml(t(locale, 'offline.savedCatalog'))} · ${escapeHtml(t(locale, 'offline.readOnly'))}</p>
  </div></footer>`;
}

function layout(input: {
  snapshot: StorefrontSnapshot;
  url: URL;
  locale: Locale;
  title: string;
  body: string;
  status?: number;
  banner?: boolean;
}): Response {
  const { snapshot, url, locale, title, body } = input;
  const config = snapshot.config;
  const retryHref = `${url.pathname}${url.search}`;
  const banner = input.banner === false
    ? ''
    : `<div class="banner" role="status">
        <strong>${escapeHtml(t(locale, 'offline.bannerTitle'))}</strong>
        ${escapeHtml(t(locale, 'offline.bannerText'))}
        <a href="${escapeAttr(retryHref)}">${escapeHtml(t(locale, 'offline.retry'))}</a>
      </div>`;

  const html = `<!doctype html>
<html lang="${locale}" data-theme="${escapeAttr(config.theme.preset)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="${escapeAttr(config.theme.primary)}">
<title>${escapeHtml(title)} · ${escapeHtml(shopName(config, locale))}</title>
<style>${styles(config)}</style>
</head>
<body>
${banner}
${header(config, locale, url)}
<main class="wrap">${body}</main>
${footer(config, locale)}
</body>
</html>`;

  return htmlResponse(html, input.status ?? 200);
}

function htmlResponse(html: string, status: number): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  };
  if (status >= 500) headers['Retry-After'] = '30';
  return new Response(html, { status, headers });
}

function productCard(
  product: SnapshotProduct,
  locale: Locale,
  config: SnapshotConfig,
  publicUrl: string,
): string {
  const title = localized(product.title, product.title_bn, locale);
  const image = product.images[0]
    ? imageUrl(product.images[0].r2_key, 'thumb', publicUrl)
    : '/placeholder.svg';
  const prices = product.variants
    .map((variant) => variant.price ?? product.price)
    .filter((price) => Number.isFinite(price));
  const minPrice = prices.length ? Math.min(...prices) : product.price;
  const showFrom = minPrice !== product.price;
  const compareAt = product.compare_at_price;

  return `<article class="card product">
    <a href="/p/${escapeAttr(product.slug)}" aria-hidden="true" tabindex="-1">
      <img src="${escapeAttr(image)}" alt="" width="400" height="400" loading="lazy" decoding="async">
    </a>
    <div class="body">
      ${product.featured ? `<span class="badge">${escapeHtml(t(locale, 'storefront.featured'))}</span>` : ''}
      <h3><a href="/p/${escapeAttr(product.slug)}">${escapeHtml(title)}</a></h3>
      <p class="price">
        ${showFrom ? `<span class="muted">${escapeHtml(t(locale, 'storefront.from'))}</span> ` : ''}
        ${escapeHtml(money(locale, config, minPrice))}
        ${compareAt !== null && compareAt > minPrice ? `<span class="compare">${escapeHtml(money(locale, config, compareAt))}</span>` : ''}
      </p>
    </div>
  </article>`;
}

function productGrid(
  products: SnapshotProduct[],
  locale: Locale,
  config: SnapshotConfig,
  publicUrl: string,
): string {
  if (!products.length) {
    return `<p class="muted">${escapeHtml(t(locale, 'storefront.noProducts'))}</p>`;
  }
  return `<div class="grid">${products
    .map((product) => productCard(product, locale, config, publicUrl))
    .join('')}</div>`;
}

function sectionText(
  section: { title?: { en: string; bn: string }; text?: { en: string; bn: string } },
  locale: Locale,
): { title: string; text: string } {
  return {
    title: localized(section.title?.en, section.title?.bn, locale),
    text: localized(section.text?.en, section.text?.bn, locale),
  };
}

function renderHome(input: DegradedPageInput): string {
  const { snapshot, locale, publicUrl } = input;
  const config = snapshot.config;
  const categories = snapshot.categories.filter((category) => category.parent_id === null);
  const newest = [...snapshot.products].sort((first, second) => second.id - first.id);
  const featured = snapshot.products.filter((product) => product.featured === 1);
  let heroSeen = false;

  const fallbackSections: HomeSection[] = [
    { type: 'hero' },
    { type: 'categories' },
    { type: 'featured' },
    { type: 'new' },
  ];
  const sections: HomeSection[] = snapshot.sections.length
    ? snapshot.sections
    : fallbackSections;

  const rendered = sections.map((section) => {
    const text = sectionText(section, locale);
    switch (section.type) {
      case 'announcement': {
        return `<div class="notice"><p><strong>${escapeHtml(text.text || tagline(config, locale))}</strong></p></div>`;
      }
      case 'hero': {
        const tag = heroSeen ? 'h2' : 'h1';
        heroSeen = true;
        const href = safeHref(section.href) ?? '/shop';
        return `<section class="hero">
          <${tag}>${escapeHtml(text.title || shopName(config, locale))}</${tag}>
          <p>${escapeHtml(text.text || tagline(config, locale))}</p>
          <a class="button" href="${escapeAttr(href)}">${escapeHtml(t(locale, 'storefront.shopNow'))}</a>
        </section>`;
      }
      case 'categories': {
        if (!categories.length) return '';
        return `<section>
          <h2>${escapeHtml(text.title || t(locale, 'storefront.categories'))}</h2>
          <div class="chips">${categories
            .slice(0, 12)
            .map(
              (category) =>
                `<a class="chip" href="/shop?category=${escapeAttr(category.slug)}">${escapeHtml(localized(category.name, category.name_bn, locale))}</a>`,
            )
            .join('')}</div>
        </section>`;
      }
      case 'featured': {
        return `<section>
          <h2>${escapeHtml(text.title || t(locale, 'storefront.featured'))}</h2>
          ${productGrid(featured.slice(0, 8), locale, config, publicUrl)}
        </section>`;
      }
      case 'new': {
        return `<section>
          <h2>${escapeHtml(text.title || t(locale, 'storefront.newArrivals'))}</h2>
          ${productGrid(newest.slice(0, 8), locale, config, publicUrl)}
        </section>`;
      }
      case 'banner': {
        const image = safeHref(section.image);
        return `<section class="card" style="margin:1.5rem 0">
          ${image ? `<img src="${escapeAttr(image)}" alt="" loading="lazy" style="width:100%;max-height:22rem;object-fit:cover">` : ''}
          <div style="padding:1.25rem">
            <h2>${escapeHtml(text.title || shopName(config, locale))}</h2>
            ${text.text ? `<p>${escapeHtml(text.text)}</p>` : ''}
          </div>
        </section>`;
      }
      case 'trust': {
        const items = section.items?.length
          ? section.items.map((item) => ({
              title: localized(item.title.en, item.title.bn, locale),
              text: localized(item.text?.en, item.text?.bn, locale),
            }))
          : [
              {
                title: t(locale, 'storefront.trustDelivery'),
                text: t(locale, 'storefront.trustDeliveryText'),
              },
              {
                title: t(locale, 'storefront.trustQuality'),
                text: t(locale, 'storefront.trustQualityText'),
              },
              {
                title: t(locale, 'storefront.trustSupport'),
                text: t(locale, 'storefront.trustSupportText'),
              },
            ];
        return `<section>
          <h2>${escapeHtml(text.title || shopName(config, locale))}</h2>
          <div class="grid">${items
            .map(
              (item) =>
                `<div class="card" style="padding:1rem"><h3>${escapeHtml(item.title)}</h3><p class="muted">${escapeHtml(item.text)}</p></div>`,
            )
            .join('')}</div>
        </section>`;
      }
      case 'testimonials':
      case 'faq': {
        const items = section.items ?? [];
        if (!items.length) return '';
        const title =
          text.title ||
          t(
            locale,
            section.type === 'testimonials'
              ? 'storefront.testimonials'
              : 'storefront.faq',
          );
        return `<section>
          <h2>${escapeHtml(title)}</h2>
          <div class="grid">${items
            .map(
              (item) =>
                `<div class="card" style="padding:1rem"><h3>${escapeHtml(localized(item.title.en, item.title.bn, locale))}</h3>${item.text ? `<p class="muted">${escapeHtml(localized(item.text.en, item.text.bn, locale))}</p>` : ''}</div>`,
            )
            .join('')}</div>
        </section>`;
      }
      default:
        return '';
    }
  });

  return rendered.join('\n');
}

interface ShopQuery {
  q: string;
  category: string | null;
  sort: 'new' | 'price-asc' | 'price-desc';
  featured: boolean;
}

function parseShopQuery(url: URL): ShopQuery {
  const sortValue = url.searchParams.get('sort');
  const sort =
    sortValue === 'price-asc' || sortValue === 'price-desc' ? sortValue : 'new';
  return {
    q: (url.searchParams.get('q') ?? '').trim().slice(0, 100),
    category: url.searchParams.get('category'),
    sort,
    featured: url.searchParams.get('featured') === '1',
  };
}

function shopHref(
  query: ShopQuery,
  overrides: Partial<ShopQuery> = {},
): string {
  const value = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (value.q) params.set('q', value.q);
  if (value.category) params.set('category', value.category);
  if (value.sort !== 'new') params.set('sort', value.sort);
  if (value.featured) params.set('featured', '1');
  const search = params.toString();
  return `/shop${search ? `?${search}` : ''}`;
}

function renderShop(input: DegradedPageInput): string {
  const { snapshot, url, locale, publicUrl } = input;
  const config = snapshot.config;
  const query = parseShopQuery(url);
  const categories = snapshot.categories;
  const selected = query.category
    ? categories.find((category) => category.slug === query.category)
    : undefined;
  const categoryIds = selected
    ? new Set([
        selected.id,
        ...categories
          .filter((category) => category.parent_id === selected.id)
          .map((category) => category.id),
      ])
    : null;

  const needle = query.q.toLowerCase();
  let products = snapshot.products.filter((product) => {
    if (query.featured && product.featured !== 1) return false;
    if (categoryIds && !categoryIds.has(product.category_id ?? -1)) return false;
    if (!needle) return true;
    return `${product.title} ${product.title_bn ?? ''}`.toLowerCase().includes(needle);
  });

  products = [...products].sort((first, second) => {
    if (query.sort === 'price-asc') {
      return first.price - second.price || second.id - first.id;
    }
    if (query.sort === 'price-desc') {
      return second.price - first.price || second.id - first.id;
    }
    return second.id - first.id;
  });

  const total = products.length;
  const visible = products.slice(0, 24);
  const heading = query.q
    ? t(locale, 'storefront.searchResults', { query: query.q })
    : selected
      ? localized(selected.name, selected.name_bn, locale)
      : t(locale, 'storefront.allProducts');

  const chips = [
    `<a class="chip ${query.category ? '' : 'active'}" href="${escapeAttr(shopHref(query, { category: null }))}">${escapeHtml(t(locale, 'storefront.all'))}</a>`,
    ...categories
      .filter((category) => category.parent_id === null)
      .map(
        (category) =>
          `<a class="chip ${query.category === category.slug ? 'active' : ''}" href="${escapeAttr(shopHref(query, { category: category.slug }))}">${escapeHtml(localized(category.name, category.name_bn, locale))}</a>`,
      ),
  ].join('');

  const sortLinks = [
    ['new', 'storefront.sortNew'],
    ['price-asc', 'storefront.sortPriceAsc'],
    ['price-desc', 'storefront.sortPriceDesc'],
  ]
    .map(
      ([sort, key]) =>
        `<a class="chip ${query.sort === sort ? 'active' : ''}" href="${escapeAttr(shopHref(query, { sort: sort as ShopQuery['sort'] }))}">${escapeHtml(t(locale, key))}</a>`,
    )
    .join('');

  const count = formatPlainNumber(total, locale, config.currency.bnDigits);

  return `<h1>${escapeHtml(heading)}</h1>
    <form class="search" method="get" action="/shop" role="search">
      <input type="search" name="q" value="${escapeAttr(query.q)}" placeholder="${escapeAttr(t(locale, 'storefront.searchPlaceholder'))}" aria-label="${escapeAttr(t(locale, 'common.search'))}">
      ${query.category ? `<input type="hidden" name="category" value="${escapeAttr(query.category)}">` : ''}
      ${query.sort !== 'new' ? `<input type="hidden" name="sort" value="${escapeAttr(query.sort)}">` : ''}
      <button type="submit">${escapeHtml(t(locale, 'common.search'))}</button>
    </form>
    <div class="chips">${chips}</div>
    <div class="chips">${sortLinks}</div>
    <p class="muted">${escapeHtml(t(locale, 'storefront.showing', { count }))}</p>
    ${productGrid(visible, locale, config, publicUrl)}
    ${total > visible.length ? `<p class="muted" style="margin-top:1rem">${escapeHtml(t(locale, 'offline.moreProducts'))}</p>` : ''}`;
}

function stockLabel(
  product: SnapshotProduct,
  variant: SnapshotVariant,
  config: SnapshotConfig,
  locale: Locale,
): string {
  if (!config.features.stockTracking || product.track_stock !== 1) {
    return t(locale, 'storefront.inStock');
  }
  if (variant.stock <= 0) return t(locale, 'storefront.outOfStock');
  if (variant.stock <= config.inventory.lowStockThreshold) {
    return t(locale, 'storefront.lowStock', {
      count:
        config.currency.bnDigits && locale === 'bn'
          ? toBanglaDigits(variant.stock)
          : variant.stock,
    });
  }
  return t(locale, 'storefront.inStock');
}

function parseAttributes(raw: string | null): Array<[string, string]> {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return [];
    return Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [
      key,
      String(value),
    ]);
  } catch {
    return [];
  }
}

function fallbackLinks(
  config: SnapshotConfig,
  locale: Locale,
  message?: string,
): string {
  const links: string[] = [];
  const messenger = safeHref(config.social.messenger);
  if (messenger) {
    links.push(
      `<a href="${escapeAttr(messenger)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t(locale, 'checkout.fallbackMessenger'))}</a>`,
    );
  }
  const whatsapp = toWhatsAppHref(config.social.whatsapp, config.contact.phone);
  if (whatsapp) {
    links.push(
      `<a href="${escapeAttr(whatsapp)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t(locale, 'checkout.fallbackWhatsapp'))}</a>`,
    );
  }
  const phone = config.contact.phone ? toPhoneHref(config.contact.phone) : null;
  if (phone) {
    links.push(
      `<a href="${escapeAttr(phone)}">${escapeHtml(t(locale, 'checkout.fallbackCall'))}</a>`,
    );
  }
  return links.length
    ? `<div class="actions">${links.join('')}</div>`
    : message
      ? `<p class="muted">${escapeHtml(message)}</p>`
      : '';
}

function renderProduct(input: DegradedPageInput, slug: string): Response {
  const { snapshot, locale, publicUrl } = input;
  const config = snapshot.config;
  const product = snapshot.products.find((item) => item.slug === slug);
  if (!product) {
    return notFound(input, t(locale, 'offline.productMissing'));
  }

  const title = localized(product.title, product.title_bn, locale);
  const description = localized(product.description, product.description_bn, locale);
  const category = product.category_id
    ? snapshot.categories.find((item) => item.id === product.category_id)
    : undefined;
  const images = product.images;
  const prices = product.variants
    .map((variant) => variant.price ?? product.price)
    .filter((price) => Number.isFinite(price));
  const displayPrice = prices.length ? Math.min(...prices) : product.price;

  const imageHtml = images.length
    ? `<div class="product-images">${images
        .slice(0, 5)
        .map(
          (image) =>
            `<img src="${escapeAttr(imageUrl(image.r2_key, 'md', publicUrl))}" alt="${escapeAttr(image.alt ?? title)}" loading="lazy" decoding="async">`,
        )
        .join('')}</div>`
    : `<div class="product-images"><img src="/placeholder.svg" alt="" width="800" height="800"></div>`;

  const variants = product.variants.length
    ? `<ul class="variants">${product.variants
        .map(
          (variant) =>
            `<li><span>${escapeHtml(variant.title)}${variant.sku ? ` <span class="muted">(${escapeHtml(variant.sku)})</span>` : ''}</span><span>${escapeHtml(money(locale, config, variant.price ?? product.price))} · ${escapeHtml(stockLabel(product, variant, config, locale))}</span></li>`,
        )
        .join('')}</ul>`
    : '';

  const attributes = parseAttributes(product.attributes);
  const attributesHtml = attributes.length
    ? `<dl class="attributes">${attributes
        .map(
          ([key, value]) =>
            `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`,
        )
        .join('')}</dl>`
    : '';

  const body = `<div class="breadcrumb">
      <a href="/">${escapeHtml(t(locale, 'storefront.breadcrumbHome'))}</a>
      <span>/</span>
      <a href="/shop">${escapeHtml(t(locale, 'storefront.breadcrumbShop'))}</a>
      ${category ? `<span>/</span><a href="/shop?category=${escapeAttr(category.slug)}">${escapeHtml(localized(category.name, category.name_bn, locale))}</a>` : ''}
    </div>
    <div class="product-detail">
      <div>${imageHtml}</div>
      <div>
        ${product.featured ? `<span class="badge">${escapeHtml(t(locale, 'storefront.featured'))}</span>` : ''}
        <h1>${escapeHtml(title)}</h1>
        <p class="price" style="font-size:1.35rem">
          ${escapeHtml(money(locale, config, displayPrice))}
          ${product.compare_at_price !== null && product.compare_at_price > displayPrice ? `<span class="compare">${escapeHtml(money(locale, config, product.compare_at_price))}</span>` : ''}
        </p>
        ${description ? `<div class="description">${escapeHtml(description).replace(/\n/g, '<br>')}</div>` : ''}
        ${variants}
        ${attributesHtml}
      </div>
    </div>
    <div class="notice">
      <h2>${escapeHtml(t(locale, 'offline.orderTitle'))}</h2>
      <p>${escapeHtml(t(locale, 'offline.orderText'))}</p>
      ${fallbackLinks(config, locale)}
    </div>`;

  return layout({
    snapshot,
    url: input.url,
    locale,
    title,
    body,
  });
}

function renderStatic(input: DegradedPageInput, slug: string): Response {
  const { snapshot, locale } = input;
  const config = snapshot.config;
  if (!isStaticPageSlug(slug) || !hasStaticPageContent(config.pages[slug])) {
    return notFound(input, t(locale, 'errors.notFound'));
  }

  const title = t(locale, staticPageTitleKey(slug));
  const text = staticPageText(config.pages[slug], locale);
  return layout({
    snapshot,
    url: input.url,
    locale,
    title,
    body: `<article class="card" style="padding:1.5rem">
      <h1>${escapeHtml(title)}</h1>
      <div style="white-space:pre-line">${escapeHtml(text)}</div>
    </article>`,
  });
}

function renderOrdering(input: DegradedPageInput): Response {
  const { snapshot, locale } = input;
  const config = snapshot.config;
  const body = `<div class="notice" style="margin-top:2rem">
      <h1 style="font-size:1.5rem">${escapeHtml(t(locale, 'offline.orderTitle'))}</h1>
      <p>${escapeHtml(t(locale, 'offline.orderText'))}</p>
      ${fallbackLinks(config, locale)}
      <p style="margin-top:1rem"><a href="/shop">${escapeHtml(t(locale, 'storefront.breadcrumbShop'))}</a></p>
    </div>`;
  return layout({
    snapshot,
    url: input.url,
    locale,
    title: t(locale, 'offline.orderTitle'),
    body,
    status: 503,
  });
}

function notFound(input: DegradedPageInput, message: string): Response {
  return layout({
    snapshot: input.snapshot,
    url: input.url,
    locale: input.locale,
    title: t(input.locale, 'errors.notFound'),
    status: 404,
    body: `<div class="notice"><h1 style="font-size:1.5rem">${escapeHtml(t(input.locale, 'errors.notFound'))}</h1><p>${escapeHtml(message)}</p><p><a href="/shop">${escapeHtml(t(input.locale, 'storefront.breadcrumbShop'))}</a></p></div>`,
  });
}

/** Render the saved storefront page for the current URL. */
export function renderDegradedPage(input: DegradedPageInput): Response {
  const pathname = input.url.pathname;

  if (pathname === '/') {
    return layout({
      snapshot: input.snapshot,
      url: input.url,
      locale: input.locale,
      title: tagline(input.snapshot.config, input.locale),
      body: renderHome(input),
    });
  }

  if (pathname === '/shop') {
    return layout({
      snapshot: input.snapshot,
      url: input.url,
      locale: input.locale,
      title: t(input.locale, 'storefront.breadcrumbShop'),
      body: renderShop(input),
    });
  }

  const productMatch = /^\/p\/([a-z0-9-]{1,100})$/.exec(pathname);
  if (productMatch) return renderProduct(input, productMatch[1]!);

  const pageMatch = /^\/page\/([a-z0-9-]{1,40})$/.exec(pathname);
  if (pageMatch) return renderStatic(input, pageMatch[1]!);

  if (isOrderingPath(pathname)) return renderOrdering(input);

  return notFound(input, t(input.locale, 'errors.notFound'));
}

/** Used when D1 is down and no snapshot exists yet. */
export function renderUnavailableResponse(
  locale: Locale = 'en',
  config: SnapshotConfig = defaultConfig,
): Response {
  const links = fallbackLinks(config, locale);
  const html = `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(t(locale, 'offline.noSnapshotTitle'))} · ${escapeHtml(shopName(config, locale))}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,sans-serif}
main{max-width:34rem;margin:2rem;padding:2rem;background:#fff;border:1px solid #e2e8f0;border-radius:1rem}
h1{margin:0 0 .75rem;font-size:1.4rem;color:#0f766e}
p{margin:.5rem 0}
a{color:#0f766e}
main a{margin-right:1rem}
</style>
</head>
<body><main>
<h1>${escapeHtml(t(locale, 'offline.noSnapshotTitle'))}</h1>
<p>${escapeHtml(t(locale, 'offline.noSnapshotText'))}</p>
${links || `<p><a href="/">${escapeHtml(t(locale, 'offline.retry'))}</a></p>`}
</main></body></html>`;
  return htmlResponse(html, 503);
}

/** Admin pages get a clear notice instead of an unhandled D1 error. */
export function renderAdminUnavailableResponse(locale: Locale = 'en'): Response {
  const html = `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(t(locale, 'offline.adminTitle'))}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font:16px/1.6 system-ui,sans-serif}
main{max-width:38rem;margin:2rem;padding:2rem;background:#fff;border:1px solid #e2e8f0;border-radius:1rem}
h1{margin:0 0 .75rem;font-size:1.4rem;color:#b45309}
p{margin:.5rem 0}
a{color:#0f766e}
</style>
</head>
<body><main>
<h1>${escapeHtml(t(locale, 'offline.adminTitle'))}</h1>
<p>${escapeHtml(t(locale, 'offline.adminText'))}</p>
<p><a href="">${escapeHtml(t(locale, 'offline.retry'))}</a> · <a href="/">${escapeHtml(t(locale, 'admin.backToShop'))}</a></p>
</main></body></html>`;
  return htmlResponse(html, 503);
}

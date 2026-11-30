import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { buildSitemapEntries, buildSitemapXml, SITEMAP_CACHE_SECONDS } from '../lib/sitemap';
import { loadStorefront } from '../lib/storefront';

interface SitemapCache {
  origin: string;
  at: number;
  xml: string;
}

/** Per-isolate cache in front of the edge cache; both live for one hour. */
let cache: SitemapCache | null = null;

function xmlResponse(xml: string): Response {
  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': `public, max-age=${SITEMAP_CACHE_SECONDS}, s-maxage=${SITEMAP_CACHE_SECONDS}`,
    },
  });
}

export const GET: APIRoute = async ({ url }) => {
  const now = Date.now();
  if (cache && cache.origin === url.origin && now - cache.at < SITEMAP_CACHE_SECONDS * 1_000) {
    return xmlResponse(cache.xml);
  }

  const { config } = await loadStorefront(env.DB);
  const entries = await buildSitemapEntries(env.DB, config, url.origin);
  const xml = buildSitemapXml(entries);
  cache = { origin: url.origin, at: now, xml };
  return xmlResponse(xml);
};
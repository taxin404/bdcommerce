import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { buildSitemapEntries, buildSitemapXml, SITEMAP_CACHE_SECONDS } from '../lib/sitemap';
import { loadStorefront } from '../lib/storefront';

function xmlResponse(xml: string): Response {
  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': `public, max-age=${SITEMAP_CACHE_SECONDS}, s-maxage=${SITEMAP_CACHE_SECONDS}`,
    },
  });
}

export const GET: APIRoute = async ({ url }) => {
  // Caching is left to the edge/browser via Cache-Control, so an admin edit is
  // visible as soon as the cache entry expires; an explicit sitemap purge is deferred (BACKLOG).
  const { config } = await loadStorefront(env.DB);
  const entries = await buildSitemapEntries(env.DB, config, url.origin);
  return xmlResponse(buildSitemapXml(entries));
};
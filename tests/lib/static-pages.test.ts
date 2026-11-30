import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadAdminSettings, saveSettings, settingsUpdateSchema } from '../../src/lib/admin-settings';
import { defaultConfig, siteConfigSchema } from '../../src/lib/config';
import {
  hasStaticPageContent,
  isStaticPageSlug,
  publishedStaticPages,
  staticPageText,
  staticPageTitleKey,
} from '../../src/lib/static-pages';
import { createTestDb } from '../helpers/d1-sqlite';

describe('static pages', () => {
  it('accepts only the known page slugs', () => {
    expect(isStaticPageSlug('about')).toBe(true);
    expect(isStaticPageSlug('delivery')).toBe(true);
    expect(isStaticPageSlug('returns')).toBe(true);
    expect(isStaticPageSlug('contact')).toBe(false);
    expect(isStaticPageSlug('../admin')).toBe(false);
  });

  it('treats whitespace-only pages as unpublished', () => {
    expect(hasStaticPageContent({ en: '', bn: '   ' })).toBe(false);
    expect(hasStaticPageContent({ en: 'About', bn: '' })).toBe(true);
    expect(hasStaticPageContent(null)).toBe(false);
  });

  it('picks the locale text and falls back to the other language', () => {
    expect(staticPageText({ en: 'About', bn: 'সম্পর্কে' }, 'bn')).toBe('সম্পর্কে');
    expect(staticPageText({ en: 'About', bn: 'সম্পর্কে' }, 'en')).toBe('About');
    expect(staticPageText({ en: 'About', bn: '' }, 'bn')).toBe('About');
    expect(staticPageText({ en: '', bn: '' }, 'en')).toBe('');
  });

  it('lists only published pages', () => {
    expect(
      publishedStaticPages({
        pages: {
          about: { en: 'About', bn: '' },
          delivery: { en: '', bn: '' },
          returns: { en: '', bn: 'ফেরত' },
        },
      }),
    ).toEqual(['about', 'returns']);
  });

  it('maps titles to i18n keys', () => {
    expect(staticPageTitleKey('about')).toBe('pages.about.title');
    expect(staticPageTitleKey('returns')).toBe('pages.returns.title');
  });

  it('stores markup as plain text, never as HTML', () => {
    const parsed = siteConfigSchema.parse({
      ...defaultConfig,
      pages: {
        about: { en: '<script>alert(1)</script>', bn: '' },
        delivery: { en: '', bn: '' },
        returns: { en: '', bn: '' },
      },
    });
    expect(parsed.pages.about.en).toBe('<script>alert(1)</script>');
  });

  it('renders the body through Astro escaping, not set:html', () => {
    const page = readFileSync('src/pages/page/[slug].astro', 'utf8');
    expect(page).not.toContain('set:html');
    expect(page).toContain('{text}');
    expect(page).toContain('whitespace-pre-line');
  });

  it('round-trips page text through the settings table', async () => {
    const environment = createTestDb();
    try {
      const input = settingsUpdateSchema.parse({
        pages: {
          about: { en: '<b>About</b>', bn: 'সম্পর্কে' },
          delivery: { en: '', bn: '' },
          returns: { en: '', bn: '' },
        },
      });
      await saveSettings(environment.db, input);
      const { config } = await loadAdminSettings(environment.db);
      expect(config.pages.about.en).toBe('<b>About</b>');
      expect(config.pages.about.bn).toBe('সম্পর্কে');
      expect(config.pages.delivery.en).toBe('');
    } finally {
      environment.close();
    }
  });
});
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import siteConfig from '../../site.config';
import {
  contrastRatio,
  parseHexColor,
  parseThemeVariables,
  type Rgb,
} from '../../src/lib/contrast';

const AA_NORMAL = 4.5;
const THEME_FILES = ['clean', 'bold', 'soft', 'dark'] as const;

function hex(value: string): Rgb {
  const color = parseHexColor(value);
  if (!color) throw new Error(`Not a hex colour: ${value}`);
  return color;
}

function palette(theme: (typeof THEME_FILES)[number]): Record<string, Rgb> {
  const css = readFileSync(`src/themes/${theme}.css`, 'utf8');
  const vars = parseThemeVariables(css);
  const primary = siteConfig.theme.primary;
  const accent = siteConfig.theme.accent;

  const resolve = (value: string): string =>
    value === 'var(--color-primary)' ? primary : value;

  return {
    bg: hex(vars.bg!),
    surface: hex(vars.surface!),
    text: hex(vars.text!),
    muted: hex(vars.muted!),
    primaryText: hex(resolve(vars['primary-text']!)),
    primary: hex(primary),
    primaryContrast: hex(vars['primary-contrast']!),
    accent: hex(accent),
    accentContrast: hex(vars['accent-contrast']!),
    success: hex(vars.success!),
    warning: hex(vars.warning!),
    danger: hex(vars.danger!),
  };
}

describe('WCAG AA contrast for every theme preset', () => {
  it.each(THEME_FILES)('%s sets color-scheme, primary text, and stock colours', (theme) => {
    const css = readFileSync(`src/themes/${theme}.css`, 'utf8');
    expect(css).toContain('--color-primary-text:');
    expect(css).toContain('--color-success:');
    expect(css).toContain('--color-warning:');
    expect(css).toContain('--color-danger:');
    expect(css).toContain(`color-scheme: ${theme === 'dark' ? 'dark' : 'light'};`);
  });

  it.each(THEME_FILES)('%s has AA body, muted, link, and badge contrast', (theme) => {
    const colors = palette(theme);
    const pairs: Array<[string, Rgb, Rgb, number]> = [
      ['body text on background', colors.text!, colors.bg!, AA_NORMAL],
      ['body text on surface', colors.text!, colors.surface!, AA_NORMAL],
      ['muted text on background', colors.muted!, colors.bg!, AA_NORMAL],
      ['muted text on surface', colors.muted!, colors.surface!, AA_NORMAL],
      ['link text on background', colors.primaryText!, colors.bg!, AA_NORMAL],
      ['link text on surface', colors.primaryText!, colors.surface!, AA_NORMAL],
      ['primary button label', colors.primaryContrast!, colors.primary!, AA_NORMAL],
      ['accent badge label', colors.accentContrast!, colors.accent!, AA_NORMAL],
      ['success text on background', colors.success!, colors.bg!, AA_NORMAL],
      ['success text on surface', colors.success!, colors.surface!, AA_NORMAL],
      ['warning text on background', colors.warning!, colors.bg!, AA_NORMAL],
      ['warning text on surface', colors.warning!, colors.surface!, AA_NORMAL],
      ['danger text on background', colors.danger!, colors.bg!, AA_NORMAL],
      ['danger text on surface', colors.danger!, colors.surface!, AA_NORMAL],
    ];

    for (const [label, foreground, background, minimum] of pairs) {
      const ratio = contrastRatio(foreground, background);
      expect(
        ratio,
        `${theme}: ${label} is ${ratio.toFixed(2)}:1 (needs ${minimum}:1)`,
      ).toBeGreaterThanOrEqual(minimum);
    }
  });
});
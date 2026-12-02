import { PRESETS } from '../presets';
import type { PresetText } from '../presets/types';

export interface ResolvedAttributeField {
  key: string;
  label: PresetText;
  options: string[];
}

const cache = new Map<string, ResolvedAttributeField[]>();

/**
 * Attribute fields a business preset defines for one category slug. Purely
 * static (no settings/D1 write), so applying a preset stays add-only.
 */
export function attributeFieldsForCategory(
  categorySlug: string | null | undefined,
): ResolvedAttributeField[] {
  if (!categorySlug) return [];

  const cached = cache.get(categorySlug);
  if (cached) return cached;

  const fields: ResolvedAttributeField[] = [];
  const seen = new Set<string>();

  for (const preset of PRESETS) {
    if (!preset.categories.some((category) => category.slug === categorySlug)) continue;
    for (const field of preset.attributeFields) {
      const applies =
        !field.categories?.length || field.categories.includes(categorySlug);
      if (!applies || seen.has(field.key)) continue;
      seen.add(field.key);
      fields.push({ key: field.key, label: field.label, options: field.options ?? [] });
    }
  }

  cache.set(categorySlug, fields);
  return fields;
}

export function buildAttributeFieldsByCategory(
  categories: Array<{ slug: string }>,
): Record<string, ResolvedAttributeField[]> {
  const result: Record<string, ResolvedAttributeField[]> = {};
  for (const category of categories) {
    const fields = attributeFieldsForCategory(category.slug);
    if (fields.length) result[category.slug] = fields;
  }
  return result;
}
interface AttributeFieldData {
  byCategory: Record<
    string,
    Array<{ key: string; label: { en: string; bn: string }; options: string[] }>
  >;
  values: Record<string, string>;
  locale: 'bn' | 'en';
}

const EMPTY_ATTRIBUTE_DATA: AttributeFieldData = {
  byCategory: {},
  values: {},
  locale: 'en',
};

/**
 * Renders the business-preset attribute inputs for the selected category and
 * returns a reader for the current values. The free-form textarea stays as an
 * escape hatch for owner-defined attributes.
 */
export function initAttributeFields(
  form: HTMLFormElement | null,
): () => Record<string, string> {
  const node = document.getElementById('attribute-fields-json');
  let data = EMPTY_ATTRIBUTE_DATA;
  if (node?.textContent) {
    try {
      data = JSON.parse(node.textContent) as AttributeFieldData;
    } catch {
      data = EMPTY_ATTRIBUTE_DATA;
    }
  }

  const section = document.querySelector('[data-attribute-section]') as HTMLElement | null;
  const container = document.getElementById('attribute-fields');
  const select = form?.querySelector('[name="category_id"]') as HTMLSelectElement | null;
  let values: Record<string, string> = { ...data.values };

  function currentValues(): Record<string, string> {
    const next: Record<string, string> = {};
    container?.querySelectorAll<HTMLInputElement>('[data-attribute-key]').forEach((input) => {
      const key = input.dataset.attributeKey;
      const value = input.value.trim();
      if (key && value) next[key] = value;
    });
    return next;
  }

  function render(): void {
    if (!container || !select || !section) return;
    values = { ...values, ...currentValues() };

    const slug = select.selectedOptions[0]?.dataset.slug ?? '';
    const fields = data.byCategory[slug] ?? [];
    container.replaceChildren();
    section.classList.toggle('hidden', fields.length === 0);

    for (const field of fields) {
      const label = document.createElement('label');
      label.className = 'text-sm';

      const caption = document.createElement('span');
      caption.className = 'mb-1 block font-medium';
      caption.textContent = field.label[data.locale] || field.label.en;
      label.appendChild(caption);

      const input = document.createElement('input');
      input.className = 'w-full rounded border border-slate-300 px-3 py-2';
      input.dataset.attributeKey = field.key;
      input.value = values[field.key] ?? '';

      if (field.options.length) {
        const listId = `attribute-options-${field.key}`;
        input.setAttribute('list', listId);
        const list = document.createElement('datalist');
        list.id = listId;
        for (const option of field.options) {
          const item = document.createElement('option');
          item.value = option;
          list.appendChild(item);
        }
        label.appendChild(input);
        label.appendChild(list);
      } else {
        label.appendChild(input);
      }

      container.appendChild(label);
    }
  }

  select?.addEventListener('change', render);
  render();
  return currentValues;
}
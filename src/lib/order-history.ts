export const ORDER_HISTORY_KEY = 'bd_order_history';
export const MAX_SAVED_ORDERS = 10;

const ORDER_NUMBER_PATTERN = /^[A-Z0-9]{6,32}$/;

export interface SavedOrder {
  number: string;
  placedAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Only order numbers and a timestamp are stored; never the phone or address. */
function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parseSavedOrders(raw: string | null): SavedOrder[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const orders: SavedOrder[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null) continue;
      const record = entry as Record<string, unknown>;
      const number =
        typeof record.number === 'string' ? record.number.trim().toUpperCase() : '';
      const placedAt =
        typeof record.placedAt === 'number' && Number.isFinite(record.placedAt)
          ? record.placedAt
          : 0;
      if (!ORDER_NUMBER_PATTERN.test(number) || seen.has(number)) continue;
      seen.add(number);
      orders.push({ number, placedAt });
      if (orders.length >= MAX_SAVED_ORDERS) break;
    }
    return orders;
  } catch {
    return [];
  }
}

export function readSavedOrders(storage: StorageLike | null = defaultStorage()): SavedOrder[] {
  if (!storage) return [];
  try {
    return parseSavedOrders(storage.getItem(ORDER_HISTORY_KEY));
  } catch {
    return [];
  }
}

export function saveOrder(
  number: string,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): SavedOrder[] {
  const normalized = number.trim().toUpperCase();
  if (!ORDER_NUMBER_PATTERN.test(normalized)) return readSavedOrders(storage);

  const next = [
    { number: normalized, placedAt: now },
    ...readSavedOrders(storage).filter((order) => order.number !== normalized),
  ].slice(0, MAX_SAVED_ORDERS);

  if (storage) {
    try {
      storage.setItem(ORDER_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Storage can be full or disabled; the order page still works.
    }
  }
  return next;
}

export function clearSavedOrders(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(ORDER_HISTORY_KEY);
  } catch {
    // Ignore storage failures.
  }
}
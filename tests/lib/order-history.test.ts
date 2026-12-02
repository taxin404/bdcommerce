import { describe, expect, it } from 'vitest';
import {
  clearSavedOrders,
  MAX_SAVED_ORDERS,
  ORDER_HISTORY_KEY,
  parseSavedOrders,
  readSavedOrders,
  saveOrder,
  type StorageLike,
} from '../../src/lib/order-history';

function memoryStorage(): StorageLike & { dump: () => string | null } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => map.get(ORDER_HISTORY_KEY) ?? null,
  };
}

describe('saved order history', () => {
  it('stores only order numbers and a timestamp', () => {
    const storage = memoryStorage();
    saveOrder('bdabc123', storage, 1_700_000_000_000);
    expect(JSON.parse(storage.dump() ?? '[]')).toEqual([
      { number: 'BDABC123', placedAt: 1_700_000_000_000 },
    ]);
  });

  it('deduplicates and moves an existing order to the front', () => {
    const storage = memoryStorage();
    saveOrder('BDAAA111', storage, 1);
    saveOrder('BDBBB222', storage, 2);
    saveOrder('BDAAA111', storage, 3);
    expect(readSavedOrders(storage).map((order) => order.number)).toEqual([
      'BDAAA111',
      'BDBBB222',
    ]);
    expect(readSavedOrders(storage)[0]?.placedAt).toBe(3);
  });

  it(`keeps at most ${MAX_SAVED_ORDERS} orders`, () => {
    const storage = memoryStorage();
    for (let index = 0; index < 15; index += 1) {
      saveOrder(`BDORDER${String(index).padStart(3, '0')}`, storage, index);
    }
    const saved = readSavedOrders(storage);
    expect(saved).toHaveLength(MAX_SAVED_ORDERS);
    expect(saved[0]?.number).toBe('BDORDER014');
  });

  it('ignores invalid order numbers and malformed storage', () => {
    const storage = memoryStorage();
    saveOrder('<script>', storage);
    storage.setItem(ORDER_HISTORY_KEY, '{not json');
    expect(readSavedOrders(storage)).toEqual([]);
    expect(parseSavedOrders('{"number":"BDABC123"}')).toEqual([]);
    expect(
      parseSavedOrders(JSON.stringify([{ number: 'bad', placedAt: 1 }, { number: 'BDABC123' }])),
    ).toEqual([{ number: 'BDABC123', placedAt: 0 }]);
  });

  it('clears the saved list', () => {
    const storage = memoryStorage();
    saveOrder('BDABC123', storage);
    clearSavedOrders(storage);
    expect(readSavedOrders(storage)).toEqual([]);
  });

  it('returns an empty list without storage access', () => {
    expect(readSavedOrders(null)).toEqual([]);
    expect(() => clearSavedOrders(null)).not.toThrow();
  });
});
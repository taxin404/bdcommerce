import { useEffect, useState } from 'preact/hooks';
import { formatDhakaDateTime } from '../../lib/datetime';
import { t, type Locale } from '../../lib/i18n';
import { formatBdt, toBanglaDigits } from '../../lib/money';
import { clearSavedOrders, readSavedOrders, type SavedOrder } from '../../lib/order-history';

interface Props {
  locale: Locale;
  symbol: string;
  bnDigits: boolean;
}

interface OrderSummary {
  number: string;
  status: string;
  total: number;
  created_at: string;
  item_qty: number;
}

interface LookupPayload {
  ok?: boolean;
  data?: { orders: OrderSummary[] };
  error?: { code?: string };
}

const STATUS_KEYS: Record<string, string> = {
  pending: 'order.statusPending',
  confirmed: 'order.statusConfirmed',
  shipped: 'order.statusShipped',
  delivered: 'order.statusDelivered',
  cancelled: 'order.statusCancelled',
  returned: 'order.statusReturned',
};

export default function MyOrders({ locale, symbol, bnDigits }: Props) {
  const [saved, setSaved] = useState<SavedOrder[]>([]);
  const [ready, setReady] = useState(false);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSaved(readSavedOrders());
    setReady(true);
  }, []);

  const money = (amount: number) => formatBdt(amount, { locale, symbol, bnDigits });
  const qtyLabel = (qty: number) =>
    locale === 'bn' && bnDigits ? toBanglaDigits(qty) : String(qty);

  const clear = () => {
    if (typeof window !== 'undefined' && !window.confirm(t(locale, 'myOrders.clearConfirm'))) {
      return;
    }
    clearSavedOrders();
    setSaved([]);
    setOrders(null);
    setError(null);
  };

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!saved.length || loading) return;

    setLoading(true);
    setError(null);
    setOrders(null);

    try {
      const response = await fetch('/api/orders/lookup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone, numbers: saved.map((order) => order.number) }),
      });
      const payload = (await response.json().catch(() => null)) as LookupPayload | null;

      if (!response.ok || !payload?.ok || !payload.data) {
        setError(
          payload?.error?.code === 'rate_limited'
            ? t(locale, 'myOrders.rateLimited')
            : t(locale, 'myOrders.failed'),
        );
        return;
      }
      setOrders(payload.data.orders);
    } catch {
      setError(t(locale, 'errors.network'));
    } finally {
      setLoading(false);
    }
  };

  if (!ready) return <p class="text-muted text-sm">{t(locale, 'common.loading')}</p>;

  if (saved.length === 0) {
    return (
      <div class="card mt-4 p-6 text-center">
        <p class="font-medium">{t(locale, 'myOrders.empty')}</p>
        <p class="text-muted mt-1 text-sm">{t(locale, 'myOrders.emptyHint')}</p>
        <a href="/shop" class="btn-primary mt-4 inline-block px-4 py-2 text-sm">
          {t(locale, 'myOrders.viewShop')}
        </a>
      </div>
    );
  }

  return (
    <div class="mt-4 space-y-4">
      <form class="card grid gap-3 p-4 sm:grid-cols-[1fr_auto]" onSubmit={submit}>
        <label class="text-sm">
          <span class="mb-1 block font-medium">{t(locale, 'myOrders.phone')}</span>
          <input
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            required
            value={phone}
            onInput={(event) => setPhone((event.target as HTMLInputElement).value)}
            placeholder={t(locale, 'checkout.phoneHint')}
            class="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          class="btn-primary self-end px-5 py-2 text-sm disabled:opacity-60"
          disabled={loading}
        >
          {loading ? t(locale, 'myOrders.looking') : t(locale, 'myOrders.lookup')}
        </button>
      </form>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-muted text-sm">
          {t(locale, 'myOrders.saved')}: {saved.map((order) => order.number).join(', ')}
        </p>
        <button type="button" class="text-sm underline" onClick={clear}>
          {t(locale, 'myOrders.clear')}
        </button>
      </div>

      {error && (
        <p class="text-sm" role="alert" style="color:var(--color-danger)">
          {error}
        </p>
      )}

      {orders && orders.length === 0 && (
        <p class="text-sm" role="alert" style="color:var(--color-danger)">
          {t(locale, 'myOrders.notFound')}
        </p>
      )}

      {orders && orders.length > 0 && (
        <ul class="space-y-3" aria-live="polite">
          {orders.map((order) => (
            <li key={order.number} class="card p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-mono font-semibold">{order.number}</span>
                <span class="text-sm">
                  {t(locale, STATUS_KEYS[order.status] ?? 'order.statusPending')}
                </span>
              </div>
              <div class="text-muted mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span>{money(order.total)}</span>
                <span>{t(locale, 'myOrders.items', { count: qtyLabel(order.item_qty) })}</span>
                <span>{formatDhakaDateTime(order.created_at, locale)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
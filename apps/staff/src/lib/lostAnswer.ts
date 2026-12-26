import type { ApiResult } from "@sunset/api-client";
import type { Schemas } from "@sunset/api-client/staff";

type Order = Schemas["Order"];

/**
 * A phone loses the signal more often than a desk does, and an answer lost on the way back looks
 * exactly like a request that never arrived: "try again" then takes a part-payment twice, starts a
 * second ticket on the table or puts a second dish on it. So a write that isn't safe to repeat is
 * looked up first: found - it went through; not found - it may be tried again; can't look either -
 * say that it isn't known (`notKnown`), never "try again". Same rule as the web
 * (lib/folioPaymentClient.ts, lib/pos/lostWrite.ts).
 */
export async function sendOrLook<T, L>(
  send: () => Promise<ApiResult<T>>,
  look: (() => Promise<ApiResult<L>>) | null,
  found: (now: L) => T | null,
  notKnown: string,
): Promise<ApiResult<T>> {
  const result = await send();
  // Any answer below 500 is the server's own word: done or refused.
  if (result.ok || (result.status !== 0 && result.status < 500)) return result;
  const now = look ? await look() : null;
  if (!now?.ok) return { ok: false, status: 0, error: notKnown };
  const landed = found(now.data);
  return landed ? { ok: true, status: 200, data: landed } : result;
}

export const TICKET_NOT_KNOWN =
  "No connection - it isn't known whether the ticket was started. Look at the tables when the connection is back before starting it again.";
export const ITEM_NOT_KNOWN =
  "No connection - it isn't known whether the item was added. Open the ticket again when the connection is back before adding it again.";

/** The ticket a tap just started: an open one on that table holding nothing but the item sent. */
export function startedTicket(orders: readonly Order[], tableId: string, menuItemId: string): Order | null {
  return (
    orders.find(
      (o) => o.status === "OPEN" && o.tableId === tableId && o.items.length === 1 && o.items[0]?.menuItemId === menuItemId && o.items[0].quantity === 1 && !o.items[0].sentAt,
    ) ?? null
  );
}

export function quantityOnTicket(order: Pick<Order, "items">, menuItemId: string): number {
  return order.items.filter((i) => i.menuItemId === menuItemId).reduce((sum, i) => sum + i.quantity, 0);
}

import type { ApiResult } from "@sunset/api-client";
import type { Schemas } from "@sunset/api-client/staff";

type FolioPayment = Schemas["FolioPayment"];
type Sent = { method: FolioPayment["method"]; amount: string };

export const PAYMENT_NOT_RECORDED = "No connection - the payment was not recorded. Try again.";
export const PAYMENT_NOT_KNOWN =
  "No connection - it isn't known whether this payment was recorded. When the connection is back, open the booking again and check the list before recording it again.";

/** The payment just sent, among those the booking has now: one the screen had not seen, of the same method and sum. */
export function landedPayment(payments: readonly FolioPayment[], knownIds: readonly string[], sent: Sent): FolioPayment | null {
  return payments.find((p) => !knownIds.includes(p.id) && p.method === sent.method && Number(p.amount) === Number(sent.amount)) ?? null;
}

/**
 * Records a payment on a folio. A phone loses the signal more often than a desk does, and a lost
 * answer is not a lost payment: "try again" would then take a part-payment twice, because the server
 * can't tell a repeated ฿1,000 from a second one. So with no answer (or a server/gateway error) the
 * booking's payments are looked at first: found - it went through; not found - it may be tried again;
 * can't look either - say that it isn't known. Same rule as the web's lib/folioPaymentClient.ts.
 */
export async function recordPayment(
  send: () => Promise<ApiResult<FolioPayment>>,
  list: () => Promise<ApiResult<FolioPayment[]>>,
  /** The payments already on the screen; null when that list isn't loaded - then an earlier payment of the same sum can't be told from this one. */
  knownIds: readonly string[] | null,
  sent: Sent,
): Promise<ApiResult<FolioPayment>> {
  const result = await send();
  if (result.ok || (result.status !== 0 && result.status < 500)) return result;
  const now = await list();
  if (!now.ok || knownIds === null) return { ok: false, status: 0, error: PAYMENT_NOT_KNOWN };
  const landed = landedPayment(now.data, knownIds, sent);
  if (landed) return { ok: true, data: landed, status: 201 };
  return result.status === 0 ? { ...result, error: PAYMENT_NOT_RECORDED } : result;
}

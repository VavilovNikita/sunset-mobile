import type { ApiResult } from "@sunset/api-client";
import type { Schemas } from "@sunset/api-client/staff";
import { sendOrLook } from "./lostAnswer";

type FolioPayment = Schemas["FolioPayment"];
type Sent = { method: FolioPayment["method"]; amount: string };

export const PAYMENT_NOT_RECORDED = "No connection - the payment was not recorded. Try again.";
export const PAYMENT_NOT_KNOWN =
  "No connection - it isn't known whether this payment was recorded. When the connection is back, open the booking again and check the list before recording it again.";

/** The payment just sent, among those the booking has now: one the screen had not seen, of the same method and sum. */
export function landedPayment(payments: readonly FolioPayment[], knownIds: readonly string[], sent: Sent): FolioPayment | null {
  return payments.find((p) => !knownIds.includes(p.id) && p.method === sent.method && Number(p.amount) === Number(sent.amount)) ?? null;
}

/** Records a payment on a folio; with no answer the booking's payments are looked at before anything is said (see `sendOrLook`). */
export async function recordPayment(
  send: () => Promise<ApiResult<FolioPayment>>,
  list: () => Promise<ApiResult<FolioPayment[]>>,
  /** The payments already on the screen; null when that list isn't loaded - then an earlier payment of the same sum can't be told from this one. */
  knownIds: readonly string[] | null,
  sent: Sent,
): Promise<ApiResult<FolioPayment>> {
  const result = await sendOrLook(send, knownIds && list, (now) => landedPayment(now, knownIds ?? [], sent), PAYMENT_NOT_KNOWN);
  return !result.ok && result.status === 0 && result.error !== PAYMENT_NOT_KNOWN ? { ...result, error: PAYMENT_NOT_RECORDED } : result;
}

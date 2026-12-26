import { describe, expect, it, vi } from "vitest";
import type { Schemas } from "@sunset/api-client/staff";
import { PAYMENT_NOT_KNOWN, PAYMENT_NOT_RECORDED, recordPayment } from "../src/lib/folioPayment";

type FolioPayment = Schemas["FolioPayment"];
const payment = (id: string, amount = "1000.00", method: FolioPayment["method"] = "CASH") =>
  ({ id, bookingId: "b1", method, amount, recordedByUserId: "u1", createdAt: "2026-12-26T10:00:00.000Z" }) as FolioPayment;
const SENT = { method: "CASH" as const, amount: "1000" };
const dropped = { ok: false as const, status: 0, error: "No connection" };

describe("recordPayment when the answer is lost", () => {
  it("is a recorded payment when the booking has it, and is sent once", async () => {
    const send = vi.fn(async () => dropped);
    const r = await recordPayment(send, async () => ({ ok: true, status: 200, data: [payment("old"), payment("new")] }), ["old"], SENT);
    expect(r.ok && r.data.id).toBe("new");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("may be tried again only when the booking does not have it", async () => {
    const r = await recordPayment(async () => dropped, async () => ({ ok: true, status: 200, data: [payment("old"), payment("card", "1000.00", "CARD")] }), ["old"], SENT);
    expect(r).toMatchObject({ ok: false, error: PAYMENT_NOT_RECORDED });
  });

  it("says that it isn't known when it can't look either", async () => {
    expect(await recordPayment(async () => dropped, async () => dropped, [], SENT)).toMatchObject({ ok: false, error: PAYMENT_NOT_KNOWN });
  });

  it("does not take an earlier payment for this one when the list was never loaded", async () => {
    const r = await recordPayment(async () => dropped, async () => ({ ok: true, status: 200, data: [payment("old")] }), null, SENT);
    expect(r).toMatchObject({ ok: false, error: PAYMENT_NOT_KNOWN });
  });

  it("takes a refusal as it is", async () => {
    const list = vi.fn();
    const refused = { ok: false as const, status: 409, error: "More than the balance" };
    expect(await recordPayment(async () => refused, list, [], SENT)).toEqual(refused);
    expect(list).not.toHaveBeenCalled();
  });
});

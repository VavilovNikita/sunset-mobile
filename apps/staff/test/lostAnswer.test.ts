import { describe, expect, it, vi } from "vitest";
import type { Schemas } from "@sunset/api-client/staff";
import { quantityOnTicket, sendOrLook, startedTicket } from "../src/lib/lostAnswer";

type Order = Schemas["Order"];
const line = (menuItemId: string, quantity = 1, sentAt: string | null = null) => ({ id: menuItemId, menuItemId, quantity, sentAt });
const order = (id: string, items: ReturnType<typeof line>[], over: Partial<Order> = {}) => ({ id, tableId: "t1", status: "OPEN", items, ...over }) as unknown as Order;
const dropped = { ok: false as const, status: 0, error: "No connection" };
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data });

describe("sendOrLook", () => {
  it("sends once and takes what is found for the answer", async () => {
    const send = vi.fn(async () => dropped);
    expect(await sendOrLook<string, string[]>(send, async () => ok(["mine"]), (now) => now[0] ?? null, "not known")).toEqual(ok("mine"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps the failure, so it may be tried again, when nothing is there", async () => {
    expect(await sendOrLook<string, string[]>(async () => dropped, async () => ok([]), (now) => now[0] ?? null, "not known")).toEqual(dropped);
  });

  it("says it isn't known when it can't look, or has no way to tell", async () => {
    expect(await sendOrLook<string, string[]>(async () => dropped, async () => dropped, () => null, "not known")).toMatchObject({ ok: false, error: "not known" });
    expect(await sendOrLook<string, string[]>(async () => dropped, null, () => null, "not known")).toMatchObject({ ok: false, error: "not known" });
  });

  it("looks after a broken gateway, never after a refusal", async () => {
    const look = vi.fn(async () => ok(["mine"]));
    expect((await sendOrLook<string, string[]>(async () => ({ ok: false, status: 502, error: "" }), look, (now) => now[0] ?? null, "")).ok).toBe(true);
    expect(await sendOrLook<string, string[]>(async () => ({ ok: false, status: 409, error: "Refused" }), look, () => null, "")).toMatchObject({ error: "Refused" });
    expect(look).toHaveBeenCalledTimes(1);
  });
});

describe("what counts as the ticket just started", () => {
  it("is the one with only that item, not sent, on that table", () => {
    const mine = order("mine", [line("m1")]);
    const others = [order("two", [line("m1"), line("m2")]), order("sent", [line("m1", 1, "2026-01-01T00:00:00Z")]), order("away", [line("m1")], { tableId: "t2" })];
    expect(startedTicket([...others, mine], "t1", "m1")).toBe(mine);
    expect(startedTicket(others, "t1", "m1")).toBeNull();
  });

  it("counts an item over all its lines", () => {
    expect(quantityOnTicket(order("o", [line("m1", 2), line("m2"), line("m1", 1, "x")]), "m1")).toBe(3);
  });
});

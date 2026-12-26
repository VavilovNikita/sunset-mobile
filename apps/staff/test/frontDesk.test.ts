import { describe, expect, it } from "vitest";
import { isPositiveAmount } from "@sunset/core";
import { checkOutLines, moneyLine, occupantLine, overdueDaysFor, overdueLabel, parsePaymentAmount, roomLabel, statusActions, stayActions, validateCancelReason } from "../src/lib/frontDesk";

const booking = (o: Partial<{ status: "NEW" | "CONFIRMED" | "PAID" | "CANCELLED"; occupancyStatus: "EXPECTED" | "CHECKED_IN" | "CHECKED_OUT" | "NO_SHOW"; checkIn: string; checkOut: string; checkInClosedReason: string; checkInRoomNeeded: { segmentId: string; roomId: string; roomName: string; night: string; checkIn: string; checkOut: string; reason: string } }> = {}) => ({
  status: "CONFIRMED" as const,
  occupancyStatus: "EXPECTED" as const,
  checkIn: "2026-10-04",
  checkOut: "2026-10-06",
  ...o,
});

describe("stay actions (same rules as the web booking panel)", () => {
  it("offers check-in and no-show from the arrival day, not before", () => {
    expect(stayActions(booking({ checkIn: "2026-10-05" }), "2026-10-04")).toMatchObject({ checkIn: false, noShow: false });
    expect(stayActions(booking(), "2026-10-04")).toMatchObject({ checkIn: true, noShow: true, checkOut: false, lateArrival: false });
  });
  it("lets a no-show still be checked in, and flags a late arrival", () => {
    expect(stayActions(booking({ occupancyStatus: "NO_SHOW" }), "2026-10-05")).toMatchObject({ checkIn: true, noShow: false });
    expect(stayActions(booking(), "2026-10-05").lateArrival).toBe(true);
  });
  it("offers nothing for a cancelled booking except a check-out of someone in house", () => {
    expect(stayActions(booking({ status: "CANCELLED" }), "2026-10-04")).toMatchObject({ checkIn: false, noShow: false, checkOut: false });
    expect(stayActions(booking({ occupancyStatus: "CHECKED_IN" }), "2026-10-04")).toMatchObject({ checkIn: false, checkOut: true });
  });
  it("asks for a room only when the server says tonight has none", () => {
    const needed = { segmentId: "s1", roomId: "r1", roomName: "Villa", night: "2026-10-04", checkIn: "2026-10-04", checkOut: "2026-10-06", reason: "Assign a room" };
    expect(stayActions(booking({ checkInRoomNeeded: needed }), "2026-10-04").needsRoom).toBe(true);
    expect(stayActions(booking(), "2026-10-04").needsRoom).toBe(false);
  });
  it("offers no check-in once the server says the stay is over, but still a no-show", () => {
    expect(stayActions(booking({ checkInClosedReason: "This stay ended." }), "2026-10-08")).toMatchObject({ checkIn: false, noShow: true });
  });
});

describe("overstay", () => {
  it("counts days past checkOut only for a guest still checked in", () => {
    expect(overdueDaysFor(booking({ occupancyStatus: "CHECKED_IN", checkOut: "2026-10-04" }), "2026-10-04")).toBe(0);
    expect(overdueDaysFor(booking({ occupancyStatus: "CHECKED_IN", checkOut: "2026-10-04" }), "2026-10-06")).toBe(2);
    expect(overdueDaysFor(booking({ occupancyStatus: "CHECKED_OUT", checkOut: "2026-10-01" }), "2026-10-06")).toBe(0);
    expect(overdueLabel(1)).toBe("1 day overdue");
    expect(overdueLabel(3)).toBe("3 days overdue");
    expect(overdueLabel(0)).toBeNull();
  });
});

describe("status, cancel reason, payment amount", () => {
  it("never offers a move out of CANCELLED", () => {
    expect(statusActions("CANCELLED", "EXPECTED")).toEqual([]);
    expect(statusActions("NEW", "EXPECTED").map((a) => a.to)).toEqual(["CONFIRMED", "PAID", "CANCELLED"]);
  });
  it("doesn't offer to cancel a guest who has arrived (the server's 409)", () => {
    expect(statusActions("CONFIRMED", "CHECKED_IN").map((a) => a.to)).toEqual(["PAID"]);
    expect(statusActions("PAID", "CHECKED_OUT").map((a) => a.to)).toEqual(["CONFIRMED"]);
    expect(statusActions("CONFIRMED", "NO_SHOW").map((a) => a.to)).toContain("CANCELLED");
  });
  it("requires a reason to cancel", () => {
    expect(validateCancelReason("  ")).not.toBeNull();
    expect(validateCancelReason("Guest called")).toBeNull();
  });
  it("accepts only a positive amount with up to two decimals", () => {
    expect(parsePaymentAmount("1,500.50")).toBe("1500.50");
    expect(parsePaymentAmount("0")).toBeNull();
    expect(parsePaymentAmount("12.345")).toBeNull();
    expect(parsePaymentAmount("abc")).toBeNull();
  });
  it("gates on amounts", () => {
    expect(isPositiveAmount("0.00")).toBe(false);
    expect(isPositiveAmount("450.00")).toBe(true);
    expect(isPositiveAmount(null)).toBe(false);
  });
});

describe("money wording", () => {
  it("says Owes only for a debt that has fallen due", () => {
    expect(moneyLine({ balanceDue: "500.00", owes: true })).toEqual({ text: "Owes ฿500.00", owed: true });
    expect(moneyLine({ balanceDue: "500.00", owes: false })).toEqual({ text: "To pay ฿500.00", owed: false });
    expect(moneyLine({ balanceDue: "0.00", owes: false })).toBeNull();
  });
  it("shows both of the server's figures when leaving today releases tonight", () => {
    expect(checkOutLines({ tonightNotCharged: true, balanceDueNow: "3000.00" }, "1500.00")).toEqual([
      "Owed now ฿3,000.00 (incl. tonight)",
      "After check-out ฿1,500.00 - tonight isn't charged if they leave today",
    ]);
    expect(checkOutLines({ tonightNotCharged: false, balanceDueNow: "0.00" }, "0.00")).toEqual(["Nothing is owed."]);
  });
});

describe("which room", () => {
  const part = (id: string, name: string, label: string | null) =>
    ({ id, roomId: "r", room: { name }, roomUnitId: label, roomUnit: label ? { label } : null, checkIn: "", checkOut: "", totalPrice: "0" }) as never;
  it("is where the guest is today, not where a planned move ends", () => {
    const b = { segments: [part("s1", "Villa", "101"), part("s2", "Suite", "201")], currentSegmentId: "s1", room: { name: "Suite" }, roomUnit: { label: "201" } } as never;
    expect(roomLabel(b)).toBe("Villa · 101");
  });
  it("is the old room while the new one isn't picked", () => {
    const b = { segments: [part("s1", "Villa", "101"), part("s2", "Suite", null)], currentSegmentId: "s2", roomSegmentId: "s1", room: { name: "Suite" }, roomUnit: null } as never;
    expect(roomLabel(b)).toBe("Villa · 101");
  });
  it("names who blocks a check-in and what to do about it", () => {
    expect(occupantLine(null)).toBeNull();
    expect(occupantLine({ bookingId: "b", guestName: "Ann", overdueDays: 2 })).toContain("2 days overdue");
    expect(occupantLine({ bookingId: "b", guestName: "Ann", overdueDays: 0, awaitingRoom: true })).toContain("new room");
  });
});

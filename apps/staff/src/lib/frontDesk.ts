import type { Schemas } from "@sunset/api-client/staff";
import { formatBaht, isPositiveAmount, parseMoneyText } from "@sunset/core";

type Booking = Schemas["Booking"];
type BookingStatus = Schemas["BookingStatus"];
type Occupancy = Schemas["OccupancyStatus"];

export const STATUS_LABELS: Record<BookingStatus, string> = { NEW: "Tentative", CONFIRMED: "Confirmed", PAID: "Room paid", CANCELLED: "Cancelled" };
export const OCCUPANCY_LABELS: Record<Occupancy, string> = { EXPECTED: "Expected", CHECKED_IN: "In house", CHECKED_OUT: "Checked out", NO_SHOW: "No-show" };

/** Same wording as the web and the night audit ("N days overdue"); the server decides who is overdue. */
export function overdueLabel(overdueDays: number | null | undefined): string | null {
  if (!overdueDays || overdueDays <= 0) return null;
  return overdueDays === 1 ? "1 day overdue" : `${overdueDays} days overdue`;
}

/**
 * For a screen that has a Booking but no server-flagged row: still checked in after checkOut, by the
 * hotel's today. Mirrors sunset-beach lib/overstay.ts#overdueDaysFor - the departure day itself is
 * "due out", not overdue.
 */
export function overdueDaysFor(booking: Pick<Booking, "occupancyStatus" | "status" | "checkOut">, todayKey: string): number {
  if (booking.occupancyStatus !== "CHECKED_IN" || booking.status === "CANCELLED") return 0;
  const checkOut = Date.parse(`${booking.checkOut}T00:00:00Z`);
  const today = Date.parse(`${todayKey}T00:00:00Z`);
  if (Number.isNaN(checkOut) || Number.isNaN(today) || checkOut >= today) return 0;
  return Math.round((today - checkOut) / 86_400_000);
}

type Segment = Schemas["BookingSegment"];

/**
 * The part of the stay whose room the guest is in (or arrives into) today - the server's answer.
 * `Booking.room`/`roomUnit` are the *last* part's, which a planned move hasn't reached yet.
 */
export function roomToday(booking: Pick<Booking, "segments" | "roomSegmentId" | "currentSegmentId">): Segment | undefined {
  const id = booking.roomSegmentId ?? booking.currentSegmentId;
  return booking.segments.find((s) => s.id === id);
}

export function roomLabel(booking: Pick<Booking, "segments" | "roomSegmentId" | "currentSegmentId" | "room" | "roomUnit">): string {
  const part = roomToday(booking) ?? booking;
  return `${part.room.name}${part.roomUnit ? ` · ${part.roomUnit.label}` : ""}`;
}

/** "Owes" only for a debt that has fallen due (the server's `owes`); an unpaid future stay is money to collect, not owed. */
export function moneyLine(booking: Pick<Booking, "balanceDue" | "owes">): { text: string; owed: boolean } | null {
  if (!isPositiveAmount(booking.balanceDue)) return null;
  return booking.owes ? { text: `Owes ${formatBaht(booking.balanceDue)}`, owed: true } : { text: `To pay ${formatBaht(booking.balanceDue)}`, owed: false };
}

/** Why the server will refuse this check-in: someone is still checked into the room. */
export function occupantLine(o: Schemas["TodayBoardRoomOccupant"] | null | undefined): string | null {
  if (!o) return null;
  if (o.awaitingRoom) return `${o.guestName} is still in this room - their new room has to be chosen first.`;
  const overdue = overdueLabel(o.overdueDays);
  return `${o.guestName} is still checked into this room${overdue ? ` (${overdue})` : ""} - check them out first.`;
}

export type StayActions = { checkIn: boolean; noShow: boolean; checkOut: boolean; needsRoom: boolean; lateArrival: boolean };

/**
 * Which occupancy actions a booking offers - the web's BookingOccupancyPanel rules, so the two can't
 * disagree: a guest a day late, one who never came, and one past checkOut all have a path.
 */
export function stayActions(booking: Pick<Booking, "status" | "occupancyStatus" | "checkIn" | "checkInClosedReason" | "checkInRoomNeeded">, todayKey: string): StayActions {
  const cancelled = booking.status === "CANCELLED";
  const arrivalDue = booking.checkIn <= todayKey;
  const occ = booking.occupancyStatus;
  return {
    checkIn: !cancelled && arrivalDue && !booking.checkInClosedReason && (occ === "EXPECTED" || occ === "NO_SHOW"),
    noShow: !cancelled && arrivalDue && occ === "EXPECTED",
    checkOut: occ === "CHECKED_IN",
    // Tonight's part of the stay, not the last one's room: a planned move may have no room yet.
    needsRoom: !!booking.checkInRoomNeeded,
    lateArrival: !cancelled && occ === "EXPECTED" && booking.checkIn < todayKey,
  };
}

export type StatusAction = { to: BookingStatus; label: string };

/** Status moves offered on the booking card. A guest who has arrived is checked out, not cancelled (the server's 409). */
export function statusActions(status: BookingStatus, occupancy: Occupancy): StatusAction[] {
  const arrived = occupancy === "CHECKED_IN" || occupancy === "CHECKED_OUT";
  return movesFrom(status).filter((a) => a.to !== "CANCELLED" || !arrived);
}

function movesFrom(status: BookingStatus): StatusAction[] {
  switch (status) {
    case "NEW":
      return [
        { to: "CONFIRMED", label: "Confirm" },
        { to: "PAID", label: "Mark room paid" },
        { to: "CANCELLED", label: "Cancel booking" },
      ];
    case "CONFIRMED":
      return [
        { to: "PAID", label: "Mark room paid" },
        { to: "CANCELLED", label: "Cancel booking" },
      ];
    case "PAID":
      return [
        { to: "CONFIRMED", label: "Undo paid" },
        { to: "CANCELLED", label: "Cancel booking" },
      ];
    case "CANCELLED":
      return [];
  }
}

export const CANCEL_REASON_MIN = 3;
/** The API leaves the reason optional for system paths; staff screens require one (same as the web). */
export function validateCancelReason(reason: string): string | null {
  return reason.trim().length >= CANCEL_REASON_MIN ? null : `Say why it is being cancelled (at least ${CANCEL_REASON_MIN} characters).`;
}

/** A folio payment amount as typed: a positive decimal with at most two places. The server checks the ceiling. */
export function parsePaymentAmount(input: string): string | null {
  const t = parseMoneyText(input);
  return t !== null && Number(t) > 0 ? t : null;
}

/** What the desk is told before a check-out. Both figures are the server's; tonight's overstay night is released on leaving. */
export function checkOutLines(p: Pick<Schemas["CheckOutPreview"], "tonightNotCharged" | "balanceDueNow">, after: string): string[] {
  if (p.tonightNotCharged) {
    return [`Owed now ${formatBaht(p.balanceDueNow)} (incl. tonight)`, `After check-out ${formatBaht(after)} - tonight isn't charged if they leave today`];
  }
  return [isPositiveAmount(after) ? `Balance due ${formatBaht(after)}` : "Nothing is owed."];
}

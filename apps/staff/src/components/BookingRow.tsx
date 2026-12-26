import { router } from "expo-router";
import { formatDate } from "@sunset/core";
import type { Schemas } from "@sunset/api-client/staff";
import { Badge, Body, Card, Row, colors } from "@sunset/ui";
import { OCCUPANCY_LABELS, STATUS_LABELS, moneyLine, occupantLine, overdueLabel, roomLabel, roomToday } from "../lib/frontDesk";

type Booking = Schemas["Booking"];
/** What only the Today board knows about a guest: who is in their room, or which room is still to be chosen. */
type Entry = Omit<Schemas["TodayBoardEntry"], "booking" | "outstandingBalance">;

const statusColor = (s: Schemas["BookingStatus"]) => (s === "PAID" ? colors.green : s === "CANCELLED" ? colors.ink3 : s === "NEW" ? colors.sea : colors.slate);

/**
 * One booking in a list, opening its card. Badges follow the web's colour meanings: amber = attention
 * (no room yet, a debt that has fallen due), coral = needs intervention (overdue), sand = room not cleaned.
 */
export function BookingRow({ booking, entry, showDirty }: { booking: Booking; entry?: Entry; showDirty?: boolean }) {
  const overdue = overdueLabel(entry?.overdueDays);
  const part = roomToday(booking);
  const unit = part ? part.roomUnit : booking.roomUnit;
  const money = moneyLine(booking);
  const open = booking.status !== "CANCELLED" && (booking.occupancyStatus === "EXPECTED" || booking.occupancyStatus === "CHECKED_IN");
  const notes = [occupantLine(entry?.roomOccupant), entry?.roomStillHeld?.reason, entry?.pendingRoomMove?.reason, booking.checkInClosedReason].filter((n): n is string => !!n);
  return (
    <Card onPress={() => router.push(`/bookings/${booking.id}`)} accent={overdue ? colors.coral : undefined}>
      <Row style={{ justifyContent: "space-between" }}>
        <Body style={{ flex: 1 }}>{booking.guestName}</Body>
        <Badge text={STATUS_LABELS[booking.status]} color={statusColor(booking.status)} />
      </Row>
      <Body muted>{`${roomLabel(booking)} · ${formatDate(booking.checkIn)} → ${formatDate(booking.checkOut)}`}</Body>
      <Row style={{ flexWrap: "wrap" }}>
        <Badge text={OCCUPANCY_LABELS[booking.occupancyStatus]} color={colors.ink3} />
        {overdue ? <Badge text={overdue} color={colors.coralDeep} /> : null}
        {open && !unit ? <Badge text="No room assigned" color={colors.amber} /> : null}
        {showDirty && unit?.housekeepingStatus === "DIRTY" ? <Badge text="Not cleaned" color={colors.sand} /> : null}
        {money?.owed ? <Badge text={money.text} color={colors.amber} /> : null}
      </Row>
      {entry && money && !money.owed ? <Body muted>{money.text}</Body> : null}
      {notes.map((n) => (
        <Body key={n}>{n}</Body>
      ))}
    </Card>
  );
}

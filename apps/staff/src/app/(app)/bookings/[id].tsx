import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { call } from "@sunset/api-client";
import type { Schemas } from "@sunset/api-client/staff";
import { formatBaht, formatDate, formatTimestamp, hotelDateKey, isPositiveAmount } from "@sunset/core";
import { Badge, Body, Button, Card, Choice, ErrorText, Field, Label, Loading, Row, Screen, Title, colors } from "@sunset/ui";
import { RequireCapability } from "../../../components/Guard";
import { confirmAsActor } from "../../../components/ActorConfirm";
import { ask } from "../../../lib/ask";
import {
  OCCUPANCY_LABELS,
  STATUS_LABELS,
  checkOutLines,
  moneyLine,
  occupantLine,
  overdueDaysFor,
  overdueLabel,
  parsePaymentAmount,
  roomLabel,
  roomToday,
  statusActions,
  stayActions,
  validateCancelReason,
} from "../../../lib/frontDesk";
import { recordPayment } from "../../../lib/folioPayment";
import { useAction, useLoad } from "../../../lib/hooks";
import { useSignedIn } from "../../../lib/session";

type Booking = Schemas["Booking"];
type PaymentMethod = Schemas["FolioPaymentMethod"];

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "CASH", label: "Cash" },
  { value: "CARD", label: "Card" },
  { value: "OTHER", label: "Other" },
];

export default function BookingCard() {
  return (
    <RequireCapability capability="frontdesk">
      <BookingBody />
    </RequireCapability>
  );
}

function BookingBody() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSignedIn();
  const booking = useLoad(() => call(api.GET("/bookings/{id}", { params: { path: { id } } }), "Could not load the booking."), [api, id]);
  // Folio figures change with every payment and check-out; bumping this reloads them.
  const [folioVersion, setFolioVersion] = useState(0);
  // The server's sentence about a room change ("Moved from today; ..."); only the write's own response carries it.
  const [moveNote, setMoveNote] = useState<string | null>(null);
  const update = (b: Booking) => {
    booking.apply(b);
    setMoveNote(b.roomMoveNote ?? null);
    setFolioVersion((v) => v + 1);
    // Who else holds the room is only on the full read, never on a write's response.
    void booking.reload();
  };

  if (booking.loading && !booking.data) return <Loading />;
  if (!booking.data) {
    return (
      <Screen>
        <ErrorText>{booking.error ?? "Booking not found."}</ErrorText>
        <Button title="Try again" onPress={() => void booking.reload()} />
      </Screen>
    );
  }
  const b = booking.data;
  return (
    <Screen>
      <Title>{b.guestName}</Title>
      <ErrorText>{booking.error}</ErrorText>
      {b.warning ? <Card accent={colors.amber}><Body>{b.warning}</Body></Card> : null}
      {moveNote ? <Card accent={colors.sea}><Body>{moveNote}</Body></Card> : null}
      <Summary booking={b} />
      <Stay booking={b} onChange={update} />
      <RoomAssignment booking={b} onChange={update} />
      <StatusPanel booking={b} onChange={update} />
      <Folio booking={b} version={folioVersion} onPaid={() => { setFolioVersion((v) => v + 1); void booking.reload(); }} />
    </Screen>
  );
}

function Summary({ booking: b }: { booking: Booking }) {
  const money = moneyLine(b);
  return (
    <Card>
      <Row style={{ flexWrap: "wrap" }}>
        <Badge text={STATUS_LABELS[b.status]} color={b.status === "PAID" ? colors.green : b.status === "NEW" ? colors.sea : b.status === "CANCELLED" ? colors.ink3 : colors.slate} />
        <Badge text={OCCUPANCY_LABELS[b.occupancyStatus]} color={colors.ink3} />
        {b.purpose !== "STANDARD" ? <Badge text={b.purpose === "COMPLIMENTARY" ? "Complimentary" : "House use"} color={colors.ink3} /> : null}
        {money?.owed ? <Badge text={money.text} color={colors.amber} /> : null}
      </Row>
      <Body>{roomLabel(b)}</Body>
      <Body muted>{`${formatDate(b.checkIn)} → ${formatDate(b.checkOut)} · ${b.adults} adult${b.adults === 1 ? "" : "s"}${b.children ? `, ${b.children} child${b.children === 1 ? "" : "ren"}` : ""}`}</Body>
      <Body muted>{`Stay total ${formatBaht(b.totalPrice)} · ${b.channel.replace("_", " ").toLowerCase()}${b.externalReference ? ` · ref ${b.externalReference}` : ""}`}</Body>
      {b.guestPhone ? <Body muted>{b.guestPhone}</Body> : null}
      {b.guestEmail ? <Body muted>{b.guestEmail}</Body> : null}
      {b.notes ? <Body>{`Notes: ${b.notes}`}</Body> : null}
      {b.paymentNote ? <Body muted>{`Payment note: ${b.paymentNote}`}</Body> : null}
      {b.cancellationReason ? <Body muted>{`Cancelled: ${b.cancellationReason}`}</Body> : null}
      {b.guestId ? <Button title="Guest card" variant="secondary" onPress={() => router.push(`/guests/${b.guestId}`)} /> : null}
    </Card>
  );
}

/** Check-in / no-show / check-out - the web booking panel's rules (lib/frontDesk.ts#stayActions). */
function Stay({ booking: b, onChange }: { booking: Booking; onChange: (b: Booking) => void }) {
  const { api } = useSignedIn();
  const action = useAction();
  const [note, setNote] = useState<string | null>(null);
  const today = hotelDateKey(new Date());
  const can = stayActions(b, today);
  const overdue = overdueLabel(overdueDaysFor(b, today));
  const [leaving, setLeaving] = useState(false);
  const occupant = can.checkIn ? occupantLine(b.roomOccupant) : null;
  const dirty = roomToday(b)?.roomUnit?.housekeepingStatus === "DIRTY";

  async function checkIn() {
    setNote(null);
    const r = await action.run(() => call(api.POST("/bookings/{id}/check-in", { params: { path: { id: b.id } } }), "Could not check in."));
    if (r.ok) {
      onChange(r.data.booking);
      setNote(r.data.warning ?? null);
    }
  }
  async function noShow() {
    setNote(null);
    const r = await action.run(() => call(api.POST("/bookings/{id}/no-show", { params: { path: { id: b.id } } }), "Could not mark as no-show."));
    if (r.ok) onChange(r.data);
  }

  return (
    <Card accent={overdue ? colors.coral : undefined}>
      <Label>Stay</Label>
      {overdue ? (
        <Body>{`${overdue} — was due out on ${formatDate(b.checkOut)} and is still checked in, so the room is held tonight. Check out if they've left; extend the stay on the web admin if they're staying.`}</Body>
      ) : null}
      {b.checkInClosedReason ? <Body>{b.checkInClosedReason}</Body> : null}
      {b.roomStillHeld ? <Body>{b.roomStillHeld.reason}</Body> : null}
      {can.lateArrival && can.checkIn ? <Body>{`Was due to arrive on ${formatDate(b.checkIn)}. Check in, or mark a no-show.`}</Body> : null}
      {can.checkIn ? (
        <>
          {occupant ? <Body>{occupant}</Body> : null}
          <Button
            title="Check in"
            busy={action.busy}
            disabled={can.needsRoom}
            onPress={() =>
              // Read before the action, not after it: the front desk may still go ahead.
              dirty
                ? ask("Room not cleaned", `${roomLabel(b)} is marked as not cleaned. Check ${b.guestName} in anyway?`, [{ text: "Back", style: "cancel" }, { text: "Check in anyway", onPress: () => void checkIn() }])
                : void checkIn()
            }
          />
          {can.needsRoom ? <Body muted>{b.checkInRoomNeeded?.reason ?? "Assign a room before checking in."}</Body> : null}
        </>
      ) : null}
      {can.noShow ? (
        <Button
          title="Mark no-show"
          variant="secondary"
          disabled={action.busy}
          onPress={() => ask("No-show", `Mark ${b.guestName} as a no-show? The booking's dates and price don't change.`, [{ text: "Cancel", style: "cancel" }, { text: "Mark no-show", onPress: () => void noShow() }])}
        />
      ) : null}
      {can.checkOut ? (
        leaving ? (
          <CheckOut
            booking={b}
            onBack={() => setLeaving(false)}
            onDone={(result) => {
              setLeaving(false);
              onChange(result.booking);
              setNote(isPositiveAmount(result.outstandingBalance) ? `${formatBaht(result.outstandingBalance)} still owed - collect it.` : null);
            }}
          />
        ) : (
          <Button
            title="Check out…"
            onPress={() => {
              setNote(null);
              setLeaving(true);
            }}
          />
        )
      ) : null}
      {!can.checkIn && !can.noShow && !can.checkOut ? <Body muted>{OCCUPANCY_LABELS[b.occupancyStatus]}</Body> : null}
      {note ? <Body>{note}</Body> : null}
      <ErrorText>{action.error}</ErrorText>
    </Card>
  );
}

/**
 * The one check-out confirmation (the web's CheckOutDialog): what is owed is said before the button, and
 * for a guest leaving early the desk decides whether the room is released and what they pay. Every
 * amount is the server's preview.
 */
function CheckOut({ booking: b, onBack, onDone }: { booking: Booking; onBack: () => void; onDone: (r: Schemas["CheckOutResult"]) => void }) {
  const { api } = useSignedIn();
  const action = useAction();
  const preview = useLoad(() => call(api.GET("/bookings/{id}/check-out/preview", { params: { path: { id: b.id } } }), "Could not work out the check-out."), [api, b.id]);
  const [plan, setPlan] = useState<"STAYED" | "FULL" | "KEEP" | null>(null);
  const p = preview.data;
  if (!p) {
    return (
      <View style={{ gap: 8 }}>
        {preview.loading ? <Loading /> : null}
        <ErrorText>{preview.error}</ErrorText>
        <Button title="Back" variant="secondary" onPress={onBack} />
      </View>
    );
  }
  const canShorten = p.early && p.shortenable;
  const after = canShorten && plan === "STAYED" ? p.shortenedOutstandingBalance : p.outstandingBalance;
  const owes = isPositiveAmount(after);

  async function confirm() {
    const shortenStay = canShorten && plan !== "KEEP";
    const r = await action.run(() =>
      call(
        api.POST("/bookings/{id}/check-out", { params: { path: { id: b.id } }, body: { shortenStay, chargeUnusedNights: shortenStay && plan === "FULL" } }),
        "Could not check out.",
      ),
    );
    if (r.ok) onDone(r.data);
  }

  return (
    <View style={{ gap: 8 }}>
      <Label>{`Check ${b.guestName} out now?`}</Label>
      {p.early && !p.shortenable ? <Body>{`Booked until ${formatDate(b.checkOut)}. ${p.reason ?? ""} The dates and price stay as they are.`}</Body> : null}
      {canShorten ? (
        <>
          <Body>{`Booked until ${formatDate(b.checkOut)} - leaving ${p.nightsReleased} night${p.nightsReleased === 1 ? "" : "s"} early. What does the guest pay for the room?`}</Body>
          <Choice
            options={[
              { value: "STAYED", label: "Nights stayed", hint: `room ${formatBaht(p.shortenedRoomTotal)}, released` },
              { value: "FULL", label: "Full booking", hint: `room ${formatBaht(p.currentRoomTotal)}, released` },
              { value: "KEEP", label: "Don't release", hint: `stays booked until ${formatDate(b.checkOut)}` },
            ]}
            value={plan}
            onChange={setPlan}
          />
        </>
      ) : null}
      {canShorten && !plan ? null : checkOutLines(p, after).map((line) => <Body key={line}>{line}</Body>)}
      {owes && (!canShorten || plan) ? <Body muted>Checking out doesn't collect it. Record the payment in the folio first, or check out and leave it as a debt.</Body> : null}
      <Row>
        <Button title={owes ? "Check out anyway" : "Check out"} busy={action.busy} disabled={canShorten && !plan} onPress={() => void confirm()} />
        <Button title="Back" variant="secondary" disabled={action.busy} onPress={onBack} />
      </Row>
      <ErrorText>{action.error}</ErrorText>
    </View>
  );
}

/**
 * The physical room. A stay in one part can be given any free room of its type; for a relocated stay the
 * phone offers only the part the server says needs a room now - the rest is done on the web admin.
 */
function RoomAssignment({ booking: b, onChange }: { booking: Booking; onChange: (b: Booking) => void }) {
  const relocated = b.segments.length > 1;
  const needed = b.checkInRoomNeeded ?? b.pendingRoomMove;
  if (b.status === "CANCELLED" || b.occupancyStatus === "CHECKED_OUT") return null;
  if (!relocated) return <RoomPicker key={b.roomUnitId ?? "none"} booking={b} roomId={b.roomId} current={b.roomUnitId} onChange={onChange} />;
  return (
    <>
      <Card>
        <Label>Rooms</Label>
        {b.segments.map((s) => (
          <Body key={s.id} muted>{`${formatDate(s.checkIn)} → ${formatDate(s.checkOut)} · ${s.room.name}${s.roomUnit ? ` · ${s.roomUnit.label}` : " · no room"}`}</Body>
        ))}
        <Body muted>A relocated stay - other changes to its rooms are made on the web admin.</Body>
      </Card>
      {needed ? <RoomPicker key={needed.segmentId} booking={b} roomId={needed.roomId} segmentId={needed.segmentId} current={null} reason={needed.reason} onChange={onChange} /> : null}
    </>
  );
}

function RoomPicker({
  booking: b,
  roomId,
  segmentId,
  current,
  reason,
  onChange,
}: {
  booking: Booking;
  roomId: string;
  segmentId?: string;
  current: string | null;
  reason?: string;
  onChange: (b: Booking) => void;
}) {
  const { api } = useSignedIn();
  const action = useAction();
  const units = useLoad(() => call(api.GET("/room-units"), "Could not load rooms."), [api]);
  const [unitId, setUnitId] = useState<string | null>(current);
  const options = (units.data ?? [])
    .filter((u) => u.roomId === roomId && u.isActive)
    .sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }))
    .map((u) => ({ value: u.id, label: u.label, hint: u.housekeepingStatus === "DIRTY" ? "not cleaned" : undefined }));

  async function save(roomUnitId: string | null) {
    const r = await action.run(() =>
      segmentId
        ? call(api.PUT("/bookings/{id}/segments/{segmentId}/room-unit", { params: { path: { id: b.id, segmentId } }, body: { roomUnitId } }), "Could not change the room.")
        : call(api.PUT("/bookings/{id}/room-unit", { params: { path: { id: b.id } }, body: { roomUnitId } }), "Could not change the room."),
    );
    if (r.ok) onChange(r.data);
  }

  return (
    <Card accent={current === null ? colors.amber : undefined}>
      <Label>Room</Label>
      {reason ? <Body>{reason}</Body> : null}
      <ErrorText>{units.error}</ErrorText>
      {units.loading && !units.data ? <Loading /> : null}
      <Choice options={options} value={unitId} onChange={setUnitId} />
      <Row>
        <Button title="Assign room" busy={action.busy} disabled={!unitId || unitId === current} onPress={() => void save(unitId)} />
        {/* A guest in the house always has a room - the server refuses to take it away. */}
        {current && b.occupancyStatus !== "CHECKED_IN" ? <Button title="Unassign" variant="secondary" disabled={action.busy} onPress={() => void save(null)} /> : null}
      </Row>
      <Body muted>The server checks the room is free for these dates.</Body>
      <ErrorText>{action.error}</ErrorText>
    </Card>
  );
}

function StatusPanel({ booking: b, onChange }: { booking: Booking; onChange: (b: Booking) => void }) {
  const { api, user } = useSignedIn();
  const action = useAction();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  // What marking PAID has to collect (the server's figure); null until asked, and never typed or worked out here.
  const [toCollect, setToCollect] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const actions = statusActions(b.status, b.occupancyStatus);
  if (actions.length === 0) return null;

  async function setStatus(status: Schemas["BookingStatus"], extra: { cancellationReason?: string; payment?: Schemas["FolioPaymentInput"] } = {}) {
    const r = await action.run(() =>
      call(api.PATCH("/bookings/{id}", { params: { path: { id: b.id } }, body: { status, ...extra } }), "Could not change the status."),
    );
    if (r.ok) {
      setCancelling(false);
      setReason("");
      setToCollect(null);
      setMethod(null);
      onChange(r.data);
    }
  }

  // PAID never writes money off: whatever is still owed has to come with the change as a payment, or the
  // server refuses it (BookingStatusInput.payment). Nothing owed - it is only a status change.
  async function markPaid() {
    const folio = await action.run(() => call(api.GET("/bookings/{id}/folio", { params: { path: { id: b.id } } }), "Could not load what is owed."));
    if (!folio.ok) return;
    const due = folio.data.amountToMarkPaid ?? folio.data.balanceDue;
    if (isPositiveAmount(due)) setToCollect(due);
    else confirmStatus("PAID", "Mark room paid", `Mark ${b.guestName}'s room as paid? Nothing more is owed. The guest gets an email.`);
  }

  function confirmStatus(to: Schemas["BookingStatus"], label: string, message: string) {
    ask(label, message, [
      { text: "Back", style: "cancel" },
      { text: label, onPress: () => void setStatus(to) },
    ]);
  }
  const reasonError = validateCancelReason(reason);

  return (
    <Card>
      <Label>Booking status</Label>
      <Row style={{ flexWrap: "wrap" }}>
        {actions
          .filter((a) => a.to !== "CANCELLED")
          .map((a) => (
            <Button
              key={a.to}
              title={a.label}
              variant="secondary"
              disabled={action.busy}
              onPress={() => (a.to === "PAID" ? void markPaid() : confirmStatus(a.to, a.label, `${a.label} for ${b.guestName}?`))}
            />
          ))}
      </Row>
      {toCollect ? (
        <View style={{ gap: 8 }}>
          <Body>{`${formatBaht(toCollect)} is still owed on this booking. Record how it was collected - for part of it, use "Record a payment" below.`}</Body>
          <Choice options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          <Row style={{ flexWrap: "wrap" }}>
            <Button
              title="Record and mark paid"
              busy={action.busy}
              disabled={!method}
              onPress={() =>
                method &&
                confirmAsActor("Mark room paid", `${method.toLowerCase()} payment of ${formatBaht(toCollect)} from ${b.guestName}. The guest gets an email.`, user.name, () => void setStatus("PAID", { payment: { method, amount: toCollect } }), "Record payment")
              }
            />
            <Button title="Back" variant="secondary" disabled={action.busy} onPress={() => setToCollect(null)} />
          </Row>
        </View>
      ) : null}
      {actions.some((a) => a.to === "CANCELLED") ? (
        cancelling ? (
          <View style={{ gap: 8 }}>
            <Field label="Why is it being cancelled?" value={reason} onChangeText={setReason} />
            <Row>
              <Button title="Cancel booking" variant="danger" busy={action.busy} disabled={!!reasonError} onPress={() => void setStatus("CANCELLED", { cancellationReason: reason.trim() })} />
              <Button title="Keep it" variant="secondary" onPress={() => setCancelling(false)} />
            </Row>
            <Body muted>The room is released and the guest gets an email.</Body>
          </View>
        ) : (
          <Button title="Cancel booking…" variant="danger" onPress={() => setCancelling(true)} />
        )
      ) : null}
      <ErrorText>{action.error}</ErrorText>
    </Card>
  );
}

/** The folio's lines, zero ones left out except the balance. The server's figures as they are, never added up. */
function folioRows(f: Schemas["BookingFolio"]): [string, string][] {
  const rows: [string, string, boolean][] = [
    ["Room", f.roomTotal, true],
    ["Early departure charge", f.earlyDepartureFee, isPositiveAmount(f.earlyDepartureFee)],
    [`Overstay, ${f.overstayNights} night${f.overstayNights === 1 ? "" : "s"}${f.overstayIncludesTonight ? " incl. tonight" : ""}`, f.overstayTotal, isPositiveAmount(f.overstayTotal)],
    ["Restaurant & spa charges", f.roomChargesGross, isPositiveAmount(f.roomChargesGross)],
    ["Total", f.folioTotal, true],
    ["Paid", f.paidTotal, isPositiveAmount(f.paidTotal)],
    ["Settled outside the system", f.settledOutside, isPositiveAmount(f.settledOutside)],
    ["Paid in advance (credit)", f.creditBalance, isPositiveAmount(f.creditBalance)],
    ["Balance due", f.balanceDue, true],
  ];
  return rows.filter(([, , show]) => show).map(([label, amount]) => [label, formatBaht(amount)]);
}

/**
 * The server's folio figures, the settlement history and the restaurant charges behind them, and a
 * payment form. Nothing is added up on the phone: every figure here is the server's.
 */
function Folio({ booking: b, version, onPaid }: { booking: Booking; version: number; onPaid: () => void }) {
  const { api, user } = useSignedIn();
  const folio = useLoad(() => call(api.GET("/bookings/{id}/folio", { params: { path: { id: b.id } } }), "Could not load the folio."), [api, b.id, version]);
  const payments = useLoad(() => call(api.GET("/bookings/{id}/folio-payments", { params: { path: { id: b.id } } }), "Could not load payments."), [api, b.id, version]);
  const orders = useLoad(() => call(api.GET("/bookings/{id}/pos-orders", { params: { path: { id: b.id } } }), "Could not load room charges."), [api, b.id, version]);
  const [method, setMethod] = useState<Schemas["FolioPaymentMethod"] | null>(null);
  const [amount, setAmount] = useState("");
  const pay = useAction();
  const parsed = parsePaymentAmount(amount);

  return (
    <Card>
      <Label>Folio</Label>
      <ErrorText>{folio.error}</ErrorText>
      {folio.data ? (
        <>
          {folioRows(folio.data).map(([label, amount]) => (
            <Row key={label} style={{ justifyContent: "space-between" }}>
              <Body muted style={{ flex: 1 }}>{label}</Body>
              <Body>{amount}</Body>
            </Row>
          ))}
        </>
      ) : folio.loading ? (
        <Loading />
      ) : null}

      {orders.data && orders.data.length > 0 ? (
        <View style={{ gap: 4 }}>
          <Label>Charged to the room</Label>
          {orders.data.map((o) => (
            <Row key={o.orderId} style={{ justifyContent: "space-between" }}>
              <Body muted style={{ flex: 1 }}>{`${formatTimestamp(o.paidAt)} · ${o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}`}</Body>
              <Body>{formatBaht(o.amount)}</Body>
            </Row>
          ))}
        </View>
      ) : null}
      <ErrorText>{orders.error}</ErrorText>

      {payments.data && payments.data.length > 0 ? (
        <View style={{ gap: 4 }}>
          <Label>Payments</Label>
          {payments.data.map((p) => (
            <Row key={p.id} style={{ justifyContent: "space-between" }}>
              <Body muted>{`${formatTimestamp(p.createdAt)} · ${p.method.toLowerCase()}`}</Body>
              <Body>{formatBaht(p.amount)}</Body>
            </Row>
          ))}
        </View>
      ) : null}
      <ErrorText>{payments.error}</ErrorText>

      {isPositiveAmount(folio.data?.balanceDue) ? (
        <View style={{ gap: 8 }}>
          <Label>Record a payment</Label>
          <Choice options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          <Field label="Amount (฿)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          {amount.trim() && !parsed ? <ErrorText>Enter an amount like 1500 or 1500.50</ErrorText> : null}
          <Button
            title="Record payment"
            busy={pay.busy}
            disabled={!method || !parsed}
            onPress={() =>
              method &&
              parsed &&
              confirmAsActor("Record payment", `${method.toLowerCase()} payment of ${formatBaht(parsed)} on ${b.guestName}'s folio.`, user.name, async () => {
                const r = await pay.run(() =>
                  recordPayment(
                    () => call(api.POST("/bookings/{id}/folio-payments", { params: { path: { id: b.id } }, body: { method, amount: parsed } }), "Could not record the payment."),
                    () => call(api.GET("/bookings/{id}/folio-payments", { params: { path: { id: b.id } } }), "Could not load payments."),
                    payments.data ? payments.data.map((p) => p.id) : null,
                    { method, amount: parsed },
                  ),
                );
                if (r.ok) {
                  setAmount("");
                  setMethod(null);
                  onPaid();
                }
              }, "Record payment")
            }
          />
          <Body muted>Any amount up to the balance: restaurant and spa charges are covered first, then the room. The room turns paid by itself once it is covered.</Body>
          <ErrorText>{pay.error}</ErrorText>
        </View>
      ) : null}
    </Card>
  );
}

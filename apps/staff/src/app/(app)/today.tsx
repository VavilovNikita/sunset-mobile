import { View } from "react-native";
import { router } from "expo-router";
import { call } from "@sunset/api-client";
import { formatDate, hotelDateKey } from "@sunset/core";
import type { Schemas } from "@sunset/api-client/staff";
import { Body, Card, ErrorText, Label, Loading, Screen, Title, colors } from "@sunset/ui";
import { RequireCapability } from "../../components/Guard";
import { BookingRow } from "../../components/BookingRow";
import { useLoad } from "../../lib/hooks";
import { useSignedIn } from "../../lib/session";

export default function Today() {
  return (
    <RequireCapability capability="frontdesk">
      <TodayBody />
    </RequireCapability>
  );
}

function Section({ title, empty, rows, showDirty }: { title: string; empty: string; rows: Schemas["TodayBoardEntry"][]; showDirty?: boolean }) {
  return (
    <View style={{ gap: 8 }}>
      <Label>{`${title} (${rows.length})`}</Label>
      {rows.length === 0 ? <Body muted>{empty}</Body> : null}
      {rows.map((row) => (
        <BookingRow key={row.booking.id} booking={row.booking} entry={row} showDirty={showDirty} />
      ))}
    </View>
  );
}

/** Today's room conflicts, the server's list and words - the ones to act on in coral, ordinary turnovers plain. */
function Conflicts({ items }: { items: Schemas["RoomConflict"][] }) {
  if (items.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      <Label>Room conflicts today</Label>
      {items.map((c) => (
        <Card key={`${c.kind}-${c.bookingId}-${c.roomLabel ?? ""}`} accent={c.informational ? undefined : colors.coral} onPress={() => router.push(`/bookings/${c.bookingId}`)}>
          <Body muted={c.informational}>{c.text}</Body>
        </Card>
      ))}
    </View>
  );
}

/** The front desk's day (GET /bookings/today): who arrives, who leaves, who is in the house. */
function TodayBody() {
  const { api } = useSignedIn();
  const board = useLoad(() => call(api.GET("/bookings/today"), "Could not load today's board."), [api], { pollMs: 30_000 });
  return (
    <Screen>
      <Title>{`Today · ${formatDate(hotelDateKey(new Date()))}`}</Title>
      <ErrorText>{board.error}</ErrorText>
      {board.loading && !board.data ? <Loading /> : null}
      {board.data ? (
        <>
          <Conflicts items={board.data.roomConflicts ?? []} />
          <Section title="Arriving" empty="No arrivals today." rows={board.data.arrivingToday} showDirty />
          <Section title="Departing" empty="No departures today." rows={board.data.departingToday} />
          <Section title="In house" empty="Nobody is in the house." rows={board.data.inHouse} />
        </>
      ) : null}
    </Screen>
  );
}

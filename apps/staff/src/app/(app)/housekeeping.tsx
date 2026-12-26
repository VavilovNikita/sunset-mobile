import { useState } from "react";
import { call } from "@sunset/api-client";
import type { Schemas } from "@sunset/api-client/staff";
import { Badge, Body, Button, Card, Choice, ErrorText, Loading, Row, Screen, colors } from "@sunset/ui";
import { RequireCapability } from "../../components/Guard";
import { can } from "../../lib/access";
import { overdueLabel } from "../../lib/frontDesk";
import { useAction, useLoad } from "../../lib/hooks";
import { useSignedIn } from "../../lib/session";

type Unit = { id: string; label: string; isActive: boolean; housekeepingStatus: Schemas["HousekeepingStatus"]; notes: string[] };

/** What decides which room to clean first. The board carries no guest names, by design. */
function boardNotes(r: Schemas["HousekeepingRoom"]): string[] {
  return [
    r.outOfOrder ? "Out of order" : null,
    r.arrivingToday ? "Arrival today" : null,
    r.departingToday ? "Leaving today" : null,
    r.overdueDays > 0 ? overdueLabel(r.overdueDays) : null,
    r.occupied ? "Guest in the room" : null,
  ].filter((n): n is string => n !== null);
}

export default function Housekeeping() {
  return (
    <RequireCapability capability="housekeeping.view">
      <HousekeepingBody />
    </RequireCapability>
  );
}

function HousekeepingBody() {
  const { api, user } = useSignedIn();
  const mayChange = can(user, "housekeeping.change");
  // The Housekeeping board says who is arriving and leaving; below that right the plain room list is all there is.
  const units = useLoad<Unit[]>(async () => {
    if (mayChange) {
      const r = await call(api.GET("/housekeeping/rooms"), "Could not load rooms.");
      return r.ok ? { ...r, data: r.data.map((u) => ({ id: u.roomUnitId, label: u.unitLabel, isActive: u.isActive, housekeepingStatus: u.housekeepingStatus, notes: boardNotes(u) })) } : r;
    }
    const r = await call(api.GET("/room-units"), "Could not load rooms.");
    return r.ok ? { ...r, data: r.data.map((u) => ({ id: u.id, label: u.label, isActive: u.isActive, housekeepingStatus: u.housekeepingStatus, notes: [] })) } : r;
  }, [api, mayChange], { pollMs: 30_000 });
  const [show, setShow] = useState<"DIRTY" | "ALL">("DIRTY");
  const change = useAction();
  const [changing, setChanging] = useState<string | null>(null);

  async function setStatus(unit: Unit, housekeepingStatus: Schemas["HousekeepingStatus"]) {
    setChanging(unit.id);
    const r = await change.run(() =>
      call(api.PATCH("/room-units/{id}/housekeeping", { params: { path: { id: unit.id } }, body: { housekeepingStatus } }), "Could not update the room."),
    );
    setChanging(null);
    if (r.ok && units.data) units.apply(units.data.map((u) => (u.id === r.data.id ? { ...u, housekeepingStatus: r.data.housekeepingStatus } : u)));
  }

  const list = (units.data ?? [])
    .filter((u) => u.isActive && (show === "ALL" || u.housekeepingStatus === "DIRTY"))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  return (
    <Screen>
      <Choice
        options={[
          { value: "DIRTY", label: "To clean" },
          { value: "ALL", label: "All rooms" },
        ]}
        value={show}
        onChange={setShow}
      />
      {!mayChange ? <Body muted>You can see the board; housekeeping or a cashier marks rooms clean.</Body> : null}
      <ErrorText>{units.error}</ErrorText>
      <ErrorText>{change.error}</ErrorText>
      {units.loading && !units.data ? <Loading /> : null}
      {units.data && list.length === 0 ? <Body muted>{show === "DIRTY" ? "Every room is clean." : "No rooms."}</Body> : null}
      {list.map((unit) => (
        <Card key={unit.id} accent={unit.housekeepingStatus === "DIRTY" ? colors.sand : colors.sea}>
          <Row style={{ justifyContent: "space-between" }}>
            <Body>{`Room ${unit.label}`}</Body>
            <Badge text={unit.housekeepingStatus === "DIRTY" ? "Not cleaned" : "Clean"} color={unit.housekeepingStatus === "DIRTY" ? colors.coralDeep : colors.sea} />
          </Row>
          {unit.notes.length > 0 ? <Body muted>{unit.notes.join(" · ")}</Body> : null}
          {mayChange ? (
            <Button
              title={unit.housekeepingStatus === "DIRTY" ? "Mark clean" : "Mark not cleaned"}
              variant="secondary"
              busy={changing === unit.id}
              disabled={change.busy}
              onPress={() => void setStatus(unit, unit.housekeepingStatus === "DIRTY" ? "CLEAN" : "DIRTY")}
            />
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

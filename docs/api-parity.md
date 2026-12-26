# API parity: what changed on 26 December 2026

The vendored contract was from late November; it is now sunset `master` of 25 December. Branch `night/api-parity`.

## Was broken against the current backend

| Screen | What happened | Now |
|---|---|---|
| Booking card, "Mark paid" | 409 whenever anything was owed: `PAID` needs the payment with it | Asks how it was collected and sends the server's exact amount |
| My schedule (manager) | "On shift today" was a 403: attendance is ADMIN or HR | Shown to ADMIN and HR only |
| Settings, Fingerprint terminals (manager) | 403: ADMIN only | Hidden below ADMIN |
| Housekeeping (HOUSEKEEPER below cashier) | Could not mark a room clean | Can, and sees arrivals and departures |
| Spa schedule (THERAPIST below cashier) | No access | Read only |
| Booking card, relocated stay | Showed the last room; could not be given the room it waits for | Tonight's room, and a picker for the part the server names |
| Typed amounts | A comma was dropped: `7,50` became 750 | The web's rule: a comma is the decimal point unless it groups thousands |

## Added

- Check-out: the server's preview before the button; an early leaver's room can be released, with or without charging the nights.
- Today: room conflicts, who still holds a room. Night audit: never-arrived stays, unpaid balances.
- Calendar: a guest waiting for a new room is still in the old one.
- Cash shift: cash taken for rooms, "note required", the warning about other people's open orders.
- Spa: "Add to the bill" for treatments the order misses.
- Guest app: dish photos with the credit their licence asks for.

## Deliberately left to the web admin

Payslips, medical certificates and sick leave, roster editing, "Rearrange and extend", menu photo uploads, date changes and relocations.

## Needs a backend change first

- Employees' own attendance punches: there is no endpoint for them.
- Expected cash for an open shift: the server doesn't send it, and the app doesn't compute money.
- Push notifications.

## To check on a phone

Everything above was driven in the browser preview against a local backend, not on a device: photo sizes in the guest menu, the decimal key of the phone's own keyboard, and long room lists.

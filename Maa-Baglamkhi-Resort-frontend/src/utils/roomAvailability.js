// HAG-35/37 — one shared "confirmed-room" basis for every UI surface that
// answers "is this room free?".
//
// The inventory `rooms.status` column only flips on check-in/check-out, so a
// freshly CONFIRMED booking (the common case) leaves its room reading
// "available" everywhere the UI derives availability from bookings. This
// module is the single source of truth for the confirmed basis both the
// Add Room section (components/Hotel/Room.jsx) and the BookingFlow room row
// (components/Hotel/BookingFlow.jsx getRoomNumbersForCategory) use, and the
// node scenario suite asserts the same basis through this same file.
//
// A room counts as BOOKED when a booking whose status is
// confirmed / checked_in / reserved (open — not cancelled/checked-out)
// covers it. This is intentionally independent of `rooms.status` (the
// out-of-service buckets still read that) and, unlike the dashboard
// donut (HAG-35 BUG-O), it is NOT restricted to stays spanning today —
// an Add Room surface must mark a room that has a confirmed booking for
// ANY future stay, because the user may want to book different dates.
//
// Dependency-free on purpose (no React, no axios) so the CJS node test
// suite can `import()` it and assert the FE basis without a DOM.

// Open, confirmed-basis statuses. Kept loose (includes-matches) on purpose:
// the status strings in this codebase are display-ish ("Checked In", "Confirmed").
const CONFIRMED_BASIS = ["confirmed", "checked in", "checked_in", "reserved", "booked"];

// Closed statuses that must NEVER contribute a room to the booked set.
const CLOSED_BASIS = [
  "cancel",
  "check out",
  "checked out",
  "checkout",
  "completed",
  "settled",
];

export const isConfirmedBasisStatus = (status) => {
  const s = String(status || "").toLowerCase();
  if (!s) return false;
  if (CLOSED_BASIS.some((k) => s.includes(k))) return false;
  return CONFIRMED_BASIS.some((k) => s.includes(k));
};

// A stay [checkIn, checkOut) overlaps [otherIn, otherOut) — half-open
// intervals, so a check-out day that is another stay's check-in day is
// free (the guest leaves that morning; the backend 409 guard is the
// final authority either way).
export const staysOverlap = (aIn, aOut, bIn, bOut) => {
  if (!aIn || !aOut || !bIn || !bOut) return false;
  return aIn < bOut && bIn < aOut;
};

// Normalised "all-bookings" row shape differs subtly by source:
//   /hotel/all-bookings  -> booking_status, check_in, check_out, rooms (", " string)
//   expandBookings rows  -> bookingStatus, checkIn, checkOut, roomNumber
//   BookingFlow normalised -> spreads the raw row (check_in/booking_status)
// Read both casings so every consumer can hand its own rows in.
const rowRoomKeys = (row) => {
  const raw =
    row.roomNumber ??
    row.room_no ??
    row.roomNo ??
    (Array.isArray(row.rooms) ? row.rooms : row.rooms);
  const items = Array.isArray(raw)
    ? raw.map((r) => (typeof r === "string" ? r : r?.room_number || r?.roomNumber || r?.roomNo || ""))
    : String(raw || "")
        .split(",")
        .map((r) => r.trim());
  return items
    .filter(Boolean)
    .map((r) => String(r).trim().toLowerCase());
};

const rowDates = (row) => ({
  checkIn: String(row.check_in || row.checkIn || "").slice(0, 10),
  checkOut: String(row.check_out || row.checkOut || "").slice(0, 10),
});

// Map<lower-room-key, Array<{checkIn, checkOut}>> of confirmed-basis stays.
// The single "which rooms are booked and when" primitive every surface uses.
export const confirmedRoomStays = (rows) => {
  const map = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    if (!row || !isConfirmedBasisStatus(row.bookingStatus || row.booking_status)) return;
    const { checkIn, checkOut } = rowDates(row);
    rowRoomKeys(row).forEach((key) => {
      const list = map.get(key) || [];
      // Skip stays with no usable dates — a confirmed row without dates
      // still marks the room booked (it has an open booking on it); an
      // empty stay array entry means "unknown window", and overlap
      // checks treat it conservatively as a full block via the caller's
      // `booked` flag (room shown as Booked, selectable only when the
      // caller has no dates to compare).
      list.push({ checkIn, checkOut });
      map.set(key, list);
    });
  });
  return map;
};

// The room-number set (lower-cased) with at least one confirmed-basis stay.
export const confirmedBookedRoomKeys = (rows) => new Set(confirmedRoomStays(rows).keys());

// For the BookingFlow room row: does this room have a confirmed stay that
// OVERLAPS the new stay [newIn, newOut)? Only an actual overlap blocks
// the option — per the card, a confirmed-booked room stays selectable when
// the new dates don't collide with the confirmed one, and the backend 409
// duplicate guard remains the final authority. With no form dates yet
// there is nothing to collide with, so it is not blocked (the "Booked"
// marker is still shown so the user sees the room has a confirmed stay).
export const roomBlockedForStay = (roomKey, rows, newIn, newOut) => {
  const key = String(roomKey || "").trim().toLowerCase();
  const stays = confirmedRoomStays(rows).get(key);
  if (!stays) return false;
  if (!newIn || !newOut) return false;
  return stays.some(
    (s) => s.checkIn && s.checkOut && staysOverlap(newIn, newOut, s.checkIn, s.checkOut),
  );
};

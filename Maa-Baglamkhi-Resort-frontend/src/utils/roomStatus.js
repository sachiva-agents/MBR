export function isClean(status) {
  const key = String(status || "").trim().toLowerCase().replace(/[_\s]+/g, " ");
  return key === "clean" || key === "vacant clean";
}

export function isReadyForBooking(room) {
  if (!isClean(room.status || room.housekeepingLabel)) return false;
  if (room.occupied || room.isOccupied) return false;
  const status = [room.hotelStatus, room.guestStatus].join(" ").replace(/[_-]/g, " ");
  return !/\b(occupied|booked|reserved|blocked|maintenance|dirty|cleaning|checked in|out of (order|service))\b/i.test(status);
}

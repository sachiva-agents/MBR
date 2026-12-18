import { billableFolioLines } from "../src/utils/folioLines.js";
import { normalizeRooms, expandBookings, buildStaySummary } from "../src/components/Dashboard/stayoverUtils.js";

test("folio refunds and discounts reduce charges once, payments stay separate", () => {
  const lines = billableFolioLines([
    {entry_type:"Room Charge", amount:1000},
    {entry_type:"Extra Charge", amount:8000},
    {entry_type:"Discount", amount:400},
    {entry_type:"Refund", amount:200},
    {entry_type:"Payment", amount:6100},
  ]);
  expect(lines.map(line => line.amount)).toEqual([1000,8000,-400,-200]);
  expect(lines[3].description).toMatch(/^Refund/);
});

test("a confirmed dormitory leaves available inventory only on its booking dates", () => {
  const rooms = normalizeRooms([{roomNumber:"D1",categoryName:"Deluxe Dormitory",status:"Available"}]);
  const bookings = expandBookings([
    {id:1, rooms:"D1", status:"cancelled",check_in:"2026-12-17",check_out:"2026-12-20"},
    {id:2, rooms:"D1", status:"confirmed",check_in:"2026-12-18",check_out:"2026-12-19"},
  ]);
  const days = buildStaySummary(rooms, bookings, "2026-12-17", 4, "2026-12-17");
  expect(days.map(day => day.availableCount)).toEqual([1,0,0,1]);
  expect(days[1].board.confirmed[0].roomNumber).toBe("D1");
});

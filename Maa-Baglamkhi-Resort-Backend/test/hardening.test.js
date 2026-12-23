jest.mock("../src/config/db",()=>({query:jest.fn()}));
const {channels,install}=require("../src/middleware/socketAccess");
const {round2}=require("../src/utils/folioTotals");
test("channel access follows role and custom grants",()=>{
  expect(channels({role:"cleaner"})).toEqual(["housekeeping"]);
  expect(channels({role:"waiter"})).toEqual(["restaurant"]);
  expect(channels({role:"staff"})).toEqual([]);
  expect(channels({role:"waiter",configured:true,permissions:[]})).toEqual([]);
  expect(channels({role:"custom",configured:true,permissions:["kitchen.manage"]})).toEqual(["restaurant"]);
});
test("anonymous sockets cannot subscribe",async()=>{
  const io={use:jest.fn(),on:jest.fn()};
  install(io);
  const next=jest.fn();
  await io.use.mock.calls[0][0]({handshake:{}},next);
  expect(next).toHaveBeenCalledWith(expect.any(Error));
});
test.each([[1.005,1.01],[-1.005,-1.01],[10.075,10.08],["1,234.565",1234.57]])("symmetric rounding %s",(n,expected)=>expect(round2(n)).toBe(expected));

test.each(["daily","weekly","custom"])("backup %s accepts a MySQL Date and runs once per slot",scheduleType=>{
  const {slotDue}=require("../src/services/backupScheduler");
  const now=new Date(2026,11,23,3,1);
  const settings={enabled:true,scheduleType,dailyTime:"03:00",customCron:"0 3 * * *",weeklyDay:now.getDay(),lastRunAt:new Date(2026,11,22,18)};
  expect(slotDue(settings,now)).toBe(true);
  expect(slotDue({...settings,lastRunAt:now},now)).toBe(false);
  expect(slotDue({...settings,lastRunAt:"2026-12-23 03:00:00"},now)).toBe(false);
});

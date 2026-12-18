import { paymentSummary } from "../src/utils/paymentSummary.js";
const rows = ["payment","payment","refund","payment","payment"].map((payment_type,i) => ({
  payment_type, amount:[600.01,399.99,50,100,200][i],payment_mode:i?"UPI":"Cash",
  date:i?"2026-12-18":"2026-12-17", status:["completed","completed","completed","pending","cancelled"][i],
  bill_id:12, reference:"PAY-"+i,
}));
const summary = (period={},mode="all",search="")=>paymentSummary(rows,period,mode,search,m=>m);
test("all statuses visible, only settled cash flows count",()=>{
  const result=summary();
  expect(result.history).toHaveLength(5);
  expect(result).toMatchObject({gross:1000,refunds:50,net:950,completed:3});
  expect(result.history[2].amount).toBe(-50);
});
test("history and cards use the same search, period and mode",()=>{
  expect(summary({from:"2026-12-18"},"UPI").net).toBe(349.99);
  expect(summary({to:"2026-12-17"}).net).toBe(600.01);
  expect(summary({},"all","pay-2").net).toBe(-50);
});

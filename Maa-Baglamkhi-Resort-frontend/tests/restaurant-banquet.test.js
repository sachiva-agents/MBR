import {normalizeBill,groupBillItems} from "../src/utils/restaurantBill.js";
import {normalizeBooking,deriveBookingFinancials,defaultPricingConfig} from "../src/pages/banquetUtils.js";

test("paid table retains visit and guest",()=>{
  expect(normalizeBill({table_number:"11",customer_name:"QA Guest",token_id:111,
    payment_status:"Generated",paid_amount:"1050",total:"1050"}))
    .toMatchObject({tableNumber:"11",customerName:"QA Guest",tokenId:111,invoiceStatus:"Paid"});
});

test("merge identical invoice lines only and preserve order rows",()=>{
  const rows=[500,500,400].map((rate,id)=>({id,rate,qty:1,name:"Tea"}));
  expect(groupBillItems(rows).map(line=>line.qty)).toEqual([2,1]);
  expect(rows.map(line=>line.qty)).toEqual([1,1,1]);
});

test("reservation reload preserves menu and recomputes stale payment status",()=>{
  const booking=normalizeBooking(normalizeBooking({status:"confirmed",meta:{receiptFileName:"abc",manualCustomMenuItems:["Tea"]},
    advance:12000,refundAmount:1000,hallCharge:2000,mealCharge:58000,discount:1000,gstPercent:0,
    netReceived:59000,paymentStatus:"Paid"}));
  expect(booking.receiptFileName).toBe("abc");
  expect(booking.manualCustomMenuItems).toEqual(["Tea"]);
  expect(deriveBookingFinancials(booking,[],defaultPricingConfig)).toMatchObject({
    grandTotal:59000,netReceived:11000,balanceDue:48000,paymentStatus:"Partial"});
});

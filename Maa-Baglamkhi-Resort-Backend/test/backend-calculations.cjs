// Requires an initialized disposable booking test database. Never contacts external services.
const assert = require("node:assert/strict");
if (process.env.NODE_ENV !== "test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST)) {
  throw Error("A disposable booking test database is required");
}
process.env.WHATSAPP_OUTBOUND_DISABLED = "1";
process.env.JWT_SECRET = require("node:crypto").randomUUID();
const db = require("../src/config/db");
const app = require("../src/app").app;
const request = require("supertest")(app);
const { buildPaymentReceipt } = require("../src/services/ThermalPrintService");
const q = async (sql, params) => (await db.query(sql, params))[0];

async function main() {
  const [admin] = await q("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token = require("jsonwebtoken").sign(admin, process.env.JWT_SECRET);
  const call = async (method, path, body, status = 200) => {
    const r = await request[method]("/api/"+path).set("Authorization","Bearer "+token).send(body);
    assert.equal(r.status,status,path+" "+JSON.stringify(r.body).slice(0,350));
    return r.body;
  };
  const probe = await q("INSERT INTO employees (employee_code,first_name,base_salary,is_active) VALUES (?, 'Payroll Probe', 31000, 1)", ["QA"+Date.now()]);
  const data = {employee_id:probe.insertId, month:"2027-01", salary:1000};
  const createdPay = await call("post","payroll/payments",data,201);
  const path = "payroll/payments/"+createdPay.payment.id;
  const original=await call("get",path);
  const revised = await call("patch",path,{allowances:100.25,deductions:50});
  assert.equal(Number(revised.payment.net_salary),1050.25);
  await call("patch",path,{deductions:2000},400);
  await call("patch",path,{allowances:1,expectedAmounts:original},409);
  assert.equal(Number((await call("get",path)).net_salary),1050.25);
  await call("patch",path,{status:"approved"});
  await call("patch",path,{allowances:1},409);
  await call("get","payroll/estimate/"+probe.insertId+"?month=2027-13",undefined,400);
  console.log("PASS payroll create, revised net and invalid inputs");
  const receipt = gst => buildPaymentReceipt({items:[{name:"Tea",price:101}],gst});
  assert.match(receipt(0),/TOTAL: Rs. 101.00/);
  assert.match(receipt(5.05),/TOTAL: Rs. 106.05/);
  assert.match(receipt(5.05),/SGST +2.53/);
  assert.match(receipt(5.05),/CGST +2.52/);
  assert(require("../src/services/whatsappService").formatDateShort("2026-06-01"));
  console.log("PASS receipt and booking date");
  const [method] = await q("SELECT id FROM payment_methods LIMIT 1");
  const [booking] = await q("SELECT id FROM bookings LIMIT 1");
  const paid = () => require("../src/utils/folioTotals").getAdvancePaid(booking.id);
  const before = await paid();
  const day = "2034-06-01";
  const range = "?from="+day+"&to="+day;
  const bill = await q("INSERT INTO bills(table_number,total,created_at) VALUES ('QA',1000,?)",[day+" 18:30:00"]);
  try {
    for (const [amount,type,status] of [[600,"payment","completed"],[400,"payment","completed"],[100,"payment","pending"]]) {
      await q("INSERT INTO payments(booking_id,bill_id,amount,payment_method_id,payment_type,status,created_at) VALUES (?,?,?,?,?,?,?)",
        [booking.id,bill.insertId,amount,method.id,type,status,day+" 18:31:00"]);
    }
    assert.equal(await paid(),before+1000);
    const rows = await call("get","accounts/reconciliation/items"+range);
    const match = rows.find(row=>row.sourceId===bill.insertId && row.sourceType==="restaurant_bill");
    assert.equal(match?.matchStatus,"matched");
    await q("INSERT INTO payments(booking_id,bill_id,amount,payment_method_id,payment_type,status,created_at) VALUES (?,?,50,?,'refund','completed',?)",
      [booking.id,bill.insertId,method.id,day+" 19:30:00"]);
    const summary = await call("get","accounts/reconciliation/summary"+range);
    assert.equal(summary.totalBankIn,1000);
    assert.equal(summary.totalBankOut,50);
    assert.equal(summary.partialAmount,50);
    const [movement] = await q("SELECT id FROM payments WHERE bill_id=? AND amount=400",[bill.insertId]);
    const link = {bankLedgerId:movement.id,sourceId:bill.insertId,sourceType:"restaurant_bill"};
    await call("post","accounts/reconciliation/unmatch",link);
    const afterUnlink = (await call("get","accounts/reconciliation/items"+range)).find(x=>x.sourceId===bill.insertId && x.sourceType==="restaurant_bill");
    assert.equal(afterUnlink.bankAmount,550);
    await call("post","accounts/reconciliation/match",link);
    assert.equal((await call("get","accounts/reconciliation/summary"+range)).partialAmount,50);
    assert.equal(await paid(),before+1000);
    console.log("PASS multiple settlements, refunds, date range and reconciliation");
  } finally {
    await q("DELETE FROM payments WHERE bill_id=?",[bill.insertId]);
    await q("DELETE FROM bills WHERE id=?",[bill.insertId]);
  }

  const sale = await q("INSERT INTO bills(table_number,total) VALUES ('QA',1000)");
  try {
    const source = {sourceType:"restaurant_bill",sourceId:sale.insertId,paymentMode:"Credit Card"};
    await call("post","accounts/settle-pending-bill",{...source,amount:-10},400);
    await call("post","accounts/settle-pending-bill",{...source,amount:600});
    const results = await Promise.all([1,2].map(()=>request.post("/api/accounts/settle-pending-bill").set("Authorization","Bearer "+token).send({...source,amount:400})));
    assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
    const [settled] = await q("SELECT paid_amount,payment_method FROM bills WHERE id=?",[sale.insertId]);
    assert.equal(Number(settled.paid_amount),1000);
    assert.equal(settled.payment_method,"card");
    console.log("PASS concurrent settlement and original payment method");
  } finally {
    await q("DELETE FROM payments WHERE bill_id=?",[sale.insertId]);
    await q("DELETE FROM bills WHERE id=?",[sale.insertId]);
  }

  const profit = {centerName:"Spa",entryDate:day,incomeAmount:500,expenseAmount:100,notes:"QA"};
  const spaNet = async () => (await call("get","accounts/extended-summary")).profitCenters.find(c=>c.centerName==="Spa").net;
  const startNet = await spaNet();
  const entry = await call("post","accounts/profit-centers",profit,201);
  try {
    assert.equal(await spaNet(), startNet+400);
    const listed = (await call("get","accounts/profit-centers")).find(x=>x.id===entry.id);
    assert.equal(listed.center_name,"Spa");
    assert.equal(listed.notes,"QA");
    await call("put","accounts/profit-centers/"+entry.id,{...profit,incomeAmount:800});
    const [sum] = await q("SELECT SUM(IF(entry_type='debit',amount,-amount)) AS difference FROM transaction_entries WHERE transaction_id=?",[entry.id]);
    assert.equal(Number(sum.difference),0);
    assert.equal(await spaNet(), startNet+700);
  } finally {
    await call("delete","accounts/profit-centers/"+entry.id);
  }
  assert.equal(await spaNet(),startNet);
  console.log("PASS balanced profit journal, edit, deletion and departmental totals");

  const name = "QA stock "+Date.now();
  const {id} = await call("post","inventory",{name,stock:10,price:5,branch:"QA",category:"QA",unit:"kg"},201);
  try {
    const movement = {itemId:id,direction:"OUT",quantity:7};
    const results = await Promise.all([1,2].map(()=>request.post("/api/inventory/stock-action").set("Authorization","Bearer "+token).send(movement)));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.equal((await call("post","inventory/stock",{itemId:id,direction:"IN",quantity:1.5})).stock,4.5);
    const purchase = await call("post","inventory/purchases",{itemId:id,itemName:name,quantityReceived:2,rate:5,vendorName:"QA"},201);
    assert(purchase.stockUpdated);
    for (const route of ["stats","setup/categories","setup/stores","setup/vendors","purchases","reports/stock-value","reports/vendor-spend","reports/expiry-batches","reports/consumption","reports/audit-trail"]) {
      await call("get","inventory/"+route);
    }
    const stock = (await call("get","inventory/stock")).find(item=>item.itemName===name);
    assert.equal(stock.stock,6.5);
    assert.equal(stock.stockValue,32.5);
    await call("put","inventory/vendor-inwards/"+purchase.id,{vendorName:"QA Edited"});
    const [afterEdit] = await q("SELECT stock FROM inventory WHERE id=?",[id]);
    assert.equal(Number(afterEdit.stock),6.5);
    await call("post","inventory/stock",{itemId:id,direction:"OUT",quantity:6});
    await call("delete","inventory/vendor-inwards/"+purchase.id,undefined,409);
    console.log("PASS concurrent stock changes, purchases, reports and valuation");
  } finally {
    await q("DELETE FROM inventory_vendor_inwards WHERE item_id=? AND item_name=?",[id,name]);
    await q("DELETE FROM inventory_stock_ledger WHERE item_id=? AND item_name=?",[id,name]);
    await q("DELETE FROM inventory WHERE id=?",[id]);
  }
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});

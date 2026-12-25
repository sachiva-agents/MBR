if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();

const assert=require("node:assert/strict");
const db=require("../src/config/db");
const request=require("supertest")(require("../src/app").app);
async function main(){
  await require("../src/models/RoomServiceModel").ensureSchema();
  const [[admin]]=await db.query("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token=require("jsonwebtoken").sign(admin,process.env.JWT_SECRET);
  async function call(method,url,body={}){
    const r=await request[method]("/api/"+url).set("Authorization","Bearer "+token).send(body);
    assert.ok(r.status>=200&&r.status<300,url+" "+JSON.stringify(r.body).slice(0,180));
    return r.body;
  }

  const tag="qa"+Date.now(),date="2031-08-11";
  const post=(url,b)=>call("post",url,b),put=(url,b)=>call("put",url,b),del=url=>call("delete",url);
  const get=url=>call("get",url,undefined);
  const one=async(sql,id)=>(await db.query(sql,[id]))[0][0];
  let rejected=0;
  for(const patch of [{table:{}},{table:" "},{table:"0"},{method:["Cash"]},{total:true},{total:[10]},{total:"1e3"},{total:-1},{total:0},{total:0.001},{idempotencyKey:"x".repeat(96)}]){
    const r=await request.post("/api/payment").set("Authorization","Bearer "+token).send({table:"QA",method:"Cash",total:50,...patch});
    assert.equal(r.status,400,JSON.stringify(patch));
    rejected++;
  }
  const missingTotal=await request.post("/api/accounts/purchase-orders").set("Authorization","Bearer "+token).send({poNumber:tag,vendorName:tag,orderDate:date});
  assert.equal(missingTotal.status,400);
  rejected++;
  for(const patch of [{poNumber:" "},{vendor:" "},{itemName:" "},{quantity:0},{quantity:-1},{quantity:0.001},{rate:-1},{rate:"abc"},{expectedDate:"2031-02-29"}]){
    const payload={poNumber:tag,vendor:"QA",itemName:"Tea",quantity:1,rate:15,...patch};
    for(const [method,suffix] of [["post",""],["put","/1"]]){
      const r=await request[method]("/api/inventory/purchase-orders"+suffix).set("Authorization","Bearer "+token).send(payload);
      assert.equal(r.status,400,method+" "+JSON.stringify(patch));
      rejected++;
    }
  }
  for(const [path,data,invalid] of [
    ["petty-cash",{entryDate:date,category:"Tea",entryType:"In",amount:50},[{entryType:"unknown"},{amount:-1},{amount:0},{amount:0.001},{amount:true},{entryDate:"2031-02-29"}]],
    ["vendor-payments",{vendorName:tag,paymentDate:date,amount:125},[{vendorName:"  "},{amount:-5},{amount:"1e3"},{amount:""},{paymentDate:"2031-13-04"}]],
    ["purchase-orders",{poNumber:tag,vendorName:tag,totalAmount:700,orderDate:date},[{poNumber:"  "},{totalAmount:-20},{expectedDate:"2031-08-10"}]],
    ["gst-returns",{filingPeriod:"2031-08",gstCollected:800,gstPaid:300},[{filingPeriod:" "},{gstPaid:-1},{taxableAmount:"oops"},{gstCollected:null}]],
    ["payroll",{staffName:tag,payrollMonth:"Feb-2031",baseSalary:15000,attendanceDays:28},[{baseSalary:-1},{attendanceDays:29},{attendanceDays:32},{payrollMonth:"Bog-2031"},{allowance:"NaN"},{status:"unknown"}]],
    ["profit-centers",{centerName:"Hotel",entryDate:date,incomeAmount:300},[{incomeAmount:-1},{expenseAmount:"NaN"},{entryDate:"bad"}]]
  ]){
    for(const patch of invalid){
      const r=await request.post("/api/accounts/"+path).set("Authorization","Bearer "+token).send({...data,...patch});
      assert.equal(r.status,400,path+" "+JSON.stringify(patch));
      rejected++;
    }
  }
  for(const [path,table,data,field,expected] of [
    ["gst-returns","gst_return_records",{filingPeriod:"2031-08",taxableAmount:175005,gstCollected:8750.25,gstPaid:1750.75,netPayable:999,notes:"retain"},"net_payable",6999.5],
    ["vendor-payments","vendor_payment_records",{vendorName:tag,paymentDate:date,amount:17842.55,paymentMode:"UPI"},"amount",17842.55],
    ["petty-cash","petty_cash_entries",{entryDate:date,category:"Supplies",entryType:"Out",amount:348.75},"amount",348.75]
  ]){
    const url="accounts/"+path;
    const {id}=await post(url,data);
    try {
      const row=await one("SELECT * FROM "+table+" WHERE id=?",id);
      assert.equal(Number(row[field]),expected);
      const invalid=path==="gst-returns"?{gstPaid:-1}:{amount:-1};
      const response=await request.put("/api/"+url+"/"+id).set("Authorization","Bearer "+token).send(invalid);
      assert.equal(response.status,400);
      assert.deepEqual(await one("SELECT * FROM "+table+" WHERE id=?",id),row);
      rejected++;
      if(path==="gst-returns"){
        await put(url+"/"+id,{gstPaid:50,netPayable:999});
        const after=await one("SELECT * FROM gst_return_records WHERE id=?",id);
        assert.equal(Number(after.net_payable),8700.25);
        assert.equal(after.notes,"retain");
      }
      console.log("PASS",path,expected);
    } finally {await del(url+"/"+id)}
  }
  console.log("PASS rejected invalid submissions",rejected);
  const summary=()=>get("accounts/summary?from="+date+"&to="+date);
  const start=await summary();
  const ids=[];
  try{
    for(const [type,amount] of [["income",18500.75],["expense",1875.25]]){
      const {id}=await post("accounts/"+type,{amount,date,description:tag,paymentMode:"UPI",department:"Hotel"});
      ids.push(id);
    }
    const end=await summary();
    assert.equal(Math.round((end.net-start.net)*100),1662550);
    console.log("PASS accounts net +16625.50");
  } finally { for(const id of ids) await del("accounts/transactions/"+id); }
  const errors=[];
  const {id:hallId}=await post("banquet/halls",{name:tag,capacity:200,ratePerHour:2000,is_ac:true});
  const data={hallId,customerName:tag,phone:"9999999999",eventTitle:tag,eventType:"Wedding",guests:50,date,startTime:"10:00",endTime:"14:00",hallCharge:20000,mealCharge:30000,lightingCharge:5000,eventSupportFee:2000,decorationFee:3000,discount:1000,gstPercent:5,advance:10000,paymentMode:"Cash",paymentStatus:"Partial"};
  for(const extra of [{},{grandTotal:63000},{gstPercent:0}]){
    const created=await post("banquet",{...data,...extra});
    const id=created.id||created.bookingId||created.insertId;
    const row=(await get("banquet/bookings")).find(b=>b.id===id);
    console.log(extra,row.subtotalAmount,row.gstAmount,row.grandTotal,row.balanceDue);
    if(!Object.keys(extra).length){
      for(const [gstPercent,expectedTax,expectedTotal] of [[5,2950.01,61950.11],["0",0,59000.1]]){
        await put("banquet/"+id,{...data,hallCharge:20000.10,gstPercent,subtotalAmount:1,gstAmount:999,grandTotal:1});
        const saved=await one("SELECT * FROM banquet_bookings WHERE id=?",id);
        for(const col of ["total","grand_total"]) assert.equal(Number(saved[col]),expectedTotal);
        assert.equal(Number(saved.gst_amount),expectedTax);
        assert.equal(Number(saved.gst_percent),Number(gstPercent));
        assert.equal(Number(saved.balance_due),Math.round((expectedTotal-10000)*100)/100);
        console.log("PASS banquet edit",gstPercent,expectedTax,expectedTotal);
      }
    }
    await put("banquet/"+id+"/cancel",{reason:"QA cleanup"});
    const expected=extra.gstPercent===0?[59000,0,59000,49000]:[59000,2950,61950,51950];
    const actual=[row.subtotalAmount,row.gstAmount,row.grandTotal,row.balanceDue].map(Number);
    if(expected.some((v,i)=>v!==actual[i])) errors.push({extra,expected,actual});
  }
  await require("./report-data.cjs")(db,post);
  const {csvEscape}=require("../src/utils/reportsSuiteUtils");
  assert.equal(csvEscape("=1+2"),"'=1+2");
  assert.equal(csvEscape(-17.5),"-17.5");
  assert.equal(csvEscape('Tea, "large"'),'"Tea, ""large"""');
  const reports=[...require("fs").readFileSync("../Maa-Baglamkhi-Resort-frontend/src/pages/reports/ReportsSuite.jsx","utf8").matchAll(/\{ key: "([^"]+)", label:/g)];
  assert.ok(reports.length>=33);
  const expected = {
    mis:{hotel_room_charges:4200,restaurant_sales:630,upi:3300,refunds:100},
    "invoice-register":{reference:"QA-INV-301",paid:4200,balance:0},
    "service-wise":{service:"Hotel Rooms",total:4200},
    "room-occupancy":{nights:2,revenue:4200,occupancy_pct:6.45},
    "rooms-all":{room_number:"301",category:"QA Suite"},
    "rooms-checkin":{guests:3,total_amount:4200},
    "rooms-checkout":{paid:4200,balance:0},
    "company-ledger":{description:"QA laundry"},
    "room-history":{guest:"QA Visitor",checkout:"2031-08-13"},
    "room-performance":{longest_nights:2,avg_rate_per_night:2100},
    "guest-list-police":{checkin_date:"2031-08-11",checkout_date:"2031-08-13"},
    "housekeeping-history":{assignee:"QA Cleaner",status:"Vacant Clean"},
    "maintenance-history":{request_type:"Plumbing"},
    "general-ledger":{debit:125.75,balance:125.75},
    "cashbook-summary":{channel:"Cash",amount:1000},
    "night-audit":{total_payments:4300,hotel_total:4200},
    "cash-summary":{description:"Soap",amount:50},
    "refund-collection":{payment_type:"refund",amount:100},
    "stock-summary":{stock:25,price:125.5},
    "collection-report":{channel:"UPI",total:3300},
    "item-wise":{item:"QA Tea",quantity:2,value:100},
    "invoice-group-wise":{invoice_no:"QA-INV-301",paid:4200},
    "sales-by-guest":{guest_name:"QA Visitor",guests:3},
    "sales-by-order-type":{order_type:"Table",value:525},
    "due-list":{reference:"T301",due:525},
    "table-wise":{table_number:"T301",balance:525},
    "nc-sales":{channel:"UPI",value:3300},
    "parcel-sales":{source_type:"Takeaway",value:105},
    "void-kot-history":{reason:"QA duplicate"},
    "refund-item-summary":{refund_amount:100},
    pax:{total_pax:3,children:1},
    "day-end-summary":{date:"2031-08-11",receipts:4300,refunds:100,day_total:4830},
    "feedback-analytics":{guest:"QA Visitor",overall_rating:4}
  };
  for(const [day,nights] of [[12,1],[13,0]]){
    const date="2031-08-"+day;
    const result=await get("reports-suite/room-occupancy?from="+date+"&to="+date);
    const room=result.rows.find(r=>r.room_number==="301");
    assert.equal(room.nights,nights);
    assert.equal(room.revenue,nights*2100);
  }
  for(const key of ["room-performance","room-occupancy"]){
    const result=await get("reports-suite/"+key+"?from=2031-09-01&to=2031-09-30");
    const first=result.rows.find(r=>r.room_number==="301");
    assert.equal(Number(first.revenue),7000,key);
    assert.equal(Number(result.rows.find(r=>r.room_number==="302").revenue),2000,key);
    if(key==="room-performance")assert.equal(Number(first.avg_rate_per_night),2333.33);
    else assert.equal(first.nights,3);
  }
  const outside=await get("reports-suite/refund-item-summary?from=2031-09-01&to=2031-09-30");
  assert.equal(outside.rows.length,0);
  let populated=0;
  for(const [,key] of reports){
    const path="reports-suite/"+key+"?from=2031-08-01&to="+(key==="night-audit"?"2031-08-11":"2031-08-31");
    const data=await get(path);
    assert.ok(data.columns.length && Array.isArray(data.rows),key);
    if(data.rows.length)populated++;else console.log("EMPTY",key);
    assert.ok(data.rows.some(row=>Object.entries(expected[key]).every(([field,value])=>
      row[field]!=null && (typeof value==="number"?Number(row[field]):row[field])===value
    )),key+" "+JSON.stringify(data.rows[0]));
    if(key==="invoice-register")assert.equal(data.rows.length,1);
    if(key==="cash-summary")assert.equal(data.summary.net_cash,950);
    const r=await request.get("/api/"+path+"&format=csv").set("Authorization","Bearer "+token);
    assert.equal(r.status,200,key);
    assert.match(r.type,/text\/csv/,key);
    assert.match(r.headers["content-disposition"],/attachment; filename="[^"]+\.csv"/,key);
    const header=data.columns.map(csvEscape).join(",");
    assert.ok(r.text.replace(/^\uFEFF/,"").startsWith(header+"\r\n"),key);
    const body=data.rows.map(row=>data.columns.map(c=>csvEscape(row[c])).join(",")).join("\r\n");
    assert.ok(r.text.includes(header+"\r\n"+body+"\r\n"),key+" CSV rows");
    assert.ok(r.text.endsWith("\r\n"),key);
  }
  console.log("PASS backend JSON and CSV",reports.length,"reports",populated,"populated");
  assert.equal(populated,reports.length);
  if(errors.length) throw Error("Banquet discrepancies "+JSON.stringify(errors));
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.stack);process.exit(1)});
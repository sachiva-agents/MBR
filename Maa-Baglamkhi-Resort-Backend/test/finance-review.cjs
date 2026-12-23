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
  for(const [path,table,data,field,expected] of [
    ["gst-returns","gst_return_records",{filingPeriod:"2031-08",taxableAmount:175005,gstCollected:8750.25,gstPaid:1750.75},"net_payable",6999.5],
    ["vendor-payments","vendor_payment_records",{vendorName:tag,paymentDate:date,amount:17842.55,paymentMode:"UPI"},"amount",17842.55],
    ["petty-cash","petty_cash_entries",{entryDate:date,category:"Supplies",entryType:"Out",amount:348.75},"amount",348.75]
  ]){
    const url="accounts/"+path;
    const {id}=await post(url,data);
    try {
      const row=await one("SELECT * FROM "+table+" WHERE id=?",id);
      assert.equal(Number(row[field]),expected);
      console.log("PASS",path,expected);
    } finally {await del(url+"/"+id)}
  }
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
  const {csvEscape}=require("../src/utils/reportsSuiteUtils");
  assert.equal(csvEscape("=1+2"),"'=1+2");
  assert.equal(csvEscape(-17.5),"-17.5");
  assert.equal(csvEscape('Tea, "large"'),'"Tea, ""large"""');
  const reports=[...require("fs").readFileSync("../Maa-Baglamkhi-Resort-frontend/src/pages/reports/ReportsSuite.jsx","utf8").matchAll(/\{ key: "([^"]+)", label:/g)];
  assert.ok(reports.length>=33);
  let populated=0;
  for(const [,key] of reports){
    const path="reports-suite/"+key+"?from=2031-08-01&to=2031-08-31";
    const data=await get(path);
    assert.ok(data.columns.length && Array.isArray(data.rows),key);
    if(data.rows.length)populated++;
    const r=await request.get("/api/"+path+"&format=csv").set("Authorization","Bearer "+token);
    assert.equal(r.status,200,key);
    assert.match(r.type,/text\/csv/,key);
    assert.match(r.headers["content-disposition"],/attachment; filename="[^"]+\.csv"/,key);
    const header=data.columns.map(csvEscape).join(",");
    assert.ok(r.text.replace(/^\uFEFF/,"").startsWith(header+"\r\n"),key);
    assert.ok(r.text.endsWith("\r\n"),key);
  }
  console.log("PASS backend JSON and CSV",reports.length,"reports",populated,"populated");
  if(errors.length) throw Error("Banquet discrepancies "+JSON.stringify(errors));
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.stack);process.exit(1)});
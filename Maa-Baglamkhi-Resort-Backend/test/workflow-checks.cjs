if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();

const fs=require("node:fs");
const path=require("node:path");
const out=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"mbr-invoices-"));
process.env.INVOICE_UPLOAD_DIR=out;
process.on("exit",()=>fs.rmSync(out,{recursive:true,force:true}));
const assert=require("node:assert/strict");
const db=require("../src/config/db");
require("../src/services/RestaurantPrintService").RestaurantPrintService.immediatePrintRestaurantBill=async()=>{};
require("../src/services/InvoicePrintService").InvoicePrintService.immediatePrintInvoice=async()=>{};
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
  await put("settings/resort-profile",{name:"Local QA Resort",address:"QA Road",district:"Local District",phone:"9999900007",email:"qa@example.invalid",website:"example.invalid",gstin:"23ABCDE1234F1Z1"});
  let errors=0;
  async function group(name,fn){
    try{await fn(); console.log("PASS",name)}catch(e){console.log("FAIL",name,e.message.slice(0,180));errors++}
  }
  const one=async(sql,args=[])=>(await db.query(sql,args))[0][0];
  const insert=async(sql,args=[])=>(await db.query(sql,args))[0].insertId;
  const roomNo=tag.slice(-6), number="9999900007";
  await group("housekeeping",async()=>{
    const data={roomNo,type:"Accommodation",building:"Main",floor:"1",section:"A",status:"Vacant Dirty"};
    const room=await post("housekeeping",data);
    await put("housekeeping/"+room.id,{...data,notes:tag});
    await post("housekeeping/parameters",{cleaningTimeMinutes:20,maxRoomsPerHousekeeper:8});
    const message=await post("housekeeping/message",{roomNo,message:tag});
    await put("housekeeping/notifications/"+message.id+"/complete");
    const lost=await post("housekeeping/lost-found",{roomNo,foundBy:tag,description:tag,foundDate:date});
    await put("housekeeping/lost-found/"+lost.id,{status:"Claimed",claimedBy:tag,claimedDate:date});
  });
  await group("assignments",async()=>{
    const cleaner=await one("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='cleaner' AND u.status='active' LIMIT 1");
    const task=await post("assignments",{task:"cleaning",assignedToId:cleaner.id,roomNumber:roomNo});
    await put("assignments/"+task.id,{status:"completed"});
  });
  await group("settings",async()=>{
    require("../src/services/whatsappService").testGatewayConnection=async()=>({simulated:true});
    await put("settings",{presentPay:100});
    assert.ok((await post("settings/test-connection")).simulated);
  });
  await group("waiter",async()=>{
    const id=await insert("INSERT INTO kitchen_orders(table_number,entity_type,items,status,waiter_name) VALUES (?,'Table','[]','Ready',?)",[roomNo,tag]);
    await call("patch","waiter/orders/"+id+"/pickup");
    await call("patch","waiter/orders/"+id+"/served");
    const row=await one("SELECT id FROM token_items LIMIT 1");
    const action=await post("restaurant/item-action-requests",{tokenItemId:row.id,tableNumber:roomNo,actionType:"void",reason:tag,requestedBy:tag});
    await put("restaurant/item-action-requests/"+action.id+"/review",{status:"approved",approvedBy:tag});
  });
  const setup=await get("hotel/rooms/setup");
  await post("hotel/rooms",{roomNumber:roomNo,categoryId:setup[0].id});
  const {bookingId}=await post("hotel/group-booking",{guest:{guestName:tag,mobile:number,checkIn:date,checkOut:"2031-08-12"},rooms:[{roomNumber:roomNo,tariff:2000,gst:5}]});
  await put("hotel/check-in/"+bookingId,{});
  const wa={customerNumber:number,adminNumber:number};
  await group("hotel invoice",async()=>{
    const invoice=await require("../src/models/InvoiceModel").generateCustomerInvoice(bookingId);
    assert.equal(invoice.checkIn,date);
    assert.equal(invoice.checkOut,"2031-08-12");
    const pdf=await request.get("/api/invoices/"+bookingId+"/pdf").set("Authorization","Bearer "+token);
    assert.equal(pdf.status,200,JSON.stringify(pdf.body).slice(0,200));
    assert.match(pdf.headers["content-type"],/^application\/pdf/);
    assert.equal(pdf.body.subarray(0,5).toString(),"%PDF-");
    await post("hotel/invoice/pdf",{bookingId,...wa});
  });
  await group("charges",async()=>{
    for (const kind of ["bill","bill-id","split"]){
      const billId=await insert("INSERT INTO bills(table_number,subtotal,tax_amount,total) VALUES (?,100,5,105)",[roomNo]);
      const path=kind==="bill"?"bill":(kind==="split"?"split-bills/":"bill/")+billId;
      await post("restaurant/"+path+"/charge-to-room",{billId,roomNumber:roomNo,bookingId,batch:true,splitCount:2,paymentMethod:"Charge To Room"});
    }
    const sum=await one("SELECT SUM(amount) total FROM hotel_folio_entries WHERE booking_id=? AND category='Restaurant'",[bookingId]);
    assert.equal(Number(sum.total),315);
  });
  await group("payment",async()=>{
    const tokenId=await insert("INSERT INTO tokens(token_code,table_number,waiter_name) VALUES (?,?,?)",[tag,roomNo,"QA Waiter"]);
    await db.query("INSERT INTO token_items(token_id,item_name,qty,rate) VALUES (?,'Masala tea',1,50),(?,'Masala tea',1,50)",[tokenId,tokenId]);
    const billId=await insert("INSERT INTO bills(table_number,token_id,customer_name,subtotal,tax_amount,total,phone) VALUES (?,?,?,100,5,105,?)",[roomNo,tokenId,"QA Guest",number]);
    await post("restaurant/bill/pay",{billId,paymentMethod:"Cash",amount:105,total:105});
    await post("restaurant/invoice/send-whatsapp/"+billId,wa);
  });
  await group("banquet",async()=>{
    const hall=await post("banquet/halls",{name:tag,capacity:200,ratePerHour:2000,is_ac:true});
    await put("banquet/halls/"+hall.id,{capacity:190});
    const config=await get("banquet/config");
    await put("banquet/config",config);
    const b=await post("banquet",{hallId:hall.id,customerName:tag,phone:number,eventTitle:tag,eventType:"Wedding",guests:50,date,startTime:"10:00",endTime:"14:00",hallCharge:5000,mealCharge:2000,gstPercent:5,advance:1000});
    await put("banquet/"+(b.bookingId||b.id)+"/bill",{invoiceNo:tag});
    await post("banquet/invoice/send-whatsapp/"+(b.bookingId||b.id),wa);
  });
  await group("print",async()=>{
    const printType="restaurant_pos_bill";
    const job=await post("print/queue",{printType,payload:{invoiceNo:tag}});
    await del("print/queue/"+job.jobId);
    const initial=await post("print/queue",{printType,payload:{receiptNo:tag,total:115}});
    await db.query("UPDATE print_queue SET status='completed' WHERE job_id=?",[initial.jobId]);
    const replay=await post("print/reprint",{printType,invoiceNo:tag});
    const queued=await one("SELECT payload FROM print_queue WHERE job_id=?",[replay.jobId]);
    assert.equal(JSON.parse(queued.payload).total,115);
    await del("print/queue/"+replay.jobId);
  });
  assert.equal(errors,0);
  const documents=fs.readdirSync(out).filter(f=>f.endsWith(".pdf"));
  assert.ok(documents.length>=3,"Expected three invoice PDFs: "+documents.length);
  for(const file of documents){
    const bytes=fs.readFileSync(path.join(out,file));
    assert.equal(bytes.subarray(0,5).toString(),"%PDF-");
    assert.ok(bytes.subarray(-64).includes("%%EOF"));
    if(process.env.QA_PDF_DIR) {
      fs.mkdirSync(process.env.QA_PDF_DIR,{recursive:true});
      fs.copyFileSync(path.join(out,file),path.join(process.env.QA_PDF_DIR,file),fs.constants.COPYFILE_EXCL);
    }
  }
  console.log("PASS local invoice PDFs", documents.length);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});

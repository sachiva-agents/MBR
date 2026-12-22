process.env.NODE_ENV="test";
process.env.JWT_SECRET=require("crypto").randomBytes(40).toString("hex");
const assert=require("node:assert/strict");
const mysql=require("mysql2/promise");

(async()=>{
const schema="qa_finance_"+require("node:crypto").randomBytes(8).toString("hex");
const source=process.env.QA_SCHEMA;
assert.match(source||"",/^[a-z0-9_]+$/i,"Set QA_SCHEMA to the local schema template");
Object.assign(process.env,{DB_HOST:"127.0.0.1",DB_PORT:"3306",DB_NAME_TEST:schema,DB_NAME:schema,DB_USER:process.env.QA_USER||"root",DB_PASSWORD:process.env.QA_PASSWORD||""});
const db=require("../src/config/db");
const opts={host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""};
const setup=await mysql.createConnection(opts);
await setup.query("CREATE DATABASE "+schema);
const pool=mysql.createPool({...opts,database:schema});
try{
for(const t of "users employees roles restaurant_tables tokens token_items orders order_items bills kitchen_orders accounts_transactions payments payment_methods bookings booking_guests guest_profiles booking_rooms rooms hotel_folio_entries banquet_bookings banquet_halls inventory inventory_stock_ledger inventory_chef_issues inventory_waste_log inventory_transfers inventory_locations inventory_stock inventory_items".split(" "))
 await pool.query("CREATE TABLE "+t+" LIKE "+source+"."+t);
db.getConnection=()=>pool.getConnection();
db.query=pool.query.bind(pool);
const query=db.query;

const writePath=require.resolve("../src/utils/atomicWrite");
const transaction=require(writePath);
require.cache[writePath].exports=(handler,options)=>transaction(
  (req,res,tx)=>handler(req,res,{...tx,afterCommit:()=>{}}),options);
const kitchen=require('../src/controller/kitchenController'), pos=require('../src/controller/restaurantController'),hotel=require('../src/controller/bookingController'),banquet=require('../src/controller/banquetBookingsController');
require('../src/services/RestaurantPrintService').RestaurantPrintService.immediatePrintRestaurantBill=async()=>{};
require('../src/services/InvoicePrintService').InvoicePrintService.immediatePrintInvoice=async()=>{};
async function call(fn,body={},id=1){
 let status=200,data;
 await fn({user:{role:'admin',id:1,name:'QA'},params:id?{id}:{},body},{json(x){data=x},status(n){status=n;return this}});
 if(status>=400)console.log(status,data.message||data.code);
 return {status,data};
}
await query("insert into payment_methods(id,name) values(1,'Cash')");
await query("insert into kitchen_orders(table_number,items,status,token_status) values('1',?,'Served','Active')",[JSON.stringify([{name:"Tea",price:50,quantity:2}])]);
assert.deepEqual((await Promise.all([call(kitchen.saveOrder),call(kitchen.saveOrder)])).map(x=>x.status).sort(),[200,409]);
await query("INSERT INTO bills(id,table_number,total,subtotal,payment_status,paid_amount) VALUES(1,'T1',1000,1000,'partial',400)");
await query("INSERT INTO payments(bill_id,amount,payment_type,status,payment_method_id) values(1,400,'payment','completed',1)");
const [[overview]]=await query("SELECT "+require("../src/utils/restaurantBillFields")+" FROM bills b LEFT JOIN tokens t ON t.id=b.token_id WHERE b.id=1");
assert.equal(Number(overview.paid_amount),400);
const pay=await call(pos.payBill,{billId:1,table:'T1',total:1000,paymentMethod:'Cash'});

assert.equal(pay.data.collected,600);
assert.equal((await call(pos.payBill,{billId:1,table:'T1',total:1000})).status,409);
assert.equal(Number((await query("select sum(amount) n from payments where bill_id=1"))[0][0].n),1000);
assert.equal(Number((await query("select sum(amount) n from accounts_transactions"))[0][0].n),700);
console.log("PASS kitchen retry and POS partial");
await query("INSERT INTO bookings(id,booking_code,status,check_in,check_out,total_amount,advance_amount) VALUES(1,'QA','confirmed','2027-02-01','2027-02-02',1000,600)");
await query("INSERT INTO payments(booking_id,amount,payment_type,status,payment_method_id) values(1,600,'advance','completed',1)");
const refund=()=>call(hotel.refundBooking,{amount:400,idempotencyKey:"qa"});
assert.deepEqual((await Promise.all([refund(),refund()])).map(r=>r.status),[200,200]);
assert.equal((await call(hotel.refundBooking,{amount:300})).status,400);
assert.equal(Number((await query("select advance_amount n from bookings where id=1"))[0][0].n),200);
console.log("PASS refund");
await query("CREATE TRIGGER simulate BEFORE UPDATE ON bookings FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='fail mirror'");
assert.equal((await call(hotel.updateAdvance,{amount:20})).status,500);
assert.equal((await query("select count(*) n from payments where booking_id=1"))[0][0].n,2);
await query("DROP TRIGGER simulate");
console.log("PASS rollback");
assert.equal((await call(hotel.checkInBooking)).status,200);
const discount=()=>call(hotel.updateAdvance,{amount:0,discount:50,discountMode:"additional",expectedBalance:800});
assert.equal((await discount()).status,200);
assert.equal((await discount()).status,409);
assert.equal(Number((await query("SELECT balance_amount FROM bookings WHERE id=1"))[0][0].balance_amount),750);
console.log("PASS discount and stale balance protection");
const inventory=require('../src/models/InventoryModel');
await query("INSERT INTO inventory(id,name,stock,unit,price) VALUES (1,'Sugar',10,'kg',20)");
const issue=()=>inventory.createChefIssue({itemId:1,quantityIssued:7,chefName:"QA"});
const attempts=await Promise.allSettled([issue(),issue()]);
console.log(attempts.map(a=>a.reason?.message||a.status));
assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
assert.equal(Number((await query("SELECT stock FROM inventory WHERE id=1"))[0][0].stock),3);
console.log('PASS inventory race');
const stock=require("../src/utils/stockTransfer");
await query("alter table inventory_transfers add stock_moves text null");
await query("insert into inventory_locations(id,name,is_active) values(1,'Main',1),(2,'Kitchen',1)");
await query("insert into inventory_stock(inventory_item_id,location_id,quantity) values(5,1,4),(5,1,6)");
await query("insert into inventory_transfers(id,item_name,from_store,to_store,quantity) values(1,'Sugar','Main','Kitchen',7)");
const conn=await pool.getConnection();
try{
await conn.beginTransaction();
const move=()=>stock.move(conn,1,{id:5,stock:null},{fromStore:"Main",toStore:"Kitchen",quantity:7});
assert.deepEqual(await move(),{sourceBalance:3,destinationBalance:7});
await assert.rejects(move(),/Insufficient/);
await stock.reverse(conn,(await conn.query("SELECT * FROM inventory_transfers"))[0][0]);
await conn.commit();
assert.equal(Number((await query("select sum(quantity) n from inventory_stock where location_id=1"))[0][0].n),10);
assert.equal(Number((await query("select sum(quantity) n from inventory_stock where location_id=2"))[0][0].n),0);
console.log("PASS stock transfer reversal");
} finally {conn.release()}
await query("INSERT INTO payments(booking_id,amount,payment_type,status,payment_method_id,reference_no) VALUES (1,100,'advance','completed',1,'idem:x'),(1,100,'advance','completed',1,'idem:x'),(1,100,'advance','completed',1,'idem:y')");
const completed = require("../src/utils/completedPayments");
assert.equal(Number((await query("SELECT sum(amount) n FROM "+completed+" p WHERE booking_id=1 AND payment_type='advance'"))[0][0].n),800);
console.log("PASS explicit retry vs legitimate equal instalments");
const links=require("../src/utils/uploadLinks");
const url=new URL(links.signedUpload("/uploads/document-qa.pdf"),"https://test.invalid");
async function access(path,params){
 let status=0;
 await links.protectUploads({method:"GET",headers:{},path,query:params},{set(){},status(n){status=n;return this},sendStatus(n){status=n},json(){}},()=>status=200);
 return status;
}
const params=Object.fromEntries(url.searchParams);
assert.equal(await access("/document-qa.pdf",params),200);
assert.equal(await access("/document-qa.pdf",{}),401);
assert.equal(await access("/document-other.pdf",params),401);
assert.equal(await access("/document-qa.pdf",{...params,expires:"1"}),401);
console.log("PASS signed file access");
// Exercise the real booking transaction without sending messages or printing.
const created = await call(hotel.createGuest,{guestName:"QA Guest",phone:"9999999999",checkIn:"2027-02-02",checkOut:"2027-02-03"});
assert.equal(created.status,200);
const guestId=created.data.bookingId;
const advance=()=>call(hotel.updateAdvance,{amount:200,idempotencyKey:"advance1"},guestId);
assert.deepEqual((await Promise.all([advance(),advance()])).map(x=>x.status),[200,200]);
const cancel=()=>call(hotel.cancelBooking,{reason:"QA cancellation"},guestId);
assert.deepEqual((await Promise.all([cancel(),cancel()])).map(x=>x.status),[200,200]);
assert.equal((await query("SELECT count(*) n FROM payments WHERE booking_id=?",[guestId]))[0][0].n,2);
assert.equal((await call(hotel.checkInBooking,{},guestId)).status,409);
console.log("PASS guest creation, advance and cancellation retries");
await query("INSERT INTO banquet_bookings(id,hall_id,customer_name,event_date,start_time,end_time,guest_count,advance,refund_amount,total,grand_total) VALUES (1,1,'QA','2027-01-01','10:00','12:00',40,5000,1000,7500,7500)");
assert.equal((await call(banquet.cancelBanquetBooking)).status,200);
const [[row]]=await query("SELECT * FROM banquet_bookings WHERE id=1");
assert.equal(row.payment_status,"Refund Pending");
assert.equal(Number(row.net_received),4000);
assert.equal(Number(row.balance_due),0);
assert.equal((await call(banquet.refundBanquetBooking,{refundAmount:4000})).status,200);
assert.equal((await query("SELECT payment_status FROM banquet_bookings WHERE id=1"))[0][0].payment_status,"Refunded");
console.log("PASS banquet cancellation and actual refund");
}finally{
await pool.end();
await setup.query("DROP DATABASE "+schema);
await setup.end();
await db.end();
}
})().catch(e=>{console.error(e);process.exitCode=1})
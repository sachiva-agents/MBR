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


  const stamp=Date.now();
  const concurrency=12;
  const race=async (path,data)=>{
    const start=Date.now();
    const responses=await Promise.all(Array.from({length:concurrency},()=>request.post("/api/"+path)
      .set("Authorization","Bearer "+token).send(data)));
    const statuses=responses.map(r=>r.status);
    console.log(path,Date.now()-start,"ms",statuses.join(","));
    assert.ok(statuses.every(s=>s<500));
    return responses;
  };
  const data={table:"R"+stamp,total:123.45,method:"Cash",idempotencyKey:"qa-"+stamp};
  const captures=await race("payment",data);
  assert.ok(captures.every(r=>r.status===200));
  assert.equal(new Set(captures.map(r=>r.body.id)).size,1);
  const second=await call("post","payment",{...data,idempotencyKey:"next-"+stamp});
  assert.notEqual(second.id,captures[0].body.id);
  const conflict=await request.post("/api/payment").set("Authorization","Bearer "+token).send({...data,total:222});
  assert.equal(conflict.status,409);
  const [item]=await db.query("INSERT INTO inventory(name,stock,unit) VALUES (?,5,'kg')",["Race"+stamp]);
  const stock=await race("inventory/stock",{itemId:item.insertId,direction:"OUT",quantity:1});
  assert.equal(stock.filter(r=>r.status===200).length,5);
  assert.equal(stock.filter(r=>r.status===409).length,7);
  const roomNumber="R"+String(stamp).slice(-8);
  const [category]=(await db.query("SELECT id FROM room_categories LIMIT 1"))[0];
  await call("post","hotel/rooms",{roomNumber,categoryId:category.id});
  const bookings=await race("hotel/group-booking",{guest:{guestName:"QA",mobile:"9999900007",checkIn:"2031-10-11",checkOut:"2031-10-12"},rooms:[{roomNumber,tariff:1500,gst:5}]});
  assert.equal(bookings.filter(r=>r.status===201).length,1);
  assert.equal(bookings.filter(r=>r.status===409).length,11);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});

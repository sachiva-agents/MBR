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
  let errors=0;
  async function group(name,fn){
    try{await fn(); console.log("PASS",name)}catch(e){console.log("FAIL",name,e.message.slice(0,180));errors++}
  }
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
  await require("../src/models/GuestIdentificationsModel").ensureSchema();
  const one=async(sql,args=[])=>(await db.query(sql,args))[0][0];
  const [inventory]=await db.query("INSERT INTO inventory(name,stock,unit) VALUES (?,100,'kg')",[tag]);
  const item={itemId:inventory.insertId,itemName:tag,quantity:2,unit:"kg",date};
  await group("inventory",async()=>{
    for (const [path,extra] of [["waste",{reason:tag}],["transfers",{fromStore:"QA1",toStore:"QA2"}],["vendor-inwards",{quantityReceived:2,rate:50,vendorName:tag}],["vendor-payments",{vendorName:tag,paymentDate:date,amount:100}]]){
      const p="inventory/"+path;
      const data={...item,...extra};
      const {id}=await post(p,data);
      if(path!=="vendor-inwards")await put(p+"/"+id,{...data,notes:"Updated"});
      await del(p+"/"+id);
    }
    const issue=await post("inventory/chef-issues",{...item,quantityIssued:2,chefName:tag});
    await put("inventory/chef-issues/"+issue.record.id+"/return",{quantityReturned:1});
    await post("inventory/audit",{entries:[{...item,systemStock:99,physicalStock:99,variance:0}]});
  });
  await group("profile",async()=>{
    const email=tag+"@example.invalid",password="Test-"+tag+"!";
    await post("users",{email,name:tag,role:"staff",password});
    const u=await one("select id,session_version version from users where email=?",[email]);
    const person=require("jsonwebtoken").sign({...u,role:"staff"},process.env.JWT_SECRET);
    const send=async r=>{
      const result=await r.set("Authorization","Bearer "+person);
      assert.ok(result.status<300,JSON.stringify(result.body).slice(0,160));
    };
    await send(request.put("/api/users/me").send({name:tag+"b",email}));
    await send(request.put("/api/users/me/phone").send({phone:"9999900002"}));
    await send(request.put("/api/users/me/avatar").attach("avatar",png,"qa.png"));
    const avatar=await one("SELECT avatar_url FROM users WHERE id=?",[u.id]);
    if (avatar.avatar_url?.startsWith("/uploads/avatar_u"+u.id+"_")) {
      const path=require("path");
      require("fs").unlinkSync(path.join(__dirname,"../src/uploads",path.basename(avatar.avatar_url)));
      await db.query("UPDATE users SET avatar_url=NULL WHERE id=?",[u.id]);
    }
    await send(request.post("/api/users/change-password").send({email,currentPassword:password,newPassword:password+"2"}));
    const employee=await one("SELECT id FROM employees WHERE user_id=?",[u.id]);
    await call("patch","employees/"+employee.id,{first_name:"Updated",role:"staff"});
  });
  await group("invoice",async()=>{
    const data={bookingId:1,customerId:1,subtotal:100,total:105,totalAmount:105,tax:5,invoiceNo:tag,invoiceDate:date,items:[{name:tag,quantity:1,price:100,total:100}]};
    const {id}=await post("invoices/create",data);
    await put("invoices/update/"+id,data);
    await call("patch","invoices/payment-status/"+id,{paymentStatus:"paid",paymentMode:"Cash"});
  });
  await group("guest",async()=>{
    await put("hotel/booking/1",{guest_name:tag});
    await put("hotel/guest/phone/1",{mobile:"9999900003"});
    const path="hotel/guest-documents/1";
    const r=await request.post("/api/"+path).set("Authorization","Bearer "+token).attach("document",png,"qa.png");
    assert.equal(r.status,201,JSON.stringify(r.body).slice(0,130));
    const id=r.body.documentId||r.body.document?.id||r.body.id;
    assert.ok(id,Object.keys(r.body).join(","));
    await del(path+"/"+id);
  });
  await group("blocks",async()=>{
    const room={room_number:"Q"+tag.slice(-6)};
    const setup=await get("hotel/rooms/setup");
    await post("hotel/rooms",{roomNumber:room.room_number,categoryId:setup[0].id});
    await put("hotel/rooms/state/"+room.room_number,{status:"Available"});
    const cat=await one("SELECT id FROM room_categories LIMIT 1");
    await put("hotel/rooms/category/"+cat.id+"/price",{defaultPrice:2100});
    const result=await post("hotel/room-blocks",{room_number:room.room_number,blocked_from:date,blocked_until:"2031-08-12",block_type:"Maintenance",reason:tag});
    const stay={checkIn:date,checkOut:"2031-08-12"};
    const availability=()=>post("hotel/rooms/validate-availability",{roomNumbers:[room.room_number],...stay});
    const state=async()=> (await get("hotel/rooms/setup?checkIn="+date+"&checkOut="+stay.checkOut))
      .flatMap(c=>c.roomDetails).find(row=>row.roomNumber===room.room_number).status;
    assert.equal(await state(),"Blocked");
    assert.equal((await availability()).available,false);
    await put("hotel/room-blocks/"+result.id,{status:"Cancelled"});
    assert.equal((await availability()).available,true);
    assert.notEqual(await state(),"Blocked");
    const data={guest:{...stay,guestName:tag,mobile:"9999900003"},rooms:[{roomNumber:room.room_number,tariff:1000,children:1,gst:5}],payment:{amount:200,discount:100,paymentMode:"Cash"}};
    const booking=await post("hotel/group-booking",data);
    assert.equal(booking.remainingAmount,750);
    const saved=await one("SELECT children,balance_amount FROM bookings WHERE id=?",[booking.bookingId]);
    assert.equal(saved.children,1);
    assert.equal(Number(saved.balance_amount),750);
    await post("hotel/notify/"+booking.bookingId);
    const entry=await post("hotel/folio/"+booking.bookingId,{entry_type:"Extra Charge",amount:100,category:"Minibar",description:tag,entry_date:date});
    await del("hotel/folio/entry/"+entry.id);
  });
  await group("tables",async()=>{
    const row=await one("SELECT id FROM restaurant_tables LIMIT 1");
    await put("restaurant/tables/"+row.id,{floorName:"Main",sectionName:"Hall",seatCount:4,status:"Available"});
  });
  assert.equal(errors,0);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});

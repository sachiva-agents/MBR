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
  await group("roles",async()=>{
    const {role}=await post("roles",{name:tag,display_name:tag});
    const path="roles/"+role.id;
    await call("patch",path,{description:"Initial"});
    await put(path,{description:"Revised"});
    assert.equal((await get(path)).description,"Revised");
    await del(path);
  });
  await group("dining",async()=>{
    const base="web/dining/",book=async()=> (await post(base+"reservations",{customerName:tag,mobile:"9999900001",reservationDate:date,timeSlot:"18:00",guestCount:3})).data;
    const patch=(p,b)=>call("patch",base+p,b);
    const r=await book(),path="admin/reservations/"+r.id+"/";
    await patch(path+"confirm");
    await patch(path+"assign-table",{tableNumber:"17"});
    await patch(path+"seat");
    await patch("admin/reservations/"+(await book()).id+"/no-show");
    await patch("reservations/"+(await book()).reservationCode+"/cancel",{reason:"QA"});
  });
  await group("room service",async()=>{
    const base="room-service/",roomNumber=tag;
    await post(base+"rooms",{number:roomNumber});
    const item={name:tag,price:50,quantity:2,qty:2,category:"Food"};
    const {id}=await post(base+"menu",item);
    await post(base+"order/add",{roomNumber,items:[item]});
    const bill=await get(base+"bill/"+roomNumber);
    assert.equal(Number(bill.subtotal),100);
    const saved = await post(base+"bill",{roomNumber});
    assert.equal(saved.total,105);
    assert.equal(saved.id,(await post(base+"bill",{roomNumber})).id);
    const [t]=await db.query("INSERT INTO tokens(token_code,table_number,status) VALUES (?,?,'active')",[tag,roomNumber]);
    await db.query("INSERT INTO token_items(token_id,item_name,qty,rate) VALUES (?,?,2,12.50)",[t.insertId,tag]);
    const payload={roomNumber,tokenId:t.insertId,subtotal:0,total:0};
    const [a,b]=await Promise.all([post(base+"bill",payload),post(base+"bill",payload)]);
    assert.equal(a.total,26.25);
    assert.equal(a.id,b.id);
    await put(base+"order/"+bill.orderId+"/status",{status:"pending"});
    await put(base+"order/"+roomNumber+"/pay");
    await post("room-service-delivery/cancel",{roomNumber});
    await del(base+"menu/"+id);
  });
  await group("units",async()=>{
    const base="inventory-masters/units",unit={name:tag,abbreviation:tag.slice(-7)};
    const {record}=await post(base,unit);
    await put(base+"/"+record.id,{...unit,name:tag+"b"});
    await del(base+"/"+record.id);
  });
  await group("attendance",async()=>{
    const [employee]=await db.query("INSERT INTO employees(employee_code,first_name,is_active,base_salary) VALUES (?, 'Probe',1,30000)",[tag]);
    const employeeId=employee.insertId;
    const data={employeeId,date,status:"present"};
    await post("attendance",data);
    await post("attendance/mark",{...data,date:"2031-08-12"});
    const [[row]]=await db.query("SELECT id FROM attendance_records WHERE employee_id=? AND date=?",[employeeId,date]);
    const path="attendance/"+row.id;
    await put(path,{status:"late"});
    await call("patch",path,{status:"present"});
    await del(path);
    const pay=await post("payroll/payments",{employee_id:employeeId,month:"2031-08"});
    await post("payroll/payments/"+pay.payment.id+"/mark-paid");
  });
  const base="housekeeping/",roomNo="QA1";
  for(const [p,b] of Object.entries({
    inspections:{roomNo,inspectorName:tag,score:95,checklist:[]},
    roster:{entries:[{staffName:tag,shiftDate:date,shift:"Morning"}]},
    costing:{roomNo,staffCostPerHour:100,avgCleaningHours:2,loggedBy:tag},
    "completed-cleaning":{roomNo,assignee:tag,finalStatus:"Clean"}
  }))await group(p,()=>post(base+p,b));
  assert.equal(errors,0);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});

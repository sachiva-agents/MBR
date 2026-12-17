if (process.env.NODE_ENV!=="test" || !/^mbr_booking_\d+$/.test(process.env.DB_NAME_TEST) || process.env.DB_NAME!==process.env.DB_NAME_TEST) throw Error("Disposable DB required");
process.env.WHATSAPP_OUTBOUND_DISABLED="1";
process.env.JWT_SECRET=require("crypto").randomUUID();

const assert=require("node:assert/strict");
const db=require("../src/config/db");
const request=require("supertest")(require("../src/app").app);
async function main(settle){
  await require("../src/models/RoomServiceModel").ensureSchema();
  const [[admin]]=await db.query("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token=require("jsonwebtoken").sign(admin,process.env.JWT_SECRET);
  const T=token, STAMP=String(Date.now()).slice(-8),roomIn="QA"+STAMP,ci="2031-08-11",co="2031-08-12";
const api=async(method,url,data)=>{
 const r=await request[method.toLowerCase()](url).set("Authorization","Bearer "+token).send(data);
 console.log(method,url,r.status);
 if(r.status>=400 && !url.endsWith("charge-to-room") && !url.includes("/check-out/"))throw Error(JSON.stringify(r.body));
 return r;
};
const s={check(label,ok,msg){assert.ok(ok,label+" "+msg)}};
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const roomC="wrong"; await api("POST","/api/hotel/rooms",{roomNumber:roomIn,categoryId:cats[0].id});
    const c1 = await api("POST", "/api/booking/guest", { guestName: `S5 In ${STAMP}`, phone: `90005${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: roomIn, bookingStatus: "confirmed" }, T);
    const bIn = c1.body?.bookingId;
    await api("POST", `/api/booking/room-tariff/${bIn}`, { roomNumber: roomIn, tariff: 1000, total: 1000, gstPercent: 0 }, T);
    await api("POST", `/api/booking/advance/${bIn}`, { amount: 400, paymentMode: "Cash", remarks: "S5 partial" }, T);
    const ciRes = await api("PUT", `/api/booking/check-in/${bIn}`, {}, T);
    s.check("S5.1 check-in = 200 (no 500)", ciRes.status === 200, `got ${ciRes.status} ${JSON.stringify(ciRes.body).slice(0, 120)}`);

    const order = await api("POST", "/api/token/create", {tableNumber:roomIn, waiter:"QA"}, T);
    const tokenId = order.body.tokenId;
    const item = await api("POST", "/api/token/item", {tokenId, name:"Meal", qty:1, rate:1000}, T);
    s.check("Room service order accepted", item.status === 200, JSON.stringify(item.body));
    const splits = "/api/restaurant/split-bills";
    const draft = {batch:true, tokenId, table:roomIn, entityType:"Room", splitCount:3,
      subtotal:1000, gst:50, discountAmount:5, total:1045, paymentMethod:"Cash"};
    const cash = await api("POST", splits, draft, T);
    const folio = () => api("GET", `/api/hotel/folio/${bIn}`, null, T);
    const before = (await folio()).body;
    s.check("Cash splits save without posting room charges", cash.status === 201 && !before.some(e=>e.category==="Restaurant"), JSON.stringify(cash.body));
    const charge = {...draft, billId:cash.body.billId, paymentMethod:"Charge To Room", roomNumber:roomIn, bookingId:bIn};
    const post = body => api("POST", splits + "/charge-to-room", body, T);
    const invalid = await post({...charge,roomNumber:roomC});
    s.check("Reject wrong room", invalid.status === 409, JSON.stringify(invalid.body));
    const posted = await post(charge);
    const retry = await post(charge);
    const charges = (await folio()).body.filter(e=>e.category==="Restaurant");
    s.check("Single folio charge survives retry", posted.status===200 && retry.status===409 &&
      charges.length===1 && Number(charges[0].amount)===1045, JSON.stringify(posted.body));
    assert.equal(Number((await api("GET","/api/booking/booking/"+bIn)).body.balance_amount),1695);
    const stored = async () => Number((await db.query("SELECT balance_amount FROM bookings WHERE id=?",[bIn]))[0][0].balance_amount);
    assert.equal(await stored(),1695);
    const full=await api("GET","/api/hotel/full-booking/"+bIn);
    assert.equal(Number(full.body.remainingAmount),1695);
    const addLine = (entry_type,amount) => api("POST","/api/hotel/folio/"+bIn,{entry_type,amount,description:"QA"});
    const chargeLine = await addLine("Room Charge",1000);
    const discount = await addLine("Discount",400);
    const balance = async () => Number((await api("GET","/api/booking/booking/"+bIn)).body.balance_amount);
    assert.equal(await balance(),2295);
    assert.equal(await stored(),2295);
    for(const line of [chargeLine,discount]) await api("DELETE","/api/hotel/folio/entry/"+line.body.id);
    assert.equal(await balance(),1695);
    if(settle)await api("POST","/api/hotel/advance/"+bIn,{amount:1695,paymentMode:"Cash"});
    const coRes = await api("PUT", `/api/booking/check-out/${bIn}`, {}, T);
    s.check("Checkout response", coRes.status === (settle?200:409), `got ${coRes.status} ${JSON.stringify(coRes.body).slice(0, 120)}`);
    const det = await api("GET", `/api/booking/booking/${bIn}`, null, T);
assert.equal(det.body.booking_status,settle?"checked_out":"checked_in");
const [[room]]=await db.query("SELECT status FROM rooms WHERE room_number=?",[roomIn]);
assert.equal(room.status,settle?"cleaning":"occupied");
const [[{paid}]]=await db.query("SELECT SUM(amount) paid FROM payments WHERE booking_id=? AND status='completed'",[bIn]);
assert.equal(Number(paid),settle?2095:400);
const due=Number(det.body.total_amount)+Number(charges[0].amount)-Number(paid);
assert.equal(due,settle?0:1695);
console.log({booking:bIn,paid,due,storedBalance:det.body.balance_amount,status:det.body.booking_status});
assert.equal(Number(det.body.balance_amount),due);
assert.equal(await stored(),due);
if(!settle)assert.equal(coRes.body.remainingAmount,due);
}
main(true).then(()=>main(false)).then(()=>process.exit(process.exitCode||0)).catch(e=>{console.error(e.stack);process.exit(1)});
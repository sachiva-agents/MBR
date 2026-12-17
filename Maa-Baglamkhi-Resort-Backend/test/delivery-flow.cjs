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

const q = async (sql, params) => (await db.query(sql, params))[0];

async function main() {
  await require("../src/models/RoomServiceModel").ensureSchema();
  const [admin] = await q("SELECT u.id,u.session_version version,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='admin' LIMIT 1");
  const token = require("jsonwebtoken").sign(admin, process.env.JWT_SECRET);
  const call = async (method, path, body, status = 200) => {
    const r = await request[method]("/api/"+path).set("Authorization","Bearer "+token).send(body);
    assert.equal(r.status,status,path+" "+JSON.stringify(r.body).slice(0,350));
    return r.body;
  };
  const waiterName = "QA-" + Date.now();
  const order = await q("INSERT INTO kitchen_orders(table_number,entity_type,items,status,waiter_name) VALUES ('QA1','Room',?,'Ready',?),('QA1','Room',?,'Ready',?)",
    ["[]",waiterName,JSON.stringify([{name:"Tea",quantity:2,price:30}]),waiterName]);
  const kitchenOrderId = order.insertId+1;
  const prefix = "room-service-delivery/";
  const payload = {roomNumber:"QA1",kitchenOrderId,waiterName,deliveryEtaMinutes:30};
  const {assignmentId} = await call("post",prefix+"assign-waiter",payload);
  assert.ok(assignmentId);
  await call("post",prefix+"assign-waiter",payload,409);
  const queue = await call("get",prefix+"waiter-queue?waiterName="+waiterName);
  assert.equal(queue[0].delivery_eta_minutes,30);
  assert.equal(queue[0].assignment_id,assignmentId);
  assert.equal(queue[0].items[0].qty,2);
  assert.equal((await call("get","kitchen/orders")).find(r=>r.id===kitchenOrderId).assignment_id,assignmentId);
  await call("post",prefix+"mark-delivered/"+assignmentId);
  await call("post",prefix+"mark-delivered/"+assignmentId,undefined,404);
  assert.deepEqual((await q("SELECT status FROM kitchen_orders WHERE id IN (?,?) ORDER BY id",[order.insertId,kitchenOrderId])).map(r=>r.status),["Ready","Served"]);
  console.log("PASS kitchen assignment, waiter queue and delivery");
}
main().then(()=>process.exit(0)).catch(err=>{console.error(err);process.exit(1)});

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");

for (const role of ["waiter", "reception"]) {
test(role + " can take orders and submit KOTs without billing or setup access", async t => {
  const secret = require("crypto").randomUUID();
  const prior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (prior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prior;
  });
  const db = require("../src/config/db");
  let grants = "restaurant.read,restaurant.create";
  let owner = "Test Waiter";
  t.mock.method(db, "query", async sql => {
    if (sql.includes("FROM users u JOIN roles")) return [[{
      id: 11, name: "Test Waiter", role, session_version: 0,
      permissions_configured: 1, grants_list: grants,
    }]];
    if (sql.includes("UNION ALL")) return [[{waiter_name: owner}]];
    if (sql.includes("FROM tokens")) return [[{id:1, waiter_name:owner, status:"active", table_number:"11"}]];
    if (sql.includes("FROM orders")) return [[]];
    if (sql.includes("AS subtotal")) return [[{subtotal:100,tax:0}]];
    if (/INSERT INTO|UPDATE /.test(sql)) return [{insertId:1}];
    throw Error("Unexpected database call");
  });
  t.mock.method(require("../src/services/KitchenPrintService").KitchenPrintService, "autoPrintKOT", async () => ({success:true}));
  t.mock.method(require("../src/controller/notificationController"), "_createNotification", async () => {});
  const app = express();
  app.use(express.json());
  for (const key of ["restaurant", "kitchen", "token"]) {
    app.use("/api/"+key, require("../src/routes/"+key+"Routes"));
  }
  const token = jwt.sign({id:11,role},secret,{expiresIn:"1m"});
  const post = (path, data) => request(app).post("/api/"+path).set("Authorization","Bearer "+token).send(data);
  const item = {name:"Tea", quantity:2, price:50};
  const order = {tableNumber:"11", item};
  const kot = {table:"11", items:[item]};
  await post("token/item",{tokenId:1,name:"Tea"}).expect(200);
  await post("restaurant/order/add",order).expect(200);
  const result = await post("kitchen/order",kot).expect(200);
  assert.equal(result.body.order.waiter, owner);
  await post("restaurant/tables",{}).expect(403);
  await post("restaurant/bill/pay",{}).expect(403);
  if (role === "reception") await request(app).get("/api/kitchen/orders").set("Authorization","Bearer "+token).expect(403);
  owner = "Another waiter";
  await post("token/item",{tokenId:1,name:"Tea"}).expect(403);
  await post("restaurant/order/add",order).expect(403);
  await post("kitchen/order",kot).expect(403);
  owner = "Test Waiter";
  grants = "restaurant.read";
  await post("restaurant/order/add",order).expect(403);
  await post("kitchen/order",kot).expect(403);
});
}

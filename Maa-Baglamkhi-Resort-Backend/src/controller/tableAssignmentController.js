const db = require("../config/db");
const { insertKitchenTicket, publishKitchenTicket } = require("./kitchenController");
const { randomUUID } = require("node:crypto");

const roster = `SELECT u.id, TRIM(u.name) name FROM users u JOIN roles r ON r.id=u.role_id
  WHERE LOWER(r.name)='waiter' AND u.status='active' AND TRIM(u.name)<>''
  AND LOWER(TRIM(u.name)) <> 'unassigned'
  AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.user_id=u.id AND e.is_active=0)`;
const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const managers = ["admin","manager"];

exports.list = async (req,res) => {
  if (![...managers,"reception"].includes(req.user.role)) return res.sendStatus(403);
  try {
    const [rows] = await db.query(roster+" ORDER BY u.name,u.id");
    res.json(rows);
  } catch { res.status(500).json({message:"Could not load waiters"}); }
};

async function owner(conn,id) {
  if (id == null || id === "") return {id:null,name:"Unassigned"};
  if (!Number.isSafeInteger(Number(id))) fail(400,"Invalid waiter");
  const [[row]] = await conn.query(roster+" AND u.id=?",[id]);
  if (!row) fail(400,"Choose an active waiter");
  return row;
}

function transaction(work) {
  return async (req,res) => {
    let conn;
    try {
      conn = await db.getConnection();
      await conn.beginTransaction();
      const {ticket,...data} = await work(conn,req);
      await conn.commit();
      if (ticket) publishKitchenTicket(ticket).catch(console.error);
      if (!ticket) global.io?.emit("table-assignment-changed",{tokenId:data.tokenId});
      res.json(data);
    } catch (error) {
      if (conn) await conn.rollback();
      if (!error.status) console.error(error);
      res.status(error.status || 500).json({message:error.status ? error.message : "Could not save table assignment"});
    } finally { conn?.release(); }
  };
}

exports.submit = transaction(async (conn,{body,user}) => {
  if (![...managers,"reception","waiter"].includes(user.role)) fail(403,"Table ordering is restricted");
  const table = String(body.tableNumber || "").trim();
  const items = body.items;
  if (!table || !Array.isArray(items) || !items.length || items.some(i=>typeof i?.name !== "string" || !i.name.trim() ||
      !Number.isSafeInteger(i.quantity) || i.quantity<1 || !Number.isFinite(i.price) || i.price<0))
    fail(400,"Check the table, items and quantities");
  const [[floor]] = await conn.query("SELECT id FROM restaurant_tables WHERE number=? AND is_active=1 FOR UPDATE",[table]);
  if (!floor) fail(409,"Table unavailable");
  const [[active]] = await conn.query("SELECT * FROM tokens WHERE table_number=? AND status='active' ORDER BY id DESC LIMIT 1 FOR UPDATE",[table]);
  if (Number(body.tokenId || 0)!==Number(active?.id || 0)) fail(409,"Table changed. Reopen the table before ordering.");
  let tokenId = active?.id;
  let waiter;
  if (active) {
    waiter = {id:active.waiter_id,name:active.waiter_name || "Unassigned"};
    if (user.role==="waiter" && (waiter.id ? Number(waiter.id)!==Number(user.id) :
        waiter.name==="Unassigned" || waiter.name.trim().toLowerCase()!==user.name.trim().toLowerCase()))
      fail(403,"Accept the table before adding items");
  } else {
    waiter = await owner(conn,user.role==="waiter" ? user.id : body.waiterId);
    const [visit] = await conn.query("INSERT INTO tokens (token_code,table_number,waiter_id,waiter_name) VALUES (?,?,?,?)",
      ["VIS-"+randomUUID().slice(0,12),table,waiter.id,waiter.name]);
    tokenId = visit.insertId;
  }
  const [[pending]] = await conn.query("SELECT id FROM orders WHERE table_number=? AND status='pending' AND (token_id=? OR token_id IS NULL) ORDER BY id DESC LIMIT 1 FOR UPDATE",[table,tokenId]);
  let orderId = pending?.id;
  if (!orderId) {
    const [order] = await conn.query("INSERT INTO orders (table_number,token_id,waiter_id,waiter_name,status) VALUES (?,?,?,?,'pending')",[table,tokenId,waiter.id,waiter.name]);
    orderId = order.insertId;
  }
  await conn.query("INSERT INTO token_items (token_id,item_name,qty,rate) VALUES ?",[items.map(i=>[tokenId,i.name,i.quantity,i.price])]);
  await conn.query("INSERT INTO order_items (order_id,name,quantity,unit_price,tax_percent,tax_amount,total) VALUES ?",[items.map(i=>[orderId,i.name,i.quantity,i.price,0,0,Math.round(i.price*i.quantity*100)/100])]);
  await conn.query(`UPDATE orders SET token_id=?,waiter_id=?,waiter_name=?,
    subtotal=(SELECT SUM(total) FROM order_items WHERE order_id=?),total_amount=subtotal+COALESCE(tax_amount,0) WHERE id=?`,
    [tokenId,waiter.id,waiter.name,orderId,orderId]);
  const ticket = await insertKitchenTicket(conn,{table,items,prepTimeMinutes:body.prepTimeMinutes,entityType:"Table"},waiter.name);
  return {tokenId,orderId,waiter,ticket,kotNo:ticket.kot};
});

exports.assign = transaction(async (conn,{params,user,body}) => {
  const claim = user.role==="waiter";
  if (!claim && !managers.includes(user.role)) fail(403,"Only management can reassign tables");
  const [[visit]] = await conn.query("SELECT * FROM tokens WHERE id=? AND status='active' FOR UPDATE",[params.id]);
  if (!visit) fail(409,"This visit has closed");
  if (claim && (visit.waiter_id || !/^(unassigned)?$/i.test((visit.waiter_name||"").trim())))
    fail(409,"Another waiter has this table");
  const waiter = await owner(conn,claim ? user.id : body.waiterId);
  await conn.query("UPDATE tokens SET waiter_id=?,waiter_name=? WHERE id=?",[waiter.id,waiter.name,visit.id]);
  await conn.query("UPDATE orders SET waiter_id=?,waiter_name=? WHERE table_number=? AND status='pending' AND (token_id=? OR token_id IS NULL)",
    [waiter.id,waiter.name,visit.table_number,visit.id]);
  // Legacy kitchen tickets have no token_id. Limit the handoff to this visit.
  await conn.query(`UPDATE kitchen_orders SET waiter_name=? WHERE table_number=? AND entity_type='Table'
    AND created_at>=? AND COALESCE(token_status,'Active')<>'Closed' AND status NOT IN ('Served','Cancelled')`,
    [waiter.name,visit.table_number,visit.created_at]);
  await conn.query("UPDATE bills SET waiter_name=? WHERE token_id=? AND payment_status IN ('unpaid','pending','generated')",[waiter.name,visit.id]);
  return {tokenId:visit.id,waiter};
});

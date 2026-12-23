const tableOwnedByAnotherWaiter = require("../utils/tableOwner");
const db = require("../config/db");
const { getRequestActor, isTableOrderActor, namesMatch } = require("../utils/requestActor");

const denyIfNotOwnedByServer = (record, actor, responseMessage, res) => {
  if (!isTableOrderActor(actor)) return false;
  if (actor.role === "waiter" && record?.waiter_id) {
    if (Number(record.waiter_id) === Number(actor.id)) return false;
    res.status(403).json({message: responseMessage});
    return true;
  }
  const owner = record?.waiter_name ?? record?.waiter;
  if (!owner || namesMatch(owner, actor.name)) return false;
  res.status(403).json({ message: responseMessage });
  return true;
};

// tokens.status is enum('active','completed','cancelled','expired'). Writing any other value
// throws 1265 under STRICT_TRANS_TABLES, which is the "Token creation failed" 500 this route used
// to return whenever a table already held an open token.
const TOKEN_OPEN_STATUS = "active";
const TOKEN_CLOSED_STATUS = "completed";

const getActiveTokenByTable = async (tableNumber) => {
  const [rows] = await db.query(
    `SELECT * FROM tokens WHERE table_number = ? AND status = ? ORDER BY id DESC LIMIT 1`,
    [tableNumber, TOKEN_OPEN_STATUS]
  );
  return rows[0] || null;
};

const buildTokenCode = () => {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `VIS-${stamp}-${random}`;
};

exports.createToken = async (req, res) => {
  const actor = getRequestActor(req);
  const { tableNumber, waiter } = req.body;
  const resolvedWaiter = isTableOrderActor(actor) ? actor.name || waiter : waiter;

  if (!tableNumber) {
    return res.status(400).json({ message: "Table required" });
  }

  try {
    const activeToken = await getActiveTokenByTable(tableNumber);

    if (denyIfNotOwnedByServer(activeToken, actor, "This table is assigned to another waiter", res)) {
      return;
    }

    if (activeToken?.id) {
      // bills.payment_status is the paid marker that exists in this schema; there is no
      // invoiceStatus or account_transaction_id column to read here.
      const [paidBills] = await db.query(
        `SELECT id FROM bills WHERE token_id = ? AND LOWER(COALESCE(payment_status, '')) = 'paid' ORDER BY id DESC LIMIT 1`,
        [activeToken.id]
      );

      if (!paidBills.length) {
        return res.json({
          message: "Token already active",
          tokenId: activeToken.id,
          tokenCode: activeToken.token_code || null,
          existing: true,
        });
      }

      await db.query(
        `UPDATE tokens SET status = ? WHERE id = ? AND status = ?`,
        [TOKEN_CLOSED_STATUS, activeToken.id, TOKEN_OPEN_STATUS]
      );
    }

    const nextTokenCode = buildTokenCode();
    const [result] = await db.query(
      `INSERT INTO tokens (token_code, table_number, waiter_name) VALUES (?, ?, ?)`,
      [nextTokenCode, tableNumber, resolvedWaiter]
    );

    res.json({
      message: "Token created",
      tokenId: result.insertId,
      tokenCode: nextTokenCode,
      existing: false,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Token creation failed" });
  }
};

exports.getTokenByTable = async (req, res) => {
  const actor = getRequestActor(req);
  const table = req.params.table;

  try {
    const token = await getActiveTokenByTable(table);
    if (denyIfNotOwnedByServer(token, actor, "This token belongs to another waiter", res)) return;
    res.json(token || {});
  } catch (err) {
    res.status(500).json(err);
  }
};

exports.addItem = async (req, res) => {
  const actor = getRequestActor(req);
  const tokenId = req.body?.tokenId;

  if (!tokenId) {
    return res.status(400).json({ message: "tokenId is required" });
  }

  try {
    const [tokenRows] = await db.query("SELECT * FROM tokens WHERE id = ? LIMIT 1", [tokenId]);
    const token = tokenRows[0] || null;
    if (!token) {
      return res.status(404).json({ message: "Token not found" });
    }
    if (denyIfNotOwnedByServer(token, actor, "You can add items only to your own token", res)) return;

    if (isTableOrderActor(actor) && await tableOwnedByAnotherWaiter(token.table_number, actor)) {
      return res.status(403).json({ message: "This table is assigned to another waiter" });
    }

    // M-F06 (HAG-30): revenue for a token is journaled to accounts at close.
    // Adding items to a settled token would bill nothing for them.
    if (String(token.status || "").toLowerCase() !== TOKEN_OPEN_STATUS) {
      return res.status(409).json({ message: "Token is settled — open a new token to add more items" });
    }

    const [result] = await db.query(
      `INSERT INTO token_items (token_id, item_name, qty, rate) VALUES (?, ?, ?, ?)`,
      // The POS sends `rate` (its field for the item price), not `price`.
      [tokenId, req.body?.name || "Item", req.body?.qty || 1, Number(req.body?.rate ?? req.body?.price) || 0]
    );

    res.json({ message: "Item added", id: result.insertId });
  } catch (err) {
    res.status(500).json(err);
  }
};

exports.getItems = async (req, res) => {
  const actor = getRequestActor(req);
  const tokenId = req.params.tokenId;

  try {
    const [tokenRows] = await db.query("SELECT * FROM tokens WHERE id = ? LIMIT 1", [tokenId]);
    const token = tokenRows[0] || null;
    if (!token) {
      return res.json([]);
    }
    if (denyIfNotOwnedByServer(token, actor, "You can view items only for your own token", res)) return;

    const [items] = await db.query("SELECT * FROM token_items WHERE token_id = ?", [tokenId]);
    res.json(items);
  } catch (err) {
    res.status(500).json(err);
  }
};

const atomicWrite = require("../utils/atomicWrite");

function changeItem(remove) {
  return atomicWrite(async (req, res, {query, afterCommit}) => {
    const id = remove ? req.params.id : req.body.id;
    const [row] = await query(
      `SELECT ti.*, t.id AS token_row_id, t.table_number, t.waiter_id, t.waiter_name,
       t.status AS token_status, t.created_at AS opened FROM token_items ti
       JOIN tokens t ON t.id=ti.token_id WHERE ti.id=? FOR UPDATE`, [id]);
    if (!row) return res.status(404).json({message:"Token item not found"});
    if (denyIfNotOwnedByServer(row, getRequestActor(req), "You can edit only your own items", res)) return;
    if (row.token_status !== TOKEN_OPEN_STATUS) return res.status(409).json({message:"Token is settled"});
    const qty = Number(req.body?.qty);
    const rate = Number(req.body?.rate ?? row.rate);
    if (!remove && (!Number.isSafeInteger(qty) || qty < 1 || !Number.isFinite(rate) || rate < 0))
      return res.status(400).json({message:"Invalid quantity or price"});
    const bills = await query("SELECT id FROM bills WHERE token_id=? LIMIT 1 FOR UPDATE",[row.token_id]);
    if (bills.length) return res.status(409).json({message:"Reopen the bill before changing items"});
    const tickets = await query(
      "SELECT id,items,status FROM kitchen_orders WHERE table_number=? AND created_at>=? FOR UPDATE",
      [row.table_number,row.opened]);
    for (const ticket of tickets) {
      const lines = Array.isArray(ticket.items) ? ticket.items : JSON.parse(ticket.items || "[]");
      const index = lines.findIndex(i => Number(i.tokenId) === Number(row.token_id) && Number(i.tokenItemId) === Number(row.id));
      if (index < 0) continue;
      if (ticket.status !== "Pending") return res.status(409).json({message:"Kitchen has already processed this item"});
      const line = lines[index];
      if (line.orderItemId) {
        const [item] = await query(`SELECT oi.id,oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id
          WHERE oi.id=? AND o.token_id=? AND o.status='pending' FOR UPDATE`,[line.orderItemId,row.token_id]);
        if (!item) return res.status(409).json({message:"Order changed. Refresh before editing"});
        if (remove) await query("DELETE FROM order_items WHERE id=?",[item.id]);
        else await query("UPDATE order_items SET quantity=?,unit_price=?,total=ROUND(?*?,2) WHERE id=?",[qty,rate,qty,rate,item.id]);
        await query(`UPDATE orders SET subtotal=COALESCE((SELECT SUM(total) FROM order_items WHERE order_id=?),0),
          total_amount=subtotal+COALESCE(tax_amount,0) WHERE id=?`,[item.order_id,item.order_id]);
      }
      if (remove) lines.splice(index,1);
      else Object.assign(line,{quantity:qty,price:rate});
      const status = lines.length ? ticket.status : "Cancelled";
      await query("UPDATE kitchen_orders SET items=?,status=? WHERE id=?",[JSON.stringify(lines),status,ticket.id]);
      afterCommit(()=>global.io?.emit("kitchen-order-updated",{id:ticket.id,items:lines,status}));
    }
    if (remove) await query("DELETE FROM token_items WHERE id=?",[id]);
    else await query("UPDATE token_items SET qty=?,rate=? WHERE id=?",[qty,rate,id]);
    res.json({message:remove ? "Item deleted" : "Item updated"});
  });
}

exports.updateItem = changeItem(false);
exports.deleteItem = changeItem(true);

exports.closeTokenByTable = async (req, res) => {
  const actor = getRequestActor(req);
  const table = req.params.table;

  try {
    const token = await getActiveTokenByTable(table);
    if (denyIfNotOwnedByServer(token, actor, "You can close only your own token", res)) return;

    // M-F04 (HAG-30): distinguish "no token at all" (404) from "token already
    // closed" (200 no-op) so a retry loop can't double-settle once a row exists.
    if (!token) {
      const [anyToken] = await db.query(
        "SELECT id FROM tokens WHERE table_number = ? ORDER BY id DESC LIMIT 1",
        [table],
      );
      if (!anyToken.length) {
        return res.status(404).json({ message: "No token found for this table" });
      }
      return res.json({ message: "Token already closed", token: anyToken[0].id });
    }

    await db.query(
      `UPDATE tokens SET status = ? WHERE id = ? AND status = ?`,
      [TOKEN_CLOSED_STATUS, token.id, TOKEN_OPEN_STATUS]
    );

    // M-F05 (HAG-30): token revenue must reach accounts. Sum the open items
    // settled by this close and journal a single income entry, matching the
    // way the bill-pay path posts restaurant income (source_module 'restaurant').
    // Guarded by the just-flipped status so a re-close can't double-post.
    const [itemRows] = await db.query(
      "SELECT COALESCE(SUM(qty * rate), 0) AS total FROM token_items WHERE token_id = ?",
      [token.id],
    );
    const tokenTotal = Math.round(Number(itemRows?.[0]?.total || 0) * 100) / 100;

    if (tokenTotal > 0) {
      await db.query(
        `
          INSERT INTO accounts_transactions
          (date, type, department, source_module, description, amount, payment_mode)
          VALUES (CURDATE(), 'Income', 'Restaurant', 'restaurant',
                  ?, ?, 'Cash')
        `,
        [
          `Token close - Table ${table} - Token #${token.id}`,
          tokenTotal,
        ],
      );
    }

    res.json({ message: "Token closed", token: token.id, settled: tokenTotal });
  } catch (err) {
    res.status(500).json({ message: "Failed to close token" });
  }
};

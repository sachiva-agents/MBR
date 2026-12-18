const tableOwnedByAnotherWaiter = require("../utils/tableOwner");
const db = require("../config/db");
const { ensureFolioSchema } = require("./folioController");
const { getRequestActor, isTableOrderActor, isWaiterActor, namesMatch } = require("../utils/requestActor");

// Resolve a payment-mode label to a payment_methods.id. Creates the row if needed.
const resolvePaymentMethodId = async (paymentMode) => {
  const label = String(paymentMode || "").trim();
  if (!label) return null;
  try {
    const [rows] = await db.query("SELECT id FROM payment_methods WHERE LOWER(name) = LOWER(?) LIMIT 1", [label]);
    if (rows && rows[0]) return rows[0].id;
    const code = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30) || "other";
    const [result] = await db.query("INSERT INTO payment_methods (name, code, is_active) VALUES (?, ?, 1)", [label, code]);
    if (result?.insertId) return result.insertId;
  } catch { /* unique-name race: fall through */ }
  const [retry] = await db.query("SELECT id FROM payment_methods ORDER BY id ASC LIMIT 1");
  return retry?.[0]?.id || null;
};


const resolveAssignedWaiterName = (req, fallbackEntityType = "Table") => {
  const actor = getRequestActor(req);
  if (isTableOrderActor(actor) && actor.name) {
    return actor.name;
  }

  const bodyWaiterName = String(req.body?.waiterName || req.body?.waiter || "").trim();
  if (bodyWaiterName) return bodyWaiterName;

  return String(fallbackEntityType || "Table").toLowerCase() === "room" ? "Room Service" : "Waiter";
};

const isHappyHourActive = (item) => {
  if (!item.happy_hour_price || !item.happy_hour_start || !item.happy_hour_end) return false;
  const now = new Date();
  const current = now.toTimeString().slice(0, 8);
  return current >= item.happy_hour_start && current <= item.happy_hour_end;
};

const withEffectivePrice = (item) => {
  const price = Number(item.price || 0);
  const happyHourPrice = Number(item.happy_hour_price || 0);
  const effectivePrice =
    happyHourPrice > 0 &&
    item.happy_hour_start &&
    item.happy_hour_end &&
    (() => {
      const now = new Date();
      const current = now.toTimeString().slice(0, 8);
      return current >= item.happy_hour_start && current <= item.happy_hour_end;
    })()
      ? happyHourPrice
      : price;

  return Object.assign({}, item, {
    tax: item.tax_percent ?? item.tax,
    availability_status: item.availability_status ?? item.status,
    effectivePrice,
    effective_price: effectivePrice,
  });
};

const normalizeTableRow = (tableRow) => ({
  id: tableRow.id,
  number: tableRow.table_number || tableRow.number,
  floorName: tableRow.floor_name || tableRow.floorName || "",
  sectionName: tableRow.section_name || tableRow.sectionName || "",
  seatCount: tableRow.seat_count || tableRow.seatCount || tableRow.guestCount || 4,
  statusColor: tableRow.status_color || tableRow.statusColor || "",
  status: tableRow.status || "available",
});

const tableExistsInLegacyTable = async (number) => {
  try {
    const [rows] = await db.query("SELECT id, number FROM tables WHERE number = ? LIMIT 1", [String(number)]);
    return rows[0] || null;
  } catch {
    return null;
  }
};

const getMergedTableRows = async () => {
  const seen = new Set();
  const merged = [];

  try {
    const [restaurantRows] = await db.query("SELECT * FROM restaurant_tables ORDER BY CAST(number AS UNSIGNED), number ASC");
    for (const row of restaurantRows) {
      const key = String(row.number || row.table_number || "").trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(normalizeTableRow(row));
      }
    }
  } catch {
    // ignore and fall back to legacy table list below
  }

  try {
    const [legacyRows] = await db.query("SELECT * FROM tables ORDER BY CAST(number AS UNSIGNED), number ASC");
    for (const row of legacyRows) {
      const key = String(row.number || "").trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(normalizeTableRow(row));
      }
    }
  } catch {
    // ignore when legacy table does not exist
  }

  return merged;
};

// HAG-48 (additive): shared by the /payment-board consolidated endpoint so the
// table slice comes from exactly the same merged restaurant_tables + legacy
// tables source as GET /tables. Exported, behavior unchanged.
module.exports.getMergedTableRows = getMergedTableRows;

/* ================= TABLE ================= */
exports.addTable = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot add restaurant tables" });
  }

  const { number, floorName, sectionName, seatCount, statusColor } = req.body || {};

  if (!number) {
    return res.status(400).json({ message: "Table number required" });
  }

  try {
    const [existing] = await db.query(
      "SELECT id FROM restaurant_tables WHERE number = ? LIMIT 1",
      [String(number)]
    );

    const legacyExisting = await tableExistsInLegacyTable(number);

    if (existing.length > 0 || legacyExisting !== null) {
      return res.status(400).json({ message: "Table already exists" });
    }

    const [result] = await db.query(
      "INSERT INTO restaurant_tables (number, status, guestCount, floor_name, section_name, seat_count, status_color) VALUES (?, 'available', ?, ?, ?, ?, ?)",
      [
        String(number),
        Number(seatCount || 4),
        floorName || null,
        sectionName || null,
        Number(seatCount || 4),
        statusColor || null,
      ]
    );
    res.json({
      id: result.insertId,
      number: String(number),
    });

  } catch (err) {
    console.error("ADD TABLE ERROR:", err.sqlMessage || err.message);

    if (err.code === "ER_DUP_ENTRY") {
      return res.status(400).json({
        message: "Table already exists",
      });
    }

    res.status(500).json({
      message: "Table insert failed",
      error: err.message,
    });
  }
};

exports.getTables = async (req, res) => {
  try {
    const rows = await getMergedTableRows();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to load tables", error: err.message });
  }
};

exports.updateTable = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot update restaurant tables" });
  }

  const { id } = req.params;
  const { floorName, sectionName, seatCount, statusColor, status } = req.body || {};

  try {
    await db.query(
      "UPDATE restaurant_tables SET floor_name=?, section_name=?, seat_count=?, status_color=?, status=? WHERE id=?",
      [floorName || null, sectionName || null, Number(seatCount || 4), statusColor || null, status || "available", id]
    );
    res.json({ message: "Updated" });
  } catch (err) {
    res.status(500).json({ message: "Failed to update table", error: err.message });
  }
};

exports.deleteTable = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot remove restaurant tables" });
  }

  const { id } = req.params;

  try {
    const [tableRows] = await db.query(
      "SELECT id, number FROM restaurant_tables WHERE id = ? LIMIT 1",
      [id]
    );
    const tableRow = tableRows?.[0];

    if (!tableRow) {
      return res.status(404).json({
        message: "Table not found",
      });
    }

    const tableNumber = String(tableRow.number || "").trim();

    const [activeTokens] = await db.query(
      "SELECT id FROM tokens WHERE table_number = ? AND status = 'active' LIMIT 1",
      [tableNumber],
    );
    if (activeTokens?.length) {
      return res.status(409).json({
        message: "Tables with active tokens cannot be removed.",
      });
    }

    const [pendingOrders] = await db.query(
      "SELECT id FROM orders WHERE table_number = ? AND status = 'pending' LIMIT 1",
      [tableNumber],
    );
    if (pendingOrders?.length) {
      return res.status(409).json({
        message: "Tables with pending orders cannot be removed.",
      });
    }

    const [pendingBills] = await db.query(
      "SELECT id FROM bills WHERE table_number = ? AND COALESCE(payment_status, 'unpaid') <> 'paid' LIMIT 1",
      [tableNumber],
    );
    if (pendingBills?.length) {
      return res.status(409).json({
        message: "Tables with pending bills cannot be removed.",
      });
    }

    await db.query(
      "DELETE FROM restaurant_tables WHERE id = ?",
      [id]
    );

    res.json({ message: "Table deleted successfully" });

  } catch (err) {
    console.error("DELETE TABLE ERROR:", err.sqlMessage || err.message);

    res.status(500).json({
      message: "Failed to delete table",
      error: err.message,
    });
  }
};

/* ================= MENU ================= */

async function menuCategoryId(category) {
  const name = String(category || "Others").trim() || "Others";
  const [[row]] = await db.query("SELECT id FROM menu_categories WHERE name=? ORDER BY id LIMIT 1",[name]);
  if (row) return row.id;
  const [created] = await db.query("INSERT INTO menu_categories (name) VALUES (?)",[name]);
  return created.insertId;
}

let menuSchema;
async function menuColumns() {
  if (!menuSchema) menuSchema = (async () => {
    const [rows] = await db.query("SHOW COLUMNS FROM menu_items");
    const names = new Set(rows.map(row => row.Field));
    for (const [name,type] of [["happy_hour_price","DECIMAL(10,2)"],["happy_hour_start","TIME"],["happy_hour_end","TIME"]]) {
      if (!names.has(name)) {
        try { await db.query("ALTER TABLE menu_items ADD COLUMN " + name + " " + type + " NULL"); }
        catch (err) { if (err.code !== "ER_DUP_FIELDNAME") throw err; }
      }
    }
    return { availability: names.has("availability_status") ? "availability_status" : "status",
      taxColumn: names.has("tax_percent") ? "tax_percent" : "tax" };
  })().catch(err=>{menuSchema=null;throw err});
  return menuSchema;
}

exports.addMenuItem = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot create menu items" });
  }

  try {
    const name = req.body.name;
    const price = Number(req.body.price);
    const category = req.body.category || "Others";
    const tax = Number(req.body.tax ?? 5);
    const description = req.body.description || null;
    const foodType = req.body.foodType || "Veg";
    const status = req.body.status || "Available";

    if (!name || !price) return res.status(400).json({ message: "Name and price required" });

    let imageUrl = null;
    if (req.file) {
      imageUrl = `/uploads/${req.file.filename}`;
    } else if (req.body.imageUrl) {
      imageUrl = req.body.imageUrl;
    }

    const [menuCatTables] = await db.query("SHOW TABLES LIKE 'menu_categories'");
    if (!Array.isArray(menuCatTables) || !menuCatTables.length) {
      await db.query(`
        CREATE TABLE IF NOT EXISTS menu_categories (
          id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(120) NOT NULL,
          description TEXT DEFAULT NULL,
          sort_order INT DEFAULT 0,
          is_active TINYINT(1) DEFAULT 1
        ) DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci
      `);
      await db.query(
        "INSERT IGNORE INTO menu_categories (id, name, sort_order) VALUES (1, 'Others', 0)"
      );
    }

    const {availability,taxColumn} = await menuColumns();
    const [result] = await db.query(
      `INSERT INTO menu_items (name,price,category_id,image_url,description,food_type,${availability},${taxColumn},happy_hour_price,happy_hour_start,happy_hour_end) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [name,price,await menuCategoryId(category),imageUrl,description,foodType,status,tax,req.body.happyHourPrice || null,req.body.happyHourStart || null,req.body.happyHourEnd || null]
    );
    res.json({ id: result.insertId, name, price, category, imageUrl, message: "Menu item added" });
  } catch (err) {
    console.error("ADD MENU ITEM ERROR:", err.sqlMessage || err.message);
    res.status(500).json({ message: "Failed to add menu item", error: err.sqlMessage || err.message });
  }
};

exports.getMenuItems = async (req, res) => {
  try {
    const [rows] = await db.query("SELECT m.*, c.name AS category FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id ORDER BY m.category_id, m.name");

    res.json(rows.map(withEffectivePrice));
  } catch (err) {
    res.status(500).json({ message: "Failed to load menu", error: err.message });
  }
};

exports.updateMenuItem = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot update menu items" });
  }

  const {
    name,
    price,
    tax,
    happyHourPrice,
    happyHourStart,
    happyHourEnd,
    description,
    foodType,
    status,
    existingImageUrl,
    imageUrl: bodyImageUrl,
  } = req.body;
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : bodyImageUrl || existingImageUrl || null;

  if (!name || !price) {
    return res.status(400).json({ message: "Name and price required" });
  }

  try {
    const {availability,taxColumn} = await menuColumns();
    await db.query(
      `UPDATE menu_items
       SET category_id=COALESCE(?,category_id), name=?, price=?, image_url=?, description=?, food_type=?, ${availability}=?, ${taxColumn}=?, happy_hour_price=?, happy_hour_start=?, happy_hour_end=?
       WHERE id=?`,
      [
        req.body.category ? await menuCategoryId(req.body.category) : null,
        name,
        price,
        imageUrl || null,
        description || null,
        foodType || "Veg",
        status || "Available",
        Number(tax ?? 5),
        happyHourPrice != null && happyHourPrice !== "" ? Number(happyHourPrice) : null,
        happyHourStart || null,
        happyHourEnd || null,
        req.params.id,
      ],
    );
    res.json({ message: "Menu item updated" });
  } catch (err) {
    res.status(500).json({ message: "Failed to update menu item", error: err.message });
  }
};

exports.deleteMenuItem = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot delete menu items" });
  }

  try {
    await db.query("DELETE FROM menu_items WHERE id=?", [req.params.id]);
    res.json({ message: "Menu item deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete menu item", error: err.message });
  }
};

/* ================= ORDER ================= */

exports.addOrderItem = async (req, res) => {
  const actor = getRequestActor(req);
  const { tableNumber, item, itemId, qty, price, name } = req.body || {};
  const resolvedItem = item || {};
  const itemName = String(name || resolvedItem.name || "").trim();
  const itemQty = Number((resolvedItem.quantity || qty || 1));
  const itemPrice = Number((resolvedItem.price || price || 0));
  if (!tableNumber || !itemName) return res.status(400).json({ message: "tableNumber and item required" });
  const waiterName = resolveAssignedWaiterName(req);

  try {
    if (isTableOrderActor(actor) && await tableOwnedByAnotherWaiter(tableNumber, actor)) {
      return res.status(403).json({ message: "This table is assigned to another waiter" });
    }
    let created = false;
    const [orderRows] = await db.query("SELECT id, waiter_name FROM orders WHERE table_number=? AND status='pending' ORDER BY id DESC LIMIT 1", [tableNumber]);
    let order = orderRows[0];

    if (isTableOrderActor(actor) && order?.waiter_name && !namesMatch(order.waiter_name, actor.name)) {
      return res.status(403).json({ message: "This table is already running under another waiter" });
    }

    if (!order) {
      const [result] = await db.query(
        "INSERT INTO orders (table_number, waiter_name, status) VALUES (?, ?, 'pending')",
        [tableNumber, waiterName || null],
      );
      order = { id: result.insertId };
      created = true;
    } else if (!order.waiter_name && waiterName) {
      await db.query("UPDATE orders SET waiter_name = ? WHERE id = ?", [waiterName, order.id]);
    }

    const menuItemId = resolvedItem.menuItemId || resolvedItem.menuId || resolvedItem.id || null;
    const taxPercent = Number(resolvedItem.tax ?? resolvedItem.taxPercent ?? resolvedItem.tax_percent ?? 0) || 0;
    const taxAmount = Number((itemPrice * itemQty * taxPercent / 100).toFixed(2));
    const lineTotal = Number((itemPrice * itemQty).toFixed(2));

    await db.query(
      "INSERT INTO order_items (order_id, menu_item_id, name, quantity, unit_price, tax_percent, tax_amount, total, notes) VALUES (?,?,?,?,?,?,?,?,?)",
      [order.id, menuItemId, itemName, itemQty, itemPrice, taxPercent, taxAmount, lineTotal, resolvedItem.notes || null]
    );

    const [totals] = await db.query(
      "SELECT COALESCE(SUM(COALESCE(unit_price,0)*COALESCE(quantity,1)),0) AS subtotal, "
      + "COALESCE(SUM(COALESCE(tax_amount,0)),0) AS tax FROM order_items WHERE order_id = ?",
      [order.id]
    );
    const totalsRow = totals[0] || { subtotal: 0, tax: 0 };
    await db.query(
      "UPDATE orders SET subtotal = ?, tax_amount = ?, total_amount = ? WHERE id = ?",
      [totalsRow.subtotal, totalsRow.tax, Number(totalsRow.subtotal) + Number(totalsRow.tax), order.id]
    );

    res.json({
      orderId: order.id,
      message: created ? "Order created and item added" : "Item added",
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to add order item", error: err.message });
  }
};

exports.getOrders = async (req, res) => {
  const actor = getRequestActor(req);
  try {
    const conditions = [];
    const params = [];

    if (isWaiterActor(actor) && actor.name) {
      conditions.push("LOWER(COALESCE(o.waiter_name, '')) = LOWER(?)");
      params.push(actor.name);
    }

    const [rows] = await db.query(
      `
        SELECT
          o.id,
          o.table_number,
          o.waiter_name AS waiterName,
          o.status,
          o.created_at,
          COUNT(oi.id) AS itemCount,
          COALESCE(SUM(COALESCE(oi.unit_price, 0) * COALESCE(oi.quantity, 0)), 0) AS totalAmount
        FROM orders o
        LEFT JOIN order_items oi ON oi.order_id = o.id
        ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
        GROUP BY o.id, o.table_number, o.waiter_name, o.status, o.created_at
        ORDER BY o.id DESC
      `,
      params,
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to load orders", error: err.message });
  }
};

exports.getOrder = async (req, res) => {
  const actor = getRequestActor(req);
  const { tableNumber } = req.params;
  try {
    const params = [tableNumber];
    let sql = "SELECT * FROM orders WHERE table_number=? AND status='pending'";
    if (isWaiterActor(actor) && actor.name) {
      sql += " AND LOWER(COALESCE(waiter_name, '')) = LOWER(?)";
      params.push(actor.name);
    }
    sql += " ORDER BY id DESC LIMIT 1";
    const [rows] = await db.query(sql, params);
    res.json(rows[0] || {});
  } catch (err) {
    res.status(500).json({ message: "Failed to load order", error: err.message });
  }
};

exports.getOrderItems = async (req, res) => {
  const { orderId } = req.params;
  try {
    const [rows] = await db.query("SELECT * FROM order_items WHERE order_id=?", [orderId]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to load order items", error: err.message });
  }
};

exports.updateOrder = async (req, res) => {
  const actor = getRequestActor(req);
  const { orderId } = req.params;
  const { status, tableNumber } = req.body || {};

  try {
    const [existing] = await db.query("SELECT id, waiter_name FROM orders WHERE id = ? LIMIT 1", [orderId]);
    if (!existing.length) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (isWaiterActor(actor) && existing[0]?.waiter_name && !namesMatch(existing[0].waiter_name, actor.name)) {
      return res.status(403).json({ message: "You can update only your own order" });
    }

    const fields = [];
    const values = [];

    if (status !== undefined) {
      fields.push("status = ?");
      values.push(status);
    }

    if (tableNumber !== undefined) {
      fields.push("table_number = ?");
      values.push(tableNumber);
    }

    if (!fields.length) {
      return res.status(400).json({ message: "Nothing to update" });
    }

    values.push(orderId);
    await db.query(`UPDATE orders SET ${fields.join(", ")} WHERE id = ?`, values);
    res.json({ message: "Order updated" });
  } catch (err) {
    res.status(500).json({ message: "Failed to update order", error: err.message });
  }
};

exports.deleteOrder = async (req, res) => {
  const actor = getRequestActor(req);
  const { orderId } = req.params;
  try {
    const [existing] = await db.query("SELECT id, waiter_name FROM orders WHERE id = ? LIMIT 1", [orderId]);
    if (!existing.length) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (isWaiterActor(actor) && existing[0]?.waiter_name && !namesMatch(existing[0].waiter_name, actor.name)) {
      return res.status(403).json({ message: "You can delete only your own order" });
    }

    const result = await db.query("DELETE FROM orders WHERE id = ?", [orderId]);
    res.json({ message: "Order deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete order", error: err.message });
  }
};

exports.payOrder = async (req, res) => {
  const actor = getRequestActor(req);
  const { tableNumber } = req.params;
  try {
    const params = [tableNumber];
    // orders.status enum is pending/confirmed/preparing/ready/served/completed/cancelled
    // ('paid' was inserted by older code and truncated on write).
    let sql = "UPDATE orders SET status='completed' WHERE table_number=? AND status='pending'";
    if (isWaiterActor(actor) && actor.name) {
      sql += " AND LOWER(COALESCE(waiter_name, '')) = LOWER(?)";
      params.push(actor.name);
    }
    const [result] = await db.query(sql, params);
    if (!result.affectedRows) {
      return res.json({ message: "Order already settled" });
    }
    res.json({ message: "Order marked paid" });
  } catch (err) {
    res.status(500).json({ message: "Failed to pay order", error: err.message });
  }
};

/* ================= BILLS ================= */

const mapInvoiceStatusToPaymentStatus = (status) => {
  const s = String(status || "").toLowerCase().trim();
  if (["paid", "post to room", "posted to room", "settled"].includes(s)) return "paid";
  if (["unpaid", "saved", "draft"].includes(s)) return "unpaid";
  if (["partial", "partially paid"].includes(s)) return "partial";
  if (["refunded", "refund"].includes(s)) return "refunded";
  if (["cancelled", "canceled", "cancelled"].includes(s)) return "cancelled";
  return "unpaid";
};

// bills.payment_method is an enum; an unknown value throws "Data truncated"
// and surfaces as a raw 500. Map to "other" instead of rejecting, matching the
// column default's tolerance.
const normalizePaymentMethod = require("../utils/restaurantPaymentMethod");

// Serialize preview saves and payments for the same restaurant visit.
const lockBillVisit = async (conn, data) => {
  if (!data.tokenId) return;
  const [[visit]] = await conn.query("SELECT status, table_number FROM tokens WHERE id=? FOR UPDATE", [data.tokenId]);
  const [[settled]] = await conn.query(
    "SELECT id FROM bills WHERE token_id=? AND (payment_status='paid' OR posted_to_room=1 OR folio_entry_id IS NOT NULL) LIMIT 1 FOR UPDATE",
    [data.tokenId],
  );
  const table = data.table || data.tableNumber;
  if (!visit || visit.status !== "active" || settled || (table && String(visit.table_number) !== String(table))) {
    throw Object.assign(new Error("Order changed or already settled. Refresh the payment board."), {statusCode: 409});
  }
};

const createRestaurantBill = async (data, transaction) => {
  const conn = transaction || await db.getConnection();
  try {
    if (!transaction) {
      await conn.beginTransaction();
      await lockBillVisit(conn, data);
    }
    const reusableBill = await findReusableOpenBill(conn, data);
    if (reusableBill?.id) {
      await conn.query(
        `
          UPDATE bills
          SET token_id=?,
              waiter_name=?,
              customer_name=?,
              phone=?,
              subtotal=?,
              service_charge=?,
              tax_amount=?,
              total=?,
              discount_amount=?,
              payment_method=?,
              payment_status=?,
              split_no=?,
              split_count=?
          WHERE id=?
        `,
        [
          data.tokenId ? Number(data.tokenId) : null,
          buildResolvedWaiterName(data),
          data.customerName || null,
          data.phone || null,
          Number(data.subtotal || 0),
          Number(data.serviceCharge || 0),
          Number(data.gst || 0),
          Number(data.total || 0),
          Number(data.discountAmount || 0),
          data.paymentMethod ? normalizePaymentMethod(data.paymentMethod) : null,
          mapInvoiceStatusToPaymentStatus(data.paymentStatus || data.invoiceStatus || "unpaid"),
          data.splitNo || null,
          data.splitCount || null,
          reusableBill.id,
        ],
      );

      try {
        await syncLegacyRestaurantBill(conn, reusableBill.id);
      } catch (syncErr) {
        console.error("[restaurantController] Legacy bill sync failed (non-blocking):", syncErr.message);
      }

      if (!transaction) await conn.commit();
      return { insertId: reusableBill.id, bill: null };
    }

    const sql = `
      INSERT INTO bills
      (table_number, token_id, entity_type, waiter_name, customer_name, phone, subtotal, service_charge, tax_amount, total, discount_amount, payment_method, payment_status, split_no, split_count)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `;

    const [result] = await conn.query(sql, [
      data.table || data.tableNumber || "Room Charge",
      data.tokenId ? Number(data.tokenId) : null,
      data.entityType || "Table",
      buildResolvedWaiterName(data),
      data.customerName || null,
      data.phone || null,
      Number(data.subtotal || 0),
      Number(data.serviceCharge || 0),
      Number(data.gst || 0),
      Number(data.total || 0),
      Number(data.discountAmount || 0),
      data.paymentMethod ? normalizePaymentMethod(data.paymentMethod) : null,
      mapInvoiceStatusToPaymentStatus(data.invoiceStatus || "unpaid"),
      data.splitNo || null,
      data.splitCount || null,
    ]);

    try {
      await syncLegacyRestaurantBill(conn, result.insertId);
    } catch (syncErr) {
      console.error("[restaurantController] Legacy bill sync failed (non-blocking):", syncErr.message);
    }

    if (!transaction) await conn.commit();
    return { insertId: result.insertId, bill: null };
  } catch (error) {
    if (!transaction) await conn.rollback();
    throw error;
  } finally {
    if (!transaction) conn.release();
  }
};

const buildResolvedWaiterName = (data) =>
  String(data.waiterName || "").trim() ||
  (String(data.entityType || "Table").toLowerCase() === "room" ? "Room Service" : "Waiter");

const findReusableOpenBill = async (conn, data) => {
  const normalizedStatus = String(data.invoiceStatus || "Saved").toLowerCase();
  const canReuseOpenBill = normalizedStatus !== "paid";
  if (!canReuseOpenBill) return null;

  if (data.tokenId) {
    const [rows] = await conn.query(
      `
        SELECT id
        FROM bills
        WHERE token_id=?
          AND entity_type=?
          AND LOWER(COALESCE(payment_status, 'unpaid')) NOT IN ('paid')
        ORDER BY id DESC
        LIMIT 1
      `,
      [Number(data.tokenId), data.entityType || "Table"],
    );

    return rows[0] || null;
  }

  const [rows] = await conn.query(
    `
      SELECT id
      FROM bills
      WHERE table_number=?
        AND entity_type=?
        AND LOWER(COALESCE(payment_status, 'unpaid')) NOT IN ('paid')
      ORDER BY id DESC
      LIMIT 1
    `,
    [data.table, data.entityType || "Table"],
  );

  return rows[0] || null;
};

const findReusableLegacyBillRow = async (conn, billRow) => {
  // Legacy restaurant_bills table no longer exists in v4
  return null;
};

const scoreLegacyBillCandidate = (billRow, legacyRow) => {
  const billTokenId = Number(billRow?.tokenId || 0);
  const legacyTokenId = Number(legacyRow?.tokenId || 0);
  const sameEntityType = String(legacyRow?.entityType || "").toLowerCase() === String(billRow?.entityType || "").toLowerCase();
  const sameTable = String(legacyRow?.tableNumber || "").toLowerCase() === String(billRow?.tableNumber || "").toLowerCase();
  let score = 0;

  if (billTokenId && legacyTokenId === billTokenId && sameEntityType) score += 100;
  if (sameTable && sameEntityType) score += 40;
  if (Number(legacyRow?.total || 0) === Number(billRow?.total || 0)) score += 10;
  if (Number(legacyRow?.subtotal || 0) === Number(billRow?.subtotal || 0)) score += 6;
  if (String(legacyRow?.customerName || "").toLowerCase() && String(legacyRow?.customerName || "").toLowerCase() === String(billRow?.customerName || "").toLowerCase()) score += 4;
  if (String(legacyRow?.phone || "").toLowerCase() && String(legacyRow?.phone || "").toLowerCase() === String(billRow?.phone || "").toLowerCase()) score += 4;
  if (String(legacyRow?.paymentMethod || "").toLowerCase() && String(legacyRow?.paymentMethod || "").toLowerCase() === String(billRow?.paymentMethod || "").toLowerCase()) score += 2;
  if (String(legacyRow?.invoiceStatus || "").toLowerCase() && String(legacyRow?.invoiceStatus || "").toLowerCase() === String(billRow?.invoiceStatus || "").toLowerCase()) score += 2;

  return score;
};

const pickBestLegacyBillCandidate = (billRow, legacyRows) =>
  [...legacyRows].sort((leftRow, rightRow) => {
    const scoreDiff = scoreLegacyBillCandidate(billRow, rightRow) - scoreLegacyBillCandidate(billRow, leftRow);
    if (scoreDiff !== 0) return scoreDiff;

    const billTime = new Date(billRow?.created_at || 0).getTime();
    const leftDiff = Math.abs(new Date(leftRow?.created_at || 0).getTime() - billTime);
    const rightDiff = Math.abs(new Date(rightRow?.created_at || 0).getTime() - billTime);
    if (leftDiff !== rightDiff) return leftDiff - rightDiff;

    return Number(rightRow?.id || 0) - Number(leftRow?.id || 0);
  })[0] || null;

const syncLegacyRestaurantBill = async () => {
  // V4 no-op: restaurant_bills table removed
};

const processBillPayment = async (data) => {
  const conn = await db.getConnection();
  const paymentsTableName = process.env.PAYMENTS_TABLE_NAME || "payments";

  try {
    await conn.beginTransaction();

    await lockBillVisit(conn, data);
    let billId = Number(data.billId || 0) || null;
    let billRow = null;

    if (!billId) {
      const lookupTokenId = Number(data.tokenId || 0) || null;
      const lookupEntityType = data.entityType || "Table";

      if (lookupTokenId) {
        const [matchedBills] = await conn.query(
          `
            SELECT id
            FROM bills
            WHERE token_id=?
              AND entity_type=?
              AND payment_status IN ('unpaid', 'partial')
            ORDER BY id DESC
            LIMIT 1
          `,
          [lookupTokenId, lookupEntityType],
        );
        if (matchedBills?.[0]?.id) {
          billId = Number(matchedBills[0].id);
        }
      }

      if (!billId && !lookupTokenId) {
        const [matchedBills] = await conn.query(
          `
            SELECT id
            FROM bills
            WHERE table_number=?
              AND entity_type=?
              AND payment_status IN ('unpaid', 'partial')
            ORDER BY id DESC
            LIMIT 1
          `,
          [data.table || data.tableNumber, lookupEntityType],
        );
        if (matchedBills?.[0]?.id) {
          billId = Number(matchedBills[0].id);
        }
      }
    }

    if (billId) {
      const [existingBills] = await conn.query("SELECT * FROM bills WHERE id=? LIMIT 1 FOR UPDATE", [billId]);
      billRow = existingBills[0];

      if (!billRow) {
        const error = new Error("Bill not found");
        error.statusCode = 404;
        throw error;
      }

      const currentStatus = String(billRow.payment_status || "").toLowerCase();
      if ((data.tokenId && Number(billRow.token_id) !== Number(data.tokenId)) || billRow.folio_entry_id || currentStatus === "paid" || currentStatus === "posted to room") {
        const error = new Error("Bill already paid");
        error.statusCode = 409;
        throw error;
      }

      // The status column can lag behind completed payment rows (a bill 53
      // row was deleted after its payments were recorded, so a re-payment
      // against a recreated or re-fetched bill would duplicate). Count the
      // completed payments on this bill and block when one already exists.
      const [completedPayments] = await conn.query(
        `SELECT COUNT(*) AS n FROM ${paymentsTableName} WHERE bill_id = ? AND status = 'completed'`,
        [billId],
      );
      if (Number(completedPayments?.[0]?.n || 0) > 0) {
        const error = new Error("Bill already paid");
        error.statusCode = 409;
        throw error;
      }

      await conn.query(
        `
          UPDATE bills
          SET customer_name=?,
              phone=?,
              subtotal=?,
              service_charge=?,
              tax_amount=?,
              total=?,
              discount_amount=?,
              payment_method=?
          WHERE id=?
        `,
        [
          data.customerName || billRow.customer_name || null,
          data.phone || billRow.phone || null,
          Number(data.subtotal ?? billRow.subtotal ?? 0),
          Number(data.serviceCharge ?? billRow.service_charge ?? 0),
          Number(data.gst ?? billRow.tax_amount ?? 0),
          Number(data.total ?? billRow.total ?? 0),
          Number(data.discountAmount ?? billRow.discount_amount ?? 0),
          normalizePaymentMethod(data.paymentMethod || billRow.payment_method || null),
          billId,
        ],
      );

      await syncLegacyRestaurantBill(conn, billId);

      const [updatedBills] = await conn.query("SELECT * FROM bills WHERE id=? LIMIT 1", [billId]);
      billRow = updatedBills[0];
    } else {
      billId = await createRestaurantBill({
        ...data,
        paymentMethod: data.paymentMethod,
        invoiceStatus: "Paid",
      }, conn).then(r => r.insertId);

      const [createdBills] = await conn.query("SELECT * FROM bills WHERE id=? LIMIT 1", [billId]);
      billRow = createdBills[0];
    }

    const [paymentTables] = await conn.query("SHOW TABLES LIKE ?", [paymentsTableName]);
    if (!Array.isArray(paymentTables) || !paymentTables.length) {
      const error = new Error("Payments module is temporarily unavailable until the payments table is repaired.");
      error.statusCode = 503;
      throw error;
    }

    const [paymentResult] = await conn.query(
      `
        INSERT INTO ${paymentsTableName} (bill_id, amount, payment_method_id, payment_type, status, received_by, created_at)
        VALUES (?, ?, ?, 'payment', 'completed', ?, NOW())
      `,
      [
        Number(billId),
        Number(billRow.total || data.total || 0),
        await resolvePaymentMethodId(data.paymentMethod || billRow.payment_method || "Cash"),
        data.user?.id || billRow.created_by || null,
      ],
    );

    const transactionDate = new Date().toISOString().slice(0, 10);
    const entityLabel =
      String(billRow.entity_type || data.entityType || "Table").toLowerCase() === "room" ? "Room" : "Table";
    const entityRef = billRow.table_number || data.table || "--";
    const description = `Restaurant bill payment - ${entityLabel} ${entityRef} - Bill #${billId}`;

    const [accountResult] = await conn.query(
      `
        INSERT INTO accounts_transactions (date, type, description, amount, payment_mode)
        VALUES (?, 'Income', ?, ?, ?)
      `,
      [transactionDate, description, Number(billRow.total || data.total || 0), data.paymentMethod || "Cash"],
    );

    await conn.query(
      `
        UPDATE bills
        SET payment_status='paid',
            payment_method=?,
            paid_amount=COALESCE(paid_amount,0)+?,
            paid_at=NOW()
        WHERE id=?
      `,
      [normalizePaymentMethod(data.paymentMethod || billRow.payment_method || null), Number(billRow.total || data.total || 0), billId],
    );

    if (billRow.token_id) {
      await conn.query("UPDATE tokens SET status='completed' WHERE id=? AND status='active'", [billRow.token_id]);
      await conn.query("UPDATE orders SET status='completed' WHERE token_id=? AND status='pending'", [billRow.token_id]);
    } else if (billRow.table_number) {
      await conn.query(
        "UPDATE tokens SET status='completed' WHERE table_number=? AND status='active'",
        [billRow.table_number],
      );

      await conn.query(
        "UPDATE orders SET status='completed' WHERE table_number=? AND status='pending'",
        [billRow.table_number],
      );
    }

    await syncLegacyRestaurantBill(conn, billId);

    await conn.commit();

    return {
      billId,
      paymentId: paymentResult.insertId,
      accountTransactionId: accountResult.insertId,
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const failBill = (message, statusCode = 400) => {
  throw Object.assign(new Error(message), { statusCode });
};

const paise = value => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) failBill("Invalid bill amount");
  return Math.round((n + Number.EPSILON) * 100);
};

async function saveRestaurantBill(data, postRoom, split) {
  const count = split ? Number(data.splitCount) : 1;
  if (!Number.isInteger(count) || count < 1 || count > 100) failBill("Invalid split count");
  if (postRoom) await ensureFolioSchema();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const rows = async (sql, args) => (await conn.query(sql, args))[0];
    const tokenId = Number(data.tokenId) || null;
    if (!data.billId && !tokenId) failBill("Generate a bill before saving");
    if (tokenId) {
      const [token] = await rows("SELECT status, table_number FROM tokens WHERE id=? FOR UPDATE", [tokenId]);
      if (token?.status !== "active" || String(token.table_number) !== String(data.table || data.tableNumber))
        failBill("Order changed. Refresh the payment board.", 409);
    }
    const [bill] = await rows(data.billId
      ? "SELECT * FROM bills WHERE id=? FOR UPDATE"
      : "SELECT * FROM bills WHERE token_id=? FOR UPDATE", [data.billId || tokenId]);
    if (data.billId && !bill) failBill("Bill not found", 404);
    if (bill && (bill.payment_status !== "unpaid" || bill.folio_entry_id || Number(bill.paid_amount) > 0 ||
        (tokenId && Number(bill.token_id) !== tokenId))) failBill("Bill already settled or changed", 409);
    const table = bill?.table_number || data.table || data.tableNumber;
    const entity = bill?.entity_type || data.entityType || "Table";
    const subtotal = paise(data.subtotal ?? bill?.subtotal);
    const tax = paise(data.gst ?? bill?.tax_amount ?? 0);
    const fee = paise(data.serviceCharge ?? bill?.service_charge ?? 0);
    const discount = paise(data.discountAmount ?? bill?.discount_amount ?? 0);
    const total = subtotal + tax + fee - discount;
    if (!table || total <= 0 || (data.total != null && Math.abs(paise(data.total) - total) > 1))
      failBill("Check the bill total before saving");
    let billId = bill?.id;
    if (billId) {
      const payments = await rows("SELECT id FROM payments WHERE bill_id=? AND status='completed' LIMIT 1 FOR UPDATE", [billId]);
      if (payments.length) failBill("Bill already has a payment", 409);
      await rows("UPDATE bills SET subtotal=?,tax_amount=?,service_charge=?,discount_amount=?,total=?,split_count=? WHERE id=?",
        [subtotal/100, tax/100, fee/100, discount/100, total/100, split ? count : bill.split_count, billId]);
    } else {
      const created = await rows(
        `INSERT INTO bills (table_number,token_id,entity_type,waiter_name,customer_name,phone,subtotal,tax_amount,service_charge,discount_amount,total,split_count,payment_status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'unpaid')`,
        [table, tokenId, entity, data.waiterName || null, data.customerName || null, data.phone || null,
         subtotal/100, tax/100, fee/100, discount/100, total/100, count]);
      billId = created.insertId;
    }
    if (split) {
      // Only unpaid bills reach here. Re-saving replaces the entire draft.
      await rows("DELETE FROM restaurant_split_bills WHERE bill_id=?", [billId]);
      const share = (amount, i) => (Math.floor(amount/count) + Number(i < amount%count))/100;
      const items = JSON.stringify(data.items || []);
      const parts = Array.from({length: count}, (_, i) => [
        billId, table, entity, "Split " + (i+1), i+1, count, share(subtotal,i), share(tax,i),
        share(total,i), postRoom ? "Charge To Room" : data.paymentMethod || null, items,
      ]);
      await rows(`INSERT INTO restaurant_split_bills
        (bill_id,table_number,entity_type,split_label,split_no,split_count,subtotal,gst,total,payment_method,items_json)
        VALUES ?`, [parts]);
    }
    const result = {billId, total: total/100};
    if (postRoom) {
      const room = String(data.roomNumber || "").trim();
      const matches = await rows(`SELECT b.id,b.booking_code,br.guest_name FROM bookings b
        JOIN booking_rooms br ON br.booking_id=b.id JOIN rooms r ON r.id=br.room_id
        WHERE b.status='checked_in' AND r.room_number=? AND (? IS NULL OR b.id=?) FOR UPDATE`,
        [room, data.bookingId || null, data.bookingId || null]);
      if (matches.length !== 1) failBill("Select a checked-in guest for this room", 409);
      const guest = matches[0];
      const entry = await rows(`INSERT INTO hotel_folio_entries
        (booking_id,entry_date,entry_type,category,description,amount,created_by)
        VALUES (?,CURRENT_DATE,'Extra Charge','Restaurant',?,?,?)`,
        [guest.id, "Restaurant - " + table + " (Bill #" + billId + ")", total/100, data.actorId || null]);
      await require("../utils/stayBalance").refresh(conn, guest.id);
      // The money is collected at hotel settlement. No restaurant cash receipt here.
      await rows(`UPDATE bills SET payment_status='paid',payment_method='credit',paid_at=NOW(),
        room_booking_id=?,room_booking_code=?,folio_entry_id=? WHERE id=?`,
        [guest.id,guest.booking_code,entry.insertId,billId]);
      if (bill?.token_id || tokenId) {
        await rows("UPDATE tokens SET status='completed' WHERE id=? AND status='active'", [bill?.token_id || tokenId]);
        await rows("UPDATE orders SET status='completed' WHERE token_id=? AND status='pending'", [bill?.token_id || tokenId]);
      }
      Object.assign(result, {bookingId:guest.id,bookingCode:guest.booking_code,guestName:guest.guest_name,
        roomNumber:room,folioEntryId:entry.insertId});
    }
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
exports.createBill = async (req, res) => {
  try {
    const actor = getRequestActor(req);
    const table = req.body.table || req.body.tableNumber;
    if (!table) {
      return res.status(400).json({ message: "table or tableNumber is required" });
    }

    const result = await createRestaurantBill({
      table,
      tokenId: req.body.tokenId || null,
      entityType: req.body.entityType || "Table",
      waiterName: isWaiterActor(actor) ? actor.name || req.body.waiterName || null : req.body.waiterName || null,
      customerName: req.body.customerName || "",
      phone: req.body.phone || "",
      subtotal: Number(req.body.subtotal || 0),
      gst: Number(req.body.gst || 0),
      total: Number(req.body.total || 0),
      discountAmount: Number(req.body.discountAmount || req.body.discount || 0),
      serviceCharge: Number(req.body.serviceCharge || 0),
      paymentMethod: req.body.paymentMethod || null,
      invoiceStatus: req.body.invoiceStatus || (req.body.paymentMethod ? "Paid" : "Generated"),
      splitNo: req.body.splitNo || null,
      splitCount: req.body.splitCount || null,
    });

    res.json({
      id: result.insertId || null,
      message: "Bill created",
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: "Failed to create bill", error: err.message });
  }
};

// Bills have no invoice/billed date column, so created_at is the only field a report window can match.
// A bare "from" must span midnight, otherwise 2026-10-01 excludes everything dated earlier that day.
const buildBillDateFilter = (query = {}) => {
  const from = String(query.from || "").slice(0, 10);
  const to = String(query.to || "").slice(0, 10);
  const conditions = [];
  const params = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    conditions.push("b.created_at >= ?");
    params.push(`${from} 00:00:00`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    conditions.push("b.created_at < ?");
    params.push(`${to} 00:00:00`);
  }
  return [conditions.length ? "WHERE " + conditions.join(" AND ") : "", params];
};

const billOverviewFields = `
          COALESCE(NULLIF(b.table_number,''),t.table_number,b.source_table_number) AS tableNumber,
          COALESCE(NULLIF(b.customer_name,''),b.customerName) AS customerName,
          b.entity_type AS entityType, b.waiter_name AS waiterName,
          b.payment_method AS paymentMethod, b.service_charge AS serviceCharge,
          b.discount_amount AS discountAmount, b.split_no AS splitNo, b.split_count AS splitCount,
          t.token_code AS tokenCode`;

exports.getSplitBills = async (req, res) => {
  try {
    const [conditions, params] = buildBillDateFilter(req.query);
    const where = conditions.replace(/WHERE 1 = 1/, "WHERE 1 = 1 AND b.split_count > 1");
    const [rows] = await db.query(
      `
        SELECT
          b.id,
          b.table_number,
          ${billOverviewFields},
          b.token_id AS tokenId,
          b.entity_type,
          b.waiter_name,
          b.customer_name,
          b.phone,
          b.subtotal,
          b.service_charge,
          b.tax_amount AS gst,
          b.total,
          b.discount_amount,
          b.payment_method,
          b.payment_status AS invoiceStatus,
          b.split_no,
          b.split_count,
          b.paid_at,
          b.created_at
        FROM bills b
        LEFT JOIN tokens t ON t.id = b.token_id
        ${where}
        ORDER BY b.created_at DESC
        LIMIT 200
      `,
      params
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to load split bills", error: "Internal server error" });
  }
};

exports.getBills = async (req, res) => {
  try {
    const [conditions, params] = buildBillDateFilter(req.query);
    const [rows] = await db.query(
      `
        SELECT
          b.id,
          b.table_number,
          ${billOverviewFields},
          b.token_id AS tokenId,
          b.entity_type,
          b.waiter_name,
          b.customer_name,
          b.phone,
          b.subtotal,
          b.service_charge,
          b.tax_amount AS gst,
          b.total,
          b.discount_amount,
          b.payment_method,
          b.payment_status AS invoiceStatus,
          b.split_no,
          b.split_count,
          b.paid_at,
          b.created_at
        FROM bills b
        LEFT JOIN tokens t ON t.id = b.token_id
        ${conditions}
        ORDER BY b.created_at DESC
        LIMIT 200
      `,
      params
    );
    const actor = getRequestActor(req);
    let resultRows = rows;
    if (isWaiterActor(actor) && actor.name) {
      resultRows = rows.filter((row) => namesMatch(row.waiter_name, actor.name));
    }
    res.json(resultRows);
  } catch (err) {
    res.status(500).json({ message: "Failed to load bills", error: "Internal server error" });
  }
};

exports.getBillById = async (req, res) => {
  try {
    const [bill] = await db.query(
      `
        SELECT
          b.id,
          b.table_number,
          ${billOverviewFields},
          b.token_id AS tokenId,
          b.entity_type,
          b.waiter_name,
          b.customer_name,
          b.phone,
          b.subtotal,
          b.service_charge,
          b.tax_amount AS gst,
          b.total,
          b.discount_amount,
          b.payment_method,
          b.payment_status AS invoiceStatus,
          b.split_no,
          b.split_count,
          b.paid_at,
          b.created_at
        FROM bills b
        LEFT JOIN tokens t ON t.id = b.token_id
        WHERE b.id = ?
        LIMIT 1
      `,
      [req.params.id],
    );
    res.json(bill || {});
  } catch (err) {
    res.status(500).json({ message: "Failed to load bill", error: err.message });
  }
};

exports.payBill = async (req, res) => {
  try {
    const actor = getRequestActor(req);
    const billId = req.body?.billId || req.params?.id || null;
    const tokenId = Number(req.body?.tokenId || 0) || null;
    const tableNumber = String(req.body?.tableNumber || req.body?.table || "").trim();
    if (!billId && !tokenId && !tableNumber) {
      return res.status(400).json({ message: "billId is required" });
    }

    const result = await processBillPayment({
      ...req.body,
      billId: req.body?.billId || req.params?.id || null,
    });

    // Auto-print restaurant bill receipt after payment
    setImmediate(async () => {
      try {
        const { RestaurantPrintService } = require("../services/RestaurantPrintService");
        const { InvoicePrintService } = require("../services/InvoicePrintService");

        const [billForPrint] = await db.query("SELECT * FROM bills WHERE id = ? LIMIT 1", [result.billId]);
        const [tokenItemsRows] = await db.query(
          "SELECT item_name, qty, rate FROM token_items WHERE token_id = (SELECT token_id FROM bills WHERE id = ?)",
          [result.billId],
        );

        const billItems = tokenItemsRows.length > 0
          ? tokenItemsRows.map((r) => ({ name: r.item_name, qty: Number(r.qty || 1), rate: Number(r.rate || 0) }))
          : (req.body.items || []);

        const printPayload = {
          ...result,
          invoiceNo: String(result.billId || ""),
          items: billItems,
          subtotal: Number(billForPrint?.subtotal || req.body.subtotal || 0),
          gst: Number(billForPrint?.gst || req.body.gst || 0),
          serviceCharge: Number(billForPrint?.serviceCharge || req.body.serviceCharge || 0),
          discount: Number(billForPrint?.discountAmount || billForPrint?.discount || req.body.discountAmount || 0),
          discountAmount: Number(billForPrint?.discountAmount || billForPrint?.discount || req.body.discountAmount || 0),
          customerName: req.body.customerName || req.body.customer_name || billForPrint?.customerName || "Walk-in Customer",
          phone: req.body.phone || req.body.customer_phone || billForPrint?.phone || "",
          tableNumber: req.body.tableNumber || req.body.table || billForPrint?.tableNumber || "",
          roomNumber: req.body.roomNumber || req.body.room || "",
          paymentMethod: req.body.paymentMethod || req.body.payment_method || billForPrint?.paymentMethod || "Cash",
          printedBy: actor.name || actor.email || "System",
          waiter: billForPrint?.waiter_name || req.body.waiterName || "",
        };

        // Print thermal POS receipt (itemized with SGST/CGST)
        await RestaurantPrintService.immediatePrintRestaurantBill(printPayload);

        // Also print A4 copy
        await InvoicePrintService.immediatePrintInvoice("restaurant_bill_a4", {
          ...result,
          ...printPayload,
          customerName: printPayload.customerName,
          tableNumber: printPayload.tableNumber,
          roomNumber: printPayload.roomNumber,
          paymentMode: printPayload.paymentMethod,
          printedBy: printPayload.printedBy,
        });
      } catch (err) {
        console.error("[auto-print] restaurant bill print failed:", err.message);
      }
    });

    res.json({
      message: "Bill payment successful",
      ...result,
    });
  } catch (error) {
    res.status(Number(error.statusCode || 500)).json({
      message: error.message || "Bill payment failed",
    });
  }
};

exports.chargeBillToRoom = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot charge bill to room" });
  }

  const billId = req.body?.billId || req.params?.id || null;
  const roomNumber = String(req.body?.roomNumber || "").trim();
  const bookingId = Number(req.body?.bookingId || 0) || null;

  if (!billId && !roomNumber) {
    return res.status(400).json({ message: "billId or roomNumber is required" });
  }

  if (billId && !roomNumber && !bookingId) {
    return res.status(400).json({ message: "roomNumber or bookingId is required to charge bill to room" });
  }

  try {
    const split = req.path.includes("split-bills");
    if (split && !req.body.batch) return res.status(400).json({message:"Submit the complete bill together"});
    const result = await saveRestaurantBill({...req.body, billId, actorId:req.user?.id}, true, split);

    res.json({
      message: "Bill posted to room successfully",
      ...result,
    });
  } catch (error) {
    console.error("[chargeBillToRoom] ERROR:", error?.message, error?.sqlMessage);
    res.status(Number(error.statusCode || 500)).json({
      message: error.message || "Unable to post bill to room",
    });
  }
};

/* ================= ITEM ACTION / SPLIT / METRICS ================= */

exports.addItemActionRequest = async (req, res) => {
  const actor = getRequestActor(req);
  const { tokenItemId, tableNumber, actionType, reason, requestedBy } = req.body || {};
  if (!tokenItemId || !tableNumber || !actionType || !reason) {
    return res.status(400).json({ message: "Missing action request fields" });
  }

  try {
    const [result] = await db.query(
      `
        INSERT INTO restaurant_item_action_requests
        (token_item_id, table_number, action_type, reason, requested_by, status)
        VALUES (?, ?, ?, ?, ?, 'Pending')
      `,
      [
        tokenItemId,
        tableNumber,
        actionType,
        reason,
        isWaiterActor(actor) ? actor.name || requestedBy : requestedBy,
      ],
    );
    res.json({ message: "Item action request created", id: result.insertId });
  } catch (err) {
    res.status(500).json({ message: "Failed to create action request", error: err.message });
  }
};

exports.getItemActionRequests = async (req, res) => {
  try {
    const [rows] = await db.query(
      `
        SELECT *
        FROM restaurant_item_action_requests
        ORDER BY created_at DESC, id DESC
      `
    );
    const actor = getRequestActor(req);
    let resultRows = rows;
    if (isWaiterActor(actor) && actor.name) {
      resultRows = rows.filter((row) => namesMatch(row.requested_by, actor.name));
    }
    res.json(resultRows);
  } catch (err) {
    res.status(500).json({ message: "Failed to load item action requests", error: err.message });
  }
};

exports.reviewItemActionRequest = async (req, res) => {
  const actor = getRequestActor(req);
  if (isWaiterActor(actor)) {
    return res.status(403).json({ message: "Waiter cannot review action requests" });
  }

  const { id } = req.params;
  const { status, managerNote, approvedBy } = req.body || {};
  if (!status) {
    return res.status(400).json({ message: "Status is required" });
  }

  try {
    await db.query(
      `
        UPDATE restaurant_item_action_requests
        SET status=?, manager_note=?, approved_by=?
        WHERE id=?
      `,
      [status, managerNote || null, approvedBy || null, id],
    );
    res.json({ message: "Item action request updated" });
  } catch (err) {
    res.status(500).json({ message: "Failed to update action request", error: err.message });
  }
};

exports.createSplitBill = async (req, res) => {
  if (req.body.batch) {
    try {
      if (req.body.paymentMethod === "Charge To Room") failBill("Select a room to charge");
      return res.status(201).json(await saveRestaurantBill(req.body, false, true));
    } catch (err) {
      return res.status(err.statusCode || 500).json({message: err.statusCode ? err.message : "Split save failed"});
    }
  }
  const traceId = `csb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  console.log(`[createSplitBill ${traceId}] request body keys:`, Object.keys(req.body || {}));
  console.log(`[createSplitBill ${traceId}] tableNumber:`, req.body?.tableNumber, "splitLabel:", req.body?.splitLabel, "splitNo:", req.body?.splitNo, "splitCount:", req.body?.splitCount);

  const {
    tableNumber,
    entityType,
    splitLabel,
    splitNo,
    splitCount,
    subtotal,
    gst,
    total,
    paymentMethod,
    items,
    billId,
  } = req.body || {};

  if (!tableNumber || !splitLabel || !splitNo || !splitCount) {
    return res.status(400).json({ message: "Missing split bill fields" });
  }

  // M-F09 (HAG-30): client-supplied split totals were unchecked JS floats, so a
  // 3-way split could store 999.99 against a 1000.00 parent, and a client
  // could store a negative total. Recompute total = subtotal + gst on the
  // server (2dp) and reject negative amounts.
  const round2Local = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const subNum = round2Local(subtotal);
  const gstNum = round2Local(gst);
  if (subNum < 0 || gstNum < 0) {
    return res.status(400).json({ message: "Split bill subtotal and gst cannot be negative" });
  }
  const serverTotal = round2Local(subNum + gstNum);

  console.log(`[createSplitBill ${traceId}] inserting split bill`);
  const startTime = Date.now();

  try {
    const [result] = await db.query(
      `
        INSERT INTO restaurant_split_bills
        (bill_id, table_number, entity_type, split_label, split_no, split_count, subtotal, gst, total, payment_method, items_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        billId || null,
        tableNumber,
        entityType || "Table",
        splitLabel,
        splitNo,
        splitCount,
        subNum,
        gstNum,
        serverTotal,
        paymentMethod || null,
        JSON.stringify(items || []),
      ],
    );
    const elapsed = Date.now() - startTime;
    console.log(`[createSplitBill ${traceId}] success after ${elapsed}ms, insertId:`, result?.insertId);
    res.json({ message: "Split bill saved", id: result.insertId });
  } catch (err) {
    const elapsed = Date.now() - startTime;
    console.error(`[createSplitBill ${traceId}] ERROR after ${elapsed}ms:`, err.message);
    res.status(500).json({ message: "Failed to create split bill", error: err.message });
  }
};

exports.getWaiterPerformance = async (req, res) => {
  try {
    const [rows] = await db.query(
      `
        SELECT
          COALESCE(NULLIF(TRIM(waiter_name), ''), 'Waiter') AS waiterName,
          COUNT(*) AS billsHandled,
          COALESCE(SUM(total), 0) AS salesTotal,
          COALESCE(AVG(total), 0) AS avgBillValue
        FROM bills
        GROUP BY COALESCE(NULLIF(TRIM(waiter_name), ''), 'Waiter')
        ORDER BY salesTotal DESC, billsHandled DESC
      `
    );
    const actor = getRequestActor(req);
    let resultRows = rows;
    if (isWaiterActor(actor) && actor.name) {
      resultRows = rows.filter((row) => namesMatch(row.waiterName, actor.name));
    }
    res.json(resultRows);
  } catch {
    res.json([]);
  }
};

const db = require("../config/db");
const PaymentsModel = require("../models/PaymentsModel");
const { createHash } = require("node:crypto");

exports.createPayment = async (req, res) => {
  const {table, total, method, idempotencyKey, idempotency_key} = req.body || {};
  const ref = String(table ?? "").trim();
  const key = String(idempotencyKey ?? idempotency_key ?? "").trim();
  const amount = Number(total);
  const bookingId = /^[0-9]+$/.test(ref) ? Number(ref) : null;
  const scalar = value => typeof value === "string" || typeof value === "number";
  if (!scalar(table) || !scalar(method) || !scalar(total) ||
      !/^\d+(?:\.\d{1,2})?$/.test(String(total).trim()) ||
      !ref || ref.length > 100 || /^idem:/i.test(ref) || !method || key.length > 95 ||
      !Number.isFinite(amount) || amount <= 0 || amount >= 1e10 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.0001 ||
      (bookingId !== null && (!Number.isSafeInteger(bookingId) || bookingId < 1))) {
    return res.status(400).json({message:"Invalid payment reference, method, amount or retry key"});
  }

  // Serialize lookup and insert on the same MySQL session, including across app workers.
  const scope = key ? ["key",key] : ["legacy",bookingId ?? ref,amount];
  const lock = createHash("sha256").update(JSON.stringify(scope).toLowerCase()).digest("hex");
  let conn, held = false;
  try {
    await PaymentsModel.ensureSchema();
    conn = await db.getConnection();
    const [[selected]] = await conn.query(
      "SELECT id FROM payment_methods WHERE is_active=1 AND " +
      (/^[0-9]+$/.test(String(method)) ? "id=?" : "name=?") + " LIMIT 1",
      [String(method).trim()]
    );
    if (!selected) return res.status(400).json({message:"Unknown or inactive payment method"});
    const [[row]] = await conn.query("SELECT GET_LOCK(?, 5) AS acquired",[lock]);
    held = row.acquired === 1;
    if (!held) return res.status(409).json({message:"Payment is processing. Retry with the same key."});

    const [[previous]] = key
      ? await conn.query(
        "SELECT id,booking_id,amount,payment_method_id,transaction_details FROM payments WHERE reference_no=? AND payment_type='payment' AND status='completed' LIMIT 1",
        ["idem:"+key])
      : await conn.query(
        "SELECT id FROM payments WHERE " + (bookingId ? "booking_id" : "reference_no") +
        "=? AND amount=? AND payment_type='payment' AND status='completed' AND created_at > NOW()-INTERVAL 5 MINUTE LIMIT 1",
        [bookingId ?? ref, amount]);
    const details = key && !bookingId ? JSON.stringify({table:ref}) : null;
    if (previous) {
      if (key && (Number(previous.amount)!==amount || Number(previous.payment_method_id)!==Number(selected.id) ||
          Number(previous.booking_id)!==Number(bookingId) || (previous.transaction_details && previous.transaction_details!==details))) {
        return res.status(409).json({message:"Payment key already used for a different payment"});
      }
      return res.json({message:"Payment already captured",existing:true,id:previous.id});
    }
    const [result] = await conn.query(
      "INSERT INTO payments (booking_id,amount,payment_method_id,payment_type,reference_no,transaction_details,status,created_at,updated_at) VALUES (?,?,?,'payment',?,?,'completed',NOW(),NOW())",
      [bookingId,amount,selected.id,key ? "idem:"+key : bookingId ? null : ref,details]
    );
    return res.json({message:"Payment successful",id:result.insertId});
  } catch (err) {
    console.error("Payment capture failed",err.code);
    return res.status(500).json({message:"Payment failed"});
  } finally {
    if (held) {
      try { await conn.query("SELECT RELEASE_LOCK(?)",[lock]); }
      catch { conn.destroy(); conn = null; }
    }
    conn?.release();
  }
};

exports.getPayments = async (req, res) => {
  try {
    const rows = await PaymentsModel.findAll();
    res.json(rows);
  } catch (err) {
    res.status(500).json(err);
  }
};

exports.getMethods = async (_req, res) => {
  const [methods] = await db.query("SELECT id,name FROM payment_methods WHERE is_active=1 ORDER BY name");
  res.json(methods);
};

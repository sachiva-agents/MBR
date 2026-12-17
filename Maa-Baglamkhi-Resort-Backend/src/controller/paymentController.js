const db = require("../config/db");
const PaymentsModel = require("../models/PaymentsModel");


exports.createPayment = async (req, res) => {
  const { table, total, method } = req.body || {};

  if (!table || total === undefined || total === null || !method) {
    return res.status(400).json({ message: "table, total, and method are required" });
  }

  // (HAG-18) `table` doubles as the payment reference. Numeric references are
  // booking ids and bind to payments.booking_id (an INT column); free-text
  // table references (e.g. a front-desk "T12") have no booking row, so route
  // them to the payments.reference_no VARCHAR column instead. Previously a
  // non-numeric `table` hit booking_id and 500'd with "Incorrect integer value".
  // Additive: a numeric `table` still lands in booking_id exactly as before.
  const trimmed = String(table).trim();
  const isNumericRef = /^\d+$/.test(trimmed);
  const bookingId = isNumericRef ? Number(trimmed) : null;
  const referenceNo = isNumericRef ? null : trimmed;

  try {
    if (!trimmed || !Number.isFinite(Number(total)) || Number(total)<=0) {
      return res.status(400).json({message:"Valid payment reference and positive total required"});
    }
    const [[selected]] = await db.query(
      "SELECT id FROM payment_methods WHERE is_active=1 AND " +
      (/^[0-9]+$/.test(String(method)) ? "id=?" : "name=?") + " LIMIT 1",
      [String(method).trim()]
    );
    if(!selected) return res.status(400).json({message:"Unknown or inactive payment method"});
    await PaymentsModel.ensureSchema?.();

    // M-F07/M-F10 (HAG-30): network retries re-POST the same capture and each
    // one used to insert a fresh completed row (phantom income). A
    // client-supplied idempotency key short-circuits; otherwise an
    // identical (reference, amount) post inside a 5-minute window is a
    // presumed retry and no-ops, returning the existing row.
    const idempotencyKey = req.body?.idempotencyKey ?? req.body?.idempotency_key ?? null;
    if (idempotencyKey) {
      const matched = await db.query(
        `SELECT id FROM payments
           WHERE reference_no = ? AND status = 'completed'
             AND created_at > (NOW() - INTERVAL 5 MINUTE)
           ORDER BY id DESC LIMIT 1`,
        [`idem:${idempotencyKey}`],
      );
      if (matched[0]?.length) {
        return res.json({
          message: "Duplicate payment ignored (idempotency match)",
          existing: true,
          id: matched[0][0].id,
        });
      }
    }

    const dedupWindow = /^\d+$/.test(trimmed) ? "booking_id = ?" : "reference_no = ?";
    const dedupRef = isNumericRef ? Number(trimmed) : trimmed;
    const dup = await db.query(
      `SELECT id FROM payments
         WHERE ${dedupWindow} AND amount = ? AND status = 'completed'
           AND created_at > (NOW() - INTERVAL 5 MINUTE)
         ORDER BY id DESC LIMIT 1`,
      [dedupRef, Number(total)],
    );
    if (!idempotencyKey && dup[0]?.length) {
      return res.json({
        message: "Duplicate payment ignored (identical payment within 5 minutes)",
        existing: true,
        id: dup[0][0].id,
      });
    }

    const [result] = await db.query(
      `INSERT INTO payments (booking_id, amount, payment_method_id, payment_type, reference_no, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'completed', NOW(), NOW())`,
      [
        bookingId,
        Number(total),
        selected.id,
        "payment",
        idempotencyKey ? `idem:${idempotencyKey}` : referenceNo,
      ]
    );

    res.json({
      message: "Payment successful",
      id: result.insertId,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Payment failed",
    });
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

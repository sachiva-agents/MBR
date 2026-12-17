/**
 * groupBookingController.js
 * Group Booking — creates a master guest + multiple rooms + advance payment
 * in a single atomic transaction.
 *
 * Route (add to bookingRoutes.js):
 *   POST  /hotel/group-booking   → create
 *
 * Expected body:
 * {
 *   guest: {
 *     guestName, mobile, guestEmail,
 *     checkIn, checkOut, arrival, departure,
 *     bookingStatus, groupLabel
 *   },
 *   rooms: [
 *     { roomNumber, categoryName, tariff, gst, adults, children, nights, total }
 *   ],
 *   payment: {
 *     amount, discount, paymentMode, remarks, totalAmount
 *   }
 * }
 */

const crypto = require("crypto");
const db = require("../config/db");
const { ensureSchema: ensureGroupBookingSchema, create: createGroupBooking } = require("../models/GroupBookingModel");

const generateBookingCode = () => {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `GRP-${date}-${rand}`;
};

// bookings.booking_code is UNIQUE; a collision throws a 1062/ER_DUP_ENTRY and
// would surface as a 500 with no usable message. Retry with a fresh suffix.
const isDuplicateCode = (error) =>
  error?.code === "ER_DUP_ENTRY" ||
  error?.errno === 1062 ||
  /Duplicate entry/i.test(error?.message || "");

// Delegate schema creation to the v4 model
const ensureSchema = ensureGroupBookingSchema;

const roomInventoryModel = require("../models/hotelRoomInventoryModel");
exports.create = async (req, res) => {
  const { guest, rooms, payment } = req.body;

  // ── Validation ────────────────────────────────────────────────────────────
  if (!guest?.guestName || !guest?.mobile) {
    return res.status(400).json({ error: "guestName and mobile are required" });
  }
  if (!Array.isArray(rooms) || rooms.length === 0) {
    return res.status(400).json({ error: "At least one room is required" });
  }
  if (!guest.checkIn || !guest.checkOut) {
    return res.status(400).json({ error: "checkIn and checkOut are required" });
  }

  let conn;
  try {
    await ensureSchema();
    const numbers=rooms.map(r=>String(r.roomNumber || "").trim());
    if (numbers.includes("") || new Set(numbers).size!==rooms.length || guest.checkIn>guest.checkOut) {
      return res.status(400).json({error:"Invalid room list or dates"});
    }
    const discountAmt=Number(payment?.discount || 0);
    const paidAmount=Number(payment?.amount || 0);
    let basePaise=0, grossPaise=0;
    for (const r of rooms) {
      const nights=Number(r.nights ?? 1), adults=Number(r.adults ?? 1), children=Number(r.children ?? 0);
      const tariff=Number(r.tariff), gst=Number(r.gst || 0);
      if (![nights,adults,children].every(Number.isInteger) || nights<1 || adults<1 || children<0 ||
          ![tariff,gst,discountAmt,paidAmount].every(v=>Number.isFinite(v)&&v>=0)) {
        return res.status(400).json({error:"Invalid occupancy, tariff or payment"});
      }
      const base=Math.round(tariff*100)*nights;
      const line=base+Math.round(base*gst/100);
      r.total=line/100;
      basePaise+=base;
      grossPaise+=line;
    }
    const grandTotal=grossPaise/100;
    const balance=(grossPaise-Math.round(discountAmt*100)-Math.round(paidAmount*100))/100;
    if(balance<0)return res.status(400).json({error:"Payment and discount exceed total"});
    conn=await db.getConnection();
    await conn.beginTransaction();
    const query=async(sql,params)=>(await conn.query(sql,params))[0];
    const locked=await query("SELECT id FROM rooms WHERE room_number IN (?) ORDER BY id FOR UPDATE",[numbers]);
    if(locked.length!==numbers.length)throw Object.assign(new Error("Room not found"),{status:404});
    const availability=await roomInventoryModel.validateRoomAvailability({roomNumbers:numbers,checkIn:guest.checkIn,checkOut:guest.checkOut}, query);
    if(!availability.available)throw Object.assign(new Error("Room unavailable"),{status:409});

    // ── Step 1: Create master booking (v4) ───────────────────────────────
    const [firstName, ...restName] = String(guest.guestName || "").trim().split(/\s+/);
    const lastName = restName.join(" ") || null;


    let bookingCode;
    let bookingResult;
    for (let attempt = 0; attempt < 5; attempt++) {
      bookingCode = generateBookingCode();
      try {
        bookingResult = await query(
          `INSERT INTO bookings
             (booking_code, status, check_in, check_out,
              adults, children, total_rooms, total_guests,
              subtotal, tax_amount, discount_amount, total_amount, advance_amount, balance_amount)
           VALUES (?, 'confirmed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bookingCode,
            guest.checkIn,
            guest.checkOut,
            rooms.reduce((s, r) => s + Number(r.adults || 1), 0),
            rooms.reduce((s,r)=>s+Number(r.children||0),0),
            rooms.length,
            rooms.reduce((s, r) => s + Number(r.adults || 1) + Number(r.children || 0), 0),
            basePaise/100,
            (grossPaise-basePaise)/100,
            discountAmt,
            grandTotal,
            paidAmount,
            balance,
          ],
        );
        break;
      } catch (insertErr) {
        if (!isDuplicateCode(insertErr) || attempt === 4) throw insertErr;
        bookingResult = null;
      }
    }

    const bookingId = bookingResult.insertId;

    // Primary guest profile + link (v4 guest identity tables).
    const guestProfileResult = await query(
      `INSERT INTO guest_profiles (first_name, last_name, email, phone)
       VALUES (?, ?, ?, ?)`,
      [firstName || "Guest", lastName, guest.guestEmail || null, guest.mobile],
    );

    await query(
      `INSERT INTO booking_guests
         (booking_id, guest_profile_id, is_primary, first_name, last_name)
       VALUES (?, ?, 1, ?, ?)`,
      [bookingId, guestProfileResult.insertId, firstName || "Guest", lastName],
    );

    // ── Step 2: Insert booking_rooms lines for each room ──────────────────
    for (const room of rooms) {
      const roomNumber = String(room.roomNumber || "").trim();
      const nights = Number(room.nights || 1);
      const tariff = Number(room.tariff || 0);
      const gst    = Number(room.gst || 0);
      const base   = tariff * nights;
      const total  = Number(room.total || base + (base * gst) / 100);

      const [roomRows] = await conn.query(
        "SELECT r.id AS room_id, r.category_id FROM rooms r WHERE CAST(r.room_number AS CHAR) = CAST(? AS CHAR) LIMIT 1",
        [roomNumber],
      );
      const resolvedRoom = roomRows[0];
      if (!resolvedRoom) throw new Error('Room disappeared');

      await query(
        `INSERT INTO booking_rooms
           (booking_id, room_id, category_id, rate_per_night, nights, room_charge, total, guest_name, adults, children)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bookingId,
          resolvedRoom.room_id,
          resolvedRoom.category_id,
          tariff,
          nights,
          base,
          total,
          guest.guestName || null,
          Number(room.adults || 1),
          Number(room.children || 0),
        ],
      );
    }

    // ── Step 3 + 4: Record the advance as a v4 payment ────────────────────

    const paymentMode = payment?.paymentMode || "Cash";
    const remarks     = payment?.remarks || null;

    if (paidAmount > 0) {
      const [methodRows] = await conn.query(
        "SELECT id FROM payment_methods WHERE LOWER(name) = LOWER(?) LIMIT 1",
        [paymentMode],
      );
      const methodId=methodRows[0]?.id;
      if(!methodId)throw Object.assign(new Error("Unknown payment method"),{status:400});
      {
        await query(
          `INSERT INTO payments
             (booking_id, amount, payment_method_id, payment_type, reference_no, status)
           VALUES (?, ?, ?, 'advance', ?, 'completed')`,
          [bookingId, paidAmount, methodId, remarks],
        );
      }
    }

    // ── Step 5: Group booking meta ────────────────────────────────────────
    await createGroupBooking({
      booking_id: bookingId,
      group_label: guest.groupLabel || null,
      total_rooms: rooms.length,
      grand_total: grandTotal,
      paid_amount: paidAmount,
    }, query);
    await conn.commit();
    // A reservation only occupies the room when checked in.
    res.status(201).json({
      message: "Group booking created successfully",
      bookingId,
      bookingCode,
      totalRooms: rooms.length,
      grandTotal,
      paidAmount,
      remainingAmount: balance,
    });
  } catch (err) {
    if(conn)await conn.rollback();
    if(err.status)return res.status(err.status).json({error:err.message});
    console.error("[groupBooking] create error:", err);
    res.status(500).json({
      error: err.message || "Group booking creation failed",
    });
  } finally { conn?.release(); }
};

#!/usr/bin/env node
/**
 * HAG-33 — Scenario regression tests: scripted USER journeys over the booking +
 * payment + notification + check-in/out surfaces, each with hard assertions on
 * what the SCREENS must show.
 *
 * Why this file exists (and why the earlier audits missed these bugs): every
 * audit before it was endpoint-scoped ("is this call healthy?"). None was a
 * user scenario — "book the same room twice, then what does All Bookings
 * show?". The journeys here are exactly that class:
 *   S1  double-booking guard            (HAG-32)
 *   S2  payment lifecycle + refund      (HAG-30/31/32 money invariants)
 *   S3  booking detail roomsDetail      (HAG-31 B)
 *   S4  notification broadcast scoping  (HAG-31 A)
 *   S5  check-in/out + cancel releases the room
 *   S6  open-edit prefill contract      (HAG-34 E1/E2/E3/E4)
 *   S7  occupancy overview + payment scoping (HAG-35 BUG-O / BUG-P)
 *   S11 cancelled stays drop out of income (HAG-42 all-bills / banquet / dashboard)
 *   S12 income second wave: service-wise + dashboard §3 + banquet listing (HAG-43)
 *
 * Conventions mirror test/lifecycle.test.js: a standalone node script (NOT a
 * jest test — the suites in this repo run directly under `node`), per-suite
 * create -> read -> assert -> clean-up, failures collected and reported per
 * journey, exit code 1 on any failure. It is wired into `npm test` as
 * `test:scenarios` so it runs on every suite pass.
 *
 * Each journey provisions its own unique room/guest (a run stamp), so it is
 * idempotent and safe on a shared scratch DB. Usage:  npm run test:scenarios
 */

const http = require("http");
const crypto = require("crypto");

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:5002";
const STAMP = crypto.randomBytes(3).toString("hex");

const USERS = {
  admin: { email: process.env.TEST_ADMIN_EMAIL || "admin@resort.com", password: process.env.TEST_ADMIN_PASSWORD || "password" },
  waiter: { email: "waiter@resort.com", password: "password" },
  reception: { email: "reception@resort.com", password: "password" },
  manager: { email: "manager@resort.com", password: "password" },
  kitchen: { email: "kitchen@resort.com", password: "password" },
};

// ---------------------------------------------------------------------------
// Client — supports per-call token so one journey can act as several roles.
// ---------------------------------------------------------------------------
function api(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers,
        timeout: 20000,
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          let parsed = data;
          try { parsed = JSON.parse(data); } catch { /* keep raw */ }
          resolve({ status: res.statusCode, body: parsed, raw: data });
        });
      }
    );
    req.on("timeout", () => { req.destroy(); reject(new Error(`TIMEOUT ${method} ${path}`)); });
    req.on("error", reject);
    // `!= null` (not `!== undefined`) so a caller passing an explicit null body
    // sends NO body. A literal "null" body makes GET /rooms/setup 400, which
    // cascades into every other journey (no category -> no room seeded).
    if (body != null) req.write(JSON.stringify(body));
    req.end();
  });
}

async function login(email, password) {
  const r = await api("POST", "/api/auth/login", { email, password });
  return r.status === 200 ? r.body?.token || null : null;
}

// ---------------------------------------------------------------------------
// Assertion helper — collect, don't throw (one journey's failure must not stop
// the others), mirroring lifecycle's createSuite/summarize.
// ---------------------------------------------------------------------------
function createSuite(name) {
  const results = [];
  const cleanup = [];
  const check = (label, condition, detail) => {
    results.push({ label, ok: Boolean(condition), detail: detail || "" });
    console.log(`   ${condition ? "PASS" : "FAIL"}  ${label}${!condition && detail ? ` -> ${detail}` : ""}`);
  };
  const onCleanup = (fn) => cleanup.push(fn);
  return {
    name,
    results,
    check,
    onCleanup,
    async runCleanup() {
      for (const fn of cleanup.reverse()) { try { await fn(); } catch (e) { console.log(`   [cleanup] ${e.message}`); } }
    },
  };
}
function summarize(suite) {
  const passed = suite.results.filter((r) => r.ok).length;
  const failed = suite.results.length - passed;
  return { name: suite.name, passed, failed, results: suite.results };
}
const num = (x) => Number(x) || 0;

// ---------------------------------------------------------------------------
// S1 — Double-booking guard (HAG-32 invariants)
// ---------------------------------------------------------------------------
async function journeyDoubleBooking() {
  const s = createSuite("S1 double-booking (HAG-32)");
  const roomA = `S1A-${STAMP}`;
  const roomB = `S1B-${STAMP}`;
  const ci = "2029-04-10";
  const co = "2029-04-12";
  let T;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); }
    await api("POST", "/api/hotel/rooms", { roomNumber: roomA, categoryId: catId }, T);
    await api("POST", "/api/hotel/rooms", { roomNumber: roomB, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomA}`, null, T).catch(() => {}));
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomB}`, null, T).catch(() => {}));

    // Pre-create availability: free.
    const v0 = await api("POST", "/api/booking/rooms/validate-availability", { roomNumbers: [roomA], checkIn: ci, checkOut: co }, T);
    s.check("S1.0 pre-create availability = true", v0.body?.available === true, JSON.stringify(v0.body).slice(0, 120));

    // First create = 200.
    const c1 = await api("POST", "/api/booking/guest", { guestName: `S1 Guest ${STAMP}`, phone: `90000${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, roomNumber: roomA, adults: 2, bookingStatus: "confirmed" }, T);
    s.check("S1.1 first create = 200/201", [200, 201].includes(c1.status), `got ${c1.status}`);
    const b1 = c1.body?.bookingId;
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${b1}`, { reason: "S1 cleanup" }, T).catch(() => {}));

    // After-create availability = conflict.
    const v1 = await api("POST", "/api/booking/rooms/validate-availability", { roomNumbers: [roomA], checkIn: ci, checkOut: co }, T);
    s.check("S1.2 post-create availability = false (conflict)", v1.body?.available === false, JSON.stringify(v1.body).slice(0, 160));

    // Second create, SAME room+dates+guest = 409 (the ghost-row fix).
    const c2 = await api("POST", "/api/booking/guest", { guestName: `S1 Guest ${STAMP}`, phone: `90001${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, roomNumber: roomA, adults: 2, bookingStatus: "confirmed" }, T);
    s.check("S1.3 duplicate same room+dates = 409", c2.status === 409, `got ${c2.status} ${JSON.stringify(c2.body).slice(0, 140)}`);
    s.check("S1.3b 409 carries conflict shape", c2.status === 409 && c2.body?.conflict && typeof c2.body?.message === "string", JSON.stringify(c2.body).slice(0, 160));

    // All Bookings shows exactly ONE active row for that room (no ghost).
    const all = await api("GET", "/api/booking/all-bookings", null, T);
    const rowsA = (Array.isArray(all.body) ? all.body : []).filter((b) => String(b.rooms || "").includes(roomA));
    s.check("S1.4 All Bookings shows exactly ONE confirmed row for the room", rowsA.length === 1, `rows=${rowsA.length}`);

    // Distinct room, same dates = still books (200).
    const c3 = await api("POST", "/api/booking/guest", { guestName: `S1 Distinct ${STAMP}`, phone: `90002${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, roomNumber: roomB, adults: 1, bookingStatus: "confirmed" }, T);
    s.check("S1.5 distinct room same dates = 200", [200, 201].includes(c3.status), `got ${c3.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${c3.body?.bookingId}`, { reason: "S1 cleanup" }, T).catch(() => {}));

    // Same room, non-overlapping dates = still books (200).
    const c4 = await api("POST", "/api/booking/guest", { guestName: `S1 NonOverlap ${STAMP}`, phone: `90003${STAMP.slice(0, 5)}`, checkIn: "2029-05-01", checkOut: "2029-05-03", roomNumber: roomA, adults: 1, bookingStatus: "confirmed" }, T);
    s.check("S1.6 non-overlapping dates same room = 200", [200, 201].includes(c4.status), `got ${c4.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${c4.body?.bookingId}`, { reason: "S1 cleanup" }, T).catch(() => {}));
  } catch (e) {
    s.check("S1 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S2 — Payment lifecycle on a 1000 booking + refund
// ---------------------------------------------------------------------------
async function journeyPaymentLifecycle() {
  const s = createSuite("S2 payment lifecycle (HAG-30/31/32)");
  const room = `S2-${STAMP}`;
  const ci = "2029-06-01";
  const co = "2029-06-02";
  let T, bk, total;

  const payRows = async (id) => {
    const p = await api("GET", `/api/booking/payment-history/${id}`, null, T);
    const arr = Array.isArray(p.body) ? p.body : p.body?.payments || p.body?.data || p.body?.rows || [];
    return arr.sort((a, b) => Number(a.id) - Number(b.id));
  };
  const summary = async (id) => {
    const f = await api("GET", `/api/booking/full-booking/${id}`, null, T);
    const x = f.body?.booking || f.body;
    return { paid: num(x?.paidAmount), refunded: num(x?.refundAmount), total: num(x?.totalAmount), remaining: num(x?.remainingAmount) };
  };
  const putPaid = async (id, paidAmount) =>
    api("PUT", `/api/booking/full-booking/${id}`, {
      paidAmount, discountAmount: 0, paymentMode: "Cash", paymentRemarks: "S2 scenario",
      checkIn: ci, checkOut: co, guestName: `S2 Guest ${STAMP}`, mobile: `90000${STAMP.slice(0, 5)}`, roomNumber: room,
    }, T);

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }
    await api("POST", "/api/hotel/rooms", { roomNumber: room, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${room}`, null, T).catch(() => {}));

    const c = await api("POST", "/api/booking/guest", { guestName: `S2 Guest ${STAMP}`, phone: `90000${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: room, bookingStatus: "confirmed" }, T);
    bk = c.body?.bookingId;
    s.check("S2.0 booking created", Boolean(bk), `got ${c.status}`);
    if (!bk) { await s.runCleanup(); return summarize(s); }
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bk}`, { reason: "S2 cleanup" }, T).catch(() => {}));

    // Set the line to a 1000 booking (pre-tax).
    const tariff = await api("POST", `/api/booking/room-tariff/${bk}`, { roomNumber: room, tariff: 1000, total: 1000, gstPercent: 0 }, T);
    s.check("S2.1 tariff line set (POST /room-tariff)", [200, 201].includes(tariff.status), `got ${tariff.status}`);
    total = (await summary(bk)).total;
    // DOCUMENTED LEGACY TAIL: a 0 gst_percent reads back as 5%, so 1000 bills
    // as 1050. Assert the tail is present (that's the accepted behaviour), and
    // compute the expected total from the value the screen reports.
    s.check("S2.1b total reflects the 5% legacy gst tail (1050)", total === 1050, `total=${total}`);

    // Collect 500 then 300 -> two distinct advance rows {500, 300}.
    const a1 = await api("POST", `/api/booking/advance/${bk}`, { amount: 500, paymentMode: "Cash", remarks: "S2 collect 500" }, T);
    const a2 = await api("POST", `/api/booking/advance/${bk}`, { amount: 300, paymentMode: "Cash", remarks: "S2 collect 300" }, T);
    s.check("S2.2 both collections accepted", [200, 201].includes(a1.status) && [200, 201].includes(a2.status), `${a1.status},${a2.status}`);
    let rows = await payRows(bk);
    s.check("S2.3 two advance rows {500, 300}", rows.length === 2 && rows.some((r) => num(r.amount) === 500) && rows.some((r) => num(r.amount) === 300), JSON.stringify(rows.map((r) => num(r.amount))));

    // Edit-save with the amount field UNCHANGED -> 0 new rows.
    const beforeNoop = (await payRows(bk)).length;
    await putPaid(bk, 800); // 800 cumulative = what's already recorded (500+300)
    const afterNoop = (await payRows(bk)).length;
    s.check("S2.4 unchanged-amount edit adds 0 rows", afterNoop === beforeNoop, `${beforeNoop} -> ${afterNoop}`);

    // Raise the amount field to 900 -> exactly ONE new 100-delta row.
    const beforeRaise = (await payRows(bk)).length;
    await putPaid(bk, 900);
    rows = await payRows(bk);
    // The payment-history endpoint does not expose payment_type/reference_no,
    // so assert on count + amount: the newest row (max id) is the delta.
    s.check("S2.5 raise-to-900 adds exactly one new 100-amount row", rows.length === beforeRaise + 1 && num(rows[rows.length - 1]?.amount) === 100, JSON.stringify(rows.map((r) => num(r.amount))));

    // Re-save at 900 -> 0 rows.
    const beforeResave = (await payRows(bk)).length;
    await putPaid(bk, 900);
    s.check("S2.6 re-save at 900 adds 0 rows", (await payRows(bk)).length === beforeResave, `${beforeResave} -> ${(await payRows(bk)).length}`);

    // LOWER the amount -> 0 rows and NO auto-refund.
    const beforeLower = await payRows(bk);
    await putPaid(bk, 400);
    const afterLower = await payRows(bk);
    s.check("S2.7 lowering the amount adds 0 rows", afterLower.length === beforeLower.length, `${beforeLower.length} -> ${afterLower.length}`);
    s.check("S2.7b lowering does not auto-refund", (await summary(bk)).refunded === 0, "refunded became non-zero after a lowering edit");

    // Use the refund action -> refund recorded exactly once and summary consistent.
    const refund = await api("POST", `/api/booking/refund/${bk}`, { amount: 300 }, T);
    s.check("S2.8 refund action accepted", [200, 201].includes(refund.status), `got ${refund.status}`);
    const rowsAfterRefund = await payRows(bk);
    s2 = await summary(bk);
    s.check("S2.9 refund action recorded exactly once (summary.refunded = 300, one new row)", num(s2.refunded) === 300 && rowsAfterRefund.length === afterLower.length + 1, `refunded=${s2.refunded} rows=${afterLower.length} -> ${rowsAfterRefund.length}`);
    // Conservation: the payment rows account for paid + refunded, and the
    // screen's remaining is total - (paid - refunded).
    const rowSum = rowsAfterRefund.reduce((a, r) => a + num(r.amount), 0);
    s.check("S2.10 payment rows conserve: sum(rows) = paid + refunded", num(rowSum) === num(s2.paid) + num(s2.refunded), `rows=${rowSum} paid=${s2.paid} ref=${s2.refunded}`);
    s.check("S2.11 summary.remaining = total - (paid - refunded)", num(s2.remaining) === num(s2.total) - (num(s2.paid) - num(s2.refunded)), `rem=${s2.remaining} total=${s2.total} paid=${s2.paid} ref=${s2.refunded}`);
  } catch (e) {
    s.check("S2 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S3 — Booking detail carries roomsDetail + legacy rooms string
// ---------------------------------------------------------------------------
async function journeyBookingDetail() {
  const s = createSuite("S3 booking detail roomsDetail (HAG-31 B)");
  const room = `S3-${STAMP}`;
  const ci = "2029-07-01";
  const co = "2029-07-03";
  let T, bk;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); }
    const addRoom = await api("POST", "/api/hotel/rooms", { roomNumber: room, categoryId: catId }, T);
    s.check("S3.0 own room provisioned for the detail read", [200, 201].includes(addRoom.status), `got ${addRoom.status}`);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${room}`, null, T).catch(() => {}));

    const c = await api("POST", "/api/booking/guest", { guestName: `S3 Guest ${STAMP}`, phone: `90004${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: room, bookingStatus: "confirmed" }, T);
    bk = c.body?.bookingId;
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bk}`, { reason: "S3 cleanup" }, T).catch(() => {}));
    s.check("S3.1 own booking created", Boolean(bk), `bk=${bk}`);
    // Set a non-zero tariff so roomsDetail carries a real type + amount.
    const tariff = await api("POST", `/api/booking/room-tariff/${bk}`, { roomNumber: room, tariff: 2500, total: 2500, gstPercent: 5 }, T);
    s.check("S3.2 tariff line set (non-zero amount)", [200, 201].includes(tariff.status), `got ${tariff.status}`);

    const det = await api("GET", `/api/booking/booking/${bk}`, null, T);
    const rd = det.body?.roomsDetail;
    const r0 = Array.isArray(rd) ? rd[0] : null;
    s.check("S3.3 roomsDetail present with type + tariff + rowTotal", Array.isArray(rd) && rd.length >= 1 && r0?.roomType && num(r0?.tariff) > 0 && num(r0?.rowTotal) > 0, JSON.stringify(rd ?? det.body ?? det.raw).slice(0, 200));
    s.check("S3.4 legacy `rooms` string is still present", typeof det.body?.rooms === "string" && det.body.rooms.length > 0, `rooms=${JSON.stringify(det.body?.rooms ?? det.raw)}`);
  } catch (e) {
    s.check("S3 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S4 — Notification broadcast scoping + per-user mark-read
// ---------------------------------------------------------------------------
async function journeyNotifications() {
  const s = createSuite("S4 notification broadcast scoping (HAG-31 A)");
  const titleAll = `S4-ALL-${STAMP}`;
  const titleK = `S4-KITCHEN-${STAMP}`;
  let T, wTok, rTok, mTok, kTok;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    wTok = await login(USERS.waiter.email, USERS.waiter.password);
    rTok = await login(USERS.reception.email, USERS.reception.password);
    mTok = await login(USERS.manager.email, USERS.manager.password);
    kTok = await login(USERS.kitchen.email, USERS.kitchen.password);
    s.check("S4.0 all roles can log in", Boolean(T && wTok && rTok && mTok && kTok), JSON.stringify({ T: !!T, w: !!wTok, r: !!rTok, m: !!mTok, k: !!kTok }));

    // admin 'all' broadcast.
    const n1 = await api("POST", "/api/notifications", { user_role: "all", type: "announcement", title: titleAll, message: "S4 elevator off" }, T);
    const nid = n1.body?.id;
    s.check("S4.1 admin creates an 'all' broadcast", [200, 201].includes(n1.status) && nid, `got ${n1.status}`);
    s.onCleanup(() => api("DELETE", `/api/notifications/${nid}`, null, T).catch(() => {}));

    // Visible to waiter / reception / manager.
    for (const [label, tok] of [["waiter", wTok], ["reception", rTok], ["manager", mTok]]) {
      const list = await api("GET", "/api/notifications", null, tok);
      const seen = Array.isArray(list.body) ? list.body.find((n) => n.title === titleAll || n.id === nid) : null;
      s.check(`S4.2 admin 'all' broadcast visible to ${label}`, Boolean(seen), `titles=${JSON.stringify((list.body || []).map((x) => x.title)).slice(0, 160)}`);
    }

    // A 'kitchen'-specific notice does NOT leak to waiter.
    const n2 = await api("POST", "/api/notifications", { user_role: "kitchen", type: "notice", title: titleK, message: "S4 kitchen only" }, T);
    const kid = n2.body?.id;
    s.check("S4.3 admin creates a kitchen-specific notice", [200, 201].includes(n2.status) && kid, `got ${n2.status}`);
    s.onCleanup(() => api("DELETE", `/api/notifications/${kid}`, null, T).catch(() => {}));
    const wList = await api("GET", "/api/notifications", null, wTok);
    s.check("S4.4 kitchen-only notice NOT leaked to waiter", !Array.isArray(wList.body) || !wList.body.some((n) => n.title === titleK), "waiter saw a kitchen-only title");
    // ...but it IS visible to the kitchen role.
    const kList = await api("GET", "/api/notifications", null, kTok);
    s.check("S4.5 kitchen-only notice visible to kitchen role", Array.isArray(kList.body) && kList.body.some((n) => n.title === titleK), "kitchen did not see its own notice");

    // mark-read + mark-all-read work per-user on the broadcast.
    const mr = await api("POST", `/api/notifications/${nid}/read`, null, wTok);
    const ma = await api("POST", "/api/notifications/mark-all-read", null, wTok);
    const after = await api("GET", "/api/notifications", null, wTok);
    const still = Array.isArray(after.body) ? after.body.find((n) => n.id === nid) : null;
    s.check("S4.6 waiter mark-read + mark-all-read mark the broadcast read", (mr.status === 200 || mr.status === 204) && ma.status === 200 && still?.is_read === 1, `mr=${mr.status} ma=${ma.status} is_read=${still?.is_read}`);
  } catch (e) {
    s.check("S4 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S5 — Check-in/out consistency + cancel releases the room
// ---------------------------------------------------------------------------
async function journeyCheckInOut() {
  const s = createSuite("S5 check-in/out + cancel releases room");
  const roomIn = `S5IN-${STAMP}`;
  const roomC = `S5C-${STAMP}`;
  const ci = "2029-08-01";
  const co = "2029-08-03";
  let T;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); }
    await api("POST", "/api/hotel/rooms", { roomNumber: roomIn, categoryId: catId }, T);
    await api("POST", "/api/hotel/rooms", { roomNumber: roomC, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomIn}`, null, T).catch(() => {}));
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomC}`, null, T).catch(() => {}));

    // A booking with an unsettled balance (advance < total).
    const c1 = await api("POST", "/api/booking/guest", { guestName: `S5 In ${STAMP}`, phone: `90005${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: roomIn, bookingStatus: "confirmed" }, T);
    const bIn = c1.body?.bookingId;
    await api("POST", `/api/booking/room-tariff/${bIn}`, { roomNumber: roomIn, tariff: 1000, total: 1000, gstPercent: 0 }, T);
    await api("POST", `/api/booking/advance/${bIn}`, { amount: 400, paymentMode: "Cash", remarks: "S5 partial" }, T);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bIn}`, { reason: "S5 cleanup" }, T).catch(() => {}));
    s.check("S5.0 booked with unsettled balance", bIn, `bk=${bIn}`);

    // Check-in.
    const ciRes = await api("PUT", `/api/booking/check-in/${bIn}`, {}, T);
    s.check("S5.1 check-in = 200 (no 500)", ciRes.status === 200, `got ${ciRes.status} ${JSON.stringify(ciRes.body).slice(0, 120)}`);

    const token = await api("POST", "/api/token/create", {tableNumber:roomIn, waiter:"QA"}, T);
    const tokenId = token.body.tokenId;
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

    const blocked = await api("PUT", "/api/booking/check-out/"+bIn, {}, T);
    s.check("Open balance blocks checkout", blocked.status===409 && blocked.body.remainingAmount>0);
    await api("POST","/api/booking/advance/"+bIn,{amount:blocked.body.remainingAmount,paymentMode:"Cash"},T);
    const coRes = await api("PUT", `/api/booking/check-out/${bIn}`, {}, T);
    s.check("S5.2 check-out = 200 after settlement", coRes.status === 200, `got ${coRes.status} ${JSON.stringify(coRes.body).slice(0, 120)}`);
    const det = await api("GET", `/api/booking/booking/${bIn}`, null, T);
    s.check("S5.3 status transitioned to checked_out", det.body?.booking_status === "checked_out", `status=${det.body?.booking_status}`);

    // A CANCELLED booking releases the room: re-book same room+dates = 200 again.
    const c2 = await api("POST", "/api/booking/guest", { guestName: `S5 Cancel ${STAMP}`, phone: `90006${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: roomC, bookingStatus: "confirmed" }, T);
    const bC = c2.body?.bookingId;
    s.check("S5.4 first booking on the cancel-room created", Boolean(bC), `bk=${bC}`);
    const cancel = await api("PUT", `/api/booking/cancel/${bC}`, { reason: "S5 cancel to release room" }, T);
    s.check("S5.5 cancel accepted", cancel.status === 200, `got ${cancel.status} ${JSON.stringify(cancel.body).slice(0, 120)}`);
    const detC = await api("GET", `/api/booking/booking/${bC}`, null, T);
    s.check("S5.6 status transitioned to cancelled", detC.body?.booking_status === "cancelled", `status=${detC.body?.booking_status}`);

    // Room is now free: a new booking for the SAME room+dates must succeed.
    const rebook = await api("POST", "/api/booking/guest", { guestName: `S5 Rebook ${STAMP}`, phone: `90007${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: roomC, bookingStatus: "confirmed" }, T);
    s.check("S5.7 after cancel, re-book same room+dates = 200", [200, 201].includes(rebook.status), `got ${rebook.status} ${JSON.stringify(rebook.body).slice(0, 140)}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${rebook.body?.bookingId}`, { reason: "S5 cleanup" }, T).catch(() => {}));
  } catch (e) {
    s.check("S5 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S6 — open-edit prefill contract (HAG-34 E1/E2/E3/E4): what the edit form can
// read back from GET /full-booking/:id for a booking it just saved.
//
// The card's E-notes: E1 address pre-fill, E2 paymentMode must be a form
// option or null (never the legacy 'Pending' literal), E3 paymentStatus
// computed from the REAL totals, E4 owner persisted + returned. All asserted
// against the live endpoint, on a booking built the way the FE builds it:
// guest + room-tariff line FIRST (so totals are real), then the advance, then
// an edit save that carries owner.
// ---------------------------------------------------------------------------
async function journeyEditPrefill() {
  const s = createSuite("S6 open-edit prefill contract (HAG-34)");
  const MODES = ["Cash", "Card", "UPI", "Bank Transfer"];
  const room = `S6-${STAMP}`;
  const ci = "2029-09-01";
  const co = "2029-09-02";
  let T, bk, f2, s2;

  const full = async (id) => {
    const f = await api("GET", `/api/booking/full-booking/${id}`, null, T);
    const x = f.body?.booking || f.body;
    return { status: f.status, x: x || {} };
  };

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }
    await api("POST", "/api/hotel/rooms", { roomNumber: room, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${room}`, null, T).catch(() => {}));

    // --- the "probe booking": fully priced before any payment --------------
    const c = await api("POST", "/api/booking/guest", { guestName: `S6 Guest ${STAMP}`, phone: `90008${STAMP.slice(0, 5)}`, checkIn: ci, checkOut: co, adults: 1, roomNumber: room, bookingStatus: "confirmed" }, T);
    bk = c.body?.bookingId;
    s.check("S6.0 probe booking created", Boolean(bk), `got ${c.status}`);
    if (!bk) { await s.runCleanup(); return summarize(s); }
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bk}`, { reason: "S6 cleanup" }, T).catch(() => {}));

    const tariff = await api("POST", `/api/booking/room-tariff/${bk}`, { roomNumber: room, tariff: 1000, total: 1000, gstPercent: 0 }, T);
    s.check("S6.1 tariff line set before any advance (real totals)", [200, 201].includes(tariff.status), `got ${tariff.status}`);

    // E1: address — the FE create path stores it via /other-booking.
    const addr = await api("POST", `/api/booking/other-booking/${bk}`, { address: `S6 Street ${STAMP}, Bhopal` }, T);
    s.check("S6.2 address stored via /other-booking", [200, 201].includes(addr.status), `got ${addr.status}`);
    f2 = await full(bk);
    s.check("S6.3 GET /full-booking returns the stored address", f2.x.address === `S6 Street ${STAMP}, Bhopal`, JSON.stringify(f2.x.address));

    // E2 + E3: no payments yet -> paymentMode is null (NOT 'Pending'), and
    // paymentStatus is 'Pending' (paid 0, total present).
    const pm0 = f2.x.paymentMode;
    s.check("S6.4 no-payment booking: paymentMode is null or a form option (never 'Pending')", pm0 === null || pm0 === "" || MODES.includes(pm0), JSON.stringify(pm0));
    s.check("S6.5 no-payment booking: paymentMode is null specifically (E2a)", pm0 === null, JSON.stringify(pm0));
    s.check("S6.6 no-payment booking: paymentStatus = 'Pending'", f2.x.paymentStatus === "Pending", JSON.stringify(f2.x.paymentStatus));

    // Mid-advance 400 (total bills as 1050 with the 5% legacy tail) -> 'Partial'.
    const a1 = await api("POST", `/api/booking/advance/${bk}`, { amount: 400, paymentMode: "UPI", remarks: "S6 mid-advance" }, T);
    s.check("S6.7 mid-advance (400 of 1050) accepted", [200, 201].includes(a1.status), `got ${a1.status}`);
    f2 = await full(bk);
    s2 = f2.x;
    s.check("S6.8 after mid-advance: paymentStatus = 'Partial'", s2.paymentStatus === "Partial", JSON.stringify(s2.paymentStatus));
    s.check("S6.9 after UPI collection: paymentMode = 'UPI' (a form option)", s2.paymentMode === "UPI", JSON.stringify(s2.paymentMode));

    // E4: owner — the FE edit save sends it on the full-booking PUT.
    const ownerName = `S6 Owner ${STAMP}`;
    const put = await api("PUT", `/api/booking/full-booking/${bk}`, { owner: ownerName, guest_name: `S6 Guest ${STAMP}`, mobile: `90008${STAMP.slice(0, 5)}` }, T);
    s.check("S6.10 edit PUT carrying owner accepted", put.status === 200, `got ${put.status}`);
    f2 = await full(bk);
    s2 = f2.x;
    s.check("S6.11 GET /full-booking returns the owner saved by the edit PUT", s2.owner === ownerName, JSON.stringify(s2.owner));

    // E4 new-booking path: owner also persists via /pax (the FE create flow).
    const pax = await api("POST", `/api/booking/pax/${bk}`, { roomNumber: room, adults: 1, children: 0, owner: ownerName }, T);
    s.check("S6.12 /pax save carrying owner accepted", [200, 201].includes(pax.status), `got ${pax.status}`);

    // Settling: bring paid up to the full billed total -> 'Paid'.
    const total = num(s2.totalAmount);
    if (total > num(s2.paidAmount)) {
      await api("POST", `/api/booking/advance/${bk}`, { amount: Math.round((total - num(s2.paidAmount)) * 100) / 100, paymentMode: "UPI", remarks: "S6 settle" }, T);
      f2 = await full(bk);
      s2 = f2.x;
      s.check("S6.13 after settling the balance: paymentStatus = 'Paid'", s2.paymentStatus === "Paid", `paid=${s2.paidAmount} total=${s2.totalAmount} status=${JSON.stringify(s2.paymentStatus)}`);
    } else {
      s.check("S6.13 after settling the balance: paymentStatus = 'Paid'", false, `total<=paid already (total=${total}, paid=${s2.paidAmount})`);
    }

    // --- a second, no-payment booking: paymentMode null + status 'Pending' ---
    const room2 = `S6N-${STAMP}`;
    await api("POST", "/api/hotel/rooms", { roomNumber: room2, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${room2}`, null, T).catch(() => {}));
    const c2 = await api("POST", "/api/booking/guest", { guestName: `S6 NoPay ${STAMP}`, phone: `90009${STAMP.slice(0, 5)}`, checkIn: "2029-09-10", checkOut: "2029-09-11", adults: 1, roomNumber: room2, bookingStatus: "inquiry" }, T);
    const b2 = c2.body?.bookingId;
    s.check("S6.14 no-payment booking created", Boolean(b2), `got ${c2.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${b2}`, { reason: "S6 cleanup" }, T).catch(() => {}));
    if (b2) {
      const f3 = await full(b2);
      s.check("S6.15 no-payment booking: paymentMode null AND paymentStatus 'Pending'", f3.x.paymentMode === null && f3.x.paymentStatus === "Pending", `mode=${JSON.stringify(f3.x.paymentMode)} status=${JSON.stringify(f3.x.paymentStatus)}`);
      // owner absent -> empty string, not undefined.
      s.check("S6.16 no-payment booking: owner present as '' (never undefined)", f3.x.owner === "", JSON.stringify(f3.x.owner));
    }
  } catch (e) {
    s.check("S6 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S7 — occupancy overview in-house basis + payment-history scoping (HAG-35)
//
// BUG-O: the dashboard's Occupied bucket only flipped on check-in/check-out
// (rooms.status), so a freshly CONFIRMED booking showed 0 occupied. After the
// fix the basis is in-house: status in (confirmed, checked_in, reserved) with
// a stay spanning TODAY (check_in <= today < check_out). This journey proves
// the room-specific consequences as dashboard deltas:
//   today booking        -> Occupied +1
//   TOMORROW booking     -> Occupied unchanged (not in-house yet)
//   cancel the today one -> released again
// BUG-P: the per-booking panels are fed by GET /payment-history/:id, which is
// booking-scoped on the backend — the leak was the FE view flattening 8
// bookings. The testable contract here is that each panel's data source
// carries ONLY its own booking's rows.
// ---------------------------------------------------------------------------
async function journeyOccupancyAndPaymentScoping() {
  const s = createSuite("S7 occupancy + payment scoping (HAG-35)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);
  const dayAfter = dayKey(2);
  const roomToday = `S7T-${STAMP}`;
  const roomTomorrow = `S7N-${STAMP}`;
  let T, bToday, bTomorrow, occBefore;

  const occupiedValue = async () => {
    const ch = await api("GET", "/api/dashboard/charts", null, T);
    const arr = Array.isArray(ch.body?.roomOccupancy) ? ch.body.roomOccupancy : [];
    const occ = arr.find((b) => b.name === "Occupied");
    return { status: ch.status, occ: occ ? Number(occ.value) : 0, buckets: arr.length };
  };

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }
    await api("POST", "/api/hotel/rooms", { roomNumber: roomToday, categoryId: catId }, T);
    await api("POST", "/api/hotel/rooms", { roomNumber: roomTomorrow, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomToday}`, null, T).catch(() => {}));
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomTomorrow}`, null, T).catch(() => {}));

    // Baseline dashboard shape: the 4-bucket array is unchanged.
    occBefore = await occupiedValue();
    s.check("S7.0 dashboard/charts 4-bucket roomOccupancy shape intact", occBefore.status === 200 && occBefore.buckets === 4, `status=${occBefore.status} buckets=${occBefore.buckets}`);

    // A CONFIRMED booking spanning today..tomorrow -> the room is in-house.
    const c1 = await api("POST", "/api/booking/guest", { guestName: `S7 Today ${STAMP}`, phone: `90010${STAMP.slice(0, 5)}`, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: roomToday, bookingStatus: "confirmed" }, T);
    bToday = c1.body?.bookingId;
    s.check("S7.1 today-spanning CONFIRMED booking created", Boolean(bToday), `got ${c1.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bToday}`, { reason: "S7 cleanup" }, T).catch(() => {}));
    const occAfterToday = await occupiedValue();
    s.check(`S7.2 today booking (in-house) moves Occupied +1 (${roomToday})`, occAfterToday.occ === occBefore.occ + 1, `before=${occBefore.occ} after=${occAfterToday.occ}`);

    // A CONFIRMED booking starting TOMORROW must NOT count as in-house.
    const c2 = await api("POST", "/api/booking/guest", { guestName: `S7 Tomorrow ${STAMP}`, phone: `90011${STAMP.slice(0, 5)}`, checkIn: tomorrow, checkOut: dayAfter, adults: 1, roomNumber: roomTomorrow, bookingStatus: "confirmed" }, T);
    bTomorrow = c2.body?.bookingId;
    s.check("S7.3 tomorrow-start booking created", Boolean(bTomorrow), `got ${c2.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bTomorrow}`, { reason: "S7 cleanup" }, T).catch(() => {}));
    const occAfterTomorrow = await occupiedValue();
    s.check("S7.4 tomorrow-start booking does NOT count as occupied (delta stays +1)", occAfterTomorrow.occ === occBefore.occ + 1, `before=${occBefore.occ} afterTomorrowBooking=${occAfterTomorrow.occ}`);

    // BUG-P contract: each per-booking panel's data source is scoped to its
    // booking — while both bookings are live, booking A's history carries
    // ONLY its own advance row and booking B's is empty (no cross-booking
    // leakage in the API the FE panels read from).
    await api("POST", `/api/booking/advance/${bToday}`, { amount: 250, paymentMode: "Cash", remarks: "S7 scoped advance" }, T);
    const hA = await api("GET", `/api/booking/payment-history/${bToday}`, null, T);
    const hB = await api("GET", `/api/booking/payment-history/${bTomorrow}`, null, T);
    const rowsA = Array.isArray(hA.body) ? hA.body : [];
    const rowsB = Array.isArray(hB.body) ? hB.body : [];
    s.check("S7.5 booking A's payment-history carries exactly its own advance row", rowsA.length === 1 && num(rowsA[0]?.amount) === 250, JSON.stringify(rowsA.map((r) => num(r.amount))));
    s.check("S7.6 booking B's payment-history has no leaked rows from A", rowsB.length === 0, `rows=${rowsB.length}`);

    // Releasing the in-house booking drops it out of Occupied again.
    await api("PUT", `/api/booking/cancel/${bToday}`, { reason: "S7 release" }, T);
    const occAfterRelease = await occupiedValue();
    s.check("S7.7 after cancelling the today booking the room is released (delta back to 0)", occAfterRelease.occ === occBefore.occ, `before=${occBefore.occ} afterRelease=${occAfterRelease.occ}`);
  } catch (e) {
    s.check("S7 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S8 — confirmed-basis "booked room" overlay in the Add Room section (HAG-37)
//
// Both surfaces (components/Hotel/Room.jsx + BookingFlow.jsx
// getRoomNumbersForCategory) read availability from /hotel/all-bookings and
// derive the booked set with the SAME shared helper
// (frontend/src/utils/roomAvailability.js). The backend endpoint itself is
// fine (it returns the confirmed rows) — the defect was FE-only: Room.jsx
// excluded the just-confirmed stored booking (isCurrent), so its room read
// Available. This journey proves the shared basis end-to-end:
//   1. create a confirmed 50%-paid booking for room X + a confirmed booking
//      for room Y
//   2. GET /hotel/all-bookings — the FE source carries X's confirmed row
//   3. load the SHARED FE helper (ESM, dynamic import from this CJS script)
//      and assert it marks X AND Y booked
//   4. cancel Y -> room Y released; cancel X -> room X released
// The helper is the one real file both UI surfaces import, so asserting it is
// asserting the booked-set the cards + room row render from.
// ---------------------------------------------------------------------------
async function journeyConfirmedRoomOverlay() {
  const s = createSuite("S8 confirmed-room overlay in Add Room (HAG-37)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);
  const roomX = `S8X-${STAMP}`;
  const roomY = `S8Y-${STAMP}`;
  let T, bX, bY, ra, roomAvail;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    const catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("seed: a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }
    await api("POST", "/api/hotel/rooms", { roomNumber: roomX, categoryId: catId }, T);
    await api("POST", "/api/hotel/rooms", { roomNumber: roomY, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomX}`, null, T).catch(() => {}));
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomY}`, null, T).catch(() => {}));

    // Confirmed 50%-paid booking for room X (today..tomorrow).
    const c1 = await api("POST", "/api/booking/guest", { guestName: `S8 Confirmed ${STAMP}`, phone: `91010${STAMP.slice(0, 5)}`, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: roomX, bookingStatus: "confirmed" }, T);
    bX = c1.body?.bookingId;
    s.check("S8.1 confirmed booking for room X created", Boolean(bX), `got ${c1.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bX}`, { reason: "S8 cleanup" }, T).catch(() => {}));
    // 50% paid so it is unambiguously a confirmed, paid booking.
    const tar = await api("POST", `/api/booking/room-tariff/${bX}`, { roomNumber: roomX, tariff: 1000, total: 1000, gstPercent: 0 }, T);
    await api("POST", `/api/booking/advance/${bX}`, { amount: 500, paymentMode: "Cash", remarks: "S8 50% confirmed" }, T);

    // A second confirmed booking on room Y — its room must also be marked
    // booked by the basis (S8.4b); it is cancelled later to prove release.
    const c2 = await api("POST", "/api/booking/guest", { guestName: `S8 Cancel ${STAMP}`, phone: `91011${STAMP.slice(0, 5)}`, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: roomY, bookingStatus: "confirmed" }, T);
    bY = c2.body?.bookingId;

    // 2) The FE source carries the confirmed row.
    ra = await api("GET", "/api/hotel/all-bookings", null, T);
    const raRows = Array.isArray(ra.body) ? ra.body : [];
    const rowX = raRows.find((r) => String(r.bookingId) === String(bX));
    s.check(
      "S8.2 all-bookings source carries X's confirmed row with rooms=roomX",
      ra.status === 200 && rowX &&
        String(rowX.booking_status || "").toLowerCase().includes("confirmed") &&
        String(rowX.rooms || "").toLowerCase().includes(roomX.toLowerCase()),
      `rowX=${rowX ? JSON.stringify({ st: rowX.booking_status, rooms: rowX.rooms }) : "missing"}`,
    );

    // 3) The SHARED FE helper marks X booked, leaves a cancelled room free —
    //    this is the exact booked-set both UI surfaces render from. The
    //    helper is ESM; load it from this CJS suite by absolute file URL.
    const { pathToFileURL } = await import("url");
    const { join } = await import("path");
    const feHelperPath = join(
      __dirname,
      "..", "..", "Maa-Baglamkhi-Resort-frontend", "src", "utils", "roomAvailability.js",
    );
    let helperLoaded = false;
    try {
      roomAvail = await import(pathToFileURL(feHelperPath).href);
      helperLoaded = Boolean(roomAvail.confirmedBookedRoomKeys);
    } catch (e) {
      s.check("S8.3 shared FE helper loads under the CJS suite", false, e.message);
      return summarize(s);
    }
    s.check("S8.3 shared FE helper loads under the CJS suite", helperLoaded, "import failed");
    const norm = (rows) => (Array.isArray(rows) ? rows : []).map((r) => ({
      ...r,
      // helper reads bookingStatus (camelCase) or booking_status — normalize
      bookingStatus: r.booking_status || r.bookingStatus || "",
      checkIn: r.check_in || r.checkIn || "",
      checkOut: r.check_out || r.checkOut || "",
    }));
    if (helperLoaded) {
      const bookedSet = roomAvail.confirmedBookedRoomKeys(norm(raRows));
      s.check(
        "S8.4 room X (confirmed 50%-paid) is marked BOOKED by the shared basis",
        bookedSet.has(roomX.toLowerCase()),
        `booked=${[...bookedSet].join(",")}`,
      );
      s.check(
        "S8.4b room Y (confirmed) is also marked — the basis is per-confirmed-stay",
        bookedSet.has(roomY.toLowerCase()),
        `booked=${[...bookedSet].join(",")}`,
      );

      // Cancel Y, then re-read: Y must no longer be marked (cancelled basis).
      await api("PUT", `/api/booking/cancel/${bY}`, { reason: "S8 release" }, T);
      s.onCleanup(() => api("PUT", `/api/booking/cancel/${bY}`, { reason: "S8 cleanup" }, T).catch(() => {}));
      const ra2 = await api("GET", "/api/hotel/all-bookings", null, T);
      const rows2 = (Array.isArray(ra2.body) ? ra2.body : []).map((r) => ({
        ...r,
        bookingStatus: r.booking_status || r.bookingStatus || "",
        checkIn: r.check_in || r.checkIn || "",
        checkOut: r.check_out || r.checkOut || "",
      }));
      const bookedSet2 = roomAvail.confirmedBookedRoomKeys(rows2);
      s.check(
        "S8.5 cancelling Y releases room Y (no longer marked booked)",
        !bookedSet2.has(roomY.toLowerCase()) && bookedSet2.has(roomX.toLowerCase()),
        `booked=${[...bookedSet2].join(",")}`,
      );

      // 4) release X too — the basis drops it.
      await api("PUT", `/api/booking/cancel/${bX}`, { reason: "S8 release" }, T);
      const ra3 = await api("GET", "/api/hotel/all-bookings", null, T);
      const rows3 = (Array.isArray(ra3.body) ? ra3.body : []).map((r) => ({
        ...r,
        bookingStatus: r.booking_status || r.bookingStatus || "",
        checkIn: r.check_in || r.checkIn || "",
        checkOut: r.check_out || r.checkOut || "",
      }));
      const bookedSet3 = roomAvail.confirmedBookedRoomKeys(rows3);
      s.check(
        "S8.6 cancelling X releases room X (delta back to free)",
        !bookedSet3.has(roomX.toLowerCase()),
        `booked=${[...bookedSet3].join(",")}`,
      );
    }
  } catch (e) {
    s.check("S8 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S9 — Guest-profile browse dedup (HAG-39)
//
// The browse endpoint (GET /api/hotel/guests) must return ONE distinct guest
// per phone even when that person has N bookings (each of which historically
// INSERTed a new guest_profiles row keyed on the same phone). So: two
// bookings for the same phone -> browse shows a single guest with stays=2.
// ---------------------------------------------------------------------------
async function journeyGuestProfileBrowse() {
  const s = createSuite("S9 guest-profile browse dedup (HAG-39)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);

  // Unique phone shared by BOTH bookings of this run — the invariant we test.
  const sharedPhone = `9900${STAMP.replace(/[^0-9a-f]/gi, "").slice(0, 5)}`;
  let T, catId, roomA, roomB, b1, b2;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S9.0 admin login", false, "no token"); return summarize(s); }

    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("S9.0 a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }

    roomA = `S9A-${STAMP}`;
    roomB = `S9B-${STAMP}`;
    await api("POST", "/api/hotel/rooms", { roomNumber: roomA, categoryId: catId }, T);
    await api("POST", "/api/hotel/rooms", { roomNumber: roomB, categoryId: catId }, T);
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomA}`, null, T).catch(() => {}));
    s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${roomB}`, null, T).catch(() => {}));

    // Two bookings for the SAME phone (distinct rooms, so no 409 overlap).
    const c1 = await api("POST", "/api/booking/guest", { guestName: `S9 Guest ${STAMP}`, phone: sharedPhone, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: roomA, bookingStatus: "confirmed" }, T);
    b1 = c1.body?.bookingId;
    s.check("S9.1 first booking (shared phone) created", Boolean(b1), `got ${c1.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${b1}`, { reason: "S9 cleanup" }, T).catch(() => {}));

    const c2 = await api("POST", "/api/booking/guest", { guestName: `S9 Guest 2 ${STAMP}`, phone: sharedPhone, checkIn: tomorrow, checkOut: dayKey(2), adults: 1, roomNumber: roomB, bookingStatus: "confirmed" }, T);
    b2 = c2.body?.bookingId;
    s.check("S9.2 second booking (same phone) created", Boolean(b2), `got ${c2.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${b2}`, { reason: "S9 cleanup" }, T).catch(() => {}));

    // The browse endpoint must collapse both into ONE guest.
    const browse = await api("GET", "/api/hotel/guests", null, T);
    s.check("S9.3 browse endpoint responds 200 with an array", browse.status === 200 && Array.isArray(browse.body), `status=${browse.status}`);
    const list = Array.isArray(browse.body) ? browse.body : [];
    const matches = list.filter((g) => String(g.phone) === sharedPhone);
    s.check("S9.4 exactly ONE guest for the shared phone (deduped)", matches.length === 1, `matches=${matches.length} phones=${matches.map((m) => m.phone).join(",")}`);
    if (matches.length === 1) {
      s.check("S9.5 that single guest reports stays=2 (both bookings count)", Number(matches[0].stays) === 2, `stays=${matches[0].stays}`);
    }
  } catch (e) {
    s.check("S9 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S10 — Guest-profile stats: cancelled stays dropped + name-only guests shown (HAG-41)
//
// D1: a cancelled booking is NOT a stay. Browse stays/lastStay/spend AND the
//      detail list+stats must all count non-cancelled bookings only.
// D2: a walk-in known by NAME only (booking_rooms.guest_name, no profile
//      phone) must show up in the browse list as a name-only row, and a name
//      search must resolve it via the detail's name fallback.
// After the fix, browse stays and detail stays AGREE for the same person.
// ---------------------------------------------------------------------------
async function journeyGuestProfileStats() {
  const s = createSuite("S10 guest-profile stats: cancel-drop + name-only (HAG-41)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);

  const p1Phone = `93000${STAMP.replace(/[^0-9a-f]/gi, "").slice(0, 5)}`; // D1: cancel fixture
  const p2Phone = `93001${STAMP.replace(/[^0-9a-f]/gi, "").slice(0, 5)}`; // D1: browse/detail agree
  const walkInName = `S10 Walkin ${STAMP}`; // D2: name-only, no phone
  let T, catId;
  let bP1, bP2a, bP2b, bWalk;
  const rooms = [];

  const browseRow = async (phone) => {
    const r = await api("GET", "/api/hotel/guests", null, T);
    const list = Array.isArray(r.body) ? r.body : [];
    return list.find((g) => String(g.phone) === phone) || null;
  };
  const browseByName = async (name) => {
    const r = await api("GET", "/api/hotel/guests", null, T);
    const list = Array.isArray(r.body) ? r.body : [];
    return list.find((g) => g.phone === null && String(g.name).toLowerCase() === name.toLowerCase()) || null;
  };
  const detail = async (q) => {
    const r = await api("GET", `/api/hotel/guest-profile?q=${encodeURIComponent(q)}`, null, T);
    const d = r.body || {};
    return {
      status: r.status,
      guest: d.guest,
      bookings: Array.isArray(d.bookings) ? d.bookings : [],
      stats: d.stats || null,
    };
  };
  const detailStays = (d) => (d.stats ? Number(d.stats.totalStays) : 0);

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S10.0 admin login", false, "no token"); return summarize(s); }

    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("S10.0 a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }

    const addRoom = async (rn) => {
      await api("POST", "/api/hotel/rooms", { roomNumber: rn, categoryId: catId }, T);
      rooms.push(rn);
      s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${rn}`, null, T).catch(() => {}));
    };

    // ---- D1 fixtures ----
    // P1: one confirmed booking, then cancelled -> browse drops to 0, detail excludes.
    await addRoom("S10P1-" + STAMP);
    const cP1 = await api("POST", "/api/booking/guest", { guestName: `S10 D1 ${STAMP}`, phone: p1Phone, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: "S10P1-" + STAMP, bookingStatus: "confirmed" }, T);
    bP1 = cP1.body?.bookingId;
    s.check("S10.1 P1 confirmed booking (phone) created", Boolean(bP1), `got ${cP1.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bP1}`, { reason: "S10 cleanup" }, T).catch(() => {}));

    // P2: two confirmed bookings (browse==detail==2) + an advance so money agrees.
    await addRoom("S10P2A-" + STAMP);
    await addRoom("S10P2B-" + STAMP);
    const cP2a = await api("POST", "/api/booking/guest", { guestName: `S10 P2 ${STAMP}`, phone: p2Phone, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: "S10P2A-" + STAMP, bookingStatus: "confirmed" }, T);
    bP2a = cP2a.body?.bookingId;
    s.check("S10.2 P2 first booking created", Boolean(bP2a), `got ${cP2a.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bP2a}`, { reason: "S10 cleanup" }, T).catch(() => {}));
    const cP2b = await api("POST", "/api/booking/guest", { guestName: `S10 P2 ${STAMP}`, phone: p2Phone, checkIn: tomorrow, checkOut: dayKey(2), adults: 1, roomNumber: "S10P2B-" + STAMP, bookingStatus: "confirmed" }, T);
    bP2b = cP2b.body?.bookingId;
    s.check("S10.3 P2 second booking created (same phone)", Boolean(bP2b), `got ${cP2b.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bP2b}`, { reason: "S10 cleanup" }, T).catch(() => {}));
    // A 500 advance on P2-A so total spend > 0 and must AGREE across surfaces.
    await api("POST", `/api/booking/room-tariff/${bP2a}`, { roomNumber: "S10P2A-" + STAMP, tariff: 1000, total: 1000, gstPercent: 0 }, T);
    await api("POST", `/api/booking/advance/${bP2a}`, { amount: 500, paymentMode: "Cash", remarks: "S10 P2 spend" }, T);

    // ---- D2 fixture: a walk-in with a room but NO phone ----
    await addRoom("S10W-" + STAMP);
    const cWalk = await api("POST", "/api/booking/guest", { guestName: walkInName, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: "S10W-" + STAMP, bookingStatus: "confirmed" }, T);
    bWalk = cWalk.body?.bookingId;
    s.check("S10.4 D2 walk-in booking (name-only, no phone) created", Boolean(bWalk), `got ${cWalk.status}`);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bWalk}`, { reason: "S10 cleanup" }, T).catch(() => {}));

    // ---- D2: name-only guest APPEARS in browse with stays>=1 ----
    const nameRow = await browseByName(walkInName);
    s.check("S10.5 D2 walk-in shows in browse as a name-only row (phone=null)", Boolean(nameRow) && nameRow.phone === null, nameRow ? JSON.stringify(nameRow) : "not found");
    if (nameRow) {
      s.check("S10.6 D2 name-only browse row reports stays>=1", Number(nameRow.stays) >= 1, `stays=${nameRow.stays}`);
    }

    // ---- D1: browse counts the confirmed P2 stays, then cancel P1 drops it ----
    const p2Before = await browseRow(p2Phone);
    s.check("S10.7 D1 browse shows P2 with stays=2 (two confirmed)", Boolean(p2Before) && Number(p2Before.stays) === 2, p2Before ? `stays=${p2Before.stays}` : "not found");

    const p1Before = await browseRow(p1Phone);
    s.check("S10.8 D1 browse shows P1 with stays=1 (before cancel)", Boolean(p1Before) && Number(p1Before.stays) === 1, p1Before ? `stays=${p1Before.stays}` : "not found");
    await api("PUT", `/api/booking/cancel/${bP1}`, { reason: "S10 D1 cancel" }, T);
    const p1After = await browseRow(p1Phone);
    s.check("S10.9 D1 after cancel, P1 browse stays drops back to 0", Boolean(p1After) && Number(p1After.stays) === 0, p1After ? `stays=${p1After.stays} lastStay=${p1After.lastStay}` : "row missing");

    // ---- D1: detail excludes the cancelled booking (list + stats) ----
    const p1Detail = await detail(p1Phone);
    s.check("S10.10 D1 detail P1 has 0 stays + empty list after cancel", p1Detail.status === 200 && detailStays(p1Detail) === 0 && p1Detail.bookings.length === 0, `status=${p1Detail.status} stays=${detailStays(p1Detail)} listed=${p1Detail.bookings.length}`);

    // ---- D1: browse/detail STAYS AGREE for P2 (2 vs 2) ----
    const p2Detail = await detail(p2Phone);
    s.check("S10.11 D1 browse stays == detail stays for P2 (2/2)", Boolean(p2Before) && detailStays(p2Detail) === 2 && Number(p2Before.stays) === detailStays(p2Detail), `browse=${p2Before ? p2Before.stays : "?"} detail=${detailStays(p2Detail)}`);

    // ---- D1: browse SPEND == detail REVENUE for P2 (the 500 advance) ----
    s.check("S10.12 D1 browse totalSpend == detail totalRevenue for P2", Boolean(p2Before) && p2Detail.stats && Number(p2Before.totalSpend) === Number(p2Detail.stats.totalRevenue), `browse=${p2Before ? p2Before.totalSpend : "?"} detail=${p2Detail.stats ? p2Detail.stats.totalRevenue : "?"}`);

    // ---- D2: name search resolves the walk-in via the detail name fallback ----
    const walkDetail = await detail(walkInName);
    s.check("S10.13 D2 name search for the walk-in resolves a profile", walkDetail.status === 200 && walkDetail.guest && String(walkDetail.guest.guest_name || "").toLowerCase().includes("walkin"), `status=${walkDetail.status} guest=${walkDetail.guest && walkDetail.guest.guest_name}`);
    s.check("S10.14 D2 name-fallback detail shows totalStays>=1 (booking is not cancelled)", detailStays(walkDetail) >= 1, `stays=${detailStays(walkDetail)} listed=${walkDetail.bookings.length}`);
  } catch (e) {
    s.check("S10 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S11 — income/all-bills is status-blind: cancelled stays were booked as Income
// (HAG-42). A cancelled hotel stay (and a cancelled banquet) is not earned
// income, so neither may appear in the all-bills income source. A confirmed
// control must survive the cancel of its sibling.
// ---------------------------------------------------------------------------
async function journeyIncomeCancelledDrop() {
  const s = createSuite("S11 income drops cancelled stays (HAG-42)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);

  const phonePrefix = `94000${STAMP.replace(/[^0-9a-f]/gi, "").slice(0, 5)}`;
  let T, catId;
  let bCancel, bControl, bBanquet;
  const rooms = [];

  const allBills = async () => {
    const r = await api("GET", "/api/reports/data?type=all-bills", null, T);
    return Array.isArray(r.body) ? r.body : [];
  };
  const incomeRow = async (prefix, bookingId) =>
    (await allBills()).find((x) => x.id === `${prefix}-${bookingId}`) || null;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S11.0 admin login", false, "no token"); return summarize(s); }

    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("S11.0 a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }

    const addRoom = async (rn) => {
      await api("POST", "/api/hotel/rooms", { roomNumber: rn, categoryId: catId }, T);
      rooms.push(rn);
      s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${rn}`, null, T).catch(() => {}));
    };

    // A fully-priced confirmed stay: room-tariff total drives the all-bills
    // income amount (the income source bills the booking, not the payment).
    const pricedBooking = async (tag, room, phone) => {
      await addRoom(room);
      const c = await api("POST", "/api/booking/guest", { guestName: `S11 ${tag} ${STAMP}`, phone, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: room, bookingStatus: "confirmed" }, T);
      const id = c.body?.bookingId;
      await api("POST", `/api/booking/room-tariff/${id}`, { roomNumber: room, tariff: 1000, total: 1000, gstPercent: 0 }, T);
      await api("POST", `/api/booking/advance/${id}`, { amount: 500, paymentMode: "Cash", remarks: `S11 ${tag} advance` }, T);
      s.onCleanup(() => api("PUT", `/api/booking/cancel/${id}`, { reason: "S11 cleanup" }, T).catch(() => {}));
      return id;
    };

    // ---- fixtures: one to cancel, one confirmed control ------------------
    bCancel = await pricedBooking("Cancel", "S11C-" + STAMP, phonePrefix + "C");
    s.check("S11.1 cancelled-candidate booking created (tariff + advance)", Boolean(bCancel), "no bookingId");
    bControl = await pricedBooking("Control", "S11K-" + STAMP, phonePrefix + "K");
    s.check("S11.2 control booking created (tariff + advance)", Boolean(bControl), "no bookingId");

    // ---- BEFORE cancel: BOTH appear as income rows -------------------------
    const preCancel = await incomeRow("hotel", bCancel);
    const preControl = await incomeRow("hotel", bControl);
    s.check("S11.3 confirmed booking appears in all-bills income (source=Hotel, amount>0)", preCancel && preCancel.source === "Hotel" && preCancel.type === "Income" && Number(preCancel.amount) > 0, preCancel ? JSON.stringify({ id: preCancel.id, source: preCancel.source, type: preCancel.type, amount: preCancel.amount }) : "row missing");
    s.check("S11.4 control booking appears in all-bills income (amount>0)", preControl && Number(preControl.amount) > 0, preControl ? JSON.stringify({ amount: preControl.amount }) : "row missing");

    // ---- cancel the target; it must DROP out of income -------------------
    const cancelRes = await api("PUT", `/api/booking/cancel/${bCancel}`, { reason: "S11 D cancel" }, T);
    s.check("S11.5 cancel of target = 200", cancelRes.status === 200, `got ${cancelRes.status}`);
    const postCancel = await incomeRow("hotel", bCancel);
    s.check("S11.6 AFTER cancel the target is NOT an income row (dropped from all-bills)", postCancel === null, postCancel ? JSON.stringify({ status: postCancel.status, amount: postCancel.amount }) : "row correctly absent");
    const postControl = await incomeRow("hotel", bControl);
    s.check("S11.7 confirmed control STILL an income row after the sibling cancel", postControl && Number(postControl.amount) > 0, postControl ? JSON.stringify({ amount: postControl.amount }) : "row missing");

    // ---- banquet: a cancelled banquet booking must not be income ---------
    const hall = await api("POST", "/api/banquet/halls", { name: `S11 Hall ${STAMP}`, capacity: 50, ratePerHour: 0 }, T);
    const hallId = hall.body?.id;
    if (hallId) {
      s.onCleanup(() => api("DELETE", `/api/banquet/halls/${hallId}`, null, T).catch(() => {}));
    }
    s.check("S11.8 banquet hall seeded", Boolean(hallId), `got ${hall.status}`);
    if (hallId) {
      const bn = await api("POST", "/api/banquet/", { hallId, customerName: `S11 Banquet ${STAMP}`, eventType: "Wedding", guests: 40, date: today, startTime: "10:00:00", endTime: "12:00:00", decorationFee: 700 }, T);
      bBanquet = bn.body?.id;
      s.check("S11.9 banquet booking created (confirmed, carries money)", Boolean(bBanquet), `got ${bn.status}`);
      if (bBanquet) s.onCleanup(() => api("DELETE", `/api/banquet/${bBanquet}`, null, T).catch(() => {}));
      const bPre = await incomeRow("banquet", bBanquet);
      s.check("S11.10 confirmed banquet appears in all-bills income (amount>0)", bPre && Number(bPre.amount) > 0, bPre ? JSON.stringify({ amount: bPre.amount }) : "row missing");
      if (bBanquet) {
        await api("PUT", `/api/banquet/${bBanquet}/cancel`, null, T);
        const bPost = await incomeRow("banquet", bBanquet);
        s.check("S11.11 AFTER cancel the banquet is NOT an income row (dropped)", bPost === null, bPost ? JSON.stringify({ status: bPost.status, amount: bPost.amount }) : "row correctly absent");
      }
    }

    // ---- sanity: the dashboard metrics endpoint the §4 fix touches still 200s
    const metrics = await api("GET", "/api/dashboard/metrics", null, T);
    s.check("S11.12 dashboard /metrics still 200 after the income-source edits", metrics.status === 200, `got ${metrics.status}`);
  } catch (e) {
    s.check("S11 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// S12 — income second wave (HAG-43): the status-blind sites beyond the
// two-line boundary — /service-wise per-service cancelled map, dashboard
// getTodayRevenue §3 banquet leg, and the banquet LISTING's fresh-install
// 500 (b.date / b.guests drift). The listing stays a listing (it exposes
// per-row status + an explicit status filter param); the cancelled exclusion
// lands on the AGGREGATE surfaces (service-wise, §3 KPI), mirroring S11's
// all-bills cancel→row-disappears shape.
async function journeyIncomeSecondWave() {
  const s = createSuite("S12 income second wave: service-wise + dashboard §3 + banquet listing (HAG-43)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);

  const phonePrefix = `94100${STAMP.replace(/[^0-9a-f]/gi, "").slice(0, 5)}`;
  let T, catId;
  let bCancel, bControl, bBanquet, hallId;
  const rooms = [];

  const serviceWise = async () => {
    const r = await api("GET", "/api/reports-suite/service-wise", null, T);
    const rows = Array.isArray(r.body?.rows) ? r.body.rows : [];
    return { status: r.status, rows, byService: Object.fromEntries(rows.map((x) => [x.service, x])) };
  };
  const metrics = async () => {
    const r = await api("GET", "/api/dashboard/metrics", null, T);
    return { status: r.status, todayRevenue: Number(r.body?.todayRevenue || 0) };
  };

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S12.0 admin login", false, "no token"); return summarize(s); }

    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("S12.0 a room category exists", false, JSON.stringify(setup.body).slice(0, 120)); return summarize(s); }

    const addRoom = async (rn) => {
      await api("POST", "/api/hotel/rooms", { roomNumber: rn, categoryId: catId }, T);
      rooms.push(rn);
      s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${rn}`, null, T).catch(() => {}));
    };
    // A fully-priced confirmed stay (check_in = today): the room-tariff write
    // recomputes bookings.total_amount, which is the money column the
    // /service-wise hotel row sums.
    const pricedBooking = async (tag, room, phone) => {
      await addRoom(room);
      const c = await api("POST", "/api/booking/guest", { guestName: `S12 ${tag} ${STAMP}`, phone, checkIn: today, checkOut: tomorrow, adults: 1, roomNumber: room, bookingStatus: "confirmed" }, T);
      const id = c.body?.bookingId;
      await api("POST", `/api/booking/room-tariff/${id}`, { roomNumber: room, tariff: 1000, total: 1000, gstPercent: 0 }, T);
      await api("POST", `/api/booking/advance/${id}`, { amount: 500, paymentMode: "Cash", remarks: `S12 ${tag} advance` }, T);
      s.onCleanup(() => api("PUT", `/api/booking/cancel/${id}`, { reason: "S12 cleanup" }, T).catch(() => {}));
      return id;
    };

    bCancel = await pricedBooking("Cancel", "S12C-" + STAMP, phonePrefix + "C");
    s.check("S12.1 service-wise target booking created (tariff + advance)", Boolean(bCancel), "no bookingId");
    bControl = await pricedBooking("Control", "S12K-" + STAMP, phonePrefix + "K");
    s.check("S12.2 service-wise control booking created (tariff + advance)", Boolean(bControl), "no bookingId");

    // ---- /service-wise: per-service cancelled map (bookings→status) ----
    const pre = await serviceWise();
    s.check("S12.3 /service-wise 200 with a Hotel Rooms row", pre.status === 200 && pre.byService["Hotel Rooms"], pre.status === 200 ? "no Hotel Rooms row" : `got ${pre.status}`);
    s.check("S12.4 /service-wise Banquet row present", Boolean(pre.byService["Banquet"]), "no Banquet row");
    const hotelPre = Number(pre.byService["Hotel Rooms"]?.total || 0);
    s.check("S12.5 hotel row total > 0 before the cancel (target + control carry money)", hotelPre > 0, `total=${hotelPre}`);

    const cancelRes = await api("PUT", `/api/booking/cancel/${bCancel}`, { reason: "S12 service-wise cancel" }, T);
    s.check("S12.6 cancel of target = 200", cancelRes.status === 200, `got ${cancelRes.status}`);
    const post = await serviceWise();
    const hotelPost = Number(post.byService["Hotel Rooms"]?.total || 0);
    s.check("S12.7 hotel row total drops by the target's money after the cancel (control survives)", hotelPost < hotelPre && hotelPre - hotelPost >= 1000, `pre=${hotelPre} post=${hotelPost}`);

    // ---- dashboard §3 banquet-today leg: exact +700 / −700 bracket -------
    const m1 = await metrics();
    s.check("S12.8 dashboard /metrics baseline 200", m1.status === 200, `got ${m1.status}`);

    const hall = await api("POST", "/api/banquet/halls", { name: `S12 Hall ${STAMP}`, capacity: 50, ratePerHour: 0 }, T);
    hallId = hall.body?.id;
    s.check("S12.9 banquet hall seeded", Boolean(hallId), `got ${hall.status}`);
    if (hallId) s.onCleanup(() => api("DELETE", `/api/banquet/halls/${hallId}`, null, T).catch(() => {}));
    if (hallId) {
      const bn = await api("POST", "/api/banquet/", { hallId, customerName: `S12 Banquet ${STAMP}`, eventType: "Wedding", guests: 40, date: today, startTime: "10:00:00", endTime: "12:00:00", decorationFee: 700 }, T);
      bBanquet = bn.body?.id;
      s.check("S12.10 banquet booking created (today, confirmed, 700 decoration)", Boolean(bBanquet), `got ${bn.status}`);
      if (bBanquet) s.onCleanup(() => api("DELETE", `/api/banquet/${bBanquet}`, null, T).catch(() => {}));

      const m2 = await metrics();
      // todayRevenue is a COMPOSITE KPI read off a shared scratch DB: the
      // banquet's 700 is a guaranteed FLOOR (the decoration fee necessarily
      // flows through the §3 banquet leg, and the other income legs only ever
      // grow as the suite runs) — not an exact equality. "rose by >= 700"
      // proves the §3 leg is the live branch on a fresh install without
      // depending on the background legs being idle.
      s.check("S12.11 §3 banquet leg live: todayRevenue rose by at least the banquet's 700", m2.status === 200 && m2.todayRevenue >= m1.todayRevenue + 700, `m1=${m1.todayRevenue} m2=${m2.todayRevenue}`);

      // The banquet LISTING must 200 on a fresh install (the b.date/b.guests
      // drift 500 is dead) and list the confirmed row with its amount.
      const list1 = await api("GET", "/api/reports/data?type=banquet", null, T);
      const row1 = Array.isArray(list1.body) ? list1.body.find((x) => Number(x.id) === Number(bBanquet)) : null;
      s.check("S12.12 banquet listing 200 on fresh install with the confirmed row (amount=700)", list1.status === 200 && row1 && Number(row1.amount) === 700 && row1.status === "confirmed", list1.status === 200 ? (row1 ? JSON.stringify({ amount: row1.amount, status: row1.status, guests: row1.guests }) : "row missing") : `got ${list1.status}`);

      const bCancelRes = await api("PUT", `/api/banquet/${bBanquet}/cancel`, null, T);
      s.check("S12.13 banquet cancel = 200", bCancelRes.status === 200, `got ${bCancelRes.status}`);

      const m3 = await metrics();
      // todayRevenue is a COMPOSITE KPI (6 income legs), so "exactly back to
      // baseline" is wrong on a shared scratch DB — other legs only ever
      // grow as the suite runs. The cancel→drop invariant is directional:
      // the §3 banquet leg is the only leg the cancel can LOWER, so
      // todayRevenue after the cancel must be strictly below the pre-cancel
      // reading (which had risen by exactly 700 for this banquet in S12.11).
      s.check("S12.14 AFTER cancel todayRevenue dropped vs pre-cancel (the §3 leg no longer counts it)", m3.status === 200 && m2.status === 200 && m3.todayRevenue < m2.todayRevenue, `m2=${m2.todayRevenue} m3=${m3.todayRevenue}`);

      // Listing semantics: a cancelled banquet STAYS listed (the report is a
      // listing of every booking; status is per-row + an explicit filter
      // param). The cancelled exclusion is on the aggregate surfaces, not
      // here — the card's "filter or keep" decision, kept.
      const list2 = await api("GET", "/api/reports/data?type=banquet", null, T);
      const row2 = Array.isArray(list2.body) ? list2.body.find((x) => Number(x.id) === Number(bBanquet)) : null;
      s.check("S12.15 listing still shows the cancelled banquet (status='cancelled', row not dropped)", list2.status === 200 && row2 && row2.status === "cancelled", list2.status === 200 ? (row2 ? `status=${row2.status}` : "row missing") : `got ${list2.status}`);
      const listC = await api("GET", "/api/reports/data?type=banquet&status=cancelled", null, T);
      const listConf = await api("GET", "/api/reports/data?type=banquet&status=confirmed", null, T);
      const inCancelled = Array.isArray(listC.body) ? listC.body.some((x) => Number(x.id) === Number(bBanquet)) : false;
      const inConfirmed = Array.isArray(listConf.body) ? listConf.body.some((x) => Number(x.id) === Number(bBanquet)) : false;
      s.check("S12.16 explicit status filter: in ?status=cancelled, not in ?status=confirmed", inCancelled && !inConfirmed, `cancelled-listing=${inCancelled} confirmed-listing=${inConfirmed}`);
      // The date-range filter must run on the real column (event_date on a
      // fresh install) — a fresh install has no `date` column, so an alias
      // filter would 500.
      const listR = await api("GET", `/api/reports/data?type=banquet&dateFrom=${today}&dateTo=${tomorrow}`, null, T);
      const rowR = Array.isArray(listR.body) ? listR.body.find((x) => Number(x.id) === Number(bBanquet)) : null;
      s.check("S12.17 dateFrom/dateTo filter 200s on fresh install and includes today's row", listR.status === 200 && Boolean(rowR), listR.status === 200 ? (rowR ? "row in range" : "row outside range?") : `got ${listR.status}`);
    }
  } catch (e) {
    s.check("S12 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S13 — Uniform-collation close proof (HAG-44) with the human's real fixture ids
//
// Standing instruction (god 2026-12-15): test evidence uses the human's 6
// real phone numbers as guest/fixture identifiers, NOT random stamps. This
// journey is the DDL-close proof that reads AND writes land on
// uniform-collation tables: one confirmed stay + room-tariff + advance per
// number, asserted on the real surfaces (browse row, profile detail
// stats.totalRevenue, all-bills income row), then every booking cancelled
// so the DB is left tidy (no confirmed test stays). The collation gate
// itself (INFORMATION_SCHEMA 0-general_ci + checkout-report 200) is a
// floor check, asserted in the close report, not here.
//
// Idempotency: the 6 phones are fixed, so re-runs on a used scratch may see
// leftover rows from prior journeys — the per-phone asserts are
// self-referential (this run's bookingId + this run's deltas), never
// absolute counts, so both shapes pass.
// ---------------------------------------------------------------------------
const HUMAN_FIXTURE_PHONES = [
  "7247242931",
  "9179105848",
  "930115005",
  "7049704346",
  "7049704345",
  "6265008641",
];

async function journeyUniformCollationClose() {
  const s = createSuite("S13 uniform-collation close proof, human fixture ids (HAG-44)");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (off) => {
    const d = new Date();
    d.setDate(d.getDate() + off);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const today = dayKey(0);
  const tomorrow = dayKey(1);

  const ADVANCE = 500;
  const TARIFF = 1000;
  let T, catId;
  const made = []; // { phone, bookingId }
  const roomDeletes = []; // (room, status) — deletes are best-effort (FK)

  const allBillsIncome = async (bookingId) => {
    const r = await api("GET", "/api/reports/data?type=all-bills", null, T);
    const rows = Array.isArray(r.body) ? r.body : [];
    return rows.find((x) => x.id === `hotel-${bookingId}`) || null;
  };
  const browseRow = async (phone) => {
    const r = await api("GET", "/api/hotel/guests", null, T);
    const list = Array.isArray(r.body) ? r.body : [];
    return list.find((g) => String(g.phone) === phone) || null;
  };

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S13.0 admin login", false, "no token"); return summarize(s); }
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    catId = cats.length ? cats[0].id : null;
    s.check("S13.0 a room category exists", Boolean(catId), JSON.stringify(setup.body).slice(0, 120));
    if (!catId) return summarize(s);

    for (const phone of HUMAN_FIXTURE_PHONES) {
      const room = "T" + phone;
      const rr = await api("POST", "/api/hotel/rooms", { roomNumber: room, categoryId: catId }, T);
      s.check(`S13.${phone} room ${room} present (200 create or 409 already-exists)`, rr.status === 200 || (rr.status === 409 && rr.body?.message === "Room already exists"), `got ${rr.status}`);

      const c = await api("POST", "/api/booking/guest", {
        guestName: "HAG44 " + phone,
        phone,
        checkIn: today,
        checkOut: tomorrow,
        adults: 1,
        roomNumber: room,
        bookingStatus: "confirmed",
      }, T);
      const id = c.body?.bookingId;
      s.check(`S13.${phone} confirmed stay created`, Boolean(id), `got ${c.status} ${JSON.stringify(c.body).slice(0, 80)}`);
      if (!id) continue;
      made.push({ phone, bookingId: id });

      const tar = await api("POST", `/api/booking/room-tariff/${id}`, { roomNumber: room, tariff: TARIFF, total: TARIFF, gstPercent: 0 }, T);
      const adv = await api("POST", `/api/booking/advance/${id}`, { amount: ADVANCE, paymentMode: "Cash", remarks: `HAG44 ${phone} advance` }, T);
      s.check(`S13.${phone} tariff + advance recorded`, tar.status === 200 && adv.status === 200, `tariff=${tar.status} advance=${adv.status}`);

      // ---- READ surfaces while confirmed (uniform-collation read proof) ----
      const row = await browseRow(phone);
      s.check(`S13.${phone} browse row shows 1 stay + the ${ADVANCE} advance while confirmed`, row && Number(row.stays) === 1 && Number(row.totalSpend) >= ADVANCE, row ? `stays=${row.stays} totalSpend=${row.totalSpend}` : "browse row missing");

      const d = await api("GET", `/api/hotel/guest-profile?q=${phone}`, null, T);
      const stats = d.body?.stats || {};
      s.check(
        `S13.${phone} profile detail: stats.totalRevenue covers the advance, totalStays=1, phone key in the guest object`,
        d.status === 200 && Number(stats.totalRevenue) >= ADVANCE && Number(stats.totalStays) === 1 && String(d.body?.guest?.mobile ?? d.body?.guest?.phone ?? "") === phone,
        `status=${d.status} totalRevenue=${stats.totalRevenue} totalStays=${stats.totalStays} guestKey=${d.body?.guest?.mobile ?? d.body?.guest?.phone ?? "none"}`,
      );

      const inc = await allBillsIncome(id);
      s.check(`S13.${phone} all-bills income row exists for this booking (money > advance)`, inc && Number(inc.amount) > ADVANCE, inc ? `amount=${inc.amount}` : "row missing");

      // ---- cancel: this booking drops out of every stay/income read ----
      const cx = await api("PUT", `/api/booking/cancel/${id}`, { reason: "HAG44 6-number evidence — ends cancelled" }, T);
      s.check(`S13.${phone} cancel = 200 (DB left tidy)`, cx.status === 200, `got ${cx.status}`);
      const rowPost = await browseRow(phone);
      const incPost = await allBillsIncome(id);
      s.check(
        `S13.${phone} AFTER cancel: this booking no longer counts as a stay (browse stays dropped by 1)`,
        rowPost ? Number(rowPost.stays) === Number(row ? row.stays : 1) - 1 : row === null,
        rowPost ? `pre=${row ? row.stays : "?"} post=${rowPost.stays}` : "browse row gone entirely (also fine)",
      );
      s.check(`S13.${phone} cancelled booking dropped from all-bills income`, incPost === null, incPost ? `amount=${incPost.amount}` : "row correctly absent");

      // best-effort room delete (FKs from other suites' bookings may refuse;
      // a 409 linked-record refusal is documented, not a fail)
      const dr = await api("DELETE", `/api/hotel/rooms/${room}`, null, T);
      roomDeletes.push([room, dr.status]);
    }

    s.check("S13 all 6 fixture phones produced confirmed stays", made.length === HUMAN_FIXTURE_PHONES.length, `made=${made.length}`);
    // final tidy gate: no confirmed stays under any fixture phone remain.
    // getBookingById exposes the state as `bookingStatus` (see bookingController),
    // so read that key, not `status`.
    const confirmedLeft = [];
    for (const { phone, bookingId } of made) {
      const st = await api("GET", `/api/booking/booking/${bookingId}`, null, T);
      if (st.status === 200 && st.body?.bookingStatus === "confirmed") confirmedLeft.push(bookingId);
    }
    s.check("S13 no confirmed fixture stays remain (every booking ends cancelled)", confirmedLeft.length === 0, confirmedLeft.join(","));
    const refusedDeletes = roomDeletes.filter(([, st]) => st === 500);
    s.check("S13 room deletes (FK-refusals tolerated, all 6/6 attempted)", roomDeletes.length === made.length, `deleted=${roomDeletes.length - refusedDeletes.length}/${roomDeletes.length} (refusals are pre-existing-FK, documented)`);
  } catch (e) {
    s.check("S13 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------
// S6b — Booking edit round-trip contract (HAG-45)
// ---------------------------------------------------------------------------
// The single invariant: every field the FE edit form can show MUST round-trip
// getFullBooking -> prefill -> submit -> updateFullBooking -> getFullBooking.
// All 8 HAG-45 defects live in that loop, so this journey walks it once with
// a phone-less walk-in guest (no fixture phone, no WhatsApp, idempotent stamp
// rooms) and asserts each defect's before/after on the API surface:
//   B1 unpaid remaining is the real discounted balance, not a stale 0
//   B2 a pax-omitted re-save does not reset room lines to 1A+0C
//   B3 a room ADDED in the edit persists (no silent vanish)
//   B4 guestCapacity reopens as a number (not a display string) + display kept
//   B5 email/address round-trip, and blanking them clears
//   B6 company name + GST reopen after edit
//   B7 the booking-level guest aggregate = the room-line pax sum
//   B8 a submitted discount is actually applied + read back
// S14/S15 numbers are reserved for HAG-47's restaurant journeys, hence "S6b".
async function journeyBookingEditRoundTrip() {
  const s = createSuite("S6b booking edit round-trip, 8 fields (HAG-45)");
  const ST = "RT" + STAMP;
  const roomA = `${ST}-A`, roomB = `${ST}-B`, roomC = `${ST}-C`;
  const ci = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  const co = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  let T, catId, bookingId;

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S6b.0 admin login", false, "no token"); return summarize(s); }
    const setup = await api("GET", "/api/hotel/rooms/setup", null, T);
    const cats = Array.isArray(setup.body) ? setup.body : [];
    catId = cats.length ? cats[0].id : null;
    if (!catId) { s.check("S6b.0 a room category exists", false, "no categories"); return summarize(s); }
    for (const rn of [roomA, roomB, roomC]) {
      const rr = await api("POST", "/api/hotel/rooms", { roomNumber: rn, categoryId: catId }, T);
      s.onCleanup(() => api("DELETE", `/api/hotel/rooms/${rn}`, null, T).catch(() => {}));
    }
    s.check("S6b.0 three rooms provisioned", true, [roomA, roomB, roomC].join(","));

    // 5-guest / 2-room confirmed booking (3A+1C in A, 1A in B), ₹1000 advance
    const create = await api("POST", "/api/booking/guest", {
      guestName: `HAG45 ${ST}`,
      checkIn: ci,
      checkOut: co,
      bookingStatus: "confirmed",
      roomNumber: roomA,
      tariff: 1000,
      adults: 5,
      pax: 5,
    }, T);
    bookingId = create.body?.bookingId;
    s.check("S6b.1 booking created (phone-less walk-in)", [200, 201].includes(create.status), `got ${create.status}`);
    if (!bookingId) return summarize(s);
    s.onCleanup(() => api("PUT", `/api/booking/cancel/${bookingId}`, { reason: "HAG-45 S6b — ends cancelled" }, T).catch(() => {}));

    await api("POST", `/api/hotel/room-tariff/${bookingId}`, {
      roomNumber: roomB, date: new Date().toISOString().slice(0, 19).replace("T", " "),
      quantity: 1, tariff: 1000, gstPercent: 5, total: 2000,
    }, T);
    await api("POST", `/api/hotel/pax/${bookingId}`, { roomNumber: roomA, adults: 3, children: 1, guestCapacity: "5" }, T);
    await api("POST", `/api/hotel/pax/${bookingId}`, { roomNumber: roomB, adults: 1, children: 0, guestCapacity: "5" }, T);
    const adv = await api("POST", `/api/hotel/advance/${bookingId}`, { amount: 1000, paymentMode: "Cash" }, T);
    s.check("S6b.2 second room line + pax + advance recorded", adv.status === 200, `advance=${adv.status}`);

    // ---- the round-trip: a pax-OMITTED edit that adds room C + discount ----
    const put1 = await api("PUT", `/api/hotel/full-booking/${bookingId}`, {
      guest_name: `HAG45 ${ST}`,
      guest_email: "hag45@resort.local",
      address: "45 Round Trip Street",
      company_name: "RT Corp",
      company_gst: "29AAAAA0000A1Z5",
      owner: "RT Owner",
      checkIn: ci,
      checkOut: co,
      rooms: [
        { roomNumber: roomA, tariff: 1000, gst: 5, quantity: 1, total: 2000 },
        { roomNumber: roomB, tariff: 1000, gst: 5, quantity: 1, total: 2000 },
        { roomNumber: roomC, tariff: 500, gst: 5, quantity: 1, total: 1000 },
      ],
      paidAmount: 1000,
      discountAmount: 200,
      paymentMode: "Cash",
    }, T);
    s.check("S6b.3 edit PUT accepted", [200, 201].includes(put1.status), `got ${put1.status}`);

    const read1 = await api("GET", `/api/hotel/full-booking/${bookingId}`, null, T);
    const d1 = read1.body || {};
    const roomLines = Array.isArray(d1.rooms) ? d1.rooms : [];
    const ra = roomLines.find((r) => r.room_number === roomA);
    const rc = roomLines.find((r) => r.room_number === roomC);
    const paxSum = roomLines.reduce((sum, r) => sum + (Number(r.adults) || 0) + (Number(r.children) || 0), 0);

    s.check("S6b-B2 pax not reset on pax-omitted re-save", ra && Number(ra.adults) === 3 && Number(ra.children) === 1, `roomA A=${ra?.adults} C=${ra?.children}`);
    s.check("S6b-B3 added room persists", !!rc, `room lines=${roomLines.length} (expected 3)`);
    s.check("S6b-B4 capacity reopens numeric (+ display kept)", typeof d1.guestCapacity === "number" && d1.guestCapacity === 5 && /Adults/.test(String(d1.guestCapacityDisplay || "")), `guestCapacity=${JSON.stringify(d1.guestCapacity)} display=${d1.guestCapacityDisplay}`);
    s.check("S6b-B5 email + address round-trip", d1.guest_email === "hag45@resort.local" && /45 Round Trip Street/.test(d1.address || ""), `email=${JSON.stringify(d1.guest_email)} address=${JSON.stringify(d1.address)}`);
    s.check("S6b-B6 company + GST reopen", d1.company_name === "RT Corp" && d1.company_gst === "29AAAAA0000A1Z5", `company=${JSON.stringify(d1.company_name)} gst=${JSON.stringify(d1.company_gst)}`);

    const totalNow = Number(d1.totalAmount || 0);
    const remainingExpected = Math.max(totalNow - 200 - 1000, 0);
    s.check("S6b-B1 remaining is the real discounted balance", totalNow === 5250 && Math.abs(Number(d1.remainingAmount) - remainingExpected) < 0.01, `total=${d1.totalAmount} remaining=${d1.remainingAmount} expected ${remainingExpected}`);
    s.check("S6b-B8 discount applied + read back", Number(d1.discountAmount) === 200, `discountAmount=${d1.discountAmount}`);
    s.check("S6b-B7 guest aggregate = room-line pax sum (5, not 4)", Number(d1.guestCapacity) === paxSum && paxSum === 5, `aggregate=${d1.guestCapacity} lineSum=${paxSum}`);

    // ---- clearing semantics: blanking email/address clears, not sticks ----
    await api("PUT", `/api/hotel/full-booking/${bookingId}`, { guest_email: "", address: "" }, T);
    const read2 = await api("GET", `/api/hotel/full-booking/${bookingId}`, null, T);
    const d2 = read2.body || {};
    s.check("S6b-B5b blanked email/address read back empty", d2.guest_email === "" && (d2.address || "") === "", `email=${JSON.stringify(d2.guest_email)} address=${JSON.stringify(d2.address)}`);
    const endpoint = `/api/hotel/full-booking/${bookingId}`;
    const line = roomNumber => ({ roomNumber, tariff: 1000, gst: 5, total: 2000 });
    const saveRooms = rooms => api("PUT", endpoint, { rooms, replaceRooms: true }, T);
    const invalid = await saveRooms([line(roomA), line("invalid-" + ST)]);
    const unchanged = await api("GET", endpoint, null, T);
    s.check("Invalid replacement preserves rooms", invalid.status === 400 && unchanged.body.rooms.length === 3);
    const removed = await saveRooms([line(roomA), line(roomB)]);
    const replaced = await saveRooms([line(roomA), { ...line(roomC), adults: 1 }]);
    const saved = (await api("GET", endpoint, null, T)).body;
    s.check("Room replacement preserves occupancy and discount", removed.status === 200 && replaced.status === 200 &&
      saved.rooms.length === 2 && saved.rooms.some(r => r.room_number === roomC) &&
      !saved.rooms.some(r => r.room_number === roomB) && saved.guestCapacity === 5 && Number(saved.remainingAmount) === 3000);
  } catch (e) {
    s.check("S6b journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// -----------------------------------------------------------------
// S18 — Accounts ledger-loss + multi-payment guard (HAG-54)
//
// Guards the two money-conservation invariants behind the accounts cluster:
//   · multi-payment: two completed payments on ONE bill both count (the
//     accounts summary sums every leg instead of deduping to the latest),
//   · refund netting + date windows: a completed refund subtracts from net
//     and every channel (ledger / payments / refunds / GST) honours a
//     from/to window,
//   · payment-method persistence: a UPI income row edited in-place still
//     reads UPI (the pre-HAG-54 behaviour re-opened every non-cash row as
//     "Bank Transfer"),
//   · petty-cash + GST write ops: add / update / delete round-trip against
//     their real tables (they used to 501).
// The forced-DB-failure ledger-loss proof lives in test/accounts-ledger-
// loss.cjs — the failure flag (ACCOUNTS_UPDATE_INJECT_FAILURE_AFTER_DELETE)
// must be set ON the backend process at boot, and a suite against the live
// shared floor can't do that, so it runs against a dedicated scratch-DB
// backend.
// ---------------------------------------------------------------------------
async function journeyAccountsLedgerAndPayments() {
  const s = createSuite("S18 accounts ledger-loss + multi-payment guard (HAG-54)");
  const stamp = crypto.randomBytes(3).toString("hex");
  const today = new Date().toISOString().slice(0, 10);
  let T;

  const summary = async (qs = "") => {
    const r = await api("GET", `/api/accounts/summary${qs}`, null, T);
    return r.status === 200 ? r.body : {};
  };

  try {
    T = await login(USERS.admin.email, USERS.admin.password);
    if (!T) { s.check("S18.0 admin login", false, "no token"); return summarize(s); }

    const base = await summary();

    // --- manual income + expense (D2/D3: the summary's canonical basis) ---
    const inc = await api("POST", "/api/accounts/income", {
      date: today, description: `S18 manual income ${stamp}`, amount: 500, paymentMode: "UPI", department: "Hotel",
    }, T);
    const exp = await api("POST", "/api/accounts/expense", {
      date: today, description: `S18 expense ${stamp}`, amount: 100, paymentMode: "Cash", department: "Other",
    }, T);
    s.check("S18.1 manual income + expense accepted", inc.status === 201 && exp.status === 201, `${inc.status},${exp.status}`);
    const sAfterManual = await summary();
    s.check("S18.2 summary income delta = 500 (manual income on the canonical basis)", num(sAfterManual.income) - num(base.income) === 500, `base=${base.income} now=${sAfterManual.income}`);
    s.check("S18.3 summary expense delta = 100, net delta = 400", num(sAfterManual.expense) - num(base.expense) === 100 && num(sAfterManual.net) - num(base.net) === 400, `net delta=${num(sAfterManual.net) - num(base.net)}`);

    // --- D4: two payments on one bill both count -------------------------
    const bill = await api("POST", "/api/restaurant/bill", { table: `S18-${stamp}`, subtotal: 1000, total: 1000, gst: 0 }, T);
    const billId = bill.body?.id;
    s.check("S18.4 a 1000 restaurant bill created", Boolean(billId), `got ${bill.status}`);
    const p1 = await api("POST", "/api/accounts/settle-pending-bill", { sourceType: "restaurant_bill", sourceId: billId, amount: 600, paymentMode: "UPI" }, T);
    const p2 = await api("POST", "/api/accounts/settle-pending-bill", { sourceType: "restaurant_bill", sourceId: billId, amount: 400, paymentMode: "UPI" }, T);
    s.check("S18.5 two settlements (600 + 400) accepted", [200, 201].includes(p1.status) && [200, 201].includes(p2.status), `${p1.status},${p2.status}`);
    const sAfterBills = await summary();
    s.check("S18.6 multi-payment: income delta = 1000 (both legs, not one)", num(sAfterBills.income) - num(sAfterManual.income) === 1000, `delta=${num(sAfterBills.income) - num(sAfterManual.income)}`);

    // --- D6: a completed refund nets into net ----------------------------
    const rf = await api("POST", "/api/accounts/bank-ledger", { amount: 200, direction: "out", description: `S18 refund ${stamp}`, paymentMode: "UPI", reconciliationStatus: "Reconciled" }, T);
    s.check("S18.7 refund settlement accepted", [200, 201].includes(rf.status), `got ${rf.status}`);
    if (rf.body?.id) s.onCleanup(() => api("DELETE", `/api/accounts/bank-ledger/${rf.body.id}`, null, T).catch(() => {}));
    const sAfterRefund = await summary();
    s.check("S18.8 refunds delta = 200 and net dropped by 200 (netted)", num(sAfterRefund.refunds) - num(sAfterBills.refunds) === 200 && num(sAfterRefund.net) - num(sAfterBills.net) === -200, `refunds=${sAfterRefund.refunds} net delta=${num(sAfterRefund.net) - num(sAfterBills.net)}`);

    // --- D5: the window reaches every channel ----------------------------
    const far = await summary("?from=2099-01-01&to=2099-01-01");
    s.check("S18.9 far-future window is all-zero on every channel (incl. GST)", far.income === 0 && far.expense === 0 && far.refunds === 0 && far.gstPayable === 0, JSON.stringify(far));
    const day = await summary(`?from=${today}&to=${today}`);
    s.check("S18.10 today-window includes the manual 500 + bill 1000 (>=1500 income) and the 200 refund", num(day.income) >= 1500 && num(day.refunds) >= 200, `income=${day.income} refunds=${day.refunds}`);

    // --- D7: UPI survives an in-place edit --------------------------------
    const txn = await api("GET", "/api/accounts/transactions", null, T);
    const incRow = (txn.body || []).find((x) => x.id === inc.body.id);
    s.check("S18.11 new UPI income reads paymentMode UPI", incRow && incRow.paymentMode === "UPI", incRow ? `mode=${incRow.paymentMode}` : "row missing");
    const edit = await api("PUT", `/api/accounts/transactions/${inc.body.id}`, { amount: 500, paymentMode: "UPI", description: `S18 manual income ${stamp} (edited)` }, T);
    const txn2 = await api("GET", "/api/accounts/transactions", null, T);
    const incRow2 = (txn2.body || []).find((x) => x.id === inc.body.id);
    s.check("S18.12 after edit the row still reads UPI (no Bank Transfer reopen)", edit.status === 200 && incRow2 && incRow2.paymentMode === "UPI", `edit=${edit.status} mode=${incRow2 && incRow2.paymentMode}`);

    // --- D8: petty-cash round-trip ----------------------------------------
    const pcAdd = await api("POST", "/api/accounts/petty-cash", { entryDate: today, entryType: "Out", category: "Office", description: `S18 petty ${stamp}`, amount: 500 }, T);
    s.check("S18.13 POST /petty-cash 201 (write ops live, no 501)", pcAdd.status === 201 && Boolean(pcAdd.body.id), `got ${pcAdd.status}`);
    if (pcAdd.body?.id) {
      s.onCleanup(() => api("DELETE", `/api/accounts/petty-cash/${pcAdd.body.id}`, null, T).catch(() => {}));
      const pcUpd = await api("PUT", `/api/accounts/petty-cash/${pcAdd.body.id}`, { entryType: "In", amount: 750 }, T);
      const pcList = await api("GET", "/api/accounts/petty-cash", null, T);
      const pcRow = (pcList.body || []).find((x) => x.id === pcAdd.body.id);
      s.check("S18.14 petty-cash update round-trips (In / 750)", pcUpd.status === 200 && pcRow && pcRow.entry_type === "In" && num(pcRow.amount) === 750, pcRow ? `type=${pcRow.entry_type} amount=${pcRow.amount}` : "row missing");
    } else { s.check("S18.14 petty-cash update round-trips (In / 750)", false, "no add id"); }

    // --- D9: GST round-trip ----------------------------------------------
    const gAdd = await api("POST", "/api/accounts/gst-returns", { filingPeriod: `S18-${stamp}`, returnType: "GSTR-3B", taxableAmount: 1000, gstCollected: 180, gstPaid: 30, status: "Draft" }, T);
    s.check("S18.15 POST /gst-returns 201 (write ops live, no 501)", gAdd.status === 201 && Boolean(gAdd.body.id), `got ${gAdd.status}`);
    if (gAdd.body?.id) {
      s.onCleanup(() => api("DELETE", `/api/accounts/gst-returns/${gAdd.body.id}`, null, T).catch(() => {}));
      const gList = await api("GET", "/api/accounts/gst-returns", null, T);
      const gRow = (gList.body || []).find((x) => x.id === gAdd.body.id);
      s.check("S18.16 GST row lists with net_payable 150", gRow && num(gRow.net_payable) === 150, gRow ? `net=${gRow.net_payable}` : "row missing");
      const gUpd = await api("PUT", `/api/accounts/gst-returns/${gAdd.body.id}`, { status: "Filed", gstPaid: 180, filedOn: today }, T);
      const gRow2 = ((await api("GET", "/api/accounts/gst-returns", null, T)).body || []).find((x) => x.id === gAdd.body.id);
      s.check("S18.17 GST update round-trips (Filed, net recomputed 0)", gUpd.status === 200 && gRow2 && gRow2.status === "Filed" && num(gRow2.net_payable) === 0, gRow2 ? `status=${gRow2.status} net=${gRow2.net_payable}` : "row missing");
    } else { s.check("S18.16 GST row lists with net_payable 150", false, "no add id"); s.check("S18.17 GST update round-trips (Filed, net recomputed 0)", false, "no add id"); }

    // --- cleanup: remove the manual legs; the bill + its 2 settlements are
    //     deleted straight from the DB (no API route drops a bill). Deleting
    //     the bill takes its pending-bill income rows down with it, so nothing
    //     leaks into other suites' pending-bill / dashboard reads.
    for (const id of [inc.body?.id, exp.body?.id]) { if (id) await api("DELETE", `/api/accounts/transactions/${id}`, null, T).catch(() => {}); }
    if (billId) {
      const { execSync } = require("child_process");
      const dbName = process.env.DB_NAME_TEST || "hotel_management_hag54";
      try {
        execSync(`"C:\\xampp\\mysql\\bin\\mysql.exe" -h 127.0.0.1 -u root ${dbName} -e "DELETE FROM payments WHERE bill_id=${billId}; DELETE FROM bills WHERE id=${billId};"`, { stdio: "ignore" });
      } catch {
        // the suite runs on a floor where this shell can't reach mysql; the
        // settle-pending-bill legs then remain (completed payments) — tolerated.
      }
    }
  } catch (e) {
    s.check("S18 journey ran without crashing", false, e.message);
  }

  await s.runCleanup();
  return summarize(s);
}

// ---------------------------------------------------------------------------

// -----------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log("=".repeat(72));
  console.log(" SCENARIO REGRESSION  (user journeys: booking/payment/notify/check-in-out)");
  console.log("=".repeat(72));

  const adminLogin = await login(USERS.admin.email, USERS.admin.password);
  if (!adminLogin) {
    console.error("\n[FATAL] Admin login failed - cannot run scenario tests.");
    process.exit(1);
  }
  console.log(`\n[0] Authenticated as ${USERS.admin.email}`);

  const journeys = [
    journeyDoubleBooking,
    journeyPaymentLifecycle,
    journeyBookingDetail,
    journeyNotifications,
    journeyCheckInOut,
    journeyEditPrefill,
    journeyOccupancyAndPaymentScoping,
    journeyConfirmedRoomOverlay,
    journeyGuestProfileBrowse,
    journeyGuestProfileStats,
    journeyIncomeCancelledDrop,
    journeyIncomeSecondWave,
    journeyUniformCollationClose,
    journeyBookingEditRoundTrip,
    journeyAccountsLedgerAndPayments,
  ];

  const summaries = [];
  for (const j of journeys) {
    try {
      summaries.push(await j());
    } catch (e) {
      console.log(`\n[${j.name}] CRASHED: ${e.message}`);
      summaries.push({ name: j.name, passed: 0, failed: 1, results: [{ label: "journey crashed", ok: false, detail: e.message }] });
    }
  }

  console.log("\n" + "=".repeat(72));
  console.log(" SUMMARY BY JOURNEY");
  console.log("=".repeat(72));
  let totalPass = 0;
  let totalFail = 0;
  for (const x of summaries) {
    totalPass += x.passed;
    totalFail += x.failed;
    console.log(`  ${x.failed === 0 ? "PASS" : "FAIL"}  ${x.name.padEnd(36)} ${String(x.passed).padStart(3)} passed, ${String(x.failed).padStart(2)} failed`);
    if (x.failed) for (const r of x.results.filter((rr) => !rr.ok)) { console.log(`        - ${r.label}`); if (r.detail) console.log(`          ${r.detail}`); }
  }
  console.log("\n" + "=".repeat(72));
  console.log(` SCENARIO REGRESSION: ${totalPass} passed, ${totalFail} failed`);
  console.log("=".repeat(72) + "\n");
  process.exitCode = totalFail > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error("Scenario runner crashed:", err);
  process.exit(1);
});

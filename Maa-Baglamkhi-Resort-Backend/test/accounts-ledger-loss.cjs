#!/usr/bin/env node
/**
 * HAG-54 D1 repro: a failed transaction EDIT must leave the ledger intact.
 *
 * The pre-HAG-54 updateTransaction DELETEd both transaction_entries legs and
 * re-inserted them with no transaction/rollback — a DB error between the two
 * (or the request dying after the DELETE) left the header with zero legs:
 * real money, gone from the books.
 *
 * This probe boots-side simulates that class of failure via the
 * backend's built-in fault flag and proves the new transactional edit rolls
 * back atomically:
 *
 *   1. Start a backend on a scratch DB WITH the flag:
 *        ACCOUNTS_UPDATE_INJECT_FAILURE_AFTER_DELETE=1 \
 *        NODE_ENV=test DB_NAME_TEST=hotel_management_<yours> \
 *        JWT_SECRET=... PORT=<yours> <muted boot>
 *   2. Run this probe against it:
 *        TEST_BASE_URL=http://127.0.0.1:<yours> node test/accounts-ledger-loss.cjs
 *
 * Expected: the PUT returns 500 and the entry dump before == after (legs
 * intact, header untouched). Without the flag the same journey is a no-op
 * success and the probe still passes (counts stay equal).
 */
const http = require("http");
const { execSync } = require("child_process");

const MYSQL = process.env.MYSQL_BIN || "C:\\xampp\\mysql\\bin\\mysql.exe";
const DB = process.env.DB_NAME_TEST || "hotel_management_hag54";
const BASE = process.env.TEST_BASE_URL || "http://127.0.0.1:5094";
const port = BASE.match(/:(\d+)$/)[1];

const req = (method, path, body, token) => new Promise((resolve) => {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = http.request({ hostname: "127.0.0.1", port, path, method, headers }, (res) => {
    let d = "";
    res.on("data", (c) => (d += c));
    res.on("end", () => { let p; try { p = JSON.parse(d); } catch { p = d; } resolve({ status: res.statusCode, body: p }); });
  });
  if (body) r.write(JSON.stringify(body));
  r.end();
});
const sql = (q) => execSync(`"${MYSQL}" -h 127.0.0.1 -u root ${DB} -N -e "${q}"`, { encoding: "utf8" }).trim();

(async () => {
  const login = await req("POST", "/api/auth/login", { email: "admin@resort.com", password: "password" });
  const T = login.body.token;
  if (!T) { console.error("login failed:", login.status, JSON.stringify(login.body).slice(0, 200)); process.exit(1); }

  const stamp = String(Date.now()).slice(-6);
  const today = new Date().toISOString().slice(0, 10);
  const created = await req("POST", "/api/accounts/income", {
    date: today, description: `HAG54 D1 proof ${stamp}`, amount: 500, paymentMode: "UPI", department: "Hotel",
  }, T);
  if (created.status !== 201) { console.error("could not create the txn:", created.status, JSON.stringify(created.body).slice(0, 200)); process.exit(1); }
  const id = created.body.id;

  const dump = () => sql(`SELECT COUNT(*) FROM transaction_entries WHERE transaction_id=${id}`);
  const dumpDetail = () => sql(`SELECT CONCAT(e.entry_type,' ',e.amount,' ',ca.name) FROM transaction_entries e JOIN chart_of_accounts ca ON ca.id=e.account_id WHERE e.transaction_id=${id} ORDER BY e.id`);
  const before = dump();
  const beforeDesc = sql(`SELECT description FROM transactions WHERE id=${id}`);
  console.log(`txn id=${id}  entries BEFORE: ${before}\n  ${dumpDetail()}`);

  const edit = await req("PUT", `/api/accounts/transactions/${id}`, { amount: 750, description: `HAG54 D1 proof ${stamp} edited` }, T);
  const flagged = process.env.ACCOUNTS_UPDATE_INJECT_FAILURE_AFTER_DELETE === "1";
  console.log(`edit -> ${edit.status} ${flagged ? "(forced 500 expected):" : "(normal success):"} ${JSON.stringify(edit.body).slice(0, 140)}`);
  if (flagged && edit.status !== 500) {
    console.error(`D1 REPRO: FAIL — the fault flag was set but the edit did not 500; is the running backend booted with the flag?`);
    process.exit(1);
  }

  const after = dump();
  console.log(`entries AFTER:  ${after} (intact: ${after === before})\n  ${dumpDetail()}`);
  const afterDesc = sql(`SELECT description FROM transactions WHERE id=${id}`);
  console.log(`header description (unchanged after a rolled-back edit): ${afterDesc} (was: ${beforeDesc})`);

  await req("DELETE", `/api/accounts/transactions/${id}`, null, T);

  const pass = after === before && (afterDesc === beforeDesc || !flagged);
  console.log(pass ? "D1 REPRO: PASS (ledger intact after the edit)" : "D1 REPRO: FAIL (ledger mutated)");
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error("probe crashed:", e); process.exit(1); });

const db = require("../config/db");
const completedPayments = require("./completedPayments");
const {round2} = require("./folioTotals");

const postedJournal = `t.id IN (SELECT transaction_id FROM transaction_entries
  GROUP BY transaction_id HAVING SUM(CASE WHEN entry_type='debit' THEN amount ELSE 0 END)
  = SUM(CASE WHEN entry_type='credit' THEN amount ELSE 0 END) AND COUNT(DISTINCT entry_type)=2)`;

// Operational payments and manual ledger entries are separate sources. Never
// count bills, invoices or the same reservation's cumulative advance again.
const movements = `
  SELECT p.created_at AS posted, pm.name AS mode,
    IF(p.payment_type='refund',0,p.amount) AS receipt,
    IF(p.payment_type='refund',p.amount,0) AS refund, 0 AS manual, 0 AS expense
  FROM ${completedPayments} p LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id
  UNION ALL
  SELECT t.transaction_date, t.payment_mode, 0, 0,
    IF(ca.type='revenue',IF(e.entry_type='credit',e.amount,-e.amount),0),
    IF(ca.type='expense',IF(e.entry_type='debit',e.amount,-e.amount),0)
  FROM transaction_entries e JOIN transactions t ON t.id=e.transaction_id
  JOIN chart_of_accounts ca ON ca.id=e.account_id
  WHERE ca.type IN ('revenue','expense') AND ${postedJournal}`;

async function summary(from,to) {
  const [[row]]=await db.query(`SELECT SUM(receipt+manual) grossIncome, SUM(refund) refundTotal,
    SUM(manual) manualIncome, SUM(expense) expense FROM (${movements}) m
    WHERE 1=1 ${from?"AND posted>=?":""} ${to?"AND posted<DATE_ADD(?,INTERVAL 1 DAY)":""}`,
    [from,to].filter(Boolean));
  const grossIncome=round2(row.grossIncome), refundTotal=round2(row.refundTotal), expense=round2(row.expense);
  return {grossIncome,refundTotal,expense,manualIncome:round2(row.manualIncome),
    net:round2(grossIncome-refundTotal-expense)};
}

async function dashboard() {
  const [[row]]=await db.query(`SELECT SUM(IF(DATE(posted)=CURDATE(),receipt+manual-refund,0)) today,
    SUM(receipt+manual-refund) lifetime FROM (${movements}) m`);
  return {today:round2(row.today),lifetime:round2(row.lifetime)};
}

async function monthly() {
  const [rows]=await db.query(`SELECT DATE_FORMAT(posted,'%Y-%m') monthKey,
    LOWER(COALESCE(mode,'cash')) NOT IN ('cash','offline','cash in hand') digital,
    SUM(receipt+manual-refund) total FROM (${movements}) m
    WHERE posted>=DATE_SUB(DATE_FORMAT(CURDATE(),'%Y-%m-01'), INTERVAL 5 MONTH)
    GROUP BY 1,2`);
  return rows;
}
module.exports={postedJournal,summary,dashboard,monthly};

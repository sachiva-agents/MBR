// Run with NODE_ENV=test and DB_NAME_TEST pointing to an initialized disposable database.
if (process.env.NODE_ENV !== 'test' || !/^(mbr_booking_\d+|\w+_test)$/.test(process.env.DB_NAME_TEST || '')) {
  throw new Error('Supply a disposable test database');
}
const db = require('../src/config/db');
async function verifyRollback() {
  const c = require('../src/controller/accountsController'),  assert = require('node:assert/strict');
  const call = async(fn, id, body = {}, expected = 200) => {
   const r = {code:200, status(n){this.code = n;return this}, json(data){this.data = data}};
   await c[fn]({params:{id}, body, query:{}}, r);
   assert.equal(r.code, expected, JSON.stringify(r.data));return r.data;
  };
  for(const paymentMode of ['UPI', 'Card', 'Cheque']){
   const {id} = await call('addIncome', null, {date:'2026-06-01', amount:500, description:'rollback check', paymentMode, department:'Hotel'}, 201);
   try{
   await call('updateTransaction', id, {amount:550});
   const before = await call('getTransactionById', id);
   assert.equal(before.paymentMode, paymentMode);
   assert.equal(before.entries.length, 2);
   assert(before.entries.some(e => String(e.code)==='1010'));
   assert(before.entries.every(e => Number(e.amount)===550));
   process.env.ACCOUNTS_UPDATE_INJECT_FAILURE_AFTER_DELETE = '1';
   try{await call('updateTransaction', id, {amount:900, description:'should rollback'}, 500)}
   finally{delete process.env.ACCOUNTS_UPDATE_INJECT_FAILURE_AFTER_DELETE}
   assert.deepEqual(await call('getTransactionById', id), before);
   const baseline = await call('getSummary');
   await db.query("UPDATE transaction_entries SET amount=1 WHERE transaction_id=? AND entry_type='credit'", [id]);
   const broken = await call('getSummary');
   assert.equal(Number(broken.ledgerReview.find(r=>r.id==id).difference),549);
   assert.equal(baseline.manualIncome - broken.manualIncome,550);
   assert(!(await call('getTransactions')).some(r=>r.id==id));
   await db.query("DELETE FROM transaction_entries WHERE transaction_id=?", [id]);
   const empty = await call('getSummary');
   assert.equal(Number(empty.ledgerReview.find(r=>r.id==id).lineCount),0);
   assert.equal(empty.manualIncome,broken.manualIncome);
   console.log(paymentMode, 'passed');
   }finally{await call('deleteTransaction', id)}
  }
}
verifyRollback().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => db.end());

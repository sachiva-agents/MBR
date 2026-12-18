// Run from the backend with DB_NAME pointing at the intended database.
// Only aggregated journal data leaves MySQL. Never create or update rows.
const mysql=require("mysql2/promise");
const {getDbBaseConfig,getDatabaseName}=require("../src/config/databaseConfig");
const historical=require("../../reports/historical-reconciliation.json");
async function check(){
 const database=getDatabaseName();
 const c=await mysql.createConnection({...getDbBaseConfig(),database});
 try{
  await c.query("START TRANSACTION READ ONLY");
  const [journals]=await c.query(`SELECT t.id,COUNT(e.id) lineCount,
    COALESCE(SUM(IF(e.entry_type='debit',e.amount,0)),0) dr,
    COALESCE(SUM(IF(e.entry_type='credit',e.amount,0)),0) cr
    FROM transactions t LEFT JOIN transaction_entries e ON e.transaction_id=t.id GROUP BY t.id`);
  const [[{orphans}]]=await c.query("SELECT COUNT(*) orphans FROM transaction_entries e LEFT JOIN transactions t ON t.id=e.transaction_id WHERE t.id IS NULL");
  const cents=v=>Math.round(Number(v)*100);
  const delta=j=>cents(j.dr)-cents(j.cr);
  const missing=journals.filter(j=>!Number(j.lineCount));
  const skew=journals.filter(j=>delta(j)!==0);
  const matched=historical.excluded.filter(x=>journals.some(j=>Number(j.id)===x.transactionId&&Number(j.lineCount)===x.lines&&delta(j)===cents(x.debitMinusCreditINR)));
  console.log({database,journals:journals.length,missing:missing.length,unbalanced:skew.length,
    absoluteDifferenceINR:skew.reduce((n,j)=>n+Math.abs(delta(j)),0)/100,orphans,
    historicalIdCountAndDeltaMatches:matched.length});
  if(!journals.length)process.exitCode=2;
  else if(missing.length||skew.length||Number(orphans))process.exitCode=1;
 }finally{await c.rollback();await c.end();}
}
check().catch(e=>{console.error(e.code||"Database unavailable");process.exitCode=3});
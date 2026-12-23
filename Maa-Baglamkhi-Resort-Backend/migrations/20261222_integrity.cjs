// Run without --apply to inspect the configured database. Never rewrite historical rows.
const indexes = {
  kitchen_orders: ["status,created_at"], bills: ["token_id,entity_type"],
  payments: ["banquet_booking_id","booking_id,payment_type","reference_no"],
  print_queue: ["status,priority,created_at"], print_logs: ["print_type,status"],
  audit_logs: ["created_at"], accounts_transactions: ["date,type"],
  token_items: ["token_id"], hotel_folio_entries: ["booking_id,entry_type"],
};
const parents = {booking_id:"bookings",bill_id:"bills",invoice_id:"invoices",banquet_booking_id:"banquet_bookings"};
async function plan(db) {
  const query = async sql => (await db.query(sql))[0];
  const sql = [];
  const keys = await query(`SELECT table_name t,index_name n,GROUP_CONCAT(column_name ORDER BY seq_in_index) cols
    FROM information_schema.statistics WHERE table_schema=DATABASE() GROUP BY table_name,index_name`);
  const columns = await query(`SELECT table_name t,column_name c,column_type typ FROM information_schema.columns WHERE table_schema=DATABASE()`);
  const type = (t,c)=>columns.find(x=>x.t===t && x.c===c)?.typ;
  for (const [t,groups] of Object.entries(indexes)) for (const cols of groups) {
    if (!cols.split(",").every(c=>type(t,c))) throw Error("Missing columns: "+t+"."+cols);
    if (!keys.some(k=>k.t===t && (k.cols+",").startsWith(cols+",")))
      sql.push("ALTER TABLE "+t+" ADD INDEX idx_"+t+"_"+cols.replaceAll(",","_")+" ("+cols+")");
  }
  const refs = await query(`SELECT column_name c, referenced_table_name t,referenced_column_name col FROM information_schema.key_column_usage
    WHERE table_schema=DATABASE() AND table_name='payments' AND referenced_table_name IS NOT NULL`);
  for (const [col,t] of Object.entries(parents)) {
    if (refs.some(r=>r.c===col && r.t===t && r.col==="id")) continue;
    if (!type(t,"id") || type("payments",col)!==type(t,"id")) throw Error("Incompatible key: "+col);
    const bad = await query("SELECT p.id FROM payments p LEFT JOIN "+t+" b ON b.id=p."+col+" WHERE p."+col+" IS NOT NULL AND b.id IS NULL LIMIT 1");
    if (bad.length) throw Error("Orphaned "+col+" on payment "+bad[0].id);
    sql.push("ALTER TABLE payments ADD CONSTRAINT fk_payment_"+col+" FOREIGN KEY ("+col+") REFERENCES "+t+"(id) ON DELETE RESTRICT");
  }
  return sql;
}
module.exports=plan;
if (require.main===module) {
  const db=require("../src/config/db");
  (async()=>{
    const sql=await plan(db);
    console.log(sql);
    if (process.argv.includes("--apply")) {
      for (const statement of sql) await db.query(statement);
      if ((await plan(db)).length) throw Error("Incomplete migration");
      console.log("Verified schema");
    }
  })().catch(err=>{console.error(err.message);process.exitCode=1}).finally(()=>db.end());
}

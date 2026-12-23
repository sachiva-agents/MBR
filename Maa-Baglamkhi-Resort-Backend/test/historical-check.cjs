// Offline parser for the supplied mysqldump. Reject unexpected fields. Do not run SQL.
const fs=require("node:fs"),assert=require("node:assert/strict");
const sql=fs.readFileSync("../resort_backup_20261102_130752.sql","utf8");
function read(table){
  const start="INSERT INTO "+String.fromCharCode(96)+table+String.fromCharCode(96)+" VALUES ";
  const rows=[];
  const schema=sql.split("CREATE TABLE "+String.fromCharCode(96)+table+String.fromCharCode(96)+" (").at(1)?.split("ENGINE=")[0];
  assert.ok(schema);
  const keys=schema.split("\n").filter(s=>s.startsWith("  "+String.fromCharCode(96))).map(s=>s.split(String.fromCharCode(96))[1]);
  const token=/'((?:[^'\\]|\\.|'')*)'|NULL|-?\d+(?:\.\d+)?/sy;
  let offset=0;
  while((offset=sql.indexOf(start,offset))!==-1){
    offset+=start.length;
    do{
      assert.ok(sql[offset++]==="(");
      const row={};
      for(const key of keys){
        token.lastIndex=offset;
        const m=token.exec(sql);
        assert.ok(m,"Unsupported value in "+table+" at "+offset);
        row[key]=m[0]==="NULL"?null:m[1]??m[0];
        offset=token.lastIndex;
        if(sql[offset]!==",")break;
        offset++;
      }
      assert.equal(Object.keys(row).length,keys.length);
      assert.ok(sql[offset++]===")");
      rows.push(row);
    }while(sql[offset++]===",");
    assert.ok(sql[offset-1]===";");
  }
  return rows;
}
const cents=x=>Math.round(Number(x)*100);
const tx=read("transactions"),entries=read("transaction_entries"),payments=read("payments"),folio=read("hotel_folio_entries");
const ledger=new Map(tx.map(t=>[t.id,[]]));
let orphan=0;
for(const e of entries){
  if(!ledger.has(e.transaction_id))orphan++;
  else ledger.get(e.transaction_id).push(e);
}
const sums=[...ledger.values()].map(rows=>rows.reduce((v,e)=>v+(e.entry_type==="debit"?1:-1)*cents(e.amount),0));
const paid=payments.filter(p=>p.status==="completed");
function duplicates(rows,fields){
  const counts=new Map();
  for(const row of rows){
    const k=JSON.stringify(fields.map(f=>row[f]));
    counts.set(k,(counts.get(k)||0)+1);
  }
  return [...counts.values()].filter(n=>n>1).length;
}
const exceptions=tx.map((t,index)=>({
  transactionId:Number(t.id),source:t.reference_type,
  lines:ledger.get(t.id).length,debitMinusCreditINR:sums[index]/100
})).filter(t=>!t.lines||t.debitMinusCreditINR);
assert.ok(entries.every(e=>["debit","credit"].includes(e.entry_type)));
const summary={
  snapshot:"2026-11-02",transactions:tx.length,entries:entries.length,orphan,
  missingEntries:[...ledger.values()].filter(r=>!r.length).length,
  unbalanced:sums.filter(n=>n!==0).length,absoluteDifferenceINR:sums.reduce((v,n)=>v+Math.abs(n),0)/100,
  payments:payments.length,completed:paid.length,
  totalsByTypeINR:Object.fromEntries([...new Set(paid.map(p=>p.payment_type))].map(t=>[t,paid.filter(p=>p.payment_type===t).reduce((v,p)=>v+cents(p.amount),0)/100])),
  repeatedNonemptyReferenceGroups:duplicates(paid.filter(p=>p.reference_no?.trim()),["reference_no","payment_type","amount"]),
  sameSecondPaymentGroups:duplicates(paid,["booking_id","bill_id","invoice_id","banquet_booking_id","payment_method_id","amount","payment_type","created_at"]),
  folioRows:folio.length,sameSecondFolioGroups:duplicates(folio,["booking_id","entry_type","category","amount","description","created_at"])
};
console.log(summary);
summary.exceptions=exceptions;
fs.writeFileSync("../reports/historical-check.json",JSON.stringify(summary,null,2)+"\n");

const audits=read("audit_logs").filter(r=>r.http_method==="POST" && r.endpoint?.includes("profit-center"));
assert.equal(exceptions.length,36);
assert.equal(orphan,0);
const excluded=exceptions.map(e=>{
  const t=tx.find(row=>Number(row.id)===e.transactionId);
  let evidence, audit;
  if(!e.lines && /^Lifecycle test (income|expense) [a-f0-9]{6}$/i.test(t.description)) evidence="Lifecycle test";
  else if(!e.lines && /^PC-TEST\d+$/.test(t.transaction_no)) evidence="PC-TEST reference";
  else {
    assert.equal(e.source,"profit_center");
    // The dump records audit times in IST and transaction creation times in UTC.
    const matches=audits.filter(r=>Math.abs(Date.parse(r.created_at+"Z")-Date.parse(t.created_at+"Z")-19800000)<=2000);
    assert.equal(matches.length,1);
    audit=matches[0];
    assert.match(audit.request_data,/debug|Playwright profit entry/i);
    assert.equal(Number(audit.response_status),e.lines?201:500);
    if(e.lines){
      assert.equal(e.debitMinusCreditINR,3000);
      assert.deepEqual(ledger.get(t.id).map(l=>[l.account_id,l.entry_type,cents(l.amount)]).sort(),[["14","credit",21000],["14","debit",321000]]);
      assert.match(audit.request_data,/3210.*210/);
    }
    evidence=audit.request_data.includes("Playwright")?"Playwright":"Debug";
  }
  return {...e,evidence,auditId:audit?.id,httpStatus:audit?.response_status};
});
const posted=tx.filter(t=>!excluded.some(e=>e.transactionId===Number(t.id))).map(t=>({
  transactionId:t.id,date:t.transaction_date,
  lines:ledger.get(t.id).map(e=>({account:e.account_id,type:e.entry_type,paise:cents(e.amount)}))
}));
assert.deepEqual(posted.map(t=>t.transactionId),["283","286"]);
const total=side=>posted.flatMap(t=>t.lines).filter(l=>l.type===side).reduce((n,l)=>n+l.paise,0)/100;
assert.equal(total("credit"),total("debit"));
const result={snapshot:summary.snapshot,scope:"transactions and transaction_entries only. Original records retained in the source dump. Audit links use unique POST within two seconds after IST adjustment.",debitINR:total("debit"),creditINR:total("credit"),excludedDifferenceINR:summary.absoluteDifferenceINR,posted,excluded};
fs.writeFileSync("../reports/historical-reconciliation.json",JSON.stringify(result,null,2)+"\n");
console.log("Balanced",result.debitINR, "Excluded",excluded.length);

// Optional independent SQL reconciliation. Only session-local temporary tables are used.
async function verifySnapshot() {
  const mysql=require("mysql2/promise");
  const schema="qa_history_"+require("node:crypto").randomBytes(8).toString("hex");
  const db=await mysql.createConnection({host:"127.0.0.1",user:process.env.QA_USER||"root",password:process.env.QA_PASSWORD||""});
  let created=false;
  try {
    await db.query("CREATE DATABASE "+schema);
    created=true;
    await db.query("USE "+schema);
    await db.query("CREATE TEMPORARY TABLE qa_snapshot_journals (id INT PRIMARY KEY, journal_date DATE, evidence VARCHAR(50), audit_id INT UNIQUE, http_status INT)");
    await db.query("CREATE TEMPORARY TABLE qa_snapshot_lines (id INT PRIMARY KEY, journal_id INT, side VARCHAR(10), amount DECIMAL(18,2))");
    await db.query("INSERT INTO qa_snapshot_journals VALUES ?",[tx.map(t=>{
      const x=excluded.find(e=>e.transactionId===Number(t.id));
      return [t.id,t.transaction_date,x?.evidence??null,x?.auditId??null,x?.httpStatus??null];
    })]);
    await db.query("INSERT INTO qa_snapshot_lines VALUES ?",[entries.map(e=>[e.id,e.transaction_id,e.entry_type,e.amount])]);
    const [rows]=await db.query(`SELECT j.id, DATE_FORMAT(j.journal_date,'%Y-%m-%d') AS day,
      j.evidence,j.audit_id,j.http_status,COUNT(l.id) AS line_count,
      SUM(IF(l.side='debit',l.amount,0)) AS dr, SUM(IF(l.side='credit',l.amount,0)) AS cr
      FROM qa_snapshot_journals j LEFT JOIN qa_snapshot_lines l ON l.journal_id=j.id
      GROUP BY j.id,j.journal_date,j.evidence,j.audit_id,j.http_status ORDER BY j.id`);
    assert.equal(rows.length,38);
    assert.equal(rows.reduce((n,r)=>n+r.line_count,0),30);
    let debit=0,credit=0,difference=0,missing=0,skew=0;
    const csv=["Journal,Date,Lines,Debit INR,Credit INR,Debit minus credit INR,Classification,Disposition,Evidence,Audit ID,HTTP status"];
    for(const r of rows){
      const delta=cents(r.dr)-cents(r.cr);
      const issue=!r.line_count?"Missing lines":delta?"Unbalanced":"Balanced";
      assert.equal(Boolean(r.evidence),issue!=="Balanced");
      if(!r.line_count) missing++;
      if(delta) skew++;
      difference+=Math.abs(delta);
      if(!r.evidence){debit+=cents(r.dr);credit+=cents(r.cr)}
      csv.push([r.id,r.day,r.line_count,r.dr,r.cr,(delta/100).toFixed(2),issue,
        r.evidence?"Exclude from adjusted snapshot":"Retain",r.evidence,r.audit_id,r.http_status].join(","));
    }
    assert.deepEqual([missing,skew,difference,debit,credit],[23,13,3900000,100000,100000]);
    fs.writeFileSync("../reports/historical-journal-review.csv",csv.join("\n")+"\n");
    console.log("PASS temporary SQL reconciliation", {missing,skew,differenceINR:difference/100,adjustedDebitINR:debit/100,adjustedCreditINR:credit/100});
  } finally {
    try {if(created) await db.query("DROP DATABASE "+schema)} finally {await db.end()}
  }
}
if(process.argv.includes("--verify-local")) verifySnapshot().catch(err=>{console.error(err.message);process.exitCode=1});

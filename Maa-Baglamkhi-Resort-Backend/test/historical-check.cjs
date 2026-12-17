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

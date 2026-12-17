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

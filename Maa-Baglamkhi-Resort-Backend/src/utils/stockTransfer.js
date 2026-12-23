const invalid = message => { throw Object.assign(Error(message),{statusCode:409}); };

// Quantities in inventory_stock are DECIMAL(10,3). Preserve lot identity when
// moving stock, and retain exact source/destination rows for edits and reversal.
async function move(conn, transferId, item, data) {
  if (!item || !Number.isFinite(Number(data.quantity)) || Number(data.quantity)<=0)
    invalid("Select an item and positive quantity");
  const qty=Number(data.quantity);
  if (Math.abs(qty*100-Math.round(qty*100))>1e-6) invalid("Transfer supports two decimal places");
  if (data.fromStore.trim().toLowerCase()===data.toStore.trim().toLowerCase()) invalid("Choose different stores");
  const moves=[];
  let sourceBalance, destinationBalance;
  if (item.stock != null) {
    // A legacy item tracks one resort-wide count. Transfers are ledger-only.
    if (qty>item.stock) invalid("Insufficient stock");
    sourceBalance=destinationBalance=item.stock;
  } else {
    const location = async name=>{
      const [rows]=await conn.query("SELECT id FROM inventory_locations WHERE name=? AND is_active=1",[name.trim()]);
      if (rows.length!==1) invalid("Select a unique active store");
      return rows[0].id;
    };
    const from=await location(data.fromStore), to=await location(data.toStore);
    if (from===to) invalid("Choose different stores");
    const [lots]=await conn.query(`SELECT id,location_id,quantity FROM inventory_stock
      WHERE inventory_item_id=? AND location_id IN (?,?)
      ORDER BY expiry_date IS NULL, expiry_date, id FOR UPDATE`,[item.id,from,to]);
    const sum=id=>lots.filter(l=>l.location_id===id).reduce((n,l)=>n+Math.round(Number(l.quantity)*1000),0);
    let remaining=Math.round(qty*1000);
    sourceBalance=(sum(from)-remaining)/1000;
    destinationBalance=(sum(to)+remaining)/1000;
    if(sourceBalance<0) invalid("Insufficient stock at source");
    for(const lot of lots) {
      if(!remaining) break;
      if(lot.location_id!==from || !(Number(lot.quantity)>0)) continue;
      const units=Math.min(remaining,Math.round(Number(lot.quantity)*1000));
      const amount=units/1000;
      await conn.query("UPDATE inventory_stock SET quantity=quantity-? WHERE id=?",[amount,lot.id]);
      const [result]=await conn.query(`INSERT INTO inventory_stock
        (inventory_item_id,location_id,batch_no,expiry_date,quantity,unit_cost)
        SELECT inventory_item_id,?,batch_no,expiry_date,?,unit_cost FROM inventory_stock WHERE id=?`,[to,amount,lot.id]);
      moves.push([lot.id,result.insertId,amount]);
      remaining-=units;
    }
    if(remaining) invalid("Insufficient stock at source");
  }
  await conn.query("UPDATE inventory_transfers SET item_id=?,stock_moves=? WHERE id=?",[item.id,JSON.stringify(moves),transferId]);
  return {sourceBalance,destinationBalance};
}

async function reverse(conn,transfer) {
  if (!transfer.stock_moves) invalid("Reconcile this legacy transfer before editing or deleting it");
  for(const [from,to,qty] of JSON.parse(transfer.stock_moves)) {
    const [debit]=await conn.query("UPDATE inventory_stock SET quantity=quantity-? WHERE id=? AND quantity>=?",[qty,to,qty]);
    if(!debit.affectedRows) invalid("Destination stock has already been used");
    const [credit]=await conn.query("UPDATE inventory_stock SET quantity=quantity+? WHERE id=?",[qty,from]);
    if(!credit.affectedRows) invalid("Original stock batch missing");
  }
}
module.exports={move,reverse};

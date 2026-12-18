const assert=require("node:assert/strict"),mysql=require("mysql2/promise");
const {getDbBaseConfig}=require("../src/config/databaseConfig");
const source="mbb_backup_20261102075810", target="mbr_migration_"+Date.now();
const tables=["guest_profiles","bookings","booking_rooms","booking_guests","payments","hotel_folio_entries","banquet_bookings","transactions","transaction_entries","chart_of_accounts"];
async function main(){
 const cfg=getDbBaseConfig();
 assert.equal(process.env.NODE_ENV,"test");
 assert(["localhost","127.0.0.1"].includes(cfg.host));
 process.env.DB_NAME=process.env.DB_NAME_TEST=target;
 process.env.WHATSAPP_OUTBOUND_DISABLED="1";
 const conn=await mysql.createConnection(cfg);
 const q=async(sql,args)=>(await conn.query(sql,args))[0];
 await q("CREATE DATABASE ?? CHARACTER SET utf8mb4",[target]);
 try{
 await q("USE ??",[target]);
 const columns={};
 for(const table of tables){
   await q("CREATE TABLE ?? LIKE ??.??",[table,source,table]);
   const meta=await q("SHOW COLUMNS FROM ??",[table]);
   const cols=meta.filter(m=>!m.Extra.includes("GENERATED"));
   columns[table]=cols.map(m=>m.Field);
   const names=columns[table].map(x=>mysql.escapeId(x));
   const projections=cols.map(({Field:f,Type:t},i)=>{
     if(!/^(var)?(char|binary)|text|blob/i.test(t))return names[i];
     const size=Number(t.match(/\((\d+)\)/)?.[1]||48);
     return "IF("+names[i]+" IS NULL,NULL,LEFT(SHA2(CONCAT(id, '"+f+"'),256),"+size+"))";
   });
   await q("INSERT INTO ?? ("+names.join(",")+") SELECT "+projections.join(",")+" FROM ??.??",[table,source,table]);
 }
 async function snapshot(){
   const result={};
   for(const table of tables){
     const rows=await q("SELECT "+columns[table].map(x=>mysql.escapeId(x)).join(",")+" FROM ?? ORDER BY id",[table]);
     result[table]={rows:rows.length,digest:require("crypto").createHash("sha256").update(JSON.stringify(rows)).digest("hex")};
   }
   return result;
 }
 const before=await snapshot();
 const {initializeDatabase}=require("../src/app");
 for(let i=1;i<=2;i++){
   await initializeDatabase({strict:true});
   const after=await snapshot();
   const changed=tables.filter(t=>before[t].digest!==after[t].digest);
   console.log("Boot",i,"changed",changed);
   assert.deepEqual(changed,[]);
 }
 console.log("Verified",Object.fromEntries(Object.entries(before).map(([t,r])=>[t,r.rows])));
 } finally {
   if(/^mbr_migration_\d+$/.test(target)) await q("DROP DATABASE ??",[target]);
   await conn.end();
 }
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.code||e.message,e.stack.split("\n")[1]);process.exit(1)});